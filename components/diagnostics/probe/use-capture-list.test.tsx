// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { createQueryClient } from '@/lib/cache'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import { __resetDiagnosticsGate, configureDiagnosticsGate, logger } from '@/lib/diagnostics'
import { __resetCaptureChanges, capturesChanged, type CaptureColumns } from '@/lib/probe'
import { diagnosticsHubStore } from '@/lib/stores'

import { CAPTURE_ROWS, captureRow } from './fixtures/capture-rows'
import { __setProbeReads, type ProbeReads } from './reads'
import { useCaptureList, type CaptureListRead } from './use-capture-list'
import { createProbeStoryReads } from '../stories/probe-story-reads'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const ON_FORK = captureRow({ id: 'pc_fork', branchId: 'br_fork' })

const recordDiagnostics = (on: boolean) =>
  configureDiagnosticsGate({ isEnabled: () => on, isDebugEnabled: () => false })

beforeEach(() => recordDiagnostics(true))

afterEach(() => {
  cleanup()
  __resetDiagnosticsGate()
  vi.useRealTimers()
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
function renderList(branchId: string | null) {
  const { client, navigation, wrapper } = underRoute()
  const seen: CaptureListRead[] = []
  const { result, rerender } = renderHook(
    (props: { branchId: string | null }) => {
      const read = useCaptureList(props.branchId)
      seen.push(read)
      return read
    },
    { wrapper, initialProps: { branchId } },
  )
  return { result, rerender, navigation, client, seen }
}

const idsOf = (read: CaptureListRead) => read.rows?.map((row) => row.id) ?? null

describe('useCaptureList', () => {
  it("is null until a read lands, then the branch's captures, newest first", async () => {
    const { calls } = swapReads(CAPTURE_ROWS.deep, ON_FORK, CAPTURE_ROWS.default)
    const { result, client } = renderList('br_main')
    expect(result.current).toMatchObject({ rows: null, failed: false })

    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default', 'pc_deep']))

    expect(result.current.failed).toBe(false)
    expect(calls.list).toBe(1)
    expect(client.getQueryState(['probe-captures', 'br_main'])?.status).toBe('success')
  })

  it('reads nothing with no branch, a signal and a retry included', async () => {
    const { calls } = swapReads(CAPTURE_ROWS.default)
    const { result } = renderList(null)

    signal()
    act(() => result.current.retry())
    await flushReads()

    expect(result.current).toMatchObject({ rows: null, failed: false })
    expect(calls.list).toBe(0)
  })

  it('reads again on a signal', async () => {
    const { addRow, deleteRow } = swapReads(CAPTURE_ROWS.deep)
    const { result } = renderList('br_main')
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_deep']))

    addRow(CAPTURE_ROWS.default)
    signal()
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default', 'pc_deep']))

    deleteRow('pc_deep')
    signal()
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default']))
  })

  it('says when its rows last landed, the same rows again included', async () => {
    // Only the clock: the reads settle on real timers.
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 })
    const error = quietErrors()
    const { calls, setFailing } = swapReads(CAPTURE_ROWS.default)
    const { result } = renderList('br_main')
    expect(result.current.landedAt).toBeNull()
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default']))
    expect(result.current.landedAt).toBe(1_000_000)
    const { rows } = result.current

    vi.setSystemTime(1_005_000)
    signal()
    await waitFor(() => expect(result.current.landedAt).toBe(1_005_000))
    expect(calls.list).toBe(2)
    expect(result.current.rows).toBe(rows)

    vi.setSystemTime(1_010_000)
    setFailing('list', true)
    signal()
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1))
    await flushReads()
    expect(result.current.landedAt).toBe(1_005_000)
  })

  it('reads once on a signal that two readers of the branch hear', async () => {
    const { addRow, calls } = swapReads(CAPTURE_ROWS.deep)
    const { wrapper } = underRoute()
    const { result } = renderHook(() => [useCaptureList('br_main'), useCaptureList('br_main')], {
      wrapper,
    })
    await waitFor(() => expect(result.current.map(idsOf)).toEqual([['pc_deep'], ['pc_deep']]))
    expect(calls.list).toBe(1)

    addRow(CAPTURE_ROWS.default)
    signal()
    const both = ['pc_default', 'pc_deep']
    await waitFor(() => expect(result.current.map(idsOf)).toEqual([both, both]))
    await flushReads()
    expect(calls.list).toBe(2)
  })

  // The card has nothing to open, so no other line ever names it.
  it('logs a capture with a damaged summary once, by its cause, however often it is read', async () => {
    const error = quietErrors()
    const damaged = (id: string, reason: string) =>
      captureRow({ id, summary: { state: 'damaged', reason } })
    const { addRow, calls } = swapReads(CAPTURE_ROWS.default, damaged('pc_cut_short', 'bad-json'))
    const { result } = renderList('br_main')
    await waitFor(() => expect(result.current.rows).toHaveLength(2))
    const first = { branchId: 'br_main', captureId: 'pc_cut_short', reason: 'bad-json' }
    expect(error.mock.calls).toEqual([['app.probe_summary_damaged', first]])

    signal()
    await waitFor(() => expect(calls.list).toBe(2))
    await flushReads()
    expect(error).toHaveBeenCalledTimes(1)

    addRow(damaged('pc_refused', 'tokens_used'))
    signal()
    await waitFor(() => expect(result.current.rows).toHaveLength(3))
    const second = { branchId: 'br_main', captureId: 'pc_refused', reason: 'tokens_used' }
    expect(error.mock.calls.slice(1)).toEqual([['app.probe_summary_damaged', second]])
  })

  it('logs a damaged summary once diagnostics are on, though it was read while they were off', async () => {
    const error = quietErrors()
    recordDiagnostics(false)
    const summary = { state: 'damaged', reason: 'bad-json' } as const
    const { calls } = swapReads(captureRow({ id: 'pc_read_while_off', summary }))
    const { result } = renderList('br_main')
    await waitFor(() => expect(result.current.rows).toHaveLength(1))

    // The spy stands before the gate: a call from the time they were off is one the logger drops.
    error.mockClear()
    recordDiagnostics(true)
    signal()
    await waitFor(() => expect(calls.list).toBe(2))
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1))
  })

  it('reads the branch it moved to on a signal', async () => {
    const { addRow } = swapReads(CAPTURE_ROWS.default, ON_FORK)
    const { result, rerender } = renderList('br_main')
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default']))
    rerender({ branchId: 'br_fork' })
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_fork']))

    addRow(
      captureRow({ id: 'pc_fork_newer', branchId: 'br_fork', capturedAt: ON_FORK.capturedAt + 1 }),
    )
    signal()
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_fork_newer', 'pc_fork']))
  })

  it('reads a branch it holds cached again on coming back to it', async () => {
    const { addRow } = swapReads(CAPTURE_ROWS.deep, ON_FORK)
    const { result, rerender } = renderList('br_main')
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_deep']))
    rerender({ branchId: 'br_fork' })
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_fork']))

    // The signal reaches only the branch being read.
    addRow(CAPTURE_ROWS.default)
    signal()
    await flushReads()
    rerender({ branchId: 'br_main' })

    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default', 'pc_deep']))
  })

  it('reads nothing while another screen covers the hub, and once as it shows again', async () => {
    const { addRow, calls } = swapReads(CAPTURE_ROWS.deep)
    const { result, navigation } = renderList('br_main')
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_deep']))
    act(() => navigation.emit('blur'))

    addRow(CAPTURE_ROWS.default)
    signal()
    await flushReads()
    expect(calls.list).toBe(1)

    act(() => {
      navigation.emit('focus')
      diagnosticsHubStore.bumpFocusTick()
    })
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default', 'pc_deep']))
    expect(calls.list).toBe(2)
  })

  it('says a first read failed, through a retry in flight, until one lands', async () => {
    const error = quietErrors()
    const landing = Promise.withResolvers<CaptureColumns[]>()
    const list = vi
      .fn<ProbeReads['list']>()
      .mockRejectedValueOnce(new Error('busy'))
      .mockReturnValueOnce(landing.promise)
    __setProbeReads({ list })
    const { result } = renderList('br_main')
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(result.current.rows).toBeNull()
    expect(error).toHaveBeenCalledExactlyOnceWith('app.probe_list_failed', {
      branchId: 'br_main',
      error: 'busy',
    })

    act(() => result.current.retry())
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    await flushReads()
    expect(result.current).toMatchObject({ rows: null, failed: true })

    await act(async () => landing.resolve([CAPTURE_ROWS.default]))
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default']))
    expect(result.current.failed).toBe(false)
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('keeps its rows through a refresh that failed, and is not failed', async () => {
    const error = quietErrors()
    const { setFailing } = swapReads(CAPTURE_ROWS.default)
    const { result } = renderList('br_main')
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default']))

    setFailing('list', true)
    signal()
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1))
    await flushReads()

    expect(idsOf(result.current)).toEqual(['pc_default'])
    expect(result.current.failed).toBe(false)
  })

  it('says an empty list failed to refresh, through a retry in flight, until one lands', async () => {
    const error = quietErrors()
    const landing = Promise.withResolvers<CaptureColumns[]>()
    const list = vi
      .fn<ProbeReads['list']>()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('busy'))
      .mockReturnValueOnce(landing.promise)
      .mockResolvedValueOnce([])
    __setProbeReads({ list })
    const { result, seen } = renderList('br_main')
    await waitFor(() => expect(idsOf(result.current)).toEqual([]))
    expect(result.current.failed).toBe(false)

    signal()
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(idsOf(result.current)).toEqual([])
    expect(error).toHaveBeenCalledTimes(1)

    const before = seen.length
    act(() => result.current.retry())
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3))
    await flushReads()
    expect(seen.slice(before).map((read) => read.failed)).not.toContain(false)
    expect(result.current.failed).toBe(true)

    await act(async () => landing.resolve([]))
    await waitFor(() => expect(result.current.failed).toBe(false))
    expect(idsOf(result.current)).toEqual([])
  })

  it('keeps an empty list whose refresh failed as failed through a refresh that is overtaken', async () => {
    quietErrors()
    const list = vi
      .fn<ProbeReads['list']>()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('busy'))
      .mockReturnValue(new Promise(() => {}))
    __setProbeReads({ list })
    const { result } = renderList('br_main')
    await waitFor(() => expect(idsOf(result.current)).toEqual([]))
    signal()
    await waitFor(() => expect(result.current.failed).toBe(true))

    signal()
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3))
    signal()
    await waitFor(() => expect(list).toHaveBeenCalledTimes(4))
    await flushReads()
    expect(result.current.failed).toBe(true)
  })

  it('drops a first read that a change overtook, and logs nothing when it fails', async () => {
    const error = quietErrors()
    const older = Promise.withResolvers<CaptureColumns[]>()
    const list = vi
      .fn<ProbeReads['list']>()
      .mockReturnValueOnce(older.promise)
      .mockResolvedValue([CAPTURE_ROWS.default])
    __setProbeReads({ list })
    const { result } = renderList('br_main')
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1))

    signal()
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default']))
    await act(async () => older.reject(new Error('busy')))
    await flushReads()

    expect(error).not.toHaveBeenCalled()
    expect(idsOf(result.current)).toEqual(['pc_default'])
  })

  it("never shows one branch's captures under another, whichever read lands first", async () => {
    const main = Promise.withResolvers<CaptureColumns[]>()
    const fork = Promise.withResolvers<CaptureColumns[]>()
    const list = vi.fn<ProbeReads['list']>((branchId) =>
      branchId === 'br_main' ? main.promise : fork.promise,
    )
    __setProbeReads({ list })
    const { result, rerender, seen } = renderList('br_main')
    await waitFor(() => expect(list).toHaveBeenCalledWith('br_main'))

    rerender({ branchId: 'br_fork' })
    await act(async () => fork.resolve([ON_FORK]))
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_fork']))
    await act(async () => main.resolve([CAPTURE_ROWS.default]))
    await flushReads()

    expect(idsOf(result.current)).toEqual(['pc_fork'])
    expect(seen.flatMap((read) => idsOf(read) ?? [])).not.toContain('pc_default')
  })

  it('holds nothing from the branch before while the next one is read', async () => {
    const fork = Promise.withResolvers<CaptureColumns[]>()
    __setProbeReads({
      list: (branchId) =>
        branchId === 'br_main' ? Promise.resolve([CAPTURE_ROWS.default]) : fork.promise,
    })
    const { result, rerender } = renderList('br_main')
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_default']))

    rerender({ branchId: 'br_fork' })
    expect(result.current.rows).toBeNull()
    await flushReads()
    expect(result.current.rows).toBeNull()

    await act(async () => fork.resolve([ON_FORK]))
    await waitFor(() => expect(idsOf(result.current)).toEqual(['pc_fork']))
  })
})
