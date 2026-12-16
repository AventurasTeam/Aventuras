import { hasFetchedModelList } from '@/lib/ai'
import type { ProviderInstance } from '@/lib/db'

import type { ModelEntry, ModelRef, ProviderSource } from './provider-model-picker'

// A catalog refresh can start listing an id the user added as custom; the picker keys rows by id.
function uniqueById(models: ModelEntry[]): ModelEntry[] {
  const seen = new Set<string>()
  return models.filter((model) => {
    if (seen.has(model.id)) return false
    seen.add(model.id)
    return true
  })
}

export function providerSources(providers: readonly ProviderInstance[]): ProviderSource[] {
  return providers.map((provider) => ({
    id: provider.id,
    name: provider.displayName,
    models: uniqueById([
      ...(provider.cachedModels ?? []).map((model) => ({
        id: model.id,
        capabilities:
          model.capabilities == null
            ? undefined
            : {
                ...(model.capabilities.reasoning != null
                  ? { reasoning: model.capabilities.reasoning }
                  : {}),
                ...(model.capabilities.structuredOutput != null
                  ? { structured: model.capabilities.structuredOutput }
                  : {}),
              },
      })),
      ...(provider.customModelIds ?? []).map((id) => ({ id, capabilities: undefined })),
    ]),
    hasFetchedList: hasFetchedModelList(provider),
  }))
}

export function providerFavorites(providers: readonly ProviderInstance[]): ModelRef[] {
  return providers.flatMap((provider) =>
    provider.favoriteModelIds.map((modelId) => ({ providerId: provider.id, modelId })),
  )
}

/** Whether `modelId` is already in the provider's catalog or among its custom ids. */
export function providerListsModel(provider: ProviderInstance, modelId: string): boolean {
  return (
    (provider.cachedModels ?? []).some((model) => model.id === modelId) ||
    (provider.customModelIds ?? []).includes(modelId)
  )
}
