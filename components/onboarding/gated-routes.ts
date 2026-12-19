/**
 * Every root route of `app/` but `onboarding`, the story list first: when onboarding ends the
 * root stack drops `onboarding` and opens on the first route name it declares.
 */
export const GATED_ROOT_ROUTES: readonly string[] = [
  'index',
  'wizard',
  'settings/index',
  'story-settings/[storyId]',
  'reader-composer/[branchId]',
  'world/[branchId]',
  'plot/[branchId]',
  'chapter-timeline/[branchId]',
  'diagnostics/index',
  'dev',
]
