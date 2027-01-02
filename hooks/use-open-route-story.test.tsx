// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LoadOpenStoryResult } from '@/lib/actions'
import { STORY_DEFINITION } from '@/lib/actions/turns/__tests__/fixtures'
import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  branchesStore,
  currentStoryStore,
  generationStore,
  type BranchRow,
  type RunState,
} from '@/lib/stores'

import { armUnsavedPop } from './leave-guard-chain'
import { useOpenRouteStory } from './use-open-route-story'

type CancelStoryRuns = (storyId: string, branchId: string) => Promise<void>
type Route = { key: string; name: string; params?: object }

const mocks = vi.hoisted(() => ({
  load: vi.fn<(branchId: string, ctx: unknown, isCurrent: () => boolean) => Promise<unknown>>(),
  storyOf: vi.fn<(db: unknown, branchId: string) => Promise<string | null>>(),
  cancel: vi.fn<(storyId: string, branchId: string) => Promise<void>>(),
  focused: true,
  router: {
    back: vi.fn<() => void>(),
    canGoBack: vi.fn<() => boolean>(),
    replace: vi.fn<(href: string) => void>(),
  },
}))

// The app Stack under expo-router's `__root` slot; a reset replaces its routes.
const nav = vi.hoisted(() => {
  const state = { routes: [] as Route[] }
  const dispatch = vi.fn((action: { type: string; payload: { routes: Route[] } }) => {
    if (action.type === 'RESET') state.routes = action.payload.routes
  })
  const container = {
    isReady: () => true,
    getRootState: () => ({
      index: 0,
      routes: [
        {
          name: '__root',
          state: {
            key: 'stack-k',
            stale: false,
            index: state.routes.length - 1,
            routes: state.routes,
          },
        },
      ],
    }),
    dispatch,
  }
  return { state, dispatch, container }
})

vi.mock('@react-navigation/native', () => ({
  useIsFocused: () => mocks.focused,
  CommonActions: { reset: (payload: object) => ({ type: 'RESET', payload }) },
}))
vi.mock('expo-router', () => ({
  useRouter: () => mocks.router,
  useNavigationContainerRef: () => nav.container,
}))
// The real dialog renders rn-primitives chrome the unit project can't load; its props are what the
// hook decides.
vi.mock('@/components/compounds/story-leave-dialog', () => ({ StoryLeaveDialog: () => null }))
vi.mock('@/lib/db', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  db: {},
}))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadOpenStory: mocks.load,
}))
vi.mock('@/lib/stores', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readBranchStoryId: mocks.storyOf,
  cancelStoryRuns: mocks.cancel,
}))

// The real cancel, for the case whose subject is its wait on a reversal.
let realCancelStoryRuns: CancelStoryRuns
beforeAll(async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@/lib/stores')
  realCancelStoryRuns = actual.cancelStoryRuns as CancelStoryRuns
})

const LOADED: LoadOpenStoryResult = { status: 'ok', storyId: 'story_b', branchId: 'br_b' }
const always = () => true

function openStoryA() {
  currentStoryStore.open({
    storyId: 'story_a',
    branchId: 'br_a',
    definition: STORY_DEFINITION,
    settings: STORY_SETTINGS_DEFAULTS,
  })
}

function inFlightRun(): RunState {
  return {
    runId: 'run_a',
    kind: 'per-turn',
    gateBehavior: 'hard-gate',
    actionId: 'act_1',
    storyId: 'story_a',
    branchId: 'br_a',
    abortController: new AbortController(),
    currentPhase: 'narrative',
    intermediates: {},
    terminal: new Promise<void>(() => {}),
    resolveTerminal: () => {},
    interruptible: null,
    beforeTurn: false,
  }
}

const LIBRARY: Route = { key: 'library', name: 'index' }
const SETTINGS: Route = { key: 'settings', name: 'settings/index' }
const HUB: Route = { key: 'hub', name: 'diagnostics/index' }
const READER_A: Route = {
  key: 'reader-a',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_a' },
}
const WORLD_A: Route = { key: 'world-a', name: 'world/[branchId]', params: { branchId: 'br_a' } }
const SETTINGS_A: Route = {
  key: 'settings-a',
  name: 'story-settings/[storyId]',
  params: { storyId: 'story_a' },
}
const SETTINGS_B: Route = {
  key: 'settings-b',
  name: 'story-settings/[storyId]',
  params: { storyId: 'story_b' },
}
const READER_B: Route = {
  key: 'reader-b',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_b' },
}

const arms: (() => void)[] = []

function branchRow(id: string): BranchRow {
  return { id, name: id, parentBranchId: null, forkEntryId: null, createdAt: 0 }
}

beforeEach(() => {
  currentStoryStore.__reset()
  generationStore.__reset()
  branchesStore.__reset()
  nav.state.routes = []
  nav.dispatch.mockClear()
  mocks.load.mockReset()
  mocks.load.mockResolvedValue(LOADED)
  mocks.storyOf.mockReset()
  mocks.storyOf.mockResolvedValue('story_b')
  mocks.cancel.mockReset()
  mocks.cancel.mockResolvedValue(undefined)
  mocks.focused = true
  mocks.router.back.mockReset()
  mocks.router.canGoBack.mockReset()
  mocks.router.canGoBack.mockReturnValue(true)
  mocks.router.replace.mockReset()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const release of arms.splice(0)) release()
})

// Opens br_b, story B's branch, from the hook and lets the busy-story check settle.
async function openStoryB() {
  const hook = renderHook(() => useOpenRouteStory())
  let opened: Promise<unknown> = Promise.resolve()
  await act(async () => {
    opened = hook.result.current.openRouteStory('br_b', always)
  })
  return { ...hook, opened }
}

describe('useOpenRouteStory', () => {
  it("asks before opening another story's branch while the open story is busy, and loads nothing", async () => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    const { result } = await openStoryB()

    expect(mocks.storyOf).toHaveBeenCalledWith({}, 'br_b')
    expect(result.current.dialog?.props.open).toBe(true)
    expect(mocks.load).not.toHaveBeenCalled()
    expect(mocks.cancel).not.toHaveBeenCalled()
  })

  it("Cancel & leave cancels the open story's runs, then loads the branch", async () => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    const cancel = Promise.withResolvers<void>()
    mocks.cancel.mockReturnValue(cancel.promise)
    const { result, opened } = await openStoryB()

    act(() => result.current.dialog?.props.onConfirmLeave())
    expect(mocks.cancel).toHaveBeenCalledWith('story_a', 'br_a')
    expect(result.current.dialog?.props.leaving).toBe(true)
    expect(mocks.load).not.toHaveBeenCalled()

    await act(async () => {
      cancel.resolve()
    })

    expect(await opened).toBe(LOADED)
    expect(mocks.load).toHaveBeenCalledWith('br_b', expect.anything(), always)
    expect(result.current.dialog?.props.open).toBe(false)
    expect(mocks.router.back).not.toHaveBeenCalled()
  })

  // Through the real cancel: a reversal is in flight, and nothing aborts it.
  it('Cancel & leave waits for the open story to go idle before loading', async () => {
    mocks.cancel.mockImplementation(realCancelStoryRuns)
    openStoryA()
    generationStore.setReversalInProgress(true)
    const { result, opened } = await openStoryB()
    expect(result.current.dialog?.props.open).toBe(true)

    await act(async () => {
      result.current.dialog?.props.onConfirmLeave()
    })
    expect(mocks.load).not.toHaveBeenCalled()

    act(() => generationStore.setReversalInProgress(false))

    await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce())
    expect(await opened).toBe(LOADED)
  })

  // The route is leaving, so nothing is handed back for its open to act on.
  it('Stay loads nothing, goes back to the screen it came from, and never settles', async () => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    const { result, opened } = await openStoryB()
    let settled = false
    void opened.then(() => (settled = true))

    await act(async () => {
      result.current.dialog?.props.onStay()
    })

    expect(settled).toBe(false)
    expect(mocks.router.back).toHaveBeenCalledOnce()
    expect(mocks.load).not.toHaveBeenCalled()
    expect(mocks.cancel).not.toHaveBeenCalled()
    expect(result.current.dialog?.props.open).toBe(false)
  })

  // A deep link can land with nothing under it.
  it("Stay with no screen to go back to opens the busy story's reader", async () => {
    mocks.router.canGoBack.mockReturnValue(false)
    openStoryA()
    generationStore.startRun(inFlightRun())
    const { result } = await openStoryB()

    act(() => result.current.dialog?.props.onStay())

    expect(mocks.router.replace).toHaveBeenCalledWith('/reader-composer/br_a')
    expect(mocks.router.back).not.toHaveBeenCalled()
  })

  it('loads at once while the open story is idle', async () => {
    openStoryA()
    const { result, opened } = await openStoryB()
    expect(result.current.dialog?.props.open).toBe(false)
    expect(mocks.storyOf).not.toHaveBeenCalled()
    expect(await opened).toBe(LOADED)
  })

  it('loads at once with no story open', async () => {
    const { opened } = await openStoryB()
    expect(mocks.storyOf).not.toHaveBeenCalled()
    expect(await opened).toBe(LOADED)
  })

  // A fork or another branch of the busy story: the leave guard's own story, nothing to leave.
  it('loads a branch of the busy story at once', async () => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    mocks.storyOf.mockResolvedValue('story_a')
    const { result, opened } = await openStoryB()
    expect(result.current.dialog?.props.open).toBe(false)
    expect(await opened).toBe(LOADED)
  })

  // Its failed open would leave for the story list, past the busy story's screens.
  it('asks before opening a branch with no story', async () => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    mocks.storyOf.mockResolvedValue(null)
    const { result } = await openStoryB()
    expect(result.current.dialog?.props.open).toBe(true)
    expect(mocks.load).not.toHaveBeenCalled()
  })

  it('drops a request the route abandoned while it read the branch', async () => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    let current = true
    const { result } = renderHook(() => useOpenRouteStory())
    let opened: Promise<unknown> = Promise.resolve()
    await act(async () => {
      opened = result.current.openRouteStory('br_b', () => current)
      current = false
    })
    expect(result.current.dialog?.props.open).toBe(false)
    expect(mocks.load).not.toHaveBeenCalled()
    expect(await opened).toEqual({ status: 'cancelled' })
  })

  it('keeps the dialog up and logs when the cancel fails', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    mocks.cancel.mockRejectedValue(new Error('terminal lost'))
    openStoryA()
    generationStore.startRun(inFlightRun())
    const { result } = await openStoryB()

    await act(async () => {
      result.current.dialog?.props.onConfirmLeave()
    })

    expect(mocks.load).not.toHaveBeenCalled()
    expect(result.current.dialog?.props.open).toBe(true)
    expect(result.current.dialog?.props.leaving).toBe(false)
    expect(logger.error).toHaveBeenCalledWith(
      'app.story_leave_cancel_failed',
      expect.objectContaining({ storyId: 'story_a', branchId: 'br_a', error: 'terminal lost' }),
    )
  })

  // A Stack keeps pushed-under screens mounted; the question waits for the screen to return.
  it('hides the question while the screen is unfocused, and asks again on return', async () => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    const { result, rerender } = await openStoryB()

    mocks.focused = false
    rerender()
    expect(result.current.dialog).toBeNull()
    mocks.focused = true
    rerender()

    expect(result.current.dialog?.props.open).toBe(true)
  })

  it.each([
    ['commits', () => void generationStore.finishRun('run_a')],
    ['fails', () => void generationStore.abortRun('run_a', 'failed')],
    ['is cancelled', () => void generationStore.abortRun('run_a', 'aborted')],
  ])('goes on to open the branch when the run %s under the question', async (_, endRun) => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    const { result, opened } = await openStoryB()
    expect(result.current.dialog?.props.open).toBe(true)

    await act(async () => endRun())

    await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce())
    expect(await opened).toBe(LOADED)
    expect(result.current.dialog?.props.open).toBe(false)
    expect(mocks.router.back).not.toHaveBeenCalled()
  })

  it('opens the branch when the open story went idle while the branch was read', async () => {
    const read = Promise.withResolvers<string>()
    mocks.storyOf.mockReturnValue(read.promise)
    openStoryA()
    generationStore.startRun(inFlightRun())
    const { result, opened } = await openStoryB()
    act(() => generationStore.finishRun('run_a'))

    await act(async () => read.resolve('story_b'))

    await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce())
    expect(await opened).toBe(LOADED)
    expect(result.current.dialog?.props.open).toBe(false)
  })

  // Through the real cancel: a regenerate's sweep runs in this tail, with no run and no mark.
  it("waits out a turn's body past its run before opening the branch", async () => {
    mocks.cancel.mockImplementation(realCancelStoryRuns)
    openStoryA()
    const body = Promise.withResolvers<void>()
    const turn = generationStore.bracketPendingTurn('br_a', (endEarly) => {
      endEarly()
      return body.promise
    })
    generationStore.startRun(inFlightRun())
    const { opened } = await openStoryB()

    await act(async () => generationStore.finishRun('run_a'))
    expect(mocks.load).not.toHaveBeenCalled()

    await act(async () => {
      body.resolve()
      await turn
    })
    await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce())
    expect(await opened).toBe(LOADED)
  })

  // A covered screen that loaded would swap the open story under the screen above it.
  it('opens nothing while the screen is covered, and the branch on its return', async () => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    const { rerender, opened } = await openStoryB()
    mocks.focused = false
    rerender()

    await act(async () => generationStore.finishRun('run_a'))
    expect(mocks.load).not.toHaveBeenCalled()

    mocks.focused = true
    await act(async () => rerender())
    await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce())
    expect(await opened).toBe(LOADED)
  })

  it('opens the branch once when the run ends before Cancel & leave has settled', async () => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    const cancel = Promise.withResolvers<void>()
    mocks.cancel.mockReturnValue(cancel.promise)
    const { result, opened } = await openStoryB()
    act(() => result.current.dialog?.props.onConfirmLeave())

    await act(async () => void generationStore.abortRun('run_a', 'aborted'))
    expect(result.current.dialog?.props.leaving).toBe(true)
    expect(mocks.load).not.toHaveBeenCalled()

    await act(async () => cancel.resolve())
    await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce())
    expect(await opened).toBe(LOADED)
    expect(mocks.cancel).toHaveBeenCalledOnce()
  })
})

// principles.md → Stack-aware Return: one story's screens at a time.
describe('useOpenRouteStory one story at a time', () => {
  function openStoryB2() {
    currentStoryStore.open({
      storyId: 'story_b',
      branchId: 'br_b',
      definition: STORY_DEFINITION,
      settings: STORY_SETTINGS_DEFAULTS,
    })
  }

  // App Settings' Embedding models row opened B's Story Settings over A's reader, then its reader.
  it("drops the idle story's screens when another story opens, with no prompt", async () => {
    openStoryA()
    nav.state.routes = [LIBRARY, READER_A, SETTINGS, SETTINGS_B, READER_B]
    const { result, opened } = await openStoryB()

    expect(await opened).toBe(LOADED)
    expect(result.current.dialog?.props.open).toBe(false)
    expect(nav.state.routes).toEqual([LIBRARY, SETTINGS, SETTINGS_B, READER_B])
  })

  it('keeps App Settings and the hub where they are, in order', async () => {
    openStoryA()
    nav.state.routes = [LIBRARY, READER_A, SETTINGS, WORLD_A, HUB, SETTINGS_A, SETTINGS_B, READER_B]
    const { opened } = await openStoryB()
    await opened

    expect(nav.state.routes).toEqual([LIBRARY, SETTINGS, HUB, SETTINGS_B, READER_B])
  })

  // B opened over A, B runs a turn, then A's Story Settings is reached from a second App Settings and
  // its GO TO pushes A's reader: A's reader is gone from under B, so nothing pops past B's screens.
  it("leaves the busy story's screens in place until Cancel & leave, then drops them", async () => {
    openStoryA()
    nav.state.routes = [LIBRARY, READER_A, SETTINGS, SETTINGS_B, READER_B]
    const first = await openStoryB()
    await first.opened
    first.unmount()
    expect(nav.state.routes.some((route) => route.key === READER_A.key)).toBe(false)

    openStoryB2()
    generationStore.startRun({ ...inFlightRun(), storyId: 'story_b', branchId: 'br_b' })
    const settings2 = { key: 'settings-2', name: 'settings/index' }
    nav.state.routes = [...nav.state.routes, settings2, SETTINGS_A, READER_A]
    mocks.storyOf.mockResolvedValue('story_a')
    mocks.load.mockResolvedValue({ status: 'ok', storyId: 'story_a', branchId: 'br_a' })
    const { result } = renderHook(() => useOpenRouteStory())
    let opened: Promise<unknown> = Promise.resolve()
    await act(async () => {
      opened = result.current.openRouteStory('br_a', always)
    })
    expect(result.current.dialog?.props.open).toBe(true)
    expect(nav.state.routes).toContain(READER_B)

    await act(async () => {
      result.current.dialog?.props.onConfirmLeave()
    })
    await opened

    expect(mocks.cancel).toHaveBeenCalledWith('story_b', 'br_b')
    expect(nav.state.routes).toEqual([LIBRARY, SETTINGS, settings2, SETTINGS_A, READER_A])
  })

  it("keeps the opened story's other branches the branch list names", async () => {
    openStoryA()
    branchesStore.hydrate('story_b', [branchRow('br_b'), branchRow('br_b2')])
    const worldB2 = { key: 'world-b2', name: WORLD_A.name, params: { branchId: 'br_b2' } }
    nav.state.routes = [LIBRARY, READER_A, worldB2, SETTINGS, READER_B]
    const { opened } = await openStoryB()
    await opened

    expect(nav.state.routes).toEqual([LIBRARY, worldB2, SETTINGS, READER_B])
  })

  it('leaves the stack alone when a branch of the open story opens', async () => {
    openStoryA()
    generationStore.startRun(inFlightRun())
    mocks.storyOf.mockResolvedValue('story_a')
    mocks.load.mockResolvedValue({ status: 'ok', storyId: 'story_a', branchId: 'br_a2' })
    const fork = { key: 'fork', name: READER_A.name, params: { branchId: 'br_a2' } }
    nav.state.routes = [LIBRARY, READER_A, SETTINGS, SETTINGS_B, fork]
    const { opened } = await openStoryB()
    await opened

    expect(nav.dispatch).not.toHaveBeenCalled()
  })

  it('leaves the stack alone when the open fails', async () => {
    openStoryA()
    mocks.load.mockResolvedValue({ status: 'no-story' })
    nav.state.routes = [LIBRARY, READER_A, SETTINGS, READER_B]
    const { opened } = await openStoryB()
    await opened

    expect(nav.dispatch).not.toHaveBeenCalled()
  })

  // Resetting past a dirty screen would raise its Save / Discard over the new story.
  it('leaves the stack alone while a screen it would drop holds unsaved work', async () => {
    openStoryA()
    nav.state.routes = [LIBRARY, SETTINGS_A, SETTINGS, SETTINGS_B, READER_B]
    arms.push(armUnsavedPop(SETTINGS_A.key))
    const { opened } = await openStoryB()

    expect(await opened).toBe(LOADED)
    expect(nav.dispatch).not.toHaveBeenCalled()
  })
})
