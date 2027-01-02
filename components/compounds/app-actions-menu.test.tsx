// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { IN_STORY_ROUTES } from '@/hooks/story-stack'
import type { BranchLeadRead } from '@/hooks/use-branch-lead'
import {
  APP_SETTINGS_DEFAULTS,
  STORY_SETTINGS_DEFAULTS,
  storyDefinitionSchema,
  type Entity,
} from '@/lib/db'
import {
  appSettingsStore,
  branchesStore,
  chapterOverlaysStore,
  currentStoryStore,
  generationStore,
  hydrateAppSettings,
  leadPickerStore,
  type BranchRow,
  type RunState,
} from '@/lib/stores'

import { AppActionsMenu, diagnosticsHubHref } from './app-actions-menu'
import type { AppActionsMenuPureProps } from './app-actions-menu-pure'
import type { InStoryContext } from './go-to-group'

const captured = vi.hoisted(() => ({ props: null as AppActionsMenuPureProps | null }))
vi.mock('@/components/compounds/app-actions-menu-pure', () => ({
  AppActionsMenuPure: (p: AppActionsMenuPureProps) => {
    captured.props = p
    return null
  },
}))

const router = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
}))
vi.mock('expo-router', () => ({ useRouter: () => router }))

const surfaceNavigate = vi.hoisted(() => vi.fn<(path: string) => void>())
vi.mock('@/hooks/use-surface-navigate', () => ({ useSurfaceNavigate: () => surfaceNavigate }))

// Stubbed: the real hook pulls in react-native's Flow source, which the unit bundler can't parse.
vi.mock('@/hooks/use-is-route-focused', () => ({ useIsRouteFocused: () => true }))

// Stubbed for the same reason; each case sets the route the menu renders in.
const routeName = vi.hoisted(() => ({ current: undefined as string | undefined }))
const routeParams = vi.hoisted(() => ({
  current: undefined as Readonly<Record<string, unknown>> | undefined,
}))
vi.mock('@/hooks/use-route-name', () => ({
  useRouteName: () => routeName.current,
  useRouteParams: () => routeParams.current,
}))

// Stubbed: the query wants a client and the app database. Each case sets what a branch reads as.
const branchLead = vi.hoisted(() => ({
  reads: new Map<string | null, BranchLeadRead>(),
  refetchOnFocus: vi.fn<(branchId: string | null) => void>(),
}))
vi.mock('@/hooks/use-branch-lead', () => ({
  useBranchLead: (branchId: string | null): BranchLeadRead =>
    branchLead.reads.get(branchId) ?? {
      status: 'pending',
      branchId,
      lead: undefined,
      characters: [],
      retry: () => {},
    },
  useRefetchBranchLeadOnFocus: branchLead.refetchOnFocus,
}))

// The stack the menu's screen sits in; the real module loads react-native's Flow source too.
type StackRoute = { key: string; name: string; params?: object }
const stack = vi.hoisted(() => ({ routes: [] as StackRoute[] }))
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return {
    NavigationContext: createContext({
      getState: () => ({ routes: stack.routes, index: stack.routes.length - 1 }),
    }),
  }
})

const STORY = { storyId: 'story_1', branchId: 'br_1', surface: 'world' as const }

beforeEach(() => {
  captured.props = null
  routeName.current = undefined
  routeParams.current = undefined
  stack.routes = []
  router.push.mockReset()
  surfaceNavigate.mockReset()
  currentStoryStore.__reset()
  branchLead.reads.clear()
  branchLead.refetchOnFocus.mockReset()
})
afterEach(cleanup)

const entry = (id: string) => captured.props?.goTo?.entries.find((e) => e.id === id)

const leaveAtOnce = (proceed: () => void) => proceed()

function inFlightRun(): RunState {
  return {
    runId: 'run_1',
    kind: 'per-turn',
    gateBehavior: 'hard-gate',
    actionId: 'act_1',
    storyId: STORY.storyId,
    branchId: STORY.branchId,
    abortController: new AbortController(),
    currentPhase: 'narrative',
    intermediates: {},
    terminal: new Promise<void>(() => {}),
    resolveTerminal: () => {},
    interruptible: null,
    beforeTurn: false,
  }
}

function branchRow(id: string): BranchRow {
  return { id, name: id, parentBranchId: null, forkEntryId: null, createdAt: 0 }
}

describe('AppActionsMenu navigation', () => {
  it('GO TO and the hub entry both navigate the surface', () => {
    openStory('story_1', 'br_1')
    render(<AppActionsMenu gateReason={undefined} story={STORY} beforeLeaveStory={leaveAtOnce} />)
    entry('open-reader')?.onActivate()
    expect(surfaceNavigate).toHaveBeenCalledWith('/reader-composer/br_1')
    captured.props?.onOpenDiagnosticsHub?.()
    expect(surfaceNavigate).toHaveBeenLastCalledWith('/diagnostics')
    expect(router.push).not.toHaveBeenCalled()
  })

  it('routes both through beforeNavigate, and only proceeds when it calls proceed', () => {
    openStory('story_1', 'br_1')
    const held: (() => void)[] = []
    const beforeNavigate = vi.fn((proceed: () => void) => {
      held.push(proceed)
    })
    render(
      <AppActionsMenu
        gateReason={undefined}
        story={STORY}
        beforeNavigate={beforeNavigate}
        beforeLeaveStory={leaveAtOnce}
      />,
    )
    entry('open-reader')?.onActivate()
    captured.props?.onOpenDiagnosticsHub?.()
    expect(beforeNavigate).toHaveBeenCalledTimes(2)
    expect(surfaceNavigate).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()
    held.forEach((p) => p())
    expect(surfaceNavigate).toHaveBeenCalledWith('/reader-composer/br_1')
    expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics')
    expect(router.push).not.toHaveBeenCalled()
  })

  // principles.md → Affordance loci: the hub opens above the story, so leaving isn't asked.
  it('runs the hub entry and its GO TO jump through beforeNavigate alone, never beforeLeaveStory', () => {
    openStory('story_1', 'br_1')
    const held: (() => void)[] = []
    const beforeNavigate = vi.fn((proceed: () => void) => {
      held.push(proceed)
    })
    const beforeLeaveStory = vi.fn((proceed: () => void) => proceed())
    render(
      <AppActionsMenu
        gateReason={undefined}
        story={STORY}
        beforeNavigate={beforeNavigate}
        beforeLeaveStory={beforeLeaveStory}
      />,
    )

    captured.props?.onOpenDiagnosticsHub?.()
    expect(beforeNavigate).toHaveBeenCalledTimes(1)
    expect(surfaceNavigate).not.toHaveBeenCalled()

    held.forEach((proceed) => proceed())
    expect(surfaceNavigate).toHaveBeenCalledTimes(1)
    expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics')
    expect(router.push).not.toHaveBeenCalled()
    expect(beforeLeaveStory).not.toHaveBeenCalled()

    entry('open-reader')?.onActivate()
    held.at(-1)?.()
    expect(surfaceNavigate).toHaveBeenCalledWith('/reader-composer/br_1')
    expect(beforeLeaveStory).not.toHaveBeenCalled()
  })

  it('omits GO TO off-story, where the hub entry still navigates the surface', () => {
    render(<AppActionsMenu beforeLeaveStory={null} />)
    expect(captured.props).not.toBeNull()
    expect(captured.props?.goTo).toBeUndefined()
    captured.props?.onOpenDiagnosticsHub?.()
    expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics')
    expect(router.push).not.toHaveBeenCalled()
  })
})

describe('AppActionsMenu Open App Settings', () => {
  it('offers it on an in-story surface', () => {
    routeName.current = 'world/[branchId]'
    render(<AppActionsMenu gateReason={undefined} story={STORY} beforeLeaveStory={leaveAtOnce} />)
    expect(captured.props?.onOpenAppSettings).toBeTypeOf('function')
  })

  it('offers it on the story list, where it surface-navigates to /settings at once', () => {
    routeName.current = 'index'
    render(<AppActionsMenu beforeLeaveStory={null} />)
    captured.props?.onOpenAppSettings?.()
    expect(surfaceNavigate).toHaveBeenCalledTimes(1)
    expect(surfaceNavigate).toHaveBeenCalledWith('/settings')
    expect(router.push).not.toHaveBeenCalled()
  })

  // actions-menu.md → Curated core: an APP entry self-omits on its own surface.
  it('omits it on App Settings itself', () => {
    routeName.current = 'settings/index'
    render(<AppActionsMenu beforeLeaveStory={null} />)
    expect(captured.props).not.toBeNull()
    expect(captured.props?.onOpenAppSettings).toBeUndefined()
  })

  // Only the unsaved-changes guard runs (principles.md → Affordance loci), and the navigate pops
  // back to an App Settings already in the stack (principles.md → Stack-aware Return).
  it('runs beforeNavigate first, and surface-navigates to /settings only once it proceeds', () => {
    openStory('story_1', 'br_1')
    routeName.current = 'world/[branchId]'
    const held: (() => void)[] = []
    const beforeNavigate = vi.fn((proceed: () => void) => {
      held.push(proceed)
    })
    const beforeLeaveStory = vi.fn((proceed: () => void) => proceed())
    render(
      <AppActionsMenu
        gateReason={undefined}
        story={STORY}
        beforeNavigate={beforeNavigate}
        beforeLeaveStory={beforeLeaveStory}
      />,
    )

    captured.props?.onOpenAppSettings?.()
    expect(beforeNavigate).toHaveBeenCalledTimes(1)
    // Held by a dirty surface: a user who stays never navigates.
    expect(surfaceNavigate).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()

    held.forEach((proceed) => proceed())
    expect(surfaceNavigate).toHaveBeenCalledTimes(1)
    expect(surfaceNavigate).toHaveBeenCalledWith('/settings')
    expect(router.push).not.toHaveBeenCalled()
    expect(beforeLeaveStory).not.toHaveBeenCalled()
  })
})

describe('AppActionsMenu Open App Settings and the stack', () => {
  const HOME: StackRoute = { key: 'home', name: 'index' }
  const SETTINGS: StackRoute = { key: 'settings', name: 'settings/index' }
  const STORY_SETTINGS: StackRoute = {
    key: 'story-settings',
    name: 'story-settings/[storyId]',
    params: { storyId: 'story_1' },
  }
  const READER: StackRoute = {
    key: 'reader',
    name: 'reader-composer/[branchId]',
    params: { branchId: 'br_1' },
  }
  const WORLD: StackRoute = { key: 'world', name: 'world/[branchId]', params: { branchId: 'br_1' } }

  beforeEach(() => {
    generationStore.__reset()
    branchesStore.__reset()
    openStory('story_1', 'br_1')
  })

  function openAppSettingsFrom(routes: StackRoute[], surface: InStoryContext['surface']) {
    stack.routes = routes
    routeName.current = routes.at(-1)?.name
    const beforeLeaveStory = vi.fn((proceed: () => void) => proceed())
    render(
      <AppActionsMenu
        gateReason={undefined}
        story={{ ...STORY, surface }}
        beforeLeaveStory={beforeLeaveStory}
      />,
    )
    captured.props?.onOpenAppSettings?.()
    return beforeLeaveStory
  }

  // Popping back to the Library's App Settings would remove the story's screens in one step, past
  // both leave guards.
  it('pushes a fresh App Settings over a running story when the one in the stack sits on the Library', () => {
    generationStore.startRun(inFlightRun())
    const beforeLeaveStory = openAppSettingsFrom([HOME, SETTINGS, STORY_SETTINGS, READER], 'reader')
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/settings')
    expect(surfaceNavigate).not.toHaveBeenCalled()
    expect(beforeLeaveStory).not.toHaveBeenCalled()
  })

  // Resume opens the open story's Story Settings over whatever screen is up.
  it("pushes from a Story Settings opened over the Library's App Settings, with no prompt", () => {
    const beforeLeaveStory = openAppSettingsFrom([HOME, SETTINGS, STORY_SETTINGS], 'story-settings')
    expect(router.push).toHaveBeenCalledWith('/settings')
    expect(surfaceNavigate).not.toHaveBeenCalled()
    expect(beforeLeaveStory).not.toHaveBeenCalled()
  })

  it("pushes when the App Settings in the stack sits on another story's screen", () => {
    const otherReader = { key: 'other', name: READER.name, params: { branchId: 'br_other' } }
    openAppSettingsFrom([HOME, otherReader, SETTINGS, STORY_SETTINGS, READER], 'reader')
    expect(router.push).toHaveBeenCalledWith('/settings')
    expect(surfaceNavigate).not.toHaveBeenCalled()
  })

  it("pushes when the App Settings in the stack sits on another story's Story Settings", () => {
    const otherSettings = { ...STORY_SETTINGS, key: 'other', params: { storyId: 'story_2' } }
    openAppSettingsFrom([HOME, otherSettings, SETTINGS, READER], 'reader')
    expect(router.push).toHaveBeenCalledWith('/settings')
    expect(surfaceNavigate).not.toHaveBeenCalled()
  })

  // The surface navigate pops to the topmost App Settings, so that one decides.
  it("pops back to the topmost App Settings when it is on the story's stack", () => {
    const pushed = { key: 'settings-2', name: SETTINGS.name }
    const resumed = { ...STORY_SETTINGS, key: 'story-settings-2' }
    openAppSettingsFrom([HOME, SETTINGS, STORY_SETTINGS, READER, pushed, resumed], 'story-settings')
    expect(surfaceNavigate).toHaveBeenCalledWith('/settings')
    expect(router.push).not.toHaveBeenCalled()
  })

  it("pops back to an App Settings on the story's stack", () => {
    openAppSettingsFrom([HOME, READER, SETTINGS, WORLD], 'world')
    expect(surfaceNavigate).toHaveBeenCalledWith('/settings')
    expect(router.push).not.toHaveBeenCalled()
  })

  it("pops back past the hub to an App Settings over another of the story's branches", () => {
    branchesStore.hydrate('story_1', [branchRow('br_1'), branchRow('br_2')])
    const fork = { key: 'fork', name: READER.name, params: { branchId: 'br_2' } }
    const hub = { key: 'hub', name: 'diagnostics/index' }
    openAppSettingsFrom([HOME, fork, hub, SETTINGS, WORLD], 'world')
    expect(surfaceNavigate).toHaveBeenCalledWith('/settings')
    expect(router.push).not.toHaveBeenCalled()
  })
})

describe('AppActionsMenu STORY TOOLS', () => {
  // A call, not a property read: TS narrows `captured.props` to null after the reset below.
  const rendered = () => captured.props

  beforeEach(() => {
    chapterOverlaysStore.__reset()
    leadPickerStore.__reset()
  })

  const KAEL = { id: 'char_kael', kind: 'character', name: 'Kael' } as Entity
  const readyWith = (...characters: Entity[]): BranchLeadRead => ({
    status: 'ready',
    branchId: 'br_1',
    lead: null,
    characters,
    retry: () => {},
  })
  const withKael = readyWith(KAEL)
  const entryIds = () => rendered()?.storyTools?.entries.map((e) => e.id)
  const renderForStory = () =>
    render(<AppActionsMenu gateReason={undefined} story={STORY} beforeLeaveStory={leaveAtOnce} />)

  it('offers the lead entry with no closeChapter, once the branch is read and has a character', () => {
    renderForStory()
    expect(rendered()).not.toBeNull()
    expect(rendered()?.storyTools).toBeUndefined()

    cleanup()
    branchLead.reads.set('br_1', readyWith())
    renderForStory()
    expect(rendered()?.storyTools).toBeUndefined()

    cleanup()
    branchLead.reads.set('br_1', withKael)
    renderForStory()
    expect(entryIds()).toEqual(['set-lead'])
  })

  it("reads the story's branch, not the one canClose was read for", () => {
    branchLead.reads.set('br_open', withKael)
    render(
      <AppActionsMenu
        gateReason={undefined}
        story={STORY}
        closeChapter={{ branchId: 'br_open', canClose: true }}
        beforeLeaveStory={leaveAtOnce}
      />,
    )
    expect(entryIds()).toEqual(['close-chapter'])
  })

  it('disables the lead entry with the gate reason', () => {
    branchLead.reads.set('br_1', withKael)
    render(
      <AppActionsMenu
        story={STORY}
        gateReason="Updating memory. Cancel to edit."
        beforeLeaveStory={leaveAtOnce}
      />,
    )
    expect(rendered()?.storyTools?.entries).toEqual([
      expect.objectContaining({
        id: 'set-lead',
        disabled: true,
        disabledReason: 'Updating memory. Cancel to edit.',
      }),
    ])
  })

  // An unsaved mode can be what the lead is for, so nothing may ask to discard it first.
  it('opens the picker past beforeNavigate and the surface guard', () => {
    branchLead.reads.set('br_1', withKael)
    const beforeNavigate = vi.fn<(proceed: () => void) => void>()
    const guard = vi.fn<(proceed: () => void) => void>()
    chapterOverlaysStore.registerSurface({ guard, navigate: vi.fn<(path: string) => void>() })
    render(
      <AppActionsMenu
        gateReason={undefined}
        story={STORY}
        closeChapter={{ branchId: 'br_open', canClose: true }}
        beforeNavigate={beforeNavigate}
        beforeLeaveStory={leaveAtOnce}
      />,
    )
    expect(leadPickerStore.getState().request).toBeNull()
    rendered()
      ?.storyTools?.entries.find((e) => e.id === 'set-lead')
      ?.onActivate()

    expect(leadPickerStore.getState().request).toEqual({ branchId: 'br_1' })
    expect(beforeNavigate).not.toHaveBeenCalled()
    expect(guard).not.toHaveBeenCalled()
  })

  it("re-reads the story's branch on focus, and no branch off-story", () => {
    renderForStory()
    expect(branchLead.refetchOnFocus).toHaveBeenLastCalledWith('br_1')
    cleanup()
    render(<AppActionsMenu beforeLeaveStory={null} />)
    expect(branchLead.refetchOnFocus).toHaveBeenLastCalledWith(null)
  })

  it('opens the close modal on the branch canClose was read for, not the story prop', () => {
    render(
      <AppActionsMenu
        gateReason={undefined}
        story={STORY}
        closeChapter={{ branchId: 'br_open', canClose: true }}
        beforeLeaveStory={leaveAtOnce}
      />,
    )
    const close = captured.props?.storyTools?.entries.find((e) => e.id === 'close-chapter')
    expect(close).toBeDefined()
    expect(close?.disabled).toBe(false)
    expect(chapterOverlaysStore.getState().closeModal).toBeNull()
    close?.onActivate()
    expect(chapterOverlaysStore.getState().closeModal).toEqual({ branchId: 'br_open' })
  })

  it('hands the route gate reason to a disabled entry', () => {
    const reason = 'Generation is in flight. Cancel to edit.'
    render(
      <AppActionsMenu
        story={STORY}
        gateReason={reason}
        closeChapter={{ branchId: 'br_1', canClose: true }}
        beforeLeaveStory={leaveAtOnce}
      />,
    )
    expect(captured.props?.storyTools?.entries).toEqual([
      expect.objectContaining({ id: 'close-chapter', disabled: true, disabledReason: reason }),
    ])
  })

  it('omits STORY TOOLS off-story, and with no character and nothing to close', () => {
    render(
      <AppActionsMenu
        closeChapter={{ branchId: 'br_1', canClose: true }}
        beforeLeaveStory={null}
      />,
    )
    expect(rendered()).not.toBeNull()
    expect(rendered()?.storyTools).toBeUndefined()

    cleanup()
    captured.props = null
    render(<AppActionsMenu gateReason={undefined} story={STORY} beforeLeaveStory={leaveAtOnce} />)
    expect(rendered()).not.toBeNull()
    expect(rendered()?.storyTools).toBeUndefined()

    cleanup()
    captured.props = null
    render(
      <AppActionsMenu
        gateReason={undefined}
        story={STORY}
        closeChapter={{ branchId: 'br_1', canClose: false }}
        beforeLeaveStory={leaveAtOnce}
      />,
    )
    expect(rendered()).not.toBeNull()
    expect(rendered()?.storyTools).toBeUndefined()
  })
})

describe('AppActionsMenu diagnostics gate', () => {
  beforeEach(() => {
    appSettingsStore.__reset()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    appSettingsStore.__reset()
  })

  it('passes the hub entry off with the stored flag off outside a dev build', () => {
    render(<AppActionsMenu beforeLeaveStory={null} />)
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(false)
    expect(captured.props?.diagnosticsEnabled).toBe(false)
  })

  it('passes it on in a dev build with the stored flag off', () => {
    vi.stubGlobal('__DEV__', true)
    render(<AppActionsMenu beforeLeaveStory={null} />)
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(false)
    expect(captured.props?.diagnosticsEnabled).toBe(true)
  })

  it('passes it on with the stored flag on', async () => {
    expect(
      await hydrateAppSettings(async () => ({
        ...APP_SETTINGS_DEFAULTS,
        diagnostics: { enabled: true, debug_level_enabled: false },
      })),
    ).toEqual({ status: 'ok' })
    render(<AppActionsMenu beforeLeaveStory={null} />)
    expect(captured.props?.diagnosticsEnabled).toBe(true)
  })
})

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

// C2: the link's param comes from the route; the story prop and the open story (br_1, story_1)
// disagree on purpose.
describe('AppActionsMenu hub link', () => {
  function openHubOn(name: string, params?: Readonly<Record<string, unknown>>) {
    openStory('story_1', 'br_1')
    routeName.current = name
    routeParams.current = params
    render(<AppActionsMenu gateReason={undefined} story={STORY} beforeLeaveStory={leaveAtOnce} />)
    captured.props?.onOpenDiagnosticsHub?.()
  }

  it.each([
    'reader-composer/[branchId]',
    'world/[branchId]',
    'plot/[branchId]',
    'chapter-timeline/[branchId]',
  ])('carries the route branch from %s', (name) => {
    openHubOn(name, { branchId: 'br_route' })
    expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics?branch=br_route')
    expect(router.push).not.toHaveBeenCalled()
  })

  it('carries the route story from Story Settings', () => {
    openHubOn('story-settings/[storyId]', { storyId: 'story_route' })
    expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics?story=story_route')
  })

  it.each(['index', 'settings/index'])('carries nothing from %s', (name) => {
    routeName.current = name
    render(<AppActionsMenu beforeLeaveStory={null} />)
    captured.props?.onOpenDiagnosticsHub?.()
    expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics')
  })

  it.each(['world/[branchId]', 'story-settings/[storyId]'])(
    'never fills a missing param from the story prop on %s',
    (name) => {
      openHubOn(name)
      expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics')
    },
  )
})

describe('diagnosticsHubHref', () => {
  it('encodes the id', () => {
    expect(diagnosticsHubHref('world/[branchId]', { branchId: 'br a/b' })).toBe(
      '/diagnostics?branch=br%20a%2Fb',
    )
    expect(diagnosticsHubHref('story-settings/[storyId]', { storyId: 'story?1' })).toBe(
      '/diagnostics?story=story%3F1',
    )
  })

  it('names no row for a repeated, empty or missing id', () => {
    expect(diagnosticsHubHref('world/[branchId]', { branchId: ['br_1', 'br_2'] })).toBe(
      '/diagnostics',
    )
    expect(diagnosticsHubHref('world/[branchId]', { branchId: '' })).toBe('/diagnostics')
    expect(diagnosticsHubHref('story-settings/[storyId]', { storyId: ['story_1'] })).toBe(
      '/diagnostics',
    )
    expect(diagnosticsHubHref('story-settings/[storyId]', { storyId: '' })).toBe('/diagnostics')
    expect(diagnosticsHubHref('story-settings/[storyId]', undefined)).toBe('/diagnostics')
    expect(diagnosticsHubHref(undefined, { branchId: 'br_1' })).toBe('/diagnostics')
  })

  it('names the branch from every in-story route that holds one', () => {
    const branchRoutes = [...IN_STORY_ROUTES].filter((name) => name.endsWith('/[branchId]'))
    expect(branchRoutes).toContain('world/[branchId]')
    for (const name of branchRoutes) {
      expect(diagnosticsHubHref(name, { branchId: 'br_1' }), name).toBe('/diagnostics?branch=br_1')
    }
  })

  it('reads only the param its route holds', () => {
    expect(diagnosticsHubHref('story-settings/[storyId]', { branchId: 'br_1' })).toBe(
      '/diagnostics',
    )
    expect(diagnosticsHubHref('world/[branchId]', { storyId: 'story_1' })).toBe('/diagnostics')
    expect(diagnosticsHubHref('diagnostics/index', { branchId: 'br_1' })).toBe('/diagnostics')
  })
})

describe('AppActionsMenu and the hub on the stack', () => {
  const HOME: StackRoute = { key: 'home', name: 'index' }
  const SETTINGS: StackRoute = { key: 'settings', name: 'settings/index' }
  const HUB: StackRoute = { key: 'hub', name: 'diagnostics/index' }
  const STORY_SETTINGS: StackRoute = {
    key: 'story-settings',
    name: 'story-settings/[storyId]',
    params: { storyId: 'story_1' },
  }
  const READER: StackRoute = {
    key: 'reader',
    name: 'reader-composer/[branchId]',
    params: { branchId: 'br_1' },
  }
  const WORLD: StackRoute = { key: 'world', name: 'world/[branchId]', params: { branchId: 'br_1' } }
  const OTHER_READER: StackRoute = {
    key: 'other',
    name: 'reader-composer/[branchId]',
    params: { branchId: 'br_other' },
  }

  beforeEach(() => {
    generationStore.__reset()
    branchesStore.__reset()
  })

  // The menu renders on the top route and reads its name and params, as the real hooks would.
  function renderOn(routes: StackRoute[], story?: InStoryContext) {
    stack.routes = routes
    const top = routes.at(-1)
    routeName.current = top?.name
    routeParams.current = top?.params as Readonly<Record<string, unknown>> | undefined
    const beforeLeaveStory = vi.fn((proceed: () => void) => proceed())
    render(
      <AppActionsMenu
        gateReason={undefined}
        story={story}
        beforeLeaveStory={story == null ? null : beforeLeaveStory}
      />,
    )
    return beforeLeaveStory
  }

  describe('Open Diagnostics Hub', () => {
    it('surface-navigates with no hub in the stack', () => {
      openStory('story_1', 'br_1')
      renderOn([HOME, READER], { ...STORY, surface: 'reader' })
      captured.props?.onOpenDiagnosticsHub?.()
      expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics?branch=br_1')
      expect(router.push).not.toHaveBeenCalled()
    })

    it("pops back to a hub on the story's stack", () => {
      openStory('story_1', 'br_1')
      renderOn([HOME, READER, HUB, WORLD], STORY)
      captured.props?.onOpenDiagnosticsHub?.()
      expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics?branch=br_1')
      expect(router.push).not.toHaveBeenCalled()
    })

    it('pops back with no story open', () => {
      renderOn([HOME, HUB, SETTINGS])
      captured.props?.onOpenDiagnosticsHub?.()
      expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics')
      expect(router.push).not.toHaveBeenCalled()
    })

    // Popping back to the Library's hub would remove the running story's screens past both guards.
    it('pushes over a running story when the hub in the stack sits on the Library, asking nothing', () => {
      openStory('story_1', 'br_1')
      generationStore.startRun(inFlightRun())
      const beforeLeaveStory = renderOn([HOME, HUB, STORY_SETTINGS, READER], {
        ...STORY,
        surface: 'reader',
      })
      captured.props?.onOpenDiagnosticsHub?.()
      expect(router.push).toHaveBeenCalledTimes(1)
      expect(router.push).toHaveBeenCalledWith('/diagnostics?branch=br_1')
      expect(surfaceNavigate).not.toHaveBeenCalled()
      expect(beforeLeaveStory).not.toHaveBeenCalled()
    })

    it("pushes when the hub in the stack sits on another story's screen", () => {
      openStory('story_1', 'br_1')
      renderOn([HOME, OTHER_READER, HUB, READER], { ...STORY, surface: 'reader' })
      captured.props?.onOpenDiagnosticsHub?.()
      expect(router.push).toHaveBeenCalledWith('/diagnostics?branch=br_1')
      expect(surfaceNavigate).not.toHaveBeenCalled()
    })

    it('pushes from App Settings when the hub sits on the Library below the open story', () => {
      openStory('story_1', 'br_1')
      renderOn([HOME, HUB, READER, SETTINGS])
      captured.props?.onOpenDiagnosticsHub?.()
      expect(router.push).toHaveBeenCalledWith('/diagnostics')
      expect(surfaceNavigate).not.toHaveBeenCalled()
    })

    it("pops back from App Settings to a hub on the open story's stack", () => {
      openStory('story_1', 'br_1')
      renderOn([HOME, READER, HUB, SETTINGS])
      captured.props?.onOpenDiagnosticsHub?.()
      expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics')
      expect(router.push).not.toHaveBeenCalled()
    })
  })

  // actions-menu.md → Curated core: an APP entry self-omits on its own surface.
  describe('on the hub itself', () => {
    it('omits the hub entry and offers Open App Settings', () => {
      renderOn([HOME, READER, HUB])
      expect(captured.props).not.toBeNull()
      expect(captured.props?.onOpenDiagnosticsHub).toBeUndefined()
      expect(captured.props?.onOpenAppSettings).toBeTypeOf('function')
    })

    it('pushes Open App Settings when the App Settings in the stack sits below the open story', () => {
      openStory('story_1', 'br_1')
      renderOn([HOME, SETTINGS, READER, HUB])
      captured.props?.onOpenAppSettings?.()
      expect(router.push).toHaveBeenCalledWith('/settings')
      expect(surfaceNavigate).not.toHaveBeenCalled()
    })

    it("pops Open App Settings back to an App Settings on the open story's stack", () => {
      openStory('story_1', 'br_1')
      renderOn([HOME, READER, SETTINGS, HUB])
      captured.props?.onOpenAppSettings?.()
      expect(surfaceNavigate).toHaveBeenCalledWith('/settings')
      expect(router.push).not.toHaveBeenCalled()
    })
  })

  // App Settings' Embedding models rows open another story's Story Settings without opening it.
  describe("on another story's Story Settings", () => {
    const VIEWED: InStoryContext = {
      storyId: 'story_2',
      branchId: 'br_9',
      surface: 'story-settings',
    }
    const VIEWED_SETTINGS: StackRoute = {
      key: 'viewed',
      name: 'story-settings/[storyId]',
      params: { storyId: 'story_2' },
    }

    it("pops Open App Settings back to the open story's, once the unsaved-changes guard proceeds", () => {
      openStory('story_1', 'br_1')
      stack.routes = [HOME, READER, SETTINGS, VIEWED_SETTINGS]
      routeName.current = VIEWED_SETTINGS.name
      const held: (() => void)[] = []
      render(
        <AppActionsMenu
          gateReason={undefined}
          story={VIEWED}
          beforeNavigate={(proceed) => held.push(proceed)}
          beforeLeaveStory={leaveAtOnce}
        />,
      )
      captured.props?.onOpenAppSettings?.()
      expect(held).toHaveLength(1)
      expect(surfaceNavigate).not.toHaveBeenCalled()
      expect(router.push).not.toHaveBeenCalled()

      held[0]()
      expect(surfaceNavigate).toHaveBeenCalledTimes(1)
      expect(surfaceNavigate).toHaveBeenCalledWith('/settings')
      expect(router.push).not.toHaveBeenCalled()
    })

    it("pops the hub entry back to the open story's hub, handing it the viewed story", () => {
      openStory('story_1', 'br_1')
      renderOn([HOME, READER, HUB, SETTINGS, VIEWED_SETTINGS], VIEWED)
      captured.props?.onOpenDiagnosticsHub?.()
      expect(surfaceNavigate).toHaveBeenCalledWith('/diagnostics?story=story_2')
      expect(router.push).not.toHaveBeenCalled()
    })

    it('pops back with no story open', () => {
      renderOn([HOME, HUB, SETTINGS, VIEWED_SETTINGS], VIEWED)
      captured.props?.onOpenAppSettings?.()
      captured.props?.onOpenDiagnosticsHub?.()
      expect(surfaceNavigate.mock.calls).toEqual([['/settings'], ['/diagnostics?story=story_2']])
      expect(router.push).not.toHaveBeenCalled()
    })
  })
})
