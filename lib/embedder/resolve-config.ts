import type { StorySettings } from '@/lib/db'

import {
  findInstalledModel,
  isInstalledModelReady,
  type InstalledModelInfo,
  type ReadyInstalledModel,
} from './installed'
import { EMBEDDER_INTEGRATIONS, type EmbedderIntegration } from './integrations'
import type { EmbedderConfig } from './types'

/** An install that can't load: a manifest unreadable, invalid or naming another folder
 *  (`corruptMeta`, so no file list), or a valid one naming files the folder lacks. */
export type ModelFilesMissing =
  | { reason: 'model-files-missing'; corruptMeta: true; missingFiles: readonly [] }
  | {
      reason: 'model-files-missing'
      corruptMeta: false
      missingFiles: readonly [string, ...string[]]
    }

export type EmbedderConfigFailure =
  | { ok: false; reason: 'no-model' | 'no-provider' | 'missing-local-integration' }
  | {
      ok: false
      reason: 'model-not-installed'
      /** The id looked up, as the story or app names it. */
      modelId: string
    }
  | ({ ok: false; modelId: string } & ModelFilesMissing)

export type EmbedderConfigResolution = { ok: true; config: EmbedderConfig } | EmbedderConfigFailure

export type EmbedderAppDefaults = {
  embeddingModelId: string | null
  embeddingProviderId: string | null
  defaultStorySettings: { embeddingBackend?: 'local' | 'provider' }
}

export type EmbedderResolveOpts = {
  /** The local installs to resolve against; a local model absent from it is not installed. */
  installedLocal: readonly InstalledModelInfo[]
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
 * The dim a config's vectors would be READ at, or null when only an embed could answer
 * (an untruncated provider config is native, unknown until it responds). Diverges from
 * the swap engine's `configStorageDim` on a truncating provider with unknown native dim,
 * where a staging run defers to the dim the server serves.
 */
export function embedderReadDim(config: EmbedderConfig): number | null {
  if (config.backend === 'local' || config.truncation == null) return config.dim
  return config.dim == null
    ? config.truncation.effectiveDim
    : Math.min(config.truncation.effectiveDim, config.dim)
}

// The id comes off disk, so it can name a key the map only inherits (`constructor`, `__proto__`).
function integrationRow(id: string): EmbedderIntegration | undefined {
  return Object.hasOwn(EMBEDDER_INTEGRATIONS, id) ? EMBEDDER_INTEGRATIONS[id] : undefined
}

/**
 * The config an install embeds under. A curated model's prefixes come from its integration
 * row, never a default: prefix-free vectors look valid but quietly degrade retrieval for
 * good. Any other model's come from its manifest.
 */
export function localEmbedderConfig(
  model: ReadyInstalledModel,
): { ok: true; config: LocalEmbedderConfig } | { ok: false; reason: 'missing-local-integration' } {
  const prefixes =
    model.source === 'catalog'
      ? integrationRow(model.id)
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

/** For an install `isInstalledModelReady` rejects: one that lacks no file can't be trusted
 *  either, so it reads as corrupt. */
export function modelFilesMissing(model: InstalledModelInfo): ModelFilesMissing {
  if (model.corruptMeta || model.missingFiles.length === 0) {
    return { reason: 'model-files-missing', corruptMeta: true, missingFiles: [] }
  }
  const [first, ...rest] = model.missingFiles
  return { reason: 'model-files-missing', corruptMeta: false, missingFiles: [first, ...rest] }
}

function resolveInstalledLocal(
  modelId: string,
  installedLocal: readonly InstalledModelInfo[],
): EmbedderConfigResolution {
  const installed = findInstalledModel(installedLocal, modelId)
  if (installed === undefined) return { ok: false, reason: 'model-not-installed', modelId }
  if (isInstalledModelReady(installed)) return localEmbedderConfig(installed)
  return { ok: false, modelId, ...modelFilesMissing(installed) }
}

export function resolveEmbedderConfig(
  story: Pick<
    StorySettings,
    'embeddingBackend' | 'embedding_model_id' | 'embedding_provider_id' | 'effectiveDim'
  > | null,
  app: EmbedderAppDefaults,
  opts: EmbedderResolveOpts,
): EmbedderConfigResolution {
  const backend = embedderBackendOf(story, app)
  const modelId = story !== null ? story.embedding_model_id : app.embeddingModelId
  const providerId = story !== null ? story.embedding_provider_id : app.embeddingProviderId

  if (backend === 'local') {
    if (!nonEmpty(modelId)) {
      return { ok: false, reason: 'no-model' }
    }
    return resolveInstalledLocal(modelId, opts.installedLocal)
  }

  if (!nonEmpty(providerId)) {
    return { ok: false, reason: 'no-provider' }
  }
  if (!nonEmpty(modelId)) {
    return { ok: false, reason: 'no-model' }
  }
  // null = unknown until first embed; the facade skips the dim check for it.
  const dim = opts.providerDim ?? null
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
          ? { effectiveDim, serverSide: opts.matryoshkaSupported ?? false }
          : null,
    },
  }
}
