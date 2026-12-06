import { isAppSettingsRailTabId, type AppSettingsRailTabId } from './tabs'

// C6: every settings link is built here, so an emitter imports a builder and never writes one by
// hand, and a registry id change fails typecheck at the emitter.

/** The parameters App Settings consumes from its route. */
export type SettingsLinkParamKey = 'tab' | 'add'
export const SETTINGS_LINK_PARAM_KEYS: readonly SettingsLinkParamKey[] = ['tab', 'add']

/** As expo-router hands them over: a repeated parameter arrives as an array. */
export type SettingsLinkParams = Partial<Record<SettingsLinkParamKey, string | string[]>>

export type SettingsLink = {
  /** A rail tab, or null for anything else: unknown, `composer`, `translation`, missing. */
  tab: AppSettingsRailTabId | null
  /** `add=1` on `tab=providers`: open the add-provider picker. */
  addProvider: boolean
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

/** Never throws: an unknown tab or parameter reads as absent. */
export function readSettingsLink(params: SettingsLinkParams): SettingsLink {
  const raw = firstValue(params.tab)
  const tab = isAppSettingsRailTabId(raw) ? raw : null
  return { tab, addProvider: tab === 'providers' && firstValue(params.add) === '1' }
}

export function settingsTabHref<T extends AppSettingsRailTabId>(tab: T): `/settings?tab=${T}` {
  return `/settings?tab=${tab}`
}

export function settingsAddProviderHref(): '/settings?tab=providers&add=1' {
  return `${settingsTabHref('providers')}&add=1`
}
