import type { SelectOption } from '@/components/ui/select'
import { resolveModelCapabilities } from '@/lib/ai'
import type { ProviderInstance } from '@/lib/db'
import { providerEmbeddingBlock } from '@/lib/embedder'

export type ProviderModelPick = { providerId: string; modelId: string }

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
  if (providerId === '' || modelId === '') return null
  return { providerId, modelId }
}

/** Each embedding-capable provider's Embedding models, grouped under its display name. */
export function providerEmbeddingOptions(providers: readonly ProviderInstance[]): SelectOption[] {
  const options: SelectOption[] = []
  for (const provider of providers) {
    if (providerEmbeddingBlock(provider) !== null) continue
    const ids = new Set([
      ...(provider.cachedModels ?? []).map((model) => model.id),
      ...(provider.customModelIds ?? []),
    ])
    for (const modelId of ids) {
      if (resolveModelCapabilities(provider.id, modelId, [provider])?.embedding !== true) continue
      options.push({
        value: providerModelOptionValue({ providerId: provider.id, modelId }),
        label: modelId,
        group: provider.displayName,
      })
    }
  }
  return options
}
