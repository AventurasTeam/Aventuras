// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { createQueryClient } from '@/lib/cache'
import type { DbCtx } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { generationStore, resetAllStores } from '@/lib/stores'

import { refreshStoryTurns, useStoryHasTurns } from './use-story-has-turns'

const actions = vi.hoisted(() => ({ storyHasTurns: vi.fn() }))

vi.mock('@/lib/actions', () => ({ storyHasTurns: actions.storyHasTurns }))
// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type HeldRead = { storyId: string; resolve: (has: boolean) => void; reject: (e: Error) => void }

const DB = {} as DbCtx['db']

/** Every read asked for, in order, each out until the test settles it. */
let reads: HeldRead[] = []
let error: MockInstance<typeof logger.error>

// A read settles in microtasks, then TanStack notifies on a zero timer.
const flush = () =>
  act(async () => {
    for (let hop = 0; hop < 3; hop++) await new Promise((resolve) => setTimeout(resolve, 0))
  })

async function doing(change: () => void): Promise<void> {
  act(change)
  await flush()
}

const land = (at: number, has: boolean) => doing(() => reads[at].resolve(has))

function mount(storyId?: string) {
  const navigation = stubNavigation(true)
  const client = createQueryClient()
  const { result } = renderHook(() => useStoryHasTurns(storyId, DB), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </NavigationContext.Provider>
    ),
  })
  return {
    hasTurns: () => result.current,
    focus: () => doing(() => navigation.emit('focus')),
    refresh: () => doing(() => void refreshStoryTurns(client)),
  }
}

/** A reversal that starts and ends, as an undo, a redo or a cancelled turn's does. */
const settle = () =>
  doing(() => {
    generationStore.setReversalInProgress(true)
    generationStore.setReversalInProgress(false)
  })

beforeEach(() => {
  reads = []
  resetAllStores()
  actions.storyHasTurns.mockReset().mockImplementation((storyId: string) => {
    const { promise, resolve, reject } = Promise.withResolvers<boolean>()
    reads.push({ storyId, resolve, reject })
    return promise
  })
  error = vi.spyOn(logger, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useStoryHasTurns', () => {
  it('is null until the read lands, then its answer', async () => {
    const mounted = mount('story_1')
    expect(mounted.hasTurns()).toBeNull()
    expect(reads.map((read) => read.storyId)).toEqual(['story_1'])

    await land(0, false)
    expect(mounted.hasTurns()).toBe(false)
  })

  it.each([
    ['a turn that lands', false, true],
    ['the last turn taken back', true, false],
  ])('reads again when a run or a reversal settles: %s', async (_what, before, after) => {
    const mounted = mount('story_1')
    await land(0, before)

    await settle()
    expect(reads).toHaveLength(2)
    expect(mounted.hasTurns()).toBeNull()

    await land(1, after)
    expect(mounted.hasTurns()).toBe(after)
  })

  it.each([
    ['a focus', (mounted: ReturnType<typeof mount>) => mounted.focus()],
    ['a refused save', (mounted: ReturnType<typeof mount>) => mounted.refresh()],
  ])('reads again after %s, and no longer trusts a "no turn" meanwhile', async (_what, again) => {
    const mounted = mount('story_1')
    await land(0, false)

    await again(mounted)
    expect(reads).toHaveLength(2)
    expect(mounted.hasTurns()).toBeNull()

    await land(1, true)
    expect(mounted.hasTurns()).toBe(true)
  })

  it('keeps a "has a turn" while it reads again', async () => {
    const mounted = mount('story_1')
    await land(0, true)

    await mounted.focus()
    expect(reads).toHaveLength(2)
    expect(mounted.hasTurns()).toBe(true)
  })

  it('is null over a failed read, which it logs', async () => {
    const mounted = mount('story_1')
    await doing(() => reads[0].reject(new Error('bridge down')))

    expect(mounted.hasTurns()).toBeNull()
    expect(error.mock.calls).toEqual([
      ['action_layer.story_has_turns_failed', { storyId: 'story_1', error: 'bridge down' }],
    ])
  })

  it('reads nothing without a story', async () => {
    const mounted = mount()
    await flush()
    expect(reads).toHaveLength(0)
    expect(mounted.hasTurns()).toBeNull()
  })
})
