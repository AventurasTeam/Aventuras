import { eq } from 'drizzle-orm'

import { APP_SETTINGS_SINGLETON_ID, appSettings } from '@/lib/db'
import { testEmbedder } from '@/lib/embedder'
import { appSettingsStore, rehydrateAppSettings } from '@/lib/stores'

import { jsonMergeObject } from './json-write'
import { recordProviderEmbeddingDim } from './providers'
import type { DbCtx } from '../types'

export type ProviderEmbeddingDimInput = { providerId: string; modelId: string }
export type ProviderEmbeddingDimResult =
  | Awaited<ReturnType<typeof testEmbedder>>
  | { ok: false; kind: 'endpoint-changed'; message: string }
  | { ok: false; kind: 'not-listed'; message: string }
export type RunEmbedderProbe = typeof testEmbedder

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

  const result = await runTest(
    {
      backend: 'provider',
      providerId: input.providerId,
      modelId: input.modelId,
      dim: null,
      truncation: null,
    },
    provider,
  )
  if (!result.ok) return result
  const stored = await recordProviderEmbeddingDim(
    {
      providerId: input.providerId,
      modelId: input.modelId,
      embeddingDim: result.dim,
      endpoint: provider.endpoint,
    },
    ctx,
  )
  // A refusal is no stored dimension, so it can't read as `ok` to the caller.
  if (stored === 'endpoint-changed') {
    return {
      ok: false,
      kind: 'endpoint-changed',
      message: 'The provider endpoint changed while probing',
    }
  }
  if (stored === 'not-listed') {
    return {
      ok: false,
      kind: 'not-listed',
      message: 'A model fetch has landed, and the model is neither cached nor a custom id',
    }
  }
  return result
}

export async function ensureProviderEmbeddingDim(
  input: ProviderEmbeddingDimInput,
  ctx: DbCtx,
  runTest: RunEmbedderProbe = testEmbedder,
): Promise<ProviderEmbeddingDimResult> {
  const cached = appSettingsStore
    .getAppSettings()
    .providers.find((provider) => provider.id === input.providerId)
    ?.cachedModels?.find((model) => model.id === input.modelId)?.capabilities?.embeddingDim
  if (cached != null) return { ok: true, dim: cached, ms: 0 }

  const key = `${input.providerId}:${input.modelId}`
  const active = pendingDimensionProbes.get(key)
  if (active != null) return active

  const probe = probeProviderEmbeddingDim(input, ctx, runTest).finally(() => {
    pendingDimensionProbes.delete(key)
  })
  pendingDimensionProbes.set(key, probe)
  return probe
}
