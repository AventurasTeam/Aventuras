// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { logRewritten } from '@/lib/actions/delta/post-commit-hook'
import { createQueryClient } from '@/lib/cache'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import { db, type Delta } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { diagnosticsHubStore } from '@/lib/stores'

import type { TurnsScope } from './group-turns'
import { useBoundariesRefresh, useTurnBoundaries, type BoundariesRead } from './use-turn-boundaries'
import { useTurnDeltas, type TurnDeltasRead } from './use-turn-deltas'
import { __setDeltaLogReads, deltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import { DELTA_LOG_REFRESH_MS } from '../delta-log/use-delta-log-refresh'
import { storyDelta } from '../stories/delta-fixtures'
import { runScope, storyRun, turnScope } from '../stories/turn-fixtures'

// The real package reaches react-native's Flow source.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
const database = vi.hoisted(() => ({ readTurnDeltas: vi.fn() }))
vi.mock('@/lib/history', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...database,
}))

type TurnDeltasQuery = Parameters<DeltaLogReads['turnDeltas']>[0]
type Props = { scope: TurnsScope; read: BoundariesRead | null }

const boundary = (
  entryId: string,
  position: number,
  kind: TurnBoundary['kind'],
  createPosition: number | null,
): TurnBoundary => ({
  entryId,
  position,
  kind,
  createPosition,
  createActionId: createPosition === null ? null : `act_${entryId}`,
})

const ROWS: readonly TurnBoundary[] = [
  boundary('opening', 1, 'opening', null),
  boundary('ask_1', 2, 'user_action', 1),
  boundary('reply_1', 3, 'ai_reply', 2),
  boundary('ask_2', 4, 'user_action', 9),
  boundary('reply_2', 5, 'ai_reply', 10),
]
const READ: BoundariesRead = {
  issuedAt: 1,
  rows: ROWS,
  byId: new Map(ROWS.map((row) => [row.entryId, row])),
}

const TURN = storyRun({
  actionId: 'act_turn',
  anchorEntryId: 'reply_1',
  startedAt: 1_000,
  endedAt: 2_000,
})
const PASS = storyRun({
  actionId: 'act_pass',
  kind: 'periodic-classifier',
  anchorEntryId: 'reply_1',
  startedAt: 3_000,
  endedAt: 4_000,
})
const NEXT = storyRun({
  actionId: 'act_next',
  anchorEntryId: 'reply_2',
  startedAt: 5_000,
  endedAt: 6_000,
})

const row = (id: string, logPosition: number): Delta => storyDelta({ id, logPosition })
const D2 = row('d_2', 2)
const D3 = row('d_3', 3)
const idsOf = (read: TurnDeltasRead) => read.rows.map(({ id }) => id)

function swapRead() {
  const turnDeltas = vi.fn<DeltaLogReads['turnDeltas']>()
  __setDeltaLogReads({ turnDeltas })
  return turnDeltas
}

/** `seen` holds the status of every render. */
function renderDeltas(initial: Props, client = createQueryClient()) {
  const seen: TurnDeltasRead['status'][] = []
  const hook = renderHook(
    ({ scope, read }: Props) => {
      const value = useTurnDeltas(scope, read)
      seen.push(value.status)
      return value
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
      initialProps: initial,
    },
  )
  return { ...hook, seen }
}

/**
 * Over the branch's own boundaries read, kept current as the tab body keeps it. `seen` holds the
 * status and the ids of every render.
 */
function renderOverBoundaries(scope: TurnsScope) {
  const client = createQueryClient()
  const seen: string[] = []
  const hook = renderHook(
    () => {
      useBoundariesRefresh('br_main', [])
      const value = useTurnDeltas(scope, useTurnBoundaries('br_main'))
      seen.push([value.status, ...idsOf(value)].join(' '))
      return value
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  )
  return { ...hook, seen }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  __setDeltaLogReads()
  diagnosticsHubStore.reset()
})

describe('deltaLogReads.turnDeltas', () => {
  it('reads the app database, and rejects where a swap left it out', async () => {
    const query: TurnDeltasQuery = {
      branchId: 'br_main',
      actionIds: ['act_turn'],
      userEdits: { from: 1, to: null },
    }
    database.readTurnDeltas.mockResolvedValue([D2])

    await expect(deltaLogReads.turnDeltas(query)).resolves.toEqual([D2])
    expect(database.readTurnDeltas).toHaveBeenCalledExactlyOnceWith(db, query)

    __setDeltaLogReads({})
    await expect(deltaLogReads.turnDeltas(query)).rejects.toThrow(
      'deltaLogReads.turnDeltas has no stand-in',
    )
  })
})

describe('useTurnDeltas', () => {
  it.each<[string, Props, TurnDeltasQuery]>([
    [
      "a run's own, with no edits and no wait for the boundaries",
      { scope: runScope(PASS, TURN), read: null },
      { branchId: 'br_main', actionIds: ['act_pass'], userEdits: null },
    ],
    [
      "every resident run's and the edits in the turn's span",
      { scope: turnScope(TURN, PASS), read: READ },
      {
        branchId: 'br_main',
        actionIds: ['act_turn', 'act_pass'],
        userEdits: { from: 1, to: 8 },
      },
    ],
    [
      "the last turn's edits up to the head",
      { scope: turnScope(NEXT), read: READ },
      { branchId: 'br_main', actionIds: ['act_next'], userEdits: { from: 9, to: null } },
    ],
    [
      'no edits for an anchor that has no span',
      {
        scope: turnScope(storyRun({ actionId: 'act_gone', anchorEntryId: 'reply_gone' })),
        read: READ,
      },
      { branchId: 'br_main', actionIds: ['act_gone'], userEdits: null },
    ],
    [
      "a run's with no anchor, with no wait for the boundaries",
      {
        scope: turnScope(storyRun({ actionId: 'act_lone', anchorEntryId: undefined })),
        read: null,
      },
      { branchId: 'br_main', actionIds: ['act_lone'], userEdits: null },
    ],
  ])('asks for %s', async (_name, props, expected) => {
    const turnDeltas = swapRead().mockResolvedValue([D2])
    const { result } = renderDeltas(props)
    expect(result.current).toEqual({ status: 'loading', rows: [] })

    await waitFor(() => expect(result.current).toEqual({ status: 'ready', rows: [D2] }))
    expect(turnDeltas).toHaveBeenCalledExactlyOnceWith(expected)
  })

  it("waits for the boundaries at a turn's scope", async () => {
    const turnDeltas = swapRead().mockResolvedValue([D2])
    const { result, rerender } = renderDeltas({ scope: turnScope(TURN), read: null })
    act(() => logRewritten('br_main'))
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(turnDeltas).not.toHaveBeenCalled()
    expect(result.current).toEqual({ status: 'loading', rows: [] })

    rerender({ scope: turnScope(TURN), read: READ })
    await waitFor(() => expect(idsOf(result.current)).toEqual(['d_2']))
  })

  it('says so when the boundaries a turn waits for failed, and reads once they land', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const turnDeltas = vi.fn<DeltaLogReads['turnDeltas']>().mockResolvedValue([D2])
    const turnBoundaries = vi
      .fn<DeltaLogReads['turnBoundaries']>()
      .mockRejectedValueOnce(new Error('busy'))
      .mockResolvedValue([...ROWS])
    __setDeltaLogReads({ turnDeltas, turnBoundaries })
    const { result } = renderOverBoundaries(turnScope(TURN))
    await waitFor(() => expect(result.current).toEqual({ status: 'failed', rows: [] }))
    expect(turnDeltas).not.toHaveBeenCalled()

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(result.current).toEqual({ status: 'ready', rows: [D2] }))
  })

  it("says nothing of the boundaries' failure at a run's scope, which has no use for them", async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    let land: (rows: Delta[]) => void = () => {}
    __setDeltaLogReads({
      turnDeltas: () => new Promise<Delta[]>((resolve) => (land = resolve)),
      turnBoundaries: () => Promise.reject(new Error('busy')),
    })
    const { result } = renderOverBoundaries(runScope(TURN))
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1))
    await flushReads()
    expect(result.current).toEqual({ status: 'loading', rows: [] })

    await act(async () => land([D2]))
    await waitFor(() => expect(result.current).toEqual({ status: 'ready', rows: [D2] }))
  })

  it('keeps its rows while a run joins the turn, then shows that run’s too', async () => {
    let land: (rows: Delta[]) => void = () => {}
    const turnDeltas = swapRead()
      .mockResolvedValueOnce([D2])
      .mockReturnValueOnce(new Promise<Delta[]>((resolve) => (land = resolve)))
    const { result, rerender } = renderDeltas({ scope: turnScope(TURN), read: READ })
    await waitFor(() => expect(idsOf(result.current)).toEqual(['d_2']))

    rerender({ scope: turnScope(TURN, PASS), read: READ })
    expect(result.current).toEqual({ status: 'ready', rows: [D2] })
    await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(2))
    await flushReads()
    expect(result.current).toEqual({ status: 'ready', rows: [D2] })

    await act(async () => land([D3, D2]))
    await waitFor(() => expect(idsOf(result.current)).toEqual(['d_3', 'd_2']))
  })

  it.each<[string, TurnsScope]>([
    ['another turn', turnScope(NEXT)],
    ["one of the turn's runs", runScope(TURN)],
  ])('starts over for %s, whose rows those are not', async (_name, scope) => {
    swapRead()
      .mockResolvedValueOnce([D3, D2])
      .mockReturnValue(new Promise<Delta[]>(() => {}))
    const { result, rerender } = renderDeltas({ scope: turnScope(TURN), read: READ })
    await waitFor(() => expect(idsOf(result.current)).toEqual(['d_3', 'd_2']))

    rerender({ scope, read: READ })
    expect(result.current).toEqual({ status: 'loading', rows: [] })
  })

  it('reads again on a refresh, and keeps the array while the rows are the same', async () => {
    const turnDeltas = swapRead()
      .mockResolvedValueOnce([D2])
      .mockResolvedValueOnce([row('d_2', 2)])
      .mockResolvedValue([D3, D2])
    const { result } = renderDeltas({ scope: turnScope(TURN), read: READ })
    await waitFor(() => expect(idsOf(result.current)).toEqual(['d_2']))
    const { rows } = result.current

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(2))
    await flushReads()
    expect(result.current.rows).toBe(rows)

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(idsOf(result.current)).toEqual(['d_3', 'd_2']))
  })

  it('says a first read failed, logs it once, and reads again on the next refresh', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    swapRead().mockRejectedValueOnce(new Error('busy')).mockResolvedValue([D2])
    const { result } = renderDeltas({ scope: runScope(TURN), read: null })
    await waitFor(() => expect(result.current).toEqual({ status: 'failed', rows: [] }))
    expect(error).toHaveBeenCalledExactlyOnceWith('app.turn_deltas_failed', {
      branchId: 'br_main',
      error: 'busy',
    })

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(result.current).toEqual({ status: 'ready', rows: [D2] }))
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('stays failed through a retry that a later write came during, until a read lands', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    let failRetry: (reason: Error) => void = () => {}
    let land: (rows: Delta[]) => void = () => {}
    const turnDeltas = swapRead()
      .mockRejectedValueOnce(new Error('busy'))
      .mockReturnValueOnce(new Promise<Delta[]>((_, reject) => (failRetry = reject)))
      .mockReturnValueOnce(new Promise<Delta[]>((resolve) => (land = resolve)))
    const { result, seen } = renderDeltas({ scope: runScope(TURN), read: null })
    await waitFor(() => expect(result.current.status).toBe('failed'))
    const since = seen.length

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(2))
    act(() => logRewritten('br_main'))
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(turnDeltas).toHaveBeenCalledTimes(2)
    await act(async () => failRetry(new Error('busy')))
    await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(3))
    await flushReads()
    expect(seen.slice(since)).not.toContain('loading')

    await act(async () => land([D2]))
    await waitFor(() => expect(result.current).toEqual({ status: 'ready', rows: [D2] }))
  })

  it('lands a first read that a write came during, then reads once more', async () => {
    let landOlder: (rows: Delta[]) => void = () => {}
    const turnDeltas = swapRead()
      .mockReturnValueOnce(new Promise<Delta[]>((resolve) => (landOlder = resolve)))
      .mockResolvedValue([D3, D2])
    const { result, seen } = renderDeltas({ scope: runScope(TURN), read: null })
    await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(1))
    act(() => logRewritten('br_main'))
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(turnDeltas).toHaveBeenCalledTimes(1)

    await act(async () => landOlder([D2]))
    await waitFor(() => expect(idsOf(result.current)).toEqual(['d_3', 'd_2']))
    expect(turnDeltas).toHaveBeenCalledTimes(2)
    expect(seen).not.toContain('failed')
  })

  // The rows held from before the run joined come back with each retry, and would flash.
  it("stays failed through a retry of a joined run's read, with the older rows left out", async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const turnDeltas = swapRead()
      .mockResolvedValueOnce([D2])
      .mockRejectedValueOnce(new Error('busy'))
      .mockReturnValue(new Promise<Delta[]>(() => {}))
    const { result, rerender, seen } = renderDeltas({ scope: turnScope(TURN), read: READ })
    await waitFor(() => expect(idsOf(result.current)).toEqual(['d_2']))
    rerender({ scope: turnScope(TURN, PASS), read: READ })
    await waitFor(() => expect(result.current).toEqual({ status: 'failed', rows: [] }))
    const since = seen.length

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(3))
    await flushReads()
    expect(result.current).toEqual({ status: 'failed', rows: [] })
    expect(seen.slice(since)).not.toContain('ready')
  })

  it('keeps its rows through a refresh that fails', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    swapRead().mockResolvedValueOnce([D2]).mockRejectedValue(new Error('busy'))
    const { result } = renderDeltas({ scope: runScope(TURN), read: null })
    await waitFor(() => expect(idsOf(result.current)).toEqual(['d_2']))

    act(() => logRewritten('br_main'))
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1))
    await flushReads()
    expect(result.current).toEqual({ status: 'ready', rows: [D2] })
  })

  it('logs nothing for a read that fails once the section has gone', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    let fail: (reason: Error) => void = () => {}
    const turnDeltas = swapRead().mockReturnValue(
      new Promise<Delta[]>((_, reject) => (fail = reject)),
    )
    const { unmount } = renderDeltas({ scope: runScope(TURN), read: null })
    await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(1))

    unmount()
    await act(async () => fail(new Error('busy')))
    await flushReads()
    expect(error).not.toHaveBeenCalled()
  })

  it('reads again when it mounts anew, since a cached read heard no write meanwhile', async () => {
    const client = createQueryClient()
    const turnDeltas = swapRead().mockResolvedValueOnce([D2]).mockResolvedValue([D3, D2])
    const props: Props = { scope: turnScope(TURN), read: READ }
    const first = renderDeltas(props, client)
    await waitFor(() => expect(idsOf(first.result.current)).toEqual(['d_2']))
    first.unmount()

    const { result } = renderDeltas(props, client)
    expect(idsOf(result.current)).toEqual(['d_2'])
    await waitFor(() => expect(idsOf(result.current)).toEqual(['d_3', 'd_2']))
    expect(turnDeltas).toHaveBeenCalledTimes(2)
  })

  describe('while a newer turn is in the log and not yet in the boundaries', () => {
    const edit = (id: string, logPosition: number, over: Partial<Delta> = {}): Delta =>
      storyDelta({ id, logPosition, source: 'user_edit', actionId: `act_${id}`, ...over })
    const EDIT_11 = edit('d_11', 11)
    /** Fresh objects, as each read gives; written now, after the boundaries were read. */
    const withNextTurn = (): Delta[] => [
      edit('d_15', 15),
      storyDelta({ id: 'd_14', logPosition: 14, actionId: 'act_next' }),
      edit('d_12', 12, {
        op: 'create',
        targetTable: 'story_entries',
        targetId: 'ask_3',
        createdAt: Date.now(),
      }),
      { ...EDIT_11 },
    ]
    const NEXT_ROWS = [...ROWS, boundary('ask_3', 6, 'user_action', 12)]

    it("keeps its edits off the last turn when the boundaries' refresh fails", async () => {
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const turnDeltas = vi
        .fn<DeltaLogReads['turnDeltas']>()
        .mockResolvedValueOnce([EDIT_11])
        .mockImplementation(async () => withNextTurn())
      const turnBoundaries = vi
        .fn<DeltaLogReads['turnBoundaries']>()
        .mockResolvedValueOnce([...ROWS])
        .mockRejectedValue(new Error('busy'))
      __setDeltaLogReads({ turnDeltas, turnBoundaries })
      const { result } = renderOverBoundaries(turnScope(NEXT))
      await waitFor(() => expect(idsOf(result.current)).toEqual(['d_11']))

      act(() => logRewritten('br_main'))
      await waitFor(() => expect(idsOf(result.current)).toEqual(['d_14', 'd_11']))
      expect(error).toHaveBeenCalledExactlyOnceWith('app.turn_boundaries_failed', {
        branchId: 'br_main',
        error: 'busy',
      })
      const { rows } = result.current

      act(() => logRewritten('br_main'))
      await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(3))
      await flushReads()
      expect(result.current.rows).toBe(rows)
    })

    it('shows them at no point when the deltas land first, the span’s end included', async () => {
      let landBoundaries: (rows: TurnBoundary[]) => void = () => {}
      let landDeltas: (rows: Delta[]) => void = () => {}
      const turnDeltas = vi
        .fn<DeltaLogReads['turnDeltas']>()
        .mockResolvedValueOnce([EDIT_11])
        .mockImplementationOnce(async () => withNextTurn())
        .mockReturnValueOnce(new Promise<Delta[]>((resolve) => (landDeltas = resolve)))
      __setDeltaLogReads({
        turnDeltas,
        turnBoundaries: vi
          .fn<DeltaLogReads['turnBoundaries']>()
          .mockResolvedValueOnce([...ROWS])
          .mockReturnValueOnce(
            new Promise<TurnBoundary[]>((resolve) => (landBoundaries = resolve)),
          ),
      })
      const { result, seen } = renderOverBoundaries(turnScope(NEXT))
      await waitFor(() => expect(idsOf(result.current)).toEqual(['d_11']))

      act(() => logRewritten('br_main'))
      await waitFor(() => expect(idsOf(result.current)).toEqual(['d_14', 'd_11']))
      expect(turnDeltas).toHaveBeenCalledTimes(2)
      const { rows } = result.current

      await act(async () => landBoundaries(NEXT_ROWS))
      await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(3))
      expect(turnDeltas).toHaveBeenLastCalledWith({
        branchId: 'br_main',
        actionIds: ['act_next'],
        userEdits: { from: 9, to: 11 },
      })
      await flushReads()
      expect(result.current.rows).toBe(rows)

      await act(async () => landDeltas(withNextTurn().filter(({ id }) => /^d_1[14]$/.test(id))))
      await flushReads()
      expect(result.current.rows).toBe(rows)
      const shown = seen.filter((state, index) => state !== seen[index - 1])
      expect(shown).toEqual(['loading', 'ready d_11', 'ready d_14 d_11'])
    })

    // The rows read while the span was still open are cached under the key the reversal goes back to.
    it('shows them at no point once that turn is reversed either', async () => {
      let log: Delta[] = [EDIT_11]
      let landBoundaries: (rows: TurnBoundary[]) => void = () => {}
      const turnDeltas = vi
        .fn<DeltaLogReads['turnDeltas']>()
        .mockImplementation(async ({ userEdits }) =>
          log.filter(({ logPosition }) => logPosition <= (userEdits?.to ?? 99)),
        )
      __setDeltaLogReads({
        turnDeltas,
        turnBoundaries: vi
          .fn<DeltaLogReads['turnBoundaries']>()
          .mockResolvedValueOnce([...ROWS])
          .mockReturnValueOnce(new Promise<TurnBoundary[]>((resolve) => (landBoundaries = resolve)))
          .mockResolvedValue([...ROWS]),
      })
      const { result, seen } = renderOverBoundaries(turnScope(NEXT))
      await waitFor(() => expect(idsOf(result.current)).toEqual(['d_11']))

      log = withNextTurn().filter(({ id }) => id !== 'd_14')
      act(() => logRewritten('br_main'))
      await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(2))
      await flushReads()
      await act(async () => landBoundaries(NEXT_ROWS))
      await waitFor(() => expect(turnDeltas).toHaveBeenCalledTimes(3))
      await flushReads()

      log = [EDIT_11]
      act(() => logRewritten('br_main'))
      await waitFor(() =>
        expect(turnDeltas).toHaveBeenLastCalledWith({
          branchId: 'br_main',
          actionIds: ['act_next'],
          userEdits: { from: 9, to: null },
        }),
      )
      await flushReads()
      const shown = seen.filter((state, index) => state !== seen[index - 1])
      expect(shown).toEqual(['loading', 'ready d_11'])
    })

    it('keeps a redone turn off too, whose create has the time it was first written', async () => {
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const redone = withNextTurn().map((delta) => ({ ...delta, createdAt: 1 }))
      __setDeltaLogReads({
        turnDeltas: vi
          .fn<DeltaLogReads['turnDeltas']>()
          .mockResolvedValueOnce([EDIT_11])
          .mockResolvedValue(redone),
        turnBoundaries: vi
          .fn<DeltaLogReads['turnBoundaries']>()
          .mockResolvedValueOnce([...ROWS])
          .mockRejectedValue(new Error('busy')),
      })
      const { result } = renderOverBoundaries(turnScope(NEXT))
      await waitFor(() => expect(idsOf(result.current)).toEqual(['d_11']))

      act(() => logRewritten('br_main'))
      await waitFor(() => expect(error).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(idsOf(result.current)).toEqual(['d_14', 'd_11']))
    })

    it("leaves a run's own rows as they are", async () => {
      swapRead().mockResolvedValue([row('d_14', 14), ...withNextTurn().slice(2, 3)])
      const { result } = renderDeltas({ scope: runScope(NEXT), read: READ })
      await waitFor(() => expect(idsOf(result.current)).toEqual(['d_14', 'd_12']))
    })
  })
})
