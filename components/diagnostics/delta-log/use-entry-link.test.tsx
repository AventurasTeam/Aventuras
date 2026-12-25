// @vitest-environment jsdom
import { NavigationContext, NavigationRouteContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { STORY_DEFINITION } from '@/lib/actions/turns/__tests__/fixtures'
import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { currentStoryStore, diagnosticsHubStore } from '@/lib/stores'

import type { HubStackRoute } from './readers-beneath'
import { useEntryLink } from './use-entry-link'

// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return {
    NavigationContext: createContext<unknown>(undefined),
    NavigationRouteContext: createContext<unknown>(undefined),
    CommonActions: {
      setParams: (params: object) => ({ type: 'SET_PARAMS', payload: { params } }),
    },
  }
})

const router = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
  dismiss: vi.fn<(count?: number) => void>(),
}))
vi.mock('expo-router', () => ({ useRouter: () => router }))

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type RouteValue = ComponentProps<typeof NavigationRouteContext.Provider>['value']

const HOME: HubStackRoute = { key: 'home', name: 'index' }
const HUB = { key: 'hub', name: 'diagnostics/index' }
const WORLD: HubStackRoute = {
  key: 'world',
  name: 'world/[branchId]',
  params: { branchId: 'br_main' },
}
const reader = (branchId: string): HubStackRoute => ({
  key: `reader-${branchId}`,
  name: 'reader-composer/[branchId]',
  params: { branchId },
})

let routes: readonly HubStackRoute[] = []
const dispatch = vi.fn<(action: object) => void>()
// Only the slice the hook touches; cast, as the Provider wants a full NavigationProp.
const NAVIGATION = {
  getState: () => ({ routes, index: routes.length - 1 }),
  dispatch,
} as unknown as NavigationValue

type Contexts = { navigation: NavigationValue; route: RouteValue }
const IN_HUB: Contexts = { navigation: NAVIGATION, route: HUB }

function renderLink({ navigation, route }: Contexts = IN_HUB) {
  return renderHook(() => useEntryLink(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <NavigationContext.Provider value={navigation}>
        <NavigationRouteContext.Provider value={route}>{children}</NavigationRouteContext.Provider>
      </NavigationContext.Provider>
    ),
  })
}

function openBranch(branchId: string): void {
  currentStoryStore.open({
    storyId: `story of ${branchId}`,
    branchId,
    definition: STORY_DEFINITION,
    settings: STORY_SETTINGS_DEFAULTS,
  })
}

function expectNothingDone(): void {
  expect(dispatch).not.toHaveBeenCalled()
  expect(router.dismiss).not.toHaveBeenCalled()
  expect(router.push).not.toHaveBeenCalled()
}

const refocus = () => act(() => diagnosticsHubStore.bumpFocusTick())

beforeEach(() => {
  dispatch.mockReset()
  router.push.mockReset()
  router.dismiss.mockReset()
  routes = [HOME, reader('br_main'), HUB]
  openBranch('br_main')
})

afterEach(() => {
  cleanup()
  currentStoryStore.__reset()
  diagnosticsHubStore.reset()
})

describe('useEntryLink', () => {
  it("sets the entry on the reader's route, then dismisses down to it", () => {
    routes = [HOME, reader('br_main'), WORLD, HUB]
    const { result } = renderLink()

    result.current('br_main', 'entry_47')?.()

    expect(dispatch.mock.calls).toEqual([
      [
        {
          type: 'SET_PARAMS',
          payload: { params: { entry: 'entry_47' } },
          source: 'reader-br_main',
        },
      ],
    ])
    expect(router.dismiss.mock.calls).toEqual([[2]])
    expect(dispatch.mock.invocationCallOrder[0]).toBeLessThan(
      router.dismiss.mock.invocationCallOrder[0],
    )
    expect(router.push).not.toHaveBeenCalled()
  })

  it.each<[string, HubStackRoute[]]>([
    ['the library alone', [HOME, HUB]],
    ['a reader of another branch', [HOME, reader('br_fork'), HUB]],
  ])('gives no link with %s beneath', (_what, stack) => {
    routes = stack
    expect(renderLink().result.current('br_main', 'entry_47')).toBeNull()
  })

  it("gives no link to a reader beneath whose story isn't the open one", () => {
    openBranch('br_other')
    expect(renderLink().result.current('br_main', 'entry_47')).toBeNull()
  })

  it('gives no link with no story open', () => {
    currentStoryStore.__reset()
    expect(renderLink().result.current('br_main', 'entry_47')).toBeNull()
  })

  it.each<[string, Contexts]>([
    ['the navigation', { navigation: undefined, route: HUB }],
    ['the route', { navigation: NAVIGATION, route: undefined }],
    ['both', { navigation: undefined, route: undefined }],
  ])('gives no link, and throws nothing, with %s missing', (_what, contexts) => {
    expect(renderLink(contexts).result.current('br_main', 'entry_47')).toBeNull()
  })

  it('reads the stack again each time the hub is focused', () => {
    const { result } = renderLink()
    expect(result.current('br_main', 'entry_47')).not.toBeNull()

    routes = [HOME, HUB]
    refocus()
    expect(result.current('br_main', 'entry_47')).toBeNull()

    routes = [HOME, reader('br_main'), HUB]
    refocus()
    expect(result.current('br_main', 'entry_47')).not.toBeNull()
  })

  it('reads the open story again each time the hub is focused', () => {
    const { result } = renderLink()
    openBranch('br_other')
    refocus()
    expect(result.current('br_main', 'entry_47')).toBeNull()
  })

  it('does nothing when the reader has left the stack since the link was given', () => {
    const press = renderLink().result.current('br_main', 'entry_47')
    expect(press).not.toBeNull()

    routes = [HOME, HUB]
    press?.()
    expectNothingDone()
  })

  it('does nothing when another story was opened since the link was given', () => {
    const press = renderLink().result.current('br_main', 'entry_47')
    expect(press).not.toBeNull()

    openBranch('br_other')
    press?.()
    expectNothingDone()
  })

  it.each<[string, HubStackRoute]>([
    ['another screen', WORLD],
    ['a second hub', { key: 'upper-hub', name: 'diagnostics/index' }],
  ])("does nothing when the hub isn't the top screen: %s is", (_what, above) => {
    const press = renderLink().result.current('br_main', 'entry_47')
    expect(press).not.toBeNull()

    routes = [HOME, reader('br_main'), HUB, above]
    press?.()
    expectNothingDone()
  })

  it('takes the reader and the distance from the stack as it is at the press', () => {
    routes = [HOME, reader('br_main'), WORLD, HUB]
    const press = renderLink().result.current('br_main', 'entry_47')

    routes = [{ ...reader('br_main'), key: 'reopened' }, HUB]
    press?.()
    expect(dispatch.mock.calls.map(([action]) => action)).toMatchObject([
      { type: 'SET_PARAMS', source: 'reopened' },
    ])
    expect(router.dismiss.mock.calls).toEqual([[1]])
  })
})
