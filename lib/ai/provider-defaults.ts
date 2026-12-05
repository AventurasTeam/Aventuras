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
 * Whether a catalog fetch stored a list to check models against: `cachedAt` set and a cached
 * model that isn't a custom id. Custom ids survive a cache clear and a probe's entry carries no
 * `cachedAt`, so neither makes a list (C10, R25).
 */
export function hasFetchedModelList(
  provider: Pick<ProviderInstance, 'cachedAt' | 'cachedModels' | 'customModelIds'>,
): boolean {
  if (provider.cachedAt === undefined) return false
  const custom = new Set(provider.customModelIds ?? [])
  return (provider.cachedModels ?? []).some((model) => !custom.has(model.id))
}
