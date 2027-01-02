// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import { logger } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import {
  __resetCaptureChanges,
  __setFailedCaptureWrites,
  capturesChanged,
  type CaptureRef,
} from '@/lib/probe'
import {
  diagnosticsHubStore,
  withCaptureOpen,
  withListShown,
  withNoCapture,
  type ProbeSlot,
} from '@/lib/stores'

import { __setProbeReads, type ProbeReads } from './reads'
import { useMissingCapture } from './use-missing-capture'
import { __setDeltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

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
const ROWS = [
  entry(46, 'user_action', 'act_run46'),
  entry(47, 'ai_reply', 'act_run46'),
  entry(48, 'user_action', 'act_run48'),
]

const PRESSED = {
  branchId: 'br_main',
  entryId: 'entry_48',
  entryNumber: 48,
  unanswered: true,
} as const
/** What a look finds once the turn's capture is written, and the capture it opens. */
const WRITTEN: CaptureRef = { branchId: 'br_main', id: 'pc_48', targetEntryId: 'entry_48' }
const OPENED = { kind: 'capture', branchId: 'br_main', captureId: 'pc_48', entryNumber: 48 }

/** The branch's, as it stands at each read. */
const boundaries: Record<string, readonly TurnBoundary[]> = {}
const logReads = createDeltaLogStoryReads([], {}, boundaries).reads
const turnAt = vi.fn<DeltaLogReads['turnAt']>()
const byAction = vi.fn<ProbeReads['byAction']>()
const latestForEntry = vi.fn<ProbeReads['latestForEntry']>()

beforeEach(() => {
  boundaries.br_main = ROWS
  turnAt.mockReset().mockImplementation(logReads.turnAt)
  byAction.mockReset().mockResolvedValue(null)
  latestForEntry.mockReset().mockResolvedValue(null)
  __setDeltaLogReads({ turnAt, entryPosition: logReads.entryPosition })
  __setProbeReads({ byAction, latestForEntry })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  __setProbeReads()
  __setDeltaLogReads()
  __resetCaptureChanges()
  diagnosticsHubStore.reset()
})

const slot = () => diagnosticsHubStore.getHub().slots.probe
const change = (update: (current: ProbeSlot) => ProbeSlot) =>
  act(() => diagnosticsHubStore.setSlot('probe', update))
/** The state as a landing leaves it. */
const stand = (over: { unanswered?: boolean; entryNumber?: number } = {}) =>
  change((current) => withNoCapture(current, { ...PRESSED, ...over }))
const signal = () => act(() => capturesChanged())
const expectOpened = () => waitFor(() => expect(slot().open).toMatchObject(OPENED))
/** Every look begins with one read of the pressed entry's turn. */
const looks = () => turnAt.mock.calls.length

/** The tab's call, over the slot that every mounted hub shares. */
function renderBody(navigation = stubNavigation(true)) {
  const { result, unmount } = renderHook(
    () =>
      useMissingCapture(
        diagnosticsHubStore.useHub((state) => state.slots.probe.open),
        'story_tower',
      ),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
          {children}
        </NavigationContext.Provider>
      ),
    },
  )
  return {
    /** Whether the capture that stands is one no press asked for. */
    turned: () => result.current,
    leave: unmount,
    cover: () => act(() => navigation.emit('blur')),
    // Together, as the hub's route bumps the tick in its focus effect.
    show: () =>
      act(() => {
        navigation.emit('focus')
        diagnosticsHubStore.bumpFocusTick()
      }),
    coverAndLeave: () =>
      act(() => {
        navigation.emit('blur')
        unmount()
      }),
  }
}

describe('the second look', () => {
  it('opens a capture written while the state stands, with no press', async () => {
    renderBody()
    stand()
    await flushReads()
    expect(slot().open).toMatchObject({ kind: 'missing' })

    latestForEntry.mockResolvedValue(WRITTEN)
    signal()
    await expectOpened()
    expect(latestForEntry).toHaveBeenLastCalledWith('br_main', 'entry_48')
  })

  it('says so while the capture it opened stands, and not of one a press opens', async () => {
    const { turned } = renderBody()
    stand()
    await flushReads()
    expect(turned()).toBe(false)
    latestForEntry.mockResolvedValue(WRITTEN)
    signal()
    await expectOpened()
    await waitFor(() => expect(turned()).toBe(true))

    // Back, and a press on its card.
    change(withListShown)
    expect(turned()).toBe(false)
    change((current) =>
      withCaptureOpen(current, { branchId: 'br_main', captureId: 'pc_48', entryNumber: 48 }),
    )
    expect(slot().open).toMatchObject(OPENED)
    expect(turned()).toBe(false)
  })

  // On Android the look starts once the failed turn has been reversed, its user action included.
  it("opens a failed turn's capture, though its user action is gone by then", async () => {
    renderBody()
    stand()
    await flushReads()
    boundaries.br_main = ROWS.slice(0, 2)
    latestForEntry.mockResolvedValue(WRITTEN)
    signal()
    await expectOpened()
  })

  // Its signal went by between the first lookup's read and the landing.
  it('opens one written before the state came up, with no further signal', async () => {
    latestForEntry.mockResolvedValue(WRITTEN)
    renderBody()
    stand()
    await expectOpened()
  })

  it("titles the capture by its own number, never the pressed entry's", async () => {
    latestForEntry.mockResolvedValue(WRITTEN)
    renderBody()
    stand({ entryNumber: 40 })
    await expectOpened()
  })

  // The tab stays mounted between the two, and the second landing can miss a signal as well.
  it('looks again as a second state for the same entry comes up', async () => {
    renderBody()
    stand()
    await flushReads()
    latestForEntry.mockResolvedValue(WRITTEN)
    stand()
    await expectOpened()
  })

  it("changes nothing for another entry's capture", async () => {
    latestForEntry.mockImplementation(async (branchId, entryId) =>
      entryId === 'entry_46' ? { branchId, id: 'pc_46', targetEntryId: entryId } : null,
    )
    renderBody()
    stand()
    const before = slot()
    signal()
    await waitFor(() => expect(looks()).toBe(2))
    await flushReads()
    expect(slot()).toBe(before)
  })

  it('says nothing for a write that failed, and still looks on the next signal', async () => {
    const logged = [vi.spyOn(logger, 'error'), vi.spyOn(logger, 'warn'), vi.spyOn(logger, 'debug')]
    for (const method of logged) method.mockImplementation(() => {})
    renderBody()
    stand()
    const before = slot()
    act(() => __setFailedCaptureWrites('story_tower', 1))
    await waitFor(() => expect(looks()).toBe(2))
    await flushReads()
    expect(slot()).toBe(before)
    for (const method of logged) expect(method).not.toHaveBeenCalled()

    latestForEntry.mockResolvedValue(WRITTEN)
    signal()
    await expectOpened()
  })

  it('logs a look that fails and changes nothing, and still looks on the next signal', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    renderBody()
    stand()
    await flushReads()
    const before = slot()
    turnAt.mockRejectedValueOnce(new Error('the database is busy'))
    signal()
    await waitFor(() =>
      expect(error.mock.calls).toEqual([
        [
          'app.probe_arrival_failed',
          { branchId: 'br_main', entryId: 'entry_48', error: 'the database is busy' },
        ],
      ]),
    )
    await flushReads()
    expect(slot()).toBe(before)

    latestForEntry.mockResolvedValue(WRITTEN)
    signal()
    await expectOpened()
  })

  const REPLACED: [string, (current: ProbeSlot) => ProbeSlot][] = [
    ['Back', withListShown],
    // Equal in every field: the answer belongs to the state it was asked for, not to its entry.
    ['a second press on the same entry', (current) => withNoCapture(current, PRESSED)],
    [
      'a press on another turn',
      (current) =>
        withCaptureOpen(current, { branchId: 'br_main', captureId: 'pc_46', entryNumber: 46 }),
    ],
  ]

  it.each(REPLACED)('writes nothing over %s', async (_what, replace) => {
    const answer = Promise.withResolvers<CaptureRef | null>()
    latestForEntry.mockReturnValueOnce(answer.promise)
    renderBody()
    stand()
    await flushReads()
    change(replace)
    const after = slot()
    await act(async () => answer.resolve(WRITTEN))
    await flushReads()
    expect(slot()).toBe(after)
  })

  it.each(REPLACED)('says nothing of a look that fails after %s', async (_what, replace) => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const answer = Promise.withResolvers<CaptureRef | null>()
    latestForEntry.mockReturnValueOnce(answer.promise)
    renderBody()
    stand()
    await flushReads()
    change(replace)
    await act(async () => answer.reject(new Error('the database is busy')))
    await flushReads()
    expect(error).not.toHaveBeenCalled()
  })

  // Open on a branch that isn't the selected one, it would be pushed nowhere.
  it('opens no capture of another branch', async () => {
    boundaries.br_main = [...ROWS, entry(49, 'ai_reply', 'act_run48')]
    byAction.mockResolvedValue({ ...WRITTEN, branchId: 'br_fork' })
    renderBody()
    stand()
    const before = slot()
    await waitFor(() => expect(byAction.mock.calls).toEqual([['story_tower', 'act_run48']]))
    await flushReads()
    expect(slot()).toBe(before)
  })

  it('looks once as a covered hub shows again, and never under the cover', async () => {
    const { cover, show } = renderBody()
    stand()
    await flushReads()
    cover()
    latestForEntry.mockResolvedValue(WRITTEN)
    const before = looks()
    signal()
    await flushReads()
    expect(looks()).toBe(before)
    expect(slot().open).toMatchObject({ kind: 'missing' })

    show()
    await expectOpened()
    expect(looks()).toBe(before + 1)
  })

  // The state still stands there, so the capture shows on return.
  it('opens a capture found under a cover by a look that began before it', async () => {
    const answer = Promise.withResolvers<CaptureRef | null>()
    latestForEntry.mockReturnValueOnce(answer.promise)
    const { cover } = renderBody()
    stand()
    await flushReads()
    cover()
    await act(async () => answer.resolve(WRITTEN))
    await expectOpened()
  })

  // The focus tick is one for the app, so a hub lower in the stack hears the one above take it.
  it('looks in no hub but the focused one', async () => {
    renderBody(stubNavigation(false))
    latestForEntry.mockResolvedValue(WRITTEN)
    stand()
    act(() => diagnosticsHubStore.bumpFocusTick())
    signal()
    await flushReads()
    expect(looks()).toBe(0)
    expect(slot().open).toMatchObject({ kind: 'missing' })
  })

  it('never looks again for a turn that was answered', async () => {
    const { cover, show } = renderBody()
    stand({ unanswered: false })
    signal()
    cover()
    show()
    await flushReads()
    expect(looks()).toBe(0)
  })
})

describe('the task that brings the state up', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout'] }))
  afterEach(() => void vi.useRealTimers())

  /** Runs all that the current task has queued, and no timer. */
  const endTask = () => act(async () => {})
  const nextTask = () => act(async () => void vi.advanceTimersByTime(0))

  // On Android a read holds its task, and the landing is drawn only once that ends.
  it('begins no read, and the next one does', async () => {
    latestForEntry.mockResolvedValue(WRITTEN)
    renderBody()
    stand()
    await endTask()
    expect(looks()).toBe(0)
    expect(slot().open).toMatchObject({ kind: 'missing' })

    await nextTask()
    expect(looks()).toBe(1)
    expect(slot().open).toMatchObject(OPENED)
  })

  it('reads and logs nothing for a tab that goes in it', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const { leave } = renderBody()
    stand()
    leave()
    await nextTask()
    expect(looks()).toBe(0)
    expect(error).not.toHaveBeenCalled()
  })

  it.each<[string, (current: ProbeSlot) => ProbeSlot, number]>([
    ['Back', withListShown, 0],
    // The one look is the new state's own.
    ['a second press on the same entry', (current) => withNoCapture(current, PRESSED), 1],
  ])('reads nothing for a state that %s replaces in it', async (_what, replace, looked) => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    renderBody()
    stand()
    change(replace)
    await nextTask()
    expect(looks()).toBe(looked)
    expect(error).not.toHaveBeenCalled()
  })
})

describe('leaving', () => {
  it.each([true, false])('clears the state with its tab, unanswered %s', (unanswered) => {
    const { leave } = renderBody()
    stand({ unanswered })
    expect(slot().open).toMatchObject({ kind: 'missing' })
    leave()
    expect(slot().open).toBeNull()
  })

  // The body goes before it renders again, so what it holds is the state that was replaced.
  it('keeps a capture opened in the same step the tab goes', () => {
    const { leave } = renderBody()
    stand()
    act(() => {
      diagnosticsHubStore.setSlot('probe', (current) =>
        withCaptureOpen(current, { branchId: 'br_main', captureId: 'pc_46', entryNumber: 46 }),
      )
      leave()
    })
    expect(slot().open).toMatchObject({ kind: 'capture', captureId: 'pc_46' })
  })

  it('keeps it when a covered tab goes, or the cover takes the tab away', () => {
    const covered = renderBody()
    stand({ unanswered: false })
    const standing = slot()
    covered.cover()
    covered.leave()
    expect(slot()).toBe(standing)

    renderBody().coverAndLeave()
    expect(slot()).toBe(standing)
  })

  it('keeps it through a cover and return, and clears it at a later leave', () => {
    const { cover, show, leave } = renderBody()
    stand({ unanswered: false })
    const standing = slot()
    cover()
    show()
    expect(slot()).toBe(standing)
    leave()
    expect(slot().open).toBeNull()
  })

  it('keeps what a hub on top shows as one that was never focused goes', () => {
    const lower = renderBody(stubNavigation(false))
    renderBody()
    stand({ unanswered: false })
    const standing = slot()
    lower.leave()
    expect(slot()).toBe(standing)
  })
})
