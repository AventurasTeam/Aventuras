import { APP_SETTINGS_ROUTE_NAMES } from '@/components/app-settings/settings-links'
import type { ActionGroup } from '@/components/compounds/actions-menu'
import { AppActionsMenuPure } from '@/components/compounds/app-actions-menu-pure'
import { buildGoToGroup, type InStoryContext } from '@/components/compounds/go-to-group'
import { buildStoryToolsGroup } from '@/components/compounds/story-tools-group'
import { BRANCH_ROUTES, DIAGNOSTICS_HUB_ROUTE, STORY_SETTINGS_ROUTE } from '@/hooks/story-stack'
import { useAboveStoryNavigate, type AboveStoryHref } from '@/hooks/use-above-story-navigate'
import { useBranchLead, useRefetchBranchLeadOnFocus } from '@/hooks/use-branch-lead'
import { useDiagnosticsGate } from '@/hooks/use-diagnostics-gate'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { useRouteName, useRouteParams } from '@/hooks/use-route-name'
import { useSurfaceNavigate } from '@/hooks/use-surface-navigate'
import { singleParam, type RouteParam } from '@/lib/route-param'
import { chapterOverlaysStore, leadPickerStore } from '@/lib/stores'

type InStoryProps =
  | {
      /**
       * Present on in-story surfaces, the story open or not: renders the `GO TO` group for this
       * story and branch, self-omitting `surface`, and `STORY TOOLS`. Off-story screens omit it.
       */
      story: InStoryContext | undefined
      /** Why the run gate holds this story's edits; every `STORY TOOLS` entry disables with it. */
      gateReason: string | undefined
    }
  | { story?: never; gateReason?: never }

type AppActionsMenuProps = InStoryProps & {
  contextual?: ActionGroup
  /**
   * `Close chapter…`'s inputs: the route's `useChapterProgress` `canClose` and the branch it was
   * read for, which the entry opens the modal on. Omitted for a story that isn't open.
   */
  closeChapter?: { branchId: string; canClose: boolean }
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

/**
 * The hub link from the route the menu renders on (C2): `?branch=` from a `[branchId]` route,
 * `?story=` from Story Settings, none elsewhere or without a single non-empty id. Never from the
 * `story` prop, which is undefined until the story resolves.
 */
export function diagnosticsHubHref(
  routeName: string | undefined,
  params: Readonly<Record<string, RouteParam>> | undefined,
): AboveStoryHref<'/diagnostics'> {
  if (routeName != null && BRANCH_ROUTES.has(routeName)) {
    const branchId = singleParam(params?.branchId)
    if (branchId != null) return `/diagnostics?branch=${encodeURIComponent(branchId)}`
  }
  if (routeName === STORY_SETTINGS_ROUTE) {
    const storyId = singleParam(params?.storyId)
    if (storyId != null) return `/diagnostics?story=${encodeURIComponent(storyId)}`
  }
  return '/diagnostics'
}

// Connected variant of AppActionsMenuPure: reads the diagnostics gate via selector
// (never a snapshot) and owns every route jump this menu triggers.
export function AppActionsMenu({
  contextual,
  story,
  gateReason,
  closeChapter,
  beforeNavigate,
  blocked,
  onOpenChange,
}: AppActionsMenuProps) {
  const surfaceNavigate = useSurfaceNavigate()
  const aboveStory = useAboveStoryNavigate()
  // Derived, not a prop: a route that forgets to gate its shortcut re-opens the
  // background-screen bug silently, and nothing would fail.
  const hotkeyEnabled = useIsRouteFocused()
  const diagnosticsEnabled = useDiagnosticsGate().effectiveEnabled
  const routeName = useRouteName()
  const routeParams = useRouteParams()
  const storyBranchId = story?.branchId ?? null
  // From the database, not the loaded rows: a screen shows this menu before its branch has loaded,
  // and Story Settings shows it over a story that isn't open.
  const hasCharacter = useBranchLead(storyBranchId).characters.length > 0
  useRefetchBranchLeadOnFocus(storyBranchId)
  // actions-menu.md → Curated core: an `APP` entry self-omits on its own surface.
  const onSettingsSurface = routeName != null && APP_SETTINGS_ROUTE_NAMES.has(routeName)
  const onHub = routeName === DIAGNOSTICS_HUB_ROUTE
  const jump = (go: () => void) => {
    if (beforeNavigate) beforeNavigate(go)
    else go()
  }
  const navigateGoTo = (path: string) => jump(() => surfaceNavigate(path))
  const hubHref = diagnosticsHubHref(routeName, routeParams)
  // Neither opener goes through beforeNavigate: openCloseModal runs the surface's registered guard
  // itself (C7), and the lead picker leaves nothing.
  const storyTools =
    story != null
      ? buildStoryToolsGroup({
          branchId: story.branchId,
          gateReason,
          hasCharacter,
          openLeadPicker: leadPickerStore.openLeadPicker,
          close: closeChapter && {
            ...closeChapter,
            openCloseModal: chapterOverlaysStore.openCloseModal,
          },
        })
      : undefined
  return (
    <AppActionsMenuPure
      diagnosticsEnabled={diagnosticsEnabled}
      onOpenDiagnosticsHub={onHub ? undefined : () => jump(() => aboveStory(hubHref))}
      onOpenAppSettings={onSettingsSurface ? undefined : () => jump(() => aboveStory('/settings'))}
      contextual={contextual}
      goTo={story != null ? buildGoToGroup(story, navigateGoTo) : undefined}
      storyTools={storyTools}
      hotkeyEnabled={hotkeyEnabled}
      blocked={blocked}
      onOpenChange={onOpenChange}
    />
  )
}
