import { NavigationContext } from '@react-navigation/native'
import { useRouter } from 'expo-router'
import { useContext } from 'react'

import { APP_SETTINGS_ROUTE_NAMES } from '@/components/app-settings/settings-links'
import type { ActionGroup } from '@/components/compounds/actions-menu'
import { AppActionsMenuPure } from '@/components/compounds/app-actions-menu-pure'
import { buildGoToGroup, type InStoryContext } from '@/components/compounds/go-to-group'
import { buildStoryToolsGroup } from '@/components/compounds/story-tools-group'
import { appSettingsOnStoryStack } from '@/hooks/story-stack'
import { useDiagnosticsGate } from '@/hooks/use-diagnostics-gate'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { useRouteName } from '@/hooks/use-route-name'
import { useSurfaceNavigate } from '@/hooks/use-surface-navigate'
import { branchesStore, chapterOverlaysStore } from '@/lib/stores'

type AppActionsMenuProps = {
  contextual?: ActionGroup
  /**
   * Present on in-story surfaces: renders the `GO TO` group for this story and
   * branch, self-omitting `surface`. Off-story screens omit it.
   */
  story?: InStoryContext
  /**
   * `Close chapter…`'s inputs: the route's `useChapterProgress` `canClose`, the branch it was read
   * for, which the entry opens the modal on, and the run gate's reason. With `story`, builds
   * `STORY TOOLS`; omitted, that group is absent.
   */
  closeChapter?: { branchId: string; canClose: boolean; gateReason: string | undefined }
  /**
   * Wraps every route jump this menu owns. A surface with a save session
   * passes its `requestLeave` so the jump routes through the unsaved-changes
   * guard; `save-sessions.md → Navigate-away guard` lists Actions-menu route
   * jumps as a required intercept. Defaults to navigating immediately.
   */
  beforeNavigate?: (proceed: () => void) => void
  /**
   * The story-leave guard, which no entry reads yet: App Settings and the hub open above the story
   * (principles.md → Affordance loci). Kept for the unbuilt `Return to Library` exit.
   * In-story surfaces pass `guardLeave`; off-story screens pass null, having no story to leave.
   */
  beforeLeaveStory: ((proceed: () => void) => void) | null
  /**
   * Whether the surface is mid-decision (a confirm to answer before navigating away), per
   * [`actions-menu.md`](../../docs/ui/patterns/actions-menu.md). Open sheets gate themselves; this
   * half is route-supplied, no signal marking a confirm worth trapping. Also pass it while an
   * action in flight holds the surface's controls.
   */
  blocked?: boolean
  /** Passed through to `ActionsMenu`: the reader resolves its Undo label as the menu opens. */
  onOpenChange?: (open: boolean) => void
}

// Connected variant of AppActionsMenuPure: reads the diagnostics gate via selector
// (never a snapshot) and owns every route jump this menu triggers.
export function AppActionsMenu({
  contextual,
  story,
  closeChapter,
  beforeNavigate,
  blocked,
  onOpenChange,
}: AppActionsMenuProps) {
  const router = useRouter()
  const surfaceNavigate = useSurfaceNavigate()
  // useContext, not useNavigation: the latter throws outside a navigator (e.g. Storybook).
  const navigation = useContext(NavigationContext)
  // Derived, not a prop: a route that forgets to gate its shortcut re-opens the
  // background-screen bug silently, and nothing would fail.
  const hotkeyEnabled = useIsRouteFocused()
  const diagnosticsEnabled = useDiagnosticsGate().effectiveEnabled
  const routeName = useRouteName()
  // actions-menu.md → Curated core: an `APP` entry self-omits on its own surface.
  const onSettingsSurface = routeName != null && APP_SETTINGS_ROUTE_NAMES.has(routeName)
  const jump = (go: () => void) => {
    if (beforeNavigate) beforeNavigate(go)
    else go()
  }
  const navigateGoTo = (path: string) => jump(() => surfaceNavigate(path))
  // Popping back to an App Settings off the story's stack would leave the story past both guards.
  const openAppSettings = () => {
    const routes = navigation?.getState()?.routes ?? []
    if (
      story == null ||
      appSettingsOnStoryStack(
        routes,
        story.storyId,
        story.branchId,
        branchesStore.getBranches(story.storyId),
      )
    )
      surfaceNavigate('/settings')
    else router.push('/settings')
  }
  // Not through beforeNavigate: openCloseModal runs the surface's registered guard itself (C7).
  const storyTools =
    story != null && closeChapter != null
      ? buildStoryToolsGroup({
          ...closeChapter,
          openCloseModal: chapterOverlaysStore.openCloseModal,
        })
      : undefined
  return (
    <AppActionsMenuPure
      diagnosticsEnabled={diagnosticsEnabled}
      onOpenDiagnosticsHub={() => jump(() => router.push('/diagnostics'))}
      onOpenAppSettings={onSettingsSurface ? undefined : () => jump(openAppSettings)}
      contextual={contextual}
      goTo={story != null ? buildGoToGroup(story, navigateGoTo) : undefined}
      storyTools={storyTools}
      hotkeyEnabled={hotkeyEnabled}
      blocked={blocked}
      onOpenChange={onOpenChange}
    />
  )
}
