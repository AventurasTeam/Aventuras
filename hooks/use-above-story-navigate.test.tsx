// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, assertType, beforeEach, describe, expect, it, vi } from 'vitest'

import { STORY_SETTINGS_DEFAULTS, storyDefinitionSchema } from '@/lib/db'
import { branchesStore, currentStoryStore, type BranchRow } from '@/lib/stores'

import { useAboveStoryNavigate, type AboveStoryHref } from './use-above-story-navigate'

// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

const router = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }))
vi.mock('expo-router', () => ({ useRouter: () => router }))

const surfaceNavigate = vi.hoisted(() => vi.fn<(path: string) => void>())
vi.mock('./use-surface-navigate', () => ({ useSurfaceNavigate: () => surfaceNavigate }))

type StackRoute = { key: string; name: string; params?: object }
type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const LIBRARY: StackRoute = { key: 'home', name: 'index' }
const APP_SETTINGS: StackRoute = { key: 'settings', name: 'settings/index' }
const HUB: StackRoute = { key: 'hub', name: 'diagnostics/index' }
const READER: StackRoute = {
  key: 'reader',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_1' },
}
const FORK_READER: StackRoute = {
  key: 'fork',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_2' },
}
const STORY_SETTINGS: StackRoute = {
  key: 'story-settings',
  name: 'story-settings/[storyId]',
  params: { storyId: 'story_1' },
}
const OTHER_STORY_SETTINGS: StackRoute = {
  key: 'other-story-settings',
  name: 'story-settings/[storyId]',
  params: { storyId: 'story_2' },
}

const SETTINGS_LINK = '/settings?tab=diagnostics'

function openStory(storyId: string, branchId: string): void {
  currentStoryStore.set({
    storyId,
    branchId,
    definition: storyDefinitionSchema.parse({
      mode: 'adventure',
      narration: 'second',
      genre: { label: 'Fantasy', promptBody: '' },
      tone: { label: 'Wry', promptBody: '' },
      setting: '',
      calendarSystemId: 'gregorian',
      worldTimeOrigin: { year: 0 },
    }),
    settings: STORY_SETTINGS_DEFAULTS,
  })
}

function branchRow(id: string): BranchRow {
  return { id, name: id, parentBranchId: null, forkEntryId: null, createdAt: 0 }
}

// Only the slice the hook reads; cast at the Provider, which wants a full NavigationProp.
// Each read copies the stack, so one taken early doesn't see a later change.
function onStack(routes: readonly StackRoute[]) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <NavigationContext.Provider
        value={
          {
            getState: () => ({ routes: [...routes], index: routes.length - 1 }),
          } as unknown as NavigationValue
        }
      >
        {children}
      </NavigationContext.Provider>
    )
  }
}

function navigateFrom(routes: readonly StackRoute[] | null) {
  const { result } = renderHook(
    () => useAboveStoryNavigate(),
    routes == null ? undefined : { wrapper: onStack(routes) },
  )
  return result.current
}

beforeEach(() => {
  router.push.mockReset()
  surfaceNavigate.mockReset()
  currentStoryStore.__reset()
  branchesStore.__reset()
})
afterEach(cleanup)

describe('useAboveStoryNavigate', () => {
  // The master-off link on a hub over the reader.
  it("pops back to an App Settings on the open story's stack", () => {
    openStory('story_1', 'br_1')
    navigateFrom([LIBRARY, READER, APP_SETTINGS, HUB])(SETTINGS_LINK)
    expect(surfaceNavigate).toHaveBeenCalledWith(SETTINGS_LINK)
    expect(router.push).not.toHaveBeenCalled()
  })

  it("pops back to an App Settings on the open story's Story Settings", () => {
    openStory('story_1', 'br_1')
    navigateFrom([LIBRARY, STORY_SETTINGS, APP_SETTINGS, HUB])(SETTINGS_LINK)
    expect(surfaceNavigate).toHaveBeenCalledWith(SETTINGS_LINK)
    expect(router.push).not.toHaveBeenCalled()
  })

  // Popping to the Library's App Settings would remove the story's screens past both guards.
  it('pushes over an App Settings that sits below the open story', () => {
    openStory('story_1', 'br_1')
    navigateFrom([LIBRARY, APP_SETTINGS, STORY_SETTINGS, READER, HUB])(SETTINGS_LINK)
    expect(router.push).toHaveBeenCalledWith(SETTINGS_LINK)
    expect(surfaceNavigate).not.toHaveBeenCalled()
  })

  it('looks for the surface it is given, not another on the story', () => {
    openStory('story_1', 'br_1')
    navigateFrom([LIBRARY, HUB, READER, APP_SETTINGS])('/diagnostics')
    expect(router.push).toHaveBeenCalledWith('/diagnostics')
    expect(surfaceNavigate).not.toHaveBeenCalled()
  })

  it('finds the surface of a link that carries a query', () => {
    openStory('story_1', 'br_1')
    const navigate = navigateFrom([LIBRARY, HUB, READER, APP_SETTINGS])
    navigate('/diagnostics?branch=br_1')
    expect(router.push).toHaveBeenCalledWith('/diagnostics?branch=br_1')
    expect(surfaceNavigate).not.toHaveBeenCalled()
  })

  it('pops back with no story open, having nothing to leave', () => {
    navigateFrom([LIBRARY, HUB, APP_SETTINGS])('/diagnostics')
    expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics')
    expect(router.push).not.toHaveBeenCalled()
  })

  // App Settings' Embedding models rows open another story's Story Settings without opening it.
  it("pops back from another story's Story Settings to an App Settings on the open story's stack", () => {
    openStory('story_1', 'br_1')
    navigateFrom([LIBRARY, READER, APP_SETTINGS, OTHER_STORY_SETTINGS])(SETTINGS_LINK)
    expect(surfaceNavigate).toHaveBeenCalledWith(SETTINGS_LINK)
    expect(router.push).not.toHaveBeenCalled()
  })

  it("pops back from a story's Story Settings with no story open", () => {
    navigateFrom([LIBRARY, APP_SETTINGS, OTHER_STORY_SETTINGS])(SETTINGS_LINK)
    expect(surfaceNavigate).toHaveBeenCalledWith(SETTINGS_LINK)
    expect(router.push).not.toHaveBeenCalled()
  })

  it("pushes over an App Settings on another story's stack, whose branches are the ones loaded", () => {
    openStory('story_2', 'br_9')
    branchesStore.hydrate('story_1', [branchRow('br_1'), branchRow('br_2')])
    navigateFrom([LIBRARY, FORK_READER, APP_SETTINGS, OTHER_STORY_SETTINGS])(SETTINGS_LINK)
    expect(router.push).toHaveBeenCalledWith(SETTINGS_LINK)
    expect(surfaceNavigate).not.toHaveBeenCalled()
  })

  it("counts the open story's other branches from the branches store", () => {
    openStory('story_1', 'br_1')
    const navigate = navigateFrom([LIBRARY, FORK_READER, HUB, APP_SETTINGS])
    navigate('/diagnostics')
    expect(router.push).toHaveBeenCalledWith('/diagnostics')

    router.push.mockReset()
    branchesStore.hydrate('story_1', [branchRow('br_1'), branchRow('br_2')])
    navigate('/diagnostics')
    expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics')
    expect(router.push).not.toHaveBeenCalled()
  })

  it('reads the open story at the press, not at the render', () => {
    const navigate = navigateFrom([LIBRARY, APP_SETTINGS, READER])
    openStory('story_1', 'br_1')
    navigate(SETTINGS_LINK)
    expect(router.push).toHaveBeenCalledWith(SETTINGS_LINK)
    expect(surfaceNavigate).not.toHaveBeenCalled()
  })

  it('reads the stack at the press, not at the render', () => {
    openStory('story_1', 'br_1')
    const routes = [LIBRARY, READER, APP_SETTINGS]
    const navigate = navigateFrom(routes)
    routes.splice(1, 2, APP_SETTINGS, READER)
    navigate(SETTINGS_LINK)
    expect(router.push).toHaveBeenCalledWith(SETTINGS_LINK)
    expect(surfaceNavigate).not.toHaveBeenCalled()
  })

  // Storybook: no stack to read, and the surface navigate pushes there itself.
  it('surface-navigates with no navigator', () => {
    openStory('story_1', 'br_1')
    navigateFrom(null)(SETTINGS_LINK)
    expect(surfaceNavigate).toHaveBeenCalledWith(SETTINGS_LINK)
    expect(router.push).not.toHaveBeenCalled()
  })
})

// Pinned at typecheck: an unused @ts-expect-error fails `tsc`, so a loosened link fails the build.
describe('AboveStoryHref', () => {
  it('is a link to App Settings or the hub, or to the one it names', () => {
    assertType<AboveStoryHref>('/settings?tab=diagnostics')
    assertType<AboveStoryHref>('/diagnostics')
    // @ts-expect-error — a story's screen isn't a surface above it.
    assertType<AboveStoryHref>('/reader-composer/br_1')
    // @ts-expect-error — the hub's link where an App Settings one is wanted.
    assertType<AboveStoryHref<'/settings'>>('/diagnostics')
  })
})
