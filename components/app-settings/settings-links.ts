import { isAppSettingsRailTabId, type AppSettingsRailTabId } from './tabs'

// C6: every settings link is built here, so an emitter imports a builder and never writes one by
// hand, and a registry id change fails typecheck at the emitter.

/** Root-stack route names (app/<name>.tsx) of every App Settings screen. */
export const APP_SETTINGS_ROUTE_NAMES: ReadonlySet<string> = new Set(['settings/index'])

/** The parameters App Settings consumes from its route. */
export const SETTINGS_LINK_PARAM_KEYS = [
  'tab',
  'add',
  'providerId',
  'modelId',
  'edit',
  'highlight',
] as const
export type SettingsLinkParamKey = (typeof SETTINGS_LINK_PARAM_KEYS)[number]

/** As expo-router hands them over: a repeated parameter arrives as an array. */
export type SettingsLinkParams = Partial<Record<SettingsLinkParamKey, string | string[]>>

/** What a Providers link asks for beyond the tab (C6). */
export type ProvidersLanding =
  | { kind: 'edit-window'; providerId: string; modelId: string }
  | { kind: 'highlight-custom-id'; providerId: string }

/**
 * `tab` is a rail tab, or null for anything else: unknown, `composer`, `translation`, missing.
 * On `tab=providers`, `addProvider` is `add=1` (open the add-provider picker) and `landing` what
 * the link asks for; a link missing `providerId` or `modelId`, or naming an `edit` or `highlight`
 * value not known here, lands on the tab with none (C6).
 */
export type SettingsLink =
  | { tab: Exclude<AppSettingsRailTabId, 'providers'> | null; addProvider: false; landing: null }
  | { tab: 'providers'; addProvider: boolean; landing: ProvidersLanding | null }

export type SettingsWindowEditHref =
  `/settings?tab=providers&providerId=${string}&modelId=${string}&edit=window`
export type SettingsCustomIdHref =
  `/settings?tab=providers&providerId=${string}&highlight=custom-id`

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

/** The first value, an empty one read as absent. */
function nonEmptyValue(value: string | string[] | undefined): string | undefined {
  const first = firstValue(value)
  return first === '' ? undefined : first
}

function readProvidersLanding(params: SettingsLinkParams): ProvidersLanding | null {
  const providerId = nonEmptyValue(params.providerId)
  if (providerId === undefined) return null
  if (firstValue(params.edit) === 'window') {
    const modelId = nonEmptyValue(params.modelId)
    return modelId === undefined ? null : { kind: 'edit-window', providerId, modelId }
  }
  return firstValue(params.highlight) === 'custom-id'
    ? { kind: 'highlight-custom-id', providerId }
    : null
}

/** Never throws: an unknown tab or parameter reads as absent. */
export function readSettingsLink(params: SettingsLinkParams): SettingsLink {
  const raw = firstValue(params.tab)
  const tab = isAppSettingsRailTabId(raw) ? raw : null
  if (tab !== 'providers') return { tab, addProvider: false, landing: null }
  return {
    tab,
    addProvider: firstValue(params.add) === '1',
    landing: readProvidersLanding(params),
  }
}

export function settingsTabHref<T extends AppSettingsRailTabId>(tab: T): `/settings?tab=${T}` {
  return `/settings?tab=${tab}`
}

export function settingsAddProviderHref(): '/settings?tab=providers&add=1' {
  return `${settingsTabHref('providers')}&add=1`
}

/** The model's window editor on Providers; ids are URI-encoded, since model ids hold `/` and `:`. */
export function settingsWindowEditHref(
  providerId: string,
  modelId: string,
): SettingsWindowEditHref {
  return `${settingsTabHref('providers')}&providerId=${encodeURIComponent(providerId)}&modelId=${encodeURIComponent(modelId)}&edit=window`
}

/** The provider's `+ Add custom model id`, highlighted on Providers. */
export function settingsCustomIdHref(providerId: string): SettingsCustomIdHref {
  return `${settingsTabHref('providers')}&providerId=${encodeURIComponent(providerId)}&highlight=custom-id`
}
