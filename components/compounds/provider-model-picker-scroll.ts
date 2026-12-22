import type { ModelRef, ProviderSource } from './provider-model-picker'

/**
 * A row's key: encoding leaves no `:` or whitespace inside a part, so no two refs share one and
 * the row's DOM id stays a valid IDREF for `aria-activedescendant`.
 */
export function pickerRowId(source: 'favorite' | 'provider', ref: ModelRef): string {
  return `${source}:${encodeURIComponent(ref.providerId)}:${encodeURIComponent(ref.modelId)}`
}

/**
 * Where an opening list anchors (provider-model-picker.md → Search bar); undefined opens at the
 * top. A provider-section row, since Favorites already sits at the top: the value's own offered
 * row, fetched list or not, else its provider's first offered row (R26).
 */
export function initialScrollRowIdOf(
  value: ModelRef | null,
  providers: readonly ProviderSource[],
): string | undefined {
  if (value === null) return undefined
  const provider = providers.find((candidate) => candidate.id === value.providerId)
  if (provider === undefined) return undefined
  const offered = provider.models.filter((model) => model.offered !== false)
  const anchor = offered.find((model) => model.id === value.modelId) ?? offered[0]
  return anchor === undefined
    ? undefined
    : pickerRowId('provider', { providerId: provider.id, modelId: anchor.id })
}
