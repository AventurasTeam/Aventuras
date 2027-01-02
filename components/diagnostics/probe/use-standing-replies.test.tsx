// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import type { PipelineAction } from '@/lib/actions'
import { createQueryClient } from '@/lib/cache'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  logger,
  turnCaptureSink,
} from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { __resetBus, pipelineEventBus } from '@/lib/pipeline'
import { diagnosticsHubStore, generationStore, type RunState } from '@/lib/stores'

import { notInStoryNow, type StandingFacts } from './standing'
import { useStandingFacts, useStandingRefresh } from './use-standing-replies'
import { __setDeltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import { DELTA_LOG_REFRESH_MS } from '../delta-log/use-delta-log-refresh'
import { atTime, T0 } from '../stories/at-time'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const REPLY: TurnBoundary = {
  entryId: 'entry_47',
  position: 47,
  kind: 'ai_reply',
  createPosition: 91,
  createActionId: 'act_good',
}

const TAKE = { actionId: 'act_take', branchId: 'br_main', capturedAt: T0 }

/** One story on `br_main`, with the branches named. */
function storyOf(...branchIds: string[]): HubStoryFixture {
  return {
    stories: [{ id: 'story_tower', currentBranchId: 'br_main' }],
    branches: branchIds.map((id, index) => ({
      id,
      storyId: 'story_tower',
      name: id,
      parentBranchId: null,
      forkEntryId: null,
      createdAt: index,
    })),
  }
}

const liveRun = (actionId: string): RunState => ({
  runId: `run_${actionId}`,
  kind: 'per-turn',
  gateBehavior: 'hard-gate',
  interruptible: null,
  beforeTurn: false,
  actionId,
  storyId: 'story_tower',
  branchId: 'br_main',
  abortController: new AbortController(),
  currentPhase: 'retrieval',
  intermediates: {},
  terminal: new Promise<void>(() => {}),
  resolveTerminal: () => {},
})

function startTake(): void {
  turnCaptureSink.beginTurn({ actionId: 'act_take', kind: 'per-turn', branchId: 'br_main' })
  generationStore.startRun(liveRun('act_take'))
}

function emitWrite(kind: PipelineAction['kind']): void {
  pipelineEventBus.emit({ type: 'delta_emitted', action: { kind } as PipelineAction })
}

function emitRunComplete(): void {
  pipelineEventBus.emit({
    type: 'run_complete',
    runId: 'run_act_take',
    kind: 'per-turn',
    actionId: 'act_take',
    beforeTurn: false,
    outcome: 'failed',
  })
}

beforeEach(() => {
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  __setDeltaLogReads()
  generationStore.__reset()
  clearBuffers()
  __resetDiagnosticsGate()
  __resetBus()
})

function swapBoundaries() {
  const turnBoundaries = vi.fn<DeltaLogReads['turnBoundaries']>()
  __setDeltaLogReads({ turnBoundaries })
  return turnBoundaries
}

async function pickStory(fixture: HubStoryFixture): Promise<void> {
  diagnosticsHubStore.__setReads(createHubStoryReads(fixture))
  await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
}

function hubOver(navigation = stubNavigation(true)) {
  const client = createQueryClient()
  return function Hub({ children }: { children: ReactNode }) {
    return (
      <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </NavigationContext.Provider>
    )
  }
}

const renderFacts = () => renderHook(() => useStandingFacts(), { wrapper: hubOver() })

/** The facts as the tab shows them: read by a pane, refreshed by the tab. */
const renderRefreshed = (navigation = stubNavigation(true)) =>
  renderHook(
    () => {
      useStandingRefresh()
      return useStandingFacts()
    },
    { wrapper: hubOver(navigation) },
  )

/** What `render` mounts over a story with a fork, once both branches' first reads have landed. */
async function landed(render: () => ReturnType<typeof renderFacts>) {
  await pickStory(storyOf('br_main', 'br_fork'))
  const view = render()
  await waitFor(() => {
    const { reads } = view.result.current
    expect([...reads.keys()]).toEqual(['br_main', 'br_fork'])
    expect([...reads.values()]).not.toContain(null)
  })
  await flushReads()
  return view
}

describe('useStandingFacts', () => {
  it('is empty with no story picked, and reads nothing', async () => {
    const read = swapBoundaries().mockResolvedValue([])
    const { result } = renderFacts()
    await flushReads()

    expect(result.current.reads.size).toBe(0)
    expect(read).not.toHaveBeenCalled()
    expect(notInStoryNow(TAKE, result.current)).toBe(false)
  })

  it('holds each branch as null until its own read lands', async () => {
    let land: (rows: TurnBoundary[]) => void = () => {}
    const fork = new Promise<TurnBoundary[]>((resolve) => (land = resolve))
    swapBoundaries().mockImplementation((branchId) =>
      branchId === 'br_fork' ? fork : Promise.resolve([REPLY]),
    )
    await pickStory(storyOf('br_main', 'br_fork'))
    const { result } = renderFacts()

    await waitFor(() => expect(result.current.reads.get('br_main')?.rows).toEqual([REPLY]))
    expect(result.current.reads.get('br_fork')).toBeNull()

    await act(async () => land([]))
    await waitFor(() => expect(result.current.reads.get('br_fork')?.rows).toEqual([]))
  })

  it('leaves a branch whose first read failed as null, so nothing is tagged', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    swapBoundaries().mockImplementation((branchId) =>
      branchId === 'br_fork' ? Promise.reject(new Error('busy')) : Promise.resolve([]),
    )
    await pickStory(storyOf('br_main', 'br_fork'))
    const { result } = renderFacts()
    await waitFor(() => expect(result.current.reads.get('br_main')).not.toBeNull())
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1))
    await flushReads()

    expect(result.current.reads.get('br_fork')).toBeNull()
    expect(notInStoryNow(TAKE, result.current)).toBe(false)
  })

  it('reads a branch the selection gains, and no other again', async () => {
    const read = swapBoundaries().mockResolvedValue([REPLY])
    const fixture = storyOf('br_main')
    await pickStory(fixture)
    const { result } = renderFacts()
    await waitFor(() => expect(result.current.reads.get('br_main')?.rows).toEqual([REPLY]))

    fixture.branches = storyOf('br_main', 'br_fork').branches
    await act(() => diagnosticsHubStore.refreshSelection(HUB_STORY_DB))

    await waitFor(() => expect(result.current.reads.get('br_fork')?.rows).toEqual([REPLY]))
    expect(read.mock.calls).toEqual([['br_main'], ['br_fork']])
  })

  it('names the live runs, and the ends the buffer holds', async () => {
    swapBoundaries().mockResolvedValue([])
    const { result } = await landed(renderFacts)

    act(startTake)
    expect([...result.current.liveActionIds]).toEqual(['act_take'])
    expect(result.current.endedAt.size).toBe(0)

    act(() => {
      generationStore.finishRun('run_act_take')
      atTime(T0, () => turnCaptureSink.endTurn('act_take', 'completed'))
    })
    expect(result.current.liveActionIds.size).toBe(0)
    expect([...result.current.endedAt]).toEqual([['act_take', T0]])
  })

  it("keeps its identity through a live run's phases and a render of its host", async () => {
    swapBoundaries().mockResolvedValue([])
    const { result, rerender } = await landed(renderFacts)
    act(startTake)
    const held = result.current

    act(() => generationStore.setCurrentPhase('run_act_take', 'narrative'))
    rerender()

    expect(result.current).toBe(held)
  })

  // Two events a phase, as the orchestrator sends them.
  it("keeps its identity through the phases of a live run's record", async () => {
    swapBoundaries().mockResolvedValue([])
    const { result } = await landed(renderFacts)
    act(() => {
      turnCaptureSink.beginTurn({ actionId: 'act_good', kind: 'per-turn', branchId: 'br_main' })
      atTime(T0, () => turnCaptureSink.endTurn('act_good', 'completed'))
      startTake()
    })
    const held = result.current
    expect([...held.endedAt]).toEqual([['act_good', T0]])

    act(() =>
      turnCaptureSink.appendPhaseEvent('act_take', { phase: 'retrieval', kind: 'enter', at: 1 }),
    )
    act(() =>
      turnCaptureSink.appendPhaseEvent('act_take', {
        phase: 'retrieval',
        kind: 'exit',
        at: 2,
        durationMs: 1,
      }),
    )

    expect(result.current).toBe(held)
  })

  // An opened capture stands beside the list, which has read them as it mounted.
  describe('for a reader beside another', () => {
    const beside = async (opensLater: boolean) => {
      const read = swapBoundaries().mockResolvedValue([REPLY])
      await pickStory(storyOf('br_main', 'br_fork'))
      const wrapper = hubOver()
      const seen: { list?: StandingFacts; opened?: StandingFacts } = {}
      const List = () => {
        seen.list = useStandingFacts()
        return null
      }
      const Opened = () => {
        seen.opened = useStandingFacts({ refetchOnMount: false })
        return null
      }
      const tab = (opened: boolean) => (
        <>
          <List />
          {opened ? <Opened /> : null}
        </>
      )
      const { rerender, unmount } = render(tab(!opensLater), { wrapper })
      await waitFor(() => expect(seen.list?.reads.get('br_fork')?.rows).toEqual([REPLY]))
      await flushReads()
      const reenter = () => {
        unmount()
        render(tab(true), { wrapper })
      }
      return { read, seen, open: () => rerender(tab(true)), reenter }
    }

    it('reads nothing as it opens over landed reads, and leaves the facts beside it alone', async () => {
      const { read, seen, open } = await beside(true)
      const held = seen.list
      open()
      expect(seen.opened?.reads.get('br_main')?.rows).toEqual([REPLY])
      await flushReads()
      expect(read.mock.calls).toEqual([['br_main'], ['br_fork']])
      expect(seen.list).toBe(held)
    })

    it('shares one read of each branch when both mount together', async () => {
      const { read, seen } = await beside(false)
      expect(seen.opened?.reads.get('br_fork')?.rows).toEqual([REPLY])
      expect(read.mock.calls).toEqual([['br_main'], ['br_fork']])
    })

    // The held reads heard no refresh while the tab was away, and only the list reads over them.
    it('reads each branch once more when both mount again over held reads', async () => {
      const { read, seen, reenter } = await beside(false)
      read.mockClear()
      read.mockResolvedValue([])
      reenter()
      expect(seen.opened?.reads.get('br_main')?.rows).toEqual([REPLY])
      await waitFor(() => expect(seen.opened?.reads.get('br_main')?.rows).toEqual([]))
      await flushReads()
      expect(read.mock.calls).toEqual([['br_main'], ['br_fork']])
    })
  })

  // The list and an opened capture read at once: with a refresh each, every read would run twice.
  it('starts no read of its own once a run has ended', async () => {
    const read = swapBoundaries().mockResolvedValue([])
    const { result } = await landed(renderFacts)
    const held = result.current
    expect(read).toHaveBeenCalledTimes(2)

    act(emitRunComplete)
    await flushReads(DELTA_LOG_REFRESH_MS)

    expect(read).toHaveBeenCalledTimes(2)
    expect(result.current).toBe(held)
  })
})

describe('useStandingRefresh', () => {
  it('reads every branch again after a run ends with no delta after it', async () => {
    const read = swapBoundaries().mockResolvedValue([])
    const { result } = await landed(renderRefreshed)
    read.mockClear()
    const endedAt = Date.now()

    act(emitRunComplete)

    await waitFor(() => expect(read.mock.calls).toEqual([['br_main'], ['br_fork']]))
    await waitFor(() =>
      expect(result.current.reads.get('br_main')?.issuedAt).toBeGreaterThan(endedAt),
    )
  })

  it("asks each branch again for a turn's reply, and for no other write of the turn", async () => {
    const read = swapBoundaries().mockResolvedValue([])
    await landed(renderRefreshed)
    read.mockClear()

    act(() => {
      emitWrite('bumpAwarenessRetrieval')
      emitWrite('updateStoryEntryMetadata')
    })
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(read).not.toHaveBeenCalled()

    act(() => emitWrite('createStoryEntry'))
    await waitFor(() => expect(read.mock.calls).toEqual([['br_main'], ['br_fork']]))
  })

  it('reads once more after a first read still in flight, as that may predate the run', async () => {
    let landOlder: (rows: TurnBoundary[]) => void = () => {}
    const read = swapBoundaries()
      .mockReturnValueOnce(new Promise<TurnBoundary[]>((resolve) => (landOlder = resolve)))
      .mockResolvedValue([REPLY])
    await pickStory(storyOf('br_main'))
    const { result } = renderRefreshed()
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    act(emitRunComplete)
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(read).toHaveBeenCalledTimes(1)

    await act(async () => landOlder([]))
    await waitFor(() => expect(result.current.reads.get('br_main')?.rows).toEqual([REPLY]))
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('keeps the facts it had, same object and all, while a refresh runs and once it fails', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const read = swapBoundaries().mockResolvedValue([REPLY])
    const { result, rerender } = await landed(renderRefreshed)
    const held = result.current
    read.mockClear()
    const fails: (() => void)[] = []
    read.mockImplementation(
      () => new Promise((_, reject) => fails.push(() => reject(new Error('busy')))),
    )

    act(emitRunComplete)
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    rerender()
    await flushReads()
    expect(result.current).toBe(held)

    act(() => fails.forEach((fail) => fail()))
    await waitFor(() => expect(error).toHaveBeenCalledTimes(2))
    rerender()
    await flushReads()
    expect(result.current).toBe(held)
  })

  it('rests under a covering screen, and catches up as the hub shows', async () => {
    const navigation = stubNavigation(true)
    const read = swapBoundaries().mockResolvedValue([])
    await landed(() => renderRefreshed(navigation))
    read.mockClear()

    act(() => navigation.emit('blur'))
    act(emitRunComplete)
    await flushReads(DELTA_LOG_REFRESH_MS)
    expect(read).not.toHaveBeenCalled()

    act(() => {
      diagnosticsHubStore.bumpFocusTick()
      navigation.emit('focus')
    })
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  })

  // The log is rewritten before the run leaves the store, so the read it asked for proves nothing.
  it('tags a failed take from a read sent after its run, never as the run ends', async () => {
    swapBoundaries().mockResolvedValue([REPLY])
    const { result } = await landed(renderRefreshed)
    const tagged = () => notInStoryNow(TAKE, result.current)
    act(startTake)
    expect(tagged()).toBe(false)

    act(() => {
      generationStore.abortRun('run_act_take', 'failed')
      turnCaptureSink.endTurn('act_take', 'failed', 'call failed')
    })
    expect(tagged()).toBe(false)

    act(emitRunComplete)
    await waitFor(() => expect(tagged()).toBe(true))
  })
})
