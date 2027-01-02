import type { StorySettingsTabId } from '@/components/story-settings/tabs'
import { LIVE_AGENT_IDS, type LiveAgentId, type StoryOverrideTarget } from '@/lib/ai'
import type { EmbedderGateResult } from '@/lib/embedder'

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
  'slot',
  'profileId',
] as const
export type SettingsLinkParamKey = (typeof SETTINGS_LINK_PARAM_KEYS)[number]

/** As expo-router hands them over: a repeated parameter arrives as an array. */
export type SettingsLinkParams = Partial<Record<SettingsLinkParamKey, string | string[]>>

/** Where a Providers link lands beyond the tab (C6). */
export type ProvidersLanding =
  | { kind: 'edit-window'; providerId: string; modelId: string }
  | { kind: 'highlight-custom-id'; providerId: string }

/** The one thing a Providers link asks for: `add=1` opens the add-provider picker. */
export type ProvidersLinkRequest = { kind: 'add-provider' } | ProvidersLanding

/** The slots a Profiles link lands on: an agent with an Assignments row, or the narrative card. */
export type ProfilesLinkSlot = LiveAgentId | 'narrative'

/** What a Profiles link asks for: a profile's card, or a slot's profile or Assignments row (C6). */
export type ProfilesLinkRequest =
  | { kind: 'profile'; profileId: string }
  | { kind: 'slot'; slot: ProfilesLinkSlot }

/** What a Memory link asks for: the default embedder's card. */
export type MemoryLinkRequest = { kind: 'embedder' }

/**
 * `tab` is a rail tab, else null. On `tab=providers`, `request` is the landing, else `add=1`'s
 * picker, else null; a link missing `providerId` or an `edit=window`'s `modelId`, or with an
 * unknown `edit` or `highlight`, names no landing. On `tab=profiles`, `request` is a non-empty
 * `profileId`, else a `slot` that is a `ProfilesLinkSlot`, else null (C6). On `tab=memory`,
 * `request` is `highlight=embedder`'s card, else null.
 */
export type SettingsLink =
  | {
      tab: Exclude<AppSettingsRailTabId, 'providers' | 'profiles' | 'memory'> | null
      request: null
    }
  | { tab: 'providers'; request: ProvidersLinkRequest | null }
  | { tab: 'profiles'; request: ProfilesLinkRequest | null }
  | { tab: 'memory'; request: MemoryLinkRequest | null }

export type SettingsWindowEditHref =
  `/settings?tab=providers&providerId=${string}&modelId=${string}&edit=window`
export type SettingsCustomIdHref =
  `/settings?tab=providers&providerId=${string}&highlight=custom-id`
export type SettingsEmbedderHref = '/settings?tab=memory&highlight=embedder'
export type SettingsProfileHref = `/settings?tab=profiles&profileId=${string}`
export type SettingsSlotHref = `/settings?tab=profiles&slot=${string}`
export type EmbedderGateBlockReason = Extract<EmbedderGateResult, { usable: false }>['reason']
const STORY_SETTINGS_SLOT_TAB = 'models' satisfies StorySettingsTabId
export type StorySettingsSlotHref =
  `/story-settings/${string}?tab=${typeof STORY_SETTINGS_SLOT_TAB}&slot=${string}`
export type StorySettingsTabHref =
  | `/story-settings/${string}`
  | `/story-settings/${string}?tab=${StorySettingsTabId}`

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

const PROFILES_LINK_SLOTS: ReadonlySet<string> = new Set<ProfilesLinkSlot>([
  'narrative',
  ...LIVE_AGENT_IDS,
])

function isProfilesLinkSlot(value: string | undefined): value is ProfilesLinkSlot {
  return value !== undefined && PROFILES_LINK_SLOTS.has(value)
}

/** The Profiles slot a story slot lands on; null for a slot with no Assignments row. */
export function profilesLinkSlotOf(slot: StoryOverrideTarget): ProfilesLinkSlot | null {
  return isProfilesLinkSlot(slot) ? slot : null
}

function readProfilesRequest(params: SettingsLinkParams): ProfilesLinkRequest | null {
  const profileId = nonEmptyValue(params.profileId)
  if (profileId !== undefined) return { kind: 'profile', profileId }
  const slot = firstValue(params.slot)
  return isProfilesLinkSlot(slot) ? { kind: 'slot', slot } : null
}

function readMemoryRequest(params: SettingsLinkParams): MemoryLinkRequest | null {
  return firstValue(params.highlight) === 'embedder' ? { kind: 'embedder' } : null
}

/** Never throws: an unknown tab or parameter reads as absent. */
export function readSettingsLink(params: SettingsLinkParams): SettingsLink {
  const raw = firstValue(params.tab)
  const tab = isAppSettingsRailTabId(raw) ? raw : null
  if (tab === 'profiles') return { tab, request: readProfilesRequest(params) }
  if (tab === 'memory') return { tab, request: readMemoryRequest(params) }
  if (tab !== 'providers') return { tab, request: null }
  const landing = readProvidersLanding(params)
  if (landing !== null) return { tab, request: landing }
  return { tab, request: firstValue(params.add) === '1' ? { kind: 'add-provider' } : null }
}

export function settingsTabHref<T extends AppSettingsRailTabId>(tab: T): `/settings?tab=${T}` {
  return `/settings?tab=${tab}`
}

export function settingsAddProviderHref(): '/settings?tab=providers&add=1' {
  return `${settingsTabHref('providers')}&add=1`
}

/** The model's window editor on Providers; ids are URI-encoded, as model ids hold `/` and `:`. */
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

/** The default embedder's card on Memory, for a link that exists to set one up. */
export function settingsEmbedderHref(): SettingsEmbedderHref {
  return `${settingsTabHref('memory')}&highlight=embedder`
}

/** A profile's card on Profiles, the narrative profile's included. */
export function settingsProfileHref(profileId: string): SettingsProfileHref {
  return `${settingsTabHref('profiles')}&profileId=${encodeURIComponent(profileId)}`
}

/** A slot's assigned profile, else its Assignments row; `narrative` lands on the narrative card. */
export function settingsSlotHref(slot: ProfilesLinkSlot): SettingsSlotHref {
  return `${settingsTabHref('profiles')}&slot=${encodeURIComponent(slot)}`
}

/** Where a refused embedder gate is fixed (banners.md → Variants). */
export function embedderGateSettingsHref(
  reason: EmbedderGateBlockReason,
): '/settings?tab=embedding-models' | '/settings?tab=providers' | SettingsEmbedderHref {
  if (reason === 'model-not-installed' || reason === 'model-files-missing') {
    return settingsTabHref('embedding-models')
  }
  // The endpoint is edited on the provider's card; Memory's card would be a dead end.
  if (reason === 'provider-missing-endpoint') return settingsTabHref('providers')
  // Memory's card is the one control that picks the default embedder (R24).
  return settingsEmbedderHref()
}

/** The wizard's `Set up in Settings`: the wizard-assist slot, or Providers' add step with none. */
export function wizardAssistSetupHref(
  providerStored: boolean,
): SettingsSlotHref | '/settings?tab=providers&add=1' {
  return providerStored ? settingsSlotHref('wizard-assist') : settingsAddProviderHref()
}

/** A story's Story Settings screen, on `tab` when given (C6). */
export function storySettingsTabHref(
  storyId: string,
  tab?: StorySettingsTabId,
): StorySettingsTabHref {
  const screen = `/story-settings/${encodeURIComponent(storyId)}` as const
  return tab === undefined ? screen : `${screen}?tab=${tab}`
}

/** A story's override row on Story Settings · Models, consumed once on arrival (C6). */
export function storySettingsSlotHref(
  storyId: string,
  slot: StoryOverrideTarget,
): StorySettingsSlotHref {
  return `/story-settings/${encodeURIComponent(storyId)}?tab=${STORY_SETTINGS_SLOT_TAB}&slot=${encodeURIComponent(slot)}`
}
