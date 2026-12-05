import type { AgentId, ModelSettings, ProviderInstance } from '../db'

/** One role's seeded model and call settings; derived from `ModelSettings`, so a field change reaches it. */
export type RoleDefaults = { modelId: string } & ModelSettings

export type ProviderTypeDefaults = {
  narrative: RoleDefaults
  agentProfiles: readonly { name: string; description: string; defaults: RoleDefaults }[]
  /** agent → a profile name from agentProfiles */
  defaultAssignments: Readonly<Partial<Record<AgentId, string>>>
}

export type ProviderDefaultsTable = Readonly<
  Partial<Record<ProviderInstance['type'], ProviderTypeDefaults>>
>

/** Onboarding's seed and `Reset Profiles`' source, by provider type. No entries yet (M7.11). */
export const PROVIDER_DEFAULTS: ProviderDefaultsTable = {}

/**
 * Whether a catalog fetch stored a list to check models against: `cachedAt` set and an entry the
 * fetch flagged `listed`. Kept custom entries and probed ones carry none, so neither makes one
 * (C10).
 */
export function hasFetchedModelList(
  provider: Pick<ProviderInstance, 'cachedAt' | 'cachedModels'>,
): boolean {
  if (provider.cachedAt === undefined) return false
  return (provider.cachedModels ?? []).some((model) => model.listed === true)
}
