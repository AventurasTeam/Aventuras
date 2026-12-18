import type { SelectOption } from '@/components/ui/select'
import { resolveModelCapabilities } from '@/lib/ai'
import type { ProviderInstance } from '@/lib/db'
import { providerEmbeddingBlock } from '@/lib/embedder'

export type ProviderModelPick = { providerId: string; modelId: string }

/** An id the card can store and select; the id itself is never trimmed. */
export function nonBlankId(id: string | null | undefined): id is string {
  return id != null && id.trim() !== ''
}

/** Two providers can list one model id, so the value names both. */
export function providerModelOptionValue(pick: ProviderModelPick): string {
  return JSON.stringify([pick.providerId, pick.modelId])
}

export function parseProviderModelOptionValue(value: string): ProviderModelPick | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    return null
  }
  if (!Array.isArray(parsed) || parsed.length !== 2) return null
  const [providerId, modelId]: unknown[] = parsed
  if (typeof providerId !== 'string' || typeof modelId !== 'string') return null
  if (!nonBlankId(providerId) || !nonBlankId(modelId)) return null
  return { providerId, modelId }
}

// A regex, not `URL`: a React Native URL has not always implemented `host`.
const AUTHORITY = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i

/** `host[:port]` of an endpoint, without credentials, path, query or fragment; null if it has none. */
function endpointHost(endpoint: string | undefined): string | null {
  const authority = AUTHORITY.exec((endpoint ?? '').trim())?.[1]
  const host = authority?.slice(authority.lastIndexOf('@') + 1)
  return host === undefined || host === '' ? null : host
}

/** Each embedding-capable provider's Embedding models, grouped under its display name. */
export function providerEmbeddingOptions(providers: readonly ProviderInstance[]): SelectOption[] {
  const entries = providers
    .filter((provider) => nonBlankId(provider.id) && providerEmbeddingBlock(provider) === null)
    .map((provider) => ({ provider, modelIds: embeddingModelIds(provider) }))
    .filter((entry) => entry.modelIds.length > 0)
  const nameCounts = new Map<string, number>()
  for (const { provider } of entries) {
    nameCounts.set(provider.displayName, (nameCounts.get(provider.displayName) ?? 0) + 1)
  }

  // Two groups of one name can't be told apart, so each says which endpoint it is. An endpoint
  // with no parseable host (the validator refuses it) falls back to the provider's type.
  const hosted = entries.map((entry) => ({
    ...entry,
    group:
      (nameCounts.get(entry.provider.displayName) ?? 0) > 1
        ? `${entry.provider.displayName} (${endpointHost(entry.provider.endpoint) ?? entry.provider.type})`
        : entry.provider.displayName,
  }))
  // The same name on the same host still collides, so those groups are numbered in provider order.
  const groupCounts = new Map<string, number>()
  for (const { group } of hosted) groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1)
  const seen = new Map<string, number>()
  // A provider can be named like a numbered label, so a label already taken gets the next free
  // ordinal appended; in provider order, the first holder keeps its label.
  const taken = new Set<string>()

  return hosted.flatMap(({ provider, modelIds, group }) => {
    const ordinal = (seen.get(group) ?? 0) + 1
    seen.set(group, ordinal)
    const numbered = (groupCounts.get(group) ?? 0) > 1 ? `${group} · ${ordinal}` : group
    let label = numbered
    for (let next = 2; taken.has(label); next += 1) label = `${numbered} · ${next}`
    taken.add(label)
    return modelIds.map((modelId) => ({
      value: providerModelOptionValue({ providerId: provider.id, modelId }),
      label: modelId,
      group: label,
    }))
  })
}

function embeddingModelIds(provider: ProviderInstance): string[] {
  const ids = new Set([
    ...(provider.cachedModels ?? []).map((model) => model.id),
    ...(provider.customModelIds ?? []),
  ])
  return [...ids].filter(
    (modelId) =>
      nonBlankId(modelId) &&
      resolveModelCapabilities(provider.id, modelId, [provider])?.embedding === true,
  )
}
