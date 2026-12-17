import {
  checkableModelIds,
  hasFetchedModelList,
  type ProviderDefaultsTable,
  type ProviderTypeDefaults,
} from '@/lib/ai'
import type { AppSettingsConfig, ModelProfile, ProviderInstance } from '@/lib/db'

export type ResetDialogCopy =
  | {
      kind: 'with-defaults'
      providerType: ProviderInstance['type']
      profileCount: number
      seedsWithoutModel: boolean
    }
  | { kind: 'no-defaults'; providerType: ProviderInstance['type']; profileCount: number }
  | { kind: 'no-default-provider'; profileCount: number }

function entryModelIds(entry: ProviderTypeDefaults): string[] {
  return [
    entry.narrative.modelId,
    ...entry.agentProfiles.map((profile) => profile.defaults.modelId),
  ]
}

/**
 * The `Reset Profiles` body for the stored settings, split as `resetProfiles` splits them: a
 * default no longer stored reads as none, and a model reads as missing only from a fetched list.
 */
export function resetDialogCopyOf(
  config: {
    providers: readonly ProviderInstance[]
    profiles: readonly ModelProfile[]
    defaultProviderId: AppSettingsConfig['defaultProviderId']
  },
  table: ProviderDefaultsTable,
): ResetDialogCopy {
  const profileCount = config.profiles.length
  const provider = config.providers.find((candidate) => candidate.id === config.defaultProviderId)
  if (provider === undefined) return { kind: 'no-default-provider', profileCount }
  const entry = table[provider.type]
  if (entry === undefined) return { kind: 'no-defaults', providerType: provider.type, profileCount }
  const listed = new Set(checkableModelIds(provider))
  const seedsWithoutModel =
    hasFetchedModelList(provider) && entryModelIds(entry).some((id) => !listed.has(id))
  return { kind: 'with-defaults', providerType: provider.type, profileCount, seedsWithoutModel }
}
