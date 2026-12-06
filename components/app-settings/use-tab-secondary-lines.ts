import { useTheme } from '@/lib/themes'

import type { AppSettingsRailTabId } from './tabs'

/** Each phone row's current-value line by rail id; a tab without one is absent. */
export function useAppSettingsSecondaryLines(): Partial<Record<AppSettingsRailTabId, string>> {
  // The resolved theme, so a stored 'system' reads as the theme the OS scheme picked.
  return { appearance: useTheme().theme.name }
}
