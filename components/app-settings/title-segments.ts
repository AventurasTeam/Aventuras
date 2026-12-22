import type { BreadcrumbSegment } from '@/components/compounds/breadcrumb'
import { t } from '@/lib/i18n'

import { APP_SETTINGS_TABS, type AppSettingsRailTabId } from './tabs'

/**
 * The top bar's breadcrumb (app-settings.md → Mobile expression): `App Settings`, and on phone with
 * a tab open `/ <tab>`, whose parent segment collapses to the tab list through the same guarded
 * `requestTab(null)` the phone ← takes.
 */
export function appSettingsTitleSegments(
  isPhone: boolean,
  selectedTab: AppSettingsRailTabId | null,
  requestTab: (id: AppSettingsRailTabId | null) => void,
): BreadcrumbSegment[] {
  const tab = isPhone ? APP_SETTINGS_TABS.find((entry) => entry.id === selectedTab) : undefined
  if (tab === undefined) return [{ key: 'settings', label: t('settings:title') }]
  return [
    { key: 'settings', label: t('settings:title'), onPress: () => requestTab(null) },
    { key: 'tab', label: t(tab.labelKey) },
  ]
}
