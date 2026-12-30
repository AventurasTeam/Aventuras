import { asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import {
  branches,
  chapters,
  characterRelationships,
  deltas,
  entities,
  happeningAwareness,
  happeningInvolvements,
  happenings,
  pipelineRuns,
  stories,
  storyEntries,
  translations,
  type DbCtx,
  type Delta,
  type NewEntity,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  chaptersStore,
  characterRelationshipsStore,
  entitiesStore,
  entriesStore,
  happeningAwarenessStore,
  happeningInvolvementsStore,
  happeningsStore,
  resetAllStores,
  translationsStore,
  undoRedoStore,
} from '@/lib/stores'

import { applyDeltaAction, applyDeltaActionGroupWithOutcomes } from './apply-delta-action'
import { reverseCloseForRerun, reverseRunGroup } from './rerun-journal'
import { readChapterCloseGroups } from '../chapters/close-groups'
import { removeChapter } from '../chapters/remove-chapter'
import { deleteEntityRow } from '../row-delete/delete-entity'
import { deleteRow } from '../row-delete/delete-row'
import { forkBranchCore } from '../stories/fork-branch'
import { shownCounts } from '../story-entries/__tests__/shown-counts'
import {
  resolveSweep,
  rollbackToEntry,
  updateStoryEntryContent,
} from '../story-entries/operational'
import { redoLastAction, undoLastAction } from '../story-entries/undo'
import type { PipelineAction } from '../types'
import { resolveCollision } from '../world/resolve-collision'

const RUNS = 20
const STEPS = 45
const B = 'b1'
const LINK_TABLES = {
  happening_involvements: happeningInvolvements,
  happening_awareness: happeningAwareness,
  character_relationships: characterRelationships,
  translations,
}
type LinkTable = keyof typeof LINK_TABLES
const PAYLOAD_KEYS: readonly [string, LinkTable][] = [
  ['involvements', 'happening_involvements'],
  ['awareness', 'happening_awareness'],
  ['relationships', 'character_relationships'],
  ['translations', 'translations'],
]

type Row = Record<string, unknown> & { id: string }
type World = Record<LinkTable | 'entities' | 'happenings' | 'chapters' | 'story_entries', Row[]>

let ctx: DbCtx

function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const at = { branchId: B, createdAt: 1, updatedAt: 1 }

const character = (id: string, partner?: string): NewEntity => ({
  ...at,
  id,
  kind: 'character',
  name: partner === undefined ? id : 'Kael',
  status: 'active',
  injectionMode: 'auto',
  ...(partner === undefined
    ? {}
    : {
        nameCollisionFlag: 1,
        nameCollisionPartnerId: partner,
        nameCollisionReason: 'ambiguous',
      }),
})

const translated = (
  id: string,
  targetKind: 'entity' | 'happening' | 'character_relationship',
  targetId: string,
) => ({ ...at, id, targetKind, targetId, field: 'name', language: 'es', translatedText: id })

/**
 * A branch whose every link was written outside the log. None has a create to reverse, so whatever
 * runs, each is live or in the payload of the one delete that took it.
 */
async function open(): Promise<ReadonlySet<string>> {
  resetAllStores()
  undoRedoStore.__reset()
  const t = await createTestDb()
  ctx = { db: t.db, runInTransaction: t.runInTransaction }
  const { db } = ctx
  await db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
  await db.insert(branches).values({ id: B, storyId: 's1', name: 'm', createdAt: 1 })
  await db
    .insert(entities)
    .values([
      character('char_a', 'char_b'),
      character('char_b', 'char_a'),
      character('char_c'),
      character('char_d'),
    ])
  const haps = ['hap_1', 'hap_2', 'hap_3']
  await db.insert(happenings).values(haps.map((id) => ({ ...at, id, title: id })))
  const casts = haps.flatMap((happeningId) =>
    ['char_a', 'char_c'].map((who) => ({
      happeningId,
      who,
      key: `${happeningId}_${who}`,
    })),
  )
  await db.insert(happeningInvolvements).values(
    casts.map(({ happeningId, who, key }) => ({
      id: `inv_${key}`,
      branchId: B,
      happeningId,
      entityId: who,
      role: key,
    })),
  )
  await db.insert(happeningAwareness).values(
    casts.map(({ happeningId, who, key }) => ({
      id: `aw_${key}`,
      branchId: B,
      happeningId,
      characterId: who,
      source: key,
    })),
  )
  await db.insert(characterRelationships).values(
    [
      ['char_a', 'char_c'],
      ['char_c', 'char_d'],
    ].map(([aId, bId]) => ({ ...at, id: `rel_${aId}_${bId}`, aId, bId, kind: 'ally' })),
  )
  await db
    .insert(translations)
    .values([
      translated('tr_ent', 'entity', 'char_c'),
      translated('tr_hap', 'happening', 'hap_2'),
      translated('tr_rel', 'character_relationship', 'rel_char_c_char_d'),
    ])
  const w = await world()
  entitiesStore.hydrate(B, w.entities as never)
  happeningsStore.hydrate(B, w.happenings as never)
  happeningInvolvementsStore.hydrate(B, w.happening_involvements as never)
  happeningAwarenessStore.hydrate(B, w.happening_awareness as never)
  characterRelationshipsStore.hydrate(B, w.character_relationships as never)
  translationsStore.hydrate(B, w.translations as never)
  chaptersStore.hydrate(B, [])
  entriesStore.hydrate(B, [])
  return new Set(
    Object.keys(LINK_TABLES).flatMap((table) => w[table as LinkTable].map((r) => r.id)),
  )
}

async function world(branchId = B): Promise<World> {
  const tables = { entities, happenings, chapters, story_entries: storyEntries, ...LINK_TABLES }
  const read = Object.entries(tables).map(async ([name, table]) => {
    const rows = await ctx.db.select().from(table).where(eq(table.branchId, branchId))
    return [name, (rows as Row[]).sort((a, b) => (a.id < b.id ? -1 : 1))]
  })
  return Object.fromEntries(await Promise.all(read)) as World
}

async function log(branchId = B): Promise<Delta[]> {
  return (await ctx.db
    .select()
    .from(deltas)
    .where(eq(deltas.branchId, branchId))
    .orderBy(asc(deltas.logPosition))) as Delta[]
}

type Place = { readonly table: string; readonly row: Row }

const isLinkTable = (table: string) => Object.hasOwn(LINK_TABLES, table)
const endsOf = (row: Row) =>
  ['happeningId', 'entityId', 'characterId', 'aId', 'bId', 'targetId'].flatMap(
    (column) => (row[column] as string | undefined) ?? [],
  )
const pairOf = ({ table, row }: Place) => [table, ...endsOf(row)].join(' ')

const liveLinks = (w: World): Place[] =>
  Object.keys(LINK_TABLES).flatMap((table) => w[table as LinkTable].map((row) => ({ table, row })))

/** Every link, live or in a delete's payload. */
function places(w: World, logged: readonly Delta[]): Place[] {
  const held = logged
    .filter((d) => d.op === 'delete')
    .flatMap((d) => [
      ...(isLinkTable(d.targetTable) ? [{ table: d.targetTable, row: d.undoPayload as Row }] : []),
      ...PAYLOAD_KEYS.flatMap(([key, table]) =>
        ((d.undoPayload?.[key] as Row[] | undefined) ?? []).map((row) => ({ table, row })),
      ),
    ])
  return [...liveLinks(w), ...held]
}

/**
 * Each live link names live rows, each link is in one place at most, one of the opening world in
 * exactly one, and every write to a link left in the log is to one that is somewhere.
 */
async function expectLinksKept(opening: ReadonlySet<string>, branchId = B): Promise<void> {
  const w = await world(branchId)
  const logged = await log(branchId)
  const live = new Set(
    [w.entities, w.happenings, w.character_relationships].flatMap((rows) => rows.map((r) => r.id)),
  )
  expect(liveLinks(w).filter(({ row }) => !endsOf(row).every((id) => live.has(id)))).toEqual([])

  const ids = places(w, logged).map(({ row }) => row.id)
  const known = new Set(ids)
  expect(known.size).toBe(ids.length)
  expect(ids.filter((id) => opening.has(id)).sort()).toEqual([...opening].sort())
  const strays = logged.filter((d) => isLinkTable(d.targetTable) && !known.has(d.targetId))
  expect(strays).toEqual([])
}

/**
 * Runs a reversal that takes `taken` from the log: a pair whose link was written outside them is
 * still somewhere, if only as the older link of that pair.
 */
async function keepingPairs(taken: readonly Delta[], reverse: () => Promise<void>): Promise<void> {
  const created = new Set(taken.filter((d) => d.op === 'create').map((d) => d.targetId))
  const before = places(await world(), await log()).filter(({ row }) => !created.has(row.id))
  await reverse()
  const after = new Set(places(await world(), await log()).map(pairOf))
  expect(before.map(pairOf).filter((pair) => !after.has(pair))).toEqual([])
}

const stored = () => ({
  happening_involvements: happeningInvolvementsStore.getInvolvements(B),
  happening_awareness: happeningAwarenessStore.getAwareness(B),
  character_relationships: characterRelationshipsStore.getRelationshipRows(B),
})

async function expectStoresFollow(): Promise<void> {
  const w = await world()
  for (const [table, rows] of Object.entries(stored()))
    expect([...rows.keys()].sort(), table).toEqual(w[table as LinkTable].map((row) => row.id))
}

async function randomRun(seed: number, trace: string[]): Promise<void> {
  const next = random(seed)
  const pick = <T>(rows: readonly T[]): T | undefined => rows[Math.floor(next() * rows.length)]
  const opening = await open()
  let minted = 0
  const mint = (prefix: string) => `${prefix}_new_${++minted}`

  const land = async (action: PipelineAction, entryId?: string, actionId = mint('act')) => {
    const result = await applyDeltaAction({ action, actionId, branchId: B, entryId }, ctx)
    // A pass may find the pair taken off after the prose it read.
    if (result.status !== 'ok' && action.source !== 'periodic_classifier')
      throw new Error(`${action.kind}: ${result.reason}`)
  }

  const turn = async (w: World) => {
    const actionId = mint('act')
    const tail = Math.max(0, ...w.story_entries.map((e) => e.position as number))
    for (const [i, kind] of (['user_action', 'ai_reply'] as const).entries()) {
      const id = mint('entry')
      await land(
        {
          kind: 'createStoryEntry',
          source: kind === 'ai_reply' ? 'ai_classifier' : 'user_edit',
          payload: {
            entry: { id, branchId: B, position: tail + 1 + i, kind, content: id, createdAt: 1 },
          },
        },
        id,
        actionId,
      )
    }
  }

  const removeLink = async (w: World) => {
    const kinds = {
      happening_involvements: 'deleteHappeningInvolvement',
      happening_awareness: 'deleteHappeningAwareness',
      character_relationships: 'deleteCharacterRelationship',
      translations: 'deleteTranslation',
    } as const
    const table = pick(Object.keys(kinds) as LinkTable[]) as LinkTable
    const row = pick(w[table])
    if (!row) return
    const action = {
      kind: kinds[table],
      source: 'user_edit',
      payload: { branchId: B, id: row.id },
    } as PipelineAction
    await land(action)
  }

  /** A pass reading a fact again from some reply: it adds the pairs the user took off. */
  const pass = async (w: World) => {
    const reply = pick(w.story_entries.filter((e) => e.kind === 'ai_reply'))
    const happening = pick(w.happenings)
    const who = pick(w.entities)
    if (!reply || !happening || !who) return
    const actionId = mint('act')
    const pair = { branchId: B, happeningId: happening.id }
    const known = w.happening_involvements.some(
      (row) => row.happeningId === happening.id && row.entityId === who.id,
    )
    if (!known)
      await land(
        {
          kind: 'createHappeningInvolvement',
          source: 'periodic_classifier',
          payload: {
            entry: { ...pair, id: mint('inv'), entityId: who.id },
            proseEntryId: reply.id,
          },
        },
        reply.id,
        actionId,
      )
    await land(
      {
        kind: 'upsertHappeningAwareness',
        source: 'periodic_classifier',
        payload: { ...pair, characterId: who.id, source: 'again', proseEntryId: reply.id },
      },
      reply.id,
      actionId,
    )
  }

  const latestChapter = (w: World) =>
    [...w.chapters].sort((a, b) => (b.sequenceNumber as number) - (a.sequenceNumber as number))[0]

  const mergeAway = (w: World): PipelineAction[] =>
    w.happenings
      .filter(() => next() < 0.6)
      .map(({ id }) => ({
        kind: 'deleteHappening',
        source: 'chapter_close',
        payload: { branchId: B, id },
      }))

  const close = async (w: World) => {
    const replies = w.story_entries
      .filter((e) => e.kind === 'ai_reply')
      .sort((a, b) => (a.position as number) - (b.position as number))
    const latest = latestChapter(w)
    const from = latest ? replies.findIndex((e) => e.id === latest.endEntryId) + 1 : 0
    const open = replies.slice(from)
    const end = pick(open)
    if (!end) return
    const closed = await applyDeltaActionGroupWithOutcomes(
      [
        {
          kind: 'createChapter',
          source: 'chapter_close',
          payload: {
            entry: {
              ...at,
              id: mint('chap'),
              sequenceNumber: ((latest?.sequenceNumber as number | undefined) ?? 0) + 1,
              title: 'C',
              summary: 'S',
              theme: 'T',
              keywords: [],
              startEntryId: open[0].id,
              endEntryId: end.id,
              tokenCount: 1,
              closedAt: 1,
            },
          },
        },
        ...mergeAway(w),
      ],
      { actionId: mint('act'), branchId: B, entryId: end.id },
      ctx,
    )
    expect(closed).toMatchObject({ status: 'ok' })
  }

  const rerun = async (w: World, aborts: boolean) => {
    const chapter = latestChapter(w)
    if (!chapter) return
    const actionId = mint('act')
    const before = { world: w, log: await log() }
    await ctx.db.insert(pipelineRuns).values({
      runId: `run_${actionId}`,
      kind: 'chapter-close',
      actionId,
      storyId: 's1',
      branchId: B,
      startedAt: 1,
    })
    await reverseCloseForRerun({ branchId: B, chapterId: chapter.id, actionId }, ctx)
    await expectLinksKept(opening)
    const merges = mergeAway(await world())
    if (merges.length > 0)
      await applyDeltaActionGroupWithOutcomes(
        merges,
        { actionId, branchId: B, entryId: chapter.endEntryId as string },
        ctx,
      )
    if (aborts) {
      await reverseRunGroup({ actionId, branchId: B, rerunChapterId: chapter.id }, ctx)
      expect(withoutStale(await world())).toEqual(withoutStale(before.world))
      expect(await log()).toEqual(before.log)
    }
    await ctx.db.delete(pipelineRuns)
  }

  const undo = async (w: World) => {
    const before = await log()
    const head = before.findLast((d) => d.source !== 'periodic_classifier')?.actionId
    // Undoing a reworded head turn sweeps its facts, which redo leaves to the next pass.
    const rewords = before.some(
      (d) => d.actionId === head && d.op === 'update' && d.targetTable === 'story_entries',
    )
    const result = await undoLastAction(B, ctx)
    if (result.status === 'rejected') {
      expect(result.code).toBe('nothing-to-apply')
      return
    }
    await expectLinksKept(opening)
    const undone = { world: withoutStale(await world()), log: await log() }
    // A re-run's undo takes no redo.
    const redone = await redoLastAction(B, ctx)
    if (redone.status === 'rejected') {
      expect(redone.code).toBe('nothing-to-apply')
      return
    }
    await expectLinksKept(opening)
    if (!rewords) {
      expect(await log()).toEqual(before)
      expect(withoutStale(await world())).toEqual(withoutStale(w))
    }
    expect(await undoLastAction(B, ctx)).toEqual({ status: 'ok' })
    expect(await log()).toEqual(undone.log)
    expect(withoutStale(await world())).toEqual(undone.world)
  }

  const rollBack = async (w: World) => {
    const entry = pick(w.story_entries)
    if (!entry) return
    const expectedCounts = await shownCounts(B, entry.id, ctx)
    const swept = await resolveSweep(B, entry.id, ctx)
    if ('status' in swept) throw new Error(swept.reason)
    await keepingPairs(swept.window, async () => {
      expect(await rollbackToEntry(B, entry.id, ctx, { expectedCounts })).toMatchObject({
        status: 'ok',
      })
    })
  }

  const fork = async (w: World) => {
    const entry = pick(w.story_entries)
    if (!entry) return
    const newBranchId = mint('br')
    expect(
      await forkBranchCore(
        {
          parentBranchId: B,
          forkEntryId: entry.id,
          newBranchId,
          name: newBranchId,
          createdAt: 1,
          makeCurrent: false,
        },
        ctx,
      ),
    ).toMatchObject({ status: 'ok' })
    await expectLinksKept(opening, newBranchId)
  }

  const steps: readonly [string, number, (w: World) => Promise<unknown>][] = [
    ['turn', 14, turn],
    ['close', 10, close],
    ['remove link', 14, removeLink],
    ['pass', 16, pass],
    [
      'delete entity',
      7,
      async (w) => {
        const row = pick(w.entities)
        if (row) await deleteEntityRow(B, row.id, ctx)
      },
    ],
    [
      'delete happening',
      5,
      async (w) => {
        const row = pick(w.happenings)
        if (row) await deleteRow('happening', B, row.id, ctx)
      },
    ],
    [
      'merge characters',
      3,
      () =>
        resolveCollision(
          B,
          {
            mode: 'merge',
            canonicalId: 'char_a',
            loserId: 'char_b',
            fromLoser: [],
            deselectedTags: [],
            deselectedKeywords: [],
          },
          ctx,
        ),
    ],
    [
      'reword',
      5,
      async (w) => {
        const entry = pick(w.story_entries)
        if (entry) await updateStoryEntryContent(B, entry.id, mint('text'), ctx)
      },
    ],
    [
      'delete chapter',
      7,
      async (w) => {
        const chapter = latestChapter(w)
        if (!chapter) return
        await keepingPairs(await readChapterCloseGroups(B, chapter.id, ctx), async () =>
          expect(await removeChapter(B, chapter.id, 'whole', ctx)).toEqual({ status: 'ok' }),
        )
      },
    ],
    ['re-run', 4, (w) => rerun(w, false)],
    ['aborted re-run', 4, (w) => rerun(w, true)],
    ['undo', 10, undo],
    ['rollback', 9, rollBack],
    ['fork', 2, fork],
  ]
  for (let i = 0; i < 3; i++) await turn(await world())
  const total = steps.reduce((sum, [, weight]) => sum + weight, 0)
  for (let i = 0; i < STEPS; i++) {
    let left = next() * total
    const [name, , run] = steps.find(([, weight]) => (left -= weight) < 0) ?? steps[0]
    trace.push(name)
    await run(await world())
    await expectLinksKept(opening)
    await expectStoresFollow()
  }
}

// An undo restores an embedded row flagged stale, whatever its flag was.
const withoutStale = (w: World) => ({
  ...w,
  entities: w.entities.map(({ embeddingStale: _, ...row }) => row),
  happenings: w.happenings.map(({ embeddingStale: _, ...row }) => row),
  chapters: w.chapters.map(({ embeddingStale: _, ...row }) => row),
})

describe('random edits, passes, closes and reversals', () => {
  it('lose, double and dangle no link', async () => {
    const failures: string[] = []
    for (let seed = 1; seed <= RUNS; seed++) {
      const trace: string[] = []
      try {
        await randomRun(seed, trace)
      } catch (e) {
        failures.push(`run ${seed} after ${trace.join(', ')}: ${(e as Error).message}`)
      }
    }
    expect(failures).toEqual([])
  }, 60_000)
})
