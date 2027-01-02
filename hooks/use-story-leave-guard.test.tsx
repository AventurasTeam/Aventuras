// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'
import { branchesStore, generationStore, type BranchRow, type RunState } from '@/lib/stores'

import { useStoryLeaveGuard } from './use-story-leave-guard'

type Route = { key: string; name: string; params?: object }
type Prevented = (event: { data: { action: unknown } }) => void
type CancelStoryRuns = (storyId: string, branchId: string) => Promise<void>

const nav = vi.hoisted(() => ({
  preventRemove: false,
  /** What each render asked for, oldest first. */
  prevented: [] as boolean[],
  onPrevented: null as null | ((event: { data: { action: unknown } }) => void),
  dispatch: vi.fn<(action: unknown) => void>(),
  focused: true,
  routes: [] as { key: string; name: string; params?: object }[],
  routeKey: '',
}))
const cancelStoryRuns = vi.hoisted(() =>
  vi.fn<(storyId: string, branchId: string) => Promise<void>>(),
)

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ dispatch: nav.dispatch }),
  useIsFocused: () => nav.focused,
  useRoute: () => ({ key: nav.routeKey }),
  useNavigationState: (select: (state: { routes: Route[] }) => unknown) =>
    select({ routes: nav.routes }),
  usePreventRemove: (prevent: boolean, onPrevented: Prevented) => {
    nav.preventRemove = prevent
    nav.prevented.push(prevent)
    nav.onPrevented = onPrevented
  },
}))

// The real dialog renders rn-primitives chrome the unit project can't load; its props are
// what the hook decides.
vi.mock('@/components/compounds/story-leave-dialog', () => ({ StoryLeaveDialog: () => null }))

vi.mock('@/lib/stores', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  cancelStoryRuns,
}))

// The real cancel, for the case whose subject is its wait on a reversal.
let realCancelStoryRuns: CancelStoryRuns
beforeAll(async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@/lib/stores')
  realCancelStoryRuns = actual.cancelStoryRuns as CancelStoryRuns
})

const HOME: Route = { key: 'home', name: 'index' }
const READER: Route = {
  key: 'reader',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_1' },
}
const WORLD: Route = { key: 'world', name: 'world/[branchId]', params: { branchId: 'br_1' } }
const SETTINGS: Route = { key: 'settings', name: 'settings/index' }
const OTHER_SETTINGS: Route = {
  key: 'other-settings',
  name: 'story-settings/[storyId]',
  params: { storyId: 'story_2' },
}
const HUB: Route = { key: 'hub', name: 'diagnostics/index' }
const STORY_SETTINGS: Route = {
  key: 'story-settings',
  name: 'story-settings/[storyId]',
  params: { storyId: 'story_1' },
}
const BACK = { type: 'GO_BACK' }

function inFlightRun(storyId: string, branchId = 'br_1'): RunState {
  return {
    runId: `run_${storyId}`,
    kind: 'per-turn',
    gateBehavior: 'hard-gate',
    actionId: 'act_1',
    storyId,
    branchId,
    abortController: new AbortController(),
    currentPhase: 'narrative',
    intermediates: {},
    terminal: new Promise<void>(() => {}),
    resolveTerminal: () => {},
    interruptible: null,
    beforeTurn: false,
  }
}

function holdsBackFrom(routeKey: string, routes: Route[]): boolean {
  nav.routes = routes
  nav.routeKey = routeKey
  generationStore.startRun(inFlightRun('story_1'))
  renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
  return nav.preventRemove
}

const holdsBackFromWorld = (routes: Route[]) => holdsBackFrom('world', routes)

function branchRow(id: string): BranchRow {
  return { id, name: id, parentBranchId: null, forkEntryId: null, createdAt: 0 }
}

beforeEach(() => {
  generationStore.__reset()
  branchesStore.__reset()
  nav.preventRemove = false
  nav.onPrevented = null
  nav.dispatch.mockReset()
  nav.focused = true
  nav.routes = [HOME, READER]
  nav.routeKey = 'reader'
  cancelStoryRuns.mockReset()
  cancelStoryRuns.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useStoryLeaveGuard', () => {
  it('holds a back that leaves the story while a run on it is in flight', () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    expect(nav.preventRemove).toBe(true)

    act(() => nav.onPrevented?.({ data: { action: BACK } }))

    expect(result.current.dialog?.props.open).toBe(true)
    expect(nav.dispatch).not.toHaveBeenCalled()
    expect(cancelStoryRuns).not.toHaveBeenCalled()
  })

  // A Send admitted but not yet registered as a run already owns the branch.
  it('holds a back while a turn is pending on the branch, before its run registers', async () => {
    const admitted = Promise.withResolvers<void>()
    const turn = generationStore.bracketPendingTurn('br_1', () => admitted.promise)
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    expect(nav.preventRemove).toBe(true)

    act(() => nav.onPrevented?.({ data: { action: BACK } }))
    expect(result.current.dialog?.props.open).toBe(true)

    await act(async () => {
      admitted.resolve()
      await turn
    })
  })

  it('ignores a turn pending on another branch', async () => {
    const admitted = Promise.withResolvers<void>()
    const turn = generationStore.bracketPendingTurn('br_2', () => admitted.promise)
    renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    expect(nav.preventRemove).toBe(false)

    await act(async () => {
      admitted.resolve()
      await turn
    })
  })

  // A pop onto an in-story screen keeps the story open.
  it.each([
    ['reader-composer/[branchId]', { branchId: 'br_1' }],
    ['world/[branchId]', { branchId: 'br_1' }],
    ['plot/[branchId]', { branchId: 'br_1' }],
    ['chapter-timeline/[branchId]', { branchId: 'br_1' }],
    ['story-settings/[storyId]', { storyId: 'story_1' }],
  ])('lets a back that lands on %s through', (below, params) => {
    expect(holdsBackFromWorld([HOME, { key: 'below', name: below, params }, WORLD])).toBe(false)
  })

  // Branch routes carry no story id; the branch list names the story's other branches.
  it("lets a back through onto another of the story's branches", () => {
    branchesStore.hydrate('story_1', [branchRow('br_1'), branchRow('br_2')])
    const fork = { key: 'fork', name: READER.name, params: { branchId: 'br_2' } }
    expect(holdsBackFromWorld([HOME, fork, SETTINGS, WORLD])).toBe(false)
  })

  // App Settings' Embedding models row pushes another story's Story Settings over it.
  it("holds a back from a busy story's screens past App Settings onto another story's reader", () => {
    branchesStore.hydrate('story_2', [branchRow('br_2')])
    nav.routes = [
      HOME,
      { key: 'other', name: READER.name, params: { branchId: 'br_other' } },
      SETTINGS,
      { key: 'story-settings', name: 'story-settings/[storyId]', params: { storyId: 'story_2' } },
    ]
    nav.routeKey = 'story-settings'
    generationStore.startRun(inFlightRun('story_2', 'br_2'))
    renderHook(() => useStoryLeaveGuard('story_2', 'br_2'))
    expect(nav.preventRemove).toBe(true)
  })

  it("holds a back past App Settings onto another story's Story Settings", () => {
    const other = { key: 'other', name: 'story-settings/[storyId]', params: { storyId: 'story_2' } }
    expect(holdsBackFromWorld([HOME, other, SETTINGS, WORLD])).toBe(true)
  })

  // App Settings' Embedding models rows open another story's settings over the reader, and the
  // hub's probe tab links back to this story's.
  it("lets a back through while the story's reader stays further down", () => {
    const routes = [HOME, READER, SETTINGS, OTHER_SETTINGS, HUB, STORY_SETTINGS]
    expect(holdsBackFrom('story-settings', routes)).toBe(false)
  })

  it('holds that back once no screen of the story is beneath it', () => {
    const routes = [HOME, SETTINGS, OTHER_SETTINGS, HUB, STORY_SETTINGS]
    expect(holdsBackFrom('story-settings', routes)).toBe(true)
  })

  it('holds a back from Story Settings with only the story list beneath', () => {
    expect(holdsBackFrom('story-settings', [HOME, STORY_SETTINGS])).toBe(true)
  })

  // Its index is -1, which counts as leaving. The story's route isn't the last one here: a slice
  // to -1 would find it.
  it("holds a back from a route the stack doesn't hold", () => {
    expect(holdsBackFrom('gone', [HOME, READER, SETTINGS])).toBe(true)
  })

  it("lets a back through while another of the story's branches stays further down", () => {
    branchesStore.hydrate('story_1', [branchRow('br_1'), branchRow('br_2')])
    const fork: Route = { key: 'fork', name: READER.name, params: { branchId: 'br_2' } }
    const routes = [HOME, fork, SETTINGS, OTHER_SETTINGS, HUB, STORY_SETTINGS]
    expect(holdsBackFrom('story-settings', routes)).toBe(false)
  })

  // The branch list holds one story's rows, read when its reader mounts: a branch it doesn't name
  // can't be placed in the story.
  it('holds a back onto a branch the branch list does not name', () => {
    const unplaced = { key: 'unplaced', name: READER.name, params: { branchId: 'br_2' } }
    expect(holdsBackFromWorld([HOME, unplaced, SETTINGS, WORLD])).toBe(true)
  })

  // A cold-start deep link builds the stack with no story list under the story.
  it('lets a back through that lands on an in-story route at the bottom of the stack', () => {
    expect(holdsBackFromWorld([READER, WORLD])).toBe(false)
  })

  // App Settings and the hub count as the story only when they sit on its stack
  // (principles.md → What's not gated): a screen of the story has to stand beneath them.
  it.each(['settings/index', 'diagnostics/index'])(
    'lets a back that lands on %s above the story through',
    (above) => {
      expect(holdsBackFromWorld([HOME, READER, { key: 'above', name: above }, WORLD])).toBe(false)
    },
  )

  // The hub opens from App Settings' menu, and Resume then navigates to Story Settings.
  it('lets a back through that steps past the hub and App Settings to the story', () => {
    expect(
      holdsBackFromWorld([
        HOME,
        READER,
        { key: 'settings', name: 'settings/index' },
        { key: 'hub', name: 'diagnostics/index' },
        WORLD,
      ]),
    ).toBe(false)
  })

  it.each(['settings/index', 'diagnostics/index'])(
    'holds a back that lands on %s opened from the story list while a run is in flight',
    (above) => {
      expect(holdsBackFromWorld([HOME, { key: 'above', name: above }, WORLD])).toBe(true)
    },
  )

  it('holds a back that has only App Settings below it, with no story under it, while a run is in flight', () => {
    expect(holdsBackFromWorld([{ key: 'above', name: 'settings/index' }, WORLD])).toBe(true)
  })

  it('holds a back from World that lands on the story list while a run is in flight', () => {
    expect(holdsBackFromWorld([HOME, WORLD])).toBe(true)
  })

  it('holds nothing while the story is idle', () => {
    renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    expect(nav.preventRemove).toBe(false)
  })

  it("ignores another story's run", () => {
    generationStore.startRun(inFlightRun('story_2', 'br_2'))
    renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    expect(nav.preventRemove).toBe(false)
  })

  // Story Settings for a story that isn't the open one has no branch, and nothing in flight.
  it('stays idle with no branch resolved', () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', null))
    expect(nav.preventRemove).toBe(false)
    const proceed = vi.fn()
    act(() => result.current.guardLeave(proceed))
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  // A pushed-under screen stays mounted; the focused one above it owns the leave.
  it('leaves an unfocused screen out', () => {
    nav.focused = false
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    expect(nav.preventRemove).toBe(false)
    expect(result.current.dialog).toBeNull()
  })

  it("Cancel & leave cancels the story's runs before replaying the held back", async () => {
    generationStore.startRun(inFlightRun('story_1'))
    const cancel = Promise.withResolvers<void>()
    cancelStoryRuns.mockReturnValue(cancel.promise)
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))

    act(() => result.current.dialog?.props.onConfirmLeave())

    expect(cancelStoryRuns).toHaveBeenCalledWith('story_1', 'br_1')
    expect(result.current.dialog?.props.leaving).toBe(true)
    expect(nav.dispatch).not.toHaveBeenCalled()

    await act(async () => {
      cancel.resolve()
    })

    expect(nav.dispatch).toHaveBeenCalledWith(BACK)
    expect(result.current.dialog?.props.open).toBe(false)
    expect(result.current.dialog?.props.leaving).toBe(false)
  })

  // Through the real cancel: a reversal is in flight too, and nothing aborts it.
  it('Cancel & leave waits for a reversal to finish before leaving', async () => {
    cancelStoryRuns.mockImplementation(realCancelStoryRuns)
    generationStore.setReversalInProgress(true)
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    expect(nav.preventRemove).toBe(true)
    act(() => nav.onPrevented?.({ data: { action: BACK } }))

    await act(async () => {
      result.current.dialog?.props.onConfirmLeave()
    })

    expect(cancelStoryRuns).toHaveBeenCalledWith('story_1', 'br_1')
    expect(result.current.dialog?.props.leaving).toBe(true)
    expect(nav.dispatch).not.toHaveBeenCalled()

    act(() => generationStore.setReversalInProgress(false))

    await waitFor(() => expect(nav.dispatch).toHaveBeenCalledWith(BACK))
    expect(result.current.dialog?.props.open).toBe(false)
  })

  it('Stay closes the dialog and leaves the run and the screen alone', () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))

    act(() => result.current.dialog?.props.onStay())

    expect(result.current.dialog?.props.open).toBe(false)
    expect(cancelStoryRuns).not.toHaveBeenCalled()
    expect(nav.dispatch).not.toHaveBeenCalled()
  })

  it('runs a guarded push at once while the story is idle', () => {
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    const proceed = vi.fn()
    act(() => result.current.guardLeave(proceed))
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(result.current.dialog?.props.open).toBe(false)
  })

  it('holds a guarded push until Cancel & leave has cancelled the runs', async () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    const proceed = vi.fn()
    act(() => result.current.guardLeave(proceed))
    expect(proceed).not.toHaveBeenCalled()
    expect(result.current.dialog?.props.open).toBe(true)

    await act(async () => {
      result.current.dialog?.props.onConfirmLeave()
    })

    expect(cancelStoryRuns).toHaveBeenCalledWith('story_1', 'br_1')
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  it('ignores a second Cancel & leave while the first is still cancelling', async () => {
    generationStore.startRun(inFlightRun('story_1'))
    const cancel = Promise.withResolvers<void>()
    cancelStoryRuns.mockReturnValue(cancel.promise)
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    const proceed = vi.fn()
    act(() => result.current.guardLeave(proceed))

    act(() => result.current.dialog?.props.onConfirmLeave())
    act(() => result.current.dialog?.props.onConfirmLeave())
    await act(async () => {
      cancel.resolve()
    })

    expect(proceed).toHaveBeenCalledTimes(1)
    expect(cancelStoryRuns).toHaveBeenCalledTimes(1)
  })

  // A guard captured at render must decide on the store as it is when pressed.
  it('reads the store when the push is made, not when it rendered', () => {
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    const guard = result.current.guardLeave
    act(() => generationStore.startRun(inFlightRun('story_1')))
    const proceed = vi.fn()
    act(() => guard(proceed))
    expect(proceed).not.toHaveBeenCalled()
    expect(result.current.dialog?.props.open).toBe(true)
  })

  it('keeps the dialog up and logs when the cancel fails', async () => {
    generationStore.startRun(inFlightRun('story_1'))
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    cancelStoryRuns.mockRejectedValue(new Error('terminal lost'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))

    await act(async () => {
      result.current.dialog?.props.onConfirmLeave()
    })

    expect(nav.dispatch).not.toHaveBeenCalled()
    expect(result.current.dialog?.props.open).toBe(true)
    expect(result.current.dialog?.props.leaving).toBe(false)
    expect(logger.error).toHaveBeenCalledWith(
      'app.story_leave_cancel_failed',
      expect.objectContaining({ storyId: 'story_1', branchId: 'br_1', error: 'terminal lost' }),
    )
  })

  // Replayed later, a leave held on a screen that lost focus would navigate unasked.
  it('drops a held leave when the screen loses focus', () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result, rerender } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))

    nav.focused = false
    rerender()
    expect(result.current.dialog).toBeNull()
    nav.focused = true
    rerender()

    expect(result.current.dialog?.props.open).toBe(false)
    act(() => void generationStore.finishRun('run_story_1'))
    expect(nav.preventRemove).toBe(false)
  })

  it.each([
    ['commits', () => void generationStore.finishRun('run_story_1')],
    ['fails', () => void generationStore.abortRun('run_story_1', 'failed')],
    ['is cancelled', () => void generationStore.abortRun('run_story_1', 'aborted')],
  ])('drops the held leave as Stay would when the run %s under the dialog', (_, endRun) => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))
    expect(result.current.dialog?.props.open).toBe(true)

    act(endRun)

    expect(result.current.dialog?.props.open).toBe(false)
    expect(nav.dispatch).not.toHaveBeenCalled()
    expect(cancelStoryRuns).not.toHaveBeenCalled()
  })

  // An Enter or Android's Back meant for the `Stay` that was there.
  it('lets a leave do nothing for half a second after the dialog closed by itself', () => {
    vi.useFakeTimers()
    const push = vi.fn()
    let asked: unknown[] = []
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => {
      const guard = useStoryLeaveGuard('story_1', 'br_1')
      asked.push(guard.dialog?.props.open)
      return guard
    })
    act(() => nav.onPrevented?.({ data: { action: BACK } }))
    nav.prevented = []
    act(() => void generationStore.finishRun('run_story_1'))

    expect(nav.prevented).not.toContain(false)
    act(() => vi.advanceTimersByTime(499))
    expect(nav.preventRemove).toBe(true)
    asked = []
    act(() => nav.onPrevented?.({ data: { action: BACK } }))
    act(() => result.current.guardLeave(push))
    expect(asked).not.toContain(true)
    expect(nav.dispatch).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(1))
    expect(nav.preventRemove).toBe(false)
    expect(push).not.toHaveBeenCalled()
    act(() => result.current.guardLeave(push))
    expect(push).toHaveBeenCalledOnce()
  })

  it("lets a back go in that half second onto the story's own screen", () => {
    nav.routes = [HOME, READER, WORLD]
    nav.routeKey = 'world'
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => result.current.guardLeave(vi.fn()))
    expect(result.current.dialog?.props.open).toBe(true)

    act(() => void generationStore.finishRun('run_story_1'))

    expect(result.current.dialog?.props.open).toBe(false)
    expect(nav.preventRemove).toBe(false)
  })

  it('leaves no timer behind when its screen goes in that half second', () => {
    vi.useFakeTimers()
    generationStore.startRun(inFlightRun('story_1'))
    const { unmount } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))
    act(() => void generationStore.finishRun('run_story_1'))
    expect(vi.getTimerCount()).toBe(1)

    unmount()

    expect(vi.getTimerCount()).toBe(0)
  })

  it('asks as ever when a run starts in that half second', () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))
    act(() => void generationStore.finishRun('run_story_1'))
    act(() => generationStore.startRun({ ...inFlightRun('story_1'), runId: 'run_later' }))

    act(() => nav.onPrevented?.({ data: { action: BACK } }))

    expect(result.current.dialog?.props.open).toBe(true)
  })

  it('lets a leave go at once after a pressed Stay whose run then ends', () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))
    act(() => result.current.dialog?.props.onStay())

    act(() => void generationStore.finishRun('run_story_1'))

    expect(nav.preventRemove).toBe(false)
  })

  it('keeps the dialog up while one run hands over to the next', () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))

    const chained = { ...inFlightRun('story_1'), runId: 'run_chained', kind: 'periodic-classifier' }
    act(() => generationStore.finishRun('run_story_1', chained))
    expect(result.current.dialog?.props.open).toBe(true)

    act(() => generationStore.finishRun('run_chained'))
    expect(result.current.dialog?.props.open).toBe(false)
  })

  it('asks nothing by itself when a run starts after the dialog closed', () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))
    act(() => generationStore.finishRun('run_story_1'))

    act(() => generationStore.startRun({ ...inFlightRun('story_1'), runId: 'run_later' }))

    expect(result.current.dialog?.props.open).toBe(false)
  })

  it('still leaves when the runs end before Cancel & leave has settled', async () => {
    generationStore.startRun(inFlightRun('story_1'))
    const cancel = Promise.withResolvers<void>()
    cancelStoryRuns.mockReturnValue(cancel.promise)
    const { result } = renderHook(() => useStoryLeaveGuard('story_1', 'br_1'))
    act(() => nav.onPrevented?.({ data: { action: BACK } }))
    act(() => result.current.dialog?.props.onConfirmLeave())

    act(() => void generationStore.abortRun('run_story_1', 'aborted'))
    expect(result.current.dialog?.props.open).toBe(true)
    // Nothing held, or the leave that is about to go would meet it.
    expect(nav.preventRemove).toBe(false)

    await act(async () => {
      cancel.resolve()
    })
    expect(nav.dispatch).toHaveBeenCalledWith(BACK)
  })
})
