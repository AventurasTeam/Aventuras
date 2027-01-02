// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import type { PipelineAction } from '@/lib/actions'
import { logRewritten } from '@/lib/actions/delta/post-commit-hook'
import { createQueryClient } from '@/lib/cache'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import { db } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { __resetBus, pipelineEventBus } from '@/lib/pipeline'

import { useBoundariesFailed, useBoundariesRefresh, useTurnBoundaries } from './use-turn-boundaries'
import { __setDeltaLogReads, deltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import { DELTA_LOG_REFRESH_MS } from '../delta-log/use-delta-log-refresh'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

const database = vi.hoisted(() => ({
  readTurnBoundaries: vi.fn(),
  readTurnAt: vi.fn(),
  readEntryPosition: vi.fn(),
}))
vi.mock('@/lib/history', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...database,
}))

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type Named = Parameters<typeof useBoundariesRefresh>[1]
type Props = { branchId: string | null; named: Named }

const OPENING: TurnBoundary = {
  entryId: 'entry_1',
  position: 1,
  kind: 'opening',
  createPosition: null,
  createActionId: null,
}
const REPLY: TurnBoundary = {
  entryId: 'entry_3',
  position: 3,
  kind: 'ai_reply',
  createPosition: 2,
  createActionId: 'act_reply_3',
}
const NONE_NAMED: Named = []

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  __setDeltaLogReads()
  __resetBus()
})

function emitWrite(kind: PipelineAction['kind']): void {
  pipelineEventBus.emit({ type: 'delta_emitted', action: { kind } as PipelineAction })
}

function swapBoundaries() {
  const turnBoundaries = vi.fn<DeltaLogReads['turnBoundaries']>()
  __setDeltaLogReads({ turnBoundaries })
  return turnBoundaries
}

/** The tab body's two hooks together: the refresh and a reader of its own. */
function renderBody({
  branchId = 'br_main',
  client = createQueryClient(),
  navigation = stubNavigation(true),
}: {
  branchId?: string | null
  client?: QueryClient
  navigation?: ReturnType<typeof stubNavigation>
} = {}) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </NavigationContext.Provider>
  )
  return renderHook(
    (props: Props) => {
      useBoundariesRefresh(props.branchId, props.named)
      return useTurnBoundaries(props.branchId)
    },
    { wrapper, initialProps: { branchId, named: NONE_NAMED } as Props },
  )
}

describe('deltaLogReads.turnBoundaries', () => {
  it('reads the app database, and rejects where a swapped-in set lacks it', async () => {
    database.readTurnBoundaries.mockResolvedValue([OPENING])

    await expect(deltaLogReads.turnBoundaries('br_main')).resolves.toEqual([OPENING])
    expect(database.readTurnBoundaries).toHaveBeenCalledExactlyOnceWith(db, 'br_main')

    __setDeltaLogReads({})
    await expect(deltaLogReads.turnBoundaries('br_main')).rejects.toThrow(
      'deltaLogReads.turnBoundaries has no stand-in',
    )
  })

  it("reads one entry's turn and position from the app database", async () => {
    database.readTurnAt.mockResolvedValue([REPLY])
    database.readEntryPosition.mockResolvedValue(3)

    await expect(deltaLogReads.turnAt('br_main', 'entry_3')).resolves.toEqual([REPLY])
    await expect(deltaLogReads.entryPosition('br_main', 'entry_3')).resolves.toBe(3)

    expect(database.readTurnAt).toHaveBeenCalledExactlyOnceWith(db, 'br_main', 'entry_3')
    expect(database.readEntryPosition).toHaveBeenCalledExactlyOnceWith(db, 'br_main', 'entry_3')
  })

  it("answers a story's from the record it was given, as it stands at the read", async () => {
    const boundaries: Record<string, readonly TurnBoundary[]> = { br_main: [OPENING] }
    const { reads, setFailing } = createDeltaLogStoryReads([], {}, boundaries)

    await expect(reads.turnBoundaries('br_main')).resolves.toEqual([OPENING])
    await expect(reads.turnBoundaries('br_fork')).resolves.toEqual([])
    boundaries.br_main = [OPENING, REPLY]
    await expect(reads.turnBoundaries('br_main')).resolves.toEqual([OPENING, REPLY])

    setFailing(true)
    await expect(reads.turnBoundaries('br_main')).rejects.toThrow('the story database is closed')
  })
})

describe('useTurnBoundaries', () => {
  it('is null until the first read lands, then holds its rows and indexes them by entry', async () => {
    let land: (rows: TurnBoundary[]) => void = () => {}
    const read = swapBoundaries().mockReturnValue(
      new Promise<TurnBoundary[]>((resolve) => (land = resolve)),
    )
    const { result } = renderBody()
    await flushReads()
    expect(result.current).toBeNull()

    await act(async () => land([OPENING, REPLY]))

    await waitFor(() => expect(result.current?.rows).toEqual([OPENING, REPLY]))
    expect(result.current?.byId.get('entry_3')).toEqual(REPLY)
    expect(result.current?.byId.has('entry_9')).toBe(false)
    // Two readers in the body, one read.
    expect(read).toHaveBeenCalledExactlyOnceWith('br_main')
  })

  // Entry removal is decided from this: a read says nothing of what was written after it began.
  it('stamps a read with the time it was issued, not the time it landed', async () => {
    let land: (rows: TurnBoundary[]) => void = () => {}
    const read = swapBoundaries().mockReturnValue(
      new Promise<TurnBoundary[]>((resolve) => (land = resolve)),
    )
    const before = Date.now()
    const { result } = renderBody()
    await waitFor(() => expect(read).toHaveBeenCalled())
    const issuedBy = Date.now()
    await flushReads()

    await act(async () => land([OPENING]))

    await waitFor(() => expect(result.current).not.toBeNull())
    expect(result.current?.issuedAt).toBeGreaterThanOrEqual(before)
    expect(result.current?.issuedAt).toBeLessThanOrEqual(issuedBy)
  })

  it('keys its query by the branch, and reads nothing with none, a refresh included', async () => {
    const read = swapBoundaries().mockResolvedValue([OPENING])
    const client = createQueryClient()
    const { result, rerender } = renderBody({ branchId: null, client })
    act(() => logRewritten('br_main'))
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(result.current).toBeNull()
    expect(read).not.toHaveBeenCalled()

    rerender({ branchId: 'br_fork', named: NONE_NAMED })

    await waitFor(() => expect(result.current?.rows).toEqual([OPENING]))
    expect(client.getQueryState(['turn-boundaries', 'br_fork'])?.status).toBe('success')
  })

  // The other branch's rows lack this one's entries, which would read as removed.
  it('holds nothing from the branch before while the next one is read', async () => {
    let land: (rows: TurnBoundary[]) => void = () => {}
    const fork = new Promise<TurnBoundary[]>((resolve) => (land = resolve))
    swapBoundaries().mockImplementation((branchId) =>
      branchId === 'br_fork' ? fork : Promise.resolve([OPENING]),
    )
    const { result, rerender } = renderBody()
    await waitFor(() => expect(result.current?.rows).toEqual([OPENING]))

    rerender({ branchId: 'br_fork', named: NONE_NAMED })
    expect(result.current).toBeNull()
    await flushReads()
    expect(result.current).toBeNull()

    await act(async () => land([REPLY]))
    await waitFor(() => expect(result.current?.rows).toEqual([REPLY]))
  })

  it('reads again on a remount, since a closed tab heard no write', async () => {
    const client = createQueryClient()
    const read = swapBoundaries().mockResolvedValueOnce([OPENING])
    const first = renderBody({ client })
    await waitFor(() => expect(first.result.current?.rows).toEqual([OPENING]))
    first.unmount()
    read.mockResolvedValue([OPENING, REPLY])

    const second = renderBody({ client })

    expect(second.result.current?.rows).toEqual([OPENING])
    await waitFor(() => expect(second.result.current?.rows).toEqual([OPENING, REPLY]))
  })

  it('stays null after a first read that failed, logged once, and reads again on a refresh', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const read = swapBoundaries()
      .mockRejectedValueOnce(new Error('busy'))
      .mockResolvedValue([OPENING])
    const { result } = renderBody()
    await waitFor(() => expect(error).toHaveBeenCalled())
    await flushReads()
    expect(result.current).toBeNull()
    expect(read).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledExactlyOnceWith('app.turn_boundaries_failed', {
      branchId: 'br_main',
      error: 'busy',
    })

    act(() => logRewritten('br_main'))

    await waitFor(() => expect(result.current?.rows).toEqual([OPENING]))
  })

  it('says a first read failed until one lands, and never reads for itself', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const client = createQueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    const read = swapBoundaries().mockRejectedValueOnce(new Error('busy'))
    const failed = renderHook(() => useBoundariesFailed('br_main'), { wrapper })
    await flushReads()
    expect(read).not.toHaveBeenCalled()
    expect(failed.result.current).toBe(false)

    const body = renderBody({ client })
    await waitFor(() => expect(failed.result.current).toBe(true))

    read.mockResolvedValueOnce([OPENING])
    act(() => logRewritten('br_main'))
    await waitFor(() => expect(body.result.current?.rows).toEqual([OPENING]))
    expect(failed.result.current).toBe(false)

    // A later failure keeps the good read, so there is nothing to say.
    read.mockRejectedValueOnce(new Error('busy'))
    act(() => logRewritten('br_main'))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3))
    await flushReads()
    expect(failed.result.current).toBe(false)
  })

  /** The failed flag and every value it rendered with, beside a body that does the reads. */
  function renderFailed() {
    const client = createQueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    const seen: boolean[] = []
    const failed = renderHook(
      () => {
        const value = useBoundariesFailed('br_main')
        seen.push(value)
        return value
      },
      { wrapper },
    )
    renderBody({ client })
    return { failed, seen }
  }

  it('stays failed through a retry that a later write came during, until a read lands', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    let failRetry: (reason: Error) => void = () => {}
    let land: (rows: TurnBoundary[]) => void = () => {}
    const read = swapBoundaries()
      .mockRejectedValueOnce(new Error('busy'))
      .mockReturnValueOnce(new Promise<TurnBoundary[]>((_, reject) => (failRetry = reject)))
      .mockReturnValueOnce(new Promise<TurnBoundary[]>((resolve) => (land = resolve)))
    const { failed, seen } = renderFailed()
    await waitFor(() => expect(failed.result.current).toBe(true))
    const since = seen.length

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    act(() => logRewritten('br_main'))
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(read).toHaveBeenCalledTimes(2)
    await act(async () => failRetry(new Error('busy')))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3))
    await flushReads()
    expect(failed.result.current).toBe(true)
    expect(seen.slice(since)).not.toContain(false)

    await act(async () => land([OPENING]))
    await waitFor(() => expect(failed.result.current).toBe(false))
  })

  it('keeps the last good read through a refresh that failed', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    swapBoundaries().mockResolvedValueOnce([OPENING]).mockRejectedValue(new Error('busy'))
    const { result } = renderBody()
    await waitFor(() => expect(result.current).not.toBeNull())
    const held = result.current

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1))
    await flushReads()

    expect(result.current).toBe(held)
  })
})

describe('useBoundariesRefresh', () => {
  it('reads again after a burst of writes', async () => {
    swapBoundaries().mockResolvedValueOnce([OPENING]).mockResolvedValue([OPENING, REPLY])
    const { result } = renderBody()
    await waitFor(() => expect(result.current?.rows).toEqual([OPENING]))

    act(() => logRewritten('br_main'))

    await waitFor(() => expect(result.current?.rows).toEqual([OPENING, REPLY]))
  })

  it("reads again for a turn's reply, and for no other write of the turn", async () => {
    const read = swapBoundaries()
      .mockResolvedValueOnce([OPENING])
      .mockResolvedValue([OPENING, REPLY])
    const { result } = renderBody()
    await waitFor(() => expect(result.current?.rows).toEqual([OPENING]))

    act(() => {
      emitWrite('bumpAwarenessRetrieval')
      emitWrite('updateStoryEntryMetadata')
    })
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(read).toHaveBeenCalledTimes(1)

    act(() => emitWrite('createStoryEntry'))
    await waitFor(() => expect(result.current?.rows).toEqual([OPENING, REPLY]))
  })

  // The tree has no names until one lands, and no retry of its own.
  it('reads again after any write while its first read has failed', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const read = swapBoundaries()
      .mockRejectedValueOnce(new Error('busy'))
      .mockResolvedValue([OPENING])
    const { result } = renderBody()
    await waitFor(() => expect(logger.error).toHaveBeenCalled())
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(read).toHaveBeenCalledTimes(1)

    act(() => emitWrite('bumpAwarenessRetrieval'))
    await waitFor(() => expect(result.current?.rows).toEqual([OPENING]))
  })

  it('lands a first read that a write came during, then reads once more', async () => {
    let landOlder: (rows: TurnBoundary[]) => void = () => {}
    let landNewer: (rows: TurnBoundary[]) => void = () => {}
    const read = swapBoundaries()
      .mockReturnValueOnce(new Promise<TurnBoundary[]>((resolve) => (landOlder = resolve)))
      .mockReturnValueOnce(new Promise<TurnBoundary[]>((resolve) => (landNewer = resolve)))
    const { result } = renderBody()
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    act(() => logRewritten('br_main'))
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(read).toHaveBeenCalledTimes(1)

    await act(async () => landOlder([OPENING]))
    await waitFor(() => expect(result.current?.rows).toEqual([OPENING]))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await act(async () => landNewer([OPENING, REPLY]))
    await waitFor(() => expect(result.current?.rows).toEqual([OPENING, REPLY]))
  })

  it('reads once on a burst that two hubs hear', async () => {
    const lands: ((rows: TurnBoundary[]) => void)[] = []
    const read = swapBoundaries().mockImplementation(
      () => new Promise<TurnBoundary[]>((resolve) => lands.push(resolve)),
    )
    const client = createQueryClient()
    const hubs = [renderBody({ client }), renderBody({ client })]
    await act(async () => lands[0]([OPENING]))
    for (const { result } of hubs) await waitFor(() => expect(result.current).not.toBeNull())
    expect(read).toHaveBeenCalledTimes(1)

    act(() => logRewritten('br_main'))
    // Still in flight when the second hub refreshes, as a database read is.
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(read).toHaveBeenCalledTimes(2)
    await act(async () => lands[1]([OPENING, REPLY]))
    for (const { result } of hubs)
      await waitFor(() => expect(result.current?.rows).toEqual([OPENING, REPLY]))
    await flushReads()
    expect(read).toHaveBeenCalledTimes(2)
  })

  /** The body with its first read held, and a rerender that names one entry. */
  async function renderHeld(options: Parameters<typeof renderBody>[0] = {}) {
    const read = swapBoundaries().mockResolvedValue([OPENING])
    const { result, rerender } = renderBody(options)
    await waitFor(() => expect(result.current).not.toBeNull())
    const issuedAt = result.current?.issuedAt ?? 0
    const name = (entryId: string, knownAt: number | null) =>
      rerender({ branchId: 'br_main', named: [{ entryId, knownAt }] })
    return { read, issuedAt, name }
  }

  it('reads again for an entry the held read lacks and may predate', async () => {
    const { read, issuedAt, name } = await renderHeld()

    name('entry_9', issuedAt)
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await flushReads()
    expect(read).toHaveBeenCalledTimes(2)
  })

  // A clock that stepped back leaves every read before the entry's time.
  it('reads once for it, whatever that read says, and again for another entry', async () => {
    const { read, issuedAt, name } = await renderHeld()

    name('entry_9', issuedAt + 60_000)
    await flushReads()
    name('entry_9', issuedAt + 60_000)
    await flushReads()
    expect(read).toHaveBeenCalledTimes(2)

    name('entry_10', issuedAt + 60_000)
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3))
  })

  it.each<[string, string, (issuedAt: number) => number | null]>([
    ['the held read has', 'entry_1', (issuedAt) => issuedAt + 60_000],
    ['the held read was issued after', 'entry_9', (issuedAt) => issuedAt - 1],
    ['a run in flight names, not known yet', 'entry_9', () => null],
  ])('reads nothing for an entry %s', async (_, entryId, knownAt) => {
    const { read, issuedAt, name } = await renderHeld()

    name(entryId, knownAt(issuedAt))
    await flushReads()

    expect(read).toHaveBeenCalledTimes(1)
  })

  it('waits until the hub shows again while another screen covers it', async () => {
    const navigation = stubNavigation(false)
    const { read, issuedAt, name } = await renderHeld({ navigation })
    name('entry_9', issuedAt)
    await flushReads()
    expect(read).toHaveBeenCalledTimes(1)

    act(() => navigation.emit('focus'))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  })
})
