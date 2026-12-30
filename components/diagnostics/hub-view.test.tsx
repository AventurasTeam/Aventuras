// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, render } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { View } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { diagnosticsHubStore } from '@/lib/stores'

import { HubView } from './hub-view'
import { createHubStoryReads, HUB_STORY_DB } from './stories/hub-story-reads'
import { stubNavigation } from './stories/stub-navigation'

// Stubbed: each reaches native code, or every tab's body, which this view's own rules don't need.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('@/components/shells/screen-shell', () => ({
  ScreenShell: ({ children }: { children: ReactNode }) => <View>{children}</View>,
}))
vi.mock('@/components/ui/keyboard-inset-column', () => ({
  KeyboardInsetColumn: ({ children }: { children: ReactNode }) => <View>{children}</View>,
}))
vi.mock('@/components/ui/empty-state', () => ({ EmptyState: () => null }))
vi.mock('@/components/ui/text', () => ({ Text: () => null }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
vi.mock('./filter-empty-state', () => ({ FilterEmptyState: () => null }))
vi.mock('./hub-tab-strip', () => ({ HubTabStrip: () => null, hubTabElementId: () => 'tab' }))
vi.mock('./selector-strip', () => ({ HubSelectorStrip: () => null }))
vi.mock('./tabs', () => ({ activeTabOf: () => 'turns', pushedBackOf: () => null }))

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const arrival = () => diagnosticsHubStore.getHub().arrival

// No capture holds either run, so each arrival is aged out at once, with nothing read.
const arriveAt = (actionId: string) =>
  act(() => {
    void diagnosticsHubStore.arrive({ tab: 'turns', actionId }, HUB_STORY_DB)
  })

/** A user edit's arrival on a branch whose story is still being read, until `settle`. */
function arriveOnUnread(focusBranchId: string) {
  const branch = { name: 'Main', parentBranchId: null, forkEntryId: null, createdAt: 0 }
  const reads = createHubStoryReads({
    stories: [{ id: 'story_1', currentBranchId: 'br_main' }],
    branches: [{ ...branch, id: 'br_main', storyId: 'story_1' }],
  })
  diagnosticsHubStore.__setReads(reads)
  const release = reads.hold()
  let pending = Promise.resolve()
  act(() => {
    pending = diagnosticsHubStore.arrive(
      { tab: 'turns', focusBranchId, focusDeltaId: 'delta_1' },
      HUB_STORY_DB,
    )
  })
  return {
    settle: () =>
      act(async () => {
        release()
        await pending
      }),
  }
}

function mountHub({ focused = true } = {}) {
  const navigation = stubNavigation(focused)
  const { unmount } = render(
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
      <HubView entries={[]} enabled onLeave={() => {}} onOpenSettings={() => {}} />
    </NavigationContext.Provider>,
  )
  return {
    cover: () => act(() => navigation.emit('blur')),
    uncover: () => act(() => navigation.emit('focus')),
    unmount,
  }
}

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
})

describe('what a hub holds as it goes', () => {
  // Kept, the next hub opened with no link would show a turn asked about in this one.
  it('drops its aged-out turn when popped from under another screen', () => {
    arriveAt('act_0dd5ee01')
    const { cover, unmount } = mountHub()
    cover()

    unmount()

    expect(arrival()).toBeNull()
  })

  it.each([
    ['found', 'br_main', 'ready'],
    ['not found', 'br_gone', 'aged-out'],
  ])('drops one whose story was %s only under the cover', async (_, branchId, resolution) => {
    const { settle } = arriveOnUnread(branchId)
    const { cover, unmount } = mountHub()
    expect(arrival()).toMatchObject({ resolution: 'resolving' })
    cover()
    await settle()
    expect(arrival()).toMatchObject({ resolution })

    unmount()

    expect(arrival()).toBeNull()
  })

  it('drops an arrival that came while it showed', () => {
    const { unmount } = mountHub()
    arriveAt('act_0dd5ee01')

    unmount()

    expect(arrival()).toBeNull()
  })

  it('keeps it under a cover, whose return finds it', () => {
    arriveAt('act_0dd5ee01')
    const { cover, uncover } = mountHub()

    cover()
    uncover()

    expect(arrival()).toMatchObject({ actionId: 'act_0dd5ee01' })
  })

  it('leaves alone an arrival made while it was covered', () => {
    arriveAt('act_0dd5ee01')
    const { cover, unmount } = mountHub()
    cover()
    arriveAt('act_1a7e0002')

    unmount()

    expect(arrival()).toMatchObject({ actionId: 'act_1a7e0002' })
  })

  it('leaves alone one made and settled under the cover, on the very row it held', async () => {
    arriveOnUnread('br_main')
    const { cover, unmount } = mountHub()
    cover()
    await arriveOnUnread('br_main').settle()

    unmount()

    expect(arrival()).toMatchObject({ focusBranchId: 'br_main', resolution: 'ready' })
  })

  it('leaves alone an arrival it never showed, having mounted under another screen', () => {
    arriveAt('act_0dd5ee01')

    mountHub({ focused: false }).unmount()

    expect(arrival()).toMatchObject({ actionId: 'act_0dd5ee01' })
  })
})
