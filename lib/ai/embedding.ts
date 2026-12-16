import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { embedMany, type EmbeddingModel } from 'ai'

import { linkedAbort } from '@/lib/abort'
import {
  EmbedderCallError,
  EmbedderInitError,
  providerHasEmbeddingEndpoint,
  providerTypeSupportsEmbedding,
} from '@/lib/embedder'
import { countTokens } from '@/lib/tokens'

import { classifyProviderError } from './transport/classify-provider-error'
import { createFetchWithCapture } from './transport/fetch'
import { type ProviderInstanceWithStub } from './types'

/** Estimated `o200k_base` tokens per request when the provider sets no `embedBatchTokenLimit`. */
export const DEFAULT_EMBED_BATCH_TOKEN_LIMIT = 64_000
export const MAX_EMBED_BATCH_ROWS = 96
export const MAX_PARALLEL_EMBED_BATCHES = 2

export type EmbedViaProviderOptions = {
  /** Stamped on every captured request; absent outside a run. */
  actionId?: string
  /** The server-side Matryoshka hint; client-side truncation runs regardless. */
  dimensions?: number
  abortSignal?: AbortSignal
}

function requireEndpoint(provider: ProviderInstanceWithStub): string {
  if (!providerHasEmbeddingEndpoint(provider)) {
    throw new EmbedderInitError(
      `Provider "${provider.id}" (openai-compatible) requires an endpoint`,
    )
  }
  return provider.endpoint.trim()
}

function buildEmbeddingModel(
  provider: ProviderInstanceWithStub,
  modelId: string,
  actionId?: string,
): EmbeddingModel {
  // Same predicate the embedder gate consults, so a provider that passes the
  // gate can always be constructed here.
  if (!providerTypeSupportsEmbedding(provider.type)) {
    throw new EmbedderInitError(
      `Provider type "${provider.type}" does not support an embedding endpoint`,
    )
  }

  const fetchImpl = createFetchWithCapture({
    source: `provider:${provider.id}`,
    ...(actionId !== undefined ? { actionId } : {}),
  })

  const openaiCompatible = createOpenAICompatible({
    name: provider.displayName,
    apiKey: provider.apiKey,
    baseURL: requireEndpoint(provider),
    fetch: fetchImpl,
  })
  return openaiCompatible.embeddingModel(modelId)
}

/**
 * Index groups in input order, each at most MAX_EMBED_BATCH_ROWS texts and `tokenLimit` tokens;
 * a text over the limit goes alone.
 */
export function packEmbedBatches(
  texts: readonly string[],
  tokenLimit: number,
  count: (text: string) => number,
): number[][] {
  // One text goes out alone whatever its size, so counting it buys nothing.
  if (texts.length === 1) return [[0]]
  const batches: number[][] = []
  let batch: number[] = []
  let batchTokens = 0
  texts.forEach((text, index) => {
    const tokens = count(text)
    const full =
      batch.length === MAX_EMBED_BATCH_ROWS ||
      (batch.length > 0 && batchTokens + tokens > tokenLimit)
    if (full) {
      batches.push(batch)
      batch = []
      batchTokens = 0
    }
    batch.push(index)
    batchTokens += tokens
  })
  if (batch.length > 0) batches.push(batch)
  return batches
}

function embedFailure(err: unknown): EmbedderInitError | EmbedderCallError {
  const { error } = classifyProviderError(err)
  const message = error.detail ?? error.reason
  // Auth failure is a config problem, not a transient call failure — the
  // session can't embed at all until the key is fixed, so it surfaces at
  // Test Embedder like any other init error (see lib/embedder/types.ts).
  if (error.reason === 'auth') return new EmbedderInitError(message, err)
  return new EmbedderCallError(message, err)
}

/**
 * Embed `texts` through `provider`'s configured embedding endpoint. Returns
 * raw vectors at the model's native dim — prefixing and Matryoshka
 * truncation are still the caller's job, not this transport. `dimensions` is
 * only a server-side hint (sent as `providerOptions.openaiCompatible.dimensions`
 * when the model honors OpenAI's Matryoshka `dimensions` param); client-side
 * truncation runs regardless, so correctness never depends on the server
 * honoring it.
 */
export async function embedViaProvider(
  provider: ProviderInstanceWithStub,
  modelId: string,
  texts: string[],
  opts: EmbedViaProviderOptions = {},
): Promise<{ vectors: Float32Array[]; dim: number }> {
  const model = buildEmbeddingModel(provider, modelId, opts.actionId)
  const batches = packEmbedBatches(
    texts,
    provider.embedBatchTokenLimit ?? DEFAULT_EMBED_BATCH_TOKEN_LIMIT,
    countTokens,
  )
  const { dimensions } = opts
  // Literal key, not the provider's display name: the SDK resolves its
  // lookup as `provider.split('.')[0].trim()` over `<displayName>.embedding`,
  // so any display name carrying a dot or padding (`api.openai.com`) would
  // silently drop the option. `openaiCompatible` is checked unconditionally.
  const providerOptions =
    dimensions != null ? { providerOptions: { openaiCompatible: { dimensions } } } : {}

  // C5: one signal per SDK call, composed here; React Native has no AbortSignal.any.
  const batch = linkedAbort(opts.abortSignal)
  const vectors = new Array<Float32Array>(texts.length)
  const run: { next: number; done: number; failure?: { error: unknown } } = { next: 0, done: 0 }

  const runChunks = async (): Promise<void> => {
    while (run.failure === undefined && !batch.signal.aborted && run.next < batches.length) {
      const indices = batches[run.next]
      run.next += 1
      try {
        const { embeddings } = await embedMany({
          model,
          values: indices.map((index) => texts[index]),
          maxParallelCalls: 1,
          abortSignal: batch.signal,
          ...providerOptions,
        })
        embeddings.forEach((values, j) => {
          vectors[indices[j]] = new Float32Array(values)
        })
        run.done += 1
      } catch (error) {
        // The first failure is the call's; the siblings it aborts reject after it, unread.
        if (run.failure === undefined) {
          run.failure = { error }
          batch.abort()
        }
        return
      }
    }
  }

  try {
    await Promise.all(
      Array.from({ length: Math.min(MAX_PARALLEL_EMBED_BATCHES, batches.length) }, runChunks),
    )
  } finally {
    batch.dispose()
  }
  if (run.failure !== undefined) throw embedFailure(run.failure.error)
  // A caller abort with no chunk in flight leaves nothing to reject.
  if (run.done < batches.length) throw new EmbedderCallError('provider embedding aborted')

  const dim = vectors[0]?.length ?? 0
  if (vectors.some((vector) => vector.length !== dim)) {
    throw new EmbedderCallError('provider returned embedding vectors of mismatched dimension')
  }
  return { vectors, dim }
}
