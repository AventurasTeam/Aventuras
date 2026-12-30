// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { eq, inArray } from 'drizzle-orm'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  branches,
  STORY_SETTINGS_DEFAULTS,
  stories,
  storyDefinitionSchema,
  type DbCtx,
  type Delta,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  httpCallSink,
  LOG_SUBSYSTEMS,
  logger,
  turnCaptureSink,
} from '@/lib/diagnostics'
import { allowSubscriberFaults } from '@/lib/diagnostics/__tests__/subscriber-faults'
import {
  CALL_LOG_SLOT_DEFAULTS,
  currentStoryStore,
  DELTA_LOG_SLOT_DEFAULTS,
  diagnosticsHubStore,
  HUB_INITIAL_STATE,
  LOGS_SLOT_DEFAULTS,
  PROBE_FILTERS,
  PROBE_SLOT_DEFAULTS,
  PROBE_SORTS,
  PROBE_VIEW_DEFAULTS,
  rehydrateStories,
  resetAllStores,
  statusBucket,
  TURNS_SLOT_DEFAULTS,
  withCaptureClosed,
  withCaptureOpen,
  withListShown,
  withNoCapture,
  withSimulateEntered,
  withSimulateLeft,
  withSimulation,
  type CallLogSlot,
  type DeltaLogSlot,
  type HubArrival,
  type HubParam,
  type HubReads,
  type HubSelection,
  type HubState,
  type LogsSlot,
  type PendingArrival,
  type ProbeLanding,
  type ProbeOpen,
  type ProbeRowFilter,
  type ProbeSimulation,
  type ProbeSlot,
  type TurnsSlot,
} from '@/lib/stores'

import { activeHubReads, currentSelectionSeq, REAL_HUB_READS } from './diagnostics-hub-selection'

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

const DELTA: Delta = {
  id: 'd_1',
  branchId: 'br_main',
  entryId: null,
  actionId: 'act_1',
  logPosition: 1,
  source: 'user_edit',
  targetTable: 'entities',
  targetId: 'char_kael',
  op: 'update',
  undoPayload: { name: 'Kael' },
  encodingVersion: 1,
  createdAt: 1,
}

/** Every field off its default. */
const FILTERED_DELTAS: DeltaLogSlot = {
  scope: 'all',
  search: 'Kael',
  sources: ['user_edit'],
  tables: ['entities'],
  timeRange: '1h',
  actionId: 'act_1',
  focus: { row: DELTA, hiddenBy: 'Kael' },
}

/** Every field off its default. */
const USED_TURNS: TurnsSlot = {
  outcomes: ['failed'],
  expandedTurns: ['br_main:entry_47'],
  selection: { kind: 'run', actionId: 'act_1' },
  detailPushed: true,
  agedOutNote: true,
  openCallId: 'call_1',
  openLogId: 'log_1',
  focusKey: 'run:act_1',
}

/** As a card passes it. */
const CAPTURE = { branchId: 'br_main', captureId: 'pc_1', entryNumber: 46 }

/** Every field off its default. */
const USED_PROBE: ProbeSlot = {
  filter: 'deep',
  sort: 'tokens',
  open: {
    kind: 'capture',
    branchId: 'br_main',
    captureId: 'pc_1',
    entryNumber: 46,
    simulate: null,
  },
  view: { section: 'lore', rowFilter: 'dropped', expanded: ['entities'] },
}

function heldArrival(): PendingArrival {
  const { arrival } = hub()
  if (arrival === null) throw new Error('no arrival is held')
  return arrival
}

describe('diagnosticsHubStore', () => {
  it('starts with no tab, no selection, no arrival, default slots and focusTick 0', () => {
    const { slots, ...rest } = hub()
    expect(rest).toStrictEqual({
      activeTab: null,
      selection: { status: 'none' },
      arrival: null,
      focusTick: 0,
      badgeLabels: {},
    })
    // By key, so another tab's slot can join them.
    expect(slots.turns).toStrictEqual(TURNS_SLOT_DEFAULTS)
    expect(slots.calls).toStrictEqual(CALL_LOG_SLOT_DEFAULTS)
    expect(slots.logs).toStrictEqual(LOGS_SLOT_DEFAULTS)
    expect(slots.deltas).toStrictEqual(DELTA_LOG_SLOT_DEFAULTS)
    expect(slots.probe).toStrictEqual(PROBE_SLOT_DEFAULTS)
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
    expect(DELTA_LOG_SLOT_DEFAULTS).toStrictEqual({
      scope: 'branch',
      search: '',
      sources: null,
      tables: null,
      timeRange: 'all',
      actionId: null,
      focus: null,
    })
    expect(TURNS_SLOT_DEFAULTS).toStrictEqual({
      outcomes: ['completed', 'aborted', 'failed'],
      expandedTurns: [],
      selection: null,
      detailPushed: false,
      agedOutNote: false,
      openCallId: null,
      openLogId: null,
      focusKey: null,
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
    diagnosticsHubStore.setSlot('deltas', () => FILTERED_DELTAS)
    diagnosticsHubStore.setSlot('turns', () => USED_TURNS)
    diagnosticsHubStore.setSlot('probe', () => USED_PROBE)
    diagnosticsHubStore.bumpFocusTick()
    report('calls', '3')

    diagnosticsHubStore.reset()

    expect(hub()).toStrictEqual(HUB_INITIAL_STATE)
    expect(hub().slots.deltas).toStrictEqual(DELTA_LOG_SLOT_DEFAULTS)
    expect(hub().slots.turns).toStrictEqual(TURNS_SLOT_DEFAULTS)
    expect(hub().slots.probe).toStrictEqual(PROBE_SLOT_DEFAULTS)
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

describe("the probe's slot", () => {
  it('defaults to the newest-first list of every capture, with the default view', () => {
    expect(PROBE_SLOT_DEFAULTS).toStrictEqual({
      filter: 'all',
      sort: 'newest',
      open: null,
      view: { section: 'selected', rowFilter: 'all', expanded: [] },
    })
    expect(PROBE_VIEW_DEFAULTS).toStrictEqual({
      section: 'selected',
      rowFilter: 'all',
      expanded: [],
    })
  })

  // The chips and the sort Select draw these in order.
  it('holds the filters and the sorts in the order they are shown', () => {
    expect(PROBE_FILTERS).toStrictEqual(['all', 'failed', 'deep'])
    expect(PROBE_SORTS).toStrictEqual(['newest', 'tokens', 'skipped', 'size'])
  })

  it('opens a capture on the default view, over one already open, keeping the filter and sort', () => {
    const next = { branchId: 'br_fork', captureId: 'pc_2', entryNumber: 48 }

    expect(withCaptureOpen(USED_PROBE, next)).toStrictEqual({
      filter: 'deep',
      sort: 'tokens',
      open: {
        kind: 'capture',
        branchId: 'br_fork',
        captureId: 'pc_2',
        entryNumber: 48,
        simulate: null,
      },
      view: { section: 'selected', rowFilter: 'all', expanded: [] },
    })
  })

  it('closes the capture it names, changing nothing else', () => {
    expect(withCaptureClosed(USED_PROBE, 'pc_1')).toStrictEqual({ ...USED_PROBE, open: null })
  })

  // A late answer about one capture must not close the one opened since.
  it('returns the very slot it was given when another capture is open, or none is', () => {
    const closed: ProbeSlot = { ...USED_PROBE, open: null }

    expect(withCaptureClosed(USED_PROBE, 'pc_2')).toBe(USED_PROBE)
    expect(withCaptureClosed(closed, 'pc_1')).toBe(closed)
  })

  it('shows the list whatever is open, changing nothing else', () => {
    expect(withListShown(USED_PROBE)).toStrictEqual({ ...USED_PROBE, open: null })
  })

  it('returns the very slot it was given when the list already shows', () => {
    const closed: ProbeSlot = { ...USED_PROBE, open: null }

    expect(withListShown(closed)).toBe(closed)
  })
})

/** A released label goes in a microtask, so that the report replacing it is the only write. */
async function release(...releases: (() => void)[]): Promise<void> {
  for (const run of releases) run()
  await Promise.resolve()
}

/** Two edits, the second bad: `applied` holds the first alone. */
const EDITED: ProbeSimulation = {
  draft: { 'retrievalBudgets.lore': 900, 'ranker.tauRevive': Number.NaN },
  applied: { budgets: { lore: 900 } },
}

const SIMULATING: ProbeSlot = {
  ...USED_PROBE,
  open: { kind: 'capture', ...CAPTURE, simulate: EDITED },
  view: { section: 'lore', rowFilter: 'changes', expanded: ['entities'] },
}

const NO_CAPTURE = {
  branchId: 'br_main',
  entryId: 'entry_47',
  entryNumber: 47,
  unanswered: false,
} as const

describe("the probe's simulate step", () => {
  it('is entered with no edits, on the changed rows, the section and the open groups kept', () => {
    expect(withSimulateEntered(USED_PROBE, 'pc_1')).toStrictEqual({
      filter: 'deep',
      sort: 'tokens',
      open: {
        kind: 'capture',
        branchId: 'br_main',
        captureId: 'pc_1',
        entryNumber: 46,
        simulate: { draft: {}, applied: {} },
      },
      view: { section: 'lore', rowFilter: 'changes', expanded: ['entities'] },
    })
  })

  it.each<[string, () => ProbeSlot, string]>([
    ['the list shows', () => ({ ...USED_PROBE, open: null }), 'pc_1'],
    ['a turn with no capture stands', () => withNoCapture(USED_PROBE, NO_CAPTURE), 'pc_1'],
    ['another capture is open', () => USED_PROBE, 'pc_2'],
    ['a step already stands', () => SIMULATING, 'pc_1'],
  ])('is not entered while %s', (_, slotNow, captureId) => {
    const slot = slotNow()
    expect(withSimulateEntered(slot, captureId)).toBe(slot)
  })

  // Inspect has no `Changes only`; every other filter is in both.
  it.each<[ProbeRowFilter, ProbeRowFilter]>([
    ['changes', 'all'],
    ['seated', 'seated'],
  ])('is left with its edits gone, the filter from %s to %s, the rest kept', (before, after) => {
    const slot: ProbeSlot = { ...SIMULATING, view: { ...SIMULATING.view, rowFilter: before } }

    expect(withSimulateLeft(slot)).toStrictEqual({
      ...USED_PROBE,
      view: { section: 'lore', rowFilter: after, expanded: ['entities'] },
    })
  })

  it.each<[string, () => ProbeSlot]>([
    ['a capture in inspect', () => USED_PROBE],
    ['the list', () => ({ ...USED_PROBE, open: null })],
    ['a turn with no capture', () => withNoCapture(USED_PROBE, NO_CAPTURE)],
  ])('leaves %s as it was when there is none to leave', (_, slotNow) => {
    const slot = slotNow()
    expect(withSimulateLeft(slot)).toBe(slot)
  })

  it('hands an update the standing step and keeps the one it returns', () => {
    const update = vi.fn((_step: ProbeSimulation) => EDITED)

    expect(withSimulation(withSimulateEntered(USED_PROBE, 'pc_1'), 'pc_1', update)).toStrictEqual(
      SIMULATING,
    )
    expect(update).toHaveBeenCalledExactlyOnceWith({ draft: {}, applied: {} })
  })

  it('returns the very slot it was given when an update changes nothing', () => {
    expect(withSimulation(SIMULATING, 'pc_1', (step) => step)).toBe(SIMULATING)
  })

  // An input's change can land after Done, or once another capture opened.
  it.each<[string, () => ProbeSlot, string]>([
    ['the step was left', () => withSimulateLeft(SIMULATING), 'pc_1'],
    ['its capture was opened again', () => withCaptureOpen(SIMULATING, CAPTURE), 'pc_1'],
    ['another capture is in simulate', () => SIMULATING, 'pc_2'],
    ['the list shows', () => withListShown(SIMULATING), 'pc_1'],
    ['a turn with no capture stands', () => withNoCapture(SIMULATING, NO_CAPTURE), 'pc_1'],
  ])('takes no update once %s', (_, slotNow, captureId) => {
    const slot = slotNow()
    const update = vi.fn((_step: ProbeSimulation) => EDITED)

    expect(withSimulation(slot, captureId, update)).toBe(slot)
    expect(update).not.toHaveBeenCalled()
  })

  describe('goes, with its edits,', () => {
    const IN_INSPECT: ProbeOpen = { kind: 'capture', ...CAPTURE, simulate: null }
    const openAgain = () =>
      diagnosticsHubStore.setSlot('probe', (slot) => withCaptureOpen(slot, CAPTURE))

    beforeEach(async () => {
      const db = await seedStories()
      await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
      diagnosticsHubStore.setSlot('probe', () => SIMULATING)
    })

    it.each<[string, () => void, ProbeOpen | null]>([
      ['as its capture is opened again', openAgain, IN_INSPECT],
      [
        'as its capture is closed',
        () => diagnosticsHubStore.setSlot('probe', (slot) => withCaptureClosed(slot, 'pc_1')),
        null,
      ],
      ['as the list is shown', () => diagnosticsHubStore.setSlot('probe', withListShown), null],
      ['with a pick of another branch', () => diagnosticsHubStore.pickBranch('br_fork'), null],
      ['with reset()', () => diagnosticsHubStore.reset(), null],
    ])('%s, and a capture opened next has none, on every row', (_, change, left) => {
      change()
      expect(hub().slots.probe.open).toStrictEqual(left)

      openAgain()
      expect(hub().slots.probe.open).toStrictEqual(IN_INSPECT)
      expect(hub().slots.probe.view).toStrictEqual({
        section: 'selected',
        rowFilter: 'all',
        expanded: [],
      })
    })
  })
})

describe('badge labels', () => {
  it("shows a tab's newest live report, and the earlier one's once the newest is released", async () => {
    report('calls', '3')
    const releaseNewest = report('calls', '5, errors present')
    expect(hub().badgeLabels).toStrictEqual({ calls: '5, errors present' })

    await release(releaseNewest)

    expect(hub().badgeLabels).toStrictEqual({ calls: '3' })
  })

  it('keeps the newest report when an earlier one is released, and drops the tab with none left', async () => {
    const releaseEarlier = report('calls', '3')
    const releaseNewest = report('calls', '5, errors present')

    await release(releaseEarlier)
    expect(hub().badgeLabels).toStrictEqual({ calls: '5, errors present' })

    await release(releaseNewest)
    expect(hub().badgeLabels).toStrictEqual({})
  })

  it('drops nothing more for a release run twice', async () => {
    report('calls', '3')
    const releaseNewest = report('calls', '4')

    await release(releaseNewest, releaseNewest)

    expect(hub().badgeLabels).toStrictEqual({ calls: '3' })
  })

  it("keeps each tab's reports to itself", async () => {
    const releaseCalls = report('calls', '3')
    report('logs', '7, warnings present')

    await release(releaseCalls)

    expect(hub().badgeLabels).toStrictEqual({ logs: '7, warnings present' })
  })

  it('leaves the state as it was for a report repeating the label shown', async () => {
    report('calls', '3')
    const before = hub()

    const releaseRepeat = report('calls', '3')
    expect(hub()).toBe(before)

    await release(releaseRepeat)
    expect(hub()).toBe(before)
  })

  // Two hubs over one store normally report the same text.
  it('keeps the label while the later of two equal reports is live', async () => {
    const releaseEarlier = report('calls', '3')
    const releaseLater = report('calls', '3')

    await release(releaseEarlier)
    expect(hub().badgeLabels).toStrictEqual({ calls: '3' })

    await release(releaseLater)
    expect(hub().badgeLabels).toStrictEqual({})
  })

  // A badge whose text changes releases its report and makes the next in one go.
  it.each([1, 2])('changes a label in one update with %i hubs reporting it', async (hubs) => {
    const releases = Array.from({ length: hubs }, () => report('calls', '3'))
    const updates = recordUpdates()

    const settled = release(...releases)
    for (let i = 0; i < hubs; i++) report('calls', '4')
    await settled

    expect(updates.map((state) => state.badgeLabels)).toStrictEqual([{ calls: '4' }])
  })

  it('forgets every report on reset(), and a release from before it leaves a later report', async () => {
    const releaseOld = report('calls', '3')

    diagnosticsHubStore.reset()
    expect(hub().badgeLabels).toStrictEqual({})

    const releaseNew = report('calls', '9')
    await release(releaseOld)
    expect(hub().badgeLabels).toStrictEqual({ calls: '9' })
    await release(releaseNew)
    expect(hub().badgeLabels).toStrictEqual({})
  })
})

describe('a component that updates the store as it renders', () => {
  // Past the 50 nested updates React allows.
  const REPORTS = 80

  it("keeps React's update-depth error from the badge's report", () => {
    allowSubscriberFaults()
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(() =>
      renderHook(() => {
        const count = Number(diagnosticsHubStore.useHub((state) => state.badgeLabels.calls) ?? '0')
        useEffect(() => (count < REPORTS ? report('calls', String(count + 1)) : undefined), [count])
      }),
    ).not.toThrow()

    expect(printed).toHaveBeenCalledWith(
      '[diagnostics] a store subscriber threw and missed an update:',
      expect.objectContaining({ message: expect.stringContaining('Maximum update depth') }),
    )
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
 * Holds one read of one id until the gate settles, then lands the real result or throws its
 * rejection. `reached` resolves on the call. Holds stack over the port in use.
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

  // A hub that opened on the param holds a pick nothing has read since it was made.
  it.each<[string, HubParam]>([
    ['branch', { kind: 'branch', branchId: 'br_gone' }],
    ['story', { kind: 'story', storyId: 's_gone' }],
  ])(
    "reads the kept pick's branches again for a %s param that resolves to nothing",
    async (_, param) => {
      await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
      await forkSince(db)

      await diagnosticsHubStore.selectFromParam(param, db)

      expect(shape(selection())).toStrictEqual(
        ready('s1', 'br_main', ['br_main', 'br_fork', 'br_new']),
      )
    },
  )

  it.each<[string, HubParam]>([
    ['branch', { kind: 'branch', branchId: 'br_b2' }],
    ['story', { kind: 'story', storyId: 's2' }],
  ])(
    "reads the kept pick's branches again for a %s param whose own read throws",
    async (_, param) => {
      await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
      await forkSince(db)
      const held = holdRead('readStoryBranches', 's2')

      const pending = diagnosticsHubStore.selectFromParam(param, db)
      await held.reached
      held.reject(new Error('disk gone'))
      await pending

      expect(shape(selection())).toStrictEqual(
        ready('s1', 'br_main', ['br_main', 'br_fork', 'br_new']),
      )
    },
  )

  it('reads nothing more for a pick that finds nothing: the hub read the one it keeps', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const reads = spiedReads()

    await diagnosticsHubStore.pickStory('s3', db)

    expect(shape(selection())).toStrictEqual(ready('s1', 'br_main', ['br_main', 'br_fork']))
    expect(reads.readStoryBranches).not.toHaveBeenCalled()
  })

  it('keeps the stored pick for a param that resolves to nothing', async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    const picked = selection()
    expect(shape(picked)).toStrictEqual(ready('s1', 'br_main', ['br_main', 'br_fork']))

    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_gone' }, db)
    expect(selection()).toStrictEqual(picked)
    await diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's3' }, db)
    expect(selection()).toStrictEqual(picked)
    await diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's_gone' }, db)
    expect(selection()).toStrictEqual(picked)
  })

  it.each<[string, (db: TestDb) => Promise<void>, Record<string, string>]>([
    [
      'a branch param with no story',
      (db) => diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_gone' }, db),
      { step: 'param', branchId: 'br_gone' },
    ],
    [
      "a branch param its story's rows lack",
      (db) => {
        openStory('s2', 'br_ghost')
        return diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_ghost' }, db)
      },
      { step: 'param', branchId: 'br_ghost' },
    ],
    [
      'a story param with no branch',
      (db) => diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's3' }, db),
      { step: 'param', storyId: 's3' },
    ],
    [
      'a story pick whose rows lack its current branch',
      async (db) => {
        await db.delete(branches).where(eq(branches.id, 'br_b2'))
        await diagnosticsHubStore.pickStory('s2', db)
      },
      { step: 'pick', storyId: 's2' },
    ],
  ])('warns of %s, naming what was asked for', async (_, change, fields) => {
    const warn = vi.spyOn(logger, 'warn')

    await change(db)

    expect(selection()).toStrictEqual({ status: 'none' })
    expect(warn).toHaveBeenCalledExactlyOnceWith('app.hub_selection_not_found', fields)
  })

  it("warns of a param's branch the ready story lost since, and goes back to the pick", async () => {
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    await db.delete(branches).where(eq(branches.id, 'br_fork'))
    const warn = vi.spyOn(logger, 'warn')

    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)

    expect(selection()).toMatchObject({ status: 'ready', branchId: 'br_main' })
    expect(warn).toHaveBeenCalledExactlyOnceWith('app.hub_selection_not_found', {
      step: 'param',
      branchId: 'br_fork',
    })
  })

  it('warns of nothing for a param that resolves', async () => {
    const warn = vi.spyOn(logger, 'warn')

    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)

    expect(selection().status).toBe('ready')
    expect(warn).not.toHaveBeenCalled()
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
    const kept = selection()
    expect(kept).toStrictEqual(picked)

    held.resolve()
    await first
    expect(selection()).toBe(kept)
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
    const warn = vi.spyOn(logger, 'warn')
    const heldFirst = holdRead('readBranchStoryId', 'br_fork')
    const heldSecond = holdRead('readStoryBranches', 's2')
    const first = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    const second = diagnosticsHubStore.pickStory('s2', db)
    const resolving = selection()
    expect(resolving).toStrictEqual({ status: 'resolving', storyId: 's2', branchId: null })

    heldFirst.reject(new Error('disk gone'))
    await first
    expect(selection()).toBe(resolving)
    expect(warn).toHaveBeenCalledExactlyOnceWith('app.hub_selection_read_failed', {
      step: 'param',
      branchId: 'br_fork',
      error: 'disk gone',
    })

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
    [
      'consumeArrival',
      () => diagnosticsHubStore.consumeArrival({ tab: 'deltas', actionId: 'act_1' }),
    ],
    ['an ignored pickBranch', () => diagnosticsHubStore.pickBranch('br_main')],
  ])('lets a read land past %s, which advances nothing', async (_, change) => {
    const held = holdRead('readBranchStoryId', 'br_fork')
    const first = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
    const resolving = selection()

    change()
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

    expect(selection()).toStrictEqual(picked)
    expect(warn).toHaveBeenCalledExactlyOnceWith('app.hub_selection_read_failed', {
      step: 'param',
      branchId: 'br_b2',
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
      storyId: 's2',
      error: 'disk gone',
    })

    await diagnosticsHubStore.refreshSelection(db)
    expect(selection()).toBe(picked)
    expect(warn).toHaveBeenLastCalledWith('app.hub_selection_read_failed', {
      step: 'refresh',
      storyId: 's1',
      branchId: 'br_main',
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
      storyId: 's1',
      branchId: 'br_fork',
      error: 'disk gone',
    })
  })
})

/** Every state the store takes from here on, one per update; a render would batch them. */
function recordUpdates(): HubState[] {
  const updates: HubState[] = []
  let last = hub()
  renderHook(() =>
    diagnosticsHubStore.useHub((state) => {
      if (state !== last) updates.push(state)
      last = state
      return null
    }),
  )
  return updates
}

function captureRun(actionId: string, branchId: string): void {
  turnCaptureSink.beginTurn({ actionId, kind: 'per-turn', branchId })
}

describe('arrive', () => {
  let db: TestDb

  beforeEach(async () => {
    db = await seedStories()
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
  })

  afterEach(() => {
    __resetDiagnosticsGate()
    clearBuffers()
  })

  describe('into Call log', () => {
    function beginCall(source: string): string {
      return httpCallSink.beginCall({
        method: 'POST',
        url: 'https://openrouter.ai/api/v1/chat/completions',
        requestHeaders: {},
        requestBody: '{"model":"m"}',
        source,
        actionId: 'act_1',
      })
    }

    // A slot the user narrowed: text typed, two states and four buckets off, two sources hidden.
    function narrowCalls(): CallLogSlot {
      diagnosticsHubStore.setSlot('calls', (slot) => ({
        ...slot,
        search: 'chat',
        states: ['in_flight'],
        hiddenSources: ['provider:p1', 'provider:p2'],
        buckets: ['2xx'],
        actionId: 'act_old',
        expandedId: 'call_other',
        focusId: 'call_earlier',
      }))
      return hub().slots.calls
    }

    it("adds a resident focus row's state, source and bucket at once, removing nothing", () => {
      beginCall('provider:p2')
      const id = beginCall('provider:p1')
      httpCallSink.completeCall(id, { status: 404, responseHeaders: {}, responseBody: '{}' })
      beginCall('provider:p2')
      narrowCalls()
      const logs = hub().slots.logs

      void diagnosticsHubStore.arrive({ tab: 'calls', actionId: 'act_1', focusEntryId: id }, db)

      expect(hub().activeTab).toBe('calls')
      expect(hub().arrival).toBeNull()
      expect(hub().slots.calls).toStrictEqual({
        search: 'chat',
        states: ['in_flight', 'completed'],
        hiddenSources: ['provider:p2'],
        buckets: ['2xx', '4xx'],
        actionId: 'act_1',
        expandedId: id,
        focusId: id,
      })
      expect(hub().slots.logs).toBe(logs)
    })

    it("adds a failed row's state and no bucket when it holds no status", () => {
      const id = beginCall('provider:p1')
      httpCallSink.failCall(id, new Error('socket hang up'))
      const before = narrowCalls()

      void diagnosticsHubStore.arrive({ tab: 'calls', actionId: 'act_1', focusEntryId: id }, db)

      const slot = hub().slots.calls
      expect(slot).toStrictEqual({
        ...before,
        states: ['in_flight', 'failed'],
        hiddenSources: ['provider:p2'],
        actionId: 'act_1',
        expandedId: id,
        focusId: id,
      })
      expect(slot.buckets).toBe(before.buckets)
    })

    it("adds a failed row's bucket when it holds a status", () => {
      const id = beginCall('provider:p1')
      httpCallSink.completeCall(id, { status: 503, responseHeaders: {}, responseBody: '{}' })
      httpCallSink.failCall(id, new Error('bad event stream'))
      narrowCalls()

      void diagnosticsHubStore.arrive({ tab: 'calls', actionId: 'act_1', focusEntryId: id }, db)

      expect(hub().slots.calls).toMatchObject({
        states: ['in_flight', 'failed'],
        buckets: ['2xx', '5xx'],
      })
    })

    it("keeps each selection that already holds the row's values as it was", () => {
      const id = beginCall('provider:p1')
      httpCallSink.completeCall(id, { status: 200, responseHeaders: {}, responseBody: '{}' })

      void diagnosticsHubStore.arrive({ tab: 'calls', actionId: 'act_1', focusEntryId: id }, db)

      const slot = hub().slots.calls
      expect(slot.focusId).toBe(id)
      expect(slot.states).toBe(CALL_LOG_SLOT_DEFAULTS.states)
      expect(slot.buckets).toBe(CALL_LOG_SLOT_DEFAULTS.buckets)
      expect(slot.hiddenSources).toBe(CALL_LOG_SLOT_DEFAULTS.hiddenSources)
    })

    it.each<[string, { focusEntryId?: string }]>([
      ['for a row that left the buffer', { focusEntryId: 'call_gone' }],
      ['with no focus row', {}],
    ])('sets the Turn tag alone, clearing an earlier focus, %s', (_, focus) => {
      beginCall('provider:p1')
      const before = narrowCalls()

      void diagnosticsHubStore.arrive({ tab: 'calls', actionId: 'act_1', ...focus }, db)

      expect(hub().activeTab).toBe('calls')
      expect(hub().slots.calls).toStrictEqual({ ...before, actionId: 'act_1', focusId: null })
    })
  })

  describe('into Logs', () => {
    function narrowLogs(): LogsSlot {
      diagnosticsHubStore.setSlot('logs', (slot) => ({
        ...slot,
        kind: 'retry',
        levels: ['error'],
        subsystems: ['pipeline'],
        actionId: 'act_old',
        expandedId: 'log_other',
        focusId: 'log_earlier',
      }))
      return hub().slots.logs
    }

    it("adds a resident focus row's level and subsystem at once, removing nothing", () => {
      logger.error('embedder.load_failed', {}, { actionId: 'act_1' })
      logger.warn('provider.retry_succeeded', { attempt: 2 }, { actionId: 'act_1' })
      logger.debug('memory.tick', {}, { actionId: 'act_1' })
      const { id } = getDiagnosticsSnapshot().logEntries[1]
      narrowLogs()
      const calls = hub().slots.calls

      void diagnosticsHubStore.arrive({ tab: 'logs', actionId: 'act_1', focusEntryId: id }, db)

      expect(hub().activeTab).toBe('logs')
      expect(hub().arrival).toBeNull()
      expect(hub().slots.logs).toStrictEqual({
        kind: 'retry',
        levels: ['error', 'warn'],
        subsystems: ['pipeline', 'provider'],
        actionId: 'act_1',
        expandedId: id,
        focusId: id,
      })
      expect(hub().slots.calls).toBe(calls)
    })

    it("keeps the levels and subsystems that already hold the row's as they were", () => {
      logger.debug('pipeline.run_aborted', {}, { actionId: 'act_1' })
      const [{ id }] = getDiagnosticsSnapshot().logEntries

      void diagnosticsHubStore.arrive({ tab: 'logs', actionId: 'act_1', focusEntryId: id }, db)

      const slot = hub().slots.logs
      expect(slot.focusId).toBe(id)
      expect(slot.levels).toBe(LOGS_SLOT_DEFAULTS.levels)
      expect(slot.subsystems).toBe(LOGS_SLOT_DEFAULTS.subsystems)
    })

    it.each<[string, { focusEntryId?: string }]>([
      ['for a row that left the buffer', { focusEntryId: 'log_gone' }],
      ['with no focus row', {}],
    ])('sets the Turn tag alone, clearing an earlier focus, %s', (_, focus) => {
      logger.warn('provider.retry_succeeded', {}, { actionId: 'act_1' })
      const before = narrowLogs()

      void diagnosticsHubStore.arrive({ tab: 'logs', actionId: 'act_1', ...focus }, db)

      expect(hub().activeTab).toBe('logs')
      expect(hub().slots.logs).toStrictEqual({ ...before, actionId: 'act_1', focusId: null })
    })
  })

  it.each(['calls', 'logs'] as const)(
    'closes the row an arrival into %s opened when a broad one replaces it before it lands',
    (tab) => {
      const row = { expandedId: 'row_1', focusId: 'row_1' }
      if (tab === 'calls') diagnosticsHubStore.setSlot('calls', (slot) => ({ ...slot, ...row }))
      else diagnosticsHubStore.setSlot('logs', (slot) => ({ ...slot, ...row }))

      void diagnosticsHubStore.arrive({ tab, actionId: 'act_2' }, db)

      expect(hub().slots[tab]).toMatchObject({ actionId: 'act_2', expandedId: null, focusId: null })
    },
  )

  it.each(['calls', 'logs'] as const)(
    'drops an arrival held for another tab and applies the %s one in one update',
    async (tab) => {
      await diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_1' }, db)
      expect(hub().arrival).not.toBeNull()
      const updates = recordUpdates()

      await diagnosticsHubStore.arrive({ tab, actionId: 'act_2' }, db)

      expect(updates).toHaveLength(1)
      expect(updates[0]).toMatchObject({
        activeTab: tab,
        arrival: null,
        slots: { [tab]: { actionId: 'act_2' } },
      })
    },
  )

  describe('into the delta log', () => {
    it('holds the arrival with its fields in one update, leaving the selection alone', async () => {
      await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
      const before = selection()
      const updates = recordUpdates()

      // Another story's branch, which an inspector's or a probe's arrival would move to.
      void diagnosticsHubStore.arrive(
        { tab: 'deltas', actionId: 'act_1', focusBranchId: 'br_b2', focusDeltaId: 'd_1' },
        db,
      )

      expect(hub().activeTab).toBe('deltas')
      expect(hub().arrival).toStrictEqual({
        tab: 'deltas',
        actionId: 'act_1',
        focusBranchId: 'br_b2',
        focusDeltaId: 'd_1',
      })
      expect(selection()).toBe(before)
      expect(updates).toHaveLength(1)
    })

    it('holds a broad arrival', async () => {
      await diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_1' }, db)

      expect(hub().arrival).toStrictEqual({ tab: 'deltas', actionId: 'act_1' })
    })
  })

  describe('a held arrival', () => {
    let held: HubState['arrival']

    beforeEach(async () => {
      await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
      await diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_1' }, db)
      held = hub().arrival
      expect(held).toStrictEqual({ tab: 'deltas', actionId: 'act_1' })
    })

    it('is cleared by consumeArrival given it, which leaves the tab and the selection', () => {
      const before = hub()

      diagnosticsHubStore.consumeArrival(heldArrival())

      expect(hub()).toStrictEqual({ ...before, arrival: null })
    })

    it('is kept by consumeArrival given an older one, though the two read alike', async () => {
      const older = heldArrival()
      await diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_1' }, db)
      const newer = heldArrival()
      expect(newer).toStrictEqual(older)
      expect(newer).not.toBe(older)
      const before = hub()

      diagnosticsHubStore.consumeArrival(older)

      expect(hub()).toBe(before)
      expect(hub().arrival).toBe(newer)
    })

    it('changes nothing when consumed a second time, with none held', () => {
      const consumed = heldArrival()
      diagnosticsHubStore.consumeArrival(consumed)
      const before = hub()

      diagnosticsHubStore.consumeArrival(consumed)

      expect(hub()).toBe(before)
    })

    it('is kept by openTab to its own tab and dropped by another, advancing nothing', () => {
      const seq = currentSelectionSeq()

      diagnosticsHubStore.openTab('deltas')
      expect(hub().arrival).toBe(held)

      diagnosticsHubStore.openTab('logs')
      expect(hub().arrival).toBeNull()
      expect(currentSelectionSeq()).toBe(seq)
    })

    it('is kept by refreshSelection, before and after its read lands', async () => {
      const before = selection()

      const pending = diagnosticsHubStore.refreshSelection(db)
      expect(hub().arrival).toBe(held)
      await pending

      expect(selection()).not.toBe(before)
      expect(hub().arrival).toBe(held)
    })

    it('is kept by refreshSelection when the selected branch is gone', async () => {
      diagnosticsHubStore.pickBranch('br_fork')
      await diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_2' }, db)
      const arrival = hub().arrival
      expect(arrival).toStrictEqual({ tab: 'deltas', actionId: 'act_2' })
      await db.delete(branches).where(eq(branches.id, 'br_fork'))

      await diagnosticsHubStore.refreshSelection(db)

      expect(shape(selection())).toStrictEqual(ready('s1', 'br_main', ['br_main']))
      expect(hub().arrival).toBe(arrival)
    })

    it('is kept by refreshSelection when the selected story is gone', async () => {
      await db.delete(branches).where(eq(branches.storyId, 's1'))
      await db.delete(stories).where(eq(stories.id, 's1'))

      await diagnosticsHubStore.refreshSelection(db)

      expect(selection()).toStrictEqual({ status: 'none' })
      expect(hub().arrival).toBe(held)
    })

    it('is kept by refreshSelection when its read fails', async () => {
      const before = selection()
      const warn = vi.spyOn(logger, 'warn')
      failStoryBranches()

      await diagnosticsHubStore.refreshSelection(db)

      expect(warn).toHaveBeenCalledExactlyOnceWith('app.hub_selection_read_failed', {
        step: 'refresh',
        storyId: 's1',
        branchId: 'br_main',
        error: 'disk gone',
      })
      expect(selection()).toBe(before)
      expect(hub().arrival).toBe(held)
    })

    it.each<[string, (db: TestDb) => Promise<void> | void]>([
      [
        'a branch param in place',
        (db) => diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db),
      ],
      [
        "a branch param on another story's branch",
        (db) => diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_b2' }, db),
      ],
      [
        'a story param in place',
        (db) => diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's1' }, db),
      ],
      [
        'a story param on another story',
        (db) => diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's2' }, db),
      ],
      ['a pick of the ready story', (db) => diagnosticsHubStore.pickStory('s1', db)],
      ['a pick of another story', (db) => diagnosticsHubStore.pickStory('s2', db)],
      ['pickBranch', () => diagnosticsHubStore.pickBranch('br_fork')],
    ])('is dropped at once by %s', async (_, change) => {
      const pending = change(db)
      expect(hub().arrival).toBeNull()

      await pending
      expect(hub().arrival).toBeNull()
    })
  })

  describe('into the inspector', () => {
    beforeEach(async () => {
      await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    })

    it("moves to another story's branch through resolving, then ready, in one update each", async () => {
      captureRun('act_before', 'br_fork')
      captureRun('act_run', 'br_b2')
      captureRun('act_after', 'br_fork')
      const updates = recordUpdates()

      const pending = diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_run' }, db)

      expect(hub().activeTab).toBe('turns')
      expect(selection()).toStrictEqual({ status: 'resolving', storyId: null, branchId: 'br_b2' })
      expect(hub().arrival).toStrictEqual({
        tab: 'turns',
        actionId: 'act_run',
        targetBranchId: 'br_b2',
        resolution: 'resolving',
      })
      expect(updates).toHaveLength(1)

      await pending

      expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
      expect(hub().arrival).toStrictEqual({
        tab: 'turns',
        actionId: 'act_run',
        targetBranchId: 'br_b2',
        resolution: 'ready',
      })
      expect(updates).toHaveLength(2)
    })

    it('moves in place to a branch of the ready story, in one update and with no read', () => {
      captureRun('act_run', 'br_fork')
      const before = selection()
      const reads = spiedReads()
      const seq = currentSelectionSeq()
      const updates = recordUpdates()

      void diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_run' }, db)

      expect(hub().activeTab).toBe('turns')
      expect(selection()).toStrictEqual({ ...before, branchId: 'br_fork' })
      expect(hub().arrival).toStrictEqual({
        tab: 'turns',
        actionId: 'act_run',
        targetBranchId: 'br_fork',
        resolution: 'ready',
      })
      expect(updates).toHaveLength(1)
      expect(currentSelectionSeq()).toBe(seq + 1)
      expect(reads.readStoryBranches).not.toHaveBeenCalled()
      expect(reads.readStoryCurrentBranchId).not.toHaveBeenCalled()
      expect(reads.readBranchStoryId).not.toHaveBeenCalled()
    })

    it("takes the open branch's story from the open story, with no readBranchStoryId", async () => {
      openStory('s2', 'br_b2')
      captureRun('act_run', 'br_b2')
      const reads = spiedReads()

      await diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_run' }, db)

      expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
      expect(hub().arrival).toMatchObject({ resolution: 'ready' })
      expect(reads.readBranchStoryId).not.toHaveBeenCalled()
    })

    it('gives aged-out and leaves the selection alone with no resident capture', async () => {
      captureRun('act_other', 'br_b2')
      const before = selection()
      const updates = recordUpdates()

      await diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_gone' }, db)

      expect(hub().activeTab).toBe('turns')
      expect(selection()).toBe(before)
      expect(hub().arrival).toStrictEqual({
        tab: 'turns',
        actionId: 'act_gone',
        targetBranchId: null,
        resolution: 'aged-out',
      })
      expect(updates).toHaveLength(1)
    })

    it('restores the earlier selection and gives aged-out for a branch whose story is gone', async () => {
      captureRun('act_run', 'br_gone')
      const before = selection()
      const warn = vi.spyOn(logger, 'warn')
      const updates = recordUpdates()

      const pending = diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_run' }, db)
      expect(selection().status).toBe('resolving')
      await pending

      expect(selection()).toBe(before)
      expect(hub().arrival).toStrictEqual({
        tab: 'turns',
        actionId: 'act_run',
        targetBranchId: 'br_gone',
        resolution: 'aged-out',
      })
      expect(updates).toHaveLength(2)
      expect(warn).toHaveBeenCalledExactlyOnceWith('app.hub_selection_not_found', {
        step: 'arrival',
        branchId: 'br_gone',
      })
    })

    it("restores the earlier selection and gives aged-out for a branch its story's rows lack", async () => {
      openStory('s2', 'br_ghost')
      captureRun('act_run', 'br_ghost')
      const before = selection()

      const pending = diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_run' }, db)
      expect(selection().status).toBe('resolving')
      await pending

      expect(selection()).toBe(before)
      expect(hub().arrival).toStrictEqual({
        tab: 'turns',
        actionId: 'act_run',
        targetBranchId: 'br_ghost',
        resolution: 'aged-out',
      })
    })

    it('restores, gives aged-out and warns when the story read throws', async () => {
      captureRun('act_run', 'br_b2')
      const before = selection()
      const warn = vi.spyOn(logger, 'warn')
      diagnosticsHubStore.__setReads({
        ...REAL_HUB_READS,
        readBranchStoryId: () => Promise.reject(new Error('disk gone')),
      })
      const updates = recordUpdates()

      await expect(
        diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_run' }, db),
      ).resolves.toBeUndefined()

      expect(selection()).toBe(before)
      expect(hub().arrival).toStrictEqual({
        tab: 'turns',
        actionId: 'act_run',
        targetBranchId: 'br_b2',
        resolution: 'aged-out',
      })
      expect(updates).toHaveLength(2)
      expect(warn).toHaveBeenCalledExactlyOnceWith('app.hub_selection_read_failed', {
        step: 'arrival',
        branchId: 'br_b2',
        error: 'disk gone',
      })
    })

    it.each<[string, { actionId?: undefined }]>([
      ['with no actionId', {}],
      ['with an undefined one', { actionId: undefined }],
    ])("targets a user edit's focusBranchId, %s", async (_, run) => {
      await diagnosticsHubStore.arrive(
        { tab: 'turns', ...run, focusBranchId: 'br_b2', focusDeltaId: 'd_1' },
        db,
      )

      expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
      expect(hub().arrival).toStrictEqual({
        tab: 'turns',
        ...run,
        focusBranchId: 'br_b2',
        focusDeltaId: 'd_1',
        targetBranchId: 'br_b2',
        resolution: 'ready',
      })
    })

    it("drops a param's read that lands after it", async () => {
      captureRun('act_run', 'br_fork')
      const held = holdRead('readBranchStoryId', 'br_b2')
      const first = diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_b2' }, db)
      await diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_run' }, db)
      const settled = hub()
      expect(shape(settled.selection)).toStrictEqual(ready('s1', 'br_fork', ['br_main', 'br_fork']))
      expect(settled.arrival).toMatchObject({ resolution: 'ready' })

      held.resolve()
      await first

      expect(hub()).toBe(settled)
    })
  })

  describe('a held inspector arrival, its read held open', () => {
    let held: ReturnType<typeof holdRead>
    let move: Promise<void>

    beforeEach(async () => {
      await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
      captureRun('act_run', 'br_b2')
      held = holdRead('readBranchStoryId', 'br_b2')
      move = diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_run' }, db)
      expect(selection().status).toBe('resolving')
      expect(hub().arrival).toMatchObject({ resolution: 'resolving' })
    })

    it('stays held through openTab to the inspector, and lands ready', async () => {
      diagnosticsHubStore.openTab('turns')

      held.resolve()
      await move

      expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
      expect(hub().arrival).toMatchObject({ resolution: 'ready' })
    })

    it('is dropped by openTab to another tab, and the move still ends ready', async () => {
      const seq = currentSelectionSeq()

      diagnosticsHubStore.openTab('calls')
      expect(hub().arrival).toBeNull()
      expect(currentSelectionSeq()).toBe(seq)

      held.resolve()
      await move

      expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
      expect(hub().arrival).toBeNull()
    })

    it('is dropped by openTab, and a failed read then restores the earlier selection', async () => {
      diagnosticsHubStore.openTab('calls')

      held.reject(new Error('disk gone'))
      await move

      expect(shape(selection())).toStrictEqual(ready('s1', 'br_main', ['br_main', 'br_fork']))
      expect(hub().arrival).toBeNull()
    })

    it.each<[string, HubArrival, HubState['arrival']]>([
      ['Call log', { tab: 'calls', actionId: 'act_run' }, null],
      ['Logs', { tab: 'logs', actionId: 'act_run' }, null],
      [
        'the delta log',
        { tab: 'deltas', actionId: 'act_run' },
        { tab: 'deltas', actionId: 'act_run' },
      ],
      [
        'the inspector for an aged-out run',
        { tab: 'turns', actionId: 'act_gone' },
        { tab: 'turns', actionId: 'act_gone', targetBranchId: null, resolution: 'aged-out' },
      ],
    ])(
      'gives way to a newer arrival into %s, which the move leaves as it is while ending ready',
      async (_, newer, arrival) => {
        await diagnosticsHubStore.arrive(newer, db)
        expect(hub().arrival).toStrictEqual(arrival)
        expect(selection().status).toBe('resolving')

        held.resolve()
        await move

        expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
        expect(hub().activeTab).toBe(newer.tab)
        expect(hub().arrival).toStrictEqual(arrival)
      },
    )

    it('is dropped by a manual pick, and the selection ends on the pick', async () => {
      await diagnosticsHubStore.pickStory('s1', db)
      expect(hub().arrival).toBeNull()
      const picked = selection()

      held.resolve()
      await move

      expect(selection()).toBe(picked)
      expect(shape(picked)).toStrictEqual(ready('s1', 'br_main', ['br_main', 'br_fork']))
      expect(hub().arrival).toBeNull()
    })

    it("is dropped by a route param, and the selection ends on the param's", async () => {
      await diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's1' }, db)
      expect(hub().arrival).toBeNull()
      const settled = selection()

      held.resolve()
      await move

      expect(selection()).toBe(settled)
      expect(shape(settled)).toStrictEqual(ready('s1', 'br_main', ['br_main', 'br_fork']))
      expect(hub().arrival).toBeNull()
    })

    it('is dropped by reset(), and the selection ends at none', async () => {
      diagnosticsHubStore.reset()

      held.resolve()
      await move

      expect(hub()).toStrictEqual(HUB_INITIAL_STATE)
    })

    it("is superseded by a newer inspector arrival, which the older read doesn't touch", async () => {
      captureRun('act_next', 'br_fork')
      await diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_next' }, db)
      const settled = hub()

      held.resolve()
      await move

      expect(hub()).toBe(settled)
      expect(shape(settled.selection)).toStrictEqual(ready('s1', 'br_fork', ['br_main', 'br_fork']))
      expect(settled.arrival).toStrictEqual({
        tab: 'turns',
        actionId: 'act_next',
        targetBranchId: 'br_fork',
        resolution: 'ready',
      })
    })
  })
})

describe("the probe's open capture, as the selection moves", () => {
  const OPEN: ProbeOpen = {
    kind: 'capture',
    branchId: 'br_main',
    captureId: 'pc_1',
    entryNumber: 46,
    simulate: null,
  }
  const S1_BRANCHES = ['br_main', 'br_fork']

  let db: TestDb

  beforeEach(async () => {
    db = await seedStories()
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    // `br_main` is also s1's current branch, which a pick of s2 and back lands on.
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
    diagnosticsHubStore.setSlot('probe', (slot) =>
      withCaptureOpen({ ...slot, filter: 'failed', sort: 'size' }, CAPTURE),
    )
  })

  afterEach(() => {
    __resetDiagnosticsGate()
    clearBuffers()
  })

  /** The filter and the sort outlive every change. */
  function expectProbe(open: ProbeOpen | null): void {
    expect(hub().slots.probe).toStrictEqual({
      filter: 'failed',
      sort: 'size',
      open,
      view: { section: 'selected', rowFilter: 'all', expanded: [] },
    })
  }

  it.each<[string, (db: TestDb) => Promise<void> | void, object]>([
    [
      'a pick of another branch',
      () => diagnosticsHubStore.pickBranch('br_fork'),
      ready('s1', 'br_fork', S1_BRANCHES),
    ],
    [
      'a pick of another story',
      (db) => diagnosticsHubStore.pickStory('s2', db),
      ready('s2', 'br_b2', ['br_b2']),
    ],
    [
      'a branch param',
      (db) => diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db),
      ready('s1', 'br_fork', S1_BRANCHES),
    ],
    [
      'a refresh once its story is deleted',
      async (db) => {
        await db.delete(branches).where(eq(branches.storyId, 's1'))
        await db.delete(stories).where(eq(stories.id, 's1'))
        await diagnosticsHubStore.refreshSelection(db)
      },
      { status: 'none' },
    ],
    [
      "an inspector arrival at another branch's run",
      (db) => {
        captureRun('act_run', 'br_fork')
        return diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_run' }, db)
      },
      ready('s1', 'br_fork', S1_BRANCHES),
    ],
    // Ready on the lost branch first, then back: the one case that ends where it began.
    [
      'a param naming a branch deleted since',
      async (db) => {
        await db.delete(branches).where(eq(branches.id, 'br_fork'))
        await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_fork' }, db)
      },
      ready('s1', 'br_main', ['br_main']),
    ],
  ])('is closed by %s', async (_, change, settled) => {
    await change(db)

    expect(shape(selection())).toStrictEqual(settled)
    expectProbe(null)
  })

  it('stays closed once its branch is picked again', () => {
    diagnosticsHubStore.pickBranch('br_fork')
    diagnosticsHubStore.pickBranch('br_main')
    expect(selection()).toMatchObject({ status: 'ready', branchId: 'br_main' })
    expectProbe(null)
  })

  it.each<[string, (db: TestDb) => Promise<void>]>([
    [
      'a param naming a branch in no story',
      (db) => diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_gone' }, db),
    ],
    [
      'a param naming a story that is not there',
      (db) => diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's_gone' }, db),
    ],
    [
      'a param naming its own story',
      (db) => diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's1' }, db),
    ],
    ['a refresh that keeps its branch', (db) => diagnosticsHubStore.refreshSelection(db)],
    [
      "an inspector arrival at its own branch's run",
      (db) => {
        captureRun('act_run', 'br_main')
        return diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_run' }, db)
      },
    ],
    [
      'a pick of another story and back before its first read lands',
      async (db) => {
        const held = holdRead('readStoryCurrentBranchId', 's2')
        const away = diagnosticsHubStore.pickStory('s2', db)
        await held.reached
        await diagnosticsHubStore.pickStory('s1', db)
        held.resolve()
        await away
      },
    ],
  ])('is kept by %s', async (_, change) => {
    await change(db)

    expect(selection()).toMatchObject({ status: 'ready', storyId: 's1', branchId: 'br_main' })
    expectProbe(OPEN)
  })
})

/** A press on reply #47 of the fork, whose turn was taken on `br_main` before the fork. */
const PRESS = {
  tab: 'probe',
  branchId: 'br_fork',
  entryId: 'entry_47',
  entryNumber: 47,
} as const satisfies HubArrival

/** What its lookup finds: the parent's capture, numbered by its own user action. */
const ON_PARENT = {
  kind: 'capture',
  branchId: 'br_main',
  captureId: 'pc_1',
  entryNumber: 46,
} as const satisfies ProbeLanding

const NOTHING_FOUND = {
  kind: 'missing',
  branchId: 'br_fork',
  entryId: 'entry_47',
  entryNumber: 47,
  unanswered: false,
} as const satisfies ProbeLanding

function heldProbeArrival() {
  const arrival = heldArrival()
  if (arrival.tab !== 'probe') throw new Error(`the arrival held is for ${arrival.tab}`)
  return arrival
}

describe('a probe arrival', () => {
  const S1_BRANCHES = ['br_main', 'br_fork']

  let db: TestDb

  beforeEach(async () => {
    db = await seedStories()
    await diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, db)
  })

  /** Presses on the fork's reply, and gives the arrival then held. */
  function press() {
    void diagnosticsHubStore.arrive(PRESS, db)
    return heldProbeArrival()
  }

  const openNow = () => hub().slots.probe.open

  function expectOnParent(branchIds: readonly string[]): void {
    expect(shape(selection())).toStrictEqual(ready('s1', 'br_main', branchIds))
    expect(openNow()).toStrictEqual({ ...ON_PARENT, simulate: null })
    expect(hub().arrival).toBeNull()
  }

  // A hub that gains the focus on a ready selection re-reads it, and writes its branch back.
  describe("landing over a hub's refresh", () => {
    it('keeps the capture open on its branch when the refresh lands last', async () => {
      const arrival = press()
      const held = holdRead('readStoryBranches', 's1')
      const refresh = diagnosticsHubStore.refreshSelection(db)
      await held.reached
      // Only the refresh stays held: the landing reads too.
      diagnosticsHubStore.__setReads()

      await diagnosticsHubStore.landProbeArrival(arrival, ON_PARENT, db)
      held.resolve()
      await refresh

      expectOnParent(S1_BRANCHES)
    })

    it('ends the same when the refresh lands first', async () => {
      const arrival = press()
      const held = holdRead('readStoryBranches', 's1')
      const refresh = diagnosticsHubStore.refreshSelection(db)
      await held.reached
      diagnosticsHubStore.__setReads()
      held.resolve()
      await refresh
      expect(selection()).toMatchObject({ status: 'ready', branchId: 'br_fork' })
      expect(hub().arrival).toBe(arrival)

      await diagnosticsHubStore.landProbeArrival(arrival, ON_PARENT, db)

      expectOnParent(S1_BRANCHES)
    })

    // The refresh the landing supersedes would have brought it.
    it("re-reads the story's branches, so a fork made since is among them", async () => {
      const arrival = press()
      await forkSince(db)

      await diagnosticsHubStore.landProbeArrival(arrival, ON_PARENT, db)

      expectOnParent([...S1_BRANCHES, 'br_new'])
    })
  })

  describe('landing for the arrival it was made for alone', () => {
    it("changes nothing once a second press replaced it, and the second's lands", async () => {
      const first = press()
      const second = press()
      // The same entry twice: only the object tells them apart.
      expect(second).toStrictEqual(first)
      expect(second).not.toBe(first)
      const before = hub()

      await diagnosticsHubStore.landProbeArrival(first, { ...ON_PARENT, captureId: 'pc_old' }, db)
      expect(hub()).toBe(before)

      await diagnosticsHubStore.landProbeArrival(second, ON_PARENT, db)
      expectOnParent(S1_BRANCHES)
    })

    it.each<[string, (db: TestDb) => Promise<void> | void]>([
      ['a pick of a branch', () => diagnosticsHubStore.pickBranch('br_main')],
      ['a pick of a story', (db) => diagnosticsHubStore.pickStory('s2', db)],
      [
        'a param',
        (db) => diagnosticsHubStore.selectFromParam({ kind: 'story', storyId: 's1' }, db),
      ],
      ['openTab to another tab', () => diagnosticsHubStore.openTab('calls')],
      ['reset()', () => diagnosticsHubStore.reset()],
    ])('has no effect after %s', async (_, change) => {
      const arrival = press()
      await change(db)
      const settled = hub()
      const seq = currentSelectionSeq()

      await diagnosticsHubStore.landProbeArrival(arrival, ON_PARENT, db)

      expect(hub()).toBe(settled)
      // Nor does it drop a read some later change has out.
      expect(currentSelectionSeq()).toBe(seq)
    })
  })

  describe('moving to the branch it names', () => {
    it('moves in place within the ready story, in one update and with no read', () => {
      const before = selection()
      const reads = spiedReads()
      const seq = currentSelectionSeq()
      const updates = recordUpdates()

      void diagnosticsHubStore.arrive(PRESS, db)

      expect(hub().activeTab).toBe('probe')
      expect(selection()).toStrictEqual({ ...before, branchId: 'br_fork' })
      expect(hub().arrival).toStrictEqual({ ...PRESS, resolution: 'ready' })
      expect(updates).toHaveLength(1)
      expect(currentSelectionSeq()).toBe(seq + 1)
      expect(reads.readStoryBranches).not.toHaveBeenCalled()
      expect(reads.readBranchStoryId).not.toHaveBeenCalled()
    })

    it("moves to another story's branch through resolving, then ready, in one update each", async () => {
      const elsewhere = { ...PRESS, branchId: 'br_b2' }
      const updates = recordUpdates()

      const pending = diagnosticsHubStore.arrive(elsewhere, db)

      expect(hub().activeTab).toBe('probe')
      expect(selection()).toStrictEqual({ status: 'resolving', storyId: null, branchId: 'br_b2' })
      expect(hub().arrival).toStrictEqual({ ...elsewhere, resolution: 'resolving' })
      expect(updates).toHaveLength(1)

      await pending

      expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
      expect(hub().arrival).toStrictEqual({ ...elsewhere, resolution: 'ready' })
      expect(updates).toHaveLength(2)
    })

    // A hub left before its first body mounts consumes it here.
    it('stays gone when consumed while resolving, and the move still ends ready', async () => {
      const pending = diagnosticsHubStore.arrive({ ...PRESS, branchId: 'br_b2' }, db)
      diagnosticsHubStore.consumeArrival(heldProbeArrival())

      await pending

      expect(shape(selection())).toStrictEqual(ready('s2', 'br_b2', ['br_b2']))
      expect(hub().arrival).toBeNull()
    })

    // In place nothing else would: the old capture's branch is the one selected.
    it('clears a capture left open on that very branch, in the same update', () => {
      diagnosticsHubStore.setSlot('probe', () => USED_PROBE)
      const updates = recordUpdates()

      void diagnosticsHubStore.arrive({ ...PRESS, branchId: 'br_main' }, db)

      expect(updates).toHaveLength(1)
      expect(hub().slots.probe).toStrictEqual({ ...USED_PROBE, open: null })
    })

    it.each<[string, HubReads['readBranchStoryId'], string, object]>([
      [
        "can't be read",
        () => Promise.reject(new Error('disk gone')),
        'app.hub_selection_read_failed',
        { step: 'arrival', branchId: 'br_b2', error: 'disk gone' },
      ],
      [
        'is gone',
        () => Promise.resolve(null),
        'app.hub_selection_not_found',
        { step: 'arrival', branchId: 'br_b2' },
      ],
    ])(
      'goes back to the earlier pick, on its list and with nothing held, when the story %s',
      async (_, readBranchStoryId, kind, fields) => {
        diagnosticsHubStore.setSlot('probe', () => USED_PROBE)
        const before = selection()
        const warn = vi.spyOn(logger, 'warn')
        diagnosticsHubStore.__setReads({ ...REAL_HUB_READS, readBranchStoryId })

        const pending = diagnosticsHubStore.arrive({ ...PRESS, branchId: 'br_b2' }, db)
        expect(selection().status).toBe('resolving')
        expect(openNow()).toBeNull()
        await pending

        expect(selection()).toBe(before)
        expect(hub().slots.probe).toStrictEqual({ ...USED_PROBE, open: null })
        expect(hub().arrival).toBeNull()
        expect(warn).toHaveBeenCalledExactlyOnceWith(kind, fields)
      },
    )
  })

  describe('landing what the lookup found', () => {
    it('moves, opens the capture on the default view and lets go of the arrival at once', async () => {
      const arrival = press()
      diagnosticsHubStore.setSlot('probe', () => ({ ...USED_PROBE, open: null }))
      const updates = recordUpdates()

      const pending = diagnosticsHubStore.landProbeArrival(arrival, ON_PARENT, db)

      expect(updates).toHaveLength(1)
      expectOnParent(S1_BRANCHES)
      expect(hub().slots.probe).toStrictEqual({
        ...USED_PROBE,
        open: { ...ON_PARENT, simulate: null },
        view: PROBE_VIEW_DEFAULTS,
      })

      await pending

      expect(updates).toHaveLength(2)
      expectOnParent(S1_BRANCHES)
    })

    it("says a turn has none on the entry's own branch, by the pressed number", async () => {
      const arrival = press()

      await diagnosticsHubStore.landProbeArrival(arrival, NOTHING_FOUND, db)

      expect(shape(selection())).toStrictEqual(ready('s1', 'br_fork', S1_BRANCHES))
      expect(openNow()).toStrictEqual(NOTHING_FOUND)
      expect(hub().arrival).toBeNull()
    })

    it('only lets go of the arrival once the selected story is gone', async () => {
      const arrival = press()
      await db.delete(branches).where(eq(branches.storyId, 's1'))
      await db.delete(stories).where(eq(stories.id, 's1'))
      await diagnosticsHubStore.refreshSelection(db)
      const before = hub()
      expect(before.selection).toStrictEqual({ status: 'none' })
      expect(before.arrival).toBe(arrival)

      await diagnosticsHubStore.landProbeArrival(arrival, ON_PARENT, db)

      expect(hub()).toStrictEqual({ ...before, arrival: null })
    })

    it("ends on a branch that exists, on its list, when the capture's own is gone", async () => {
      const arrival = press()
      await db.delete(branches).where(eq(branches.id, 'br_fork'))

      await expect(
        diagnosticsHubStore.landProbeArrival(arrival, { ...ON_PARENT, branchId: 'br_fork' }, db),
      ).resolves.toBeUndefined()

      expect(shape(selection())).toStrictEqual(ready('s1', 'br_main', ['br_main']))
      expect(openNow()).toBeNull()
      expect(hub().arrival).toBeNull()
    })

    it('opens a capture on a branch the list held lacks', async () => {
      const arrival = press()
      await forkSince(db)
      const onNew = { ...ON_PARENT, branchId: 'br_new' }

      await diagnosticsHubStore.landProbeArrival(arrival, onNew, db)

      expect(shape(selection())).toStrictEqual(ready('s1', 'br_new', [...S1_BRANCHES, 'br_new']))
      expect(openNow()).toStrictEqual({ ...onNew, simulate: null })
    })

    it('keeps the landing when its re-read fails, and says so', async () => {
      const arrival = press()
      const warn = vi.spyOn(logger, 'warn')
      failStoryBranches()

      await diagnosticsHubStore.landProbeArrival(arrival, ON_PARENT, db)

      expectOnParent(S1_BRANCHES)
      expect(warn).toHaveBeenCalledExactlyOnceWith('app.hub_selection_read_failed', {
        step: 'arrival',
        storyId: 's1',
        branchId: 'br_main',
        error: 'disk gone',
      })
    })
  })

  describe('failing its lookup', () => {
    // Opened after the press, which clears whatever stood before it.
    it.each<[string, (slot: ProbeSlot) => ProbeSlot]>([
      ['a capture', (slot) => withCaptureOpen(slot, { ...CAPTURE, branchId: 'br_fork' })],
      ['an older turn with none', (slot) => withNoCapture(slot, NOTHING_FOUND)],
    ])('shows the list in place of %s, and lets go of the arrival, at once', (_, leaveOpen) => {
      const arrival = press()
      diagnosticsHubStore.setSlot('probe', leaveOpen)
      expect(openNow()).not.toBeNull()
      const updates = recordUpdates()

      diagnosticsHubStore.failProbeArrival(arrival)

      expect(updates).toHaveLength(1)
      expect(openNow()).toBeNull()
      expect(hub().arrival).toBeNull()
      expect(selection()).toMatchObject({ status: 'ready', branchId: 'br_fork' })
    })

    it('changes nothing once a second press replaced it', () => {
      const first = press()
      press()
      diagnosticsHubStore.setSlot('probe', (slot) => withNoCapture(slot, NOTHING_FOUND))
      const before = hub()

      diagnosticsHubStore.failProbeArrival(first)

      expect(hub()).toBe(before)
    })
  })
})
