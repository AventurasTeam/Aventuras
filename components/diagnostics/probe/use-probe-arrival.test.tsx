// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { createQueryClient } from '@/lib/cache'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import { CAPTURE_VERSION } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import type { CaptureRef } from '@/lib/probe'
import {
  diagnosticsHubStore,
  withCaptureOpen,
  withNoCapture,
  type HubState,
  type ProbeOpenCapture,
  type ProbeOpenMissing,
  type ProbeSlot,
} from '@/lib/stores'

import { lightCaptureRow } from './fixtures/light-capture'
import { probeBack } from './probe-back'
import { ProbeTab } from './probe-tab'
import { __setProbeReads, type ProbeReads } from './reads'
import { __setDeltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'

// Stubbed: the chrome ships JSX or Flow the unit bundler can't load, and what is under test is
// what an arrival does to the tab around it.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  View: ({ children, className }: { children?: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children?: ReactNode }) => <output>{children}</output>,
}))
vi.mock('./use-standing-replies', () => ({ useStandingRefresh: () => {} }))
vi.mock('./probe-list-pane', () => ({
  ProbeListPane: () => <p data-testid="list">the list</p>,
}))
vi.mock('./no-capture', () => ({
  NoCapture: ({ missing }: { missing: ProbeOpenMissing }) => (
    <p data-testid="missing">{missing.entryId}</p>
  ),
}))
// The state of the real read; `opened-capture.test.tsx` pins the words of each.
vi.mock('./opened-capture', async () => {
  const { useOpenedCapture } = await import('./use-opened-capture')
  return {
    OpenedCapture: ({ open }: { open: ProbeOpenCapture }) => {
      const read = useOpenedCapture(open)
      return <p data-testid="opened">{read.status}</p>
    },
  }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const branch = (id: string, storyId: string, createdAt: number) => ({
  id,
  storyId,
  name: id,
  parentBranchId: null,
  forkEntryId: null,
  createdAt,
})
const FIXTURE: HubStoryFixture = {
  stories: [
    { id: 'story_tower', currentBranchId: 'br_fork' },
    { id: 'story_harbor', currentBranchId: 'br_harbor' },
  ],
  branches: [
    branch('br_main', 'story_tower', 1),
    branch('br_fork', 'story_tower', 2),
    branch('br_harbor', 'story_harbor', 3),
  ],
}

const entry = (
  position: number,
  kind: TurnBoundary['kind'],
  createActionId: string,
): TurnBoundary => ({
  entryId: `entry_${position}`,
  position,
  kind,
  createPosition: position,
  createActionId,
})
/** The fork's rows: #46 and its reply came with the fork, #48 and #49 were taken on it. */
const ROWS = [
  entry(46, 'user_action', 'act_run46'),
  entry(47, 'ai_reply', 'act_run46'),
  entry(48, 'user_action', 'act_run48'),
  entry(49, 'ai_reply', 'act_run48'),
]
/** What each press finds: #47's capture stayed on the branch that took it. */
const OF_47: CaptureRef = { branchId: 'br_main', id: 'pc_46', targetEntryId: 'entry_46' }
const OF_49: CaptureRef = { branchId: 'br_fork', id: 'pc_48', targetEntryId: 'entry_48' }

const GARBAGE = new Uint8Array([1, 2, 3])
const OLDER_SUMMARY = JSON.stringify({ capture_version: CAPTURE_VERSION - 1 })

const logReads = createDeltaLogStoryReads([], {}, { br_fork: ROWS }).reads
const turnAt = vi.fn<DeltaLogReads['turnAt']>()
const byAction = vi.fn<ProbeReads['byAction']>()
const latestForEntry = vi.fn<ProbeReads['latestForEntry']>()
const capture = vi.fn<ProbeReads['capture']>()
let reads = createHubStoryReads(FIXTURE)

beforeEach(async () => {
  turnAt.mockReset().mockImplementation(logReads.turnAt)
  byAction
    .mockReset()
    .mockImplementation(async (_storyId, actionId) => (actionId === 'act_run46' ? OF_47 : OF_49))
  latestForEntry.mockReset().mockResolvedValue(null)
  capture.mockReset().mockImplementation(async (branchId, id) => lightCaptureRow({ id, branchId }))
  __setDeltaLogReads({ turnAt, entryPosition: logReads.entryPosition })
  __setProbeReads({ byAction, latestForEntry, capture, exists: async () => true })
  reads = createHubStoryReads(FIXTURE)
  diagnosticsHubStore.__setReads(reads)
  await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  __setProbeReads()
  __setDeltaLogReads()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
})

const hub = () => diagnosticsHubStore.getHub()
const held = () => hub().arrival
const open = () => hub().slots.probe.open
const landed = () => waitFor(() => expect(held()).toBeNull())

/** A press on the entry in the reader, which names the entry's branch. */
const press = (entryNumber: number, branchId = 'br_fork') =>
  act(() =>
    diagnosticsHubStore.arrive(
      { tab: 'probe', branchId, entryId: `entry_${entryNumber}`, entryNumber },
      HUB_STORY_DB,
    ),
  )

/** Keeps the next lookup out until it is told what it finds. */
function holdLookup() {
  const found = Promise.withResolvers<CaptureRef | null>()
  byAction.mockReturnValueOnce(found.promise)
  return found
}

/** A hub's probe tab under a route of its own. */
function renderTab(navigation = stubNavigation(true)) {
  return render(
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
      <QueryClientProvider client={createQueryClient()}>
        <ProbeTab />
      </QueryClientProvider>
    </NavigationContext.Provider>,
  )
}

/** Whether a mounted tab draws its list, and the state of the capture it draws instead. */
function pane({ container }: { container: HTMLElement }) {
  const classes = container.querySelector('[data-testid="list"]')?.parentElement?.classList
  return {
    list: classes !== undefined && !classes.contains('hidden') && !classes.contains('invisible'),
    opened: container.querySelector('[data-testid="opened"]')?.textContent ?? null,
  }
}

/** Every state the hub takes from here on, one for each write. */
function recordWrites(): HubState[] {
  const writes: HubState[] = []
  let last = hub()
  renderHook(() =>
    diagnosticsHubStore.useHub((state) => {
      if (state !== last) writes.push(state)
      last = state
      return null
    }),
  )
  return writes
}

describe('an arrival that lands', () => {
  it('leaves the pane empty until it opens the capture, on the branch that took it', async () => {
    const found = holdLookup()
    const tab = renderTab()
    await press(47)
    await flushReads()
    expect(pane(tab)).toEqual({ list: false, opened: null })
    // No loading line either: the shell draws the hub's only one.
    expect(tab.container.textContent).toBe('the list')

    await act(async () => found.resolve(OF_47))
    await landed()
    expect(open()).toMatchObject({
      kind: 'capture',
      branchId: 'br_main',
      captureId: 'pc_46',
      entryNumber: 46,
    })
    expect(hub().selection).toMatchObject({ status: 'ready', branchId: 'br_main' })
    expect(turnAt.mock.calls).toEqual([['br_fork', 'entry_47']])
    expect(byAction.mock.calls).toEqual([['story_tower', 'act_run46']])
    await waitFor(() => expect(pane(tab)).toEqual({ list: false, opened: 'ready' }))
  })

  it('looks nothing up until its branch is the selected one', async () => {
    await act(() => diagnosticsHubStore.pickStory('story_harbor', HUB_STORY_DB))
    const release = reads.hold()
    renderTab()
    let arriving: Promise<void> = Promise.resolve()
    act(() => {
      arriving = diagnosticsHubStore.arrive(
        { tab: 'probe', branchId: 'br_fork', entryId: 'entry_47', entryNumber: 47 },
        HUB_STORY_DB,
      )
    })
    await flushReads()
    expect(held()).toMatchObject({ resolution: 'resolving' })
    expect(turnAt).not.toHaveBeenCalled()

    await act(async () => {
      release()
      await arriving
    })
    await landed()
    expect(open()).toMatchObject({ captureId: 'pc_46' })
  })

  it('lands the missing state for a turn with no capture, with the number pressed', async () => {
    byAction.mockResolvedValue(null)
    const tab = renderTab()
    await press(47)
    await landed()
    expect(open()).toEqual({
      kind: 'missing',
      branchId: 'br_fork',
      entryId: 'entry_47',
      entryNumber: 47,
      unanswered: false,
    })
    expect(hub().selection).toMatchObject({ branchId: 'br_fork' })
    expect(pane(tab)).toEqual({ list: false, opened: null })
    expect(screen.getByTestId('missing').textContent).toBe('entry_47')
  })

  it.each<[string, Parameters<typeof lightCaptureRow>[0], string]>([
    ['of an older version', { summary: OLDER_SUMMARY, payload: GARBAGE }, 'older-version'],
    ['whose summary and payload are both damaged', { summary: 'x', payload: GARBAGE }, 'damaged'],
  ])('opens a capture %s, titled by its number', async (_what, over, status) => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    capture.mockImplementation(async (branchId, id) => lightCaptureRow({ id, branchId, ...over }))
    const tab = renderTab()
    await press(47)
    await waitFor(() => expect(pane(tab)).toEqual({ list: false, opened: status }))

    const { Subtitle } = probeBack
    render(<Subtitle />)
    expect(screen.getByRole('status').textContent).toBe('entry #46')
  })

  it('gives way to a newer press: its own answer writes and logs nothing', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const older = holdLookup()
    renderTab()
    await press(47)
    await flushReads()
    const newer = holdLookup()
    await press(49)
    await act(async () => older.reject(new Error('the database is busy')))
    await flushReads()
    expect(error).not.toHaveBeenCalled()
    expect(held()).toMatchObject({ entryId: 'entry_49' })

    await act(async () => newer.resolve(OF_49))
    await landed()
    expect(open()).toMatchObject({ branchId: 'br_fork', captureId: 'pc_48', entryNumber: 48 })
  })

  // React draws a microtask after the store's write, and the failure takes a few to be heard.
  it('logs no failure once a newer press is held, however soon after it that press came', async () => {
    const heldAtLog: unknown[] = []
    vi.spyOn(logger, 'error').mockImplementation(() => void heldAtLog.push(held()))
    renderTab()
    for (let gap = 0; gap < 12; gap += 1) {
      const older = holdLookup()
      await press(47)
      await flushReads()
      await act(async () => {
        older.reject(new Error('the database is busy'))
        for (let waited = 0; waited < gap; waited += 1) await Promise.resolve()
        await diagnosticsHubStore.arrive(
          { tab: 'probe', branchId: 'br_fork', entryId: 'entry_49', entryNumber: 49 },
          HUB_STORY_DB,
        )
      })
      await landed()
      expect(open()).toMatchObject({ captureId: 'pc_48' })
    }
    // The later presses come after the log, so the failure was heard within the gaps tried.
    expect(heldAtLog).not.toHaveLength(0)
    for (const arrival of heldAtLog) expect(arrival).toMatchObject({ entryId: 'entry_47' })
  })
})

describe('the task that mounts the tab', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout'] }))
  afterEach(() => void vi.useRealTimers())

  /** Runs all that the current task has queued, and no timer. */
  const endTask = () => act(async () => {})
  const nextTask = () => act(async () => void vi.advanceTimersByTime(0))

  // On Android a read holds its task, and nothing is drawn before that ends.
  it('begins no read, over an empty pane, and the next one does', async () => {
    await press(47)
    const tab = renderTab()
    await endTask()
    expect(turnAt).not.toHaveBeenCalled()
    expect(held()).toMatchObject({ entryId: 'entry_47', resolution: 'ready' })
    expect(pane(tab)).toEqual({ list: false, opened: null })
    expect(tab.container.textContent).toBe('the list')

    await nextTask()
    expect(turnAt.mock.calls).toEqual([['br_fork', 'entry_47']])
    expect(open()).toMatchObject({ captureId: 'pc_46' })
  })

  it('reads and logs nothing for a tab that goes in it', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    await press(47)
    const tab = renderTab()
    tab.unmount()
    expect(held()).toBeNull()
    await nextTask()
    expect(turnAt).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('reads nothing for a press that a newer one replaces in it', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    await press(47)
    renderTab()
    await press(49)
    expect(turnAt).not.toHaveBeenCalled()
    await nextTask()
    expect(turnAt).toHaveBeenCalledTimes(1)
    expect(byAction.mock.calls).toEqual([['story_tower', 'act_run48']])
    expect(open()).toMatchObject({ captureId: 'pc_48' })
    expect(error).not.toHaveBeenCalled()
  })

  it('reads nothing under a cover that comes in it, and looks once on return', async () => {
    const navigation = stubNavigation(true)
    await press(47)
    renderTab(navigation)
    act(() => navigation.emit('blur'))
    await nextTask()
    expect(turnAt).not.toHaveBeenCalled()
    expect(held()).toMatchObject({ entryId: 'entry_47', resolution: 'ready' })

    act(() => navigation.emit('focus'))
    await nextTask()
    expect(turnAt).toHaveBeenCalledTimes(1)
    expect(open()).toMatchObject({ captureId: 'pc_46' })
  })
})

describe('two hubs in the stack', () => {
  // Library, hub, reader, hub: the press came from the reader over the lower one.
  it('is looked up and landed once, by the one on top', async () => {
    await act(() => diagnosticsHubStore.pickStory('story_harbor', HUB_STORY_DB))
    diagnosticsHubStore.setSlot('probe', (slot) =>
      withCaptureOpen(slot, { branchId: 'br_harbor', captureId: 'pc_harbor', entryNumber: 3 }),
    )
    const beneath = stubNavigation(true)
    const lower = renderTab(beneath)
    act(() => beneath.emit('blur'))

    const found = holdLookup()
    await press(47)
    const upper = renderTab()
    await waitFor(() => expect(byAction).toHaveBeenCalledTimes(1))
    await flushReads()
    expect(turnAt).toHaveBeenCalledTimes(1)
    expect(byAction).toHaveBeenCalledTimes(1)

    lower.unmount()
    expect(held()).toMatchObject({ entryId: 'entry_47', resolution: 'ready' })
    await act(async () => found.resolve(OF_47))
    await landed()
    expect(open()).toMatchObject({ branchId: 'br_main', captureId: 'pc_46', entryNumber: 46 })
    expect(byAction).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(pane(upper)).toEqual({ list: false, opened: 'ready' }))
  })
})

describe('leaving with the lookup out', () => {
  // No route here: in the app the hub's own hold would end the arrival too.
  it('consumes the arrival, and the late answer writes nothing', async () => {
    const found = holdLookup()
    const tab = renderTab()
    await press(47)
    await flushReads()
    tab.unmount()
    expect(held()).toBeNull()

    const left = hub()
    await act(async () => found.resolve(OF_47))
    await flushReads()
    expect(hub()).toBe(left)

    expect(pane(renderTab())).toEqual({ list: true, opened: null })
    expect(hub().selection).toMatchObject({ branchId: 'br_fork' })
  })

  it('keeps the arrival under a cover, and lands a lookup made again on return', async () => {
    const cutOff = holdLookup()
    const navigation = stubNavigation(true)
    renderTab(navigation)
    await press(47)
    await flushReads()
    act(() => navigation.emit('blur'))
    await act(async () => cutOff.resolve(OF_47))
    await flushReads()
    expect(open()).toBeNull()
    expect(held()).toMatchObject({ resolution: 'ready' })

    act(() => navigation.emit('focus'))
    await landed()
    expect(open()).toMatchObject({ captureId: 'pc_46' })
    expect(byAction).toHaveBeenCalledTimes(2)
  })

  it('keeps the arrival when the cover itself takes the tab away', async () => {
    holdLookup()
    const navigation = stubNavigation(true)
    const tab = renderTab(navigation)
    await press(47)
    await flushReads()
    act(() => {
      navigation.emit('blur')
      tab.unmount()
    })
    expect(held()).toMatchObject({ entryId: 'entry_47' })
  })
})

describe('an arrival that finds nothing to look in', () => {
  it.each<[string, (slot: ProbeSlot) => ProbeSlot]>([
    [
      'a capture',
      (slot) =>
        withCaptureOpen(slot, { branchId: 'br_fork', captureId: 'pc_older', entryNumber: 44 }),
    ],
    [
      'an older missing state',
      (slot) =>
        withNoCapture(slot, {
          branchId: 'br_fork',
          entryId: 'entry_45',
          entryNumber: 45,
          unanswered: false,
        }),
    ],
  ])('shows the list, in one write over %s, when a read fails', async (_what, older) => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const turn = Promise.withResolvers<TurnBoundary[]>()
    turnAt.mockReturnValueOnce(turn.promise)
    const tab = renderTab()
    await press(47)
    await flushReads()
    // Set after the press, which clears what stood before it.
    act(() => diagnosticsHubStore.setSlot('probe', older))
    expect(pane(tab)).toEqual({ list: false, opened: null })

    const writes = recordWrites()
    await act(async () => turn.reject(new Error('the database is busy')))
    await waitFor(() => expect(writes).toHaveLength(1))
    await flushReads()
    expect(writes.map(({ arrival, slots }) => [arrival, slots.probe.open])).toEqual([[null, null]])
    expect(error.mock.calls).toEqual([
      [
        'app.probe_arrival_failed',
        { branchId: 'br_fork', entryId: 'entry_47', error: 'the database is busy' },
      ],
    ])
    expect(pane(tab)).toEqual({ list: true, opened: null })
    expect(hub().selection).toMatchObject({ branchId: 'br_fork' })
  })

  it('is consumed with no lookup once its story has gone', async () => {
    const navigation = stubNavigation(false)
    renderTab(navigation)
    await press(47)
    // Deleted while another screen covers the hub; a refresh keeps a held arrival.
    diagnosticsHubStore.__setReads(createHubStoryReads({ stories: [], branches: [] }))
    await act(() => diagnosticsHubStore.refreshSelection(HUB_STORY_DB))
    expect(hub().selection).toEqual({ status: 'none' })
    expect(held()).toMatchObject({ resolution: 'ready' })

    act(() => navigation.emit('focus'))
    expect(held()).toBeNull()
    await flushReads()
    expect(turnAt).not.toHaveBeenCalled()
    expect(open()).toBeNull()
  })
})
