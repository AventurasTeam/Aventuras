// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import {
  appSettingsStore,
  branchesStore,
  chapterOverlaysStore,
  generationStore,
  hydrateAppSettings,
  type BranchRow,
  type RunState,
} from '@/lib/stores'

import { AppActionsMenu } from './app-actions-menu'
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
vi.mock('@/hooks/use-route-name', () => ({ useRouteName: () => routeName.current }))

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
  stack.routes = []
  router.push.mockReset()
  surfaceNavigate.mockReset()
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
  it('GO TO navigates the surface; Diagnostics pushes', () => {
    render(<AppActionsMenu story={STORY} beforeLeaveStory={leaveAtOnce} />)
    entry('open-reader')?.onActivate()
    expect(surfaceNavigate).toHaveBeenCalledWith('/reader-composer/br_1')
    expect(router.push).not.toHaveBeenCalled()
    captured.props?.onOpenDiagnosticsHub()
    expect(router.push).toHaveBeenCalledWith('/diagnostics')
  })

  it('routes both through beforeNavigate, and only proceeds when it calls proceed', () => {
    const held: (() => void)[] = []
    const beforeNavigate = vi.fn((proceed: () => void) => {
      held.push(proceed)
    })
    render(
      <AppActionsMenu
        story={STORY}
        beforeNavigate={beforeNavigate}
        beforeLeaveStory={leaveAtOnce}
      />,
    )
    entry('open-reader')?.onActivate()
    captured.props?.onOpenDiagnosticsHub()
    expect(beforeNavigate).toHaveBeenCalledTimes(2)
    expect(surfaceNavigate).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()
    held.forEach((p) => p())
    expect(surfaceNavigate).toHaveBeenCalledWith('/reader-composer/br_1')
    expect(router.push).toHaveBeenCalledWith('/diagnostics')
  })

  // principles.md → Affordance loci: the hub opens above the story, so leaving isn't asked.
  it('runs the hub entry and its GO TO jump through beforeNavigate alone, never beforeLeaveStory', () => {
    const held: (() => void)[] = []
    const beforeNavigate = vi.fn((proceed: () => void) => {
      held.push(proceed)
    })
    const beforeLeaveStory = vi.fn((proceed: () => void) => proceed())
    render(
      <AppActionsMenu
        story={STORY}
        beforeNavigate={beforeNavigate}
        beforeLeaveStory={beforeLeaveStory}
      />,
    )

    captured.props?.onOpenDiagnosticsHub()
    expect(beforeNavigate).toHaveBeenCalledTimes(1)
    expect(router.push).not.toHaveBeenCalled()

    held.forEach((proceed) => proceed())
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/diagnostics')
    expect(beforeLeaveStory).not.toHaveBeenCalled()

    entry('open-reader')?.onActivate()
    held.at(-1)?.()
    expect(surfaceNavigate).toHaveBeenCalledWith('/reader-composer/br_1')
    expect(beforeLeaveStory).not.toHaveBeenCalled()
  })

  it('omits GO TO off-story, where Diagnostics still pushes', () => {
    render(<AppActionsMenu beforeLeaveStory={null} />)
    expect(captured.props).not.toBeNull()
    expect(captured.props?.goTo).toBeUndefined()
    captured.props?.onOpenDiagnosticsHub()
    expect(router.push).toHaveBeenCalledWith('/diagnostics')
  })
})

describe('AppActionsMenu Open App Settings', () => {
  it('offers it on an in-story surface', () => {
    routeName.current = 'world/[branchId]'
    render(<AppActionsMenu story={STORY} beforeLeaveStory={leaveAtOnce} />)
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
    routeName.current = 'world/[branchId]'
    const held: (() => void)[] = []
    const beforeNavigate = vi.fn((proceed: () => void) => {
      held.push(proceed)
    })
    const beforeLeaveStory = vi.fn((proceed: () => void) => proceed())
    render(
      <AppActionsMenu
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
  })

  function openAppSettingsFrom(routes: StackRoute[], surface: InStoryContext['surface']) {
    stack.routes = routes
    routeName.current = routes.at(-1)?.name
    const beforeLeaveStory = vi.fn((proceed: () => void) => proceed())
    render(<AppActionsMenu story={{ ...STORY, surface }} beforeLeaveStory={beforeLeaveStory} />)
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
  })

  it('opens the close modal on the branch canClose was read for, not the story prop', () => {
    render(
      <AppActionsMenu
        story={STORY}
        closeChapter={{ branchId: 'br_open', canClose: true, gateReason: undefined }}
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
        closeChapter={{ branchId: 'br_1', canClose: true, gateReason: reason }}
        beforeLeaveStory={leaveAtOnce}
      />,
    )
    expect(captured.props?.storyTools?.entries).toEqual([
      expect.objectContaining({ id: 'close-chapter', disabled: true, disabledReason: reason }),
    ])
  })

  it('omits STORY TOOLS off-story, without closeChapter, and with nothing to close', () => {
    render(
      <AppActionsMenu
        closeChapter={{ branchId: 'br_1', canClose: true, gateReason: undefined }}
        beforeLeaveStory={null}
      />,
    )
    expect(rendered()).not.toBeNull()
    expect(rendered()?.storyTools).toBeUndefined()

    cleanup()
    captured.props = null
    render(<AppActionsMenu story={STORY} beforeLeaveStory={leaveAtOnce} />)
    expect(rendered()).not.toBeNull()
    expect(rendered()?.storyTools).toBeUndefined()

    cleanup()
    captured.props = null
    render(
      <AppActionsMenu
        story={STORY}
        closeChapter={{ branchId: 'br_1', canClose: false, gateReason: undefined }}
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
