import { pickKeys } from '@/components/settings/use-held-edits'
import {
  changedComposerPrefs,
  type ComposerPrefs,
} from '@/components/story-settings/composer-prefs'
import type { HeadroomWindow } from '@/components/story-settings/memory-headroom-state'
import {
  budgetTotalOf,
  memoryKnobsDirtyKeys,
  toMemoryKnobsDraft,
  toMemoryKnobsPatch,
  type MemoryKnobsDraft,
} from '@/components/story-settings/memory-knobs'
import type { AppSettingsOp, DefaultStorySettingsKey } from '@/lib/actions'
import { defaultComposerWrapPov, STORY_SETTINGS_DEFAULTS, type StorySettings } from '@/lib/db'

/** The Memory knobs a new story starts with: an absent key follows the code default. */
export function memoryDefaultsOf(stored: Partial<StorySettings>): MemoryKnobsDraft {
  return toMemoryKnobsDraft({ ...STORY_SETTINGS_DEFAULTS, ...stored })
}

/** The Composer prefs a new adventure story starts with. */
export function composerDefaultsOf(stored: Partial<StorySettings>): ComposerPrefs {
  return {
    composerModesEnabled:
      stored.composerModesEnabled ?? STORY_SETTINGS_DEFAULTS.composerModesEnabled,
    // Not STORY_SETTINGS_DEFAULTS' third, which stands for no mode: a stored wrap POV reaches new
    // adventure stories alone.
    composerWrapPov: stored.composerWrapPov ?? defaultComposerWrapPov('adventure'),
    suggestionsEnabled: stored.suggestionsEnabled ?? STORY_SETTINGS_DEFAULTS.suggestionsEnabled,
    suggestionCount: stored.suggestionCount ?? STORY_SETTINGS_DEFAULTS.suggestionCount,
  }
}

const CODE_KNOBS = memoryDefaultsOf({})
const CODE_PREFS = composerDefaultsOf({})

// Only what changed: writing the group whole would put back the values an earlier Save replaced,
// once that Save's re-read had failed.
function patchOps<K extends DefaultStorySettingsKey>(
  changed: readonly K[],
  offDefault: readonly K[],
  values: Pick<StorySettings, K>,
): readonly AppSettingsOp[] {
  if (changed.length === 0) return []
  const set = changed.filter((key) => offDefault.includes(key))
  const remove = changed.filter((key) => !offDefault.includes(key))
  return [
    {
      kind: 'patch-default-story-settings',
      patch: {
        ...(set.length === 0 ? {} : { set: pickKeys(values, set) }),
        ...(remove.length === 0 ? {} : { remove }),
      },
    },
  ]
}

/** @throws when the draft is invalid: the session never asks an invalid section for its ops. */
export function memoryDefaultsOps(
  draft: MemoryKnobsDraft,
  stored: MemoryKnobsDraft,
): readonly AppSettingsOp[] {
  return patchOps(
    memoryKnobsDirtyKeys(draft, stored),
    memoryKnobsDirtyKeys(draft, CODE_KNOBS),
    toMemoryKnobsPatch(draft),
  )
}

export function composerDefaultsOps(
  draft: ComposerPrefs,
  stored: ComposerPrefs,
): readonly AppSettingsOp[] {
  return patchOps(
    changedComposerPrefs(draft, stored),
    changedComposerPrefs(draft, CODE_PREFS),
    draft,
  )
}

/** The budgets' line: their total, over the default narrative model's window when it is known. */
export type BudgetsSummaryState =
  | { kind: 'total'; total: number }
  | { kind: 'fits' | 'over'; total: number; window: number }

/** app-settings.md → Memory; null while a budget is invalid, which shows no line. */
export function budgetsSummaryState(
  draft: Pick<MemoryKnobsDraft, 'retrievalBudgets'>,
  window: HeadroomWindow,
): BudgetsSummaryState | null {
  const total = budgetTotalOf(draft)
  if (total === null) return null
  if (window.status !== 'known') return { kind: 'total', total }
  return { kind: total > window.tokens ? 'over' : 'fits', total, window: window.tokens }
}
