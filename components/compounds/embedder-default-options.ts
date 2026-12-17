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
  const listed = providers.filter(
    (provider) => nonBlankId(provider.id) && providerEmbeddingBlock(provider) === null,
  )
  const nameCounts = new Map<string, number>()
  for (const provider of listed) {
    nameCounts.set(provider.displayName, (nameCounts.get(provider.displayName) ?? 0) + 1)
  }

  const options: SelectOption[] = []
  for (const provider of listed) {
    // Two groups of one name can't be told apart, so each says which endpoint it is; a provider
    // with no host in its endpoint (a native type's default) says its type.
    const group =
      (nameCounts.get(provider.displayName) ?? 0) > 1
        ? `${provider.displayName} (${endpointHost(provider.endpoint) ?? provider.type})`
        : provider.displayName
    const ids = new Set([
      ...(provider.cachedModels ?? []).map((model) => model.id),
      ...(provider.customModelIds ?? []),
    ])
    for (const modelId of ids) {
      if (!nonBlankId(modelId)) continue
      if (resolveModelCapabilities(provider.id, modelId, [provider])?.embedding !== true) continue
      options.push({
        value: providerModelOptionValue({ providerId: provider.id, modelId }),
        label: modelId,
        group,
      })
    }
  }
  return options
}
