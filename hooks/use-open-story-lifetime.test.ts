// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { STORY_DEFINITION } from '@/lib/actions/turns/__tests__/fixtures'
import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { branchesStore, currentStoryStore, type BranchRow } from '@/lib/stores'

import { closeStoryLeftStack, useOpenStoryLifetime } from './use-open-story-lifetime'

type Route = { key: string; name: string; params?: object }

const nav = vi.hoisted(() => {
  const state = { ready: true, stale: false as boolean, routes: [] as Route[] }
  const listeners = new Map<string, () => void>()
  const container = {
    isReady: () => state.ready,
    getRootState: () => ({
      key: 'root-k',
      index: 0,
      routeNames: ['__root'],
      type: 'stack',
      stale: false as const,
      routes: [
        {
          key: '__root-k',
          name: '__root',
          state: {
            key: 'stack-k',
            index: state.routes.length - 1,
            routeNames: [],
            type: 'stack',
            stale: state.stale,
            routes: state.routes,
          },
        },
      ],
    }),
    addListener: vi.fn((event: string, listener: () => void) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    }),
  }
  return { state, listeners, container }
})

// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', () => ({
  CommonActions: { reset: (payload: object) => ({ type: 'RESET', payload }) },
}))
vi.mock('expo-router', () => ({ useNavigationContainerRef: () => nav.container }))

const LIBRARY: Route = { key: 'index-k', name: 'index' }
const APP_SETTINGS: Route = { key: 'settings-k', name: 'settings/index' }
const HUB: Route = { key: 'hub-k', name: 'diagnostics/index' }
const READER: Route = {
  key: 'reader-k',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_1' },
}
const SIBLING_READER: Route = {
  key: 'sibling-k',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_2' },
}
const STORY_SETTINGS: Route = {
  key: 'story-settings-k',
  name: 'story-settings/[storyId]',
  params: { storyId: 'story_1' },
}
const WORLD: Route = { key: 'world-k', name: 'world/[branchId]', params: { branchId: 'br_1' } }
const OTHER_READER: Route = {
  key: 'other-k',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_other' },
}

function branchRow(id: string): BranchRow {
  return { id, name: id, parentBranchId: null, forkEntryId: null, createdAt: 0 }
}

function openStory(): void {
  currentStoryStore.open({
    storyId: 'story_1',
    branchId: 'br_1',
    definition: STORY_DEFINITION,
    settings: STORY_SETTINGS_DEFAULTS,
  })
}

const openStoryId = () => currentStoryStore.getCurrentStory()?.storyId ?? null

function closeOn(routes: Route[]): string | null {
  nav.state.routes = routes
  closeStoryLeftStack(nav.container)
  return openStoryId()
}

beforeEach(() => {
  currentStoryStore.__reset()
  branchesStore.__reset()
  branchesStore.hydrate('story_1', [branchRow('br_1'), branchRow('br_2')])
  nav.state.ready = true
  nav.state.stale = false
  nav.listeners.clear()
  openStory()
})

afterEach(cleanup)

describe('closeStoryLeftStack', () => {
  it('closes the story once its last route leaves for the story list', () => {
    expect(closeOn([LIBRARY])).toBeNull()
  })

  it('closes it under an App Settings that sits on the story list', () => {
    expect(closeOn([LIBRARY, APP_SETTINGS])).toBeNull()
  })

  it("closes it when only another story's screens are left", () => {
    expect(closeOn([LIBRARY, OTHER_READER])).toBeNull()
  })

  it.each<[string, Route[]]>([
    ['App Settings over its reader', [LIBRARY, READER, APP_SETTINGS]],
    [
      'the hub and App Settings over its Story Settings',
      [LIBRARY, STORY_SETTINGS, APP_SETTINGS, HUB],
    ],
    ['its World over its reader', [LIBRARY, READER, WORLD]],
    ['its Story Settings alone', [LIBRARY, STORY_SETTINGS]],
    ['a reader of another of its branches', [LIBRARY, SIBLING_READER]],
  ])('keeps it open with %s', (_case, routes) => {
    expect(closeOn(routes)).toBe('story_1')
  })

  it('reads nothing before the container is ready or while the stack is stale', () => {
    nav.state.ready = false
    expect(closeOn([LIBRARY])).toBe('story_1')
    nav.state.ready = true
    nav.state.stale = true
    expect(closeOn([LIBRARY])).toBe('story_1')
  })
})

describe('useOpenStoryLifetime', () => {
  it('closes the story on the navigation state change that drops its last route', () => {
    const { unmount } = renderHook(() => useOpenStoryLifetime())
    const onState = nav.listeners.get('state')
    expect(onState).toBeDefined()

    nav.state.routes = [LIBRARY, READER, APP_SETTINGS]
    onState?.()
    expect(openStoryId()).toBe('story_1')

    nav.state.routes = [LIBRARY]
    onState?.()
    expect(openStoryId()).toBeNull()

    unmount()
    expect(nav.listeners.has('state')).toBe(false)
  })
})
