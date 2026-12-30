import type { DatabaseSync } from 'node:sqlite'

import { desc, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import {
  branches,
  characterRelationships,
  deltas,
  emptyEntityState,
  ensureVecTablesSql,
  entities,
  happeningAwareness,
  happeningInvolvements,
  happenings,
  sourceHash,
  stories,
  storyEntries,
  translations,
  type CharacterState,
  type CollisionReason,
  type Delta,
  type Entity,
  type EntityKind,
  type EntityState,
  type EntryMetadata,
  type LocationState,
  type NewEntity,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { plantVec } from '@/lib/db/__tests__/vec-fixtures'
import { logger } from '@/lib/diagnostics'
import {
  characterRelationshipsStore,
  entitiesStore,
  entriesStore,
  generationStore,
  happeningAwarenessStore,
  happeningInvolvementsStore,
  happeningsStore,
} from '@/lib/stores'
import { entityLinkRows } from '@/lib/world'

import {
  COLLISION_REJECTION,
  resolveCollision,
  type CollisionResolution,
} from './resolve-collision'
import { reserveRunAfterGateCheck } from '../delta/__tests__/gate-race'
import { applyDeltaAction } from '../delta/apply-delta-action'
import { __resetBranchWriteLocks } from '../delta/branch-write-lock'
import { withKeyLock } from '../delta/key-lock'
import { applyRedo, prepareUndo } from '../delta/redo'
import { selectReversalSet } from '../delta/row-closure'
import { rowLock } from '../delta/row-locks'
import { userOwnsPin } from '../delta/user-precedence'
import { deleteEntityRow } from '../row-delete/delete-entity'
import { setBranchLead } from '../stories/set-lead'
import type { loadHeadTurn as LoadHeadTurn } from '../story-entries/head-turn'
import { updateEntrySceneFields } from '../story-entries/scene-fields'
import { redoLastAction, undoLastAction } from '../story-entries/undo'
import { MACHINE_PIN_KEY, type DbCtx, type PipelineAction } from '../types'

// Fires `onSecond` inside the SECOND `loadHeadTurn` call — the in-lock re-read — so a test can
// land a new tail exactly between the two reads.
const headTurnHook = vi.hoisted(() => ({
  calls: 0,
  onSecond: null as (() => Promise<void>) | null,
}))
vi.mock('../story-entries/head-turn', async (importOriginal) => {
  const real = (await importOriginal()) as { loadHeadTurn: typeof LoadHeadTurn }
  return {
    ...real,
    loadHeadTurn: async (...args: Parameters<typeof LoadHeadTurn>) => {
      headTurnHook.calls += 1
      if (headTurnHook.calls === 2 && headTurnHook.onSecond) await headTurnHook.onSecond()
      return real.loadHeadTurn(...args)
    },
  }
})

let ctx: DbCtx
let sqlite: DatabaseSync

function row(
  id: string,
  kind: EntityKind,
  name: string,
  createdAt: number,
  extra: Partial<NewEntity> = {},
): NewEntity {
  return {
    id,
    branchId: 'b1',
    kind,
    name,
    status: 'active',
    injectionMode: 'auto',
    state: emptyEntityState(kind),
    embeddingStale: 0,
    createdAt,
    updatedAt: createdAt,
    ...extra,
  }
}

const flaggedWith = (partnerId: string): Partial<NewEntity> => ({
  nameCollisionFlag: 1,
  nameCollisionPartnerId: partnerId,
  nameCollisionReason: 'distinct',
})

const characterState = (state: Partial<CharacterState>): CharacterState => ({
  ...emptyEntityState('character'),
  ...state,
})

type MergeResolution = Extract<CollisionResolution, { mode: 'merge' }>

function mergeInto(canonicalId: string, loserId: string): MergeResolution {
  return {
    mode: 'merge',
    canonicalId,
    loserId,
    fromLoser: [],
    deselectedTags: [],
    deselectedKeywords: [],
  }
}

const MERGE_B_INTO_A = mergeInto('char_a', 'char_b')
const KEEP_A_B: CollisionResolution = { mode: 'keep', ids: ['char_a', 'char_b'] }

function renameTo(nameA: string, nameB: string): CollisionResolution {
  return {
    mode: 'rename',
    renames: [
      { id: 'char_a', name: nameA },
      { id: 'char_b', name: nameB },
    ],
  }
}

function plantVectors(id: string): void {
  for (const dim of [384, 8]) {
    plantVec(sqlite, {
      kind: 'entity',
      id,
      branchId: 'b1',
      modelId: `m${dim}`,
      dim,
      sourceHash: sourceHash('h'),
      vector: new Uint8Array(new Float32Array(dim).buffer),
    })
  }
}

function vectorCount(id: string): number {
  const found = sqlite
    .prepare(
      'SELECT (SELECT count(*) FROM entities_vec_384 WHERE id = ?1) + (SELECT count(*) FROM entities_vec_8 WHERE id = ?1) AS n',
    )
    .get(id) as { n: number }
  return found.n
}

async function hydrateStores(): Promise<void> {
  entitiesStore.hydrate('b1', (await ctx.db.select().from(entities)) as never)
  happeningsStore.hydrate('b1', await ctx.db.select().from(happenings))
  happeningAwarenessStore.hydrate('b1', await ctx.db.select().from(happeningAwareness))
  happeningInvolvementsStore.hydrate('b1', await ctx.db.select().from(happeningInvolvements))
  characterRelationshipsStore.hydrate('b1', await ctx.db.select().from(characterRelationships))
}

async function setStatus(id: string, status: Entity['status']): Promise<void> {
  await ctx.db.update(entities).set({ status }).where(eq(entities.id, id))
  await hydrateStores()
}

async function setState(id: string, state: EntityState): Promise<void> {
  await ctx.db.update(entities).set({ state }).where(eq(entities.id, id))
  await hydrateStores()
}

async function setTail(metadata: EntryMetadata): Promise<void> {
  await ctx.db.update(storyEntries).set({ metadata }).where(eq(storyEntries.id, 'entry_2'))
}

/** Flags `id` against `partnerId` (reason `distinct` unless given); null clears both flags. */
async function setFlag(
  id: string,
  partnerId: string | null,
  reason: CollisionReason = 'distinct',
): Promise<void> {
  await ctx.db
    .update(entities)
    .set({
      nameCollisionFlag: partnerId == null ? 0 : 1,
      nameCollisionPartnerId: partnerId,
      nameCollisionReason: partnerId == null ? null : reason,
    })
    .where(eq(entities.id, id))
  await hydrateStores()
}

async function setLeadFlag(id: string): Promise<void> {
  await ctx.db.update(entities).set({ isLead: 1 }).where(eq(entities.id, id))
  await hydrateStores()
}

async function flaggedLeads(): Promise<string[]> {
  return (await ctx.db.select().from(entities))
    .filter((e) => e.isLead === 1)
    .map((e) => e.id)
    .sort()
}

async function entityRow(id: string): Promise<Entity | undefined> {
  const [found] = await ctx.db.select().from(entities).where(eq(entities.id, id))
  return found as Entity | undefined
}

async function characterStateOf(id: string): Promise<CharacterState> {
  return (await entityRow(id))?.state as CharacterState
}

async function tail(): Promise<EntryMetadata> {
  const [found] = await ctx.db.select().from(storyEntries).where(eq(storyEntries.id, 'entry_2'))
  return found.metadata as EntryMetadata
}

async function deltaRows(): Promise<Delta[]> {
  return (await ctx.db.select().from(deltas).orderBy(desc(deltas.logPosition))) as Delta[]
}

async function undoAll() {
  const set = await selectReversalSet(ctx, { branchId: 'b1', target: await deltaRows() })
  const { group, reverse } = await prepareUndo(set, ctx)
  await reverse()
  return group
}

async function setTerms(id: string, terms: Partial<Pick<Entity, 'tags' | 'keywords'>>) {
  await ctx.db.update(entities).set(terms).where(eq(entities.id, id))
  await hydrateStores()
}

async function awarenessIds(): Promise<string[]> {
  return (await ctx.db.select().from(happeningAwareness)).map((r) => r.id).sort()
}

async function translationIds(): Promise<string[]> {
  return (await ctx.db.select().from(translations)).map((r) => r.id).sort()
}

async function relationshipRows() {
  return (await ctx.db.select().from(characterRelationships)).sort((x, y) =>
    x.id.localeCompare(y.id),
  )
}

function byId<T extends { id: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((x, y) => x.id.localeCompare(y.id))
}

// Every table a resolution writes; entities without the columns undo re-derives (stale, touched).
async function worldSnapshot() {
  const db = ctx.db
  return {
    entities: byId((await db.select().from(entities)) as Entity[]).map(
      ({ embeddingStale: _stale, updatedAt: _touched, ...rest }) => rest,
    ),
    awareness: byId(await db.select().from(happeningAwareness)),
    involvements: byId(await db.select().from(happeningInvolvements)),
    relationships: byId(await db.select().from(characterRelationships)),
    translations: byId(await db.select().from(translations)),
    entries: byId(
      await db.select({ id: storyEntries.id, metadata: storyEntries.metadata }).from(storyEntries),
    ),
  }
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function startHardGateRun(): void {
  generationStore.startRun({
    runId: 'r1',
    kind: 'turn',
    gateBehavior: 'hard-gate',
    interruptible: null,
    beforeTurn: false,
    actionId: 'act_r1',
    storyId: 's1',
    branchId: 'b1',
    abortController: new AbortController(),
    currentPhase: 'commit',
    intermediates: {},
    terminal: Promise.resolve(),
    resolveTerminal: () => {},
  })
}

beforeEach(async () => {
  headTurnHook.calls = 0
  headTurnHook.onSecond = null
  generationStore.__reset()
  __resetBranchWriteLocks()
  const test = await createTestDb()
  ctx = { db: test.db, runInTransaction: test.runInTransaction }
  sqlite = test.sqlite
  for (const ddl of ensureVecTablesSql(8)) sqlite.exec(ddl)
  const db = ctx.db
  await db.insert(stories).values({
    id: 's1',
    title: 'T',
    createdAt: 1,
    updatedAt: 1,
  })
  await db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'm', createdAt: 1 })
  await db.insert(entities).values([
    row('char_lead', 'character', 'Kael', 1),
    row('char_kael2', 'character', 'Kael', 2, flaggedWith('char_lead')),
    row('char_a', 'character', 'Brannoc', 1),
    row('char_b', 'character', 'Brannoc', 2, flaggedWith('char_a')),
    row('char_o', 'character', 'Vorne', 1, {
      state: characterState({ current_location_id: 'loc_b', inventory: ['item_b'] }),
    }),
    row('loc_a', 'location', 'Harbor', 1),
    row('loc_b', 'location', 'Harbor', 2, flaggedWith('loc_a')),
    row('item_a', 'item', 'Lantern', 1),
    row('item_b', 'item', 'Lantern', 2, flaggedWith('item_a')),
  ])
  await db.insert(happenings).values([
    { id: 'hap_1', branchId: 'b1', title: 'Fire', createdAt: 1, updatedAt: 1 },
    { id: 'hap_2', branchId: 'b1', title: 'Flood', createdAt: 1, updatedAt: 1 },
    { id: 'hap_3', branchId: 'b1', title: 'Feast', createdAt: 1, updatedAt: 1 },
  ])
  await db.insert(happeningAwareness).values([
    {
      id: 'haw_a1',
      branchId: 'b1',
      happeningId: 'hap_1',
      characterId: 'char_a',
      retrievalCount: 2,
    },
    { id: 'haw_b1', branchId: 'b1', happeningId: 'hap_1', characterId: 'char_b' },
    {
      id: 'haw_b2',
      branchId: 'b1',
      happeningId: 'hap_2',
      characterId: 'char_b',
      retrievalCount: 7,
      source: 'witnessed',
      decayResistance: 0.5,
      learnedAtEntryId: 'entry_1',
    },
  ])
  await db.insert(happeningInvolvements).values({
    id: 'hinv_b1',
    branchId: 'b1',
    happeningId: 'hap_3',
    entityId: 'char_b',
    role: 'witness',
  })
  await db.insert(characterRelationships).values([
    {
      id: 'rel_ao',
      branchId: 'b1',
      aId: 'char_a',
      bId: 'char_o',
      kind: null,
      inverseKind: 'trusts',
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'rel_bo',
      branchId: 'b1',
      aId: 'char_b',
      bId: 'char_o',
      kind: 'rival',
      inverseKind: 'wary',
      createdAt: 1,
      updatedAt: 1,
    },
  ])
  await db.insert(translations).values([
    {
      id: 'tr_b',
      branchId: 'b1',
      targetKind: 'entity',
      targetId: 'char_b',
      field: 'name',
      language: 'cs',
      translatedText: 'x',
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'tr_rel',
      branchId: 'b1',
      targetKind: 'character_relationship',
      targetId: 'rel_bo',
      field: 'kind',
      language: 'cs',
      translatedText: 'y',
      createdAt: 1,
      updatedAt: 1,
    },
  ])
  const scene = {
    sceneEntities: ['char_b', 'char_o'],
    currentLocationId: 'loc_b',
    worldTime: 0,
  } as EntryMetadata
  await db.insert(storyEntries).values([
    {
      id: 'entry_1',
      branchId: 'b1',
      position: 1,
      kind: 'opening',
      content: 'Once.',
      metadata: scene,
      createdAt: 1,
    },
    {
      id: 'entry_2',
      branchId: 'b1',
      position: 2,
      kind: 'ai_reply',
      content: 'Then.',
      metadata: scene,
      createdAt: 2,
    },
  ])
  plantVectors('char_b')
  await hydrateStores()
})

describe('resolveCollision — merge', () => {
  it('moves B onto A under one action_id and leaves B gone with no vectors', async () => {
    await setFlag('char_a', 'char_b')
    expect(vectorCount('char_b')).toBe(2)

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect(await entityRow('char_b')).toBeUndefined()
    expect(vectorCount('char_b')).toBe(0)
    expect((await entityRow('char_a'))?.nameCollisionFlag).toBe(0)

    const aware = await ctx.db.select().from(happeningAwareness)
    expect(aware.map((r) => r.characterId)).toEqual(['char_a', 'char_a'])
    // B's hap_1 row collided with A's: A's stays as it was, B's is dropped.
    expect(aware.find((r) => r.happeningId === 'hap_1')).toMatchObject({
      id: 'haw_a1',
      retrievalCount: 2,
    })
    expect(aware.find((r) => r.happeningId === 'hap_2')).toMatchObject({
      retrievalCount: 7,
      source: 'witnessed',
      decayResistance: 0.5,
      learnedAtEntryId: 'entry_1',
    })
    expect(await ctx.db.select().from(happeningInvolvements)).toMatchObject([
      { happeningId: 'hap_3', entityId: 'char_a', role: 'witness' },
    ])
    // A had a row with Vorne already: A's non-null view wins, B's fills A's empty one.
    expect(await relationshipRows()).toMatchObject([
      { id: 'rel_ao', aId: 'char_a', bId: 'char_o', kind: 'rival', inverseKind: 'trusts' },
    ])
    expect(await translationIds()).toEqual([])
    expect((await tail()).sceneEntities).toEqual(['char_a', 'char_o'])
    expect((await characterStateOf('char_a')).current_location_id).toBe('loc_b')

    const rows = await deltaRows()
    expect(new Set(rows.map((r) => r.actionId)).size).toBe(1)
    // A's two updates: the merge patch (flag), then the scene's tracking (location).
    expect(rows.map((r) => `${r.targetTable}:${r.op}`).sort()).toEqual([
      'character_relationships:update',
      'entities:delete',
      'entities:update',
      'entities:update',
      'happening_awareness:create',
      'happening_involvements:create',
      'story_entries:update',
    ])
  })

  it('CTRL-Z restores B with every row it held, re-flagged and stale; redo merges again', async () => {
    await setFlag('char_a', 'char_b')
    const before = await worldSnapshot()
    await resolveCollision('b1', MERGE_B_INTO_A, ctx)
    const merged = await worldSnapshot()

    const group = await undoAll()

    expect(await worldSnapshot()).toEqual(before)

    expect(await entityRow('char_b')).toMatchObject({ nameCollisionFlag: 1, embeddingStale: 1 })
    expect((await entityRow('char_a'))?.nameCollisionFlag).toBe(1)
    expect(await awarenessIds()).toEqual(['haw_a1', 'haw_b1', 'haw_b2'])
    expect(
      (await ctx.db.select().from(happeningInvolvements)).map((r) => [r.id, r.entityId]),
    ).toEqual([['hinv_b1', 'char_b']])
    expect(await relationshipRows()).toMatchObject([
      { id: 'rel_ao', kind: null, inverseKind: 'trusts' },
      { id: 'rel_bo', kind: 'rival', inverseKind: 'wary' },
    ])
    expect(await translationIds()).toEqual(['tr_b', 'tr_rel'])
    expect((await tail()).sceneEntities).toEqual(['char_b', 'char_o'])

    plantVectors('char_b')
    await applyRedo(group, ctx)

    expect(await worldSnapshot()).toEqual(merged)
    expect(await entityRow('char_b')).toBeUndefined()
    expect(vectorCount('char_b')).toBe(0)
    expect((await ctx.db.select().from(happeningAwareness)).map((r) => r.characterId)).toEqual([
      'char_a',
      'char_a',
    ])
    expect(await relationshipRows()).toMatchObject([{ id: 'rel_ao', kind: 'rival' }])
    expect((await tail()).sceneEntities).toEqual(['char_a', 'char_o'])
  })

  it("waits out a scene edit holding the tail's lock, then plans from the edited scene", async () => {
    let release = () => {}
    const commitGate = new Promise<void>((resolve) => {
      release = resolve
    })
    let parked = false
    const gated: DbCtx = {
      ...ctx,
      runInTransaction: async (ops) => {
        if (!parked) {
          parked = true
          await commitGate
        }
        return ctx.runInTransaction(ops)
      },
    }

    const sceneEdit = updateEntrySceneFields(
      'b1',
      'entry_2',
      { sceneEntities: ['char_b', 'char_o', 'char_lead'] },
      gated,
    )
    await flush()
    expect(parked).toBe(true)
    let settled = false
    const merging = resolveCollision('b1', MERGE_B_INTO_A, gated).finally(() => {
      settled = true
    })
    await flush()
    expect(settled).toBe(false)
    release()

    expect(await sceneEdit).toEqual({ status: 'ok' })
    expect(await merging).toEqual({ status: 'ok' })
    expect([...(await tail()).sceneEntities].sort()).toEqual(['char_a', 'char_lead', 'char_o'])
  })

  it('refuses parent-chain-broken when a rewritten parent leads into a stored loop', async () => {
    await ctx.db.insert(entities).values([
      row('loc_x', 'location', 'Cove', 1, {
        state: { parent_location_id: 'loc_y' } satisfies LocationState,
      }),
      row('loc_y', 'location', 'Reef', 1, {
        state: { parent_location_id: 'loc_x' } satisfies LocationState,
      }),
      row('loc_c', 'location', 'Pier', 1, {
        state: { parent_location_id: 'loc_b' } satisfies LocationState,
      }),
    ])
    await ctx.db
      .update(entities)
      .set({ state: { parent_location_id: 'loc_x' } satisfies LocationState })
      .where(eq(entities.id, 'loc_a'))
    await hydrateStores()

    expect(await resolveCollision('b1', mergeInto('loc_a', 'loc_b'), ctx)).toMatchObject({
      status: 'rejected',
      code: 'parent-chain-broken',
    })
    expect(await deltaRows()).toEqual([])
  })

  it("deletes exactly B's link rows through the cascade, the rows the plan moved", async () => {
    const linkIds = async () => [
      ...(await ctx.db.select().from(happeningAwareness)).map((r) => r.id),
      ...(await ctx.db.select().from(happeningInvolvements)).map((r) => r.id),
      ...(await ctx.db.select().from(characterRelationships)).map((r) => r.id),
    ]
    const before = await linkIds()
    const links = entityLinkRows({
      id: 'char_b',
      branchAwareness: await ctx.db
        .select()
        .from(happeningAwareness)
        .where(eq(happeningAwareness.branchId, 'b1')),
      branchInvolvements: await ctx.db
        .select()
        .from(happeningInvolvements)
        .where(eq(happeningInvolvements.branchId, 'b1')),
      branchRelationships: await ctx.db
        .select()
        .from(characterRelationships)
        .where(eq(characterRelationships.branchId, 'b1')),
    })

    await resolveCollision('b1', MERGE_B_INTO_A, ctx)

    const after = new Set(await linkIds())
    expect(before.filter((id) => !after.has(id)).sort()).toEqual(
      [...links.awareness, ...links.involvements, ...links.relationships].map((r) => r.id).sort(),
    )
  })

  it('rewrites an inventory ref to the surviving item in one update', async () => {
    expect(await resolveCollision('b1', mergeInto('item_a', 'item_b'), ctx)).toEqual({
      status: 'ok',
    })

    expect((await characterStateOf('char_o')).inventory).toEqual(['item_a'])
    expect((await deltaRows()).filter((r) => r.targetId === 'char_o')).toHaveLength(1)
  })

  it('rewrites current_location_id and the tail location to the surviving location; CTRL-Z puts them back', async () => {
    expect(await resolveCollision('b1', mergeInto('loc_a', 'loc_b'), ctx)).toEqual({
      status: 'ok',
    })

    expect((await characterStateOf('char_o')).current_location_id).toBe('loc_a')
    expect((await deltaRows()).filter((r) => r.targetId === 'char_o')).toHaveLength(1)
    expect((await tail()).currentLocationId).toBe('loc_a')

    await undoAll()

    expect((await characterStateOf('char_o')).current_location_id).toBe('loc_b')
    expect((await tail()).currentLocationId).toBe('loc_b')
    expect((await entityRow('loc_b'))?.nameCollisionFlag).toBe(1)
  })

  it('refuses a merge whose loser is the flagged lead with lead-entity, writing nothing', async () => {
    await setLeadFlag('char_b')
    const before = await worldSnapshot()

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toMatchObject({
      status: 'rejected',
      code: 'lead-entity',
    })

    expect(await worldSnapshot()).toEqual(before)
    expect(await deltaRows()).toEqual([])
  })

  it('merges a namesake into the lead: the loser goes, the lead stays the only flagged row', async () => {
    await setLeadFlag('char_lead')
    await setFlag('char_lead', 'char_kael2')

    expect(await resolveCollision('b1', mergeInto('char_lead', 'char_kael2'), ctx)).toEqual({
      status: 'ok',
    })

    expect(await entityRow('char_kael2')).toBeUndefined()
    expect(await entityRow('char_lead')).toMatchObject({ name: 'Kael', nameCollisionFlag: 0 })
    expect(await flaggedLeads()).toEqual(['char_lead'])
  })

  it('refuses a merge whose loser a stamp on this branch names, a former lead, writing nothing', async () => {
    const stamped: EntryMetadata = {
      sceneEntities: ['char_b', 'char_o'],
      currentLocationId: 'loc_b',
      worldTime: 0,
      leadId: 'char_b',
    }
    await ctx.db
      .update(storyEntries)
      .set({ metadata: stamped })
      .where(eq(storyEntries.id, 'entry_1'))
    const before = await worldSnapshot()

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toMatchObject({
      status: 'rejected',
      code: 'lead-entity',
    })

    expect(await worldSnapshot()).toEqual(before)
    expect(await deltaRows()).toEqual([])
  })

  it('waits out a lead set onto the loser still committing, then refuses lead-entity', async () => {
    await ctx.db.update(stories).set({ status: 'active' }).where(eq(stories.id, 's1'))
    await setLeadFlag('char_lead')
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    // A failed assertion would leave the row lock held for every later test on that key.
    onTestFinished(() => release())
    // The set has dispatched but can't commit, so the store still reads the loser unflagged.
    const held = withKeyLock(rowLock('entities')({ branchId: 'b1', id: 'char_b' }), () => gate)
    const setting = setBranchLead('b1', 'char_b', ctx)
    await flush()
    const merging = resolveCollision('b1', MERGE_B_INTO_A, ctx)
    await flush()
    expect(entitiesStore.getEntities('b1').get('char_b')?.isLead).toBe(0)
    release()
    await held

    expect(await setting).toEqual({ status: 'ok' })
    expect(await merging).toMatchObject({ status: 'rejected', code: 'lead-entity' })
    expect(await entityRow('char_b')).toMatchObject({ isLead: 1 })
    expect(await flaggedLeads()).toEqual(['char_b'])
  })

  it('holds a lead set onto the loser dispatched while it waits on another write, keeping the lead', async () => {
    await ctx.db.update(stories).set({ status: 'active' }).where(eq(stories.id, 's1'))
    await setLeadFlag('char_lead')
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    // A failed assertion would leave the row lock held for every later test on that key.
    onTestFinished(() => release())
    // The merge's group queues behind this edit on the loser's row; the set comes after the build.
    const held = withKeyLock(rowLock('entities')({ branchId: 'b1', id: 'char_b' }), () => gate)
    const editing = applyDeltaAction(
      {
        branchId: 'b1',
        actionId: 'act_edit',
        action: {
          kind: 'updateEntity',
          source: 'user_edit',
          payload: { branchId: 'b1', id: 'char_b', patch: { description: 'edited' } },
        },
      },
      ctx,
    )
    await flush()
    const merging = resolveCollision('b1', MERGE_B_INTO_A, ctx)
    await flush()
    const setting = setBranchLead('b1', 'char_b', ctx)
    await flush()
    release()
    await held
    const [edited, merged, set] = await Promise.all([editing, merging, setting])

    expect(await flaggedLeads()).toEqual(['char_lead'])
    expect(await entityRow('char_b')).toBeUndefined()
    expect(edited).toMatchObject({ status: 'ok' })
    expect(merged).toEqual({ status: 'ok' })
    expect(set).toEqual({ status: 'rejected', code: 'wrong-branch' })
  })

  it('merges a loser a stamp names only on another branch', async () => {
    await ctx.db.insert(branches).values({ id: 'b2', storyId: 's1', name: 'other', createdAt: 1 })
    await ctx.db.insert(storyEntries).values({
      id: 'entry_b2',
      branchId: 'b2',
      position: 1,
      kind: 'ai_reply',
      content: 'Elsewhere.',
      metadata: { sceneEntities: [], currentLocationId: null, worldTime: 0, leadId: 'char_b' },
      createdAt: 1,
    })

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect(await entityRow('char_b')).toBeUndefined()
  })

  it('refuses parent-cycle when the canonical descends from the loser', async () => {
    await ctx.db.insert(entities).values(
      row('loc_m', 'location', 'Dock', 1, {
        state: { parent_location_id: 'loc_b' } satisfies LocationState,
      }),
    )
    await ctx.db
      .update(entities)
      .set({ state: { parent_location_id: 'loc_m' } satisfies LocationState })
      .where(eq(entities.id, 'loc_a'))
    await hydrateStores()

    expect(await resolveCollision('b1', mergeInto('loc_a', 'loc_b'), ctx)).toMatchObject({
      status: 'rejected',
      code: 'parent-cycle',
    })
    expect(await deltaRows()).toEqual([])
  })

  it('refuses in-flight when a new tail lands while it takes the tail lock', async () => {
    headTurnHook.onSecond = async () => {
      await ctx.db.insert(storyEntries).values({
        id: 'entry_3',
        branchId: 'b1',
        position: 3,
        kind: 'ai_reply',
        content: 'Now.',
        metadata: {
          sceneEntities: ['char_b'],
          currentLocationId: null,
          worldTime: 0,
        } as EntryMetadata,
        createdAt: 3,
      })
    }

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toMatchObject({
      status: 'rejected',
      code: 'in-flight',
    })
    expect(await deltaRows()).toEqual([])
  })

  it('refuses in-flight when a hard-gate run starts while it takes the tail lock', async () => {
    headTurnHook.onSecond = async () => startHardGateRun()

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toMatchObject({
      status: 'rejected',
      code: 'in-flight',
    })
    expect(await deltaRows()).toEqual([])
  })
})

// chapter-close.md → 3d and world.md → Reversibility: B's flood row moves as a copy of a machine
// pin; the user set B's fire pin, which carries onto A's machine-pinned fire row.
describe('resolveCollision — merge keeps a pin owner', () => {
  const pinAwareness = (
    source: PipelineAction['source'],
    characterId: string,
    decayResistance: number,
    proseEntryId: string | null = null,
  ): PipelineAction => ({
    kind: 'upsertHappeningAwareness',
    source,
    payload: { branchId: 'b1', characterId, happeningId: 'hap_1', decayResistance, proseEntryId },
  })
  const write = async (action: PipelineAction, actionId: string, entryId: string | null = null) =>
    expect(
      (await applyDeltaAction({ action, actionId, branchId: 'b1', entryId }, ctx)).status,
    ).toBe('ok')
  const pinOf = async (id: string) =>
    (await ctx.db.select().from(happeningAwareness).where(eq(happeningAwareness.id, id)))[0]
      ?.decayResistance
  const merge = async (): Promise<Delta[]> => {
    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })
    const [head] = await deltaRows()
    return (await deltaRows()).filter((d) => d.actionId === head.actionId)
  }
  // The merge's group alone, with a later write left standing. CTRL-Z never reaches this state: it
  // takes the newer write first (a user pin edit, or the turn whose prose let a pass move the pin).
  const reverseMergeAlone = async (group: readonly Delta[]) => {
    const set = await selectReversalSet(ctx, { branchId: 'b1', target: [...group] })
    const { group: redo, reverse } = await prepareUndo(set, ctx)
    await reverse()
    return redo
  }
  const carryOf = (group: readonly Delta[]) =>
    group.find((d) => d.targetTable === 'happening_awareness' && d.op === 'update')

  beforeEach(async () => {
    await ctx.db
      .update(happeningAwareness)
      .set({ decayResistance: 0.3 })
      .where(eq(happeningAwareness.id, 'haw_a1'))
    await hydrateStores()
    await write(pinAwareness('user_edit', 'char_b', 0.6), 'act_user_pin')
  })

  it("marks a moved machine pin and carries the user's pin onto A's row in the one group", async () => {
    const group = await merge()

    const [copy] = await ctx.db
      .select()
      .from(happeningAwareness)
      .where(eq(happeningAwareness.happeningId, 'hap_2'))
    expect(copy.characterId).toBe('char_a')
    const created = group.find((d) => d.targetId === copy.id)
    expect(created).toMatchObject({ op: 'create', undoPayload: { [MACHINE_PIN_KEY]: true } })
    expect(await userOwnsPin(ctx, 'b1', copy.id)).toBe(false)

    expect(carryOf(group)).toMatchObject({
      targetId: 'haw_a1',
      undoPayload: { decayResistance: 0.3 },
    })
    expect(await pinOf('haw_a1')).toBe(0.6)
    expect(await userOwnsPin(ctx, 'b1', 'haw_a1')).toBe(true)
  })

  it('CTRL-Z puts the carried pin back with its owner, and redo restores the merge exactly', async () => {
    entriesStore.hydrate('b1', await ctx.db.select().from(storyEntries))
    const before = { world: await worldSnapshot(), deltas: await deltaRows() }
    await merge()
    const merged = { world: await worldSnapshot(), deltas: await deltaRows() }

    expect(await undoLastAction('b1', ctx)).toEqual({ status: 'ok' })

    expect({ world: await worldSnapshot(), deltas: await deltaRows() }).toEqual(before)
    expect(await pinOf('haw_a1')).toBe(0.3)
    expect(await userOwnsPin(ctx, 'b1', 'haw_a1')).toBe(false)

    plantVectors('char_b')
    expect(await redoLastAction('b1', ctx)).toEqual({ status: 'ok' })

    expect({ world: await worldSnapshot(), deltas: await deltaRows() }).toEqual(merged)
  })

  it('reversing the merge alone leaves a pin the user set on A since, which stays theirs, and redo is exact', async () => {
    const group = await merge()
    await write(pinAwareness('user_edit', 'char_a', 0.9), 'act_user_repin')
    const repinned = { world: await worldSnapshot(), deltas: await deltaRows() }

    const redo = await reverseMergeAlone(group)

    expect(await pinOf('haw_a1')).toBe(0.9)
    expect(await userOwnsPin(ctx, 'b1', 'haw_a1')).toBe(true)
    expect((await deltaRows()).map((d) => d.id)).not.toContain(carryOf(group)!.id)

    plantVectors('char_b')
    await applyRedo(redo, ctx)

    expect({ world: await worldSnapshot(), deltas: await deltaRows() }).toEqual(repinned)
  })

  it("reversing the merge alone leaves a pass's later pin on A, which stops being the user's", async () => {
    const group = await merge()
    await write(
      {
        kind: 'createStoryEntry',
        source: 'ai_classifier',
        payload: {
          entry: {
            id: 'entry_3',
            branchId: 'b1',
            position: 3,
            kind: 'ai_reply',
            content: 'Later.',
            createdAt: 3,
          },
        },
      },
      'act_turn_3',
      'entry_3',
    )
    await write(
      pinAwareness('periodic_classifier', 'char_a', 0.1, 'entry_3'),
      'act_pass',
      'entry_3',
    )
    expect(await pinOf('haw_a1')).toBe(0.1)

    await reverseMergeAlone(group)

    expect(await pinOf('haw_a1')).toBe(0.1)
    expect(await userOwnsPin(ctx, 'b1', 'haw_a1')).toBe(false)
  })
})

// A run reserving right after the build's gate check settles the writes dispatched so far, so the
// resolution must be among them (generation-pipeline.md → Action rejection — defense in depth).
describe('resolveCollision — dispatches in the tick of its gate check', () => {
  it.each([
    ['merge', MERGE_B_INTO_A],
    ['keep', KEEP_A_B],
  ])('%s: a run reserving right after the check waits for the write', async (_, resolution) => {
    // Check 1 is resolveCollision's own; check 2 is the build's, right before the dispatch.
    const race = reserveRunAfterGateCheck(2, startHardGateRun)
    try {
      const resolving = resolveCollision('b1', resolution, ctx)
      await race.settled
      // Read as the run's wait ends: a write dispatched after that has no deltas yet.
      expect((await deltaRows()).length).toBeGreaterThan(0)
      expect(race.checks()).toBe(2)
      expect(await resolving).toEqual({ status: 'ok' })
    } finally {
      race.restore()
    }
  })
})

describe('resolveCollision — merge re-points and clears flags', () => {
  it("re-points a flag on B at A and clears A's; CTRL-Z restores both, redo is exact", async () => {
    await ctx.db.insert(entities).values(
      row('char_c', 'character', 'Brannoc', 3, {
        nameCollisionFlag: 1,
        nameCollisionPartnerId: 'char_b',
        nameCollisionReason: 'alike',
      }),
    )
    await setFlag('char_a', 'char_b')
    const before = await worldSnapshot()

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })
    const merged = await worldSnapshot()

    expect(await entityRow('char_a')).toMatchObject({
      nameCollisionFlag: 0,
      nameCollisionPartnerId: null,
      nameCollisionReason: null,
    })
    expect(await entityRow('char_c')).toMatchObject({
      nameCollisionFlag: 1,
      nameCollisionPartnerId: 'char_a',
      nameCollisionReason: 'alike',
    })
    expect(
      (await deltaRows()).filter((r) => r.targetId === 'char_c').map((r) => r.undoPayload),
    ).toEqual([{ nameCollisionPartnerId: 'char_b' }])

    const group = await undoAll()

    expect(await worldSnapshot()).toEqual(before)
    expect(await entityRow('char_a')).toMatchObject({
      nameCollisionFlag: 1,
      nameCollisionPartnerId: 'char_b',
    })
    expect(await entityRow('char_c')).toMatchObject({ nameCollisionPartnerId: 'char_b' })

    await applyRedo(group, ctx)

    expect(await worldSnapshot()).toEqual(merged)
  })

  it("adds the name the merge doesn't keep to the merged row's keywords", async () => {
    await ctx.db
      .update(entities)
      .set({ name: 'Brannoc the Younger' })
      .where(eq(entities.id, 'char_b'))
    await hydrateStores()

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect(await entityRow('char_a')).toMatchObject({
      name: 'Brannoc',
      keywords: ['Brannoc the Younger'],
    })
  })
})

describe("resolveCollision — merge re-points the canonical at the loser's partner", () => {
  it("points A at the namesake B named, with B's reason; CTRL-Z restores both, redo re-takes them", async () => {
    await ctx.db.insert(entities).values(row('char_t', 'character', 'Brannoc', 3))
    await setFlag('char_b', 'char_t', 'in-scene')
    await setFlag('char_a', 'char_b')
    const before = await worldSnapshot()

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })
    const merged = await worldSnapshot()
    const flagOf = async (id: string) => {
      const found = await entityRow(id)
      return [found?.nameCollisionFlag, found?.nameCollisionPartnerId, found?.nameCollisionReason]
    }

    expect(await flagOf('char_a')).toEqual([1, 'char_t', 'in-scene'])
    expect(await flagOf('char_t')).toEqual([0, null, null])

    const group = await undoAll()

    expect(await worldSnapshot()).toEqual(before)
    expect(await flagOf('char_a')).toEqual([1, 'char_b', 'distinct'])

    await applyRedo(group, ctx)

    expect(await worldSnapshot()).toEqual(merged)
    expect(await flagOf('char_a')).toEqual([1, 'char_t', 'in-scene'])
  })
})

describe('resolveCollision — merge tags and keywords', () => {
  beforeEach(async () => {
    await setTerms('char_a', { tags: ['guard'], keywords: ['the guard'] })
    await setTerms('char_b', { tags: ['captain'], keywords: ['Captain Brannoc'] })
  })

  it("adds B's tags and keywords after A's own; CTRL-Z puts A's lists back", async () => {
    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect(await entityRow('char_a')).toMatchObject({
      tags: ['guard', 'captain'],
      keywords: ['the guard', 'Captain Brannoc'],
    })

    await undoAll()

    expect(await entityRow('char_a')).toMatchObject({ tags: ['guard'], keywords: ['the guard'] })
  })

  it("a merge's case-twin tag undoes to the canonical's own tags", async () => {
    await setTerms('char_a', { tags: ['Brave'] })
    await setTerms('char_b', { tags: ['brave', 'tall'] })

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })
    expect(await entityRow('char_a')).toMatchObject({ tags: ['Brave', 'tall'] })

    await undoAll()
    expect(await entityRow('char_a')).toMatchObject({ tags: ['Brave'] })
    expect(await entityRow('char_b')).toMatchObject({ tags: ['brave', 'tall'] })
  })

  it('leaves out a deselected tag and keyword, whichever row held it', async () => {
    const resolution: MergeResolution = {
      ...MERGE_B_INTO_A,
      deselectedTags: ['captain'],
      deselectedKeywords: ['THE GUARD'],
    }

    expect(await resolveCollision('b1', resolution, ctx)).toEqual({ status: 'ok' })

    expect(await entityRow('char_a')).toMatchObject({
      tags: ['guard'],
      keywords: ['Captain Brannoc'],
    })
  })
})

describe('resolveCollision — merge seats the canonical in the tail scene', () => {
  const deltasOn = async (id: string) =>
    (await deltaRows()).filter((r) => r.targetId === id).map((r) => r.op)

  it('promotes a staged canonical under the one action_id; CTRL-Z re-stages it, redo is exact', async () => {
    await setStatus('char_a', 'staged')
    const before = await worldSnapshot()

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })
    const merged = await worldSnapshot()

    expect((await entityRow('char_a'))?.status).toBe('active')
    expect((await tail()).sceneEntities).toEqual(['char_a', 'char_o'])
    expect(new Set((await deltaRows()).map((r) => r.actionId)).size).toBe(1)

    const group = await undoAll()

    expect(await worldSnapshot()).toEqual(before)
    expect((await entityRow('char_a'))?.status).toBe('staged')

    await applyRedo(group, ctx)

    expect(await worldSnapshot()).toEqual(merged)
  })

  it("promotes the canonical when the loser's staged status was chosen", async () => {
    await setStatus('char_b', 'staged')
    const resolution = { ...MERGE_B_INTO_A, fromLoser: ['status'] as const }

    expect(await resolveCollision('b1', resolution, ctx)).toEqual({ status: 'ok' })

    expect((await entityRow('char_a'))?.status).toBe('active')
  })

  it("takes the loser's active status over a staged canonical without a second status write", async () => {
    await setStatus('char_a', 'staged')
    const resolution = { ...MERGE_B_INTO_A, fromLoser: ['status'] as const }

    expect(await resolveCollision('b1', resolution, ctx)).toEqual({ status: 'ok' })

    expect((await entityRow('char_a'))?.status).toBe('active')
  })

  it("promotes a retired canonical given the loser's staged status; CTRL-Z re-retires it, redo is exact", async () => {
    await setStatus('char_a', 'retired')
    await setStatus('char_b', 'staged')
    const before = await worldSnapshot()

    const resolution = { ...MERGE_B_INTO_A, fromLoser: ['status'] as const }
    expect(await resolveCollision('b1', resolution, ctx)).toEqual({ status: 'ok' })
    const merged = await worldSnapshot()

    expect((await entityRow('char_a'))?.status).toBe('active')

    const group = await undoAll()

    expect(await worldSnapshot()).toEqual(before)
    expect((await entityRow('char_a'))?.status).toBe('retired')

    await applyRedo(group, ctx)

    expect(await worldSnapshot()).toEqual(merged)
  })

  it("keeps the loser's retired status over a staged canonical: only staged is promoted", async () => {
    await setStatus('char_a', 'staged')
    await setStatus('char_b', 'retired')
    const resolution = { ...MERGE_B_INTO_A, fromLoser: ['status'] as const }

    expect(await resolveCollision('b1', resolution, ctx)).toEqual({ status: 'ok' })

    expect((await entityRow('char_a'))?.status).toBe('retired')
  })

  it('promotes a staged canonical location the tail now stands at, and tracks no character', async () => {
    await setStatus('loc_a', 'staged')

    expect(await resolveCollision('b1', mergeInto('loc_a', 'loc_b'), ctx)).toEqual({
      status: 'ok',
    })

    expect((await entityRow('loc_a'))?.status).toBe('active')
    expect((await tail()).currentLocationId).toBe('loc_a')
    // The ref rewrite moves Vorne off the loser; nothing tracks char_b (in the scene, no location).
    expect((await characterStateOf('char_o')).current_location_id).toBe('loc_a')
    expect(await deltasOn('char_o')).toEqual(['update'])
    expect(await deltasOn('char_b')).toEqual([])
  })

  it("tracks the canonical at the tail's location and writes nothing to the deleted loser", async () => {
    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect((await characterStateOf('char_a')).current_location_id).toBe('loc_b')
    expect(await deltasOn('char_b')).toEqual(['delete'])
  })

  it('keeps the location of a canonical the scene already held, and still promotes it', async () => {
    await setTail({
      sceneEntities: ['char_a', 'char_b', 'char_o'],
      currentLocationId: 'loc_b',
      worldTime: 0,
    })
    await setStatus('char_a', 'staged')
    await setState('char_a', characterState({ current_location_id: 'loc_a' }))

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect((await tail()).sceneEntities).toEqual(['char_a', 'char_o'])
    expect(await entityRow('char_a')).toMatchObject({
      status: 'active',
      state: { current_location_id: 'loc_a' },
    })
  })

  it("leaves the canonical's location alone when the tail has none", async () => {
    await setTail({ sceneEntities: ['char_b', 'char_o'], currentLocationId: null, worldTime: 0 })
    await setState('char_a', characterState({ current_location_id: 'loc_a' }))

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect((await characterStateOf('char_a')).current_location_id).toBe('loc_a')
  })

  it("keeps an in-scene bystander's location edited away from the tail's", async () => {
    await setState(
      'char_o',
      characterState({ current_location_id: 'loc_a', inventory: ['item_b'] }),
    )

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect((await characterStateOf('char_o')).current_location_id).toBe('loc_a')
    expect(await deltasOn('char_o')).toEqual([])
  })

  it('leaves a staged bystander in the scene staged', async () => {
    await setStatus('char_o', 'staged')

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect((await entityRow('char_o'))?.status).toBe('staged')
  })

  it('does not re-anchor a character who left the scene at the tail', async () => {
    await ctx.db
      .update(storyEntries)
      .set({
        metadata: {
          sceneEntities: ['char_b', 'char_o', 'char_kael2'],
          currentLocationId: 'loc_b',
          worldTime: 0,
        } as EntryMetadata,
      })
      .where(eq(storyEntries.id, 'entry_1'))
    await setState('char_kael2', characterState({ current_location_id: 'loc_a' }))

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect(await characterStateOf('char_kael2')).toMatchObject({
      current_location_id: 'loc_a',
      lastSeenAt: null,
    })
    expect(await deltasOn('char_kael2')).toEqual([])
  })

  it('neither promotes nor tracks a canonical in a tail that never named the loser', async () => {
    await setTail({ sceneEntities: ['char_a', 'char_o'], currentLocationId: 'loc_b', worldTime: 0 })
    await setStatus('char_a', 'staged')
    await setState('char_a', characterState({ current_location_id: 'loc_a' }))

    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toEqual({ status: 'ok' })

    expect(await entityRow('char_a')).toMatchObject({
      status: 'staged',
      state: { current_location_id: 'loc_a' },
    })
  })

  it('promotes a staged canonical item the tail scene now holds, without tracking it', async () => {
    await setTail({ sceneEntities: ['char_o', 'item_b'], currentLocationId: 'loc_b', worldTime: 0 })
    await setStatus('item_a', 'staged')

    expect(await resolveCollision('b1', mergeInto('item_a', 'item_b'), ctx)).toEqual({
      status: 'ok',
    })

    expect((await tail()).sceneEntities).toEqual(['char_o', 'item_a'])
    const item = await entityRow('item_a')
    expect(item?.status).toBe('active')
    expect(item?.state).toEqual(emptyEntityState('item'))
  })
})

// world.md → Merge: a location merge runs the checks a Save does on the place it would leave. The
// tail's scene is at loc_b, the loser.
describe('resolveCollision — location merge place rules', () => {
  const place = (id: string, parent: string | null, extra: Partial<NewEntity> = {}) =>
    row(id, 'location', id, 3, {
      state: { parent_location_id: parent } satisfies LocationState,
      ...extra,
    })
  const LOC_MERGE = mergeInto('loc_a', 'loc_b')
  const sceneAt = (currentLocationId: string | null) =>
    setTail({ sceneEntities: [], currentLocationId, worldTime: 0 } as EntryMetadata)

  it('refuses a retired result while the story is in either place, writing nothing', async () => {
    await setStatus('loc_a', 'retired')
    expect(await resolveCollision('b1', LOC_MERGE, ctx)).toMatchObject({
      status: 'rejected',
      code: 'story-inside',
    })
    expect(await deltaRows()).toEqual([])
  })

  // A user_action standing at the tail after a refused unwind: the reply before it, the scene
  // source, names a deleted place, and the next turn inherits the tail's.
  it("refuses a retired result while the tail's place is either, whatever the reply names", async () => {
    await sceneAt('loc_gone')
    await ctx.db.insert(storyEntries).values({
      id: 'entry_3',
      branchId: 'b1',
      position: 3,
      kind: 'user_action',
      content: 'I wait.',
      metadata: { sceneEntities: [], currentLocationId: 'loc_b', worldTime: 0 } as EntryMetadata,
      createdAt: 3,
    })
    await setStatus('loc_a', 'retired')
    expect(await resolveCollision('b1', LOC_MERGE, ctx)).toMatchObject({
      status: 'rejected',
      code: 'story-inside',
    })
    expect(await deltaRows()).toEqual([])
  })

  it('refuses a retired result while a place inside either is not retired', async () => {
    await sceneAt(null)
    await ctx.db.insert(entities).values(place('loc_c', 'loc_b'))
    await setStatus('loc_a', 'retired')
    expect(await resolveCollision('b1', LOC_MERGE, ctx)).toMatchObject({
      status: 'rejected',
      code: 'places-inside',
    })
  })

  it('refuses a result that is not retired under a retired parent', async () => {
    await sceneAt(null)
    await ctx.db.insert(entities).values(place('loc_p', null, { status: 'retired' }))
    await setState('loc_a', { parent_location_id: 'loc_p' })
    expect(await resolveCollision('b1', LOC_MERGE, ctx)).toMatchObject({
      status: 'rejected',
      code: 'retired-parent',
    })
  })

  // The handler judges against the state before the group, so the re-parent of the loser's child
  // under a canonical the same group brings back would misfire there; the builder checks it.
  it("brings a retired canonical back with the loser's places moved inside it", async () => {
    await sceneAt(null)
    await ctx.db.insert(entities).values(place('loc_c', 'loc_b'))
    await setStatus('loc_a', 'retired')
    expect(await resolveCollision('b1', { ...LOC_MERGE, fromLoser: ['status'] }, ctx)).toEqual({
      status: 'ok',
    })
    expect(await entityRow('loc_a')).toMatchObject({ status: 'active' })
    expect((await entityRow('loc_c'))?.state).toEqual({ parent_location_id: 'loc_a' })
  })

  it('refuses a merge that puts the story into a disabled place', async () => {
    await ctx.db.update(entities).set({ injectionMode: 'disabled' }).where(eq(entities.id, 'loc_a'))
    await hydrateStores()
    expect(await resolveCollision('b1', LOC_MERGE, ctx)).toMatchObject({
      status: 'rejected',
      code: 'story-inside',
    })
  })

  it('merges inside a disabled region the story walked into', async () => {
    await ctx.db.insert(entities).values(place('loc_r', null, { injectionMode: 'disabled' }))
    await setState('loc_a', { parent_location_id: 'loc_r' })
    await setState('loc_b', { parent_location_id: 'loc_r' })
    expect(await resolveCollision('b1', LOC_MERGE, ctx)).toEqual({ status: 'ok' })
  })
  it('places an unplaced canonical where the loser sat, and undo leaves it unplaced again', async () => {
    await sceneAt(null)
    await ctx.db.insert(entities).values(place('loc_p', null))
    await setState('loc_a', { parent_location_id: null, unplaced: true })
    await setState('loc_b', { parent_location_id: 'loc_p' })
    expect(await resolveCollision('b1', LOC_MERGE, ctx)).toEqual({ status: 'ok' })
    expect((await entityRow('loc_a'))?.state).toEqual({ parent_location_id: 'loc_p' })

    await undoAll()
    expect((await entityRow('loc_a'))?.state).toEqual({ parent_location_id: null, unplaced: true })
  })

  it('leaves an unplaced canonical the story is in unplaced under a disabled place, and undo restores', async () => {
    await sceneAt('loc_a')
    await ctx.db.insert(entities).values(place('loc_d', null, { injectionMode: 'disabled' }))
    await setState('loc_a', { parent_location_id: null, unplaced: true })
    await setState('loc_b', { parent_location_id: 'loc_d' })
    const before = await worldSnapshot()
    expect(await resolveCollision('b1', LOC_MERGE, ctx)).toEqual({ status: 'ok' })
    expect((await entityRow('loc_a'))?.state).toEqual({ parent_location_id: null, unplaced: true })
    expect(await entityRow('loc_b')).toBeUndefined()

    await undoAll()
    expect(await worldSnapshot()).toEqual(before)
  })
})

describe('resolveCollision — rename', () => {
  it('renames only B and clears its flag in that same delta', async () => {
    expect(await resolveCollision('b1', renameTo('Brannoc', ' Bran the Younger '), ctx)).toEqual({
      status: 'ok',
    })

    expect(await entityRow('char_b')).toMatchObject({
      name: 'Bran the Younger',
      nameCollisionFlag: 0,
      nameCollisionPartnerId: null,
      nameCollisionReason: null,
    })
    const rows = await deltaRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      targetTable: 'entities',
      targetId: 'char_b',
      op: 'update',
      undoPayload: { name: 'Brannoc', nameCollisionFlag: 1, nameCollisionPartnerId: 'char_a' },
    })
  })

  it('matches each name to its row by id, in either order', async () => {
    const resolution: CollisionResolution = {
      mode: 'rename',
      renames: [
        { id: 'char_b', name: 'Bran the Younger' },
        { id: 'char_a', name: 'Brannoc' },
      ],
    }

    expect(await resolveCollision('b1', resolution, ctx)).toEqual({ status: 'ok' })

    expect((await entityRow('char_a'))?.name).toBe('Brannoc')
    expect((await entityRow('char_b'))?.name).toBe('Bran the Younger')
    expect((await deltaRows()).map((r) => r.targetId)).toEqual(['char_b'])
  })

  it('CTRL-Z restores both names and flags; redo renames and clears again', async () => {
    await setFlag('char_a', 'char_b')
    const before = await worldSnapshot()
    await resolveCollision('b1', renameTo('Brannoc', 'Bran the Younger'), ctx)
    const renamed = await worldSnapshot()
    expect(await entityRow('char_a')).toMatchObject({
      name: 'Brannoc',
      nameCollisionFlag: 0,
      nameCollisionPartnerId: null,
    })
    expect(await entityRow('char_b')).toMatchObject({
      name: 'Bran the Younger',
      nameCollisionFlag: 0,
    })

    const group = await undoAll()

    expect(await worldSnapshot()).toEqual(before)
    expect(await entityRow('char_b')).toMatchObject({
      name: 'Brannoc',
      nameCollisionFlag: 1,
      nameCollisionPartnerId: 'char_a',
    })
    expect(await entityRow('char_a')).toMatchObject({
      nameCollisionFlag: 1,
      nameCollisionPartnerId: 'char_b',
    })

    await applyRedo(group, ctx)

    expect(await worldSnapshot()).toEqual(renamed)
  })

  it('keeps a pair row’s flag that names a live third row', async () => {
    await ctx.db.insert(entities).values(row('char_c', 'character', 'Brannoc', 3))
    await setFlag('char_a', 'char_c')

    expect(await resolveCollision('b1', renameTo('Brannoc', 'Bran the Younger'), ctx)).toEqual({
      status: 'ok',
    })

    expect(await entityRow('char_a')).toMatchObject({
      nameCollisionFlag: 1,
      nameCollisionPartnerId: 'char_c',
    })
    expect(await entityRow('char_b')).toMatchObject({ nameCollisionFlag: 0 })
  })

  it.each([
    ['an untouched rename', 'Brannoc'],
    ['a case-only rename', 'BRANNOC'],
    ['a name holding the other', 'Brannoc the Younger'],
    ['an empty name', '   '],
  ])('refuses %s with invalid-rename and writes nothing', async (_, name) => {
    expect(await resolveCollision('b1', renameTo('Brannoc', name), ctx)).toMatchObject({
      status: 'rejected',
      code: 'invalid-rename',
    })
    expect(await deltaRows()).toEqual([])
  })
})

describe('resolveCollision — keep as distinct', () => {
  it('clears the flag on each pair row naming the other; CTRL-Z re-flags both', async () => {
    await setFlag('char_a', 'char_b')
    const before = await worldSnapshot()

    expect(await resolveCollision('b1', KEEP_A_B, ctx)).toEqual({ status: 'ok' })

    const rows = await deltaRows()
    expect(rows.map((r) => r.targetId).sort()).toEqual(['char_a', 'char_b'])
    expect(new Set(rows.map((r) => r.actionId)).size).toBe(1)
    for (const id of ['char_a', 'char_b'])
      expect(await entityRow(id)).toMatchObject({
        nameCollisionFlag: 0,
        nameCollisionPartnerId: null,
        nameCollisionReason: null,
      })

    await undoAll()

    expect(await worldSnapshot()).toEqual(before)
    expect(await entityRow('char_a')).toMatchObject({ nameCollisionPartnerId: 'char_b' })
    expect(await entityRow('char_b')).toMatchObject({ nameCollisionPartnerId: 'char_a' })
  })

  it('writes one delta when only one row of the pair is flagged', async () => {
    await resolveCollision('b1', KEEP_A_B, ctx)
    expect((await deltaRows()).map((r) => r.targetId)).toEqual(['char_b'])
  })

  it('keeps a pair row’s flag that names a live third row', async () => {
    await ctx.db.insert(entities).values(row('char_c', 'character', 'Brannoc', 3))
    await setFlag('char_a', 'char_c')

    expect(await resolveCollision('b1', KEEP_A_B, ctx)).toEqual({ status: 'ok' })

    expect(await entityRow('char_a')).toMatchObject({
      nameCollisionFlag: 1,
      nameCollisionPartnerId: 'char_c',
    })
    expect((await entityRow('char_b'))?.nameCollisionFlag).toBe(0)
  })

  it('clears a pair row whose partner is gone from the branch', async () => {
    await setFlag('char_a', 'char_gone')

    expect(await resolveCollision('b1', KEEP_A_B, ctx)).toEqual({ status: 'ok' })

    expect((await entityRow('char_a'))?.nameCollisionFlag).toBe(0)
    expect((await entityRow('char_b'))?.nameCollisionFlag).toBe(0)
  })
})

describe('resolveCollision — refusals', () => {
  it('refuses in-flight while a hard-gate run is active, writing nothing', async () => {
    startHardGateRun()
    expect(await resolveCollision('b1', KEEP_A_B, ctx)).toMatchObject({
      status: 'rejected',
      code: 'in-flight',
    })
    expect(await deltaRows()).toEqual([])
  })

  // A fork copies the pair under its ids; resolving on b1 must not plan from b2's copies.
  it('refuses not-found, writing nothing, while the entities store holds another branch', async () => {
    const rows = (await ctx.db.select().from(entities)) as Entity[]
    entitiesStore.hydrate(
      'b2',
      rows.map((row) => ({ ...row, branchId: 'b2' })),
    )

    expect(await resolveCollision('b1', KEEP_A_B, ctx)).toMatchObject({
      status: 'rejected',
      code: COLLISION_REJECTION.notFound,
    })
    expect(await deltaRows()).toEqual([])
  })

  it('reports a prose reversal that starts while it waits on a row lock as in-flight', async () => {
    const warn = vi.spyOn(logger, 'warn')
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const held = withKeyLock(rowLock('entities')({ branchId: 'b1', id: 'char_b' }), () => gate)
    const pending = resolveCollision('b1', KEEP_A_B, ctx)
    await flush()
    generationStore.setReversalInProgress(true)
    try {
      release()
      await held

      expect(await pending).toMatchObject({ status: 'rejected', code: 'in-flight' })
      expect(await deltaRows()).toEqual([])
      expect(warn).toHaveBeenCalledWith(
        'action_layer.collision_resolve_rejected',
        expect.objectContaining({ code: 'in-flight', rawCode: 'reversal-in-progress' }),
      )
    } finally {
      generationStore.setReversalInProgress(false)
      warn.mockRestore()
    }
  })

  it('refuses a merge in-flight before it reads the tail while a hard-gate run is active', async () => {
    startHardGateRun()
    expect(await resolveCollision('b1', MERGE_B_INTO_A, ctx)).toMatchObject({
      status: 'rejected',
      code: 'in-flight',
    })
    expect(headTurnHook.calls).toBe(0)
    expect(await deltaRows()).toEqual([])
  })

  it('reports a holder gone from the database as not-found', async () => {
    // The store still holds Vorne, so the plan rewrites a holder the update arm can't find.
    sqlite.exec(`DELETE FROM entities WHERE id = 'char_o'`)

    expect(await resolveCollision('b1', mergeInto('item_a', 'item_b'), ctx)).toMatchObject({
      status: 'rejected',
      code: 'not-found',
      reason: 'update target entities b1:char_o not found',
    })
    expect(await deltaRows()).toEqual([])
  })

  it('reports a refusal with no collision code as failed', async () => {
    const warn = vi.spyOn(logger, 'warn')
    try {
      // The plan carries the store's state for the holder it rewrites, and the arm refuses it.
      const traits = Array.from({ length: 51 }, (_, i) => `trait ${i}`)
      entitiesStore.patch('b1', {
        op: 'update',
        id: 'char_o',
        columns: { state: characterState({ inventory: ['item_b'], traits }) },
      })

      expect(await resolveCollision('b1', mergeInto('item_a', 'item_b'), ctx)).toMatchObject({
        status: 'rejected',
        code: 'failed',
      })
      expect(await deltaRows()).toEqual([])
      expect(warn).toHaveBeenCalledWith(
        'action_layer.collision_resolve_rejected',
        expect.objectContaining({
          code: 'failed',
          reason: expect.stringContaining('invalid character state'),
        }),
      )
      expect(warn.mock.calls[0][1]).not.toHaveProperty('rawCode')
    } finally {
      warn.mockRestore()
    }
  })

  it('logs and rethrows a failed transaction', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const failing: DbCtx = {
      ...ctx,
      runInTransaction: async () => {
        throw new Error('disk full')
      },
    }
    try {
      await expect(resolveCollision('b1', KEEP_A_B, failing)).rejects.toThrow('disk full')
      expect(error).toHaveBeenCalledWith(
        'action_layer.collision_resolve_failed',
        expect.objectContaining({ error: 'disk full' }),
      )
    } finally {
      error.mockRestore()
    }
  })

  it('refuses not-found when a row of the pair was deleted', async () => {
    await deleteEntityRow('b1', 'char_b', ctx)
    const before = (await deltaRows()).length

    expect(await resolveCollision('b1', KEEP_A_B, ctx)).toMatchObject({
      status: 'rejected',
      code: 'not-found',
    })
    expect(await deltaRows()).toHaveLength(before)
  })

  it('refuses not-found when both ids name the same row', async () => {
    expect(await resolveCollision('b1', mergeInto('char_b', 'char_b'), ctx)).toMatchObject({
      status: 'rejected',
      code: 'not-found',
    })
    expect(await deltaRows()).toEqual([])
  })

  it('refuses not-found once neither row’s flag names the other', async () => {
    entitiesStore.patch('b1', {
      op: 'update',
      id: 'char_b',
      columns: { nameCollisionFlag: 0, nameCollisionPartnerId: null, nameCollisionReason: null },
    })

    expect(await resolveCollision('b1', KEEP_A_B, ctx)).toMatchObject({
      status: 'rejected',
      code: 'not-found',
      reason: 'the two rows are no longer flagged as a pair',
    })
    expect(await deltaRows()).toEqual([])
  })

  it('refuses not-found for two rows whose flags name other rows', async () => {
    const keep: CollisionResolution = { mode: 'keep', ids: ['char_b', 'char_kael2'] }

    expect(await resolveCollision('b1', keep, ctx)).toMatchObject({
      status: 'rejected',
      code: 'not-found',
    })
    expect(await deltaRows()).toEqual([])
  })
})

describe('resolveCollision — pairs by the stored partner', () => {
  // world.md → Surfacing: a flag whose pair stopped being namesakes is dormant, so no pair.
  it('refuses not-found for a pair whose names stopped matching though the flag names the other', async () => {
    entitiesStore.patch('b1', { op: 'update', id: 'char_b', columns: { name: 'Bran' } })

    expect(await resolveCollision('b1', KEEP_A_B, ctx)).toMatchObject({
      status: 'rejected',
      code: 'not-found',
      reason: 'the two rows are no longer flagged as a pair',
    })
    expect((await entityRow('char_b'))?.nameCollisionFlag).toBe(1)
  })
})
