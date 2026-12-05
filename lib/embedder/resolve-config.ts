import type { StorySettings } from '@/lib/db'

import { localModelDim } from './catalog'
import {
  findInstalledModel,
  isInstalledModelReady,
  type InstalledModelInfo,
  type ReadyInstalledModel,
} from './installed'
import { EMBEDDER_INTEGRATIONS } from './integrations'
import type { EmbedderConfig } from './types'

export type EmbedderConfigFailure =
  | {
      ok: false
      reason:
        | 'no-model'
        | 'no-provider'
        | 'model-not-installed'
        | 'missing-local-integration'
        | 'unknown-local-model'
    }
  | { ok: false; reason: 'model-files-missing'; missingFiles: string[]; corruptMeta: boolean }

export type EmbedderConfigResolution = { ok: true; config: EmbedderConfig } | EmbedderConfigFailure

export type EmbedderAppDefaults = {
  embeddingModelId: string | null
  embeddingProviderId: string | null
  defaultStorySettings: { embeddingBackend?: 'local' | 'provider' }
}

export type EmbedderResolveOpts = {
  /** The local models on disk. Without it the local arm reads the catalog alone. */
  installedLocal?: readonly InstalledModelInfo[]
  providerDim?: number
  matryoshkaSupported?: boolean
}

type LocalEmbedderConfig = Extract<EmbedderConfig, { backend: 'local' }>

// Trims before testing: the settings card already stores a blank provider model
// id as null, but this resolver is the gate every embed passes through, so it
// rejects whitespace itself rather than trusting that one caller.
function nonEmpty(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/** The backend a resolve takes: the story's own, else the app default's, local when unset. */
export function embedderBackendOf(
  story: Pick<StorySettings, 'embeddingBackend'> | null,
  app: EmbedderAppDefaults,
): 'local' | 'provider' {
  return story !== null
    ? story.embeddingBackend
    : (app.defaultStorySettings.embeddingBackend ?? 'local')
}

/**
 * The dim a config's vectors would be READ at, or null when only an embed could
 * answer. A local config's dim is its install's; a provider config truncating to
 * the story's locked `effectiveDim` is read at that dim, and an untruncated
 * provider config is native — unknowable until it responds. Diverges from the
 * swap engine's `configStorageDim` on the truncating-provider-with-unknown-native
 * cell, where a staging run defers to the dim the server actually serves.
 */
export function embedderReadDim(config: EmbedderConfig): number | null {
  if (config.backend === 'local' || config.truncation == null) return config.dim
  return config.dim == null
    ? config.truncation.effectiveDim
    : Math.min(config.truncation.effectiveDim, config.dim)
}

/**
 * The config an install embeds under. A curated model's prefixes are its integration
 * row's, never a default: embedded prefix-free, a prefix-sensitive model's vectors look
 * valid and quietly degrade retrieval for good. Any other model's are its manifest's.
 */
export function localEmbedderConfig(
  model: ReadyInstalledModel,
): { ok: true; config: LocalEmbedderConfig } | { ok: false; reason: 'missing-local-integration' } {
  const prefixes =
    model.source === 'catalog'
      ? EMBEDDER_INTEGRATIONS[model.id]
      : { documentPrefix: model.documentPrefix ?? '', queryPrefix: model.queryPrefix ?? '' }
  if (prefixes === undefined) return { ok: false, reason: 'missing-local-integration' }
  return {
    ok: true,
    config: {
      backend: 'local',
      modelId: model.id,
      dim: model.dim,
      documentPrefix: prefixes.documentPrefix,
      queryPrefix: prefixes.queryPrefix,
    },
  }
}

// No listing: the catalog alone answers, blind to what is on disk.
function catalogOnlyLocalConfig(modelId: string): EmbedderConfigResolution {
  const dim = localModelDim(modelId)
  if (dim === undefined) return { ok: false, reason: 'unknown-local-model' }
  const integration = EMBEDDER_INTEGRATIONS[modelId]
  if (integration === undefined) return { ok: false, reason: 'missing-local-integration' }
  return {
    ok: true,
    config: {
      backend: 'local',
      modelId,
      dim,
      documentPrefix: integration.documentPrefix,
      queryPrefix: integration.queryPrefix,
    },
  }
}

function resolveInstalledLocal(
  modelId: string,
  installedLocal: readonly InstalledModelInfo[],
): EmbedderConfigResolution {
  const installed = findInstalledModel(installedLocal, modelId)
  if (installed === undefined) return { ok: false, reason: 'model-not-installed' }
  if (isInstalledModelReady(installed)) return localEmbedderConfig(installed)
  return {
    ok: false,
    reason: 'model-files-missing',
    missingFiles: [...installed.missingFiles],
    corruptMeta: installed.corruptMeta,
  }
}

export function resolveEmbedderConfig(
  story: Pick<
    StorySettings,
    'embeddingBackend' | 'embedding_model_id' | 'embedding_provider_id' | 'effectiveDim'
  > | null,
  app: EmbedderAppDefaults,
  opts?: EmbedderResolveOpts,
): EmbedderConfigResolution {
  const backend = embedderBackendOf(story, app)
  const modelId = story !== null ? story.embedding_model_id : app.embeddingModelId
  const providerId = story !== null ? story.embedding_provider_id : app.embeddingProviderId

  if (backend === 'local') {
    if (!nonEmpty(modelId)) {
      return { ok: false, reason: 'no-model' }
    }
    return opts?.installedLocal === undefined
      ? catalogOnlyLocalConfig(modelId)
      : resolveInstalledLocal(modelId, opts.installedLocal)
  }

  if (!nonEmpty(providerId)) {
    return { ok: false, reason: 'no-provider' }
  }
  if (!nonEmpty(modelId)) {
    return { ok: false, reason: 'no-model' }
  }
  // null = unknown until first embed; the facade skips the dim check for it.
  const dim = opts?.providerDim ?? null
  const effectiveDim = story?.effectiveDim ?? null
  return {
    ok: true,
    config: {
      backend: 'provider',
      providerId,
      modelId,
      dim,
      truncation:
        effectiveDim != null
          ? { effectiveDim, serverSide: opts?.matryoshkaSupported ?? false }
          : null,
    },
  }
}
