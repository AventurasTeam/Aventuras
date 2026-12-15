import { resolveModelCapabilities } from '@/lib/ai'
import type { ProviderInstance } from '@/lib/db'
import {
  findInstalledModel,
  getCatalogEntry,
  resolveExecutionProvider,
  storyEmbedderModelLabel,
  type CatalogModelEntry,
  type EmbedderPlatformKey,
  type InstalledModelInfo,
  type StoryEmbedderSettings,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'

export type EmbedderIdentity =
  | {
      /** Display name or a muted placeholder. */
      name: string
      nameMuted: boolean
      /** Monospace raw id; null when blank, or a local catalog model whose display name equals it. */
      rawId: string | null
    }
  | {
      /** No name: the raw id shows alone. */
      name: null
      nameMuted: false
      rawId: string
    }

export type StoryEmbedderDisplay = { identity: EmbedderIdentity; modelLabel: string | null } & (
  | {
      backend: 'local'
      /**
       * e.g. `cpu (catalog default)`; null on a blank id, a listing not yet landed, an unknown
       * platform, or a non-catalog model that isn't installed.
       */
      executionProvider: string | null
      effectiveDim: null
    }
  | {
      backend: 'provider'
      executionProvider: null
      /** e.g. `512 dim (truncated from 1536 dim, Matryoshka)`; null when the row is absent. */
      effectiveDim: string | null
    }
)

const isBlank = (value: string | undefined): boolean => value === undefined || value.trim() === ''

const muted = (name: string, rawId: string | null): EmbedderIdentity => ({
  name,
  nameMuted: true,
  rawId,
})

/** Story Settings · Memory's embedder fields, pure: the listing and platform key are passed in. */
export function resolveStoryEmbedderDisplay(
  settings: StoryEmbedderSettings,
  installed: readonly InstalledModelInfo[] | null,
  providers: readonly ProviderInstance[],
  platformKey: EmbedderPlatformKey | null,
  catalogEntryFor: (modelId: string) => CatalogModelEntry | undefined = getCatalogEntry,
): StoryEmbedderDisplay {
  const modelId = settings.embedding_model_id
  const local = settings.embeddingBackend === 'local'
  const entry = local && !isBlank(modelId) ? catalogEntryFor(modelId) : undefined
  const shared = {
    identity: identityOf(settings, providers, entry),
    modelLabel: storyEmbedderModelLabel(settings, catalogEntryFor),
  }
  if (!local) {
    return {
      ...shared,
      backend: 'provider',
      executionProvider: null,
      effectiveDim: effectiveDimOf(settings, providers),
    }
  }
  return {
    ...shared,
    backend: 'local',
    executionProvider: executionProviderOf(modelId, installed, platformKey, entry),
    effectiveDim: null,
  }
}

function identityOf(
  settings: StoryEmbedderSettings,
  providers: readonly ProviderInstance[],
  entry: CatalogModelEntry | undefined,
): EmbedderIdentity {
  const modelId = settings.embedding_model_id
  if (isBlank(modelId)) return muted(t('storySettings:memory.identity.noModel'), null)
  if (settings.embeddingBackend === 'local') {
    if (entry === undefined) return { name: null, nameMuted: false, rawId: modelId }
    const name = entry.displayName
    return { name, nameMuted: false, rawId: name === modelId ? null : modelId }
  }
  const providerId = settings.embedding_provider_id
  if (isBlank(providerId)) return muted(t('storySettings:memory.identity.noProvider'), modelId)
  const provider = providers.find((candidate) => candidate.id === providerId)
  if (provider === undefined) {
    return muted(t('storySettings:memory.identity.removedProvider'), modelId)
  }
  return { name: provider.displayName, nameMuted: false, rawId: modelId }
}

function executionProviderOf(
  modelId: string,
  installed: readonly InstalledModelInfo[] | null,
  platformKey: EmbedderPlatformKey | null,
  entry: CatalogModelEntry | undefined,
): string | null {
  if (isBlank(modelId) || installed === null || platformKey === null) return null
  const install = findInstalledModel(installed, modelId)
  if (entry === undefined && install === undefined) return null
  const { ep, source } = resolveExecutionProvider(install?.runtimeEp, entry, platformKey)
  switch (source) {
    case 'catalog':
      return t('storySettings:memory.ep.catalogDefault', { ep })
    case 'default':
      return t('storySettings:memory.ep.default', { ep })
    case 'user':
      return entry === undefined
        ? t('storySettings:memory.ep.setByYou', { ep })
        : t('storySettings:memory.ep.override', { ep })
  }
}

function effectiveDimOf(
  settings: StoryEmbedderSettings,
  providers: readonly ProviderInstance[],
): string | null {
  const dim = settings.effectiveDim
  if (dim === undefined) return null
  const native = resolveModelCapabilities(
    settings.embedding_provider_id ?? '',
    settings.embedding_model_id,
    providers,
  )?.embeddingDim
  return native !== undefined && native > dim
    ? t('storySettings:memory.effectiveDim.truncated', { dim, native })
    : t('storySettings:memory.effectiveDim.plain', { dim })
}
