import { storyEmbeddingTarget, type StorySettings } from '@/lib/db'
import { embedderReadDim, type EmbedderConfig, type EmbedderConfigResolution } from '@/lib/embedder'
import {
  embeddingProviderFor,
  resolveStorySwapConfigLive,
  storyVectorDims,
} from '@/lib/embedder-swap'

import { runTimeEmbeddingProbe } from './run-time-embedding-probe'
import type { PhaseFailure } from '../types'

type EmbedderFailure = {
  status: 'failed'
  error: Extract<PhaseFailure['error'], { kind: 'embedder' }>
}

// One bound for a blocking embed: per-turn retrieval's and the close's range embed.
export const EMBED_TIMEOUT_MS = 300_000

// No usable embedder (unconfigured, or its dim probe failed): one tier, one envelope.
export function embedderInitFailure(detail: string): EmbedderFailure {
  return { status: 'failed', error: { kind: 'embedder', reason: 'init', detail, staleCount: null } }
}

export const EMBED_TIMED_OUT_DETAIL = `embed timed out after ${EMBED_TIMEOUT_MS}ms`

/** The bound expired: an embedder that can't answer within it fails the run as a call. */
export function embedTimeoutFailure(): EmbedderFailure {
  return {
    status: 'failed',
    error: { kind: 'embedder', reason: 'call', detail: EMBED_TIMED_OUT_DETAIL, staleCount: null },
  }
}

export type SettledResolve<T> =
  | { status: 'aborted' }
  | { status: 'settled'; value: T; expired: boolean }

/**
 * `resolve`'s value and whether the bound had expired when it settled, or `aborted` once `outer`
 * is cancelled: a cancel outranks whatever the resolve raised or returned. Any other throw passes
 * through as it was.
 */
export async function settleResolve<T>(
  resolve: () => Promise<T>,
  outer: AbortSignal,
  bounded: { expired: () => boolean },
): Promise<SettledResolve<T>> {
  let value: T
  try {
    value = await resolve()
  } catch (error) {
    if (outer.aborted) return { status: 'aborted' }
    throw error
  }
  if (outer.aborted) return { status: 'aborted' }
  // Read before any other await: the listing and the stored-dims read run on past an expiry.
  return { status: 'settled', value, expired: bounded.expired() }
}

/**
 * The story's embedder and the dim it reads at, or the init failure that ends the run. A provider
 * model with no known dim is probed once under `signal`, attributed to the run's `actionId`. A
 * failed read of the installed models rejects: it says nothing about whether the model is there.
 */
export async function resolveStoryEmbedder(
  storyId: string,
  settings: StorySettings,
  signal: AbortSignal,
  actionId: string,
  vectorDims: (storyId: string, modelId: string) => Promise<number[]> = storyVectorDims,
): Promise<{ config: EmbedderConfig; dim: number } | EmbedderFailure> {
  const target = storyEmbeddingTarget(settings)
  const resolution: EmbedderConfigResolution =
    target != null
      ? await resolveStorySwapConfigLive(storyId, target)
      : { ok: false, reason: 'no-provider' }
  if (!resolution.ok) return embedderInitFailure(`embedder not configured: ${resolution.reason}`)
  const { config } = resolution
  if (config.backend === 'local') return { config, dim: config.dim }
  const resolved = await resolveProviderDim(config, signal, actionId)
  if ('status' in resolved) return resolved
  // A provider can come to serve its model at another dim (a cleared cache re-probed onto a new
  // upstream). That family holds none of the story's vectors and nothing flags them stale.
  const stored = await vectorDims(storyId, config.modelId)
  if (stored.length > 0 && !stored.includes(resolved.dim)) {
    return embedderInitFailure(
      `the story's vectors for ${config.modelId} are stored at dim ${stored.join('/')}, but its provider serves dim ${resolved.dim}; re-index the story`,
    )
  }
  return resolved
}

async function resolveProviderDim(
  config: Extract<EmbedderConfig, { backend: 'provider' }>,
  signal: AbortSignal,
  actionId: string,
): Promise<{ config: EmbedderConfig; dim: number } | EmbedderFailure> {
  const readDim = embedderReadDim(config)
  if (readDim !== null) return { config, dim: readDim }

  // Untruncated with no known dim: guessing would KNN the wrong vec0 dim family, which vec0
  // rejects with an opaque error rather than an empty result.
  const provider = embeddingProviderFor(config)
  if (provider === undefined) {
    return embedderInitFailure(`embedder not configured: provider ${config.providerId} not found`)
  }
  const probed = await runTimeEmbeddingProbe()(provider, config.modelId, signal, actionId)
  if (!probed.ok) {
    return embedderInitFailure(
      `embedder dim probe failed for model ${config.modelId}: ${probed.message}`,
    )
  }
  // The probed dim, not null: the embed then rejects vectors an endpoint changed meanwhile serves
  // at another dim, before they reach vec0.
  return { config: { ...config, dim: probed.dim }, dim: probed.dim }
}
