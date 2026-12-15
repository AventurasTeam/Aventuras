import { isAppSettingsRailTabId, type AppSettingsRailTabId } from './tabs'

// C6: every settings link is built here, so an emitter imports a builder and never writes one by
// hand, and a registry id change fails typecheck at the emitter.

/** Root-stack route names (app/<name>.tsx) of every App Settings screen. */
export const APP_SETTINGS_ROUTE_NAMES: ReadonlySet<string> = new Set(['settings/index'])

/** The parameters App Settings consumes from its route. */
export const SETTINGS_LINK_PARAM_KEYS = ['tab', 'add'] as const
export type SettingsLinkParamKey = (typeof SETTINGS_LINK_PARAM_KEYS)[number]

/** As expo-router hands them over: a repeated parameter arrives as an array. */
export type SettingsLinkParams = Partial<Record<SettingsLinkParamKey, string | string[]>>

/**
 * `tab` is a rail tab, or null for anything else: unknown, `composer`, `translation`, missing.
 * `addProvider` is `add=1` on `tab=providers`: open the add-provider picker.
 */
export type SettingsLink =
  | { tab: AppSettingsRailTabId | null; addProvider: false }
  | { tab: 'providers'; addProvider: true }

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

/** Never throws: an unknown tab or parameter reads as absent. */
export function readSettingsLink(params: SettingsLinkParams): SettingsLink {
  const raw = firstValue(params.tab)
  const tab = isAppSettingsRailTabId(raw) ? raw : null
  if (tab === 'providers' && firstValue(params.add) === '1') return { tab, addProvider: true }
  return { tab, addProvider: false }
}

export function settingsTabHref<T extends AppSettingsRailTabId>(tab: T): `/settings?tab=${T}` {
  return `/settings?tab=${tab}`
}

export function settingsAddProviderHref(): '/settings?tab=providers&add=1' {
  return `${settingsTabHref('providers')}&add=1`
}
