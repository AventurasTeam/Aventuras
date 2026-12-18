import type { CapabilityOverrideChange } from '@/lib/actions'
import { mergeModelCapabilities, resolveModelCapabilities } from '@/lib/ai'
import type { CapabilityOverride, ProviderCapabilities, ProviderInstance } from '@/lib/db'
import { providerTypeSupportsEmbedding } from '@/lib/embedder'

/** A section of at most this many rows lists them all; above it, its favourites and `View all`. */
export const INLINE_SECTION_MAX = 10

export type ModelSectionKind = 'text' | 'embedding'

export type ModelRowData = {
  id: string
  /** In `customModelIds`: the row carries `×` (R23). */
  custom: boolean
  favorite: boolean
  /** `cachedModels[].capabilities` for this id, before any override. */
  detected: ProviderCapabilities | undefined
  /** `capabilityOverrides[id]`, own key only. */
  override: CapabilityOverride | undefined
}

export type AvailableModelSection<K extends ModelSectionKind = ModelSectionKind> = {
  kind: K
  available: true
  /** Favourites first. */
  rows: readonly ModelRowData[]
  /** `'all'` at most INLINE_SECTION_MAX rows; else the inline list is the favourites. */
  inline: 'all' | 'favorites'
}
export type TextModelSection = AvailableModelSection<'text'>
/** A provider type that doesn't embed (R9) has no Embedding rows. */
export type EmbeddingModelSection =
  | AvailableModelSection<'embedding'>
  | { kind: 'embedding'; available: false }

export type ProviderModelSections = { text: TextModelSection; embedding: EmbeddingModelSection }

function rowsOf(provider: ProviderInstance): ModelRowData[] {
  const custom = new Set(provider.customModelIds)
  const favorites = new Set(provider.favoriteModelIds)
  const overrides = provider.capabilityOverrides
  // A probe appends an unlisted entry: a custom id keeps its place, so its open editor stays.
  const cachedIds = (provider.cachedModels ?? [])
    .filter((model) => model.listed === true || !custom.has(model.id))
    .map((model) => model.id)
  const ids = new Set([...cachedIds, ...custom])
  return [...ids].map((id) => ({
    id,
    custom: custom.has(id),
    favorite: favorites.has(id),
    detected: provider.cachedModels?.find((model) => model.id === id)?.capabilities,
    // hasOwn: an id such as `constructor` must not read Object.prototype.
    override: overrides !== undefined && Object.hasOwn(overrides, id) ? overrides[id] : undefined,
  }))
}

function availableSection<K extends ModelSectionKind>(
  kind: K,
  rows: readonly ModelRowData[],
): AvailableModelSection<K> {
  const ordered = [...rows.filter((row) => row.favorite), ...rows.filter((row) => !row.favorite)]
  return {
    kind,
    available: true,
    rows: ordered,
    inline: ordered.length <= INLINE_SECTION_MAX ? 'all' : 'favorites',
  }
}

const resolvedOf = (row: ModelRowData) => mergeModelCapabilities(row.detected, row.override)

const isEmbeddingRow = (row: ModelRowData): boolean => resolvedOf(row)?.embedding === true

/**
 * One row per id: `cachedModels` entries, listed or not (a probe appends one for any id), then
 * `customModelIds`; a custom id with only an unlisted entry keeps its custom place. Filed by C2's
 * merge into its section.
 */
export function buildModelSections(provider: ProviderInstance): ProviderModelSections {
  const rows = rowsOf(provider)
  return {
    text: availableSection(
      'text',
      rows.filter((row) => !isEmbeddingRow(row)),
    ),
    embedding: providerTypeSupportsEmbedding(provider.type)
      ? availableSection('embedding', rows.filter(isEmbeddingRow))
      : { kind: 'embedding', available: false },
  }
}

/** The rows a section shows without `View all`. */
export function inlineRows(section: AvailableModelSection): readonly ModelRowData[] {
  return section.inline === 'all' ? section.rows : section.rows.filter((row) => row.favorite)
}

export type ModelFilter = {
  query: string
  reasoning: boolean
  structuredOutput: boolean
  favoritesOnly: boolean
}

export const NO_MODEL_FILTER: ModelFilter = {
  query: '',
  reasoning: false,
  structuredOutput: false,
  favoritesOnly: false,
}

/** The query is a case-insensitive literal substring of the id; the chips read the merged value. */
export function filterModelRows(
  rows: readonly ModelRowData[],
  filter: ModelFilter,
): readonly ModelRowData[] {
  const needle = filter.query.trim().toLowerCase()
  return rows.filter(
    (row) =>
      (needle === '' || row.id.toLowerCase().includes(needle)) &&
      (!filter.reasoning || resolvedOf(row)?.reasoning === true) &&
      (!filter.structuredOutput || resolvedOf(row)?.structuredOutput === true) &&
      (!filter.favoritesOnly || row.favorite),
  )
}

type OverrideWrite = { kind: 'override'; change: CapabilityOverrideChange }
type AddCustomWrite = { kind: 'add-custom'; override?: { embedding: true } }
export type CustomIdWrite = OverrideWrite | AddCustomWrite

export type CustomIdAddPlan =
  | { ok: false; reason: 'empty' | 'duplicate' | 'unavailable' }
  | {
      ok: true
      modelId: string
      writes:
        | readonly [AddCustomWrite]
        | readonly [OverrideWrite, { kind: 'add-custom'; override?: never }]
    }

/**
 * The writes, in order, that add a typed id as a custom row of `section`. Under Text, an embedding
 * id gets its text override first, so a failed second write leaves no row in the wrong section.
 */
export function planCustomIdAdd(
  provider: ProviderInstance,
  section: ModelSectionKind,
  rawId: string,
): CustomIdAddPlan {
  const modelId = rawId.trim()
  if (modelId === '') return { ok: false, reason: 'empty' }
  const target = buildModelSections(provider)[section]
  if (!target.available) return { ok: false, reason: 'unavailable' }
  if (target.rows.some((row) => row.id === modelId)) return { ok: false, reason: 'duplicate' }
  if (section === 'embedding') {
    return { ok: true, modelId, writes: [{ kind: 'add-custom', override: { embedding: true } }] }
  }
  if (resolveModelCapabilities(provider.id, modelId, [provider])?.embedding !== true) {
    return { ok: true, modelId, writes: [{ kind: 'add-custom' }] }
  }
  const detected = provider.cachedModels?.find((model) => model.id === modelId)?.capabilities
  const change: CapabilityOverrideChange =
    detected?.embedding === true ? { set: { embedding: false } } : { remove: ['embedding'] }
  return { ok: true, modelId, writes: [{ kind: 'override', change }, { kind: 'add-custom' }] }
}

/** The custom-id removal alone (R23): the id's favourite and overrides stay. Null if not custom. */
export function planCustomIdRemove(
  provider: ProviderInstance,
  modelId: string,
): { kind: 'remove-custom'; modelId: string } | null {
  return provider.customModelIds?.includes(modelId) === true
    ? { kind: 'remove-custom', modelId }
    : null
}
