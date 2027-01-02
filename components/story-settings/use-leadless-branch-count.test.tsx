// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { BranchLeadReadProvider, type BranchLeadReads } from '@/hooks/use-branch-lead'
import { createQueryClient } from '@/lib/cache'
import { db } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { generationStore, resetAllStores, type RunState } from '@/lib/stores'

import { useLeadlessBranchCount } from './use-leadless-branch-count'

const dbReads = vi.hoisted(() => ({ countLeadlessBranches: vi.fn() }))

// The runtime `db` is a bridge client; the read is what the hook composes.
vi.mock('@/lib/db', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  db: { name: 'the app database' },
  countLeadlessBranches: dbReads.countLeadlessBranches,
}))
// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type Input = Parameters<typeof useLeadlessBranchCount>[0]
type HeldRead = {
  asked: [storyId: string, exceptBranchId: string]
  resolve: (count: number) => void
  reject: (error: Error) => void
}

const INPUT: Input = { storyId: 'story_1', branchId: 'br_1', enabled: true }
const KIND = 'app.leadless_branches_read_failed'

/** Every read asked for, in order, each out until the test settles it. */
let reads: HeldRead[] = []
let warn: MockInstance<typeof logger.warn>

const READS: BranchLeadReads = {
  characters: () => Promise.reject(new Error('not read here')),
  leadlessBranches: (storyId, exceptBranchId) => {
    const { promise, resolve, reject } = Promise.withResolvers<number>()
    reads.push({ asked: [storyId, exceptBranchId], resolve, reject })
    return promise
  },
}

// By timer order, as in use-branch-lead.test.tsx: a read settles in microtasks, then TanStack
// notifies on a zero timer.
const flush = () =>
  act(async () => {
    for (let hop = 0; hop < 3; hop++) await new Promise((resolve) => setTimeout(resolve, 0))
  })

async function doing(change: () => void): Promise<void> {
  act(change)
  await flush()
}

async function land(at: number, count: number): Promise<void> {
  reads[at].resolve(count)
  await flush()
}

async function fail(at: number): Promise<void> {
  reads[at].reject(new Error('bridge down'))
  await flush()
}

const RUN: RunState = {
  runId: 'run_1',
  kind: 'per-turn',
  gateBehavior: 'hard-gate',
  interruptible: null,
  beforeTurn: false,
  actionId: 'act_1',
  storyId: 'story_1',
  branchId: 'br_1',
  abortController: new AbortController(),
  currentPhase: '',
  intermediates: {},
  terminal: Promise.resolve(),
  resolveTerminal: () => {},
}

function mountCount(over: Partial<Input> = {}, client = createQueryClient()) {
  const navigation = stubNavigation(true)
  const { result, rerender, unmount } = renderHook(
    (input: Input) => useLeadlessBranchCount(input),
    {
      initialProps: { ...INPUT, ...over },
      wrapper: ({ children }: { children: ReactNode }) => (
        <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
          <QueryClientProvider client={client}>
            <BranchLeadReadProvider value={READS}>{children}</BranchLeadReadProvider>
          </QueryClientProvider>
        </NavigationContext.Provider>
      ),
    },
  )
  return {
    count: () => result.current,
    show: (next: Partial<Input>) => doing(() => rerender({ ...INPUT, ...next })),
    focus: () => doing(() => navigation.emit('focus')),
    unmount,
  }
}

beforeEach(() => {
  reads = []
  resetAllStores()
  dbReads.countLeadlessBranches.mockReset()
  warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useLeadlessBranchCount', () => {
  it('reads only once enabled, and is null until the count lands', async () => {
    const mounted = mountCount({ enabled: false })
    await flush()
    expect(reads).toHaveLength(0)
    expect(mounted.count()).toBeNull()

    await mounted.show({ enabled: true })
    expect(reads.map((read) => read.asked)).toEqual([['story_1', 'br_1']])
    expect(mounted.count()).toBeNull()

    await land(0, 2)
    expect(mounted.count()).toBe(2)
  })

  it('is null while disabled, and has its count at once when enabled again', async () => {
    const mounted = mountCount()
    await land(0, 2)
    await mounted.show({ enabled: false })
    expect(mounted.count()).toBeNull()

    await mounted.show({ enabled: true })
    expect(mounted.count()).toBe(2)
  })

  // The screen's focus event comes before its panel mounts, so nothing marks the cached count stale.
  it('reads again on a fresh mount over a count still cached', async () => {
    const client = createQueryClient()
    const first = mountCount({}, client)
    await land(0, 2)
    first.unmount()

    const reopened = mountCount({}, client)
    await flush()
    expect(reads).toHaveLength(2)
    await land(1, 0)
    expect(reopened.count()).toBe(0)
  })

  it('reads nothing for a story with no current branch', async () => {
    const mounted = mountCount({ branchId: null })
    await flush()
    expect(reads).toHaveLength(0)
    expect(mounted.count()).toBeNull()
  })

  it('reads again on a settle', async () => {
    const mounted = mountCount()
    await land(0, 2)
    await doing(() => {
      generationStore.startRun(RUN)
      generationStore.finishRun(RUN.runId)
    })
    expect(reads).toHaveLength(2)
    await land(1, 1)
    expect(mounted.count()).toBe(1)
  })

  // A sibling branch can be deleted or given a lead while another screen covers this one.
  it.each<[string, boolean]>([
    ['at once while it is enabled', true],
    ['when it is next enabled, after being off', false],
  ])('reads again on a return to the screen, %s', async (_name, enabled) => {
    const mounted = mountCount()
    await land(0, 2)
    await mounted.show({ enabled })
    await mounted.focus()
    expect(reads).toHaveLength(enabled ? 2 : 1)

    await mounted.show({ enabled: true })
    expect(reads).toHaveLength(2)
    await land(1, 0)
    expect(mounted.count()).toBe(0)
  })

  it('is null after a failed read, a failed re-read included, and logs each', async () => {
    const mounted = mountCount()
    await fail(0)
    expect(mounted.count()).toBeNull()

    await mounted.focus()
    await land(1, 2)
    expect(mounted.count()).toBe(2)

    await mounted.focus()
    await fail(2)
    expect(mounted.count()).toBeNull()
    expect(warn.mock.calls).toEqual([
      [KIND, { storyId: 'story_1', error: 'bridge down' }],
      [KIND, { storyId: 'story_1', error: 'bridge down' }],
    ])
  })

  it('reads the app database with no provider', async () => {
    dbReads.countLeadlessBranches.mockResolvedValue(3)
    const client = createQueryClient()
    const { result } = renderHook(() => useLeadlessBranchCount(INPUT), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    })
    await flush()
    expect(dbReads.countLeadlessBranches.mock.calls).toEqual([['story_1', 'br_1', db]])
    expect(result.current).toBe(3)
  })
})
