import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ResolveModelConfig } from '@/lib/ai'
import {
  branches,
  clearEmbeddingStaleOp,
  entities,
  happeningInvolvements,
  happenings,
  lore,
  packFloat32,
  queryRows,
  sourceHash,
  stories,
  STORY_SETTINGS_DEFAULTS,
  upsertVecOps,
  vecTableName,
  type EmbeddedFieldRow,
  type SqlOp,
} from '@/lib/db'
import {
  EmbedderCallError,
  EmbedderCancelledError,
  EmbedderInitError,
  listInstalledLocal,
} from '@/lib/embedder'
import { installedModel } from '@/lib/embedder/__tests__/installed-fixtures'
import type { composeRetrievalEmbedDeps } from '@/lib/embedder-swap'
import { rehydrateStories, resetAllStores, storiesStore } from '@/lib/stores'

import { __setCloseEmbedDepsForTest, embedRangeStep, type CloseEmbedDeps } from './close-happenings'
import { CloseIds } from './ids'
import { __setCloseAgentSlots, type CodeStepContext } from './slots'
import type { CloseTaskDef } from './task'
import { phaseContextFor } from '../../__tests__/phase-context'
import type { PhaseContext, PhaseResult } from '../../types'
import {
  openCloseFixture,
  queryAllOn,
  storeModelConfig,
  type CloseFixture,
} from '../__tests__/close-fixture'
import { closeAgentPhase } from '../chapter-close-agent'
import {
  closeClustersOf,
  setCloseModelConfig,
  setCloseParts,
  setCloseRange,
} from '../close-intermediates'
import {
  __resetRunTimeEmbeddingProbe,
  configureRunTimeEmbeddingProbe,
  type RunTimeEmbeddingProbe,
} from '../run-time-embedding-probe'

// Resolved deps read through the platform bridge, which a test has none of.
vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<{ queryRows: typeof queryRows }>()
  return { ...actual, queryRows: vi.fn(actual.queryRows) }
})

const { refreshEmbeddingStatusMock, composeRetrievalEmbedDepsMock } = vi.hoisted(() => ({
  refreshEmbeddingStatusMock: vi.fn(),
  composeRetrievalEmbedDepsMock: vi.fn<typeof composeRetrievalEmbedDeps>(),
}))

vi.mock('@/lib/embedder-swap', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  composeRetrievalEmbedDepsMock.mockImplementation(
    actual.composeRetrievalEmbedDeps as typeof composeRetrievalEmbedDeps,
  )
  return {
    ...actual,
    refreshEmbeddingStatus: refreshEmbeddingStatusMock,
    composeRetrievalEmbedDeps: composeRetrievalEmbedDepsMock,
  }
})

// The range embed resolves the story's embedder live; no bridge exists here to list through.
vi.mock('@/lib/embedder/local/runtime', async (importOriginal) => {
  const { installedModel } = await import('@/lib/embedder/__tests__/installed-fixtures')
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    listInstalledLocal: vi.fn(async () => [installedModel('Xenova/all-MiniLM-L6-v2')]),
  }
})

const DIM = 384 // the dim family the migrations create
const MODEL = 'test-embed-model'
const ACTION_ID = 'act_range_embed'
const CONFIG: ResolveModelConfig = { providers: [], profiles: [], assignments: {} }

const H1 = 'hap_00000000-0000-4000-8000-0000000000a1'
const H2 = 'hap_00000000-0000-4000-8000-0000000000a2'
const H3 = 'hap_00000000-0000-4000-8000-0000000000a3'
const H_LATER = 'hap_00000000-0000-4000-8000-0000000000a9'
const TOLL_LAW = 'lore_00000000-0000-4000-8000-0000000000b1'
const WREN = 'char_00000000-0000-4000-8000-000000000001'
const TOBIN = 'char_00000000-0000-4000-8000-000000000002'
const MIRA = 'char_00000000-0000-4000-8000-000000000003'
const FERRY = 'loc_00000000-0000-4000-8000-000000000004'
const LANTERN = 'item_00000000-0000-4000-8000-000000000005'
const SELA = 'char_00000000-0000-4000-8000-000000000006'
const OTHER_BRANCH = 'br_other'
const CAST = [
  { id: WREN, kind: 'character', name: 'Wren' },
  { id: TOBIN, kind: 'character', name: 'Tobin' },
  { id: MIRA, kind: 'character', name: 'Mira' },
  { id: FERRY, kind: 'location', name: 'The ferry' },
  { id: LANTERN, kind: 'item', name: 'The lantern' },
] as const

let fx: CloseFixture
const vectors = new Map<string, Float32Array>()

// The chapter: the opening to the third reply, positions 1-7; E is that reply.
const chapterEntryIds = (): string[] => fx.entries.slice(0, 7).map(({ id }) => id)
const endEntryId = (): string => fx.entries[6]!.id

/** A unit vector at `angle` radians in its first two dims: two rows' cosine is cos of the gap. */
function unitAt(angle: number): Float32Array {
  const vector = new Float32Array(DIM)
  vector[0] = Math.cos(angle)
  vector[1] = Math.sin(angle)
  return vector
}

// A real embed's commit for a row: its vector, guarded on the text it was computed from.
function vecWrite(row: EmbeddedFieldRow): SqlOp[] {
  const vector = vectors.get(row.id)
  if (vector === undefined) throw new Error(`no vector scripted for ${row.id}`)
  return upsertVecOps(
    {
      kind: 'happening',
      id: row.id,
      branchId: row.branchId,
      modelId: MODEL,
      dim: DIM,
      sourceHash: sourceHash(row.fields.join(' ')),
      vector: packFloat32(vector),
    },
    { fields: row.fields },
  )
}

const embedOps = (rows: readonly EmbeddedFieldRow[]): SqlOp[] =>
  rows.flatMap((row) => [...vecWrite(row), clearEmbeddingStaleOp(row)])

type Seed = {
  id: string
  title: string
  /** The entry it occurred at; null for a temporal row. */
  at: string | null
  cast: readonly string[]
  vector: Float32Array
  /** Already embedded: a stored vector and a clear flag. */
  embedded?: boolean
  /** The fixture's branch unless given. */
  branchId?: string
}

async function seedHappening({
  id,
  title,
  at,
  cast,
  vector,
  embedded = false,
  branchId = fx.branchId,
}: Seed) {
  vectors.set(id, vector)
  const description = `${title}, as the turn tells it.`
  await fx.ctx.db.insert(happenings).values({
    id,
    branchId,
    title,
    description,
    occurredAtEntryId: at,
    temporal: at === null ? 'Before the river froze' : null,
    createdAt: 1,
    updatedAt: 1,
    embeddingStale: embedded ? 0 : 1,
  })
  if (cast.length > 0)
    await fx.ctx.db.insert(happeningInvolvements).values(
      cast.map((entityId, i) => ({
        id: `hinv_${id.slice(-2)}_${i}`,
        branchId,
        happeningId: id,
        entityId,
        role: null,
      })),
    )
  if (embedded)
    await fx.ctx.runInTransaction(
      vecWrite({ kind: 'happening', id, branchId, fields: [title, description] }),
    )
}

// Two crossing beats one entry apart, the same pair on stage: what 3e merges.
async function seedPair(over: { h1?: Partial<Seed>; h2?: Partial<Seed> } = {}): Promise<void> {
  await seedHappening({
    id: H1,
    title: 'Tobin names his price',
    at: fx.entries[3]!.id,
    cast: [WREN, TOBIN],
    vector: unitAt(0),
    ...over.h1,
  })
  await seedHappening({
    id: H2,
    title: 'Wren pays the fare',
    at: fx.entries[4]!.id,
    cast: [WREN, TOBIN],
    vector: unitAt(0.2),
    ...over.h2,
  })
}

// A sibling branch of the same story: its rows share ids with the fixture branch's, never a range.
async function openOtherBranch(characters: readonly string[] = []): Promise<void> {
  await fx.ctx.db
    .insert(branches)
    .values({ id: OTHER_BRANCH, storyId: fx.storyId, name: 'other', createdAt: 1 })
  for (const id of characters) {
    const { kind, name } = CAST.find((row) => row.id === id)!
    await fx.ctx.db.insert(entities).values({
      id,
      branchId: OTHER_BRANCH,
      kind,
      name,
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
  }
}

type Embed = (rows: EmbeddedFieldRow[], signal?: AbortSignal) => Promise<SqlOp[]>

/** Installs scripted embed deps on the fixture db; records each call's row ids. */
function script(
  embed: Embed = async (rows) => embedOps(rows),
  queryAll: CloseEmbedDeps['queryAll'] = queryAllOn(fx.ctx.db),
) {
  const embedded: string[][] = []
  const revalidated: string[][] = []
  const deps: CloseEmbedDeps = {
    queryAll,
    modelId: MODEL,
    dim: DIM,
    revalidateRows: async (rows) => {
      revalidated.push(rows.map(({ id }) => id))
      return { staleRows: rows, freshOps: [] }
    },
    embedRows: async (rows, signal) => {
      embedded.push(rows.map(({ id }) => id))
      return embed(rows, signal)
    },
  }
  __setCloseEmbedDepsForTest(deps)
  return { embedded, revalidated, deps }
}

function phaseOf(over: Partial<PhaseContext> = {}): PhaseContext {
  return phaseContextFor({
    actionId: ACTION_ID,
    db: fx.ctx.db,
    runInTransaction: fx.ctx.runInTransaction,
    storyId: fx.storyId,
    branchId: fx.branchId,
    ...over,
  })
}

// What closeAgentPhase hands a `before` step: part 0, the chapter's non-system entries.
function stepContext(phase: PhaseContext): CodeStepContext {
  return {
    db: phase.db,
    branchId: phase.branchId,
    endEntryId: endEntryId(),
    part: 0,
    taskEntryIds: chapterEntryIds(),
    ids: new CloseIds(),
    survivorOf: () => undefined,
    landedCalls: () => 0,
    loreCreateCap: 3,
    clusterOf: () => undefined,
    phase,
    config: CONFIG,
  }
}

async function runStep(phase: PhaseContext): Promise<PhaseResult> {
  const next = await embedRangeStep.run(stepContext(phase)).next()
  if (!next.done) throw new Error(`the range embed emitted ${next.value.type}`)
  return next.value
}

async function staleOf(): Promise<Record<string, number>> {
  const rows = await fx.ctx.db
    .select({ id: happenings.id, stale: happenings.embeddingStale })
    .from(happenings)
    .where(eq(happenings.branchId, fx.branchId))
  return Object.fromEntries(rows.map(({ id, stale }) => [id, stale]))
}

async function storedVectorIds(): Promise<string[]> {
  const rows = await queryAllOn(fx.ctx.db)(
    `SELECT id FROM ${vecTableName('happening', DIM)} WHERE branch_id = ?`,
    [fx.branchId],
  )
  return rows.map(([id]) => String(id)).sort()
}

beforeEach(async () => {
  fx = await openCloseFixture()
  // The cast is read through the entities join, so every involvement's entity is a real row.
  await fx.ctx.db.insert(entities).values(
    CAST.map(({ id, kind, name }) => ({
      id,
      branchId: fx.branchId,
      kind,
      name,
      status: 'active' as const,
      injectionMode: 'auto' as const,
      createdAt: 1,
      updatedAt: 1,
    })),
  )
})

afterEach(() => {
  vi.useRealTimers()
  refreshEmbeddingStatusMock.mockReset()
  composeRetrievalEmbedDepsMock.mockClear()
  vi.mocked(listInstalledLocal).mockReset()
  vi.mocked(queryRows).mockReset()
  __setCloseEmbedDepsForTest(undefined)
  __setCloseAgentSlots(undefined)
  __resetRunTimeEmbeddingProbe()
  vectors.clear()
  resetAllStores()
})

describe('the range embed', () => {
  it('embeds only the stale happenings anchored in the chapter, leaving every other row stale', async () => {
    await seedPair()
    // Close enough to cluster with the pair, had it been in range: past E, it isn't.
    await seedHappening({
      id: H_LATER,
      title: 'A second lantern',
      at: fx.entries[9]!.id,
      cast: [WREN, TOBIN],
      vector: unitAt(0.1),
    })
    await fx.ctx.db.insert(lore).values({
      id: TOLL_LAW,
      branchId: fx.branchId,
      title: 'The toll law',
      body: 'Pay at the river.',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    const { embedded } = script()
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({ status: 'completed' })

    expect(embedded.map((ids) => [...ids].sort())).toEqual([[H1, H2]])
    expect(await staleOf()).toEqual({ [H1]: 0, [H2]: 0, [H_LATER]: 1 })
    const [toll] = await fx.ctx.db
      .select({ stale: lore.embeddingStale })
      .from(lore)
      .where(and(eq(lore.branchId, fx.branchId), eq(lore.id, TOLL_LAW)))
    expect(toll?.stale).toBe(1)
    expect(await storedVectorIds()).toEqual([H1, H2])
    expect(closeClustersOf(phase.intermediates)).toEqual([[H1, H2]])
  })

  describe("the status pill's stale count", () => {
    /** The range's flags as each recount found them: it must follow the sync's commit. */
    function recordRecounts(): Record<string, number>[] {
      const seen: Record<string, number>[] = []
      refreshEmbeddingStatusMock.mockImplementation(async (storyId: string) => {
        expect(storyId).toBe(fx.storyId)
        seen.push(await staleOf())
      })
      return seen
    }

    it('is recounted once the embed has cleared the range', async () => {
      await seedPair()
      script()
      const recounts = recordRecounts()

      expect(await runStep(phaseOf())).toEqual({ status: 'completed' })

      expect(recounts).toEqual([{ [H1]: 0, [H2]: 0 }])
    })

    it('is recounted for a row revalidated ahead of an embed that fails', async () => {
      await seedPair()
      const { deps } = script(async () => {
        throw new EmbedderCallError('provider down')
      })
      __setCloseEmbedDepsForTest({
        ...deps,
        revalidateRows: async (rows) => ({
          staleRows: rows.filter(({ id }) => id !== H1),
          freshOps: rows.filter(({ id }) => id === H1).map((row) => clearEmbeddingStaleOp(row)),
        }),
      })
      const recounts = recordRecounts()

      expect(await runStep(phaseOf())).toMatchObject({ status: 'failed' })

      expect(recounts).toEqual([{ [H1]: 0, [H2]: 1 }])
    })

    it('is left alone when the sync cleared nothing', async () => {
      await seedPair({ h1: { embedded: true }, h2: { embedded: true } })
      script()
      const recounts = recordRecounts()

      expect(await runStep(phaseOf())).toEqual({ status: 'completed' })

      expect(recounts).toEqual([])
    })
  })

  it('reads back a stored vector, so a row embedded earlier clusters with a fresh one', async () => {
    await seedPair({ h1: { embedded: true } })
    const { embedded, revalidated } = script()
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({ status: 'completed' })

    expect(revalidated).toEqual([[H2]])
    expect(embedded).toEqual([[H2]])
    expect(closeClustersOf(phase.intermediates)).toEqual([[H1, H2]])
  })

  it('leaves a row whose flag the sync could not clear out of the clusters, counted unembedded', async () => {
    await seedPair({ h2: { embedded: true } })
    // H2's text drifts, so the sync embeds it; a writer edits it again mid-embed, so the
    // guarded vector write and flag clear match nothing and H2 keeps its old vector, still stale.
    await fx.ctx.db
      .update(happenings)
      .set({ title: 'Wren haggles the fare', embeddingStale: 1 })
      .where(and(eq(happenings.branchId, fx.branchId), eq(happenings.id, H2)))
    script(async (rows) => {
      const ops = embedOps(rows)
      await fx.ctx.db
        .update(happenings)
        .set({ description: 'Edited while the embed ran.' })
        .where(and(eq(happenings.branchId, fx.branchId), eq(happenings.id, H2)))
      return ops
    })
    const phase = phaseOf()
    const debug = vi.spyOn(phase.log, 'debug')

    expect(await runStep(phase)).toEqual({ status: 'completed' })

    expect(await staleOf()).toEqual({ [H1]: 0, [H2]: 1 })
    expect(closeClustersOf(phase.intermediates)).toEqual([])
    expect(debug).toHaveBeenCalledWith(
      'memory.close_range_embed',
      expect.objectContaining({ happenings: 2, unembedded: 1, clusters: 0 }),
    )
  })

  it('neither embeds nor clusters a temporal row, which has no anchor in the range', async () => {
    await seedPair()
    // The pair's cast, and a vector between theirs: only its missing anchor keeps it out.
    await seedHappening({
      id: H3,
      title: 'The ferry runs at dusk',
      at: null,
      cast: [WREN, TOBIN],
      vector: unitAt(0.1),
    })
    const { embedded } = script()
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({ status: 'completed' })

    expect(embedded.map((ids) => [...ids].sort())).toEqual([[H1, H2]])
    expect(closeClustersOf(phase.intermediates)).toEqual([[H1, H2]])
    expect(await staleOf()).toEqual({ [H1]: 0, [H2]: 0, [H3]: 1 })
  })

  it.each([
    { name: 'anchors five entries apart', h2: { at: 6, cast: [WREN, TOBIN] } },
    { name: 'casts that share nothing', h2: { at: 4, cast: [MIRA] } },
  ])('embeds but clusters nothing for two rows with $name', async ({ h2 }) => {
    await seedPair({
      h1: { at: fx.entries[1]!.id },
      h2: { at: fx.entries[h2.at]!.id, cast: h2.cast },
    })
    const { embedded } = script()
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({ status: 'completed' })

    expect(embedded.map((ids) => [...ids].sort())).toEqual([[H1, H2]])
    expect(closeClustersOf(phase.intermediates)).toEqual([])
  })

  it.each([
    { name: 'only a place and an item', h1: [FERRY, LANTERN], h2: [FERRY, LANTERN] },
    {
      name: 'a place and an item but no character',
      h1: [WREN, FERRY, LANTERN],
      h2: [TOBIN, FERRY, LANTERN],
    },
  ])('clusters nothing for two rows sharing $name: the cast is characters only', async (casts) => {
    await seedPair({ h1: { cast: casts.h1 }, h2: { cast: casts.h2 } })
    const { embedded } = script()
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({ status: 'completed' })

    expect(embedded.map((ids) => [...ids].sort())).toEqual([[H1, H2]])
    expect(closeClustersOf(phase.intermediates)).toEqual([])
  })

  it('makes no embedder call and parks no cluster for a chapter with one happening', async () => {
    await seedHappening({
      id: H1,
      title: 'Tobin names his price',
      at: fx.entries[3]!.id,
      cast: [WREN, TOBIN],
      vector: unitAt(0),
    })
    await seedHappening({
      id: H_LATER,
      title: 'A second lantern',
      at: fx.entries[9]!.id,
      cast: [WREN, TOBIN],
      vector: unitAt(0.1),
    })
    const { embedded, revalidated } = script()
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({ status: 'completed' })

    expect(embedded).toEqual([])
    expect(revalidated).toEqual([])
    expect(closeClustersOf(phase.intermediates)).toEqual([])
    expect(await staleOf()).toEqual({ [H1]: 1, [H_LATER]: 1 })
  })

  it("counts only this branch's happenings toward the range, so another branch's adds no embed", async () => {
    await seedHappening({
      id: H1,
      title: 'Tobin names his price',
      at: fx.entries[3]!.id,
      cast: [WREN, TOBIN],
      vector: unitAt(0),
    })
    await openOtherBranch()
    await seedHappening({
      id: H2,
      title: 'Wren pays the fare',
      at: fx.entries[4]!.id,
      cast: [WREN, TOBIN],
      vector: unitAt(0.2),
      branchId: OTHER_BRANCH,
    })
    const { embedded } = script()
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({ status: 'completed' })

    expect(embedded).toEqual([])
    expect(closeClustersOf(phase.intermediates)).toEqual([])
  })

  it("reads a happening's cast on this branch only, never another branch's links", async () => {
    await seedPair({ h1: { cast: [WREN] }, h2: { cast: [TOBIN] } })
    // On the other branch the second beat also involves Wren: read here, the pair would cluster.
    await openOtherBranch([WREN])
    await seedHappening({
      id: H2,
      title: 'Wren pays the fare',
      at: fx.entries[4]!.id,
      cast: [WREN],
      vector: unitAt(0.2),
      branchId: OTHER_BRANCH,
    })
    script()
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({ status: 'completed' })

    expect(closeClustersOf(phase.intermediates)).toEqual([])
  })

  it.each([
    { name: 'is a place here', entityId: FERRY },
    { name: 'has no row here', entityId: SELA },
  ])(
    'leaves out of a cast an entity that $name, though another branch holds it as a character',
    async ({ entityId }) => {
      await seedPair({ h1: { cast: [entityId] }, h2: { cast: [entityId] } })
      // Read through the other branch's row, the two beats would share a character and cluster.
      await openOtherBranch()
      await fx.ctx.db.insert(entities).values({
        id: entityId,
        branchId: OTHER_BRANCH,
        kind: 'character',
        name: 'Sela',
        status: 'active',
        injectionMode: 'auto',
        createdAt: 1,
        updatedAt: 1,
      })
      script()
      const phase = phaseOf()

      expect(await runStep(phase)).toEqual({ status: 'completed' })

      expect(closeClustersOf(phase.intermediates)).toEqual([])
    },
  )

  it('needs no embedder at all for a chapter with one happening', async () => {
    await seedHappening({
      id: H1,
      title: 'Tobin names his price',
      at: fx.entries[3]!.id,
      cast: [WREN, TOBIN],
      vector: unitAt(0),
    })

    // No scripted deps, and no story to resolve one from: nothing reaches resolution.
    expect(await runStep(phaseOf({ storyId: null }))).toEqual({ status: 'completed' })
  })

  it('returns aborted when the run is stopped mid-embed, parking no cluster', async () => {
    await seedPair()
    const stop = new AbortController()
    script(async () => {
      stop.abort()
      throw new EmbedderCancelledError('embed cancelled')
    })
    const phase = phaseOf({ abortSignal: stop.signal })

    expect(await runStep(phase)).toEqual({ status: 'aborted' })

    expect(closeClustersOf(phase.intermediates)).toEqual([])
    expect(await staleOf()).toEqual({ [H1]: 1, [H2]: 1 })
  })

  it('reads an embedder that cancels unasked, inside the bound, as a stop', async () => {
    await seedPair()
    script(async () => {
      throw new EmbedderCancelledError('embed cancelled')
    })
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({ status: 'aborted' })

    expect(phase.abortSignal.aborted).toBe(false)
    expect(closeClustersOf(phase.intermediates)).toEqual([])
  })

  it('returns aborted when the stop lands as the embed completes', async () => {
    await seedPair()
    const stop = new AbortController()
    script(async (rows) => {
      stop.abort()
      return embedOps(rows)
    })
    const phase = phaseOf({ abortSignal: stop.signal })

    expect(await runStep(phase)).toEqual({ status: 'aborted' })

    expect(closeClustersOf(phase.intermediates)).toEqual([])
  })

  it.each([
    {
      name: 'a call failure',
      error: () => new EmbedderCallError('provider down'),
      reason: 'call',
      detail: 'provider down',
    },
    {
      name: 'an init failure',
      error: () => new EmbedderInitError('model missing'),
      reason: 'init',
      detail: 'model missing',
    },
  ])('fails the close on $name, with its reason and the stale count', async (failure) => {
    await seedPair()
    script(async () => {
      throw failure.error()
    })
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({
      status: 'failed',
      error: { kind: 'embedder', reason: failure.reason, detail: failure.detail, staleCount: 2 },
    })

    expect(closeClustersOf(phase.intermediates)).toEqual([])
    expect(await staleOf()).toEqual({ [H1]: 1, [H2]: 1 })
  })

  it('fails the close as an unconfigured embedder when the run has no story', async () => {
    await seedPair()

    expect(await runStep(phaseOf({ storyId: null }))).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'embedder not configured: the close has no story',
        staleCount: null,
      },
    })
  })

  it("fails the close as an unconfigured embedder when the story isn't loaded", async () => {
    await seedPair()
    // The fixture opens the story without listing it in the stories store.
    expect(storiesStore.getStories().rows).toEqual([])

    expect(await runStep(phaseOf())).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: `embedder not configured: story ${fx.storyId} isn't loaded`,
        staleCount: null,
      },
    })
  })

  it("fails the close as an unconfigured embedder when the story's model is not installed", async () => {
    await seedPair()
    await rehydrateStories(fx.ctx.db)
    vi.mocked(listInstalledLocal).mockResolvedValueOnce([])

    expect(await runStep(phaseOf())).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'embedder not configured: model-not-installed',
        staleCount: null,
      },
    })
  })

  it('returns aborted, not an embedder failure, when a stop lands during the listing', async () => {
    await seedPair()
    await rehydrateStories(fx.ctx.db)
    const stop = new AbortController()
    let releaseListing!: () => void
    vi.mocked(listInstalledLocal).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseListing = () => resolve([])
        }),
    )

    const step = runStep(phaseOf({ abortSignal: stop.signal }))
    await vi.waitFor(() => expect(listInstalledLocal).toHaveBeenCalled())
    stop.abort()
    releaseListing()

    expect(await step).toEqual({ status: 'aborted' })
  })

  it('returns aborted when a stop lands during a listing that then rejects', async () => {
    await seedPair()
    await rehydrateStories(fx.ctx.db)
    const stop = new AbortController()
    let failListing!: (error: Error) => void
    vi.mocked(listInstalledLocal).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failListing = reject
        }),
    )

    const step = runStep(phaseOf({ abortSignal: stop.signal }))
    await vi.waitFor(() => expect(listInstalledLocal).toHaveBeenCalled())
    stop.abort()
    failListing(new Error('ipc down'))

    expect(await step).toEqual({ status: 'aborted' })
  })

  it('lets a failed read of the installed models escape the close', async () => {
    await seedPair()
    await rehydrateStories(fx.ctx.db)
    vi.mocked(listInstalledLocal).mockRejectedValueOnce(new Error('ipc down'))

    await expect(runStep(phaseOf())).rejects.toThrow('ipc down')
  })

  it("composes the production embed deps under the run's action id", async () => {
    await seedPair()
    await rehydrateStories(fx.ctx.db)
    const stop = new AbortController()
    // A stop inside the composition ends the step at its post-resolve check, before the deps run.
    composeRetrievalEmbedDepsMock.mockImplementationOnce(() => {
      stop.abort()
      return {
        embedTexts: async () => ({ vectors: [], dim: 0 }),
        embedRows: async () => [],
        loadStaleRows: async () => [],
        revalidateRows: async (rows) => ({ staleRows: rows, freshOps: [] }),
      }
    })

    expect(await runStep(phaseOf({ abortSignal: stop.signal }))).toEqual({ status: 'aborted' })

    expect(composeRetrievalEmbedDepsMock).toHaveBeenCalledTimes(1)
    expect(composeRetrievalEmbedDepsMock).toHaveBeenCalledWith(
      expect.objectContaining({ backend: 'local' }),
      ACTION_ID,
    )
  })
})

describe('the range embed bound', () => {
  it.each([
    {
      name: 'a call failure',
      error: () => new EmbedderCallError('embed timed out'),
      reason: 'call',
      staleCount: 2,
    },
    {
      name: 'a cancel',
      error: () => new EmbedderCancelledError('embed cancelled'),
      reason: 'call',
      staleCount: null,
    },
    // As in per-turn retrieval, the expiry replaces a failure's detail, never its reason.
    {
      name: 'an init failure',
      error: () => new EmbedderInitError('model missing'),
      reason: 'init',
      staleCount: 2,
    },
  ])(
    'fails the close, naming the 300 s bound, when the embed outlives it and ends in $name',
    async ({ error, reason, staleCount }) => {
      await seedPair()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      script(async (_rows, signal) => {
        vi.advanceTimersByTime(300_000)
        if (signal?.aborted !== true) throw new Error('expected the bound to have fired')
        throw error()
      })

      expect(await runStep(phaseOf())).toEqual({
        status: 'failed',
        error: {
          kind: 'embedder',
          reason,
          detail: 'embed timed out after 300000ms',
          staleCount,
        },
      })
    },
  )

  it('completes when the bound expires during a resolve that then succeeds, nothing left to embed', async () => {
    await seedPair({ h1: { embedded: true }, h2: { embedded: true } })
    // The model the seeded vectors are stored under, so the resolved deps read the pair back.
    await fx.ctx.db
      .update(stories)
      .set({ settings: { ...STORY_SETTINGS_DEFAULTS, embedding_model_id: MODEL } })
      .where(eq(stories.id, fx.storyId))
    await rehydrateStories(fx.ctx.db)
    vi.mocked(queryRows).mockImplementation(queryAllOn(fx.ctx.db))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const pending: number[] = []
    vi.mocked(listInstalledLocal).mockImplementationOnce(async () => {
      pending.push(vi.getTimerCount())
      vi.advanceTimersByTime(300_000)
      pending.push(vi.getTimerCount())
      return [installedModel(MODEL)]
    })
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({ status: 'completed' })

    expect(pending).toEqual([1, 0])
    expect(closeClustersOf(phase.intermediates)).toEqual([[H1, H2]])
  })

  it('disposes the bound once the embed ends', async () => {
    await seedPair()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let armed = -1
    script(async (rows) => {
      armed = vi.getTimerCount()
      return embedOps(rows)
    })

    expect(await runStep(phaseOf())).toEqual({ status: 'completed' })

    expect(armed).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('the run-time dim probe in the range embed', () => {
  async function seedUnprobedPair(): Promise<void> {
    await seedPair()
    await fx.ctx.db
      .update(stories)
      .set({
        settings: {
          ...STORY_SETTINGS_DEFAULTS,
          embeddingBackend: 'provider',
          embedding_provider_id: 'prov_close',
          embedding_model_id: 'embed-close',
        },
      })
      .where(eq(stories.id, fx.storyId))
    await rehydrateStories(fx.ctx.db)
  }

  it('probes an unprobed provider embedder under the range bound', async () => {
    await seedUnprobedPair()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const probe = vi.fn<RunTimeEmbeddingProbe>(async (_provider, _modelId, signal) => {
      vi.advanceTimersByTime(300_000)
      return { ok: false, kind: 'call', message: signal.aborted ? 'bounded' : 'unbounded' }
    })
    configureRunTimeEmbeddingProbe(probe)

    expect(await runStep(phaseOf())).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'embedder dim probe failed for model embed-close: bounded',
        staleCount: null,
      },
    })
    expect(probe).toHaveBeenCalledTimes(1)
    expect(probe.mock.calls[0]?.[3]).toBe(ACTION_ID)
  })

  it('disposes the bound when a failed probe ends the step before the sync stage', async () => {
    await seedUnprobedPair()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let armed = -1
    configureRunTimeEmbeddingProbe(async () => {
      armed = vi.getTimerCount()
      return { ok: false, kind: 'call', message: 'HTTP 503' }
    })

    expect(await runStep(phaseOf())).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'embedder dim probe failed for model embed-close: HTTP 503',
        staleCount: null,
      },
    })
    expect(armed).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('a stored vector the model cannot use', () => {
  it('fails the close as an embedder failure on a stored vector that is not unit-norm', async () => {
    const doubled = unitAt(0).map((x) => x * 2)
    await seedPair({ h1: { embedded: true, vector: doubled } })
    script()
    const phase = phaseOf()

    expect(await runStep(phase)).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: expect.stringContaining('not unit-norm'),
        staleCount: null,
      },
    })

    expect(closeClustersOf(phase.intermediates)).toEqual([])
  })

  it('fails the close as an embedder failure on a stored blob that is no vector', async () => {
    await seedPair()
    const read = queryAllOn(fx.ctx.db)
    script(undefined, async (query, params) => {
      const rows = await read(query, params)
      return query.startsWith('SELECT id, embedding')
        ? rows.map(([id]) => [id, new Uint8Array(3)])
        : rows
    })

    expect(await runStep(phaseOf())).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'Invalid vector blob length: 3',
        staleCount: null,
      },
    })
  })

  it('lets a fault outside that family escape, never offering an embedder switch for it', async () => {
    await seedPair()
    const read = queryAllOn(fx.ctx.db)
    script(undefined, async (query, params) => {
      if (query.startsWith('SELECT id, embedding')) throw new Error('database is locked')
      return read(query, params)
    })

    await expect(runStep(phaseOf())).rejects.toThrow('database is locked')
  })
})

describe("the clusters on the close's context", () => {
  it('reach a task through clusterOf, though its context was built before the embed ran', async () => {
    await seedPair()
    await seedHappening({
      id: H3,
      title: 'The storm breaks',
      at: fx.entries[5]!.id,
      cast: [MIRA],
      vector: unitAt(2),
    })
    script()
    const seen: (readonly string[] | undefined)[] = []
    const probe: CloseTaskDef & { task: 'happenings' } = {
      task: 'happenings',
      tools: [],
      readFields: {},
      start: async (ctx) => {
        seen.push(ctx.clusterOf(H1), ctx.clusterOf(H3))
        return null
      },
      render: () => {
        throw new Error('the probe task rendered')
      },
    }
    __setCloseAgentSlots({
      before: [
        { kind: 'code', step: embedRangeStep },
        { kind: 'task', def: probe },
      ],
      perPart: [],
      after: [],
    })
    const phase = phaseOf()
    setCloseRange(phase.intermediates, {
      chapterId: 'chap_range_embed',
      startEntryId: fx.entries[0]!.id,
      endEntryId: endEntryId(),
    })
    setCloseParts(phase.intermediates, [
      { part: 1, startEntryId: fx.entries[0]!.id, endEntryId: endEntryId(), tokens: 0 },
    ])
    setCloseModelConfig(phase.intermediates, storeModelConfig())

    const gen = closeAgentPhase(phase)
    let next = await gen.next(undefined)
    while (!next.done) {
      if (next.value.type !== 'close_task_start')
        throw new Error(`the close emitted ${next.value.type}`)
      next = await gen.next(undefined)
    }

    expect(next.value).toEqual({ status: 'completed' })
    expect(seen).toEqual([[H1, H2], undefined])
    expect(closeClustersOf(phase.intermediates)).toEqual([[H1, H2]])
  })
})
