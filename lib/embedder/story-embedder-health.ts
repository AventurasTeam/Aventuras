import type { ProviderInstance, StorySettings } from '@/lib/db'
import { t } from '@/lib/i18n'

import { getCatalogEntry, type CatalogModelEntry } from './catalog'
import type { InstalledModelInfo } from './installed'
import { providerEmbeddingBlock } from './provider-support'
import {
  resolveEmbedderConfig,
  type EmbedderAppDefaults,
  type EmbedderConfigFailure,
} from './resolve-config'

export type StoryEmbedderSettings = Pick<
  StorySettings,
  'embeddingBackend' | 'embedding_model_id' | 'embedding_provider_id' | 'effectiveDim'
>

/** Canon's reasons a story can't embed (story-settings.md → Embedder), bar model-files-missing. */
export type StoryEmbedderBrokenReason =
  | 'no-model'
  | 'no-provider'
  | 'model-not-installed'
  | 'missing-local-integration'
  | 'provider-missing'
  | 'provider-cannot-embed'
  | 'provider-missing-endpoint'

export type StoryEmbedderHealth =
  | { kind: 'loading' }
  | { kind: 'healthy' }
  | { kind: 'broken'; reason: StoryEmbedderBrokenReason }
  | {
      kind: 'broken'
      reason: 'model-files-missing'
      missingFiles: readonly string[]
      corruptMeta: boolean
    }

export type StoryEmbedderBrokenHealth = Extract<StoryEmbedderHealth, { kind: 'broken' }>

type ProviderFields = Pick<ProviderInstance, 'id' | 'type' | 'endpoint'>

// A story's own settings are always passed, so the resolver never falls back to these.
const UNUSED_APP_DEFAULTS: EmbedderAppDefaults = {
  embeddingModelId: null,
  embeddingProviderId: null,
  defaultStorySettings: {},
}

const isBlank = (value: string | undefined): boolean => value === undefined || value.trim() === ''

/**
 * Whether the story can embed now. Local stays `loading` with no ready listing (in flight or
 * failed), never reading as not installed; a blank id needs no listing.
 */
export function resolveStoryEmbedderHealth(
  settings: StoryEmbedderSettings,
  installed: readonly InstalledModelInfo[] | null,
  providers: readonly ProviderFields[],
): StoryEmbedderHealth {
  if (settings.embeddingBackend === 'local') {
    if (isBlank(settings.embedding_model_id)) return { kind: 'broken', reason: 'no-model' }
    if (installed === null) return { kind: 'loading' }
  }
  const resolved = resolveEmbedderConfig(settings, UNUSED_APP_DEFAULTS, {
    installedLocal: installed ?? [],
  })
  if (!resolved.ok) return brokenHealthOf(resolved)
  if (resolved.config.backend === 'local') return { kind: 'healthy' }
  const { providerId } = resolved.config
  const provider = providers.find((candidate) => candidate.id === providerId)
  if (provider === undefined) return { kind: 'broken', reason: 'provider-missing' }
  const block = providerEmbeddingBlock(provider)
  return block === null ? { kind: 'healthy' } : { kind: 'broken', reason: block }
}

export function brokenHealthOf(failure: EmbedderConfigFailure): StoryEmbedderBrokenHealth {
  return failure.reason === 'model-files-missing'
    ? {
        kind: 'broken',
        reason: 'model-files-missing',
        missingFiles: failure.missingFiles,
        corruptMeta: failure.corruptMeta,
      }
    : { kind: 'broken', reason: failure.reason }
}

/** A local catalog model's display name; any other id raw, a provider's catalog-id copy too. */
export function storyEmbedderModelLabel(
  settings: Pick<StorySettings, 'embeddingBackend' | 'embedding_model_id'>,
  catalogEntryFor: (modelId: string) => CatalogModelEntry | undefined = getCatalogEntry,
): string | null {
  const id = settings.embedding_model_id
  if (isBlank(id)) return null
  if (settings.embeddingBackend !== 'local') return id
  return catalogEntryFor(id)?.displayName ?? id
}

const REASON_KEY = {
  'no-model': 'noModel',
  'no-provider': 'providerUnconfigured',
  'model-not-installed': 'modelNotInstalled',
  'missing-local-integration': 'missingIntegration',
  'provider-missing': 'providerMissing',
  'provider-cannot-embed': 'providerCannotEmbed',
  'provider-missing-endpoint': 'providerMissingEndpoint',
} as const satisfies Record<StoryEmbedderBrokenReason, string>

export type StoryEmbedderReasonOpts = {
  /** Healthy stale rows read as awaiting the switch, not the next turn. */
  switchPending: boolean
  /** The installed listing failed; read only while health is `loading`. */
  listingFailed: boolean
}

/**
 * A story's reason line: healthy stale rows await the next turn or switch; loading has none,
 * unless the listing failed, which is never read as "not installed".
 */
export function storyEmbedderReasonText(
  health: StoryEmbedderHealth,
  opts: StoryEmbedderReasonOpts,
): string | null {
  if (health.kind === 'loading') {
    return opts.listingFailed ? t('storySettings:memory.reason.listingFailed') : null
  }
  if (health.kind === 'healthy') {
    return opts.switchPending
      ? t('storySettings:memory.reason.pendingSwitch')
      : t('storySettings:memory.reason.pendingNextTurn')
  }
  return storyEmbedderBrokenText(health)
}

export function storyEmbedderBrokenText(health: StoryEmbedderBrokenHealth): string {
  if (health.reason === 'model-files-missing') {
    return health.corruptMeta
      ? t('storySettings:memory.reason.damaged')
      : t('storySettings:memory.reason.filesMissing', { files: health.missingFiles.join(', ') })
  }
  return t(`storySettings:memory.reason.${REASON_KEY[health.reason]}`)
}
