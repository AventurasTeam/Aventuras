// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LoadOpenStoryResult } from '@/lib/actions'
import { STORY_DEFINITION } from '@/lib/actions/turns/__tests__/fixtures'
import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { currentStoryStore, generationStore, type RunState } from '@/lib/stores'

import { useOpenRouteStory } from './use-open-route-story'

type CancelStoryRuns = (storyId: string, branchId: string) => Promise<void>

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

vi.mock('@react-navigation/native', () => ({ useIsFocused: () => mocks.focused }))
vi.mock('expo-router', () => ({ useRouter: () => mocks.router }))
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

beforeEach(() => {
  currentStoryStore.__reset()
  generationStore.__reset()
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
})
