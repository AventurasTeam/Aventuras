import type { StorySettings } from '@/lib/db'
import {
  providerEmbeddingBlock,
  resolveEmbedderConfigLive,
  type EmbedderConfigFailure,
  type InstalledModelInfo,
  type ModelFilesMissing,
  type ProviderEmbeddingBlock,
} from '@/lib/embedder'
import { appSettingsStore } from '@/lib/stores'

import { appEmbedderDefaults, markerTarget } from './app-deps'

export type SwapPreflight =
  | { status: 'resolvable' }
  | {
      status: 'unresolvable'
      reason:
        | Exclude<EmbedderConfigFailure['reason'], 'model-files-missing'>
        | ProviderEmbeddingBlock
    }
  | ({ status: 'unresolvable' } & ModelFilesMissing)

const RESOLVABLE: SwapPreflight = { status: 'resolvable' }

/**
 * Whether a stored swap marker still names a target Resume could reach (retrieval.md → Model swap
 * UX). Takes settings explicitly (stories store isn't loaded at boot); rejects when the installed
 * listing does, which is no verdict on the target.
 */
export async function checkSwapTarget(
  settings: StorySettings,
  listInstalled?: () => Promise<InstalledModelInfo[]>,
): Promise<SwapPreflight> {
  if (settings.embedding_swap_target == null) return RESOLVABLE
  const target = markerTarget(settings)
  if (target == null) return { status: 'unresolvable', reason: 'no-provider' }
  const app = appSettingsStore.getAppSettings()
  if (target.backend === 'provider') {
    const block = providerEmbeddingBlock(app.providers.find((p) => p.id === target.providerId))
    return block == null ? RESOLVABLE : { status: 'unresolvable', reason: block }
  }
  const resolution = await resolveEmbedderConfigLive(
    { ...settings, embeddingBackend: 'local', embedding_model_id: target.modelId },
    appEmbedderDefaults(app),
    {},
    listInstalled,
  )
  if (resolution.ok) return RESOLVABLE
  if (resolution.reason === 'model-files-missing') {
    const { ok: _ok, modelId: _modelId, ...install } = resolution
    return { status: 'unresolvable', ...install }
  }
  return { status: 'unresolvable', reason: resolution.reason }
}
