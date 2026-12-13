import { themeDisplayName, useTheme } from '@/lib/themes'

import type { AppSettingsSecondaryLineTabId } from './tabs'

/** Each phone row's current-value line, for every tab whose entry sets `secondaryLine`. */
export function useAppSettingsSecondaryLines(): Record<AppSettingsSecondaryLineTabId, string> {
  // The resolved theme, so a stored 'system' reads as the theme the OS scheme picked.
  return { appearance: themeDisplayName(useTheme().theme.id) }
}
