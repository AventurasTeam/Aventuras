import type { StorySettings } from '@/lib/db'

export type ComposerPrefs = Pick<
  StorySettings,
  'composerModesEnabled' | 'composerWrapPov' | 'suggestionsEnabled' | 'suggestionCount'
>

// A record, not a bare array: a pref missing here would never read as changed, so never save.
const COMPOSER_PREFS_ORDER = {
  composerModesEnabled: true,
  composerWrapPov: true,
  suggestionsEnabled: true,
  suggestionCount: true,
} satisfies Record<keyof ComposerPrefs, true>

/** In the order the controls show: modes, wrap POV, suggestions, count. */
export const COMPOSER_PREFS_KEYS: readonly (keyof ComposerPrefs)[] = Object.keys(
  COMPOSER_PREFS_ORDER,
) as (keyof ComposerPrefs)[]

/** The prefs on which `next` differs from `from`, in that order. */
export function changedComposerPrefs(
  next: ComposerPrefs,
  from: ComposerPrefs,
): (keyof ComposerPrefs)[] {
  return COMPOSER_PREFS_KEYS.filter((key) => next[key] !== from[key])
}
