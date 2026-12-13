import { resolveStoredUiLanguage } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { themeDisplayName, useTheme } from '@/lib/themes'

import type { AppSettingsSecondaryLineTabId } from './tabs'

/** Each phone row's current-value line, for every tab whose entry sets `secondaryLine`. */
export function useAppSettingsSecondaryLines(): Record<AppSettingsSecondaryLineTabId, string> {
  const uiLanguage = appSettingsStore.useAppSettings((s) => s.uiLanguage)
  const { theme } = useTheme()
  return {
    // The resolved theme, so a stored 'system' reads as the theme the OS scheme picked.
    appearance: themeDisplayName(theme.id),
    // Subscribed: a pick shows here at once, while the UI keeps its language until the next start.
    language: resolveStoredUiLanguage(uiLanguage),
  }
}
