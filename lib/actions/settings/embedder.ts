import { eq } from 'drizzle-orm'

import { boundedSignal } from '@/lib/abort'
import {
  normalizeEndpoint,
  resolveModelCapabilities,
  type ProviderInstanceWithStub,
} from '@/lib/ai'
import { APP_SETTINGS_SINGLETON_ID, appSettings } from '@/lib/db'
import { testEmbedder, type EmbedderTestResult } from '@/lib/embedder'
import { appSettingsStore, rehydrateAppSettings } from '@/lib/stores'

import type { GuardedWriteResult } from './catalog-store'
import { AppSettingsStaleReferenceError } from './errors'
import { jsonMergeObject } from './json-write'
import { recordProviderEmbeddingDim } from './providers'
import type { DbCtx } from '../types'

/** Matches C1's catalog bound. */
export const EMBEDDING_PROBE_TIMEOUT_MS = 30_000

export type ProviderEmbeddingDimInput = { providerId: string; modelId: string }
export type ProviderEmbeddingDimResult =
  | EmbedderTestResult
  | { ok: false; kind: 'endpoint-changed'; message: string }
export type RunEmbedderProbe = typeof testEmbedder

const PROVIDER_REMOVED: ProviderEmbeddingDimResult = {
  ok: false,
  kind: 'init',
  message: 'The provider was removed while probing',
}
const PROVIDER_CHANGED: ProviderEmbeddingDimResult = {
  ok: false,
  kind: 'endpoint-changed',
  message: 'The provider changed while probing',
}

const pendingDimensionProbes = new Map<string, Promise<ProviderEmbeddingDimResult>>()

export async function setEmbedderDefaults(
  input: { backend: 'local' | 'provider'; modelId: string | null; providerId: string | null },
  ctx: DbCtx,
): Promise<void> {
  await ctx.runInTransaction([
    ctx.db
      .update(appSettings)
      .set({
        embeddingModelId: input.modelId,
        embeddingProviderId: input.backend === 'provider' ? input.providerId : null,
        defaultStorySettings: jsonMergeObject(appSettings.defaultStorySettings, {
          embeddingBackend: input.backend,
        }),
      })
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
      .toSQL(),
  ])

  const result = await rehydrateAppSettings(ctx.db)
  if (result.status !== 'ok') {
    throw new Error(`Failed to rehydrate app settings: ${result.error}`)
  }
}

/** C7's value form: native, untruncated, writes nothing. */
export async function probeEmbeddingDimForProvider(
  provider: ProviderInstanceWithStub,
  modelId: string,
  opts: { signal?: AbortSignal; runTest?: RunEmbedderProbe } = {},
): Promise<EmbedderTestResult> {
  const runTest = opts.runTest ?? testEmbedder
  const result = await runTest(
    { backend: 'provider', providerId: provider.id, modelId, dim: null, truncation: null },
    provider,
    opts.signal,
  )
  if (result.ok && !(Number.isInteger(result.dim) && result.dim > 0)) {
    return {
      ok: false,
      kind: 'call',
      message: `The provider answered an embedding dimension of ${result.dim}`,
    }
  }
  return result
}

/**
 * Probes the stored provider under `EMBEDDING_PROBE_TIMEOUT_MS` and records the dimension against
 * the endpoint it probed. A provider removed or changed meanwhile is a failure to show, never a
 * rejection; `AppSettingsStaleStoreError` propagates, since the dimension landed.
 */
export async function probeProviderEmbeddingDim(
  input: ProviderEmbeddingDimInput,
  ctx: DbCtx,
  runTest: RunEmbedderProbe = testEmbedder,
): Promise<ProviderEmbeddingDimResult> {
  const provider = appSettingsStore
    .getAppSettings()
    .providers.find((candidate) => candidate.id === input.providerId)
  if (provider == null) {
    return { ok: false, kind: 'init', message: `Provider ${input.providerId} is not configured` }
  }

  const bounded = boundedSignal(undefined, EMBEDDING_PROBE_TIMEOUT_MS)
  let result: EmbedderTestResult
  try {
    result = await probeEmbeddingDimForProvider(provider, input.modelId, {
      signal: bounded.signal,
      runTest,
    })
  } finally {
    bounded.dispose()
  }
  if (!result.ok) {
    return bounded.expired()
      ? {
          ok: false,
          kind: 'call',
          message: `The probe timed out after ${EMBEDDING_PROBE_TIMEOUT_MS / 1000} seconds`,
        }
      : result
  }

  let stored: GuardedWriteResult
  try {
    stored = await recordProviderEmbeddingDim(
      {
        providerId: provider.id,
        modelId: input.modelId,
        embeddingDim: result.dim,
        endpoint: provider.endpoint,
      },
      ctx,
    )
  } catch (error) {
    if (error instanceof AppSettingsStaleReferenceError) return PROVIDER_REMOVED
    throw error
  }
  if (stored === 'landed') return result
  // The writer reports a provider gone after its pre-check as endpoint-changed, and its re-read
  // has dropped it from the store by then.
  const held = appSettingsStore
    .getAppSettings()
    .providers.some((candidate) => candidate.id === provider.id)
  return held ? PROVIDER_CHANGED : PROVIDER_REMOVED
}

/**
 * The cached dimension, read through the override merge, else one probe per provider, model and
 * normalized endpoint, so a pick made right after an endpoint save never joins the old one's probe.
 */
export async function ensureProviderEmbeddingDim(
  input: ProviderEmbeddingDimInput,
  ctx: DbCtx,
  runTest: RunEmbedderProbe = testEmbedder,
): Promise<ProviderEmbeddingDimResult> {
  const { providers } = appSettingsStore.getAppSettings()
  const cached = resolveModelCapabilities(input.providerId, input.modelId, providers)?.embeddingDim
  if (cached != null) return { ok: true, dim: cached, ms: 0 }

  const endpoint = providers.find((provider) => provider.id === input.providerId)?.endpoint
  // A tuple, not a joined string: model ids and endpoints both hold ':'.
  const key = JSON.stringify([input.providerId, input.modelId, normalizeEndpoint(endpoint)])
  const active = pendingDimensionProbes.get(key)
  if (active != null) return active

  const probe = probeProviderEmbeddingDim(input, ctx, runTest).finally(() => {
    pendingDimensionProbes.delete(key)
  })
  pendingDimensionProbes.set(key, probe)
  return probe
}
