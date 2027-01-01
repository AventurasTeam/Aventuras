import type { StoryMode } from '@/lib/db'
import { t } from '@/lib/i18n'

import type { FlaggedField } from './save-session-state'

/** A definitional field's change; the mode's names what it changes to, which its copy turns on. */
export type FlaggedChange =
  | { key: 'mode'; to: StoryMode }
  | { key: 'narration' }
  | { key: 'composerWrapPov' }

function consequenceOf(change: FlaggedChange): string {
  return change.key === 'mode'
    ? t(`storySettings:confirm.consequence.mode.${change.to}`)
    : t(`storySettings:confirm.consequence.${change.key}`)
}

/** story-settings.md → Flagged fields. */
export function flaggedFieldsFor(changes: readonly FlaggedChange[]): FlaggedField[] {
  return changes.map((change) => ({
    key: change.key,
    label: t(`storySettings:generation.field.${change.key}`),
    consequence: consequenceOf(change),
  }))
}
