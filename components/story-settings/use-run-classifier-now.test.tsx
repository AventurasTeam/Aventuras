// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { saveStorySettingsSession, type StorySettingsSessionPatch } from '@/lib/actions'
import { STORY_DEFINITION } from '@/lib/actions/turns/__tests__/fixtures'
import { createQueryClient } from '@/lib/cache'
import { stories, STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { logger } from '@/lib/diagnostics'
import type { ClassifierPanelRead } from '@/lib/pipeline'
import { currentStoryStore, rehydrateStories, resetAllStores } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { ClassifierStatusBlock, type ClassifierStatusBlockProps } from './classifier-status-block'
import {
  StorySettingsSaveSessionProvider,
  useStorySettingsSaveSession,
  useStorySettingsSection,
  type SaveSessionApi,
} from './save-session'
import { useRunClassifierNow } from './use-run-classifier-now'

const mocks = vi.hoisted(() => ({
  run: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  panel: vi.fn<(...args: unknown[]) => Promise<ClassifierPanelRead>>(),
}))

vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runClassifierNow: mocks.run,
}))
vi.mock('@/lib/pipeline', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readClassifierPanel: mocks.panel,
}))
// The refusal copy's module also holds hooks on expo-router, which the unit project can't load.
vi.mock('expo-router', () => ({ useRouter: () => ({}) }))
vi.mock('@/hooks/use-surface-navigate', () => ({ useSurfaceNavigate: () => () => {} }))
// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))

type FakeButtonProps = {
  children?: ReactNode
  disabled?: boolean
  disabledReason?: string
  onPress?: () => void
}
vi.mock('@/components/ui/button', () => ({
  Button: ({ children, disabled, disabledReason, onPress }: FakeButtonProps) => (
    <button type="button" title={disabledReason} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}))

const COMPLETED = { outcome: 'completed', runId: 'run_1', actionId: 'act_1' }
const PLACES = 'create mentioned places'

type Commit = (patch: StorySettingsSessionPatch) => Promise<unknown>
type Held = { session: SaveSessionApi; run: ReturnType<typeof useRunClassifierNow> }

/** The Memory tab's knobs, as far as this needs them: one switch, stored off. */
function PlacesSection() {
  const [on, setOn] = useState(false)
  useStorySettingsSection({
    id: 'memory-knobs',
    tab: 'memory',
    dirtyFields: on ? [PLACES] : [],
    getPatch: () => ({ classifierMentionedPlaces: on }),
    reset: () => setOn(false),
  })
  return (
    <button type="button" onClick={() => setOn(true)}>
      {PLACES}
    </button>
  )
}

function Capture({ held }: { held: { current: Held | null } }) {
  const session = useStorySettingsSaveSession()
  const run = useRunClassifierNow('br_main')
  held.current = { session, run }
  return null
}

function mountRun(onCommit: Commit = async () => {}) {
  const held: { current: Held | null } = { current: null }
  render(
    <StorySettingsSaveSessionProvider onCommit={onCommit} confirmFlagged={false}>
      <PlacesSection />
      <Capture held={held} />
    </StorySettingsSaveSessionProvider>,
  )
  const session = () => held.current!.session
  return {
    session,
    starting: () => held.current!.run.starting,
    press: () => act(() => held.current!.run.press()),
    edit: () => fireEvent.click(screen.getByRole('button', { name: PLACES })),
    answer: (outcome: 'save' | 'discard' | 'cancel') =>
      act(async () => session().resolveLeave(outcome)),
  }
}

/** The next pass, out until it is ended. */
function holdPass() {
  const pass = Promise.withResolvers<unknown>()
  mocks.run.mockReturnValueOnce(pass.promise)
  return {
    end: (result: unknown = COMPLETED) => act(async () => pass.resolve(result)),
    fail: (error: unknown) => act(async () => pass.reject(error)),
  }
}

let warnToast: MockInstance<typeof toast.warning>
let errorToast: MockInstance<typeof toast.error>
let logWarn: MockInstance<typeof logger.warn>
let logError: MockInstance<typeof logger.error>

// By timer order, never elapsed time: a read settles in microtasks, then TanStack notifies on a
// zero timer. Two hops are past both, so a "no read" check can fail; the third is slack.
const flush = () =>
  act(async () => {
    for (let hop = 0; hop < 3; hop++) await new Promise((resolve) => setTimeout(resolve, 0))
  })

function expectSilence() {
  for (const spy of [warnToast, errorToast, logWarn, logError]) expect(spy).not.toHaveBeenCalled()
}

beforeEach(() => {
  mocks.run.mockReset()
  mocks.panel.mockReset()
  resetAllStores()
  warnToast = vi.spyOn(toast, 'warning').mockReturnValue('')
  errorToast = vi.spyOn(toast, 'error').mockReturnValue('')
  logWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  logError = vi.spyOn(logger, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  resetAllStores()
})

describe('a press on a clean tab', () => {
  it('starts a pass on the branch at once, over the app database', async () => {
    const pass = holdPass()
    const tab = mountRun()
    expect(tab.starting()).toBe(false)
    tab.press()

    expect(mocks.run.mock.calls).toEqual([
      ['br_main', { db: expect.anything(), runInTransaction: expect.any(Function) }],
    ])
    expect(tab.session().pendingLeave).toBe(false)
    expect(tab.starting()).toBe(true)
    await pass.end()
    expect(tab.starting()).toBe(false)
  })

  it('starts one pass for two quick presses, and says nothing', async () => {
    const pass = holdPass()
    const tab = mountRun()
    act(() => {
      tab.press()
      tab.press()
    })
    tab.press()
    expect(mocks.run).toHaveBeenCalledTimes(1)
    await pass.end()
    expectSilence()

    const next = holdPass()
    tab.press()
    expect(mocks.run).toHaveBeenCalledTimes(2)
    await next.end()
  })
})

describe('a press on a dirty tab', () => {
  it('asks first, and starts on Discard', async () => {
    const pass = holdPass()
    const tab = mountRun()
    tab.edit()
    tab.press()
    expect(tab.session().pendingLeave).toBe(true)
    expect(tab.starting()).toBe(false)
    expect(mocks.run).not.toHaveBeenCalled()

    await tab.answer('discard')
    expect(mocks.run).toHaveBeenCalledTimes(1)
    expect(tab.session().snapshot.dirtyFields).toEqual([])
    expect(tab.starting()).toBe(true)
    await pass.end()
    expect(tab.starting()).toBe(false)
  })

  it('starts only once a Save has landed', async () => {
    const pass = holdPass()
    const written = Promise.withResolvers<void>()
    const onCommit = vi.fn<Commit>(() => written.promise)
    const tab = mountRun(onCommit)
    tab.edit()
    tab.press()
    await tab.answer('save')
    expect(onCommit.mock.calls).toEqual([[{ settings: { classifierMentionedPlaces: true } }]])
    expect(mocks.run).not.toHaveBeenCalled()

    await act(async () => written.resolve())
    expect(mocks.run).toHaveBeenCalledTimes(1)
    await pass.end()
  })

  // The pass reads the switch from the open story, and no later pass reads its turns again.
  it('starts over the settings its Save wrote', async () => {
    const { db, runInTransaction } = await createTestDb()
    await db.insert(stories).values({
      id: 'story_tower',
      title: 'The tower',
      status: 'active',
      settings: STORY_SETTINGS_DEFAULTS,
      createdAt: 1,
      updatedAt: 1,
    })
    await rehydrateStories(db)
    currentStoryStore.set({
      storyId: 'story_tower',
      branchId: 'br_main',
      definition: STORY_DEFINITION,
      settings: STORY_SETTINGS_DEFAULTS,
    })
    const seen: (boolean | undefined)[] = []
    mocks.run.mockImplementation(async () => {
      seen.push(currentStoryStore.getCurrentStory()?.settings.classifierMentionedPlaces)
      return COMPLETED
    })
    const tab = mountRun((patch) =>
      saveStorySettingsSession('story_tower', patch, { db, runInTransaction }),
    )
    tab.edit()
    tab.press()
    expect(currentStoryStore.getCurrentStory()?.settings.classifierMentionedPlaces).toBe(false)

    await tab.answer('save')
    await waitFor(() => expect(seen).toEqual([true]))
    await waitFor(() => expect(tab.starting()).toBe(false))
  })

  it('starts nothing on Cancel, then or later', async () => {
    const tab = mountRun()
    tab.edit()
    tab.press()
    await tab.answer('cancel')
    expect(tab.session().pendingLeave).toBe(false)
    expect(tab.session().snapshot.dirtyFields).toEqual([PLACES])

    act(() => tab.session().discard())
    expect(mocks.run).not.toHaveBeenCalled()
    expect(tab.starting()).toBe(false)
  })

  it('asks again after a Cancel, and then starts on Discard', async () => {
    const pass = holdPass()
    const tab = mountRun()
    tab.edit()
    tab.press()
    await tab.answer('cancel')
    tab.press()
    expect(tab.session().pendingLeave).toBe(true)
    await tab.answer('discard')
    expect(mocks.run).toHaveBeenCalledTimes(1)
    await pass.end()
  })

  // A Discard under the prompt would lose the edit for a pass that can't start.
  it('refuses while an embedder switch is pending, without asking, and keeps the edit', () => {
    currentStoryStore.set({
      storyId: 'story_tower',
      branchId: 'br_main',
      definition: STORY_DEFINITION,
      settings: { ...STORY_SETTINGS_DEFAULTS, embedding_swap_target: 'local:other' },
    })
    const tab = mountRun()
    tab.edit()
    tab.press()
    expect(tab.session().pendingLeave).toBe(false)
    expect(tab.session().snapshot.dirtyFields).toEqual([PLACES])
    expect(mocks.run).not.toHaveBeenCalled()
    expect(warnToast.mock.calls).toEqual([['Unavailable while the embedder switch finishes.']])
    expect(logWarn.mock.calls).toEqual([
      ['app.run_classifier_now_refused', { branchId: 'br_main', blockedBy: 'embedder-swap' }],
    ])
  })

  it('starts nothing when the Save fails, and keeps the edit and the prompt', async () => {
    const onCommit = vi.fn<Commit>().mockRejectedValueOnce(new Error('disk full'))
    const tab = mountRun(onCommit)
    tab.edit()
    tab.press()
    await tab.answer('save')
    expect(mocks.run).not.toHaveBeenCalled()
    expect(tab.starting()).toBe(false)
    expect(tab.session().pendingLeave).toBe(true)
    expect(tab.session().snapshot.dirtyFields).toEqual([PLACES])

    const pass = holdPass()
    onCommit.mockResolvedValueOnce(undefined)
    await tab.answer('save')
    expect(mocks.run).toHaveBeenCalledTimes(1)
    await pass.end()
  })

  it('starts one pass for two presses behind the same prompt', async () => {
    const pass = holdPass()
    const tab = mountRun()
    tab.edit()
    tab.press()
    tab.press()
    await tab.answer('discard')
    expect(mocks.run).toHaveBeenCalledTimes(1)
    await pass.end()
    expectSilence()
  })
})

describe('how a start ends', () => {
  it.each([
    { blockedBy: 'embedder-swap', copy: 'Unavailable while the embedder switch finishes.' },
    { blockedBy: 'classifier-held', copy: 'This branch is held until you restart the app.' },
    { blockedBy: 'branch-not-open', copy: "Memory update couldn't start." },
  ])('warns and logs the code when $blockedBy refuses it', async ({ blockedBy, copy }) => {
    const pass = holdPass()
    const tab = mountRun()
    tab.press()
    await pass.end({ outcome: 'rejected', blockedBy })

    expect(warnToast.mock.calls).toEqual([[copy]])
    expect(errorToast).not.toHaveBeenCalled()
    expect(logWarn.mock.calls).toEqual([
      ['app.run_classifier_now_refused', { branchId: 'br_main', blockedBy }],
    ])
    expect(tab.starting()).toBe(false)
  })

  it('says it could not start, and logs, on a throw', async () => {
    const pass = holdPass()
    const tab = mountRun()
    tab.press()
    await pass.fail(new Error('bridge down'))

    expect(errorToast.mock.calls).toEqual([["Couldn't start the memory update."]])
    expect(warnToast).not.toHaveBeenCalled()
    expect(logError.mock.calls).toEqual([
      ['app.run_classifier_now_threw', { branchId: 'br_main', error: 'bridge down' }],
    ])
    expect(tab.starting()).toBe(false)
  })

  // The app root toasts a failed pass that neither a Send nor a re-run waits on, as this one.
  it.each([
    COMPLETED,
    { outcome: 'aborted', runId: 'run_1', actionId: 'act_1' },
    {
      outcome: 'failed',
      runId: 'run_1',
      actionId: 'act_1',
      error: { kind: 'orchestrator', detail: 'x' },
    },
  ])('says nothing of a pass that ended $outcome', async (result) => {
    const pass = holdPass()
    const tab = mountRun()
    tab.press()
    await pass.end(result)
    expectSilence()
    expect(tab.starting()).toBe(false)
  })
})

const HOUR_MS = 3_600_000

function mountBlock(over: Partial<ClassifierStatusBlockProps> = {}) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <StorySettingsSaveSessionProvider onCommit={async () => {}} confirmFlagged={false}>
        <ClassifierStatusBlock
          branchId="br_main"
          settings={STORY_SETTINGS_DEFAULTS}
          active
          openOnBranch
          editBlocked={false}
          gateReason={undefined}
          {...over}
        />
      </StorySettingsSaveSessionProvider>
    </QueryClientProvider>,
  )
}
const runButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Run classifier now' })

describe('ClassifierStatusBlock', () => {
  beforeEach(() => {
    mocks.panel.mockResolvedValue({
      status: {
        state: 'idle',
        lastSuccessAt: Date.now() - 2 * HOUR_MS,
        lastError: null,
        processedThrough: 47,
      },
      waiting: 3,
      work: null,
    })
  })

  it("shows the branch's stored status and starts its pass", async () => {
    mountBlock()
    expect(runButton().disabled).toBe(true)
    await screen.findByText('Last run 2h ago, through entry #47. 3 entries waiting.')
    expect(mocks.panel.mock.calls[0][0]).toEqual({
      branchId: 'br_main',
      settings: STORY_SETTINGS_DEFAULTS,
    })
    expect(runButton().disabled).toBe(false)

    const pass = holdPass()
    fireEvent.click(runButton())
    expect(mocks.run.mock.calls[0][0]).toBe('br_main')
    expect(runButton().disabled).toBe(true)
    await pass.end()
    expect(runButton().disabled).toBe(false)
  })

  it.each<[string, Partial<ClassifierStatusBlockProps>, string]>([
    [
      "the story isn't open on the branch",
      { openOnBranch: false },
      "This story isn't open on this branch. Open it in the reader to run the classifier.",
    ],
    [
      'a run holds the edit gate',
      { editBlocked: true, gateReason: 'Generation is in flight. Cancel to edit.' },
      'Generation is in flight. Cancel to edit.',
    ],
  ])('holds its button with the reason while %s', async (_name, over, reason) => {
    mountBlock(over)
    await screen.findByText('Last run 2h ago, through entry #47. 3 entries waiting.')
    expect(runButton().disabled).toBe(true)
    expect(runButton().title).toBe(reason)
  })

  it("keeps the last run's time moving on an idle screen", async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    try {
      mocks.panel.mockResolvedValue({
        status: {
          state: 'idle',
          lastSuccessAt: Date.now() - 2 * 60_000,
          lastError: null,
          processedThrough: 47,
        },
        waiting: 0,
        work: null,
      })
      mountBlock()
      await screen.findByText('Last run 2m ago, through entry #47.')
      act(() => void vi.advanceTimersByTime(60_000))
      expect(screen.queryByText('Last run 3m ago, through entry #47.')).not.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads nothing while its tab is hidden', async () => {
    mountBlock({ active: false })
    await flush()
    expect(mocks.panel).not.toHaveBeenCalled()
  })
})
