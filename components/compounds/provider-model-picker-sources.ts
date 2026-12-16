import { checkableModelIds, hasFetchedModelList } from '@/lib/ai'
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
  return providers.map((provider) => {
    const hasFetchedList = hasFetchedModelList(provider)
    // A stored list counts only what the card checks (C10, I12); without one, every entry stays.
    const checkable = hasFetchedList ? new Set(checkableModelIds(provider)) : null
    return {
      id: provider.id,
      name: provider.displayName,
      models: uniqueById([
        ...(provider.cachedModels ?? [])
          .filter((model) => checkable === null || checkable.has(model.id))
          .map((model) => ({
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
      hasFetchedList,
    }
  })
}

export function providerFavorites(providers: readonly ProviderInstance[]): ModelRef[] {
  return providers.flatMap((provider) =>
    provider.favoriteModelIds.map((modelId) => ({ providerId: provider.id, modelId })),
  )
}

/** Whether a custom add of `modelId` is redundant: the picker already offers it. */
export function providerListsModel(provider: ProviderInstance, modelId: string): boolean {
  if (hasFetchedModelList(provider)) return checkableModelIds(provider).includes(modelId)
  return (
    (provider.cachedModels ?? []).some((model) => model.id === modelId) ||
    (provider.customModelIds ?? []).includes(modelId)
  )
}
