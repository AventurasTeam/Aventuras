// @vitest-environment jsdom
import { NavigationContext, NavigationRouteContext } from '@react-navigation/native'
import { cleanup, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { STORY_SETTINGS_DEFAULTS, storyDefinitionSchema } from '@/lib/db'
import { branchesStore, currentStoryStore } from '@/lib/stores'

import { AppActionsMenu } from './app-actions-menu'
import type { AppActionsMenuPureProps } from './app-actions-menu-pure'

// The menu and its navigation hooks are the real ones, over a stack that moves as the router's does.
type StackRoute = { key: string; name: string; params?: { storyId?: string; branchId?: string } }
const stack = vi.hoisted(() => ({ routes: [] as StackRoute[], pushes: 0 }))

vi.mock('expo-router', () => ({
  useRouter: () => ({
    push: (href: string) => {
      stack.pushes += 1
      const name = `${href.split('?')[0].slice(1)}/index`
      stack.routes = [...stack.routes, { key: `pushed-${stack.pushes}`, name }]
    },
    dismiss: (count: number) => {
      stack.routes = stack.routes.slice(0, -count)
    },
  }),
}))

// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return {
    NavigationContext: createContext<unknown>(undefined),
    NavigationRouteContext: createContext<unknown>(undefined),
    CommonActions: { setParams: (params: object) => ({ type: 'SET_PARAMS', payload: { params } }) },
  }
})

// Stubbed: the query wants a client and the app database, and no entry pressed here reads it.
vi.mock('@/hooks/use-branch-lead', () => ({
  useBranchLead: () => ({ status: 'pending', lead: undefined, characters: [], retry: () => {} }),
  useRefetchBranchLeadOnFocus: () => {},
}))

const captured = vi.hoisted(() => ({ props: null as AppActionsMenuPureProps | null }))
vi.mock('@/components/compounds/app-actions-menu-pure', () => ({
  AppActionsMenuPure: (props: AppActionsMenuPureProps) => {
    captured.props = props
    return null
  },
}))

// A call, not a property read: TS narrows `captured.props` to null after a reset.
const rendered = () => captured.props

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type RouteValue = ComponentProps<typeof NavigationRouteContext.Provider>['value']

// Only the slice the hooks touch; cast at the Provider, which wants a full NavigationProp.
const navigation = {
  getState: () => ({ routes: stack.routes, index: stack.routes.length - 1 }),
  dispatch: () => {},
  addListener: () => () => {},
  isFocused: () => true,
} as unknown as NavigationValue

const HOME: StackRoute = { key: 'home', name: 'index' }
const SETTINGS: StackRoute = { key: 'settings', name: 'settings/index' }
const READER: StackRoute = {
  key: 'reader',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_1' },
}
const VIEWED_SETTINGS: StackRoute = {
  key: 'viewed',
  name: 'story-settings/[storyId]',
  params: { storyId: 'story_2' },
}

function openStory(): void {
  currentStoryStore.set({
    storyId: 'story_1',
    branchId: 'br_1',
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

/** Presses the entry in the menu of the top screen: Story Settings passes its story, the rest none. */
function press(entry: 'onOpenAppSettings' | 'onOpenDiagnosticsHub'): void {
  const top = stack.routes[stack.routes.length - 1]
  const storyId = top.params?.storyId
  captured.props = null
  render(
    <NavigationContext.Provider value={navigation}>
      <NavigationRouteContext.Provider value={top as unknown as RouteValue}>
        <AppActionsMenu
          gateReason={undefined}
          story={
            storyId == null ? undefined : { storyId, branchId: 'br_9', surface: 'story-settings' }
          }
          beforeLeaveStory={null}
        />
      </NavigationRouteContext.Provider>
    </NavigationContext.Provider>,
  )
  const activate = rendered()?.[entry]
  if (activate == null) throw new Error(`${entry} is not offered on ${top.name}`)
  activate()
  cleanup()
}

function depthsOfSixPresses(): number[] {
  return [0, 1, 2, 3, 4, 5].map((turn) => {
    press(turn % 2 === 0 ? 'onOpenAppSettings' : 'onOpenDiagnosticsHub')
    return stack.routes.length
  })
}

beforeEach(() => {
  stack.pushes = 0
  currentStoryStore.__reset()
  branchesStore.__reset()
})
afterEach(cleanup)

// principles.md → Stack-aware Return: going back and forth between the two never piles screens up.
describe("App Settings and the hub, pressed in turn from another story's Story Settings", () => {
  it('stays within four screens with a story open', () => {
    openStory()
    stack.routes = [HOME, READER, SETTINGS, VIEWED_SETTINGS]
    expect(depthsOfSixPresses()).toEqual([3, 4, 3, 4, 3, 4])
    expect(stack.routes.map((route) => route.name)).toEqual([
      'index',
      'reader-composer/[branchId]',
      'settings/index',
      'diagnostics/index',
    ])
  })

  it('stays within three with none open', () => {
    stack.routes = [HOME, SETTINGS, VIEWED_SETTINGS]
    expect(depthsOfSixPresses()).toEqual([2, 3, 2, 3, 2, 3])
  })
})
