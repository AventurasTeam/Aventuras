import type { ModelRef, ProviderSource } from './provider-model-picker'

// Per UTF-16 code unit, so a lone surrogate encodes; `_` escapes itself, keeping it injective.
function rowIdPart(part: string): string {
  return part.replace(
    /[^A-Za-z0-9]/g,
    (unit) => `_${unit.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )
}

/**
 * A row's key: encoding leaves no `:` or whitespace inside a part, so no two refs share one and
 * the row's DOM id stays a valid IDREF for `aria-activedescendant`. Never throws.
 */
export function pickerRowId(source: 'favorite' | 'provider', ref: ModelRef): string {
  return `${source}:${rowIdPart(ref.providerId)}:${rowIdPart(ref.modelId)}`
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
