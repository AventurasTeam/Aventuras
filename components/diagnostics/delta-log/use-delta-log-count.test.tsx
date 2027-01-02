// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { logRewritten } from '@/lib/actions/delta/post-commit-hook'
import { createQueryClient } from '@/lib/cache'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import { db } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { DeltaLogFilters, DeltaLogScope } from '@/lib/history'
import { diagnosticsHubStore } from '@/lib/stores'

import { DeltaLogBadge } from './delta-log-badge'
import { __setDeltaLogReads, deltaLogReads, type DeltaLogReads } from './reads'
import { useDeltaLogCount } from './use-delta-log-count'
import { DELTA_LOG_REFRESH_MS } from './use-delta-log-refresh'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'

// The real package reaches react-native's Flow source.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

const database = vi.hoisted(() => ({
  loadDeltaLogPage: vi.fn(),
  countDeltaLogThrough: vi.fn(),
  countDeltaLog: vi.fn(),
  readDeltaRow: vi.fn(),
  loadDeltaNameMap: vi.fn(),
  loadDeltaLookups: vi.fn(),
}))
vi.mock('@/lib/history', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...database,
}))
// Stubbed: the pill ships icons the unit bundler can't load, and only what it is handed matters.
vi.mock('../tab-badge', () => ({
  HubTabBadge: ({ tab, count, tone }: { tab: string; count: number; tone: string }) => (
    <output>{`${tab} ${count} ${tone}`}</output>
  ),
}))

const MAIN: DeltaLogScope = { kind: 'branch', branchId: 'br_main' }
const ALL: DeltaLogScope = { kind: 'story', branchIds: ['br_main', 'br_fork'] }

const FIXTURE: HubStoryFixture = {
  stories: [{ id: 's1', currentBranchId: 'br_main' }],
  branches: [
    {
      id: 'br_main',
      storyId: 's1',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
    {
      id: 'br_fork',
      storyId: 's1',
      name: 'fork-1',
      parentBranchId: 'br_main',
      forkEntryId: 'e_1',
      createdAt: 2,
    },
  ],
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  __setDeltaLogReads()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
})

function swapCount() {
  const count = vi.fn<DeltaLogReads['count']>()
  __setDeltaLogReads({ count })
  return count
}

function withClient(client = createQueryClient()) {
  return function Client({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
}

function renderCount(initial: DeltaLogScope | null) {
  return renderHook(({ scope }: { scope: DeltaLogScope | null }) => useDeltaLogCount(scope).count, {
    wrapper: withClient(),
    initialProps: { scope: initial },
  })
}

describe('deltaLogReads', () => {
  it('rejects a read that has no stand-in, naming it', async () => {
    __setDeltaLogReads({ count: async () => 3 })

    await expect(deltaLogReads.count(MAIN)).resolves.toBe(3)
    await expect(deltaLogReads.nameMap('br_main')).rejects.toThrow('deltaLogReads.nameMap')
  })

  it('leaves each read it was not handed failing, whatever was swapped in before', async () => {
    const filters: DeltaLogFilters = {
      sources: null,
      tables: null,
      since: null,
      actionId: null,
      text: null,
    }
    const through = { createdAt: 9, logPosition: 9, branchId: 'br_main', id: 'd_9' }
    const refs = { targets: [], rows: [], entries: [], chapters: [] }
    __setDeltaLogReads({ count: async () => 3 })

    __setDeltaLogReads({})

    await expect(deltaLogReads.page({ scope: MAIN, filters, cursor: null })).rejects.toThrow(
      'deltaLogReads.page has no stand-in',
    )
    await expect(deltaLogReads.countThrough({ scope: MAIN, filters, through })).rejects.toThrow(
      'deltaLogReads.countThrough has no stand-in',
    )
    await expect(deltaLogReads.count(MAIN)).rejects.toThrow('deltaLogReads.count has no stand-in')
    await expect(deltaLogReads.row('br_main', 'd_9')).rejects.toThrow(
      'deltaLogReads.row has no stand-in',
    )
    await expect(deltaLogReads.nameMap('br_main')).rejects.toThrow(
      'deltaLogReads.nameMap has no stand-in',
    )
    await expect(deltaLogReads.lookups('br_main', refs)).rejects.toThrow(
      'deltaLogReads.lookups has no stand-in',
    )
  })

  it('reads the app database again once called with nothing', async () => {
    const filters: DeltaLogFilters = {
      sources: null,
      tables: null,
      since: null,
      actionId: null,
      text: null,
    }
    const through = { createdAt: 9, logPosition: 9, branchId: 'br_main', id: 'd_9' }
    const text = { tables: ['lore'], targets: [], paths: {} } as const
    const refs = { targets: [], rows: ['char_kael'], entries: [], chapters: [] }
    database.countDeltaLog.mockResolvedValue(8)
    __setDeltaLogReads({ count: async () => 3 })

    __setDeltaLogReads()

    await expect(deltaLogReads.count(MAIN)).resolves.toBe(8)
    expect(database.countDeltaLog).toHaveBeenCalledExactlyOnceWith(db, MAIN)
    void deltaLogReads.page({ scope: ALL, filters, cursor: through, limit: 7 })
    expect(database.loadDeltaLogPage).toHaveBeenCalledExactlyOnceWith(db, {
      scope: ALL,
      filters,
      cursor: through,
      limit: 7,
    })
    void deltaLogReads.countThrough({ scope: ALL, filters, through })
    expect(database.countDeltaLogThrough).toHaveBeenCalledExactlyOnceWith(db, {
      scope: ALL,
      filters,
      through,
    })
    void deltaLogReads.row('br_main', 'd_9', text)
    expect(database.readDeltaRow).toHaveBeenCalledExactlyOnceWith(db, 'br_main', 'd_9', text)
    void deltaLogReads.nameMap('br_fork')
    expect(database.loadDeltaNameMap).toHaveBeenCalledExactlyOnceWith(db, 'br_fork')
    void deltaLogReads.lookups('br_fork', refs)
    expect(database.loadDeltaLookups).toHaveBeenCalledExactlyOnceWith(db, 'br_fork', refs)
  })
})

describe('useDeltaLogCount', () => {
  it('is null until the first read lands, then its count', async () => {
    let land: (count: number) => void = () => {}
    const count = swapCount().mockReturnValue(new Promise<number>((resolve) => (land = resolve)))
    const { result } = renderCount(MAIN)
    await flushReads()
    expect(result.current).toBeNull()

    await act(async () => land(7))

    await waitFor(() => expect(result.current).toBe(7))
    expect(count).toHaveBeenCalledExactlyOnceWith(MAIN)
  })

  it('keys its query by the branches the scope reads', () => {
    swapCount().mockResolvedValue(7)
    const client = createQueryClient()

    renderHook(() => useDeltaLogCount(ALL), { wrapper: withClient(client) })

    expect(
      client
        .getQueryCache()
        .getAll()
        .map((query) => query.queryKey),
    ).toStrictEqual([['delta-log-count', 'br_main', 'br_fork']])
  })

  it('reads nothing for a null scope, a refresh included', async () => {
    const count = swapCount().mockResolvedValue(7)
    const { result } = renderCount(null)

    act(() => logRewritten('br_main'))
    await flushReads(DELTA_LOG_REFRESH_MS)

    expect(result.current).toBeNull()
    expect(count).not.toHaveBeenCalled()
  })

  it('counts again on a refresh, and keeps the last count through a failed read', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const count = swapCount()
      .mockResolvedValueOnce(12)
      .mockRejectedValueOnce(new Error('busy'))
      .mockResolvedValue(13)
    const { result } = renderCount(ALL)
    await waitFor(() => expect(result.current).toBe(12))

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(error).toHaveBeenCalled())
    await flushReads()
    expect(error).toHaveBeenCalledExactlyOnceWith('app.delta_log_count_failed', {
      branchIds: ['br_main', 'br_fork'],
      error: 'busy',
    })
    expect(result.current).toBe(12)

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(result.current).toBe(13))
    expect(count).toHaveBeenCalledTimes(3)
  })

  // The strip's badge and the tab's empty state count the same scope.
  it('shares one read, and one log line, between two readers of a scope', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const count = swapCount().mockRejectedValueOnce(new Error('busy')).mockResolvedValue(7)
    const { result } = renderHook(
      () => ({ badge: useDeltaLogCount(MAIN).count, tab: useDeltaLogCount(MAIN).count }),
      { wrapper: withClient() },
    )
    await waitFor(() => expect(error).toHaveBeenCalled())
    await flushReads()
    expect(error).toHaveBeenCalledTimes(1)
    expect(count).toHaveBeenCalledTimes(1)
    expect(result.current).toStrictEqual({ badge: null, tab: null })

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(result.current).toStrictEqual({ badge: 7, tab: 7 }))
  })

  it('shows a count that a write came during, then counts once more', async () => {
    let landOlder: (count: number) => void = () => {}
    const count = swapCount()
      .mockReturnValueOnce(new Promise<number>((resolve) => (landOlder = resolve)))
      .mockReturnValue(new Promise<number>(() => {}))
    const { result } = renderCount(MAIN)
    await waitFor(() => expect(count).toHaveBeenCalledTimes(1))
    act(() => logRewritten('br_main'))
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(count).toHaveBeenCalledTimes(1)

    await act(async () => landOlder(7))
    await waitFor(() => expect(result.current).toBe(7))
    await flushReads()
    expect(count).toHaveBeenCalledTimes(2)
  })

  // On real timers: each reader has its own, and what runs between the two is what counts.
  it('counts once on a burst that two readers hear', async () => {
    const lands: ((count: number) => void)[] = []
    const count = swapCount().mockImplementation(
      () => new Promise<number>((resolve) => lands.push(resolve)),
    )
    const { result } = renderHook(
      () => ({ badge: useDeltaLogCount(MAIN).count, tab: useDeltaLogCount(MAIN).count }),
      { wrapper: withClient() },
    )
    await act(async () => lands[0](7))
    await waitFor(() => expect(result.current).toStrictEqual({ badge: 7, tab: 7 }))
    expect(count).toHaveBeenCalledTimes(1)

    act(() => logRewritten('br_main'))
    // Still in flight when the second reader refreshes, as a database read is.
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(count).toHaveBeenCalledTimes(2)
    await act(async () => lands[1](8))
    await waitFor(() => expect(result.current).toStrictEqual({ badge: 8, tab: 8 }))
    await flushReads()
    expect(count).toHaveBeenCalledTimes(2)
  })

  it('logs nothing for a count that fails once its readers have gone', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    let fail: (reason: Error) => void = () => {}
    const count = swapCount().mockReturnValue(new Promise<number>((_, reject) => (fail = reject)))
    const { unmount } = renderCount(MAIN)
    await waitFor(() => expect(count).toHaveBeenCalledTimes(1))

    unmount()
    await act(async () => fail(new Error('busy')))
    await flushReads()
    expect(error).not.toHaveBeenCalled()
  })

  // Each reader hears the burst, and the later one joins the read of the earlier one.
  it('logs a refresh that fails once for its two readers', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const count = swapCount().mockResolvedValue(7)
    const { result } = renderHook(
      () => ({ badge: useDeltaLogCount(MAIN).count, tab: useDeltaLogCount(MAIN).count }),
      { wrapper: withClient() },
    )
    await waitFor(() => expect(result.current).toStrictEqual({ badge: 7, tab: 7 }))
    let fail: (reason: Error) => void = () => {}
    count.mockReturnValue(new Promise<number>((_, reject) => (fail = reject)))

    act(() => logRewritten('br_main'))
    // Still in flight when the second reader refreshes, as a database read is.
    await flushReads(DELTA_LOG_REFRESH_MS)
    await act(async () => fail(new Error('busy')))
    await flushReads()

    expect(error).toHaveBeenCalledTimes(1)
    expect(result.current).toStrictEqual({ badge: 7, tab: 7 })
  })

  it('counts a scope again when it comes back, since it heard no refresh meanwhile', async () => {
    let onMain = 12
    const count = swapCount().mockImplementation(async (scope) =>
      scope.kind === 'story' ? 40 : onMain,
    )
    const { result, rerender } = renderCount(MAIN)
    await waitFor(() => expect(result.current).toBe(12))
    rerender({ scope: ALL })
    await waitFor(() => expect(result.current).toBe(40))
    onMain = 15

    rerender({ scope: MAIN })

    await waitFor(() => expect(result.current).toBe(15))
    expect(count).toHaveBeenCalledTimes(3)
  })
})

describe('DeltaLogBadge', () => {
  it("shows the slot's scope, neutral, and nothing until a story is ready", async () => {
    const count = swapCount().mockImplementation(async (scope) => (scope.kind === 'story' ? 19 : 0))
    diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
    const { container } = render(<DeltaLogBadge />, { wrapper: withClient() })
    await flushReads()
    expect(container.innerHTML).toBe('')
    expect(count).not.toHaveBeenCalled()

    await act(() =>
      diagnosticsHubStore.selectFromParam({ kind: 'branch', branchId: 'br_main' }, HUB_STORY_DB),
    )
    // A count of none is still a count.
    expect(await screen.findByText('deltas 0 neutral')).not.toBeNull()

    act(() => diagnosticsHubStore.setSlot('deltas', (slot) => ({ ...slot, scope: 'all' })))
    expect(await screen.findByText('deltas 19 neutral')).not.toBeNull()
    expect(count).toHaveBeenLastCalledWith({ kind: 'story', branchIds: ['br_main', 'br_fork'] })

    act(() => {
      diagnosticsHubStore.setSlot('deltas', (slot) => ({ ...slot, scope: 'branch' }))
      diagnosticsHubStore.pickBranch('br_fork')
    })
    await waitFor(() =>
      expect(count).toHaveBeenLastCalledWith({ kind: 'branch', branchId: 'br_fork' }),
    )
    // Landed too: TanStack's own timer would else outlive the file's window.
    expect(await screen.findByText('deltas 0 neutral')).not.toBeNull()
  })
})
