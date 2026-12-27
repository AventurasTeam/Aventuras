import { APP_SETTINGS_ROUTE_NAMES } from '@/components/app-settings/settings-links'

type StackRoute = { key?: string; name: string; params?: object }

export const STORY_SETTINGS_ROUTE = 'story-settings/[storyId]'

/** The hub's root-stack route name (app/diagnostics/index.tsx). */
export const DIAGNOSTICS_HUB_ROUTE = 'diagnostics/index'

export const DIAGNOSTICS_HUB_ROUTE_NAMES: ReadonlySet<string> = new Set([DIAGNOSTICS_HUB_ROUTE])

/** The in-story routes whose own param is their branch. */
export const BRANCH_ROUTES: ReadonlySet<string> = new Set([
  'reader-composer/[branchId]',
  'world/[branchId]',
  'plot/[branchId]',
  'chapter-timeline/[branchId]',
])

/** Root-stack route names (app/<name>.tsx) of the in-story surfaces. */
export const IN_STORY_ROUTES: ReadonlySet<string> = new Set([
  ...BRANCH_ROUTES,
  STORY_SETTINGS_ROUTE,
])

// App Settings and the hub are part of the story only while on its stack (principles.md → What's
// not gated): the route below them tells whose stack that is.
const ABOVE_STORY_ROUTES: ReadonlySet<string> = new Set([
  ...APP_SETTINGS_ROUTE_NAMES,
  ...DIAGNOSTICS_HUB_ROUTE_NAMES,
])

export function isInStoryRoute(name: string): boolean {
  return IN_STORY_ROUTES.has(name)
}

/** The route a pop from `routes[index]` lands on past App Settings and the hub, if any. */
export function routeBelow<R extends StackRoute>(
  routes: readonly R[],
  index: number,
): R | undefined {
  let below = index - 1
  while (below >= 0 && ABOVE_STORY_ROUTES.has(routes[below].name)) below--
  return below < 0 ? undefined : routes[below]
}

/**
 * Whether `route` is one of the story's in-story routes: Story Settings by story, the rest by
 * branch (`branchId` or `storyBranches`); a branch matching neither is another story's.
 */
export function isStoryRoute(
  route: StackRoute | undefined,
  storyId: string,
  branchId: string | null,
  storyBranches: readonly { id: string }[],
): boolean {
  if (route == null || !IN_STORY_ROUTES.has(route.name)) return false
  const params: Record<string, unknown> = { ...route.params }
  if (route.name === STORY_SETTINGS_ROUTE) return params.storyId === storyId
  return params.branchId === branchId || storyBranches.some((row) => row.id === params.branchId)
}

/** Whether any of the story's in-story routes is on the stack; App Settings and the hub aren't. */
export function storyOnStack(
  routes: readonly StackRoute[],
  storyId: string,
  branchId: string,
  storyBranches: readonly { id: string }[],
): boolean {
  return routes.some((route) => isStoryRoute(route, storyId, branchId, storyBranches))
}

/**
 * Whether one of the story's routes stands beneath `routes[index]`; false for -1, a route the
 * stack doesn't hold.
 */
export function storyBeneath(
  routes: readonly StackRoute[],
  index: number,
  storyId: string,
  branchId: string | null,
  storyBranches: readonly { id: string }[],
): boolean {
  if (index < 0) return false
  return routes
    .slice(0, index)
    .some((route) => isStoryRoute(route, storyId, branchId, storyBranches))
}

/**
 * Whether the last route in `routes` named in `routeNames` sits on the story's stack (popping back
 * to it stays in the story); true with none.
 */
export function surfaceOnStoryStack(
  routes: readonly StackRoute[],
  routeNames: ReadonlySet<string>,
  storyId: string,
  branchId: string,
  storyBranches: readonly { id: string }[],
): boolean {
  const index = routes.findLastIndex((route) => routeNames.has(route.name))
  return index < 0 || isStoryRoute(routeBelow(routes, index), storyId, branchId, storyBranches)
}

/**
 * Whether a press from the app root opens App Settings by reusing one on the stack: the focused
 * one, in place, or the last one while it sits on the open story's stack. Otherwise it pushes:
 * popping back to an App Settings off that stack would leave the story past both guards.
 */
export function reusesAppSettings(
  routes: readonly StackRoute[],
  focusedIndex: number,
  open: { storyId: string; branchId: string; storyBranches: readonly { id: string }[] } | null,
): boolean {
  const isAppSettings = (route: StackRoute | undefined) =>
    route != null && APP_SETTINGS_ROUTE_NAMES.has(route.name)
  if (isAppSettings(routes[focusedIndex])) return true
  if (open == null || !routes.some(isAppSettings)) return false
  return surfaceOnStoryStack(
    routes,
    APP_SETTINGS_ROUTE_NAMES,
    open.storyId,
    open.branchId,
    open.storyBranches,
  )
}
