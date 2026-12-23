import { and, asc, eq, getTableName } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/sqlite-proxy'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { DeltaSource, PipelineAction } from '@/lib/actions'
import { applyDeltaAction } from '@/lib/actions/delta/apply-delta-action'
import { reverseAndPruneDeltaRows } from '@/lib/actions/delta/reverse-replay'
import { selectReversalSet } from '@/lib/actions/delta/row-closure'
import {
  assets,
  branchEraFlips,
  branches,
  chapters,
  dbSchema,
  deltas,
  entities,
  entryAssets,
  happeningAwareness,
  happeningInvolvements,
  happenings,
  isRetrievalBump,
  lore,
  stories,
  storyEntries,
  threads,
  translations,
  type CharacterState,
  type DbCtx,
  type Delta,
  type EntryMetadata,
  type NewChapter,
  type NewDelta,
  type NewEntity,
  type NewLore,
  type NewStoryEntry,
  type NewTranslation,
} from '@/lib/db'
import { createTestDb, makeBatchCallback, makeCallback } from '@/lib/db/__tests__/test-db'
import { resetAllStores } from '@/lib/stores'

import { diffProse, type ProseContext } from './diff-prose'
import { DIFF_TABLE_ROWS, DiffWalkError, walkTarget, type UpdateDelta } from './diff-walk'
import { loadHistoryChunk } from './query'

// architecture.md → Walk algorithm. Every expectation is a literal this file wrote, never a value
// read back through the walk.

type TestDb = Awaited<ReturnType<typeof createTestDb>>

let t: TestDb
let ctx: DbCtx

beforeEach(async () => {
  t = await createTestDb()
  ctx = { db: t.db, runInTransaction: t.runInTransaction }
  await t.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
  await t.db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'main', createdAt: 1 })
})

afterEach(() => {
  resetAllStores()
})

async function act(actionId: string, action: PipelineAction): Promise<void> {
  const result = await applyDeltaAction({ action, actionId, branchId: 'b1' }, ctx)
  if (result.status !== 'ok') throw new Error(`${actionId} did not land: ${JSON.stringify(result)}`)
}

async function deltasOf(actionId: string): Promise<Delta[]> {
  return (await t.db
    .select()
    .from(deltas)
    .where(and(eq(deltas.branchId, 'b1'), eq(deltas.actionId, actionId)))
    .orderBy(asc(deltas.logPosition))) as Delta[]
}

async function only(actionId: string): Promise<Delta> {
  const rows = await deltasOf(actionId)
  if (rows.length !== 1) throw new Error(`${actionId} logged ${rows.length} deltas, not one`)
  return rows[0]
}

async function onlyUpdate(actionId: string): Promise<UpdateDelta> {
  const delta = await only(actionId)
  if (delta.op !== 'update') throw new Error(`${actionId} logged a ${delta.op}, not an update`)
  return { ...delta, op: delta.op }
}

// The test database behind callbacks that count the walk's reads, and can fail a single query or
// land a write right after a batch returns.
function spiedDb() {
  const reads = { batch: 0, single: 0 }
  const singles: { query: string; params: unknown[] }[] = []
  const hooks: { afterBatch: (() => Promise<void>) | null; failSingle: Error | null } = {
    afterBatch: null,
    failSingle: null,
  }
  const single = makeCallback(t.sqlite)
  const batch = makeBatchCallback(t.sqlite)
  const db = drizzle(
    async (query, params, method) => {
      reads.single += 1
      singles.push({ query, params })
      if (hooks.failSingle != null) throw hooks.failSingle
      return single(query, params, method)
    },
    async (queries) => {
      reads.batch += 1
      const results = await batch(queries)
      const write = hooks.afterBatch
      hooks.afterBatch = null
      if (write != null) await write()
      return results
    },
    { schema: dbSchema },
  )
  return { db, reads, singles, hooks }
}

const CHARACTER_STATE: CharacterState = {
  visual: { attire: 'travel cloak' },
  traits: ['brave'],
  drives: [],
  current_location_id: null,
  equipped_items: [],
  inventory: [],
  faction_id: null,
  lastSeenAt: null,
}

const entity = (id: string, name: string, over: Partial<NewEntity> = {}): NewEntity => ({
  id,
  branchId: 'b1',
  kind: 'character',
  name,
  status: 'active',
  injectionMode: 'auto',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})

const updateEntity = (id: string, patch: Record<string, unknown>): PipelineAction => ({
  kind: 'updateEntity',
  source: 'user_edit',
  payload: { branchId: 'b1', id, patch },
})

const deleteEntity = (id: string): PipelineAction => ({
  kind: 'deleteEntity',
  source: 'user_edit',
  payload: { branchId: 'b1', id },
})

const FORD: NewLore = {
  id: 'lore_ford',
  branchId: 'b1',
  title: 'The ford',
  body: 'Shallow in summer.',
  injectionMode: 'auto',
  createdAt: 1,
  updatedAt: 1,
}

const createFord: PipelineAction = {
  kind: 'createLore',
  source: 'user_edit',
  payload: { entry: FORD },
}

const editFord = (patch: { title?: string; body?: string | null }): PipelineAction => ({
  kind: 'updateLore',
  source: 'user_edit',
  payload: { branchId: 'b1', id: 'lore_ford', patch, proseEntryId: null },
})

// char_kael < char_mira, so Kael is side a and holds `kind`.
const relate = (kind: string): PipelineAction => ({
  kind: 'upsertCharacterRelationship',
  source: 'user_edit',
  payload: {
    branchId: 'b1',
    subjectId: 'char_kael',
    objectId: 'char_mira',
    kind,
    inverseKind: null,
  },
})

/** Kael and Mira, a relationship between them, and one update of its `kind`: friend → rival. */
async function seedRelationship(): Promise<{ update: UpdateDelta; relationshipId: string }> {
  await t.db.insert(entities).values([entity('char_kael', 'Kael'), entity('char_mira', 'Mira')])
  await act('act_rel', relate('friend'))
  await act('act_rival', relate('rival'))
  return { update: await onlyUpdate('act_rival'), relationshipId: (await only('act_rel')).targetId }
}

const KAEL_FLAGGED: Partial<NewEntity> = {
  nameCollisionFlag: 1,
  nameCollisionPartnerId: 'char_kaelan',
  nameCollisionReason: 'duplicate',
}

// A friend → rival edit, its ends named from their rows or their delete payloads.
const RIVAL = {
  old: { kind: 'friend' },
  new: { kind: 'rival' },
  pairIds: ['char_kael', 'char_mira'],
  names: { char_kael: 'Kael', char_mira: 'Mira' },
}

const loreDelta = (over: Partial<UpdateDelta> = {}): UpdateDelta => ({
  id: 'dl_1',
  branchId: 'b1',
  entryId: null,
  actionId: 'act_1',
  logPosition: 1,
  source: 'user_edit',
  targetTable: 'lore',
  targetId: 'lore_ford',
  op: 'update',
  undoPayload: { title: 'The ford' },
  encodingVersion: 1,
  createdAt: 1,
  ...over,
})

const storyEntry = (metadata: EntryMetadata | null): NewStoryEntry => ({
  id: 'ent_1',
  branchId: 'b1',
  position: 2,
  kind: 'ai_reply',
  content: 'Kael reaches the ford.',
  contentTokens: 5,
  chapterId: null,
  metadata,
  createdAt: 1,
})

const updateMetadata = (metadata: Partial<EntryMetadata>): PipelineAction => ({
  kind: 'updateStoryEntryMetadata',
  source: 'user_edit',
  payload: { branchId: 'b1', id: 'ent_1', metadata },
})

const CHAPTER: NewChapter = {
  id: 'chap_1',
  branchId: 'b1',
  sequenceNumber: 1,
  title: 'The ford',
  summary: 'Kael reaches the ford.',
  theme: 'crossing',
  keywords: ['ford'],
  startEntryId: 'ent_1',
  endEntryId: 'ent_2',
  tokenCount: 120,
  closedAt: 1,
  createdAt: 1,
  updatedAt: 1,
}

describe('walkTarget', () => {
  it('gives each of three state updates its payload as old and the state just after it as new', async () => {
    await t.db.insert(entities).values(entity('char_kael', 'Kael', { state: CHARACTER_STATE }))
    const scarred = { ...CHARACTER_STATE, traits: ['brave', 'scarred'] }
    const driven = { ...CHARACTER_STATE, traits: ['brave', 'scarred'], drives: ['revenge'] }
    const hardened = { ...CHARACTER_STATE, traits: ['scarred'], drives: ['revenge'] }
    await act('act_1', updateEntity('char_kael', { state: scarred }))
    await act('act_2', updateEntity('char_kael', { state: driven }))
    await act('act_3', updateEntity('char_kael', { state: hardened }))
    const [first, second, third] = [
      await onlyUpdate('act_1'),
      await onlyUpdate('act_2'),
      await onlyUpdate('act_3'),
    ]

    const result = await walkTarget(t.db, [first, second, third])

    expect(result.gone.size).toBe(0)
    expect(new Set(result.entries.keys())).toEqual(new Set([first.id, second.id, third.id]))
    expect(result.entries.get(first.id)).toEqual({
      old: { state: { traits: ['brave'] } },
      new: { state: scarred },
      names: {},
    })
    expect(result.entries.get(second.id)).toEqual({
      old: { state: { drives: [] } },
      new: { state: driven },
      names: {},
    })
    expect(result.entries.get(third.id)).toEqual({
      old: { state: { traits: ['brave', 'scarred'] } },
      new: { state: hardened },
      names: {},
    })
  })

  it("seeds a deleted lore row from its delete's payload", async () => {
    await act('act_0', createFord)
    await act('act_1', editFord({ body: 'A drowning in spring.' }))
    await act('act_2', {
      kind: 'deleteLore',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'lore_ford' },
    })
    const update = await onlyUpdate('act_1')

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toEqual({
      old: { body: 'Shallow in summer.' },
      new: { body: 'A drowning in spring.' },
      names: {},
    })
  })

  it("seeds a relationship removed with its character from the copy the character's delete holds", async () => {
    const { update } = await seedRelationship()
    await act('act_del_mira', deleteEntity('char_mira'))
    const spied = spiedDb()

    const result = await walkTarget(spied.db, [update])

    expect(result.entries.get(update.id)).toEqual(RIVAL)
    expect(result.gone.size).toBe(0)
    expect(spied.reads).toEqual({ batch: 1, single: 4 })
  })

  it('bounds the held-copy read to after the chain head, on the log-position index', async () => {
    const { update } = await seedRelationship()
    await act('act_del_mira', deleteEntity('char_mira'))
    const spied = spiedDb()

    await walkTarget(spied.db, [update])

    expect(spied.singles).toHaveLength(4)
    const [held] = spied.singles
    expect(held.params).toContain(update.logPosition)
    const plan = (
      t.sqlite.prepare(`EXPLAIN QUERY PLAN ${held.query}`).all(...(held.params as never[])) as {
        detail: string
      }[]
    ).map((step) => step.detail)
    expect(plan).toContain(
      'SEARCH deltas USING INDEX deltas_log_position_uniq (branch_id=? AND log_position>?)',
    )
  })

  it('seeds from the held row with the target id when the delete holds several', async () => {
    await t.db
      .insert(entities)
      .values([
        entity('char_aaron', 'Aaron'),
        entity('char_kael', 'Kael'),
        entity('char_mira', 'Mira'),
      ])
    await act('act_aaron', {
      kind: 'upsertCharacterRelationship',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        subjectId: 'char_aaron',
        objectId: 'char_mira',
        kind: 'sibling',
        inverseKind: null,
      },
    })
    await act('act_rel', relate('friend'))
    await act('act_rival', relate('rival'))
    const aaronLink = (await only('act_aaron')).targetId
    const relationshipId = (await only('act_rel')).targetId
    const update = await onlyUpdate('act_rival')
    await act('act_del_mira', deleteEntity('char_mira'))
    const [holder] = await deltasOf('act_del_mira')
    // The target held second: a walk taking the first held row would seed from Aaron's link.
    expect((holder.undoPayload?.relationships as { id: string }[]).map((row) => row.id)).toEqual([
      aaronLink,
      relationshipId,
    ])

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toEqual(RIVAL)
  })

  it("ignores a held copy in another branch's delete", async () => {
    const { update, relationshipId } = await seedRelationship()
    await act('act_del_mira', deleteEntity('char_mira'))
    await t.db.insert(branches).values({ id: 'b2', storyId: 's1', name: 'alt', createdAt: 2 })
    await t.db.insert(deltas).values({
      id: 'dl_b2_holder',
      branchId: 'b2',
      entryId: null,
      actionId: 'act_b2',
      logPosition: 9999,
      source: 'user_edit',
      targetTable: 'entities',
      targetId: 'char_mira',
      op: 'delete',
      undoPayload: { id: 'char_mira', relationships: [{ id: relationshipId, kind: 'lover' }] },
      createdAt: 9999,
    })

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toEqual(RIVAL)
  })

  it('rejects a target with no row, no head delete and no held copy', async () => {
    const ghost: NewDelta = {
      id: 'dl_ghost',
      branchId: 'b1',
      entryId: null,
      actionId: 'act_ghost',
      logPosition: 1000,
      source: 'user_edit',
      targetTable: 'character_relationships',
      targetId: 'rel_ghost',
      op: 'update',
      undoPayload: { kind: 'friend' },
      createdAt: 1000,
    }
    await t.db.insert(deltas).values(ghost)
    const update = await onlyUpdate('act_ghost')

    await expect(walkTarget(t.db, [update])).rejects.toThrow(DiffWalkError)
    await expect(walkTarget(t.db, [update])).rejects.toThrow(
      'no row, head delete or held copy for character_relationships rel_ghost',
    )
  })

  it('rejects a lost target of a table no delete holds copies of', async () => {
    await t.db.insert(deltas).values({
      id: 'dl_ghost',
      branchId: 'b1',
      entryId: null,
      actionId: 'act_ghost',
      logPosition: 1000,
      source: 'user_edit',
      targetTable: 'lore',
      targetId: 'lore_ghost',
      op: 'update',
      undoPayload: { title: 'The ford' },
      createdAt: 1000,
    })
    const update = await onlyUpdate('act_ghost')

    await expect(walkTarget(t.db, [update])).rejects.toThrow(DiffWalkError)
    await expect(walkTarget(t.db, [update])).rejects.toThrow(
      'no row, head delete or held copy for lore lore_ghost',
    )
  })

  it.each([
    {
      targetTable: 'character_relationships',
      key: 'relationships',
      before: { kind: 'friend' },
      strangers: ['happenings', 'lore', 'threads', 'story_entries'],
      reason: 'no row, head delete or held copy for character_relationships link_ghost',
    },
    {
      targetTable: 'happening_involvements',
      key: 'involvements',
      before: { role: 'witness' },
      strangers: ['lore', 'threads', 'story_entries'],
      reason: 'no row, head delete or held copy for happening_involvements link_ghost',
    },
    {
      targetTable: 'happening_awareness',
      key: 'awareness',
      before: { source: null },
      strangers: ['lore', 'threads', 'story_entries'],
      reason: 'no row, head delete or held copy for happening_awareness link_ghost',
    },
  ])(
    'takes no $targetTable copy from a delete on a table that never cascades it',
    async ({ targetTable, key, before, strangers, reason }) => {
      const shared = {
        branchId: 'b1',
        entryId: null,
        source: 'user_edit',
      } as const
      await t.db.insert(deltas).values([
        {
          ...shared,
          id: 'dl_ghost',
          actionId: 'act_ghost',
          logPosition: 1000,
          targetTable,
          targetId: 'link_ghost',
          op: 'update',
          undoPayload: before,
          createdAt: 1000,
        },
        ...strangers.map(
          (stranger, i): NewDelta => ({
            ...shared,
            id: `dl_${stranger}`,
            actionId: `act_${stranger}`,
            logPosition: 1001 + i,
            targetTable: stranger,
            targetId: 'row_gone',
            op: 'delete',
            undoPayload: { id: 'row_gone', [key]: [{ id: 'link_ghost' }] },
            createdAt: 1001 + i,
          }),
        ),
      ])
      const update = await onlyUpdate('act_ghost')

      await expect(walkTarget(t.db, [update])).rejects.toThrow(DiffWalkError)
      await expect(walkTarget(t.db, [update])).rejects.toThrow(reason)
    },
  )

  it('resolves deltas missing from their chain as gone, before looking for a seed', async () => {
    const pruned = loreDelta({ id: 'dl_pruned', targetId: 'lore_gone' })

    await expect(walkTarget(t.db, [pruned])).resolves.toEqual({
      entries: new Map(),
      gone: new Set(['dl_pruned']),
    })
  })

  it('gives the chained deltas their entries when others in the request are gone', async () => {
    await act('act_0', createFord)
    await act('act_1', editFord({ body: 'A drowning in spring.' }))
    const update = await onlyUpdate('act_1')
    const pruned = loreDelta({ id: 'dl_pruned', logPosition: update.logPosition - 1 })

    const result = await walkTarget(t.db, [pruned, update])

    expect(result.gone).toEqual(new Set(['dl_pruned']))
    expect(result.entries.get(update.id)).toEqual({
      old: { body: 'Shallow in summer.' },
      new: { body: 'A drowning in spring.' },
      names: {},
    })
  })

  it('puts no $ key in old or new', async () => {
    await t.db.insert(entities).values([
      entity('char_kaelan', 'Kaelan'),
      entity('char_kael', 'Kael', {
        nameCollisionFlag: 1,
        nameCollisionPartnerId: 'char_kaelan',
        nameCollisionReason: 'alike',
      }),
    ])
    await act(
      'act_1',
      updateEntity('char_kael', {
        nameCollisionFlag: 0,
        nameCollisionPartnerId: null,
        nameCollisionReason: null,
      }),
    )
    const update = await onlyUpdate('act_1')
    expect(Object.keys(update.undoPayload ?? {})).toContain('$resolvedPair')

    const result = await walkTarget(t.db, [update])

    // Strict: toEqual would pass a `$` key carried with an undefined value.
    expect(result.entries.get(update.id)).toStrictEqual({
      old: {
        nameCollisionFlag: 1,
        nameCollisionPartnerId: 'char_kaelan',
        nameCollisionReason: 'alike',
      },
      new: { nameCollisionFlag: 0, nameCollisionPartnerId: null, nameCollisionReason: null },
      names: { char_kaelan: 'Kaelan' },
    })
  })

  it('fills new with the whole collision group as each re-point left it', async () => {
    await t.db
      .insert(entities)
      .values([
        entity('char_kaelan', 'Kaelan'),
        entity('char_kaelen', 'Kaelen'),
        entity('char_kaelyn', 'Kaelyn'),
        entity('char_kael', 'Kael', KAEL_FLAGGED),
      ])
    await act('act_1', updateEntity('char_kael', { nameCollisionPartnerId: 'char_kaelen' }))
    await act(
      'act_2',
      updateEntity('char_kael', {
        nameCollisionPartnerId: 'char_kaelyn',
        nameCollisionReason: 'name-taken',
      }),
    )
    const [first, second] = [await onlyUpdate('act_1'), await onlyUpdate('act_2')]
    expect(first.undoPayload).toStrictEqual({ nameCollisionPartnerId: 'char_kaelan' })
    expect(second.undoPayload).toStrictEqual({
      nameCollisionPartnerId: 'char_kaelen',
      nameCollisionReason: 'duplicate',
    })

    const result = await walkTarget(t.db, [first, second])

    const names = { char_kaelan: 'Kaelan', char_kaelen: 'Kaelen', char_kaelyn: 'Kaelyn' }
    expect(result.entries.get(first.id)).toStrictEqual({
      old: { nameCollisionPartnerId: 'char_kaelan' },
      new: {
        nameCollisionFlag: 1,
        nameCollisionPartnerId: 'char_kaelen',
        nameCollisionReason: 'duplicate',
      },
      names,
    })
    expect(result.entries.get(second.id)).toStrictEqual({
      old: { nameCollisionPartnerId: 'char_kaelen', nameCollisionReason: 'duplicate' },
      new: {
        nameCollisionFlag: 1,
        nameCollisionPartnerId: 'char_kaelyn',
        nameCollisionReason: 'name-taken',
      },
      names,
    })
  })

  it('gives a clear alongside another column the cleared group and that column', async () => {
    await t.db
      .insert(entities)
      .values([entity('char_kaelan', 'Kaelan'), entity('char_kael', 'Kael', KAEL_FLAGGED)])
    await act(
      'act_1',
      updateEntity('char_kael', {
        description: 'a wandering knight',
        nameCollisionFlag: 0,
        nameCollisionPartnerId: null,
        nameCollisionReason: null,
      }),
    )
    const update = await onlyUpdate('act_1')

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toStrictEqual({
      old: {
        description: null,
        nameCollisionFlag: 1,
        nameCollisionPartnerId: 'char_kaelan',
        nameCollisionReason: 'duplicate',
      },
      new: {
        description: 'a wandering knight',
        nameCollisionFlag: 0,
        nameCollisionPartnerId: null,
        nameCollisionReason: null,
      },
      names: { char_kaelan: 'Kaelan' },
    })
  })

  it("gives a classifier's raise the group it set", async () => {
    await t.db
      .insert(entities)
      .values([entity('char_kaelan', 'Kaelan'), entity('char_kael', 'Kael')])
    await act('act_1', {
      kind: 'raiseCollisionFlag',
      source: 'periodic_classifier',
      payload: {
        branchId: 'b1',
        id: 'char_kael',
        partnerId: 'char_kaelan',
        reason: 'duplicate',
        proseEntryId: null,
      },
    })
    const raise = await onlyUpdate('act_1')

    const result = await walkTarget(t.db, [raise])

    expect(result.entries.get(raise.id)).toStrictEqual({
      old: { nameCollisionFlag: 0, nameCollisionPartnerId: null, nameCollisionReason: null },
      new: {
        nameCollisionFlag: 1,
        nameCollisionPartnerId: 'char_kaelan',
        nameCollisionReason: 'duplicate',
      },
      names: { char_kaelan: 'Kaelan' },
    })
  })

  it("leaves a flagged row's other edits without the collision group", async () => {
    await t.db
      .insert(entities)
      .values([entity('char_kaelan', 'Kaelan'), entity('char_kael', 'Kael', KAEL_FLAGGED)])
    await act('act_1', updateEntity('char_kael', { description: 'a wandering knight' }))
    const update = await onlyUpdate('act_1')

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toStrictEqual({
      old: { description: null },
      new: { description: 'a wandering knight' },
      names: {},
    })
  })

  it('steps back through a parent-only payload on a place a reversal left unplaced, parent and mark as one field', async () => {
    const place = (id: string, parent: string | null): NewEntity =>
      entity(id, id, { kind: 'location', state: { parent_location_id: parent } })
    await t.db.insert(entities).values(place('loc_quarter', null))
    await act('act_old', {
      kind: 'createEntity',
      source: 'piggyback_tagged_block',
      payload: { entry: place('loc_old', 'loc_quarter') },
    })
    await act(
      'act_flood',
      updateEntity('loc_old', {
        state: { parent_location_id: 'loc_quarter', condition: 'flooded' },
      }),
    )
    await act('act_varn', {
      kind: 'createEntity',
      source: 'periodic_classifier',
      payload: { entry: place('loc_varn', null) },
    })
    await act(
      'act_move',
      updateEntity('loc_old', { state: { parent_location_id: 'loc_varn', condition: 'flooded' } }),
    )
    const flood = await onlyUpdate('act_flood')
    const move = await onlyUpdate('act_move')
    expect(move.undoPayload).toEqual({ state: { parent_location_id: 'loc_quarter' } })
    // Reversing the parent's create clears the ref and logs nothing (generation-pipeline.md →
    // Reverse-replay), so the move's payload stays parent-only against an unplaced row.
    await reverseAndPruneDeltaRows(
      await selectReversalSet(ctx, { branchId: 'b1', target: await deltasOf('act_varn') }),
      ctx,
      { keepRedoExact: false },
    )
    const [row] = await t.db
      .select()
      .from(entities)
      .where(and(eq(entities.branchId, 'b1'), eq(entities.id, 'loc_old')))
    expect(row.state).toEqual({ parent_location_id: null, unplaced: true, condition: 'flooded' })

    const result = await walkTarget(t.db, [flood, move])

    expect(result.entries.get(move.id)).toEqual({
      old: { state: { parent_location_id: 'loc_quarter' } },
      new: { state: { parent_location_id: null, unplaced: true, condition: 'flooded' } },
      names: { loc_quarter: 'loc_quarter' },
    })
    expect(result.entries.get(flood.id)).toEqual({
      old: { state: { condition: null } },
      new: { state: { parent_location_id: 'loc_quarter', condition: 'flooded' } },
      names: { loc_quarter: 'loc_quarter' },
    })
  })

  it('steps back through retrieval bumps between two listed awareness updates and lists no bump', async () => {
    await t.db.insert(entities).values(entity('char_aria', 'Aria'))
    await t.db.insert(happenings).values({
      id: 'hap_fire',
      branchId: 'b1',
      title: 'The keep burns',
      createdAt: 1,
      updatedAt: 1,
    })
    const aware = (
      writer: DeltaSource,
      fields: { source?: string; decayResistance?: number; retrievalCount?: number },
    ): PipelineAction => ({
      kind: 'upsertHappeningAwareness',
      source: writer,
      payload: {
        branchId: 'b1',
        characterId: 'char_aria',
        happeningId: 'hap_fire',
        proseEntryId: null,
        ...fields,
      },
    })
    await act('act_0', aware('periodic_classifier', {}))
    const awarenessId = (await only('act_0')).targetId
    const bump = (priorCount: number): PipelineAction => ({
      kind: 'bumpAwarenessRetrieval',
      source: 'ai_classifier',
      payload: { branchId: 'b1', id: awarenessId, priorCount },
    })
    // A close's merge is the writer that may set the count, so both listed updates carry one.
    await act('act_1', aware('chapter_close', { source: 'overheard', retrievalCount: 3 }))
    await act('act_b1', bump(3))
    await act('act_b2', bump(4))
    await act('act_2', aware('chapter_close', { decayResistance: 0.8, retrievalCount: 9 }))
    const first = await onlyUpdate('act_1')
    const second = await onlyUpdate('act_2')
    const bumps = [await only('act_b1'), await only('act_b2')]
    expect(first.undoPayload).toEqual({ source: null, retrievalCount: 0 })
    expect(second.undoPayload).toEqual({ decayResistance: null, retrievalCount: 5 })

    const result = await walkTarget(t.db, [first, second])

    expect(new Set(result.entries.keys())).toEqual(new Set([first.id, second.id]))
    expect(result.entries.get(first.id)).toEqual({
      old: { source: null, retrievalCount: 0 },
      new: { source: 'overheard', retrievalCount: 3 },
      names: {},
    })
    expect(result.entries.get(second.id)).toEqual({
      old: { decayResistance: null, retrievalCount: 5 },
      new: { decayResistance: 0.8, retrievalCount: 9 },
      names: {},
    })
    for (const bumped of bumps) expect(result.entries.has(bumped.id)).toBe(false)
  })

  it('reads the chain and the row in one batch, and nothing more for a target with no refs', async () => {
    await act('act_0', createFord)
    await act('act_1', editFord({ body: 'A drowning in spring.' }))
    const update = await onlyUpdate('act_1')
    const spied = spiedDb()

    await walkTarget(spied.db, [update])

    expect(spied.reads).toEqual({ batch: 1, single: 0 })
  })

  it('gives a forward update landing just after the read the entry of a walk wholly before it', async () => {
    await act('act_0', createFord)
    await act('act_1', editFord({ body: 'A drowning in spring.' }))
    const update = await onlyUpdate('act_1')
    const spied = spiedDb()
    spied.hooks.afterBatch = () => act('act_2', editFord({ body: 'Ice in winter.' }))

    const result = await walkTarget(spied.db, [update])

    expect(result.entries.get(update.id)).toEqual({
      old: { body: 'Shallow in summer.' },
      new: { body: 'A drowning in spring.' },
      names: {},
    })
    const [row] = await t.db
      .select()
      .from(lore)
      .where(and(eq(lore.branchId, 'b1'), eq(lore.id, 'lore_ford')))
    expect(row.body).toBe('Ice in winter.')
    expect(spied.reads).toEqual({ batch: 1, single: 0 })
  })

  it('walks a live link row whose own delete lands just after the read', async () => {
    const { update, relationshipId } = await seedRelationship()
    const spied = spiedDb()
    spied.hooks.afterBatch = () =>
      act('act_unlink', {
        kind: 'deleteCharacterRelationship',
        source: 'user_edit',
        payload: { branchId: 'b1', id: relationshipId },
      })

    const result = await walkTarget(spied.db, [update])

    expect(result.entries.get(update.id)).toEqual(RIVAL)
    expect(await deltasOf('act_unlink')).toHaveLength(1)
    expect(spied.reads).toEqual({ batch: 1, single: 2 })
  })

  it("keeps the held copy when the link's other end is deleted between the read and the held-copy read", async () => {
    const { update } = await seedRelationship()
    await act('act_del_mira', deleteEntity('char_mira'))
    const spied = spiedDb()
    spied.hooks.afterBatch = () => act('act_del_kael', deleteEntity('char_kael'))

    const result = await walkTarget(spied.db, [update])

    expect(result.entries.get(update.id)).toEqual(RIVAL)
    expect(await deltasOf('act_del_kael')).toHaveLength(1)
    expect(spied.reads).toEqual({ batch: 1, single: 4 })
  })

  it("names a live ref from its row and a deleted one from its delete's payload", async () => {
    const faction = (id: string, name: string) => entity(id, name, { kind: 'faction', state: {} })
    await t.db
      .insert(entities)
      .values([
        faction('fac_old', 'Old Guard'),
        faction('fac_iron', 'Iron Pact'),
        entity('char_kael', 'Kael', { state: { ...CHARACTER_STATE, faction_id: 'fac_old' } }),
      ])
    await act(
      'act_1',
      updateEntity('char_kael', { state: { ...CHARACTER_STATE, faction_id: 'fac_iron' } }),
    )
    await act('act_2', deleteEntity('fac_old'))
    const update = await onlyUpdate('act_1')

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toEqual({
      old: { state: { faction_id: 'fac_old' } },
      new: { state: { ...CHARACTER_STATE, faction_id: 'fac_iron' } },
      names: { fac_old: 'Old Guard', fac_iron: 'Iron Pact' },
    })
  })

  it("names an unrequested entry's refs, a deleted faction among them", async () => {
    await t.db
      .insert(entities)
      .values([
        entity('fac_pact', 'Iron Pact', { kind: 'faction', state: {} }),
        entity('fac_tide', 'The Tide', { kind: 'faction', state: {} }),
        entity('char_kael', 'Kael', { state: { ...CHARACTER_STATE, faction_id: 'fac_pact' } }),
      ])
    await act('act_1', updateEntity('char_kael', { description: 'A wary ranger.' }))
    const turned = { ...CHARACTER_STATE, faction_id: 'fac_tide' }
    await act('act_2', updateEntity('char_kael', { state: turned }))
    await act('act_3', deleteEntity('fac_pact'))
    const [asked, unasked] = [await onlyUpdate('act_1'), await onlyUpdate('act_2')]

    const result = await walkTarget(t.db, [asked])

    expect(result.entries.get(unasked.id)).toEqual({
      old: { state: { faction_id: 'fac_pact' } },
      new: { state: turned },
      names: { fac_pact: 'Iron Pact', fac_tide: 'The Tide' },
    })
  })

  it('rejects with the database error when the names read fails', async () => {
    await t.db
      .insert(entities)
      .values([
        entity('fac_iron', 'Iron Pact', { kind: 'faction', state: {} }),
        entity('char_kael', 'Kael', { state: CHARACTER_STATE }),
      ])
    await act(
      'act_1',
      updateEntity('char_kael', { state: { ...CHARACTER_STATE, faction_id: 'fac_iron' } }),
    )
    const update = await onlyUpdate('act_1')
    const failure = new Error('disk I/O error')
    const spied = spiedDb()
    spied.hooks.failSingle = failure

    const error = await walkTarget(spied.db, [update]).then(
      () => null,
      (e: unknown) => e,
    )

    // drizzle wraps a single query's failure; the walk adds nothing around it.
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(DiffWalkError)
    expect((error as Error).cause).toBe(failure)
    expect(spied.reads.batch).toBe(1)
  })

  it('refuses an empty list, mixed targets, a non-update and a table outside the twelve', async () => {
    await expect(walkTarget(t.db, [])).rejects.toThrow(DiffWalkError)
    await expect(walkTarget(t.db, [])).rejects.toThrow('mixed targets')
    await expect(
      walkTarget(t.db, [loreDelta(), loreDelta({ id: 'dl_2', targetId: 'lore_tide' })]),
    ).rejects.toThrow('mixed targets')
    await expect(
      walkTarget(t.db, [loreDelta(), loreDelta({ id: 'dl_2', branchId: 'b2' })]),
    ).rejects.toThrow('mixed targets')
    const removal: Delta = { ...loreDelta(), op: 'delete' }
    // @ts-expect-error a non-update is refused by the type, and the walk still checks
    await expect(walkTarget(t.db, [removal])).rejects.toThrow('mixed targets')
    const unregistered = loreDelta({ targetTable: 'stories' })
    await expect(walkTarget(t.db, [unregistered])).rejects.toThrow(DiffWalkError)
    await expect(walkTarget(t.db, [unregistered])).rejects.toThrow('no diff for table stories')
  })
})

describe('walkTarget — the five Diagnostics tables', () => {
  it("walks a story entry's metadata update from the live row, then from the entry's delete", async () => {
    await t.db.insert(storyEntries).values(
      storyEntry({
        sceneEntities: [],
        currentLocationId: null,
        worldTime: 3600,
        summary: 'Kael reaches the ford.',
      }),
    )
    await act('act_1', updateMetadata({ summary: 'Kael crosses the ford.' }))
    const update = await onlyUpdate('act_1')
    const walked = {
      old: { metadata: { summary: 'Kael reaches the ford.' } },
      new: {
        metadata: {
          sceneEntities: [],
          currentLocationId: null,
          worldTime: 3600,
          summary: 'Kael crosses the ford.',
        },
      },
      names: {},
    }

    expect((await walkTarget(t.db, [update])).entries.get(update.id)).toEqual(walked)

    await act('act_2', {
      kind: 'deleteStoryEntry',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'ent_1' },
    })
    expect(await t.db.select().from(storyEntries)).toEqual([])
    expect((await walkTarget(t.db, [update])).entries.get(update.id)).toEqual(walked)
  })

  // No chapter delete exists: a chapter's removal reverses its close.
  it("walks a chapter's update from the live row", async () => {
    await t.db.insert(chapters).values(CHAPTER)
    await act('act_1', {
      kind: 'updateChapter',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        id: 'chap_1',
        patch: { title: 'The crossing', keywords: ['ford', 'river'] },
      },
    })
    const update = await onlyUpdate('act_1')

    expect((await walkTarget(t.db, [update])).entries.get(update.id)).toEqual({
      old: { title: 'The ford', keywords: ['ford'] },
      new: { title: 'The crossing', keywords: ['ford', 'river'] },
      names: {},
    })
  })

  it("walks a translation's update from the live row, then from its own delete", async () => {
    await t.db.insert(lore).values(FORD)
    await t.db.insert(translations).values({
      id: 'tr_ford',
      branchId: 'b1',
      targetKind: 'lore',
      targetId: 'lore_ford',
      field: 'body',
      language: 'de',
      translatedText: 'Im Sommer seicht.',
      createdAt: 1,
      updatedAt: 1,
    })
    await act('act_1', {
      kind: 'updateTranslation',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'tr_ford', patch: { translatedText: 'Im Frühling reißend.' } },
    })
    const update = await onlyUpdate('act_1')
    const walked = {
      old: { translatedText: 'Im Sommer seicht.' },
      new: { translatedText: 'Im Frühling reißend.' },
      names: {},
    }

    expect((await walkTarget(t.db, [update])).entries.get(update.id)).toEqual(walked)

    await act('act_2', {
      kind: 'deleteTranslation',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'tr_ford' },
    })
    expect(await t.db.select().from(translations)).toEqual([])
    expect((await walkTarget(t.db, [update])).entries.get(update.id)).toEqual(walked)
  })

  it("walks an era flip's update from the live row, then from its own delete", async () => {
    await t.db.insert(branchEraFlips).values({
      id: 'flip_ash',
      branchId: 'b1',
      atWorldtime: 3600,
      eraName: 'Age of Ash',
      createdAt: 1,
    })
    await act('act_1', {
      kind: 'updateBranchEraFlip',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        id: 'flip_ash',
        patch: { atWorldtime: 7200, eraName: 'Age of Iron' },
      },
    })
    const update = await onlyUpdate('act_1')
    const walked = {
      old: { atWorldtime: 3600, eraName: 'Age of Ash' },
      new: { atWorldtime: 7200, eraName: 'Age of Iron' },
      names: {},
    }

    expect((await walkTarget(t.db, [update])).entries.get(update.id)).toEqual(walked)

    await act('act_2', {
      kind: 'deleteBranchEraFlip',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'flip_ash' },
    })
    expect(await t.db.select().from(branchEraFlips)).toEqual([])
    expect((await walkTarget(t.db, [update])).entries.get(update.id)).toEqual(walked)
  })

  it("walks an entry asset's update from the live row, then from its own delete", async () => {
    await t.db
      .insert(assets)
      .values({ id: 'asset_map', kind: 'image', filePath: '/map.png', createdAt: 1 })
    await t.db.insert(entryAssets).values({
      id: 'ea_map',
      branchId: 'b1',
      entryId: 'ent_1',
      assetId: 'asset_map',
      role: 'header',
      position: 0,
    })
    await act('act_1', {
      kind: 'updateEntryAsset',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'ea_map', patch: { role: 'inline', position: 1 } },
    })
    const update = await onlyUpdate('act_1')
    const walked = {
      old: { role: 'header', position: 0 },
      new: { role: 'inline', position: 1 },
      names: {},
    }

    expect((await walkTarget(t.db, [update])).entries.get(update.id)).toEqual(walked)

    await act('act_2', {
      kind: 'deleteEntryAsset',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'ea_map' },
    })
    expect(await t.db.select().from(entryAssets)).toEqual([])
    expect((await walkTarget(t.db, [update])).entries.get(update.id)).toEqual(walked)
  })
})

async function retranslated(
  targetKind: NewTranslation['targetKind'],
  targetId: string,
  field: string,
): Promise<UpdateDelta> {
  await t.db.insert(translations).values({
    id: 'tr_1',
    branchId: 'b1',
    targetKind,
    targetId,
    field,
    language: 'de',
    translatedText: 'Alt.',
    createdAt: 1,
    updatedAt: 1,
  })
  await act('act_tr', {
    kind: 'updateTranslation',
    source: 'user_edit',
    payload: { branchId: 'b1', id: 'tr_1', patch: { translatedText: 'Neu.' } },
  })
  return onlyUpdate('act_tr')
}

const RETRANSLATED = {
  old: { translatedText: 'Alt.' },
  new: { translatedText: 'Neu.' },
  names: {},
}

async function heldIds(actionId: string, key: string): Promise<string[] | undefined> {
  const [holder] = await deltasOf(actionId)
  return (holder.undoPayload?.[key] as { id: string }[] | undefined)?.map((row) => row.id)
}

const ghostTranslationUpdate: NewDelta = {
  id: 'dl_ghost',
  branchId: 'b1',
  entryId: null,
  actionId: 'act_ghost',
  logPosition: 1000,
  source: 'user_edit',
  targetTable: 'translations',
  targetId: 'tr_ghost',
  op: 'update',
  undoPayload: { translatedText: 'Alt.' },
  createdAt: 1000,
}

describe("walkTarget — a translation its parent's delete removed", () => {
  it("seeds an entity's translation from the copy the entity's delete holds", async () => {
    await t.db.insert(entities).values(entity('char_kael', 'Kael'))
    const update = await retranslated('entity', 'char_kael', 'description')
    await act('act_del', deleteEntity('char_kael'))
    expect(await heldIds('act_del', 'translations')).toEqual(['tr_1'])
    expect(await t.db.select().from(translations)).toEqual([])

    const result = await walkTarget(t.db, [update])

    expect(result.gone.size).toBe(0)
    expect(result.entries.get(update.id)).toEqual(RETRANSLATED)
  })

  it("seeds a lore row's translation from the lore delete's copy, in one held-copy read", async () => {
    await t.db.insert(lore).values(FORD)
    const update = await retranslated('lore', 'lore_ford', 'body')
    await act('act_del', {
      kind: 'deleteLore',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'lore_ford' },
    })
    expect(await heldIds('act_del', 'translations')).toEqual(['tr_1'])
    const spied = spiedDb()

    const result = await walkTarget(spied.db, [update])

    expect(result.entries.get(update.id)).toEqual(RETRANSLATED)
    expect(spied.reads).toEqual({ batch: 1, single: 1 })
  })

  it("seeds a thread's translation from the thread delete's copy", async () => {
    await t.db.insert(threads).values({
      id: 'thr_herd',
      branchId: 'b1',
      title: 'Get the herd across',
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    const update = await retranslated('thread', 'thr_herd', 'title')
    await act('act_del', {
      kind: 'deleteThread',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'thr_herd' },
    })
    expect(await heldIds('act_del', 'translations')).toEqual(['tr_1'])

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toEqual(RETRANSLATED)
  })

  it("seeds a happening's translation from the happening delete's copy", async () => {
    await t.db.insert(happenings).values({
      id: 'hap_fire',
      branchId: 'b1',
      title: 'The keep burns',
      createdAt: 1,
      updatedAt: 1,
    })
    const update = await retranslated('happening', 'hap_fire', 'title')
    await act('act_del', {
      kind: 'deleteHappening',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'hap_fire' },
    })
    expect(await heldIds('act_del', 'translations')).toEqual(['tr_1'])

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toEqual(RETRANSLATED)
  })

  it("seeds a relationship's translation from the copy the deleted end's delete holds", async () => {
    const { relationshipId } = await seedRelationship()
    const update = await retranslated('character_relationship', relationshipId, 'kind')
    await act('act_del_mira', deleteEntity('char_mira'))
    expect(await heldIds('act_del_mira', 'translations')).toEqual(['tr_1'])

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toEqual(RETRANSLATED)
  })

  it('rejects a translation with no row, no head delete and no holder', async () => {
    await t.db.insert(deltas).values(ghostTranslationUpdate)
    const update = await onlyUpdate('act_ghost')

    await expect(walkTarget(t.db, [update])).rejects.toThrow(DiffWalkError)
    await expect(walkTarget(t.db, [update])).rejects.toThrow(
      'no row, head delete or held copy for translations tr_ghost',
    )
  })

  it('takes no copy from a delete on a table that never cascades translations', async () => {
    await t.db.insert(deltas).values([
      ghostTranslationUpdate,
      {
        id: 'dl_entry_gone',
        branchId: 'b1',
        entryId: null,
        actionId: 'act_entry_gone',
        logPosition: 1001,
        source: 'user_edit',
        targetTable: 'story_entries',
        targetId: 'ent_9',
        op: 'delete',
        undoPayload: { id: 'ent_9', translations: [{ id: 'tr_ghost', translatedText: 'Neu.' }] },
        createdAt: 1001,
      },
    ])
    const update = await onlyUpdate('act_ghost')

    await expect(walkTarget(t.db, [update])).rejects.toThrow(
      'no row, head delete or held copy for translations tr_ghost',
    )
  })
})

// Either end's delete cascades an involvement or an awareness, so each holds a copy.
const LINK_ENDS: readonly (readonly [string, PipelineAction])[] = [
  ['character', deleteEntity('char_aria')],
  [
    'happening',
    { kind: 'deleteHappening', source: 'user_edit', payload: { branchId: 'b1', id: 'hap_fire' } },
  ],
]

describe("walkTarget — an involvement or awareness one of its ends' deletes removed", () => {
  beforeEach(async () => {
    await t.db.insert(entities).values(entity('char_aria', 'Aria'))
    await t.db.insert(happenings).values({
      id: 'hap_fire',
      branchId: 'b1',
      title: 'The keep burns',
      createdAt: 1,
      updatedAt: 1,
    })
  })

  it.each(LINK_ENDS)(
    "seeds an involvement from the copy the %s's delete holds",
    async (_end, removal) => {
      await t.db.insert(happeningInvolvements).values({
        id: 'hinv_aria',
        branchId: 'b1',
        happeningId: 'hap_fire',
        entityId: 'char_aria',
        role: 'witness',
      })
      await act('act_role', {
        kind: 'updateHappeningInvolvement',
        source: 'user_edit',
        payload: { branchId: 'b1', id: 'hinv_aria', patch: { role: 'arsonist' } },
      })
      const update = await onlyUpdate('act_role')
      await act('act_del', removal)
      expect(await heldIds('act_del', 'involvements')).toEqual(['hinv_aria'])
      expect(await t.db.select().from(happeningInvolvements)).toEqual([])

      const result = await walkTarget(t.db, [update])

      expect(result.entries.get(update.id)).toEqual({
        old: { role: 'witness' },
        new: { role: 'arsonist' },
        names: {},
      })
    },
  )

  it.each(LINK_ENDS)(
    "seeds an awareness from the copy the %s's delete holds",
    async (_end, removal) => {
      const aware = (source?: string): PipelineAction => ({
        kind: 'upsertHappeningAwareness',
        source: 'user_edit',
        payload: {
          branchId: 'b1',
          characterId: 'char_aria',
          happeningId: 'hap_fire',
          proseEntryId: null,
          source,
        },
      })
      await act('act_aware', aware())
      await act('act_heard', aware('overheard'))
      const awarenessId = (await only('act_aware')).targetId
      const update = await onlyUpdate('act_heard')
      await act('act_del', removal)
      expect(await heldIds('act_del', 'awareness')).toEqual([awarenessId])
      expect(await t.db.select().from(happeningAwareness)).toEqual([])

      const result = await walkTarget(t.db, [update])

      expect(result.entries.get(update.id)).toEqual({
        old: { source: null },
        new: { source: 'overheard' },
        names: {},
      })
    },
  )
})

const AWARENESS_PROSE: ProseContext = {
  table: 'happening_awareness',
  side: null,
  liveName: () => null,
  entryLabel: () => null,
  chapterLabel: () => null,
  formatWorldTime: () => null,
  onMistyped: () => {},
}

/** Aria aware of the keep burning, then a close's merge setting the count to 3. */
async function awarenessAtThree(): Promise<string> {
  await t.db.insert(entities).values(entity('char_aria', 'Aria'))
  await t.db.insert(happenings).values({
    id: 'hap_fire',
    branchId: 'b1',
    title: 'The keep burns',
    createdAt: 1,
    updatedAt: 1,
  })
  const aware = (
    writer: DeltaSource,
    fields: { source?: string; retrievalCount?: number },
  ): PipelineAction => ({
    kind: 'upsertHappeningAwareness',
    source: writer,
    payload: {
      branchId: 'b1',
      characterId: 'char_aria',
      happeningId: 'hap_fire',
      proseEntryId: null,
      ...fields,
    },
  })
  await act('act_aware', aware('periodic_classifier', {}))
  // The source beside the count keeps the merge from reading as a bump.
  await act('act_merge', aware('chapter_close', { source: 'overheard', retrievalCount: 3 }))
  return (await only('act_aware')).targetId
}

const bumpFrom = (awarenessId: string, priorCount: number): PipelineAction => ({
  kind: 'bumpAwarenessRetrieval',
  source: 'ai_classifier',
  payload: { branchId: 'b1', id: awarenessId, priorCount },
})

describe('walkTarget — retrieval bumps', () => {
  it('lists a requested bump with the count before and after it, worded as an edit', async () => {
    const awarenessId = await awarenessAtThree()
    await act('act_bump', bumpFrom(awarenessId, 3))
    const bump = await onlyUpdate('act_bump')
    expect(isRetrievalBump(bump)).toBe(true)

    const result = await walkTarget(t.db, [bump])

    expect(result.gone.size).toBe(0)
    const entry = result.entries.get(bump.id)
    expect(entry).toEqual({ old: { retrievalCount: 3 }, new: { retrievalCount: 4 }, names: {} })
    if (entry === undefined) throw new Error('the walk listed no entry for the requested bump')
    expect(diffProse(entry, AWARENESS_PROSE)).toBe('Retrieval count: 3 → 4')
  })

  it('lists the requested bumps only, stepping back through the one between them', async () => {
    const awarenessId = await awarenessAtThree()
    await act('act_b1', bumpFrom(awarenessId, 3))
    await act('act_b2', bumpFrom(awarenessId, 4))
    await act('act_b3', bumpFrom(awarenessId, 5))
    const first = await onlyUpdate('act_b1')
    const between = await onlyUpdate('act_b2')
    const last = await onlyUpdate('act_b3')

    const result = await walkTarget(t.db, [first, last])

    expect(new Set(result.entries.keys())).toEqual(new Set([first.id, last.id]))
    expect(result.entries.has(between.id)).toBe(false)
    expect(result.entries.get(first.id)).toEqual({
      old: { retrievalCount: 3 },
      new: { retrievalCount: 4 },
      names: {},
    })
    expect(result.entries.get(last.id)).toEqual({
      old: { retrievalCount: 5 },
      new: { retrievalCount: 6 },
      names: {},
    })
  })
})

describe('walkTarget — the pair and metadata refs', () => {
  it("records the pair and both names on every entry seeded from the relationship's own delete", async () => {
    const { update, relationshipId } = await seedRelationship()
    await act('act_ally', relate('ally'))
    const ally = await onlyUpdate('act_ally')
    await act('act_unlink', {
      kind: 'deleteCharacterRelationship',
      source: 'user_edit',
      payload: { branchId: 'b1', id: relationshipId },
    })
    expect((await only('act_unlink')).op).toBe('delete')

    const result = await walkTarget(t.db, [update, ally])

    expect(result.entries.get(update.id)).toEqual(RIVAL)
    expect(result.entries.get(ally.id)).toEqual({
      old: { kind: 'rival' },
      new: { kind: 'ally' },
      pairIds: ['char_kael', 'char_mira'],
      names: { char_kael: 'Kael', char_mira: 'Mira' },
    })
  })

  it("records the pair in the row's order, whichever end the write named first", async () => {
    await t.db.insert(entities).values([entity('char_kael', 'Kael'), entity('char_mira', 'Mira')])
    const fromMira = (view: string): PipelineAction => ({
      kind: 'upsertCharacterRelationship',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        subjectId: 'char_mira',
        objectId: 'char_kael',
        kind: view,
        inverseKind: null,
      },
    })
    await act('act_rel', fromMira('wary'))
    await act('act_fond', fromMira('fond'))
    const update = await onlyUpdate('act_fond')

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toEqual({
      old: { inverseKind: 'wary' },
      new: { inverseKind: 'fond' },
      pairIds: ['char_kael', 'char_mira'],
      names: { char_kael: 'Kael', char_mira: 'Mira' },
    })
  })

  it.each([
    { aId: 'char_kael' },
    { bId: 'char_mira' },
    { aId: '', bId: 'char_mira' },
    { aId: 'char_kael', bId: '' },
  ])('records no pair from a seed whose ends are %j', async (ends) => {
    await t.db.insert(deltas).values([
      {
        id: 'dl_ghost',
        branchId: 'b1',
        entryId: null,
        actionId: 'act_ghost',
        logPosition: 1000,
        source: 'user_edit',
        targetTable: 'character_relationships',
        targetId: 'rel_ghost',
        op: 'update',
        undoPayload: { kind: 'friend' },
        createdAt: 1000,
      },
      {
        id: 'dl_holder',
        branchId: 'b1',
        entryId: null,
        actionId: 'act_holder',
        logPosition: 1001,
        source: 'user_edit',
        targetTable: 'entities',
        targetId: 'char_ghost',
        op: 'delete',
        undoPayload: {
          id: 'char_ghost',
          name: 'Ghost',
          relationships: [{ id: 'rel_ghost', kind: 'rival', ...ends }],
        },
        createdAt: 1001,
      },
    ])
    const update = await onlyUpdate('act_ghost')

    const result = await walkTarget(t.db, [update])

    // Strict: a pairIds key carried as undefined would pass toEqual.
    expect(result.entries.get(update.id)).toStrictEqual({
      old: { kind: 'friend' },
      new: { kind: 'rival' },
      names: {},
    })
  })

  it("names a story entry's metadata refs, a deleted entity and happening from their delete payloads", async () => {
    await t.db
      .insert(entities)
      .values([
        entity('char_kael', 'Kael'),
        entity('char_mira', 'Mira'),
        entity('char_sable', 'Sable'),
        entity('loc_ford', 'The ford', { kind: 'location', state: {} }),
      ])
    await t.db.insert(happenings).values({
      id: 'hap_fire',
      branchId: 'b1',
      title: 'The keep burns',
      createdAt: 1,
      updatedAt: 1,
    })
    await t.db
      .insert(storyEntries)
      .values(
        storyEntry({ sceneEntities: ['char_kael'], currentLocationId: null, worldTime: 3600 }),
      )
    await act(
      'act_1',
      updateMetadata({
        sceneEntities: ['char_kael', 'char_mira'],
        currentLocationId: 'loc_ford',
        leadId: 'char_sable',
        injectedHappenings: ['hap_fire'],
      }),
    )
    await act('act_2', deleteEntity('char_mira'))
    await act('act_3', {
      kind: 'deleteHappening',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'hap_fire' },
    })
    const update = await onlyUpdate('act_1')

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toEqual({
      old: {
        metadata: {
          injectedHappenings: null,
          leadId: null,
          sceneEntities: ['char_kael'],
          currentLocationId: null,
        },
      },
      new: {
        metadata: {
          sceneEntities: ['char_kael', 'char_mira'],
          currentLocationId: 'loc_ford',
          worldTime: 3600,
          leadId: 'char_sable',
          injectedHappenings: ['hap_fire'],
        },
      },
      names: {
        hap_fire: 'The keep burns',
        char_kael: 'Kael',
        char_mira: 'Mira',
        char_sable: 'Sable',
        loc_ford: 'The ford',
      },
    })
  })

  it("names the refs of a story entry's metadata absent before, off its new value's keys", async () => {
    await t.db
      .insert(entities)
      .values([
        entity('char_kael', 'Kael'),
        entity('loc_ford', 'The ford', { kind: 'location', state: {} }),
      ])
    await t.db.insert(happenings).values({
      id: 'hap_fire',
      branchId: 'b1',
      title: 'The keep burns',
      createdAt: 1,
      updatedAt: 1,
    })
    await t.db.insert(storyEntries).values(storyEntry(null))
    await act(
      'act_1',
      updateMetadata({
        sceneEntities: ['char_kael'],
        currentLocationId: 'loc_ford',
        worldTime: 3600,
        leadId: 'char_kael',
        injectedHappenings: ['hap_fire'],
      }),
    )
    const update = await onlyUpdate('act_1')
    expect(update.undoPayload).toEqual({ metadata: null })

    const result = await walkTarget(t.db, [update])

    expect(result.entries.get(update.id)).toEqual({
      old: { metadata: null },
      new: {
        metadata: {
          sceneEntities: ['char_kael'],
          currentLocationId: 'loc_ford',
          worldTime: 3600,
          leadId: 'char_kael',
          injectedHappenings: ['hap_fire'],
        },
      },
      names: { char_kael: 'Kael', loc_ford: 'The ford', hap_fire: 'The keep burns' },
    })
  })
})

describe('DIFF_TABLE_ROWS', () => {
  it("keys each of the twelve tables to that table's row, id and branch columns", () => {
    const names = [
      'entities',
      'lore',
      'threads',
      'happenings',
      'character_relationships',
      'happening_involvements',
      'happening_awareness',
      'story_entries',
      'chapters',
      'translations',
      'branch_era_flips',
      'entry_assets',
    ] as const
    expect(Object.keys(DIFF_TABLE_ROWS).sort()).toEqual([...names].sort())
    for (const name of names) {
      const { table, idCol, branchCol } = DIFF_TABLE_ROWS[name]
      expect([
        getTableName(table),
        getTableName(idCol.table),
        getTableName(branchCol.table),
      ]).toEqual([name, name, name])
      expect([idCol.name, branchCol.name]).toEqual(['id', 'branch_id'])
    }
  })
})

describe('isRetrievalBump', () => {
  it('leaves out exactly the awareness updates the History query leaves out', async () => {
    await t.db.insert(entities).values(entity('char_aria', 'Aria'))
    await t.db.insert(happenings).values({
      id: 'hap_fire',
      branchId: 'b1',
      title: 'The keep burns',
      createdAt: 1,
      updatedAt: 1,
    })
    await t.db
      .insert(happeningAwareness)
      .values({ id: 'haw_fire', branchId: 'b1', happeningId: 'hap_fire', characterId: 'char_aria' })
    const update = (
      id: string,
      logPosition: number,
      undoPayload: Record<string, unknown>,
    ): NewDelta => ({
      id,
      branchId: 'b1',
      entryId: null,
      actionId: `act_${id}`,
      logPosition,
      source: 'ai_classifier',
      targetTable: 'happening_awareness',
      targetId: 'haw_fire',
      op: 'update',
      undoPayload,
      createdAt: logPosition,
    })
    await t.db.insert(deltas).values([
      // One key that isn't the count, as a single-field awareness edit writes. The only row
      // requested: the others reach the walk's entries by classification alone.
      update('dl_source', 1, { source: null }),
      // Undo counts run in log order, so the bump sits between two counts.
      update('dl_meta', 2, { retrievalCount: 0, $machinePin: true }),
      update('dl_bare', 3, { retrievalCount: 1 }),
      update('dl_mixed', 4, { retrievalCount: 2, source: null }),
      update('dl_decay', 5, { decayResistance: 0.5 }),
      update('dl_empty', 6, {}),
    ])
    const written = (await t.db
      .select()
      .from(deltas)
      .where(eq(deltas.targetId, 'haw_fire'))
      .orderBy(asc(deltas.logPosition))) as Delta[]

    expect(written.map((d) => [d.id, isRetrievalBump(d)])).toEqual([
      ['dl_source', false],
      ['dl_meta', false],
      ['dl_bare', true],
      ['dl_mixed', false],
      ['dl_decay', false],
      ['dl_empty', false],
    ])
    const chunk = await loadHistoryChunk(t.db, {
      branchId: 'b1',
      targetTable: 'entities',
      targetId: 'char_aria',
      sort: 'oldest',
      cursor: null,
    })
    const listed = chunk.rows.map((row) => row.delta.id)
    expect(listed).toEqual(['dl_source', 'dl_meta', 'dl_mixed', 'dl_decay', 'dl_empty'])
    expect(listed).toEqual(written.filter((d) => !isRetrievalBump(d)).map((d) => d.id))
    const walked = await walkTarget(t.db, [await onlyUpdate('act_dl_source')])
    expect(new Set(walked.entries.keys())).toEqual(
      new Set(['dl_meta', 'dl_mixed', 'dl_source', 'dl_decay', 'dl_empty']),
    )
  })

  it('is false off the awareness table, for a create, and for an empty payload', () => {
    expect(
      isRetrievalBump({
        targetTable: 'entities',
        op: 'update',
        undoPayload: { retrievalCount: 1 },
      }),
    ).toBe(false)
    expect(
      isRetrievalBump({
        targetTable: 'happening_involvements',
        op: 'update',
        undoPayload: { retrievalCount: 1 },
      }),
    ).toBe(false)
    expect(
      isRetrievalBump({
        targetTable: 'happening_awareness',
        op: 'create',
        undoPayload: { retrievalCount: 1 },
      }),
    ).toBe(false)
    expect(
      isRetrievalBump({ targetTable: 'happening_awareness', op: 'update', undoPayload: null }),
    ).toBe(false)
    expect(
      isRetrievalBump({ targetTable: 'happening_awareness', op: 'update', undoPayload: {} }),
    ).toBe(false)
  })
})
