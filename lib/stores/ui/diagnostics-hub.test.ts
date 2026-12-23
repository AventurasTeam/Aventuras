// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { eq, inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  branches,
  STORY_SETTINGS_DEFAULTS,
  stories,
  storyDefinitionSchema,
  type DbCtx,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { LOG_SUBSYSTEMS, logger } from '@/lib/diagnostics'
import {
  CALL_LOG_SLOT_DEFAULTS,
  currentStoryStore,
  diagnosticsHubStore,
  HUB_INITIAL_STATE,
  LOGS_SLOT_DEFAULTS,
  rehydrateStories,
  resetAllStores,
  statusBucket,
  type CallLogSlot,
  type HubParam,
  type HubReads,
  type HubSelection,
} from '@/lib/stores'

import { activeHubReads, REAL_HUB_READS } from './diagnostics-hub-selection'

beforeEach(() => {
  resetAllStores()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function hub() {
  return diagnosticsHubStore.getHub()
}

function report(tab: 'calls' | 'logs', text: string): () => void {
  return diagnosticsHubStore.reportBadgeLabel(tab, text)
}

describe('diagnosticsHubStore', () => {
  it('starts with no tab, no selection, no arrival, default slots and focusTick 0', () => {
    expect(hub()).toStrictEqual({
      activeTab: null,
      selection: { status: 'none' },
      arrival: null,
      slots: { calls: CALL_LOG_SLOT_DEFAULTS, logs: LOGS_SLOT_DEFAULTS },
      focusTick: 0,
      badgeLabels: {},
    })
  })

  it('defaults every filter to all-on, with no text, tag, expansion or focus', () => {
    expect(CALL_LOG_SLOT_DEFAULTS).toStrictEqual({
      search: '',
      states: ['in_flight', 'completed', 'failed'],
      hiddenSources: [],
      buckets: ['1xx', '2xx', '3xx', '4xx', '5xx'],
      actionId: null,
      expandedId: null,
      focusId: null,
    })
    expect(LOGS_SLOT_DEFAULTS).toStrictEqual({
      kind: '',
      levels: ['warn', 'error', 'debug'],
      subsystems: [...LOG_SUBSYSTEMS],
      actionId: null,
      expandedId: null,
      focusId: null,
    })
  })

  it("hands setSlot's update the tab's current slot and changes that slot alone", () => {
    diagnosticsHubStore.setSlot('calls', (slot) => ({ ...slot, search: 'chat' }))
    diagnosticsHubStore.setSlot('logs', (slot) => ({ ...slot, kind: 'retry' }))
    const before = hub()
    const update = vi.fn((slot: CallLogSlot) => ({ ...slot, actionId: 'act_1' }))

    diagnosticsHubStore.setSlot('calls', update)

    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0]?.[0]).toBe(before.slots.calls)
    expect(hub().slots.calls).toStrictEqual({ ...before.slots.calls, actionId: 'act_1' })
    expect(hub().slots.logs).toBe(before.slots.logs)
  })

  it('leaves the state as it was when an update returns the slot it was given', () => {
    const before = hub()

    diagnosticsHubStore.setSlot('logs', (slot) => slot)

    expect(hub()).toBe(before)
  })

  it('advances focusTick by one per bump', () => {
    diagnosticsHubStore.bumpFocusTick()
    expect(hub().focusTick).toBe(1)
    diagnosticsHubStore.bumpFocusTick()
    expect(hub().focusTick).toBe(2)
  })

  it('opens the tab it is given', () => {
    diagnosticsHubStore.openTab('logs')
    expect(hub().activeTab).toBe('logs')
    diagnosticsHubStore.openTab('calls')
    expect(hub().activeTab).toBe('calls')
  })

  it('returns the whole state to HUB_INITIAL_STATE on reset()', () => {
    diagnosticsHubStore.openTab('calls')
    diagnosticsHubStore.setSlot('calls', (slot) => ({ ...slot, search: 'chat', actionId: 'act_1' }))
    diagnosticsHubStore.setSlot('logs', (slot) => ({ ...slot, kind: 'retry', levels: ['error'] }))
    diagnosticsHubStore.bumpFocusTick()
    report('calls', '3')

    diagnosticsHubStore.reset()

    expect(hub()).toStrictEqual(HUB_INITIAL_STATE)
  })

  it('resets on resetAllStores', () => {
    diagnosticsHubStore.openTab('logs')
    diagnosticsHubStore.bumpFocusTick()

    resetAllStores()

    expect(hub()).toStrictEqual(HUB_INITIAL_STATE)
  })

  it('re-renders a useHub reader with the slice it selects', () => {
    const { result } = renderHook(() => diagnosticsHubStore.useHub((state) => state.focusTick))
    expect(result.current).toBe(0)

    act(() => diagnosticsHubStore.bumpFocusTick())

    expect(result.current).toBe(1)
  })
})

describe('badge labels', () => {
  it("shows a tab's newest live report, and the earlier one's once the newest is released", () => {
    report('calls', '3')
    const releaseNewest = report('calls', '5, errors present')
    expect(hub().badgeLabels).toStrictEqual({ calls: '5, errors present' })

    releaseNewest()

    expect(hub().badgeLabels).toStrictEqual({ calls: '3' })
  })

  it('keeps the newest report when an earlier one is released, and drops the tab with none left', () => {
    const releaseEarlier = report('calls', '3')
    const releaseNewest = report('calls', '5, errors present')

    releaseEarlier()
    expect(hub().badgeLabels).toStrictEqual({ calls: '5, errors present' })

    releaseNewest()
    expect(hub().badgeLabels).toStrictEqual({})
  })

  it('drops nothing more for a release run twice', () => {
    report('calls', '3')
    const release = report('calls', '4')

    release()
    release()

    expect(hub().badgeLabels).toStrictEqual({ calls: '3' })
  })

  it("keeps each tab's reports to itself", () => {
    const releaseCalls = report('calls', '3')
    report('logs', '7, warnings present')

    releaseCalls()

    expect(hub().badgeLabels).toStrictEqual({ logs: '7, warnings present' })
  })

  it('leaves the state as it was for a report repeating the label shown', () => {
    report('calls', '3')
    const before = hub()

    const releaseRepeat = report('calls', '3')
    expect(hub()).toBe(before)

    releaseRepeat()
    expect(hub()).toBe(before)
  })

  it('forgets every report on reset(), and a release from before it leaves a later report', () => {
    const releaseOld = report('calls', '3')

    diagnosticsHubStore.reset()
    expect(hub().badgeLabels).toStrictEqual({})

    const releaseNew = report('calls', '9')
    releaseOld()
    expect(hub().badgeLabels).toStrictEqual({ calls: '9' })
    releaseNew()
    expect(hub().badgeLabels).toStrictEqual({})
  })
})

describe('statusBucket', () => {
  it.each<[number, string]>([
    [100, '1xx'],
    [199, '1xx'],
    [200, '2xx'],
    [302, '3xx'],
    [404, '4xx'],
    [503, '5xx'],
    [599, '5xx'],
  ])('puts %i in %s', (status, bucket) => {
    expect(statusBucket(status)).toBe(bucket)
  })

  it.each([undefined, 0, 99, 600, 1000, Number.NaN])('puts %s in no bucket', (status) => {
    expect(statusBucket(status)).toBeNull()
  })
})

const DEFINITION = storyDefinitionSchema.parse({
  mode: 'adventure',
  narration: 'second',
  genre: { label: 'Fantasy', promptBody: '' },
  tone: { label: 'Wry', promptBody: '' },
  setting: '',
  calendarSystemId: 'gregorian',
  worldTimeOrigin: { year: 0 },
})

type TestDb = Awaited<ReturnType<typeof createTestDb>>['db']

// s1 has two branches and s2 one; s3 has neither a branch nor a current one.
async function seedStories(): Promise<TestDb> {
  const { db } = await createTestDb()
  await db.insert(stories).values([
    { id: 's1', title: 'Aria', createdAt: 1, updatedAt: 1, currentBranchId: 'br_main' },
    { id: 's2', title: 'Bram', createdAt: 1, updatedAt: 1, currentBranchId: 'br_b2' },
    { id: 's3', title: 'Unborn', createdAt: 1, updatedAt: 1 },
  ])
  await db.insert(branches).values([
    { id: 'br_main', storyId: 's1', name: 'Main', createdAt: 1 },
    {
      id: 'br_fork',
      storyId: 's1',
      name: 'Fork',
      parentBranchId: 'br_main',
      forkEntryId: 'e_1',
      createdAt: 2,
    },
    { id: 'br_b2', storyId: 's2', name: 'Main', createdAt: 1 },
  ])
  return db
}

async function forkSince(db: TestDb): Promise<void> {
  await db.insert(branches).values({
    id: 'br_new',
    storyId: 's1',
    name: 'New',
    parentBranchId: 'br_main',
    forkEntryId: 'e_2',
    createdAt: 3,
  })
}

function openStory(storyId: string, branchId: string): void {
  currentStoryStore.set({
    storyId,
    branchId,
    definition: DEFINITION,
    settings: STORY_SETTINGS_DEFAULTS,
  })
}

function selection(): HubSelection {
  return diagnosticsHubStore.getHub().selection
}

// Branch rows compared by id: their other columns are the branches store's tests' concern.
function shape(value: HubSelection) {
  return value.status === 'ready'
    ? { ...value, branches: value.branches.map((row) => row.id) }
    : value
}

function ready(storyId: string, branchId: string, branchIds: readonly string[]) {
  return { status: 'ready', storyId, branchId, branches: branchIds }
}

function spiedReads() {
  const reads = {
    readStoryBranches: vi.fn(REAL_HUB_READS.readStoryBranches),
    readStoryCurrentBranchId: vi.fn(REAL_HUB_READS.readStoryCurrentBranchId),
    readBranchStoryId: vi.fn(REAL_HUB_READS.readBranchStoryId),
  }
  diagnosticsHubStore.__setReads(reads)
  return reads
}

function failStoryBranches(): void {
  diagnosticsHubStore.__setReads({
    ...REAL_HUB_READS,
    readStoryBranches: () => Promise.reject(new Error('disk gone')),
  })
}

/**
 * Holds one read of one id until the test settles the gate, then lands the real result (or throws
 * what the gate rejects with). `reached` resolves once that read is called. Holds stack over the
 * port in use.
 */
function holdRead(read: keyof HubReads, heldId: string) {
  const gate = Promise.withResolvers<void>()
  const reached = Promise.withResolvers<void>()
  const base = activeHubReads()
  const gated =
    <T>(name: keyof HubReads, run: (db: DbCtx['db'], id: string) => Promise<T>) =>
    async (db: DbCtx['db'], id: string): Promise<T> => {
      if (name !== read || id !== heldId) return run(db, id)
      reached.resolve()
      const [result] = await Promise.all([run(db, id), gate.promise])
      return result
    }
  diagnosticsHubStore.__setReads({
    readStoryBranches: gated('readStoryBranches', base.readStoryBranches),
    readStoryCurrentBranchId: gated('readStoryCurrentBranchId', base.readStoryCurrentBranchId),
    readBranchStoryId: gated('readBranchStoryId', base.readBranchStoryId),
  })
  return { resolve: gate.resolve, reject: gate.reject, reached: reached.promise }
}

describe('the selection', () => {
  let db: TestDb

  beforeEach(async () => {
    db = await seedStories()
  })

  it('resolves a branch param through resolving to its story and branches', async () => {
    const pending = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    expect(selection()).toStrictEqual({ status: 'resolving', storyId: null, branchId: 'br_fork' })

    await pending

    expect(shape(selection())).toStrictEqual(ready('s1', 'br_fork', ['br_main', 'br_fork']))
  })

  it("takes its open branch's story from the open story, with no readBranchStoryId", async () => {
    openStory('s1', 'br_main')
    const reads = spiedReads()

    const pending = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    expect(selection()).toStrictEqual({ status: 'resolving', storyId: null, branchId: 'br_main' })
    await pending

    expect(shape(selection())).toStrictEqual(ready('s1', 'br_main', ['br_main', 'br_fork']))
    expect(reads.readBranchStoryId).not.toHaveBeenCalled()

    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_b2' }, db)

    expect(reads.readBranchStoryId).toHaveBeenCalledExactlyOnceWith(db, 'br_b2')
    expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
  })

  it("treats an open branch its story's rows lack as resolving to nothing", async () => {
    openStory('s1', 'br_ghost')

    const pending = diagnosticsHubStore.selectFromParam(
      { kind: 'branch', branchId: 'br_ghost' },
      db,
    )
    expect(selection().status).toBe('resolving')
    await pending

    expect(selection()).toStrictEqual({ status: 'none' })
  })

  it("takes a story param's current branch from its stories row", async () => {
    await rehydrateStories(db)
    await db.update(stories).set({ currentBranchId: 'br_fork' }).where(eq(stories.id, 's1'))
    const reads = spiedReads()

    await diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's1' }, db)

    expect(shape(selection())).toStrictEqual(ready('s1', 'br_main', ['br_main', 'br_fork']))
    expect(reads.readStoryCurrentBranchId).not.toHaveBeenCalled()
  })

  it('falls back to readStoryCurrentBranchId for a story the stories store lacks', async () => {
    const reads = spiedReads()

    const pending = diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's2' }, db)
    expect(selection()).toStrictEqual({ status: 'resolving', storyId: 's2', branchId: null })
    await pending

    expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
    expect(reads.readStoryCurrentBranchId).toHaveBeenCalledExactlyOnceWith(db, 's2')
  })

  it('falls back to readStoryCurrentBranchId for a stories row with no current branch', async () => {
    await rehydrateStories(db)
    await db.insert(branches).values({ id: 'br_b3', storyId: 's3', name: 'Main', createdAt: 1 })
    await db.update(stories).set({ currentBranchId: 'br_b3' }).where(eq(stories.id, 's3'))

    await diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's3' }, db)

    expect(shape(selection())).toStrictEqual(ready('s3', 'br_b3', ['br_b3']))
  })

  it('treats a story whose rows lack its current branch as resolving to nothing', async () => {
    await rehydrateStories(db)
    await db.delete(branches).where(eq(branches.id, 'br_b2'))

    const pending = diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's2' }, db)
    expect(selection().status).toBe('resolving')
    await pending

    expect(selection()).toStrictEqual({ status: 'none' })
  })

  it('keeps the stored pick for a param that resolves to nothing', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const picked = selection()
    expect(shape(picked)).toStrictEqual(ready('s1', 'br_main', ['br_main', 'br_fork']))

    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_gone' }, db)
    expect(selection()).toBe(picked)
    await diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's3' }, db)
    expect(selection()).toBe(picked)
    await diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's_gone' }, db)
    expect(selection()).toBe(picked)
  })

  it('returns to none for a param that resolves to nothing with no pick', async () => {
    const pending = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_gone' }, db)
    expect(selection().status).toBe('resolving')
    await pending

    expect(selection()).toStrictEqual({ status: 'none' })
  })

  it('returns to none, not to a pick from before a reset(), for a param that resolves to nothing', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    expect(selection().status).toBe('ready')
    diagnosticsHubStore.reset()

    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_gone' }, db)

    expect(selection()).toStrictEqual({ status: 'none' })
  })

  it('restores the last settled selection, never a superseded resolving one', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const picked = selection()
    const held = holdRead('readBranchStoryId', 'br_b2')
    const first = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_b2' }, db)
    expect(selection().status).toBe('resolving')

    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_gone' }, db)
    expect(selection()).toBe(picked)

    held.resolve()
    await first
    expect(selection()).toBe(picked)
  })

  it("moves in place to a branch of the ready story, then re-reads the story's branches", async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const before = selection()
    await forkSince(db)
    const reads = spiedReads()

    const pending = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    expect(selection()).toStrictEqual({ ...before, branchId: 'br_fork' })
    await pending

    expect(shape(selection())).toStrictEqual(
      ready('s1', 'br_fork', ['br_main', 'br_fork', 'br_new']),
    )
    expect(reads.readBranchStoryId).not.toHaveBeenCalled()
  })

  // The pick isn't the story's current branch, so keeping it and falling back differ.
  it('returns to the pick when the branch a param moved to in place is gone', async () => {
    await forkSince(db)
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    await db.delete(branches).where(eq(branches.id, 'br_new'))

    const pending = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_new' }, db)
    expect(shape(selection())).toStrictEqual(
      ready('s1', 'br_new', ['br_main', 'br_fork', 'br_new']),
    )
    await pending

    expect(shape(selection())).toStrictEqual(ready('s1', 'br_fork', ['br_main', 'br_fork']))
  })

  it("falls to the story's current branch when the pick is gone with the param's branch", async () => {
    await forkSince(db)
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    await db.delete(branches).where(inArray(branches.id, ['br_fork', 'br_new']))

    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_new' }, db)

    expect(shape(selection())).toStrictEqual(ready('s1', 'br_main', ['br_main']))
  })

  it('keeps the branch of the ready story a story param names, re-reading its branches', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    const before = selection()
    await forkSince(db)

    const pending = diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's1' }, db)
    expect(selection()).toBe(before)
    await pending

    expect(shape(selection())).toStrictEqual(
      ready('s1', 'br_fork', ['br_main', 'br_fork', 'br_new']),
    )
  })

  it('refreshes a ready selection in place, adding a branch forked since', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const before = selection()
    await forkSince(db)

    const pending = diagnosticsHubStore.refreshSelection(db)
    expect(selection()).toBe(before)
    await pending

    expect(shape(selection())).toStrictEqual(
      ready('s1', 'br_main', ['br_main', 'br_fork', 'br_new']),
    )
  })

  it('refreshes a deleted story to none', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_b2' }, db)
    expect(selection().status).toBe('ready')
    await db.delete(branches).where(eq(branches.id, 'br_b2'))
    await db.delete(stories).where(eq(stories.id, 's2'))

    await diagnosticsHubStore.refreshSelection(db)

    expect(selection()).toStrictEqual({ status: 'none' })
  })

  it("refreshes a deleted branch to its story's current branch in the database", async () => {
    await db.update(stories).set({ currentBranchId: 'br_fork' }).where(eq(stories.id, 's1'))
    await rehydrateStories(db)
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    await db.update(stories).set({ currentBranchId: 'br_main' }).where(eq(stories.id, 's1'))
    await db.delete(branches).where(eq(branches.id, 'br_fork'))

    await diagnosticsHubStore.refreshSelection(db)

    expect(shape(selection())).toStrictEqual(ready('s1', 'br_main', ['br_main']))
  })

  it("refreshes to none when the story's rows lack its current branch too", async () => {
    await db.update(stories).set({ currentBranchId: 'br_fork' }).where(eq(stories.id, 's1'))
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    expect(selection().status).toBe('ready')
    await db.delete(branches).where(eq(branches.id, 'br_fork'))

    await diagnosticsHubStore.refreshSelection(db)

    expect(selection()).toStrictEqual({ status: 'none' })
  })

  it('refreshes nothing with no ready selection', async () => {
    const reads = spiedReads()
    const idle = diagnosticsHubStore.getHub()

    await diagnosticsHubStore.refreshSelection(db)

    expect(diagnosticsHubStore.getHub()).toBe(idle)
    expect(reads.readStoryBranches).not.toHaveBeenCalled()

    const held = holdRead('readBranchStoryId', 'br_fork')
    const pending = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    const resolving = diagnosticsHubStore.getHub()

    await diagnosticsHubStore.refreshSelection(db)
    expect(diagnosticsHubStore.getHub()).toBe(resolving)
    expect(reads.readStoryBranches).not.toHaveBeenCalled()

    held.resolve()
    await pending
    expect(shape(selection())).toStrictEqual(ready('s1', 'br_fork', ['br_main', 'br_fork']))
  })

  it('resolves pickStory through resolving to its current branch', async () => {
    const pending = diagnosticsHubStore.pickStory('s2', db)
    expect(selection()).toStrictEqual({ status: 'resolving', storyId: 's2', branchId: null })

    await pending

    expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
  })

  it('moves pickBranch within the ready story with no read, and ignores any other branch', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const before = selection()
    const reads = spiedReads()

    diagnosticsHubStore.pickBranch('br_fork')
    expect(selection()).toStrictEqual({ ...before, branchId: 'br_fork' })

    const moved = diagnosticsHubStore.getHub()
    diagnosticsHubStore.pickBranch('br_b2')
    expect(diagnosticsHubStore.getHub()).toBe(moved)

    expect(reads.readStoryBranches).not.toHaveBeenCalled()
    expect(reads.readStoryCurrentBranchId).not.toHaveBeenCalled()
    expect(reads.readBranchStoryId).not.toHaveBeenCalled()
  })

  it('restores the real reads for __setReads with no argument', async () => {
    const reads = spiedReads()
    diagnosticsHubStore.__setReads()

    await diagnosticsHubStore.pickStory('s2', db)

    expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
    expect(reads.readStoryBranches).not.toHaveBeenCalled()
  })
})

describe('the selection order', () => {
  let db: TestDb

  beforeEach(async () => {
    db = await seedStories()
  })

  it('drops a read that lands after a later pick', async () => {
    const held = holdRead('readBranchStoryId', 'br_fork')
    const first = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    await diagnosticsHubStore.pickStory('s2', db)
    const picked = selection()

    held.resolve()
    await first

    expect(shape(picked)).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
    expect(selection()).toBe(picked)
  })

  it('drops a read that lands after a later param', async () => {
    const held = holdRead('readBranchStoryId', 'br_fork')
    const first = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    await diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's2' }, db)
    const settled = selection()

    held.resolve()
    await first

    expect(shape(settled)).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
    expect(selection()).toBe(settled)
  })

  it('drops a read that lands after reset()', async () => {
    const held = holdRead('readBranchStoryId', 'br_fork')
    const first = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    expect(selection().status).toBe('resolving')

    diagnosticsHubStore.reset()
    held.resolve()
    await first

    expect(diagnosticsHubStore.getHub()).toStrictEqual(HUB_INITIAL_STATE)
  })

  // The later change is still resolving: over a settled one a stale restore would change nothing.
  it.each<[string, HubParam, keyof HubReads, string]>([
    [
      'a branch with no story',
      { kind: 'branch', branchId: 'br_gone' },
      'readBranchStoryId',
      'br_gone',
    ],
    ["a branch's branches", { kind: 'branch', branchId: 'br_fork' }, 'readStoryBranches', 's1'],
    ['a story with no branch', { kind: 'story', storyId: 's3' }, 'readStoryCurrentBranchId', 's3'],
    ["a story's branches", { kind: 'story', storyId: 's1' }, 'readStoryBranches', 's1'],
  ])(
    'leaves a later resolving change to its own read when %s lands',
    async (_, param, read, id) => {
      const heldFirst = holdRead(read, id)
      const heldSecond = holdRead('readStoryBranches', 's2')
      const first = diagnosticsHubStore.selectFromParam(param, db)
      await heldFirst.reached
      const second = diagnosticsHubStore.pickStory('s2', db)
      const resolving = selection()
      expect(resolving).toStrictEqual({ status: 'resolving', storyId: 's2', branchId: null })

      heldFirst.resolve()
      await first
      expect(selection()).toBe(resolving)

      heldSecond.resolve()
      await second
      expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
    },
  )

  it('leaves a later resolving change to its own read when a superseded one throws', async () => {
    const heldFirst = holdRead('readBranchStoryId', 'br_fork')
    const heldSecond = holdRead('readStoryBranches', 's2')
    const first = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    const second = diagnosticsHubStore.pickStory('s2', db)
    const resolving = selection()
    expect(resolving).toStrictEqual({ status: 'resolving', storyId: 's2', branchId: null })

    heldFirst.reject(new Error('disk gone'))
    await first
    expect(selection()).toBe(resolving)

    heldSecond.resolve()
    await second
    expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
  })

  it.each<[string, string, (db: TestDb) => Promise<void> | void]>([
    ['a pickBranch', 'br_fork', () => diagnosticsHubStore.pickBranch('br_fork')],
    [
      'a branch param in place',
      'br_fork',
      (db) => diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db),
    ],
    [
      'a story param in place',
      'br_main',
      (db) => diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's1' }, db),
    ],
    ['a second refresh', 'br_main', (db) => diagnosticsHubStore.refreshSelection(db)],
  ])('drops a re-read that lands after %s', async (_, branchId, change) => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const held = holdRead('readStoryBranches', 's1')
    const stale = diagnosticsHubStore.refreshSelection(db)
    diagnosticsHubStore.__setReads()
    await change(db)
    const settled = selection()
    expect(shape(settled)).toStrictEqual(ready('s1', branchId, ['br_main', 'br_fork']))

    held.resolve()
    await stale

    expect(selection()).toBe(settled)
  })

  it("drops a deleted branch's fallback that lands after a later pick", async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    await db.delete(branches).where(eq(branches.id, 'br_fork'))
    const held = holdRead('readStoryCurrentBranchId', 's1')
    const stale = diagnosticsHubStore.refreshSelection(db)
    await held.reached
    diagnosticsHubStore.pickBranch('br_main')
    const picked = selection()

    held.resolve()
    await stale

    expect(shape(picked)).toStrictEqual(ready('s1', 'br_main', ['br_main', 'br_fork']))
    expect(selection()).toBe(picked)
  })

  it.each<[string, () => void]>([
    ['openTab', () => diagnosticsHubStore.openTab('calls')],
    ['consumeArrival', () => diagnosticsHubStore.consumeArrival()],
    ['an ignored pickBranch', () => diagnosticsHubStore.pickBranch('br_main')],
  ])('lets a read land past %s, which advances nothing', async (_, act) => {
    const held = holdRead('readBranchStoryId', 'br_fork')
    const first = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    const resolving = selection()

    act()
    expect(selection()).toBe(resolving)

    held.resolve()
    await first
    expect(shape(selection())).toStrictEqual(ready('s1', 'br_fork', ['br_main', 'br_fork']))
  })

  it('restores the earlier selection and warns when a read throws', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const picked = selection()
    const warn = vi.spyOn(logger, 'warn')
    diagnosticsHubStore.__setReads({
      ...REAL_HUB_READS,
      readBranchStoryId: () => Promise.reject(new Error('disk gone')),
    })

    await expect(
      diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_b2' }, db),
    ).resolves.toBeUndefined()

    expect(selection()).toBe(picked)
    expect(warn).toHaveBeenCalledExactlyOnceWith('app.hub_selection_read_failed', {
      step: 'param',
      error: 'disk gone',
    })
  })

  it('names the step that failed for a pick and a refresh', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const picked = selection()
    const warn = vi.spyOn(logger, 'warn')
    failStoryBranches()

    await diagnosticsHubStore.pickStory('s2', db)
    expect(selection()).toBe(picked)
    expect(warn).toHaveBeenLastCalledWith('app.hub_selection_read_failed', {
      step: 'pick',
      error: 'disk gone',
    })

    await diagnosticsHubStore.refreshSelection(db)
    expect(selection()).toBe(picked)
    expect(warn).toHaveBeenLastCalledWith('app.hub_selection_read_failed', {
      step: 'refresh',
      error: 'disk gone',
    })
  })

  it('keeps a move in place whose re-read throws', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const warn = vi.spyOn(logger, 'warn')
    failStoryBranches()

    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)

    expect(shape(selection())).toStrictEqual(ready('s1', 'br_fork', ['br_main', 'br_fork']))
    expect(warn).toHaveBeenCalledExactlyOnceWith('app.hub_selection_read_failed', {
      step: 'param',
      error: 'disk gone',
    })
  })
})
