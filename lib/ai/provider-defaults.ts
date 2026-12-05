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
 * Whether a catalog fetch stored a list to check models against: `cachedAt` set and an entry
 * flagged `listed`; a kept custom entry and one a probe appended carry none (C10).
 */
export function hasFetchedModelList(
  provider: Pick<ProviderInstance, 'cachedAt' | 'cachedModels'>,
): boolean {
  if (provider.cachedAt === undefined) return false
  return (provider.cachedModels ?? []).some((model) => model.listed === true)
}

/**
 * The ids a default's model is checked against: a fetched list's flagged entries and the custom
 * ids; none without a fetched list (C10, R25).
 */
export function checkableModelIds(
  provider: Pick<ProviderInstance, 'cachedAt' | 'cachedModels' | 'customModelIds'>,
): string[] {
  if (!hasFetchedModelList(provider)) return []
  return [
    ...new Set([
      ...(provider.cachedModels ?? []).filter((model) => model.listed === true).map((m) => m.id),
      ...(provider.customModelIds ?? []),
    ]),
  ]
}
