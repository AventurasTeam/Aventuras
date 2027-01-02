// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { createQueryClient } from '@/lib/cache'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import { logger } from '@/lib/diagnostics'
import {
  __resetCaptureChanges,
  capturesChanged,
  type CaptureColumns,
  type StoryCaptureTotals,
} from '@/lib/probe'
import { diagnosticsHubStore } from '@/lib/stores'

import { captureRow } from './fixtures/capture-rows'
import { __setProbeReads, type ProbeReads } from './reads'
import { useCaptureTotals, type CaptureTotalsRead } from './use-capture-totals'
import { createProbeStoryReads } from '../stories/probe-story-reads'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type Props = { storyId: string | null; resting: boolean; enabled?: boolean }

const ON_MAIN = captureRow({ id: 'pc_main', branchId: 'br_main', storedSize: 1_000 })
const ON_FORK = captureRow({ id: 'pc_fork', branchId: 'br_fork', storedSize: 2_000 })

const totalsOf = (count: number): StoryCaptureTotals => ({
  count,
  storedBytes: count * 1_000,
  byBranch: new Map(),
  oldest: null,
  newest: null,
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  __setProbeReads()
  __resetCaptureChanges()
  diagnosticsHubStore.reset()
})

function swapReads(...rows: CaptureColumns[]) {
  const stand = createProbeStoryReads(rows)
  __setProbeReads(stand.reads)
  return stand
}

const quietErrors = () => vi.spyOn(logger, 'error').mockImplementation(() => {})
const signal = () => act(() => capturesChanged())

function underRoute() {
  const client = createQueryClient()
  const navigation = stubNavigation(true)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </NavigationContext.Provider>
  )
  return { client, navigation, wrapper }
}

/** The hook under a route, with every value it rendered. */
function renderTotals(initialProps: Props) {
  const { client, navigation, wrapper } = underRoute()
  const seen: CaptureTotalsRead[] = []
  const { result, rerender } = renderHook(
    ({ storyId, resting, enabled }: Props) => {
      const read = useCaptureTotals(storyId, { resting, enabled })
      seen.push(read)
      return read
    },
    { wrapper, initialProps },
  )
  return { result, rerender, navigation, client, seen }
}

const countOf = (read: CaptureTotalsRead) => read.totals?.count ?? null

describe('useCaptureTotals', () => {
  it("is null until a read lands, then the story's captures and what they weigh", async () => {
    const { calls } = swapReads(ON_MAIN, ON_FORK)
    const { result, client } = renderTotals({ storyId: 'story_tower', resting: true })
    expect(result.current).toMatchObject({ totals: null, failed: false })

    await waitFor(() => expect(countOf(result.current)).toBe(2))

    expect(result.current.totals?.storedBytes).toBe(3_000)
    expect(result.current.totals?.byBranch.get('br_fork')).toEqual({
      count: 1,
      storedBytes: 2_000,
    })
    expect(calls.totals).toBe(1)
    expect(client.getQueryState(['probe-totals', 'story_tower'])?.status).toBe('success')
  })

  it('reads nothing with no story, a signal and a retry included', async () => {
    const { calls } = swapReads(ON_MAIN)
    const { result } = renderTotals({ storyId: null, resting: true })

    signal()
    act(() => result.current.retry())
    await flushReads()

    expect(result.current).toMatchObject({ totals: null, failed: false })
    expect(calls.totals).toBe(0)
  })

  it('reads again on a signal', async () => {
    const { addRow } = swapReads(ON_MAIN)
    const { result } = renderTotals({ storyId: 'story_tower', resting: true })
    await waitFor(() => expect(countOf(result.current)).toBe(1))

    addRow(ON_FORK)
    signal()

    await waitFor(() => expect(countOf(result.current)).toBe(2))
  })

  // The tab's badge and its list.
  it('reads once on a signal that two readers of the story hear', async () => {
    const { addRow, calls } = swapReads(ON_MAIN)
    const { wrapper } = underRoute()
    const { result } = renderHook(
      () => [
        useCaptureTotals('story_tower', { resting: true }),
        useCaptureTotals('story_tower', { resting: true }),
      ],
      { wrapper },
    )
    await waitFor(() => expect(result.current.map(countOf)).toEqual([1, 1]))
    expect(calls.totals).toBe(1)

    addRow(ON_FORK)
    signal()
    await waitFor(() => expect(result.current.map(countOf)).toEqual([2, 2]))
    await flushReads()
    expect(calls.totals).toBe(2)
  })

  it('reads the story it moved to on a signal', async () => {
    let harborCount = 9
    __setProbeReads({
      totals: async (storyId) => totalsOf(storyId === 'story_tower' ? 1 : harborCount),
    })
    const { result, rerender } = renderTotals({ storyId: 'story_tower', resting: true })
    await waitFor(() => expect(countOf(result.current)).toBe(1))
    rerender({ storyId: 'story_harbor', resting: true })
    await waitFor(() => expect(countOf(result.current)).toBe(9))

    harborCount = 10
    signal()
    await waitFor(() => expect(countOf(result.current)).toBe(10))
  })

  it('reads a story it holds cached again on coming back to it', async () => {
    let towerCount = 1
    __setProbeReads({
      totals: async (storyId) => totalsOf(storyId === 'story_tower' ? towerCount : 9),
    })
    const { result, rerender } = renderTotals({ storyId: 'story_tower', resting: true })
    await waitFor(() => expect(countOf(result.current)).toBe(1))
    rerender({ storyId: 'story_harbor', resting: true })
    await waitFor(() => expect(countOf(result.current)).toBe(9))

    // The signal reaches only the story being read.
    towerCount = 2
    signal()
    await flushReads()
    rerender({ storyId: 'story_tower', resting: true })

    await waitFor(() => expect(countOf(result.current)).toBe(2))
  })

  it('resting, reads nothing while covered and once as the hub shows again', async () => {
    const { addRow, calls } = swapReads(ON_MAIN)
    const { result, navigation } = renderTotals({ storyId: 'story_tower', resting: true })
    await waitFor(() => expect(countOf(result.current)).toBe(1))
    act(() => navigation.emit('blur'))

    addRow(ON_FORK)
    signal()
    await flushReads()
    expect(calls.totals).toBe(1)

    act(() => {
      navigation.emit('focus')
      diagnosticsHubStore.bumpFocusTick()
    })
    await waitFor(() => expect(countOf(result.current)).toBe(2))
    expect(calls.totals).toBe(2)
  })

  // Story Settings' stats: nothing tells that screen to read again as it shows.
  it('not resting, reads on a signal while covered', async () => {
    const { addRow, calls } = swapReads(ON_MAIN)
    const { result, navigation } = renderTotals({ storyId: 'story_tower', resting: false })
    await waitFor(() => expect(countOf(result.current)).toBe(1))
    act(() => navigation.emit('blur'))

    addRow(ON_FORK)
    signal()

    await waitFor(() => expect(countOf(result.current)).toBe(2))
    expect(calls.totals).toBe(2)
  })

  it('disabled, reads nothing until it is enabled, a signal and a retry included', async () => {
    const { calls } = swapReads(ON_MAIN)
    const off: Props = { storyId: 'story_tower', resting: false, enabled: false }
    const { result, rerender } = renderTotals(off)

    signal()
    act(() => result.current.retry())
    await flushReads()
    expect(result.current).toMatchObject({ totals: null, failed: false })
    expect(calls.totals).toBe(0)

    rerender({ ...off, enabled: true })
    await waitFor(() => expect(countOf(result.current)).toBe(1))
    expect(calls.totals).toBe(1)
  })

  // The hub's badge beneath a Story Settings on another tab: both hold the story's one query, and
  // a covered hub reads nothing.
  it('disabled, refreshes nothing for a covered reader of the same story', async () => {
    const { calls } = swapReads(ON_MAIN)
    const { navigation, wrapper } = underRoute()
    const { result } = renderHook(
      () => ({
        badge: useCaptureTotals('story_tower', { resting: true }),
        stats: useCaptureTotals('story_tower', { resting: false, enabled: false }),
      }),
      { wrapper },
    )
    await waitFor(() => expect(countOf(result.current.badge)).toBe(1))
    act(() => navigation.emit('blur'))

    signal()
    await flushReads()

    expect(calls.totals).toBe(1)
  })

  it('says a first read failed, through a retry in flight, until one lands', async () => {
    const error = quietErrors()
    const landing = Promise.withResolvers<StoryCaptureTotals>()
    const totals = vi
      .fn<ProbeReads['totals']>()
      .mockRejectedValueOnce(new Error('busy'))
      .mockReturnValueOnce(landing.promise)
    __setProbeReads({ totals })
    const { result } = renderTotals({ storyId: 'story_tower', resting: true })
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(result.current.totals).toBeNull()
    expect(error).toHaveBeenCalledExactlyOnceWith('app.probe_totals_failed', {
      storyId: 'story_tower',
      error: 'busy',
    })

    act(() => result.current.retry())
    await waitFor(() => expect(totals).toHaveBeenCalledTimes(2))
    await flushReads()
    expect(result.current).toMatchObject({ totals: null, failed: true })

    await act(async () => landing.resolve(totalsOf(7)))
    await waitFor(() => expect(countOf(result.current)).toBe(7))
    expect(result.current.failed).toBe(false)
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('keeps its totals through a refresh that failed, and says so until one lands', async () => {
    quietErrors()
    const landing = Promise.withResolvers<StoryCaptureTotals>()
    const totals = vi
      .fn<ProbeReads['totals']>()
      .mockResolvedValueOnce(totalsOf(1))
      .mockRejectedValueOnce(new Error('busy'))
      .mockReturnValueOnce(landing.promise)
    __setProbeReads({ totals })
    const { result } = renderTotals({ storyId: 'story_tower', resting: true })
    await waitFor(() => expect(countOf(result.current)).toBe(1))
    expect(result.current.failed).toBe(false)

    signal()
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(countOf(result.current)).toBe(1)

    act(() => result.current.retry())
    await waitFor(() => expect(totals).toHaveBeenCalledTimes(3))
    await flushReads()
    expect(countOf(result.current)).toBe(1)
    expect(result.current.failed).toBe(true)

    await act(async () => landing.resolve(totalsOf(2)))
    await waitFor(() => expect(countOf(result.current)).toBe(2))
    expect(result.current.failed).toBe(false)
  })

  it('drops a first read that a change overtook, and logs nothing when it fails', async () => {
    const error = quietErrors()
    const older = Promise.withResolvers<StoryCaptureTotals>()
    const totals = vi
      .fn<ProbeReads['totals']>()
      .mockReturnValueOnce(older.promise)
      .mockResolvedValue(totalsOf(8))
    __setProbeReads({ totals })
    const { result } = renderTotals({ storyId: 'story_tower', resting: true })
    await waitFor(() => expect(totals).toHaveBeenCalledTimes(1))

    signal()
    await waitFor(() => expect(countOf(result.current)).toBe(8))
    await act(async () => older.reject(new Error('busy')))
    await flushReads()

    expect(error).not.toHaveBeenCalled()
    expect(countOf(result.current)).toBe(8)
  })

  it("never shows one story's totals under another, whichever read lands first", async () => {
    const tower = Promise.withResolvers<StoryCaptureTotals>()
    const harbor = Promise.withResolvers<StoryCaptureTotals>()
    const totals = vi.fn<ProbeReads['totals']>((storyId) =>
      storyId === 'story_tower' ? tower.promise : harbor.promise,
    )
    __setProbeReads({ totals })
    const { result, rerender, seen } = renderTotals({ storyId: 'story_tower', resting: true })
    await waitFor(() => expect(totals).toHaveBeenCalledWith('story_tower'))

    rerender({ storyId: 'story_harbor', resting: true })
    await act(async () => harbor.resolve(totalsOf(3)))
    await waitFor(() => expect(countOf(result.current)).toBe(3))
    await act(async () => tower.resolve(totalsOf(47)))
    await flushReads()

    expect(countOf(result.current)).toBe(3)
    expect(seen.map(countOf)).not.toContain(47)
  })

  it('holds nothing from the story before while the next one is read', async () => {
    const harbor = Promise.withResolvers<StoryCaptureTotals>()
    __setProbeReads({
      totals: (storyId) =>
        storyId === 'story_tower' ? Promise.resolve(totalsOf(47)) : harbor.promise,
    })
    const { result, rerender } = renderTotals({ storyId: 'story_tower', resting: true })
    await waitFor(() => expect(countOf(result.current)).toBe(47))

    rerender({ storyId: 'story_harbor', resting: true })
    expect(result.current.totals).toBeNull()
    await flushReads()
    expect(result.current.totals).toBeNull()

    await act(async () => harbor.resolve(totalsOf(3)))
    await waitFor(() => expect(countOf(result.current)).toBe(3))
  })
})
