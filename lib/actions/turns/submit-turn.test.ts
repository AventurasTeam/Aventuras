import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import {
  branches,
  deltas,
  emptyEntityState,
  entities,
  pipelineRuns,
  stories,
  storyEntries,
  type NewEntity,
  type StoryEntry,
} from '@/lib/db'
import { getDiagnosticsSnapshot } from '@/lib/diagnostics'
import { startStorySwap } from '@/lib/embedder-swap'
import { definePipeline, getPipeline, PER_TURN_KIND, type PhaseResult } from '@/lib/pipeline'
import { runRetrieval } from '@/lib/retrieval'
import { retrievalFailure, retrievalSuccess } from '@/lib/retrieval/__tests__/outcome'
import {
  currentStoryStore,
  entitiesStore,
  entriesStore,
  generationStore,
  hydrateAppSettings,
  undoRedoStore,
} from '@/lib/stores'

import {
  branchEntries,
  openStory,
  sseFetch,
  STORY_DEFINITION,
  STORY_SETTINGS,
  WORKING_CONFIG,
} from './__tests__/fixtures'
import { submitTurn } from './submit-turn'
import { expectRan, makeHarness, resetSingletons } from '../../pipeline/__tests__/harness'
import { __redoGroupForTest } from '../delta/redo'
import { setBranchLead } from '../stories/set-lead'

// The retrieval phase's own coverage lives in per-turn-retrieval.test.ts; here
// it only has to let the turn through, and its real pass would reach for a DB
// bridge this harness has no counterpart for.
vi.mock('@/lib/retrieval', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, runRetrieval: vi.fn(async () => OK_RETRIEVAL) }
})

// The retrieval phase resolves the story's embedder live; no bridge exists here to list through.
vi.mock('@/lib/embedder/local/runtime', async (importOriginal) => {
  const { installedModel } = await import('@/lib/embedder/__tests__/installed-fixtures')
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    listInstalledLocal: vi.fn(async () => [installedModel('Xenova/all-MiniLM-L6-v2')]),
  }
})

vi.mock('../embedder-swap/engine', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, startSwap: vi.fn(async () => 'completed' as const) }
})

// Lets a test observe the turn reaching the settle boundary; the real settle still runs.
const settleProbe = vi.hoisted(() => ({ onEnter: null as (() => void) | null }))

vi.mock('../delta/apply-delta-action', async (importOriginal) => {
  const actual = await importOriginal<
    Record<string, unknown> & { settleUserWrites: () => Promise<void> }
  >()
  return {
    ...actual,
    settleUserWrites: () => {
      const enter = settleProbe.onEnter
      settleProbe.onEnter = null
      enter?.()
      return actual.settleUserWrites()
    },
  }
})

const OK_RETRIEVAL = retrievalSuccess()

// The one shape that needs no lead (principles.md → Mode, lead, and narration).
async function reshapeToCreativeThird(
  db: Awaited<ReturnType<typeof makeHarness>>['db'],
): Promise<void> {
  const definition = { ...STORY_DEFINITION, mode: 'creative' as const, narration: 'third' as const }
  await db.update(stories).set({ definition }).where(eq(stories.id, 's1'))
  const open = currentStoryStore.getCurrentStory()
  if (open == null) throw new Error('story not open')
  currentStoryStore.set({ ...open, definition })
}

describe('submitTurn', () => {
  beforeEach(() => {
    resetSingletons()
    vi.stubGlobal('fetch', sseFetch(['A reply.']))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    resetSingletons()
  })

  it('registers a four-phase pill-and-banner hard-gate per-turn pipeline', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)

    await submitTurn({ storyId: 's1', branchId: 'b1' }, { content: 'x', composerMode: 'do' }, ctx)

    const pipeline = getPipeline(PER_TURN_KIND)
    expect(pipeline.kind).toBe(PER_TURN_KIND)
    expect(pipeline.phases).toHaveLength(4)
    expect(pipeline.affordance).toBe('pill-and-banner')
    expect(pipeline.gateBehavior).toBe('hard-gate')
    expect(pipeline.concurrencyPolicy.blockedBy).toEqual([
      PER_TURN_KIND,
      PERIODIC_CLASSIFIER_KIND,
      'chapter-close',
    ])
  })

  // A swap owns the vec tables: the turn's sync stage would embed under the
  // story's current model and clear embedding_stale on rows phase 2 deletes.
  it('refuses a turn while a swap is pending, before writing the user action', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const open = currentStoryStore.getCurrentStory()
    if (open == null) throw new Error('story not open')
    currentStoryStore.set({
      ...open,
      settings: { ...open.settings, embedding_swap_target: 'bge-m3' },
    })

    const result = await submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'Hello there', composerMode: 'say' },
      ctx,
    )

    expect(result).toEqual({ outcome: 'rejected', blockedBy: 'embedder-swap', converged: true })
    expect(branchEntries('b1')).toEqual([])
    const rows = await db.select().from(storyEntries).where(eq(storyEntries.branchId, 'b1'))
    expect(rows).toEqual([])
  })

  // principles.md → Composer mode: a branch without the lead it needs can't take a turn.
  it('refuses a turn on a branch that needs a lead and has none, writing nothing', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1', { lead: false })
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const result = await submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'I draw my blade.', composerMode: 'do' },
      ctx,
    )

    expect(result).toEqual({ outcome: 'rejected', blockedBy: 'lead-missing', converged: true })
    expect(await db.select().from(storyEntries).where(eq(storyEntries.branchId, 'b1'))).toEqual([])
    expect(await db.select().from(deltas).where(eq(deltas.branchId, 'b1'))).toEqual([])
    expect(await db.select().from(pipelineRuns)).toEqual([])
    expect(generationStore.getTxState().pendingTurns.size).toBe(0)
  })

  it('takes a turn on a creative third-person branch with no lead', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1', { lead: false })
    await reshapeToCreativeThird(db)
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const result = await submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'The rain keeps on.', composerMode: 'free' },
      ctx,
    )

    expect(expectRan(result).outcome).toBe('completed')
    const kinds = branchEntries('b1')
      .sort((a, b) => a.position - b.position)
      .map((e) => e.kind)
    expect(kinds).toEqual(['user_action', 'ai_reply'])
  })

  it('rejects a swap requested while a turn is waiting to commit its user action', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)

    let writeStarted!: () => void
    const started = new Promise<void>((resolve) => {
      writeStarted = resolve
    })
    let releaseWrite!: () => void
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve
    })
    let gateNextTransaction = true
    const turnCtx = {
      ...ctx,
      runInTransaction: async (ops: Parameters<typeof ctx.runInTransaction>[0]) => {
        if (gateNextTransaction) {
          gateNextTransaction = false
          writeStarted()
          await writeGate
        }
        return ctx.runInTransaction(ops)
      },
    }

    const turn = submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'Hello there', composerMode: 'say' },
      turnCtx,
    )
    await started

    const swap = startStorySwap(
      's1',
      { modelId: STORY_SETTINGS.embedding_model_id, backend: 'local' },
      ctx,
    )
    const swapResult = await swap.finally(releaseWrite)
    expectRan(await turn)
    expect(swapResult).toEqual({ status: 'rejected', reason: 'generation in flight' })
  })

  it('completes a turn: persists the user action and the streamed AI reply', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const result = expectRan(
      await submitTurn(
        { storyId: 's1', branchId: 'b1' },
        { content: 'Hello there', composerMode: 'say' },
        ctx,
      ),
    )

    expect(result.outcome).toBe('completed')
    const rows = branchEntries('b1').sort((a, b) => a.position - b.position)
    expect(rows.map((r) => ({ kind: r.kind, content: r.content, position: r.position }))).toEqual([
      { kind: 'user_action', content: 'Hello there', position: 1 },
      { kind: 'ai_reply', content: 'A reply.', position: 2 },
    ])

    const [reply] = await ctx.db
      .select()
      .from(storyEntries)
      .where(and(eq(storyEntries.branchId, 'b1'), eq(storyEntries.kind, 'ai_reply')))
    expect(reply?.metadata?.sceneEntities).toEqual([])
    expect(reply?.metadata?.currentLocationId).toBeNull()
    expect(typeof reply?.metadata?.model).toBe('string')
  })

  // data-model.md → Survival anchor: a foreground turn anchors its entry's create to the turn.
  it('anchors the user_action create on the entry it creates', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)

    expectRan(
      await submitTurn(
        { storyId: 's1', branchId: 'b1' },
        { content: 'Hello there', composerMode: 'say' },
        ctx,
      ),
    )

    const [userAction] = await db
      .select({ id: storyEntries.id })
      .from(storyEntries)
      .where(and(eq(storyEntries.branchId, 'b1'), eq(storyEntries.kind, 'user_action')))
    const creates = await db
      .select({ entryId: deltas.entryId, source: deltas.source })
      .from(deltas)
      .where(
        and(
          eq(deltas.branchId, 'b1'),
          eq(deltas.targetTable, 'story_entries'),
          eq(deltas.targetId, userAction.id),
          eq(deltas.op, 'create'),
        ),
      )
    expect(creates).toEqual([{ entryId: userAction.id, source: 'user_edit' }])
  })

  it('inherits scene state from the tail entry onto the user_action, and the ai_reply inherits it too', async () => {
    const { ctx, db } = await makeHarness()
    const opening: StoryEntry = {
      id: 'seed-opening',
      branchId: 'b1',
      position: 1,
      kind: 'opening',
      content: 'The keep looms over the valley.',
      contentTokens: null,
      chapterId: null,
      metadata: {
        sceneEntities: ['char_00000000-0000-4000-8000-000000000001'],
        currentLocationId: 'loc_00000000-0000-4000-8000-000000000002',
        worldTime: 5,
      },
      createdAt: 1,
    }
    await ctx.db.insert(storyEntries).values(opening)
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [opening])
    await hydrateAppSettings(async () => WORKING_CONFIG)

    await submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'I look around.', composerMode: 'do' },
      ctx,
    )

    const [ua] = await ctx.db
      .select()
      .from(storyEntries)
      .where(and(eq(storyEntries.branchId, 'b1'), eq(storyEntries.kind, 'user_action')))
    expect(ua?.metadata?.worldTime).toBe(5)
    expect(ua?.metadata?.sceneEntities).toEqual(['char_00000000-0000-4000-8000-000000000001'])
    expect(ua?.metadata?.currentLocationId).toBe('loc_00000000-0000-4000-8000-000000000002')

    const [reply] = await ctx.db
      .select()
      .from(storyEntries)
      .where(and(eq(storyEntries.branchId, 'b1'), eq(storyEntries.kind, 'ai_reply')))
    expect(reply?.metadata?.worldTime).toBe(5)
    expect(reply?.metadata?.sceneEntities).toEqual(['char_00000000-0000-4000-8000-000000000001'])
    expect(reply?.metadata?.currentLocationId).toBe('loc_00000000-0000-4000-8000-000000000002')
  })

  it('inherits worldTime from the last non-system entry when a system tail lingers', async () => {
    const { ctx, db } = await makeHarness()
    const opening: StoryEntry = {
      id: 'seed-opening',
      branchId: 'b1',
      position: 1,
      kind: 'opening',
      content: 'The keep looms over the valley.',
      contentTokens: null,
      chapterId: null,
      metadata: { sceneEntities: [], currentLocationId: null, worldTime: 5 },
      createdAt: 1,
    }
    // An un-cleared failure singleton (metadata null) sitting at the tail —
    // only reachable via a submitTurn caller that skips the reader's
    // clear-system-tail step; worldTime must not reset to 0 from it.
    const systemTail: StoryEntry = {
      id: 'seed-system',
      branchId: 'b1',
      position: 2,
      kind: 'system',
      content: 'Generation failed.',
      contentTokens: null,
      chapterId: null,
      metadata: null,
      createdAt: 2,
    }
    await ctx.db.insert(storyEntries).values([opening, systemTail])
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [opening, systemTail])
    await hydrateAppSettings(async () => WORKING_CONFIG)

    await submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'I look around.', composerMode: 'do' },
      ctx,
    )

    const [ua] = await ctx.db
      .select()
      .from(storyEntries)
      .where(and(eq(storyEntries.branchId, 'b1'), eq(storyEntries.kind, 'user_action')))
    expect(ua?.metadata?.worldTime).toBe(5)
    expect(ua?.position).toBe(3)
  })

  describe('the lead stamp', () => {
    const KAEL = 'char_00000000-0000-4000-8000-000000000001'
    const MIRA = 'char_00000000-0000-4000-8000-000000000002'

    function character(id: string, name: string, isLead: 0 | 1): NewEntity {
      return {
        id,
        branchId: 'b1',
        kind: 'character',
        name,
        status: 'active',
        injectionMode: 'auto',
        state: emptyEntityState('character'),
        isLead,
        createdAt: 1,
        updatedAt: 1,
      }
    }

    async function seedCast(
      db: Awaited<ReturnType<typeof makeHarness>>['db'],
      lead: string | null,
    ): Promise<void> {
      await db
        .insert(entities)
        .values([
          character(KAEL, 'Kael', lead === KAEL ? 1 : 0),
          character(MIRA, 'Mira', lead === MIRA ? 1 : 0),
        ])
      entitiesStore.hydrate('b1', (await db.select().from(entities)) as never)
    }

    async function entryOfKind(
      db: Awaited<ReturnType<typeof makeHarness>>['db'],
      kind: 'user_action' | 'ai_reply',
    ) {
      const [row] = await db
        .select()
        .from(storyEntries)
        .where(and(eq(storyEntries.branchId, 'b1'), eq(storyEntries.kind, kind)))
      return row
    }

    it("stamps the user action, and its reply, with the branch's flagged lead", async () => {
      const { ctx, db } = await makeHarness()
      await openStory(db, 's1', 'b1', { lead: false })
      await seedCast(db, MIRA)
      entriesStore.hydrate('b1', [])
      await hydrateAppSettings(async () => WORKING_CONFIG)

      expectRan(
        await submitTurn(
          { storyId: 's1', branchId: 'b1' },
          { content: 'I look around.', composerMode: 'do' },
          ctx,
        ),
      )

      expect((await entryOfKind(db, 'user_action'))?.metadata?.leadId).toBe(MIRA)
      expect((await entryOfKind(db, 'ai_reply'))?.metadata?.leadId).toBe(MIRA)
    })

    it('stamps the user action and its reply alike when a lead set is still writing at Send', async () => {
      const { ctx, db } = await makeHarness()
      await db.update(stories).set({ status: 'active' }).where(eq(stories.id, 's1'))
      await openStory(db, 's1', 'b1', { lead: false })
      await seedCast(db, KAEL)
      entriesStore.hydrate('b1', [])
      await hydrateAppSettings(async () => WORKING_CONFIG)

      // The set passed its gate before Send and its transaction hasn't opened; the test opens it
      // once Send is blocked on the settle, which is the only thing holding the user_action's read.
      let dispatched!: () => void
      const hasDispatched = new Promise<void>((resolve) => {
        dispatched = resolve
      })
      let release!: () => void
      const released = new Promise<void>((resolve) => {
        release = resolve
      })
      // A failed or timed-out test still frees the gated write, or its row lock outlives the test.
      onTestFinished(() => {
        settleProbe.onEnter = null
        release()
      })
      const setCtx: typeof ctx = {
        ...ctx,
        runInTransaction: async (fn) => {
          dispatched()
          await released
          return ctx.runInTransaction(fn)
        },
      }
      let written = false
      const setting = setBranchLead('b1', MIRA, setCtx).then((result) => {
        written = true
        return result
      })
      await hasDispatched
      let atSettle = false
      const reachedSettle = new Promise<void>((resolve) => {
        settleProbe.onEnter = () => {
          atSettle = true
          resolve()
        }
      })

      // A dropped settle reaches the turn's run, whose own settle waits on the set: the run's start
      // ends the race, so the assertions below fail instead of the test hanging.
      const runStarted = new Promise<void>((resolve) => {
        const off = generationStore.subscribe(() => {
          if (generationStore.getTxState().runs.size === 0) return
          off()
          resolve()
        })
        onTestFinished(off)
      })

      const turning = submitTurn(
        { storyId: 's1', branchId: 'b1' },
        { content: 'I look around.', composerMode: 'do' },
        ctx,
      )
      await Promise.race([reachedSettle, turning, runStarted])
      expect(atSettle).toBe(true)
      expect(written).toBe(false)
      release()

      expect(await setting).toEqual({ status: 'ok' })
      expectRan(await turning)
      expect((await entryOfKind(db, 'user_action'))?.metadata?.leadId).toBe(MIRA)
      expect((await entryOfKind(db, 'ai_reply'))?.metadata?.leadId).toBe(MIRA)
    })

    it("authors the stamp: a branch with no lead doesn't carry the stamped tail's", async () => {
      const { ctx, db } = await makeHarness()
      const tail: StoryEntry = {
        id: 'seed-stamped',
        branchId: 'b1',
        position: 1,
        kind: 'opening',
        content: 'The keep looms over the valley.',
        contentTokens: null,
        chapterId: null,
        metadata: { sceneEntities: [KAEL], currentLocationId: null, worldTime: 5, leadId: KAEL },
        createdAt: 1,
      }
      await ctx.db.insert(storyEntries).values(tail)
      await openStory(db, 's1', 'b1', { lead: false })
      await reshapeToCreativeThird(db)
      await seedCast(db, null)
      entriesStore.hydrate('b1', [tail])
      await hydrateAppSettings(async () => WORKING_CONFIG)

      expectRan(
        await submitTurn(
          { storyId: 's1', branchId: 'b1' },
          { content: 'I look around.', composerMode: 'do' },
          ctx,
        ),
      )

      expect((await entryOfKind(db, 'user_action'))?.metadata).toMatchObject({ worldTime: 5 })
      expect((await entryOfKind(db, 'user_action'))?.metadata).not.toHaveProperty('leadId')
      expect((await entryOfKind(db, 'ai_reply'))?.metadata).not.toHaveProperty('leadId')
    })

    it('leaves the stamp absent on a creative third-person branch with no lead', async () => {
      const { ctx, db } = await makeHarness()
      await openStory(db, 's1', 'b1', { lead: false })
      await reshapeToCreativeThird(db)
      await seedCast(db, null)
      entriesStore.hydrate('b1', [])
      await hydrateAppSettings(async () => WORKING_CONFIG)

      expectRan(
        await submitTurn(
          { storyId: 's1', branchId: 'b1' },
          { content: 'The rain keeps on.', composerMode: 'free' },
          ctx,
        ),
      )

      expect((await entryOfKind(db, 'user_action'))?.metadata).not.toHaveProperty('leadId')
      expect((await entryOfKind(db, 'ai_reply'))?.metadata).not.toHaveProperty('leadId')
    })
  })

  it('positions the new user action at MAX(position)+1, not the store row count', async () => {
    const { ctx, db } = await makeHarness()
    // Non-contiguous tail: gaps mean the store's row count (4) is LOWER than the
    // real MAX(position) (5), so a count-based position would collide at 5.
    const seeded: StoryEntry[] = [1, 2, 3, 5].map((position) => ({
      id: `seed-${position}`,
      branchId: 'b1',
      position,
      kind: position === 1 ? 'opening' : 'ai_reply',
      content: `seed ${position}`,
      contentTokens: null,
      chapterId: null,
      metadata: null,
      createdAt: position,
    }))
    for (const row of seeded) await ctx.db.insert(storyEntries).values(row)
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', seeded)
    await hydrateAppSettings(async () => WORKING_CONFIG)

    await submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'next', composerMode: 'do' },
      ctx,
    )

    const userAction = branchEntries('b1').find((e) => e.kind === 'user_action')
    expect(userAction?.position).toBe(6)
    const aiReply = branchEntries('b1').find(
      (e) => e.kind === 'ai_reply' && !e.id.startsWith('seed-'),
    )
    expect(aiReply?.position).toBe(7)
  })

  it('assigns distinct positions to two turns submitted concurrently on the same branch', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const [a, b] = await Promise.all([
      submitTurn({ storyId: 's1', branchId: 'b1' }, { content: 'first', composerMode: 'do' }, ctx),
      submitTurn({ storyId: 's1', branchId: 'b1' }, { content: 'second', composerMode: 'do' }, ctx),
    ])
    expectRan(a)
    expectRan(b)

    const userActions = branchEntries('b1').filter((e) => e.kind === 'user_action')
    expect(userActions).toHaveLength(2)
    // Every entry in the branch must land at a unique position — a race on the
    // MAX(position)+1 read would otherwise collide both turns on the same slot.
    const positions = branchEntries('b1').map((e) => e.position)
    expect(new Set(positions).size).toBe(positions.length)
  })

  it('refuses a queued turn when a swap marker appears before the queue advances', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)

    let phaseStarted!: () => void
    const started = new Promise<void>((resolve) => {
      phaseStarted = resolve
    })
    let releaseTurn!: () => void
    const turnGate = new Promise<void>((resolve) => {
      releaseTurn = resolve
    })
    definePipeline({
      kind: PER_TURN_KIND,
      phases: [
        {
          name: 'p',
          run: async function* (): AsyncGenerator<never, PhaseResult> {
            phaseStarted()
            await turnGate
            return { status: 'completed' }
          },
        },
      ],
      concurrencyPolicy: { blockedBy: [PER_TURN_KIND] },
      affordance: 'pill-only',
      gateBehavior: 'hard-gate',
    })

    const first = submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'first', composerMode: 'do' },
      ctx,
    )
    await started

    const second = submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'second', composerMode: 'do' },
      ctx,
    )

    const open = currentStoryStore.getCurrentStory()
    if (open == null) throw new Error('story not open')
    currentStoryStore.set({
      ...open,
      settings: { ...open.settings, embedding_swap_target: 'bge-m3' },
    })
    releaseTurn()
    expectRan(await first)
    await expect(second).resolves.toEqual({
      outcome: 'rejected',
      blockedBy: 'embedder-swap',
      converged: true,
    })
    expect(
      branchEntries('b1')
        .filter((entry) => entry.kind === 'user_action')
        .map((entry) => entry.content),
    ).toEqual(['first'])
  })

  const pendingOn = (branchId: string) =>
    [...generationStore.getTxState().pendingTurns].filter((t) => t.branchId === branchId).length

  // Self-blocking policy + a gated phase: b1's turn stays reserved and in-flight until
  // `release`, so a b2 submit's admission is rejected — the path runPipeline can take
  // before any run reserves, which abortRun's usual delta-reversal never sees.
  async function holdAdmissionOnB1() {
    const { ctx, db } = await makeHarness()
    await db.insert(branches).values({ id: 'b2', storyId: 's1', name: 'm2', createdAt: 1 })
    entriesStore.hydrate('b1', [])
    entriesStore.hydrate('b2', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)
    let phaseStarted!: () => void
    const started = new Promise<void>((r) => {
      phaseStarted = r
    })
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    definePipeline({
      kind: PER_TURN_KIND,
      phases: [
        {
          name: 'p',
          run: async function* (): AsyncGenerator<never, PhaseResult> {
            phaseStarted()
            await gate
            return { status: 'completed' }
          },
        },
      ],
      concurrencyPolicy: { blockedBy: [PER_TURN_KIND] },
      affordance: 'pill-only',
      gateBehavior: 'hard-gate',
    })
    const first = submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'first', composerMode: 'do' },
      ctx,
    )
    await started
    return { ctx, db, release, first }
  }

  it('reverses the user_action and leaves no orphan when pipeline admission is rejected', async () => {
    const { ctx, release, first } = await holdAdmissionOnB1()

    const second = await submitTurn(
      { storyId: 's1', branchId: 'b2' },
      { content: 'second', composerMode: 'do' },
      ctx,
    )
    expect(second).toEqual({ outcome: 'rejected', blockedBy: PER_TURN_KIND, converged: true })
    expect(branchEntries('b2')).toHaveLength(0)
    // No run ever registered, so only the turn's own exit ends its mark.
    expect(pendingOn('b2')).toBe(0)

    release()
    expectRan(await first)
  })

  // generation-pipeline.md → Gate derivation as a selector: no gap for a reversal to refuse it.
  describe('pending turn mark', () => {
    it('marks the turn from before its user_action write until its run registers', async () => {
      const { ctx, release, first } = await holdAdmissionOnB1()
      release()
      expectRan(await first)

      const seen: { pending: number; running: boolean; blocked: boolean }[] = []
      const look = () =>
        seen.push({
          pending: pendingOn('b1'),
          running: [...generationStore.getTxState().runs.values()].some(
            (r) => r.kind === PER_TURN_KIND,
          ),
          blocked: generationStore.isUserEditBlocked(),
        })
      let watched = false
      const turnCtx = {
        ...ctx,
        runInTransaction: async (ops: Parameters<typeof ctx.runInTransaction>[0]) => {
          if (!watched) {
            watched = true
            look()
          }
          return ctx.runInTransaction(ops)
        },
      }
      const unsubscribe = generationStore.subscribe(() => {
        if (pendingOn('b1') === 0) look()
      })
      expectRan(
        await submitTurn(
          { storyId: 's1', branchId: 'b1' },
          { content: 'third', composerMode: 'do' },
          turnCtx,
        ),
      )
      unsubscribe()
      // At the user_action write: marked, gate up, no run yet. Once the mark drops: the run is in.
      expect(seen[0]).toEqual({ pending: 1, running: false, blocked: true })
      expect(seen[1]).toEqual({ pending: 0, running: true, blocked: true })
    })

    it('leaves a second Send queued behind the first unmarked until the first has run', async () => {
      const { ctx, release, first } = await holdAdmissionOnB1()
      expect(pendingOn('b1')).toBe(0)
      const second = submitTurn(
        { storyId: 's1', branchId: 'b1' },
        { content: 'second', composerMode: 'do' },
        ctx,
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(pendingOn('b1')).toBe(0)
      release()
      expectRan(await first)
      expectRan(await second)
      expect(pendingOn('b1')).toBe(0)
    })
  })

  // A refused turn reserved no run, so boot recovery has no marker to retry: an uncommitted
  // reversal leaves the user_action standing, and `converged` tells the reader not to resubmit it.
  it.each([
    { stage: 'before it commits', committed: false, standing: 1, level: 'error' },
    { stage: 'in the store sync after it commits', committed: true, standing: 0, level: 'warn' },
  ] as const)(
    'rejects a refused turn whose reversal fails $stage, converged only once it committed',
    async ({ committed, standing, level }) => {
      const { ctx, db, release, first } = await holdAdmissionOnB1()
      let restorePatch = () => {}
      // The reversal's prune is the only write in this submit that deletes from the log.
      const reversalFails = {
        ...ctx,
        runInTransaction: async (ops: Parameters<typeof ctx.runInTransaction>[0]) => {
          const isReversal = ops.some((op) => /^delete from "deltas"/i.test(op.sql))
          if (isReversal && !committed) throw new Error('database is locked')
          const result = await ctx.runInTransaction(ops)
          if (isReversal) {
            const spy = vi.spyOn(entriesStore, 'patch').mockImplementation(() => {
              throw new Error('store sync boom')
            })
            restorePatch = () => spy.mockRestore()
          }
          return result
        },
      }

      const second = await submitTurn(
        { storyId: 's1', branchId: 'b2' },
        { content: 'second', composerMode: 'do' },
        reversalFails,
      ).finally(() => restorePatch())

      expect(second).toMatchObject({ outcome: 'rejected', converged: committed })
      const rows = await db.select().from(storyEntries).where(eq(storyEntries.branchId, 'b2'))
      expect(rows).toHaveLength(standing)
      const log = getDiagnosticsSnapshot().logEntries.find(
        (e) => e.kind === 'action_layer.submit_rejected_reversal_failed',
      )
      expect(log?.fields.committed).toBe(committed)
      expect(log?.level).toBe(level)

      release()
      expectRan(await first)
    },
  )

  it('clears the redo stack on success (a new turn is a new unrelated action)', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b1'))
    expect(undoRedoStore.hasRedo('b1')).toBe(true)

    await submitTurn({ storyId: 's1', branchId: 'b1' }, { content: 'x', composerMode: 'do' }, ctx)

    expect(undoRedoStore.hasRedo('b1')).toBe(false)
  })

  it('fails the turn and writes no ai_reply when the provider stream errors', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)
    // Matches the live "TypeError: Failed to fetch" — a network reject, not an
    // HTTP error status.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )

    const result = expectRan(
      await submitTurn(
        { storyId: 's1', branchId: 'b1' },
        { content: 'Hello', composerMode: 'say' },
        ctx,
      ),
    )

    expect(result.outcome).toBe('failed')
    expect(result.error).toEqual(expect.objectContaining({ kind: 'provider', reason: 'network' }))
    // No empty ai_reply lands (the bug), and the whole turn reverses on failure:
    // the user_action shares the turn's actionId (C6), so abortRun's
    // reverse-replay drops it too — same clean-rollback path as preflight
    // failure. The composer preserves the text for retry, not a persisted row.
    expect(branchEntries('b1')).toHaveLength(0)
  })

  it('blocks the turn and reverses the user action when the retrieval pass fails', async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => WORKING_CONFIG)
    vi.mocked(runRetrieval).mockResolvedValueOnce(
      retrievalFailure({ reason: 'call', detail: 'embedder session died', staleCount: 3 }),
    )

    const result = expectRan(
      await submitTurn(
        { storyId: 's1', branchId: 'b1' },
        { content: 'Hello there', composerMode: 'say' },
        ctx,
      ),
    )

    // The blocking half of "embed failure is blocking" (model-management.md →
    // Embed failure is blocking): the turn dies before the narrative call, and
    // the already-committed user_action reverses with the rest of the run.
    expect(result.outcome).toBe('failed')
    expect(result.error).toEqual({
      kind: 'embedder',
      reason: 'call',
      detail: 'embedder session died',
      staleCount: 3,
    })
    expect(branchEntries('b1')).toHaveLength(0)
  })

  it('halts at preflight when no narrative profile resolves, reversing the user action too', async () => {
    const { ctx } = await makeHarness()
    entriesStore.hydrate('b1', [])
    await hydrateAppSettings(async () => ({ ...WORKING_CONFIG, profiles: [] }))

    const result = expectRan(
      await submitTurn(
        { storyId: 's1', branchId: 'b1' },
        { content: 'Hello there', composerMode: 'say' },
        ctx,
      ),
    )

    expect(result.outcome).toBe('failed')
    expect(result.error?.kind).toBe('config-resolver')
    // The user_action's delta shares the turn's actionId (C6), so abortRun's
    // actionId-scoped reverseReplayDeltas reverses it along with the run's own
    // partial writes: a failure before the stream reverses the whole turn.
    expect(branchEntries('b1')).toHaveLength(0)
  })
})
