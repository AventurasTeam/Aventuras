/**
 * Every i18n namespace of the UI, one per file under `locales/<lang>/`. Imports nothing, so the E2E
 * harness reads the app's own list without loading the app.
 */
export const UI_NAMESPACES = [
  'chapters',
  'common',
  'diagnostics',
  'embedder',
  'history',
  'landing',
  'onboarding',
  'plot',
  'reader',
  'settings',
  'storySettings',
  'wizard',
  'world',
] as const

export type UiNamespace = (typeof UI_NAMESPACES)[number]
