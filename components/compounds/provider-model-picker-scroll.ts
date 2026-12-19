import type { ModelRef, ProviderSource } from './provider-model-picker'

export function pickerRowId(source: 'favorite' | 'provider', ref: ModelRef): string {
  return `${source}-${ref.providerId}-${ref.modelId}`
}

/**
 * Where an opening list anchors (provider-model-picker.md → Trigger); undefined opens at the top.
 * Always a provider-section row (Favorites already sits at the top). A value the list doesn't hold
 * or offer (R26), or on a provider with no fetched list, takes its provider's first offered row.
 */
export function initialScrollRowIdOf(
  value: ModelRef | null,
  providers: readonly ProviderSource[],
): string | undefined {
  if (value === null) return undefined
  const provider = providers.find((candidate) => candidate.id === value.providerId)
  if (provider === undefined) return undefined
  const offered = provider.models.filter((model) => model.offered !== false)
  const anchor =
    (provider.hasFetchedList ? offered.find((model) => model.id === value.modelId) : undefined) ??
    offered[0]
  return anchor === undefined
    ? undefined
    : pickerRowId('provider', { providerId: provider.id, modelId: anchor.id })
}
