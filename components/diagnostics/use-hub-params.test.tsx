// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { diagnosticsHubStore, type HubSelection } from '@/lib/stores'

import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from './stories/hub-story-reads'
import { stubNavigation } from './stories/stub-navigation'
import { useHubParams, type HubRouteParams } from './use-hub-params'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const clearParams = vi.fn<() => void>()

beforeEach(() => {
  clearParams.mockReset()
  vi.spyOn(diagnosticsHubStore, 'selectFromParam').mockResolvedValue(undefined)
  vi.spyOn(diagnosticsHubStore, 'refreshSelection').mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

type HubProps = { current: HubRouteParams; enabled?: boolean }

function mountHub(params: HubRouteParams, reactStrictMode = false, enabled = true) {
  const initialProps: HubProps = { current: params, enabled }
  return renderHook(
    ({ current, enabled: on = true }: HubProps) =>
      useHubParams(current, clearParams, HUB_STORY_DB, on),
    { initialProps, reactStrictMode },
  )
}

const mountHubOff = (params: HubRouteParams, reactStrictMode = false) =>
  mountHub(params, reactStrictMode, false)

function expectUntouched() {
  expect(diagnosticsHubStore.selectFromParam).not.toHaveBeenCalled()
  expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
  expect(clearParams).not.toHaveBeenCalled()
}

describe('useHubParams', () => {
  it('hands a branch param to selectFromParam once and clears it', () => {
    const { rerender } = mountHub({ branch: 'br_1' })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
      { kind: 'branch', branchId: 'br_1' },
      HUB_STORY_DB,
    )
    expect(clearParams).toHaveBeenCalledTimes(1)

    // A render still carrying it, before the clear lands, applies nothing again.
    rerender({ current: { branch: 'br_1' } })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(clearParams).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
  })

  it('hands a story param to selectFromParam once and clears it', () => {
    mountHub({ story: 'story_1' })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
      { kind: 'story', storyId: 'story_1' },
      HUB_STORY_DB,
    )
    expect(clearParams).toHaveBeenCalledTimes(1)
  })

  // The menu pops back to a mounted hub and sets the same param on it again.
  it('applies the same param again once it arrives after the clear', () => {
    const { rerender } = mountHub({ branch: 'br_1' })
    rerender({ current: {} })
    rerender({ current: { branch: 'br_1' } })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(2)
    expect(clearParams).toHaveBeenCalledTimes(2)
    expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
  })

  // The same id under the other param is a different arrival.
  it('applies a different param that arrives before the clear lands', () => {
    const { rerender } = mountHub({ branch: 'id_1' })
    rerender({ current: { story: 'id_1' } })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(2)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenLastCalledWith(
      { kind: 'story', storyId: 'id_1' },
      HUB_STORY_DB,
    )
    expect(clearParams).toHaveBeenCalledTimes(2)
  })

  it('reads a repeated or empty param as none', () => {
    mountHub({ branch: ['br_1', 'br_2'], story: '' })
    expect(diagnosticsHubStore.selectFromParam).not.toHaveBeenCalled()
    expect(clearParams).not.toHaveBeenCalled()
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it('lets branch win over story', () => {
    mountHub({ branch: 'br_1', story: 'story_2' })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
      { kind: 'branch', branchId: 'br_1' },
      HUB_STORY_DB,
    )
  })

  it('runs the mount refresh once with no param, and a later param applies without one', () => {
    const { rerender } = mountHub({})
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledWith(HUB_STORY_DB)

    rerender({ current: {} })
    rerender({ current: { story: 'story_1' } })
    rerender({ current: {} })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it("applies a param, and refreshes, once through StrictMode's effect replay", () => {
    mountHub({ branch: 'br_1' }, true)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(clearParams).toHaveBeenCalledTimes(1)
    cleanup()
    mountHub({}, true)
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])(
    'holds a param while diagnostics is off and applies it once on turning on (StrictMode %s)',
    (reactStrictMode) => {
      const { rerender } = mountHubOff({ branch: 'br_1' }, reactStrictMode)
      rerender({ current: { branch: 'br_1' }, enabled: false })
      expectUntouched()

      rerender({ current: { branch: 'br_1' }, enabled: true })
      rerender({ current: { branch: 'br_1' }, enabled: true })
      rerender({ current: {}, enabled: true })
      expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
      expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
        { kind: 'branch', branchId: 'br_1' },
        HUB_STORY_DB,
      )
      expect(clearParams).toHaveBeenCalledTimes(1)
      expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
    },
  )

  it.each([false, true])(
    'runs the mount refresh once on turning on with no param (StrictMode %s)',
    (reactStrictMode) => {
      const { rerender } = mountHubOff({}, reactStrictMode)
      expectUntouched()

      rerender({ current: {}, enabled: true })
      rerender({ current: {}, enabled: false })
      rerender({ current: {}, enabled: true })
      expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
      expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledWith(HUB_STORY_DB)
      expect(diagnosticsHubStore.selectFromParam).not.toHaveBeenCalled()
      expect(clearParams).not.toHaveBeenCalled()
    },
  )

  it('applies the param that is there on turning on, not the one it opened with', () => {
    const { rerender } = mountHubOff({ branch: 'br_1' })
    rerender({ current: { story: 'story_2' }, enabled: false })
    rerender({ current: { story: 'story_2' }, enabled: true })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
      { kind: 'story', storyId: 'story_2' },
      HUB_STORY_DB,
    )
  })

  it('runs the mount refresh when the param it opened with is gone on turning on', () => {
    const { rerender } = mountHubOff({ branch: 'br_1' })
    rerender({ current: {}, enabled: false })
    rerender({ current: {}, enabled: true })
    expect(diagnosticsHubStore.selectFromParam).not.toHaveBeenCalled()
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it('applies a param again that arrives while diagnostics is off, once it is on', () => {
    const { rerender } = mountHub({ branch: 'br_1' })
    rerender({ current: {}, enabled: false })
    rerender({ current: { branch: 'br_1' }, enabled: false })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)

    rerender({ current: { branch: 'br_1' }, enabled: true })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(2)
    expect(clearParams).toHaveBeenCalledTimes(2)
  })
})

describe('useHubParams on a hub that stays mounted under another screen', () => {
  function mountOnStack(params: HubRouteParams = {}, enabled = true) {
    const navigation = stubNavigation(true)
    const initialProps: HubProps = { current: params, enabled }
    const { rerender } = renderHook(
      ({ current, enabled: on = true }: HubProps) =>
        useHubParams(current, clearParams, HUB_STORY_DB, on),
      {
        initialProps,
        wrapper: ({ children }: { children: ReactNode }) => (
          <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
            {children}
          </NavigationContext.Provider>
        ),
      },
    )
    return {
      rerender,
      cover: () => act(() => navigation.emit('blur')),
      uncover: () => act(() => navigation.emit('focus')),
      /** The pop and the param land in one render, before the navigator reports the focus. */
      uncoverWith: (current: HubRouteParams) => {
        navigation.reset(true)
        rerender({ current })
        act(() => navigation.emit('focus'))
      },
    }
  }

  // The navigator reports a pushed route's focus once it has mounted.
  it("reads once on opening, the mount's own focus event included", () => {
    const { uncover } = mountOnStack()
    uncover()
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it('refreshes once each time the focus comes back, and not as it goes', () => {
    const { rerender, cover, uncover } = mountOnStack()
    cover()
    rerender({ current: {} })
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
    uncover()
    rerender({ current: {} })
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(2)
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenLastCalledWith(HUB_STORY_DB)
    cover()
    uncover()
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(3)
  })

  it('refreshes on the first return to a hub that opened with a param', () => {
    const { rerender, cover, uncover } = mountOnStack({ branch: 'br_1' })
    rerender({ current: {} })
    expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
    cover()
    uncover()
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  // The menu sets the param first and pops after, so it is applied while the hub is still covered.
  it('leaves a return to the param applied just before it, and refreshes on the next', () => {
    const { rerender, cover, uncover } = mountOnStack()
    cover()
    rerender({ current: { branch: 'br_1' } })
    rerender({ current: {} })
    uncover()
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
    cover()
    uncover()
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(2)
  })

  it('leaves a return to the param that lands with it', () => {
    const { rerender, cover, uncoverWith } = mountOnStack()
    cover()
    uncoverWith({ story: 'story_1' })
    rerender({ current: {} })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it('reads nothing on a return while diagnostics is off, and once on turning on', () => {
    const { rerender, cover, uncover } = mountOnStack({}, false)
    cover()
    uncover()
    expectUntouched()
    rerender({ current: {}, enabled: true })
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it('leaves a param waiting through a return while diagnostics is off', () => {
    const { rerender, cover, uncover } = mountOnStack({ branch: 'br_1' }, false)
    cover()
    uncover()
    expectUntouched()
    rerender({ current: { branch: 'br_1' }, enabled: true })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
  })

  describe('over the store', () => {
    type Branch = HubStoryFixture['branches'][number]

    const branch = (id: string, createdAt: number): Branch => ({
      id,
      storyId: 'story_1',
      name: id,
      parentBranchId: null,
      forkEntryId: null,
      createdAt,
    })

    let branches: Branch[] = []

    const remove = (id: string) => {
      branches.splice(
        branches.findIndex((row) => row.id === id),
        1,
      )
    }

    const settledOn = (branchId: string, ids: string[]) =>
      vi.waitFor(() => {
        const { selection } = diagnosticsHubStore.getHub()
        const { branches: held, ...rest } = selection as Extract<HubSelection, { status: 'ready' }>
        expect(rest).toEqual({ status: 'ready', storyId: 'story_1', branchId })
        expect(held.map((row) => row.id)).toEqual(ids)
      })

    /** Covered once the opening read has landed: still in flight, it would see the later change. */
    async function mountCovered() {
      const opened = diagnosticsHubStore.getHub().selection
      const hub = mountOnStack()
      await vi.waitFor(() => expect(diagnosticsHubStore.getHub().selection).not.toBe(opened))
      hub.cover()
      return hub
    }

    beforeEach(async () => {
      vi.restoreAllMocks()
      branches = [branch('br_main', 1), branch('br_fork', 2), branch('br_other', 3)]
      diagnosticsHubStore.reset()
      diagnosticsHubStore.__setReads(
        createHubStoryReads({ stories: [{ id: 'story_1', currentBranchId: 'br_main' }], branches }),
      )
      await diagnosticsHubStore.pickStory('story_1', HUB_STORY_DB)
      diagnosticsHubStore.pickBranch('br_fork')
    })

    afterEach(() => {
      diagnosticsHubStore.reset()
      diagnosticsHubStore.__setReads()
    })

    it('lists a branch forked while it was covered, keeping the pick', async () => {
      const { uncover } = await mountCovered()
      branches.push(branch('br_new', 4))
      uncover()
      await settledOn('br_fork', ['br_main', 'br_fork', 'br_other', 'br_new'])
    })

    it("falls back to the story's current branch once the picked one is deleted", async () => {
      const { uncover } = await mountCovered()
      remove('br_fork')
      uncover()
      await settledOn('br_main', ['br_main', 'br_other'])
    })

    // A refresh after the param's move in place would forget the pick it moved from.
    it("falls back to the pick a param moved from when the param's branch is gone", async () => {
      const { rerender, uncover } = await mountCovered()
      remove('br_other')
      rerender({ current: { branch: 'br_other' } })
      rerender({ current: {} })
      uncover()
      await settledOn('br_fork', ['br_main', 'br_fork'])
    })

    it('keeps an arrival held for a tab', async () => {
      const { uncover } = await mountCovered()
      branches.push(branch('br_new', 4))
      await diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_1' }, HUB_STORY_DB)
      uncover()
      await settledOn('br_fork', ['br_main', 'br_fork', 'br_other', 'br_new'])
      expect(diagnosticsHubStore.getHub().arrival).toEqual({ tab: 'deltas', actionId: 'act_1' })
    })
  })
})
