// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import { appSettingsStore, chapterOverlaysStore, hydrateAppSettings } from '@/lib/stores'

import { AppActionsMenu } from './app-actions-menu'
import type { AppActionsMenuPureProps } from './app-actions-menu-pure'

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

const STORY = { storyId: 'story_1', branchId: 'br_1', surface: 'world' as const }

beforeEach(() => {
  captured.props = null
  routeName.current = undefined
  router.push.mockReset()
  surfaceNavigate.mockReset()
})
afterEach(cleanup)

const entry = (id: string) => captured.props?.goTo?.entries.find((e) => e.id === id)

const leaveAtOnce = (proceed: () => void) => proceed()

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

  it('omits GO TO off-story, where Diagnostics pushes with no story to leave', () => {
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

  // principles.md → Affordance loci: only the surface's unsaved-changes guard runs, and the surface
  // navigate pops back to an App Settings already in the stack rather than pushing a second one.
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
