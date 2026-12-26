// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { diagnosticsHubStore } from '@/lib/stores'

import { useBranchTurns } from './use-branch-turns'
import { useClearNote } from './use-clear-note'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { stubNavigation } from '../stories/stub-navigation'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const FIXTURE: HubStoryFixture = {
  stories: [
    { id: 'story_tower', currentBranchId: 'br_main' },
    { id: 'story_harbor', currentBranchId: 'br_harbor' },
  ],
  branches: [
    {
      id: 'br_main',
      storyId: 'story_tower',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
    {
      id: 'br_fork',
      storyId: 'story_tower',
      name: 'fork-1',
      parentBranchId: 'br_main',
      forkEntryId: 'entry_47',
      createdAt: 2,
    },
    {
      id: 'br_harbor',
      storyId: 'story_harbor',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 3,
    },
  ],
}

beforeEach(async () => {
  diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
  await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
  diagnosticsHubStore.setSlot('turns', (current) => ({
    ...current,
    agedOutNote: true,
    detailPushed: true,
    expandedTurns: ['br_main:entry_47'],
  }))
})

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
})

function renderClearNote(focused = true) {
  const navigation = stubNavigation(focused)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
      {children}
    </NavigationContext.Provider>
  )
  const { rerender, unmount } = renderHook(() => useClearNote(useBranchTurns().branchId), {
    wrapper,
  })
  return {
    rerender,
    unmount,
    focus: () => act(() => navigation.emit('focus')),
    blur: () => act(() => navigation.emit('blur')),
  }
}

const slot = () => diagnosticsHubStore.getHub().slots.turns
const pickBranch = (branchId: string) => act(() => diagnosticsHubStore.pickBranch(branchId))

describe('useClearNote', () => {
  it('clears the note once another branch is picked, and nothing beside it', () => {
    renderClearNote()
    const before = slot()
    pickBranch('br_fork')
    expect(slot()).toEqual({ ...before, agedOutNote: false })
  })

  it('clears it as another story takes the tab away while it resolves', async () => {
    const { unmount } = renderClearNote()
    const picked = diagnosticsHubStore.pickStory('story_harbor', HUB_STORY_DB)
    unmount()
    expect(slot().agedOutNote).toBe(false)
    await picked
  })

  it('keeps it while the tab and its branch stay, whatever covers the hub meanwhile', () => {
    const { rerender, blur, focus } = renderClearNote()
    rerender()
    pickBranch('br_main')
    blur()
    focus()
    expect(slot().agedOutNote).toBe(true)
  })

  it('clears it as the tab is left on the same branch, and nothing beside it', () => {
    const { unmount } = renderClearNote()
    const before = slot()
    unmount()
    expect(slot()).toEqual({ ...before, agedOutNote: false })
  })

  it('leaves it to the hub on top as a covered one unmounts', () => {
    const { blur, unmount } = renderClearNote()
    blur()
    unmount()
    expect(slot().agedOutNote).toBe(true)
  })

  it('clears it as a hub that was covered, and is on top again, is left', () => {
    const { focus, unmount } = renderClearNote(false)
    focus()
    unmount()
    expect(slot().agedOutNote).toBe(false)
  })

  it('keeps one raised on the branch picked since', () => {
    renderClearNote()
    pickBranch('br_fork')
    act(() =>
      diagnosticsHubStore.setSlot('turns', (current) => ({ ...current, agedOutNote: true })),
    )
    expect(slot().agedOutNote).toBe(true)
  })

  it('leaves it to the hub on top while this one is covered', () => {
    const { focus } = renderClearNote(false)
    pickBranch('br_fork')
    expect(slot().agedOutNote).toBe(true)
    focus()
    expect(slot().agedOutNote).toBe(true)
  })

  it('goes by the focus the hub has as the branch changes', () => {
    const { blur, focus } = renderClearNote()
    blur()
    pickBranch('br_fork')
    expect(slot().agedOutNote).toBe(true)
    focus()
    pickBranch('br_main')
    expect(slot().agedOutNote).toBe(false)
  })

  it('writes nothing while no note is up', () => {
    diagnosticsHubStore.setSlot('turns', (current) => ({ ...current, agedOutNote: false }))
    renderClearNote()
    const before = slot()
    pickBranch('br_fork')
    expect(slot()).toBe(before)
  })
})
