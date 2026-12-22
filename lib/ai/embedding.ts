import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { embedMany, type EmbeddingModel } from 'ai'

import { abortCauseOf, linkedAbort } from '@/lib/abort'
import { registerProviderSecrets } from '@/lib/diagnostics'
import {
  EmbedderCallError,
  EmbedderCancelledError,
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
    name: 'openaiCompatible',
    apiKey: provider.apiKey,
    baseURL: requireEndpoint(provider),
    headers: { ...provider.customHeaders },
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
  // Auth is a config problem, not a transient call failure: nothing embeds until the key is
  // fixed, so it surfaces as an init error (lib/embedder/types.ts).
  if (error.reason === 'auth') return new EmbedderInitError(message, err)
  return new EmbedderCallError(message, err)
}

/**
 * Embeds `texts` at the model's native dim (prefixing and Matryoshka truncation stay the caller's;
 * `dimensions` is a server-side hint only). Texts go out in token- and row-bounded chunks, two at
 * most in flight, and the first failing chunk aborts the rest.
 */
export async function embedViaProvider(
  provider: ProviderInstanceWithStub,
  modelId: string,
  texts: string[],
  opts: EmbedViaProviderOptions = {},
): Promise<{ vectors: Float32Array[]; dim: number }> {
  registerProviderSecrets(provider)
  const model = buildEmbeddingModel(provider, modelId, opts.actionId)
  const batches = packEmbedBatches(
    texts,
    provider.embedBatchTokenLimit ?? DEFAULT_EMBED_BATCH_TOKEN_LIMIT,
    countTokens,
  )
  const { dimensions } = opts
  const providerOptions =
    dimensions != null ? { providerOptions: { openaiCompatible: { dimensions } } } : {}

  // C5: one composed signal reaches the SDK, shared by every chunk so a failure aborts the rest.
  const batch = linkedAbort(opts.abortSignal)
  const vectors = new Array<Float32Array>(texts.length)
  const run: { next: number; done: number; failure?: { error: unknown; stopped: boolean } } = {
    next: 0,
    done: 0,
  }
  // A caller's stop is a cancel, as the local runtime reports one (lib/embedder/local/cancel.ts);
  // its bounded signal's expiry aborts the same way and stays a failed call.
  const callerStopped = (): boolean =>
    opts.abortSignal?.aborted === true && abortCauseOf(opts.abortSignal) !== 'timeout'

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
          run.failure = { error, stopped: callerStopped() }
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
  if (run.failure?.stopped === true) {
    throw new EmbedderCancelledError('provider embedding cancelled', run.failure.error)
  }
  if (run.failure !== undefined) throw embedFailure(run.failure.error)
  // A caller abort with no chunk in flight leaves nothing to reject.
  if (run.done < batches.length) {
    throw callerStopped()
      ? new EmbedderCancelledError('provider embedding cancelled')
      : new EmbedderCallError('provider embedding aborted')
  }

  const dim = vectors[0]?.length ?? 0
  if (vectors.some((vector) => vector.length !== dim)) {
    throw new EmbedderCallError('provider returned embedding vectors of mismatched dimension')
  }
  return { vectors, dim }
}
