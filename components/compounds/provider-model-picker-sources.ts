import {
  checkableModelIds,
  hasFetchedModelList,
  mergeModelCapabilities,
  type ModelCapabilities,
} from '@/lib/ai'
import type { CapabilityOverride, ProviderCapabilities, ProviderInstance } from '@/lib/db'

import type { Capabilities, ModelEntry, ModelRef, ProviderSource } from './provider-model-picker'

// A catalog refresh can start listing an id the user added as custom; the picker keys rows by id.
function uniqueById(models: ModelEntry[]): ModelEntry[] {
  const seen = new Set<string>()
  return models.filter((model) => {
    if (seen.has(model.id)) return false
    seen.add(model.id)
    return true
  })
}

function overrideOf(provider: ProviderInstance, modelId: string): CapabilityOverride | undefined {
  const overrides = provider.capabilityOverrides
  // hasOwn: a model id such as `constructor` must not read Object.prototype.
  return overrides !== undefined && Object.hasOwn(overrides, modelId)
    ? overrides[modelId]
    : undefined
}

function pickerCapabilitiesOf(merged: ModelCapabilities): Capabilities {
  return {
    ...(merged.reasoning !== undefined ? { reasoning: merged.reasoning } : {}),
    ...(merged.structuredOutput !== undefined ? { structured: merged.structuredOutput } : {}),
  }
}

// R26: a model that resolves as embedding stays in the source, so a value stored on it still shows
// in the trigger, but no list offers it.
function modelEntryOf(id: string, merged: ModelCapabilities | undefined): ModelEntry {
  const capabilities = merged === undefined ? undefined : pickerCapabilitiesOf(merged)
  return merged?.embedding === true ? { id, capabilities, offered: false } : { id, capabilities }
}

export function providerSources(providers: readonly ProviderInstance[]): ProviderSource[] {
  return providers.map((provider) => {
    const hasFetchedList = hasFetchedModelList(provider)
    // A stored list counts only what the card checks (C10); without one, every entry stays.
    const checkable = hasFetchedList ? new Set(checkableModelIds(provider)) : null
    const cached = provider.cachedModels ?? []
    // One map per provider, not resolveModelCapabilities per model: catalogs run to hundreds.
    const detected = new Map<string, ProviderCapabilities | undefined>()
    for (const model of cached) {
      if (!detected.has(model.id)) detected.set(model.id, model.capabilities)
    }
    const entryOf = (id: string) =>
      modelEntryOf(id, mergeModelCapabilities(detected.get(id), overrideOf(provider, id)))
    const models = uniqueById([
      ...cached
        .filter((model) => checkable === null || checkable.has(model.id))
        .map((model) => entryOf(model.id)),
      ...(provider.customModelIds ?? []).map(entryOf),
    ])
    // A refresh keeps a removed favourite and its override; one that says embedding is skipped
    // (R26) without joining the models, so a value naming it still reads missing from the catalog.
    const listed = new Set(models.map((model) => model.id))
    const notOfferedIds = provider.favoriteModelIds.filter(
      (id) => !listed.has(id) && entryOf(id).offered === false,
    )
    return {
      id: provider.id,
      name: provider.displayName,
      models,
      hasFetchedList,
      ...(notOfferedIds.length > 0 ? { notOfferedIds } : {}),
    }
  })
}

export function providerFavorites(providers: readonly ProviderInstance[]): ModelRef[] {
  return providers.flatMap((provider) =>
    provider.favoriteModelIds.map((modelId) => ({ providerId: provider.id, modelId })),
  )
}

/** Whether `modelId` survives without a custom write: a fetched list has it, or it is custom. */
export function providerListsModel(provider: ProviderInstance, modelId: string): boolean {
  if (hasFetchedModelList(provider)) return checkableModelIds(provider).includes(modelId)
  return (provider.customModelIds ?? []).includes(modelId)
}
