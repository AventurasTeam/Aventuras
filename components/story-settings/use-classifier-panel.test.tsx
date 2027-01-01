// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { createQueryClient } from '@/lib/cache'
import { STORY_SETTINGS_DEFAULTS, type StorySettings } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { ClassifierPanelRead } from '@/lib/pipeline'
import { generationStore, type RunState } from '@/lib/stores'

import type { ClassifierPanelState } from './classifier-panel'
import { useClassifierPanel } from './use-classifier-panel'

const reads = vi.hoisted(() => ({
  panel: vi.fn<(...args: unknown[]) => Promise<ClassifierPanelRead>>(),
}))

vi.mock('@/lib/pipeline', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readClassifierPanel: reads.panel,
}))
// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type Props = { branchId?: string; settings?: StorySettings; active?: boolean }

/** An idle branch read through `processedThrough`. */
const idleRead = (processedThrough: number, waiting = 0): ClassifierPanelRead => ({
  status: { state: 'idle', lastSuccessAt: 1_000, lastError: null, processedThrough },
  waiting,
  work: null,
})
const idleState = (readThrough: number, waiting = 0): ClassifierPanelState => ({
  kind: 'idle',
  lastRunAt: 1_000,
  readThrough,
  waiting,
})

// By timer order, never elapsed time: a read settles in microtasks, then TanStack notifies on a
// zero timer. Two hops are past both, so a "no read" check can fail; the third is slack.
const flush = () =>
  act(async () => {
    for (let hop = 0; hop < 3; hop++) await new Promise((resolve) => setTimeout(resolve, 0))
  })

async function doing(change: () => void): Promise<void> {
  act(change)
  await flush()
}

function run(kind: string, branchId: string): RunState {
  return {
    runId: `run_${branchId}`,
    kind,
    gateBehavior: 'hard-gate',
    interruptible: null,
    beforeTurn: false,
    actionId: 'act_1',
    storyId: 'story_1',
    branchId,
    abortController: new AbortController(),
    currentPhase: '',
    intermediates: {},
    terminal: Promise.resolve(),
    resolveTerminal: () => {},
  }
}

const start = (kind: string, branchId: string) =>
  doing(() => generationStore.startRun(run(kind, branchId)))
const finish = (branchId: string) => doing(() => generationStore.finishRun(`run_${branchId}`))

function mountPanel(initial: Props = {}) {
  const client = createQueryClient()
  const navigation = stubNavigation(true)
  const shown: ClassifierPanelState[] = []
  const { rerender } = renderHook(
    ({ branchId = 'br_1', settings = STORY_SETTINGS_DEFAULTS, active = true }: Props) => {
      shown.push(useClassifierPanel({ branchId, settings, active }))
    },
    {
      initialProps: initial,
      wrapper: ({ children }: { children: ReactNode }) => (
        <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </NavigationContext.Provider>
      ),
    },
  )
  return {
    shown,
    latest: () => shown.at(-1),
    show: (props: Props) => doing(() => rerender(props)),
    emit: (event: 'focus' | 'blur') => doing(() => navigation.emit(event)),
  }
}

type Mounted = ReturnType<typeof mountPanel>

const shows = (panel: Mounted, state: ClassifierPanelState) =>
  waitFor(() => expect(panel.latest()).toEqual(state))

/** Mounted, with the branch's first read landed. */
async function mountRead() {
  reads.panel.mockResolvedValueOnce(idleRead(47, 3))
  const panel = mountPanel()
  await flush()
  await shows(panel, idleState(47, 3))
  return panel
}

beforeEach(() => {
  reads.panel.mockReset()
  generationStore.__reset()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useClassifierPanel', () => {
  it('reads loading, then the branch under its stored settings', async () => {
    const panel = await mountRead()
    expect(panel.shown[0]).toEqual({ kind: 'loading' })
    expect(reads.panel.mock.calls).toEqual([
      [{ branchId: 'br_1', settings: STORY_SETTINGS_DEFAULTS }, { db: expect.anything() }],
    ])
  })

  it('reads again on a settle, and never reads loading again', async () => {
    const panel = await mountRead()
    const landedAt = panel.shown.length
    reads.panel.mockResolvedValueOnce(idleRead(49))
    await start('per-turn', 'br_1')
    expect(reads.panel).toHaveBeenCalledTimes(1)

    await finish('br_1')
    expect(reads.panel).toHaveBeenCalledTimes(2)
    await shows(panel, idleState(49))
    expect(panel.shown.slice(landedAt).map((state) => state.kind)).not.toContain('loading')
  })

  it.each<[string, Partial<StorySettings>]>([
    ['the cadence', { classifierCadence: 9 }],
    ['auto-close', { chapterAutoClose: false }],
    ['the chapter threshold', { chapterTokenThreshold: 8_000 }],
  ])('reads again once a save changes %s', async (_name, change) => {
    const panel = await mountRead()
    reads.panel.mockResolvedValueOnce(idleRead(47, 4))
    const settings = { ...STORY_SETTINGS_DEFAULTS, ...change }
    await panel.show({ settings })

    expect(reads.panel).toHaveBeenCalledTimes(2)
    expect(reads.panel.mock.calls[1][0]).toEqual({ branchId: 'br_1', settings })
    await shows(panel, idleState(47, 4))
  })

  // A close picked by hand owes a pass, and a pick its pre-flight refuses goes with no run to settle.
  it("reads again once the close picked on the branch is dropped, not another branch's", async () => {
    generationStore.setPendingClose('br_1', { endEntryId: 'e9' })
    generationStore.setPendingClose('br_other', { endEntryId: 'e9' })
    const panel = await mountFailed()
    await doing(() => generationStore.clearPendingClose('br_other'))
    expect(reads.panel).toHaveBeenCalledTimes(1)

    reads.panel.mockResolvedValueOnce({ ...failedRead, work: null })
    await doing(() => generationStore.clearPendingClose('br_1'))
    expect(reads.panel).toHaveBeenCalledTimes(2)
    await shows(panel, { ...FAILED, owed: false })
  })

  it("doesn't read again for a setting its answer doesn't turn on", async () => {
    const panel = await mountRead()
    await panel.show({ settings: { ...STORY_SETTINGS_DEFAULTS, suggestionsEnabled: false } })
    expect(reads.panel).toHaveBeenCalledTimes(1)
  })

  it('reads running as a pass starts on the branch, with no new read', async () => {
    const panel = await mountRead()
    await start('periodic-classifier', 'br_other')
    expect(panel.latest()).toEqual(idleState(47, 3))

    await start('periodic-classifier', 'br_1')
    expect(panel.latest()).toEqual({ kind: 'running' })
    expect(reads.panel).toHaveBeenCalledTimes(1)
  })

  it('reads unreadable, and logs, when its read fails', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    reads.panel.mockRejectedValueOnce(new Error('bridge down'))
    const panel = mountPanel()
    await flush()

    await shows(panel, { kind: 'unreadable' })
    expect(warn.mock.calls).toEqual([
      ['app.classifier_panel_read_failed', { branchId: 'br_1', error: 'bridge down' }],
    ])
  })

  it('shows the branch as it is after a turn in the reader above it', async () => {
    const panel = await mountRead()
    await panel.emit('blur')
    await start('per-turn', 'br_1')
    await finish('br_1')
    expect(reads.panel).toHaveBeenCalledTimes(1)

    reads.panel.mockResolvedValueOnce(idleRead(47, 5))
    await panel.emit('focus')
    expect(reads.panel).toHaveBeenCalledTimes(2)
    await shows(panel, idleState(47, 5))
  })

  it("reads loading, then the new branch, after a branch change, whenever the old one's read lands", async () => {
    const panel = await mountRead()
    const old = Promise.withResolvers<ClassifierPanelRead>()
    reads.panel.mockReturnValueOnce(old.promise)
    await start('per-turn', 'br_1')
    await finish('br_1')

    const theirs = Promise.withResolvers<ClassifierPanelRead>()
    reads.panel.mockReturnValueOnce(theirs.promise)
    await panel.show({ branchId: 'br_2' })
    expect(panel.latest()).toEqual({ kind: 'loading' })

    old.resolve(idleRead(49))
    await flush()
    expect(panel.latest()).toEqual({ kind: 'loading' })
    theirs.resolve(idleRead(12, 1))
    await flush()
    await shows(panel, idleState(12, 1))
    expect(panel.shown).not.toContainEqual(idleState(49))
  })

  it('reads nothing while its tab is hidden', async () => {
    const panel = mountPanel({ active: false })
    await flush()
    expect(reads.panel).not.toHaveBeenCalled()
    expect(panel.latest()).toEqual({ kind: 'loading' })
  })
})

const PASS = 'periodic-classifier'
const LOADING: ClassifierPanelState = { kind: 'loading' }
const RUNNING: ClassifierPanelState = { kind: 'running' }
const UNREADABLE: ClassifierPanelState = { kind: 'unreadable' }
const FAILED = { kind: 'failed', reason: 'rate limit exceeded', owed: true } as const

const failedRead: ClassifierPanelRead = {
  status: {
    state: 'failed',
    lastSuccessAt: 1_000,
    lastError: 'rate limit exceeded',
    processedThrough: 47,
  },
  waiting: 3,
  work: 'pass',
}

/** Every state shown, in order, with a rerender's repeat counted once. */
const inOrder = (shown: ClassifierPanelState[]) =>
  shown.filter((state, at) => at === 0 || JSON.stringify(state) !== JSON.stringify(shown[at - 1]))

/** The next read, out until the test settles it. */
function holdRead() {
  const held = Promise.withResolvers<ClassifierPanelRead>()
  reads.panel.mockReturnValueOnce(held.promise)
  return held
}

type HeldRead = ReturnType<typeof holdRead>

async function land(held: HeldRead, read: ClassifierPanelRead): Promise<void> {
  held.resolve(read)
  await flush()
}

async function fail(held: HeldRead): Promise<void> {
  held.reject(new Error('bridge down'))
  await flush()
}

const abort = (branchId: string) =>
  doing(() => void generationStore.abortRun(`run_${branchId}`, 'failed'))

/** Mounted on a branch whose last run failed and still owes its pass. */
async function mountFailed() {
  reads.panel.mockResolvedValueOnce(failedRead)
  const panel = mountPanel()
  await flush()
  await shows(panel, FAILED)
  return panel
}

const COVERS: [
  string,
  { cover: (panel: Mounted) => Promise<void>; uncover: (panel: Mounted) => Promise<void> },
][] = [
  [
    'its tab was hidden',
    {
      cover: (panel) => panel.show({ active: false }),
      uncover: (panel) => panel.show({ active: true }),
    },
  ],
  [
    'its screen was covered',
    { cover: (panel) => panel.emit('blur'), uncover: (panel) => panel.emit('focus') },
  ],
]

describe('useClassifierPanel after a pass', () => {
  // The read in hand was taken before the pass, so nothing in it says how the pass went.
  it('reads running until the read for its end lands', async () => {
    const panel = await mountFailed()
    await start(PASS, 'br_1')
    const next = holdRead()
    await finish('br_1')
    expect(reads.panel).toHaveBeenCalledTimes(2)

    await land(next, idleRead(71))
    await shows(panel, idleState(71))
    expect(inOrder(panel.shown)).toEqual([LOADING, FAILED, RUNNING, idleState(71)])
  })

  it.each(COVERS)('does so for a pass that ran while %s', async (_name, { cover, uncover }) => {
    const panel = await mountFailed()
    await cover(panel)
    await start(PASS, 'br_1')
    await finish('br_1')
    expect(reads.panel).toHaveBeenCalledTimes(1)

    const next = holdRead()
    await uncover(panel)
    expect(reads.panel).toHaveBeenCalledTimes(2)
    expect(panel.latest()).toEqual(RUNNING)

    await land(next, idleRead(71))
    await shows(panel, idleState(71))
    expect(inOrder(panel.shown)).toEqual([LOADING, FAILED, RUNNING, idleState(71)])
  })

  it('reads running, not loading, when the pass ends before any read lands', async () => {
    await start(PASS, 'br_1')
    const first = holdRead()
    const panel = mountPanel()
    await flush()
    const next = holdRead()
    await finish('br_1')
    await land(first, failedRead)
    expect(panel.latest()).toEqual(RUNNING)

    await land(next, idleRead(71))
    await shows(panel, idleState(71))
    expect(inOrder(panel.shown)).toEqual([RUNNING, idleState(71)])
  })

  it('reads loading, then the branch, when mounted after the pass ended', async () => {
    await start(PASS, 'br_1')
    await finish('br_1')
    const panel = await mountRead()
    expect(inOrder(panel.shown)).toEqual([LOADING, idleState(47, 3)])
  })

  it('reads running until a failed pass is read as failed', async () => {
    const panel = await mountRead()
    await start(PASS, 'br_1')
    const next = holdRead()
    await abort('br_1')
    expect(panel.latest()).toEqual(RUNNING)

    await land(next, failedRead)
    await shows(panel, FAILED)
    expect(inOrder(panel.shown)).toEqual([LOADING, idleState(47, 3), RUNNING, FAILED])
  })

  it('reads unreadable once the read for its end fails, and stays so', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const panel = await mountFailed()
    await start(PASS, 'br_1')
    const next = holdRead()
    await finish('br_1')
    await fail(next)
    await shows(panel, UNREADABLE)

    holdRead()
    await start('per-turn', 'br_1')
    await finish('br_1')
    expect(inOrder(panel.shown)).toEqual([LOADING, FAILED, RUNNING, UNREADABLE])
  })

  it("doesn't let a read that failed before the pass show after it", async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
    reads.panel.mockRejectedValueOnce(new Error('bridge down'))
    const panel = mountPanel()
    await flush()
    await shows(panel, UNREADABLE)

    await start(PASS, 'br_1')
    const next = holdRead()
    await finish('br_1')
    expect(panel.latest()).toEqual(RUNNING)

    await land(next, idleRead(71))
    await shows(panel, idleState(71))
    expect(inOrder(panel.shown)).toEqual([LOADING, UNREADABLE, RUNNING, idleState(71)])
  })

  it("waits for a second pass's read when it starts before the first one's lands", async () => {
    const panel = await mountFailed()
    await start(PASS, 'br_1')
    const first = holdRead()
    await finish('br_1')
    await start(PASS, 'br_1')
    await land(first, failedRead)
    const second = holdRead()
    await finish('br_1')
    expect(panel.latest()).toEqual(RUNNING)

    await land(second, idleRead(71))
    await shows(panel, idleState(71))
    expect(inOrder(panel.shown)).toEqual([LOADING, FAILED, RUNNING, idleState(71)])
  })

  it('owes the other branch nothing after a branch change, nor this one on the way back', async () => {
    const panel = await mountFailed()
    await start(PASS, 'br_1')
    const old = holdRead()
    await finish('br_1')
    const theirs = holdRead()
    await panel.show({ branchId: 'br_2' })
    expect(panel.latest()).toEqual(LOADING)
    await land(theirs, idleRead(12, 1))
    await shows(panel, idleState(12, 1))

    await panel.show({ branchId: 'br_1' })
    expect(panel.latest()).toEqual(LOADING)
    await land(old, idleRead(71))
    await shows(panel, idleState(71))
  })

  it.each([
    ['a turn', 'per-turn', 'br_1'],
    ['a pass on another branch', PASS, 'br_other'],
  ])('keeps the last read while it reads again after %s', async (_name, kind, branchId) => {
    const panel = await mountFailed()
    await start(kind, branchId)
    const next = holdRead()
    await finish(branchId)
    expect(reads.panel).toHaveBeenCalledTimes(2)
    expect(panel.latest()).toEqual(FAILED)

    await land(next, idleRead(71))
    await shows(panel, idleState(71))
    expect(inOrder(panel.shown)).toEqual([LOADING, FAILED, idleState(71)])
  })
})
