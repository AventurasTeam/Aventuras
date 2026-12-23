import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  branches,
  deltas,
  entities,
  lore,
  stories,
  storyEntries,
  translations,
  type NewEntity,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { entitiesStore, generationStore, resetAllStores, undoRedoStore } from '@/lib/stores'

import type { DbCtx, DeltaSource, PipelineAction } from '../types'
import {
  SQLITE_FAILURE_MESSAGES,
  type SqliteFailureKind,
  type SqliteFailureMessage,
} from './__tests__/sqlite-failure-messages'
import { deltaActionPort } from './action-port'
import { applyDeltaAction, applyDeltaActionGroup, settleUserWrites } from './apply-delta-action'
import {
  __resetBranchWriteLocks,
  holdBranchWriteExclusive,
  releaseBranchWriteExclusive,
} from './branch-write-lock'
import { __redoGroupForTest } from './redo'
import { DeltaWriteError } from './write-error'

async function seed(db: Awaited<ReturnType<typeof createTestDb>>['db']) {
  await db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
  await db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'm', createdAt: 1 })
}

describe('applyDeltaAction', () => {
  beforeEach(() => resetAllStores())
  afterEach(() => resetAllStores())

  it('op=create: writes target row + delta(undo_payload=null) + log_position 1', async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)
    const res = await applyDeltaAction(
      {
        action: {
          kind: 'createStoryEntry',
          source: 'ai_classifier',
          payload: {
            entry: {
              id: 'entry_1',
              branchId: 'b1',
              position: 1,
              kind: 'ai_reply',
              content: 'hi',
              createdAt: 1,
            },
          },
        },
        actionId: 'act_1',
        branchId: 'b1',
        entryId: 'entry_1',
      },
      { db, runInTransaction },
    )
    expect(res).toEqual({ status: 'ok', logPosition: 1 })
    const [entry] = await db.select().from(storyEntries).where(eq(storyEntries.id, 'entry_1'))
    expect(entry.content).toBe('hi')
    const [delta] = await db.select().from(deltas).where(eq(deltas.actionId, 'act_1'))
    expect(delta.op).toBe('create')
    expect(delta.undoPayload).toBeNull()
    expect(delta.logPosition).toBe(1)
    expect(delta.source).toBe('ai_classifier')
  })

  it("clears its branch's redo stack on a committed write, not on a rejection", async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)
    const args = (id: string, branchId: string): Parameters<typeof applyDeltaAction>[0] => ({
      action: {
        kind: 'createStoryEntry',
        source: 'user_edit',
        payload: {
          entry: {
            id,
            branchId: 'b1',
            position: 9,
            kind: 'user_action',
            content: 'x',
            createdAt: 1,
          },
        },
      },
      actionId: 'act_redo',
      branchId,
      entryId: null,
    })

    undoRedoStore.pushRedoGroup(__redoGroupForTest('b1'))
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b-other'))
    // Branch mismatch rejects before any write — a rejection is not a new action.
    await applyDeltaAction(args('entry_r1', 'b-other'), { db, runInTransaction })
    expect(undoRedoStore.hasRedo('b-other')).toBe(true)

    await applyDeltaAction(args('entry_r1', 'b1'), { db, runInTransaction })
    expect(undoRedoStore.hasRedo('b1')).toBe(false)
    expect(undoRedoStore.hasRedo('b-other')).toBe(true)
  })

  it('op=update: undo_payload captures pre-change metadata partial; log_position increments', async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)
    await db.insert(storyEntries).values({
      id: 'entry_1',
      branchId: 'b1',
      position: 1,
      kind: 'ai_reply',
      content: 'hi',
      metadata: { sceneEntities: [], currentLocationId: 'loc_a', worldTime: 5 },
      createdAt: 1,
    })
    const res = await applyDeltaAction(
      {
        action: {
          kind: 'updateStoryEntryMetadata',
          source: 'ai_classifier',
          payload: {
            branchId: 'b1',
            id: 'entry_1',
            metadata: { sceneEntities: [], currentLocationId: 'loc_b', worldTime: 5 },
          },
        },
        actionId: 'act_2',
        branchId: 'b1',
        entryId: 'entry_1',
      },
      { db, runInTransaction },
    )
    expect(res.status).toBe('ok')
    const [entry] = await db.select().from(storyEntries).where(eq(storyEntries.id, 'entry_1'))
    expect((entry.metadata as { currentLocationId: string }).currentLocationId).toBe('loc_b')
    const [delta] = await db.select().from(deltas).where(eq(deltas.actionId, 'act_2'))
    expect(delta.op).toBe('update')
    // Column-keyed: { <column>: <pre-change partial> } — reverse-replay restores per column.
    expect(delta.undoPayload).toEqual({ metadata: { currentLocationId: 'loc_a' } })
  })

  it('op=create: rejects when the entry branch diverges from the delta branch', async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)
    const res = await applyDeltaAction(
      {
        action: {
          kind: 'createStoryEntry',
          source: 'ai_classifier',
          payload: {
            entry: {
              id: 'entry_1',
              branchId: 'b2',
              position: 1,
              kind: 'ai_reply',
              content: 'hi',
              createdAt: 1,
            },
          },
        },
        actionId: 'act_1',
        branchId: 'b1',
        entryId: 'entry_1',
      },
      { db, runInTransaction },
    )
    expect(res.status).toBe('rejected')
    expect(await db.select().from(storyEntries)).toHaveLength(0)
    expect(await db.select().from(deltas)).toHaveLength(0)
  })

  it('op=update: rejects when the target branch diverges from the delta branch', async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)
    await db.insert(storyEntries).values({
      id: 'entry_1',
      branchId: 'b1',
      position: 1,
      kind: 'ai_reply',
      content: 'hi',
      metadata: { sceneEntities: [], currentLocationId: 'loc_a', worldTime: 5 },
      createdAt: 1,
    })
    const res = await applyDeltaAction(
      {
        action: {
          kind: 'updateStoryEntryMetadata',
          source: 'ai_classifier',
          payload: {
            branchId: 'b2',
            id: 'entry_1',
            metadata: { sceneEntities: [], currentLocationId: 'loc_b', worldTime: 5 },
          },
        },
        actionId: 'act_2',
        branchId: 'b1',
        entryId: 'entry_1',
      },
      { db, runInTransaction },
    )
    expect(res.status).toBe('rejected')
    const [entry] = await db.select().from(storyEntries).where(eq(storyEntries.id, 'entry_1'))
    expect((entry.metadata as { currentLocationId: string }).currentLocationId).toBe('loc_a')
    expect(await db.select().from(deltas)).toHaveLength(0)
  })

  it('rejects delta dispatch while a prose reversal is in progress', async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)
    generationStore.setReversalInProgress(true)

    const result = await applyDeltaAction(
      {
        action: {
          kind: 'createEntity',
          source: 'user_edit',
          payload: {
            entry: {
              id: 'char_1',
              branchId: 'b1',
              kind: 'character',
              name: 'Kara',
              status: 'active',
              injectionMode: 'auto',
              createdAt: 1,
              updatedAt: 1,
            },
          },
        },
        actionId: 'act_1',
        branchId: 'b1',
      },
      { db, runInTransaction },
    )

    // Asserts `code`, not just the reason: it is the only field a caller can tell this
    // transient barrier from a failed write by; `reason` is free-form prose.
    expect(result).toEqual({
      status: 'rejected',
      code: 'reversal-in-progress',
      reason: 'prose reversal in progress',
    })
  })
})

describe('applyDeltaActionGroup', () => {
  beforeEach(() => resetAllStores())
  afterEach(() => resetAllStores())

  const createEntry = (id: string, position: number): PipelineAction => ({
    kind: 'createStoryEntry',
    source: 'user_edit',
    payload: {
      entry: { id, branchId: 'b1', position, kind: 'ai_reply', content: id, createdAt: 1 },
    },
  })

  const setMetadata = (id: string, worldTime: number): PipelineAction => ({
    kind: 'updateStoryEntryMetadata',
    source: 'user_edit',
    payload: { branchId: 'b1', id, metadata: { worldTime } },
  })

  it('commits every action under one actionId with sequential log positions', async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)

    const res = await applyDeltaActionGroup(
      [createEntry('entry_1', 1), createEntry('entry_2', 2)],
      { actionId: 'act_1', branchId: 'b1' },
      { db, runInTransaction },
    )

    expect(res).toEqual({ status: 'ok' })
    const rows = await db.select().from(deltas).where(eq(deltas.actionId, 'act_1'))
    // MAX+1 is a subquery per statement, so batching must not collapse the positions.
    expect(rows.map((r) => r.logPosition).sort()).toEqual([1, 2])
    expect((await db.select().from(storyEntries)).length).toBe(2)
  })

  it("clears its branch's redo stack on commit, and leaves another branch's", async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b1'))
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b2'))

    const res = await applyDeltaActionGroup(
      [createEntry('entry_1', 1)],
      { actionId: 'act_1', branchId: 'b1' },
      { db, runInTransaction },
    )

    expect(res).toEqual({ status: 'ok' })
    expect(undoRedoStore.hasRedo('b1')).toBe(false)
    expect(undoRedoStore.hasRedo('b2')).toBe(true)
  })

  it('commits nothing when a later action rejects', async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)

    const res = await applyDeltaActionGroup(
      [createEntry('entry_1', 1), setMetadata('entry_missing', 5)],
      { actionId: 'act_1', branchId: 'b1' },
      { db, runInTransaction },
    )

    expect(res.status).toBe('rejected')
    // The first action's row must not survive the second's refusal.
    expect((await db.select().from(storyEntries)).length).toBe(0)
    expect((await db.select().from(deltas)).length).toBe(0)
  })

  it('refuses a group whose actions write one row column twice', async () => {
    const { db, runInTransaction } = await createTestDb()
    const ctx = { db, runInTransaction }
    await seed(db)
    await applyDeltaActionGroup(
      [createEntry('entry_1', 1)],
      { actionId: 'act_0', branchId: 'b1' },
      ctx,
    )

    // Both handlers read pre-group state, so committing both would silently drop the
    // first writer's value rather than merge onto it.
    const res = await applyDeltaActionGroup(
      [setMetadata('entry_1', 10), setMetadata('entry_1', 20)],
      { actionId: 'act_1', branchId: 'b1' },
      ctx,
    )

    expect(res.status).toBe('rejected')
    const [entry] = await db.select().from(storyEntries).where(eq(storyEntries.id, 'entry_1'))
    expect(entry.metadata).toBeNull()
  })

  function staged(id: string): NewEntity {
    return {
      id,
      branchId: 'b1',
      kind: 'character',
      name: id,
      description: '',
      status: 'staged',
      injectionMode: 'auto',
      state: {
        visual: {},
        traits: [],
        drives: [],
        current_location_id: null,
        equipped_items: [],
        inventory: [],
        faction_id: null,
        lastSeenAt: null,
      },
      createdAt: 1,
      updatedAt: 1,
    }
  }

  const promote = (id: string): PipelineAction => ({
    kind: 'promoteStagedEntity',
    source: 'user_edit',
    payload: { branchId: 'b1', id, proseEntryId: null },
  })

  // The group takes each promote key the single-action path takes, and takes them in
  // sorted order. Two groups naming the same pair in opposite orders would otherwise
  // each hold what the other waits on, and withKeyLock is not reentrant.
  it('does not deadlock when two groups claim the same keys in opposite orders', async () => {
    const { db, runInTransaction } = await createTestDb()
    const ctx = { db, runInTransaction }
    await seed(db)
    await db.insert(entities).values(staged('char_a'))
    await db.insert(entities).values(staged('char_b'))

    const [first, second] = await Promise.all([
      applyDeltaActionGroup(
        [promote('char_a'), promote('char_b')],
        { actionId: 'act_1', branchId: 'b1' },
        ctx,
      ),
      applyDeltaActionGroup(
        [promote('char_b'), promote('char_a')],
        { actionId: 'act_2', branchId: 'b1' },
        ctx,
      ),
    ])

    expect(first).toEqual({ status: 'ok' })
    expect(second).toEqual({ status: 'ok' })

    // Whichever group ran second saw both rows already active and no-opped, so exactly
    // one promotion is logged per entity rather than two.
    const rows = await db.select().from(deltas)
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.targetId).sort()).toEqual(['char_a', 'char_b'])
  })

  // Every handler runs before the transaction opens, so an action cannot depend on a row
  // an earlier action in the same group creates. Callers compose groups over rows that
  // already exist.
  it('cannot update a row created by an earlier action in the same group', async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)

    const res = await applyDeltaActionGroup(
      [createEntry('entry_1', 1), setMetadata('entry_1', 7)],
      { actionId: 'act_1', branchId: 'b1' },
      { db, runInTransaction },
    )

    expect(res.status).toBe('rejected')
    expect((await db.select().from(storyEntries)).length).toBe(0)
  })
})

describe('the branch write lock (generation-pipeline.md → Branch write lock)', () => {
  let ctx: DbCtx

  beforeEach(async () => {
    resetAllStores()
    const { db, runInTransaction } = await createTestDb()
    ctx = { db, runInTransaction }
    await seed(db)
  })
  afterEach(() => {
    resetAllStores()
    __resetBranchWriteLocks()
  })

  // The lock advances over microtasks; a macrotask hop runs every queued continuation.
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

  const createEntry = (id: string, position: number, source: DeltaSource): PipelineAction => ({
    kind: 'createStoryEntry',
    source,
    payload: {
      entry: { id, branchId: 'b1', position, kind: 'ai_reply', content: id, createdAt: 1 },
    },
  })

  const describeEntity = (description: string, source: DeltaSource): PipelineAction => ({
    kind: 'updateEntity',
    source,
    payload: { branchId: 'b1', id: 'char_a', patch: { description } },
  })

  const actionDeltas = (actionId: string) =>
    ctx.db.select().from(deltas).where(eq(deltas.actionId, actionId))

  it("holds another action's write until the run releases, and lets the run's own write through", async () => {
    await holdBranchWriteExclusive('b1', 'act_pass')

    const user = applyDeltaAction(
      { action: createEntry('entry_user', 1, 'user_edit'), actionId: 'act_user', branchId: 'b1' },
      ctx,
    )
    await flush()
    expect(await actionDeltas('act_user')).toEqual([])

    const own = await applyDeltaAction(
      {
        action: createEntry('entry_pass', 2, 'periodic_classifier'),
        actionId: 'act_pass',
        branchId: 'b1',
      },
      ctx,
    )
    expect(own).toEqual({ status: 'ok', logPosition: 1 })

    releaseBranchWriteExclusive('b1', 'act_pass')
    expect(await user).toEqual({ status: 'ok', logPosition: 2 })
  })

  it('holds a group under another actionId and lets one under the run through', async () => {
    await holdBranchWriteExclusive('b1', 'act_pass')

    const user = applyDeltaActionGroup(
      [createEntry('entry_user', 1, 'user_edit')],
      { actionId: 'act_user', branchId: 'b1' },
      ctx,
    )
    await flush()
    expect(await actionDeltas('act_user')).toEqual([])

    expect(
      await applyDeltaActionGroup(
        [createEntry('entry_pass', 2, 'periodic_classifier')],
        { actionId: 'act_pass', branchId: 'b1' },
        ctx,
      ),
    ).toEqual({ status: 'ok' })

    releaseBranchWriteExclusive('b1', 'act_pass')
    expect(await user).toEqual({ status: 'ok' })
    expect(await actionDeltas('act_user')).toHaveLength(1)
  })

  it("waits on the branch lock before its row keys, so the run's own write to that row lands", async () => {
    await ctx.db.insert(entities).values({
      id: 'char_a',
      branchId: 'b1',
      kind: 'character',
      name: 'Aria',
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    await holdBranchWriteExclusive('b1', 'act_pass')
    const user = applyDeltaAction(
      {
        action: describeEntity('from the user', 'user_edit'),
        actionId: 'act_user',
        branchId: 'b1',
      },
      ctx,
    )
    await flush()

    // Had the queued user write taken entities:b1:char_a first, this would wait on it forever.
    expect(
      await applyDeltaAction(
        {
          action: describeEntity('from the pass', 'periodic_classifier'),
          actionId: 'act_pass',
          branchId: 'b1',
        },
        ctx,
      ),
    ).toMatchObject({ status: 'ok' })

    releaseBranchWriteExclusive('b1', 'act_pass')
    expect(await user).toMatchObject({ status: 'ok' })
    const [row] = await ctx.db
      .select({ description: entities.description })
      .from(entities)
      .where(eq(entities.id, 'char_a'))
    expect(row.description).toBe('from the user')
  })

  it("waits on the branch lock before a group's row keys, so the run's own write to that row lands", async () => {
    await ctx.db.insert(entities).values({
      id: 'char_a',
      branchId: 'b1',
      kind: 'character',
      name: 'Aria',
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    await holdBranchWriteExclusive('b1', 'act_pass')
    const user = applyDeltaActionGroup(
      [describeEntity('from the user', 'user_edit')],
      { actionId: 'act_user', branchId: 'b1' },
      ctx,
    )
    await flush()

    // Had the queued group taken entities:b1:char_a first, this would wait on it forever.
    expect(
      await applyDeltaAction(
        {
          action: describeEntity('from the pass', 'periodic_classifier'),
          actionId: 'act_pass',
          branchId: 'b1',
        },
        ctx,
      ),
    ).toMatchObject({ status: 'ok' })

    releaseBranchWriteExclusive('b1', 'act_pass')
    expect(await user).toEqual({ status: 'ok' })
    const [row] = await ctx.db
      .select({ description: entities.description })
      .from(entities)
      .where(eq(entities.id, 'char_a'))
    expect(row.description).toBe('from the user')
  })

  it('keeps a user write queued on the lock in settleUserWrites', async () => {
    await holdBranchWriteExclusive('b1', 'act_pass')
    const user = applyDeltaAction(
      { action: createEntry('entry_user', 1, 'user_edit'), actionId: 'act_user', branchId: 'b1' },
      ctx,
    )
    let settled = false
    const settling = settleUserWrites().then(() => {
      settled = true
    })
    await flush()

    expect(settled).toBe(false)
    releaseBranchWriteExclusive('b1', 'act_pass')
    await settling
    expect(await user).toEqual({ status: 'ok', logPosition: 1 })
  })
})

type TestDb = Awaited<ReturnType<typeof createTestDb>>['db']

function capturedFailure(
  platform: SqliteFailureMessage['platform'],
  kind: SqliteFailureKind,
): SqliteFailureMessage {
  const found = SQLITE_FAILURE_MESSAGES.find((m) => m.platform === platform && m.kind === kind)
  if (found === undefined) throw new Error(`no ${platform} ${kind} capture`)
  return found
}

/** Every transaction rejects with `cause`, as the runtime's binding rejects a refused write. */
const refusing = (db: DbCtx['db'], cause: unknown): DbCtx => ({
  db,
  runInTransaction: () => Promise.reject(cause),
})

// `select` throws `error` while `failing()` holds; every other member is the real handle's.
function selectThrowing(db: DbCtx['db'], failing: () => boolean, error: Error): DbCtx['db'] {
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === 'select' && failing())
        return () => {
          throw error
        }
      return Reflect.get(target, prop, receiver) as unknown
    },
  })
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  return work.then(
    () => {
      throw new Error('expected the write to reject')
    },
    (e: unknown) => e,
  )
}

const character = (id: string): NewEntity => ({
  id,
  branchId: 'b1',
  kind: 'character',
  name: id,
  status: 'active',
  injectionMode: 'auto',
  createdAt: 1,
  updatedAt: 1,
})

const createCharacter = (id: string): PipelineAction => ({
  kind: 'createEntity',
  source: 'user_edit',
  payload: { entry: character(id) },
})

const describeCharacter = (id: string): PipelineAction => ({
  kind: 'updateEntity',
  source: 'user_edit',
  payload: { branchId: 'b1', id, patch: { description: `${id}, described` } },
})

const deleteLore = (id: string): PipelineAction => ({
  kind: 'deleteLore',
  source: 'user_edit',
  payload: { branchId: 'b1', id },
})

async function seedLoreWithTranslation(db: TestDb): Promise<void> {
  await db.insert(lore).values({
    id: 'lore_1',
    branchId: 'b1',
    title: 'The Ashfall',
    body: 'Ash fell for a year.',
    injectionMode: 'auto',
    createdAt: 1,
    updatedAt: 1,
  })
  await db.insert(translations).values({
    id: 'tr_1',
    branchId: 'b1',
    targetKind: 'lore',
    targetId: 'lore_1',
    field: 'title',
    language: 'cs',
    translatedText: 'Popelopad',
    createdAt: 1,
    updatedAt: 1,
  })
}

describe('a write its transaction refuses (DeltaWriteError)', () => {
  beforeEach(() => {
    resetAllStores()
  })
  afterEach(() => {
    resetAllStores()
  })

  it('throws DeltaWriteError for one delta, holding the cause, its message and the target', async () => {
    const { db } = await createTestDb()
    await seed(db)
    const failure = capturedFailure('desktop', 'unique-primary-key')
    const cause = new Error(failure.message)

    const error = await rejectionOf(
      applyDeltaAction(
        { action: createCharacter('char_1'), actionId: 'act_1', branchId: 'b1' },
        refusing(db, cause),
      ),
    )

    expect(error).toBeInstanceOf(DeltaWriteError)
    const typed = error as DeltaWriteError
    expect(typed.name).toBe('DeltaWriteError')
    expect(typed.message).toBe(failure.message)
    expect(typed.cause).toBe(cause)
    expect(typed.targets).toEqual([{ table: 'entities', id: 'char_1' }])
  })

  it("names a delete's cascaded rows among one delta's targets", async () => {
    const { db } = await createTestDb()
    await seed(db)
    await seedLoreWithTranslation(db)
    const failure = capturedFailure('android', 'foreign-key')

    const error = await rejectionOf(
      applyDeltaAction(
        { action: deleteLore('lore_1'), actionId: 'act_1', branchId: 'b1' },
        refusing(db, new Error(failure.message)),
      ),
    )

    expect(error).toBeInstanceOf(DeltaWriteError)
    expect((error as DeltaWriteError).targets).toEqual([
      { table: 'lore', id: 'lore_1' },
      { table: 'translations', id: 'tr_1' },
    ])
  })

  it('throws DeltaWriteError for a group, holding every prepared target', async () => {
    const { db } = await createTestDb()
    await seed(db)
    await seedLoreWithTranslation(db)
    const failure = capturedFailure('android', 'not-null')

    const error = await rejectionOf(
      applyDeltaActionGroup(
        [createCharacter('char_1'), deleteLore('lore_1')],
        { actionId: 'act_1', branchId: 'b1' },
        refusing(db, new Error(failure.message)),
      ),
    )

    expect(error).toBeInstanceOf(DeltaWriteError)
    const typed = error as DeltaWriteError
    expect(typed.message).toBe(failure.message)
    expect(typed.targets).toEqual([
      { table: 'entities', id: 'char_1' },
      { table: 'lore', id: 'lore_1' },
      { table: 'translations', id: 'tr_1' },
    ])
  })

  it.each([
    [
      'one delta',
      (ctx: DbCtx) =>
        applyDeltaAction(
          { action: describeCharacter('char_a'), actionId: 'act_1', branchId: 'b1' },
          ctx,
        ),
    ],
    [
      'a group',
      (ctx: DbCtx) =>
        applyDeltaActionGroup(
          [describeCharacter('char_a')],
          { actionId: 'act_1', branchId: 'b1' },
          ctx,
        ),
    ],
  ])("passes a handler's throw through untyped for %s", async (_label, write) => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)
    await db.insert(entities).values(character('char_a'))
    const thrown = new Error('disk I/O error')

    const error = await rejectionOf(
      write({ db: selectThrowing(db, () => true, thrown), runInTransaction }),
    )

    expect(error).toBe(thrown)
  })

  it('passes a throw after the commit through untyped: the readback', async () => {
    const { db, runInTransaction } = await createTestDb()
    await seed(db)
    let committed = false
    const thrown = new Error('readback failed')
    const ctx: DbCtx = {
      db: selectThrowing(db, () => committed, thrown),
      runInTransaction: async (ops) => {
        await runInTransaction(ops)
        committed = true
      },
    }

    const error = await rejectionOf(
      applyDeltaAction(
        { action: createCharacter('char_1'), actionId: 'act_1', branchId: 'b1' },
        ctx,
      ),
    )

    expect(error).toBe(thrown)
    expect(await db.select().from(entities).where(eq(entities.id, 'char_1'))).toHaveLength(1)
  })

  describe.each([
    [
      'one delta',
      (ctx: DbCtx) =>
        applyDeltaAction(
          { action: createCharacter('char_1'), actionId: 'act_1', branchId: 'b1' },
          ctx,
        ),
    ],
    [
      'a group',
      (ctx: DbCtx) =>
        applyDeltaActionGroup(
          [createCharacter('char_1')],
          { actionId: 'act_1', branchId: 'b1' },
          ctx,
        ),
    ],
  ])('passes a throw after the commit through untyped for %s', (_label, write) => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    it.each([
      ['the redo clear', () => vi.spyOn(undoRedoStore, 'clear')],
      ['the store patch', () => vi.spyOn(entitiesStore, 'patch')],
    ])('%s', async (_step, spyOnStep) => {
      const { db, runInTransaction } = await createTestDb()
      await seed(db)
      const thrown = new Error('subscriber failed')
      spyOnStep().mockImplementation(() => {
        throw thrown
      })

      const error = await rejectionOf(write({ db, runInTransaction }))

      expect(error).toBe(thrown)
      expect(await db.select().from(entities).where(eq(entities.id, 'char_1'))).toHaveLength(1)
    })
  })
})

const countGold = (id: string): PipelineAction => ({
  kind: 'updateEntityStackables',
  source: 'user_edit',
  payload: { branchId: 'b1', id, stackables: { gold: 5 } },
})

const relate = (subjectId: string, objectId: string): PipelineAction => ({
  kind: 'upsertCharacterRelationship',
  source: 'user_edit',
  payload: { branchId: 'b1', subjectId, objectId, kind: 'mentor', inverseKind: 'student' },
})

// The captured wrapper and shape around the same failure on a table no capture names.
function onTable(
  failure: SqliteFailureMessage,
  table: string,
): { message: string; constraintViolated: string } {
  const from = `${failure.expected.tableName}.`
  return {
    message: failure.message.replaceAll(from, `${table}.`),
    constraintViolated: failure.expected.constraintViolated.replaceAll(from, `${table}.`),
  }
}

async function seededDb(...entityIds: string[]): Promise<TestDb> {
  const { db } = await createTestDb()
  await seed(db)
  if (entityIds.length > 0) await db.insert(entities).values(entityIds.map(character))
  return db
}

describe('describeWriteError on the delta action port', () => {
  const port = deltaActionPort()

  beforeEach(() => {
    resetAllStores()
  })
  afterEach(() => {
    resetAllStores()
  })

  it.each(['desktop', 'android'] as const)(
    "names one delta's row on its target's table (%s)",
    async (platform) => {
      const db = await seededDb()
      const failure = capturedFailure(platform, 'unique-primary-key')
      expect(failure.expected.tableName).toBe('entities')

      const error = await rejectionOf(
        applyDeltaAction(
          { action: createCharacter('char_1'), actionId: 'act_1', branchId: 'b1' },
          refusing(db, new Error(failure.message)),
        ),
      )

      expect(port.describeWriteError(error)).toEqual({ ...failure.expected, targetId: 'char_1' })
    },
  )

  it('gives undefined for anything but the typed error, a plain Error with its message included', () => {
    const failure = capturedFailure('desktop', 'unique-primary-key')
    expect(port.describeWriteError(new Error(failure.message))).toBeUndefined()
    expect(port.describeWriteError(failure.message)).toBeUndefined()
    expect(port.describeWriteError(undefined)).toBeUndefined()
  })

  it("gives no fields for a typed error whose message doesn't parse", async () => {
    const db = await seededDb()

    const error = await rejectionOf(
      applyDeltaAction(
        { action: createCharacter('char_1'), actionId: 'act_1', branchId: 'b1' },
        refusing(db, new Error('database is locked')),
      ),
    )

    expect(error).toBeInstanceOf(DeltaWriteError)
    expect(port.describeWriteError(error)).toStrictEqual({})
  })

  it('names no row for a group with two targets on the parsed table', async () => {
    const db = await seededDb()
    const failure = capturedFailure('desktop', 'unique-primary-key')

    const error = await rejectionOf(
      applyDeltaActionGroup(
        [createCharacter('char_1'), createCharacter('char_2')],
        { actionId: 'act_1', branchId: 'b1' },
        refusing(db, new Error(failure.message)),
      ),
    )

    expect(port.describeWriteError(error)).toStrictEqual(failure.expected)
  })

  it('names the row a group writes twice on different columns', async () => {
    const db = await seededDb('char_a')
    const failure = capturedFailure('android', 'unique-primary-key')

    const error = await rejectionOf(
      applyDeltaActionGroup(
        [describeCharacter('char_a'), countGold('char_a')],
        { actionId: 'act_1', branchId: 'b1' },
        refusing(db, new Error(failure.message)),
      ),
    )

    expect((error as DeltaWriteError).targets).toEqual([
      { table: 'entities', id: 'char_a' },
      { table: 'entities', id: 'char_a' },
    ])
    expect(port.describeWriteError(error)).toEqual({ ...failure.expected, targetId: 'char_a' })
  })

  it('names the id a relationship create minted, read from its prepared outcome', async () => {
    const db = await seededDb('char_a', 'char_b')
    const failure = capturedFailure('desktop', 'unique-primary-key')
    expect(failure.expected.tableName).toBe('entities')
    const renamed = onTable(failure, 'character_relationships')

    const error = await rejectionOf(
      applyDeltaAction(
        { action: relate('char_a', 'char_b'), actionId: 'act_1', branchId: 'b1' },
        refusing(db, new Error(renamed.message)),
      ),
    )

    expect(error).toBeInstanceOf(DeltaWriteError)
    const [target] = (error as DeltaWriteError).targets
    expect(target).toEqual({ table: 'character_relationships', id: expect.stringMatching(/^rel_/) })
    expect(port.describeWriteError(error)).toEqual({
      tableName: 'character_relationships',
      constraintViolated: renamed.constraintViolated,
      targetId: target.id,
    })
  })

  it.each(['desktop', 'android'] as const)(
    'names no row for a failure parsed to deltas (%s)',
    async (platform) => {
      const db = await seededDb()
      const failure = capturedFailure(platform, 'unique-two-columns')
      expect(failure.expected.tableName).toBe('deltas')

      const error = await rejectionOf(
        applyDeltaAction(
          { action: createCharacter('char_1'), actionId: 'act_1', branchId: 'b1' },
          refusing(db, new Error(failure.message)),
        ),
      )

      expect(port.describeWriteError(error)).toStrictEqual(failure.expected)
    },
  )

  it.each(['check', 'foreign-key', 'unique-expression-index'] as const)(
    'names no row for a failure with no table (%s)',
    async (kind) => {
      const db = await seededDb()
      const failure = capturedFailure('desktop', kind)

      const error = await rejectionOf(
        applyDeltaAction(
          { action: createCharacter('char_1'), actionId: 'act_1', branchId: 'b1' },
          refusing(db, new Error(failure.message)),
        ),
      )

      expect(port.describeWriteError(error)).toStrictEqual(failure.expected)
    },
  )
})
