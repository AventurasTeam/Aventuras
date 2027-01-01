// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { createQueryClient } from '@/lib/cache'
import { logger } from '@/lib/diagnostics'
import { generationStore, type RunState } from '@/lib/stores'

import { useBranchRead, type BranchRead } from './use-branch-read'

// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type HeldRead = {
  branchId: string
  resolve: (value: string) => void
  reject: (error: Error) => void
}
type Props = { branchId?: string; dep?: number; active?: boolean }

const KIND = 'app.piggyback_record_read_failed'

/** Every read asked for, in order, each out until the test settles it. */
let reads: HeldRead[] = []
let warn: MockInstance<typeof logger.warn>

function heldRead(branchId: string): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  reads.push({ branchId, resolve, reject })
  return promise
}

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

async function land(at: number, value: string): Promise<void> {
  reads[at].resolve(value)
  await flush()
}

async function fail(at: number, message = 'bridge down'): Promise<void> {
  reads[at].reject(new Error(message))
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

const settle = () =>
  doing(() => {
    generationStore.startRun(RUN)
    generationStore.finishRun(RUN.runId)
  })

function mountRead(initial: Props = {}, client = createQueryClient()) {
  const navigation = stubNavigation(true)
  const shown: BranchRead<string>[] = []
  const { rerender, unmount } = renderHook(
    ({ branchId = 'br_1', dep = 5, active = true }: Props) => {
      shown.push(
        useBranchRead({
          name: 'piggyback-record',
          branchId,
          deps: [dep],
          active,
          read: () => heldRead(branchId),
        }),
      )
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
    unmount,
  }
}

type Mounted = ReturnType<typeof mountRead>

const shows = (mounted: Mounted, shown: BranchRead<string>) =>
  waitFor(() => expect(mounted.latest()).toEqual(shown))

async function lands(mounted: Mounted, at: number, value: string): Promise<void> {
  await land(at, value)
  await shows(mounted, { data: value, failed: false, current: true })
}

/** `data` is what the reader still holds under the failure. */
async function fails(mounted: Mounted, at: number, data: string | null): Promise<void> {
  await fail(at)
  await shows(mounted, { data, failed: true, current: true })
}

beforeEach(() => {
  reads = []
  generationStore.__reset()
  warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useBranchRead', () => {
  it('has no data until its first read lands', async () => {
    const mounted = mountRead()
    await flush()
    expect(reads.map((read) => read.branchId)).toEqual(['br_1'])
    expect(mounted.latest()).toEqual({ data: null, failed: false, current: false })

    await lands(mounted, 0, 'first')
    expect(reads).toHaveLength(1)
  })

  it('reads again on a settle, keeping the last read while the next is out', async () => {
    const mounted = mountRead()
    await lands(mounted, 0, 'first')
    const landedAt = mounted.shown.length

    await settle()
    expect(reads).toHaveLength(2)
    expect(mounted.latest()).toEqual({ data: 'first', failed: false, current: false })

    await lands(mounted, 1, 'second')
    expect(mounted.shown.slice(landedAt).map((read) => read.data)).not.toContain(null)
  })

  it('reads again when a dep changes, keeping the last read meanwhile', async () => {
    const mounted = mountRead()
    await lands(mounted, 0, 'first')

    await mounted.show({ dep: 8 })
    expect(reads).toHaveLength(2)
    expect(mounted.latest()).toEqual({ data: 'first', failed: false, current: false })

    await lands(mounted, 1, 'second')
  })

  it('keeps reads of different names apart, on one branch with equal deps', async () => {
    const client = createQueryClient()
    const read = vi.fn((name: string) => Promise.resolve(`${name} data`))
    const useNamed = (name: 'classifier-panel' | 'piggyback-record') =>
      useBranchRead({
        name,
        branchId: 'br_1',
        deps: [5],
        active: true,
        read: () => read(name),
      })
    const { result } = renderHook(
      () => [useNamed('classifier-panel'), useNamed('piggyback-record')],
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    )
    await flush()
    expect(read.mock.calls).toEqual([['classifier-panel'], ['piggyback-record']])
    await waitFor(() =>
      expect(result.current.map((shown) => shown.data)).toEqual([
        'classifier-panel data',
        'piggyback-record data',
      ]),
    )
  })
})

const COVERS: [
  string,
  { cover: (mounted: Mounted) => Promise<void>; uncover: (mounted: Mounted) => Promise<void> },
][] = [
  [
    'its tab is hidden',
    {
      cover: (mounted) => mounted.show({ active: false }),
      uncover: (mounted) => mounted.show({ active: true }),
    },
  ],
  [
    'its screen is covered',
    {
      cover: (mounted) => mounted.emit('blur'),
      uncover: (mounted) => mounted.emit('focus'),
    },
  ],
]

describe.each(COVERS)('useBranchRead while %s', (_name, { cover, uncover }) => {
  it('neither reads nor renders on a settle, and reads once on the return', async () => {
    const mounted = mountRead()
    await lands(mounted, 0, 'first')
    await cover(mounted)
    const rendersCovered = mounted.shown.length

    await settle()
    await settle()
    expect(reads).toHaveLength(1)
    expect(mounted.shown).toHaveLength(rendersCovered)
    expect(mounted.latest()).toEqual({ data: 'first', failed: false, current: false })

    await uncover(mounted)
    expect(reads).toHaveLength(2)
    expect(mounted.latest()).toEqual({ data: 'first', failed: false, current: false })
    await lands(mounted, 1, 'second')
    expect(reads).toHaveLength(2)
  })

  // An edit in the reader settles nothing, so the key stands and only the return can ask again.
  it('reads again on a return that no settle came before', async () => {
    const mounted = mountRead()
    await lands(mounted, 0, 'first')
    await cover(mounted)
    await uncover(mounted)
    expect(reads).toHaveLength(2)

    await lands(mounted, 1, 'second')
  })

  it('keeps the data under a failure when the read of the return fails', async () => {
    const mounted = mountRead()
    await lands(mounted, 0, 'first')
    await cover(mounted)
    await uncover(mounted)

    await fails(mounted, 1, 'first')
    expect(warn.mock.calls).toEqual([[KIND, { branchId: 'br_1', error: 'bridge down' }]])
  })
})

describe('useBranchRead before it is shown', () => {
  it('reads nothing until its tab shows', async () => {
    const mounted = mountRead({ active: false })
    await settle()
    expect(reads).toHaveLength(0)
    expect(mounted.latest()).toEqual({ data: null, failed: false, current: false })

    await mounted.show({ active: true })
    expect(reads).toHaveLength(1)
  })
})

describe('a read that fails', () => {
  it('reads failed with no data when it is the first, and logs once', async () => {
    const mounted = mountRead()
    await fails(mounted, 0, null)
    expect(warn.mock.calls).toEqual([[KIND, { branchId: 'br_1', error: 'bridge down' }]])

    await mounted.show({})
    expect(warn).toHaveBeenCalledTimes(1)
    expect(reads).toHaveLength(1)
  })

  it('stays failed while the next read is out, until it lands', async () => {
    const mounted = mountRead()
    await lands(mounted, 0, 'first')
    await settle()
    await fails(mounted, 1, 'first')

    await settle()
    expect(reads).toHaveLength(3)
    expect(mounted.latest()).toEqual({ data: 'first', failed: true, current: false })
    await lands(mounted, 2, 'third')
  })

  it('logs once for two readers of the same read', async () => {
    const client = createQueryClient()
    const useOne = () =>
      useBranchRead({
        name: 'piggyback-record',
        branchId: 'br_1',
        active: true,
        read: () => heldRead('br_1'),
      })
    const { result } = renderHook(() => [useOne(), useOne()], {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    })
    await flush()
    expect(reads).toHaveLength(1)
    await fail(0)
    await waitFor(() => expect(result.current.map((read) => read.failed)).toEqual([true, true]))
    expect(warn).toHaveBeenCalledTimes(1)
  })

  // A reader mounting over the cache starts from what its last read left there.
  it('shows a cached read at once on a new mount, failed or not', async () => {
    const client = createQueryClient()
    const first = mountRead({}, client)
    await lands(first, 0, 'first')
    first.unmount()

    const second = mountRead({}, client)
    expect(second.shown[0]).toEqual({ data: 'first', failed: false, current: true })
    await fails(second, 1, 'first')
    second.unmount()

    const third = mountRead({}, client)
    expect(third.shown[0]).toEqual({ data: 'first', failed: true, current: true })
    await lands(third, 2, 'third')
  })
})

describe('a branch change', () => {
  it("drops the old branch's read, and its late one changes nothing", async () => {
    const mounted = mountRead()
    await lands(mounted, 0, 'first')
    await settle()

    const before = mounted.shown.length
    await mounted.show({ branchId: 'br_2' })
    expect(reads.map((read) => read.branchId)).toEqual(['br_1', 'br_1', 'br_2'])
    expect(mounted.shown.slice(before).map((read) => read.data)).not.toContain('first')
    expect(mounted.latest()).toEqual({ data: null, failed: false, current: false })

    await land(1, 'late')
    expect(mounted.latest()).toEqual({ data: null, failed: false, current: false })
    await lands(mounted, 2, 'theirs')
    expect(mounted.shown.map((read) => read.data)).not.toContain('late')
  })

  it("clears the old branch's failure", async () => {
    const mounted = mountRead()
    await fails(mounted, 0, null)

    await mounted.show({ branchId: 'br_2' })
    expect(mounted.latest()).toEqual({ data: null, failed: false, current: false })
  })

  it("drops the old branch's read while it is hidden too", async () => {
    const mounted = mountRead()
    await lands(mounted, 0, 'first')
    await mounted.show({ active: false })
    await mounted.show({ active: false, branchId: 'br_2' })
    expect(mounted.latest()).toEqual({ data: null, failed: false, current: false })
    expect(reads).toHaveLength(1)
  })
})
