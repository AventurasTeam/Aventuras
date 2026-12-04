import { z } from 'zod'

import type { ProviderInstance } from '../db'
import {
  isEmbeddingId,
  readContextWindow,
  readToolCalling,
  type CatalogEntry,
} from './catalog-rows'
import { createFetchWithCapture } from './transport/fetch'
import type { ProviderInstanceWithStub } from './types'

export { readContextWindow, readToolCalling, type CatalogEntry } from './catalog-rows'

// Loose, so readContextWindow and readToolCalling see the fields the schema doesn't name.
const catalogSchema = z.object({
  data: z.array(z.looseObject({ id: z.string() })),
})

type CachedModel = NonNullable<ProviderInstance['cachedModels']>[number]
type ProviderCapabilities = NonNullable<CachedModel['capabilities']>

/**
 * Later wins: the entry's `embedding` (the id pattern), the cached entry, then the published
 * window and flags; an absent one keeps the stored value (architecture.md → Detection). A stored
 * flag, even `false`, beats the id pattern, so turn a flag off by storing `false`: a deleted key
 * is re-detected on the next refresh.
 */
export function normalizeModelCatalog(
  entries: readonly CatalogEntry[],
  existing?: readonly CachedModel[],
): CachedModel[] {
  const existingById = new Map((existing ?? []).map((model) => [model.id, model]))
  return entries.map(
    ({ id, contextWindow, toolCalling, reasoning, structuredOutput, embedding }) => {
      const capabilities: ProviderCapabilities = {
        ...(embedding ? { embedding: true } : {}),
        ...existingById.get(id)?.capabilities,
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(toolCalling !== undefined ? { toolCalling } : {}),
        ...(reasoning !== undefined ? { reasoning } : {}),
        ...(structuredOutput !== undefined ? { structuredOutput } : {}),
      }
      return Object.keys(capabilities).length > 0 ? { id, capabilities } : { id }
    },
  )
}

function joinModelsUrl(endpoint: string): string {
  return `${endpoint.replace(/\/+$/, '')}/models`
}

export async function fetchModelCatalog(
  provider: ProviderInstanceWithStub,
  opts?: { fetchImpl?: typeof fetch },
): Promise<CatalogEntry[]> {
  const endpoint = provider.endpoint?.trim()
  if (endpoint === undefined || endpoint.length === 0) {
    throw new Error(`Provider "${provider.id}" requires an endpoint to fetch a model catalog`)
  }
  const fetchWithCapture = createFetchWithCapture({
    source: `provider:${provider.id}`,
    ...(opts?.fetchImpl !== undefined ? { fetchImpl: opts.fetchImpl } : {}),
  })
  const response = await fetchWithCapture(joinModelsUrl(endpoint), {
    method: 'GET',
    // Keyless local endpoints (LM Studio, llama.cpp) omit auth rather than send
    // a bare `Bearer `; mirrors createOpenAICompatible's own header construction.
    // TODO: Revisit when adding other providers.
    headers: provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {},
  })
  if (!response.ok) {
    throw new Error(`Model catalog fetch failed: ${response.status}`)
  }
  const parsed = catalogSchema.parse(await response.json())
  return parsed.data.map((model) => {
    const contextWindow = readContextWindow(model)
    const toolCalling = readToolCalling(model)
    return {
      id: model.id,
      ...(contextWindow !== undefined ? { contextWindow } : {}),
      ...(toolCalling !== undefined ? { toolCalling } : {}),
      ...(isEmbeddingId(model.id) ? { embedding: true } : {}),
    }
  })
}
