// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import DiagnosticsHubRoute from '@/app/diagnostics'
import { db, STORY_SETTINGS_DEFAULTS, storyDefinitionSchema } from '@/lib/db'
import {
  chapterOverlaysStore,
  currentStoryStore,
  diagnosticsHubStore,
  rehydrateStories,
  withCaptureOpen,
  withNoCapture,
} from '@/lib/stores'

import type { HubViewProps } from './hub-view'
import { createHubStoryReads, HUB_STORY_DB } from './stories/hub-story-reads'
import { stubNavigation } from './stories/stub-navigation'
import type { HubTabEntry } from './tabs'
import type { HubRouteParams } from './use-hub-params'

// Here, not beside the route: expo-router makes a route of every module under `app/`.

type StackRoute = { key: string; name: string; params?: object }
type StubNavigation = ReturnType<typeof stubNavigation>['value'] & {
  getState: () => { routes: StackRoute[]; index: number }
  setParams: (params: HubRouteParams) => void
}

const route = vi.hoisted(() => ({ params: undefined as HubRouteParams | undefined }))
// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext, useContext } = await import('react')
  const Context = createContext<unknown>(undefined)
  return {
    NavigationContext: Context,
    useNavigation: () => useContext(Context),
    useRoute: () => route,
  }
})

const router = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
  back: vi.fn<() => void>(),
}))
// expo-router's useFocusEffect over the stub: the real one needs a mounted navigator.
vi.mock('expo-router', async () => {
  const { useContext, useEffect } = await import('react')
  const native = await import('@react-navigation/native')
  return {
    useRouter: () => router,
    useFocusEffect: (effect: () => (() => void) | undefined) => {
      const navigation = useContext(native.NavigationContext) as unknown as StubNavigation
      useEffect(() => {
        let release: (() => void) | undefined
        let focused = false
        const run = () => {
          if (focused) return
          focused = true
          release = effect()
        }
        const stop = () => {
          focused = false
          release?.()
          release = undefined
        }
        if (navigation.isFocused()) run()
        const offFocus = navigation.addListener('focus', run)
        const offBlur = navigation.addListener('blur', stop)
        return () => {
          stop()
          offFocus()
          offBlur()
        }
      }, [effect, navigation])
    },
  }
})

const surfaceNavigate = vi.hoisted(() => vi.fn<(path: string) => void>())
vi.mock('@/hooks/use-surface-navigate', () => ({ useSurfaceNavigate: () => surfaceNavigate }))

const gate = vi.hoisted(() => ({ effectiveEnabled: true }))
vi.mock('@/hooks/use-diagnostics-gate', () => ({ useDiagnosticsGate: () => gate }))

const hardwareBack = vi.hoisted(() => ({ canCollapse: false, onCollapse: () => {} }))
vi.mock('@/hooks/use-master-detail-back', () => ({
  useMasterDetailBack: (canCollapse: boolean, onCollapse: () => void) => {
    Object.assign(hardwareBack, { canCollapse, onCollapse })
  },
}))

vi.mock('@/lib/stores', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  rehydrateStories: vi.fn<typeof rehydrateStories>(async () => true),
}))

const captured = vi.hoisted(() => ({ props: null as HubViewProps | null }))
vi.mock('./hub-view', () => ({
  HubView: (props: HubViewProps) => {
    captured.props = props
    return null
  },
}))
vi.mock('@/components/compounds/app-actions-menu', () => ({ AppActionsMenu: () => null }))

vi.mock('./call-log/call-log-tab', () => ({ CallLogTab: () => null }))
vi.mock('./call-log/call-log-badge', () => ({ CallLogBadge: () => null }))
vi.mock('./delta-log/delta-log-tab', () => ({ DeltaLogTab: () => null }))
vi.mock('./delta-log/delta-log-badge', () => ({ DeltaLogBadge: () => null }))
vi.mock('./inspector/turns-tab', () => ({ TurnsTab: () => null }))
vi.mock('./inspector/turns-badge', () => ({ TurnsBadge: () => null }))
vi.mock('./inspector/turns-back', () => ({
  turnsBack: { isPushed: () => false, stepBack: () => {}, Subtitle: () => null },
}))
vi.mock('./logs/logs-tab', () => ({ LogsTab: () => null }))
vi.mock('./logs/logs-badge', () => ({ LogsBadge: () => null }))
vi.mock('./probe/probe-tab', () => ({ ProbeTab: () => null }))
vi.mock('./probe/probe-badge', () => ({ ProbeBadge: () => null }))
vi.mock('./probe/probe-back', () => ({
  probeBack: { isPushed: () => false, stepBack: () => {}, Subtitle: () => null },
}))

// The default tab, whose pushed detail borrows the calls slot's `expandedId`.
const stepBack = vi.hoisted(() => vi.fn<() => void>())
vi.mock('./tabs', async (importOriginal) => {
  const probe: HubTabEntry = {
    id: 'probe',
    label: () => 'probe',
    storyAnchored: true,
    Body: () => null,
    Badge: () => null,
    back: {
      isPushed: (state) => state.slots.calls.expandedId !== null,
      stepBack,
      Subtitle: () => null,
    },
  }
  return { ...(await importOriginal<object>()), HUB_TABS: [probe] }
})

const LIBRARY: StackRoute = { key: 'home', name: 'index' }
const APP_SETTINGS: StackRoute = { key: 'settings', name: 'settings/index' }
const HUB: StackRoute = { key: 'hub', name: 'diagnostics/index' }
const READER: StackRoute = {
  key: 'reader',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_1' },
}
const SETTINGS_LINK = '/settings?tab=diagnostics'

const setParams = vi.fn<(params: HubRouteParams) => void>()

function mountHub(routes: StackRoute[] = [LIBRARY, HUB], { focused = true } = {}) {
  const { value, emit } = stubNavigation(focused)
  const navigation: StubNavigation = {
    ...value,
    getState: () => ({ routes, index: routes.length - 1 }),
    setParams,
  }
  const { unmount } = render(
    <NavigationContext.Provider
      value={navigation as unknown as ComponentProps<typeof NavigationContext.Provider>['value']}
    >
      <DiagnosticsHubRoute />
    </NavigationContext.Provider>,
  )
  return {
    cover: () => act(() => emit('blur')),
    uncover: () => act(() => emit('focus')),
    unmount,
  }
}

const focusTick = () => diagnosticsHubStore.getHub().focusTick

beforeEach(() => {
  vi.clearAllMocks()
  route.params = undefined
  gate.effectiveEnabled = true
  captured.props = null
  chapterOverlaysStore.__reset()
  currentStoryStore.__reset()
  diagnosticsHubStore.reset()
  vi.spyOn(diagnosticsHubStore, 'refreshSelection').mockResolvedValue(undefined)
  vi.spyOn(diagnosticsHubStore, 'selectFromParam').mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('DiagnosticsHubRoute', () => {
  it.each([true, false])('hands the view the gate (%s) and a leave that goes back', (enabled) => {
    gate.effectiveEnabled = enabled
    mountHub()
    expect(captured.props?.enabled).toBe(enabled)
    captured.props?.onLeave()
    expect(router.back).toHaveBeenCalledTimes(1)
  })

  it("reads the story picker's list once, on opening", () => {
    const { cover, uncover } = mountHub()
    cover()
    uncover()
    expect(rehydrateStories).toHaveBeenCalledTimes(1)
    expect(rehydrateStories).toHaveBeenCalledWith(db)
  })

  // The tabs read as they mount: a tick on opening would make each of them read twice.
  it('advances the focus tick each time it shows again, and not as it opens', () => {
    const { cover, uncover } = mountHub()
    expect(focusTick()).toBe(0)
    cover()
    expect(focusTick()).toBe(0)
    uncover()
    expect(focusTick()).toBe(1)
    cover()
    uncover()
    expect(focusTick()).toBe(2)
  })

  // Android recreates the whole stack at once, a hub beneath another screen with it.
  it('advances the focus tick at the first focus of a hub that mounted covered', () => {
    const { uncover } = mountHub([LIBRARY, HUB, APP_SETTINGS], { focused: false })
    expect(focusTick()).toBe(0)
    uncover()
    expect(focusTick()).toBe(1)
  })

  it("re-reads the pick each time it gains the focus, through the app's database", () => {
    const { cover, uncover } = mountHub()
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
    cover()
    uncover()
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(2)
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenLastCalledWith(db)
  })

  it('applies its param and clears both from its own route', () => {
    route.params = { branch: 'br_1' }
    mountHub()
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
      { kind: 'branch', branchId: 'br_1' },
      db,
    )
    // Strict: a key left out would keep its param on the route.
    expect(setParams.mock.calls).toStrictEqual([[{ branch: undefined, story: undefined }]])
  })

  it('leaves its param and the pick alone while diagnostics is off', () => {
    gate.effectiveEnabled = false
    route.params = { branch: 'br_1' }
    const { cover, uncover } = mountHub()
    cover()
    uncover()
    expect(diagnosticsHubStore.selectFromParam).not.toHaveBeenCalled()
    expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
    expect(setParams).not.toHaveBeenCalled()
  })

  // C7: the root overlays press through the surface that has the focus.
  it("is the root overlays' surface while it has the focus", () => {
    const { cover } = mountHub()
    expect(chapterOverlaysStore.currentSurface()?.navigate).toBe(surfaceNavigate)
    cover()
    expect(chapterOverlaysStore.currentSurface()).toBeNull()
  })

  describe('the master-off link', () => {
    beforeEach(() => {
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
    })

    it("pops back to the App Settings on the open story's stack", () => {
      mountHub([LIBRARY, READER, APP_SETTINGS, HUB])
      captured.props?.onOpenSettings(SETTINGS_LINK)
      expect(surfaceNavigate).toHaveBeenCalledWith(SETTINGS_LINK)
      expect(router.push).not.toHaveBeenCalled()
    })

    it('opens over the story when the App Settings on the stack is below it', () => {
      mountHub([LIBRARY, APP_SETTINGS, READER, HUB])
      captured.props?.onOpenSettings(SETTINGS_LINK)
      expect(router.push).toHaveBeenCalledWith(SETTINGS_LINK)
      expect(surfaceNavigate).not.toHaveBeenCalled()
    })
  })

  describe('back', () => {
    const pushDetail = () =>
      act(() => diagnosticsHubStore.setSlot('calls', (slot) => ({ ...slot, expandedId: 'pushed' })))

    it("steps back the active tab's pushed detail", () => {
      mountHub()
      expect(hardwareBack.canCollapse).toBe(false)
      pushDetail()
      expect(hardwareBack.canCollapse).toBe(true)
      hardwareBack.onCollapse()
      expect(stepBack).toHaveBeenCalledTimes(1)
    })

    it('leaves the route while diagnostics is off, a detail pushed or not', () => {
      gate.effectiveEnabled = false
      mountHub()
      pushDetail()
      expect(hardwareBack.canCollapse).toBe(false)
    })
  })

  // A session's first press: the shell mounts no tab while the branch is being read, so the route
  // alone holds the arrival.
  describe('a probe arrival no tab has seen', () => {
    afterEach(() => {
      diagnosticsHubStore.__setReads()
    })

    const held = () => diagnosticsHubStore.getHub().arrival

    /** The press, with its branch's read kept out, and the hub it opens. */
    function pressIntoTheHub() {
      const reads = createHubStoryReads({
        stories: [{ id: 'story_1', currentBranchId: 'br_1' }],
        branches: [
          {
            id: 'br_1',
            storyId: 'story_1',
            name: 'main',
            parentBranchId: null,
            forkEntryId: null,
            createdAt: 1,
          },
        ],
      })
      diagnosticsHubStore.__setReads(reads)
      const release = reads.hold()
      const arriving = diagnosticsHubStore.arrive(
        { tab: 'probe', branchId: 'br_1', entryId: 'entry_47', entryNumber: 47 },
        HUB_STORY_DB,
      )
      const land = () =>
        act(async () => {
          release()
          await arriving
        })
      return { ...mountHub([LIBRARY, READER, HUB]), land }
    }

    it('goes as the hub is left, and its read still ends on the branch', async () => {
      const { unmount, land } = pressIntoTheHub()
      expect(held()).toMatchObject({ entryId: 'entry_47', resolution: 'resolving' })
      unmount()
      expect(held()).toBeNull()

      await land()
      expect(held()).toBeNull()
      expect(diagnosticsHubStore.getHub().selection).toMatchObject({
        status: 'ready',
        storyId: 'story_1',
        branchId: 'br_1',
      })
    })

    it('stays under a cover, whose return finds it', async () => {
      const { cover, uncover, land } = pressIntoTheHub()
      cover()
      await land()
      uncover()
      expect(held()).toMatchObject({ entryId: 'entry_47', resolution: 'ready' })
    })

    // Held on, it would land in the next hub: a capture nobody asked that hub for.
    it.each(['before', 'after'])(
      'goes with a hub popped from under a cover, %s its read has ended',
      async (when) => {
        const { cover, unmount, land } = pressIntoTheHub()
        cover()
        if (when === 'after') await land()
        unmount()
        expect(held()).toBeNull()

        if (when === 'before') await land()
        expect(held()).toBeNull()
      },
    )
  })

  it("leaves another tab's held arrival alone as it goes", () => {
    const { unmount } = mountHub([LIBRARY, READER, HUB])
    act(() => {
      void diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_47' }, HUB_STORY_DB)
    })
    unmount()
    expect(diagnosticsHubStore.getHub().arrival).toMatchObject({ tab: 'deltas' })
  })

  // As App Settings' link to Story Settings and then its breadcrumb do.
  describe('what stands open as its hub goes from under another screen', () => {
    const open = () => diagnosticsHubStore.getHub().slots.probe.open

    function leaveCovered() {
      const { cover, unmount } = mountHub([LIBRARY, READER, HUB])
      cover()
      expect(open()).not.toBeNull()
      unmount()
    }

    it('drops a turn with no capture, or the next hub would show it as current', () => {
      diagnosticsHubStore.setSlot('probe', (slot) =>
        withNoCapture(slot, {
          branchId: 'br_1',
          entryId: 'entry_47',
          entryNumber: 47,
          unanswered: false,
        }),
      )
      leaveCovered()
      expect(open()).toBeNull()
    })

    it('keeps an open capture', () => {
      diagnosticsHubStore.setSlot('probe', (slot) =>
        withCaptureOpen(slot, { branchId: 'br_1', captureId: 'pc_46', entryNumber: 46 }),
      )
      leaveCovered()
      expect(open()).toMatchObject({ kind: 'capture', captureId: 'pc_46' })
    })
  })
})
