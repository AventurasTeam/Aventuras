import { t } from '@/lib/i18n'

import type { FlaggedField } from './save-session-state'

export type FlaggedChange = { key: 'narration' | 'composerWrapPov' }

/** story-settings.md → Flagged fields. */
export function flaggedFieldsFor(changes: readonly FlaggedChange[]): FlaggedField[] {
  return changes.map(({ key }) => ({
    key,
    label: t(`storySettings:generation.field.${key}`),
    consequence: t(`storySettings:confirm.consequence.${key}`),
  }))
}
