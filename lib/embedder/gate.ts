import type { StorySettings } from '@/lib/db'

import type { InstalledModelInfo } from './installed'
import { providerEmbeddingBlock, type ProviderEmbeddingBlock } from './provider-support'
import {
  resolveEmbedderConfig,
  type EmbedderConfigFailure,
  type ModelFilesMissing,
} from './resolve-config'
import type { EmbedderConfig } from './types'

// Each reason paired with the backend that produces it. 'no-model' alone is either backend's
// (local: none selected; provider: no name entered), and `backend` picks its copy. 'no-provider' =
// never selected or instance deleted.
export type EmbedderGateBlocked =
  | { usable: false; backend: 'local' | 'provider'; reason: 'no-model' }
  | { usable: false; backend: 'local'; reason: 'missing-local-integration' }
  | { usable: false; backend: 'provider'; reason: ProviderEmbeddingBlock }
  | { usable: false; backend: 'local'; reason: 'model-not-installed'; modelId: string }
  | ({ usable: false; backend: 'local'; modelId: string } & ModelFilesMissing)

export type EmbedderGateResult = { usable: true; config: EmbedderConfig } | EmbedderGateBlocked

/** A resolve failure as the gate's blocked arm; `backend` is the one `no-model` was resolved on. */
export function embedderGateBlocked(
  failure: EmbedderConfigFailure,
  backend: 'local' | 'provider',
): EmbedderGateBlocked {
  switch (failure.reason) {
    case 'no-model':
      return { usable: false, backend, reason: failure.reason }
    case 'no-provider':
      return { usable: false, backend: 'provider', reason: failure.reason }
    case 'missing-local-integration':
      return { usable: false, backend: 'local', reason: failure.reason }
    case 'model-not-installed':
      return { usable: false, backend: 'local', reason: failure.reason, modelId: failure.modelId }
    case 'model-files-missing': {
      const { ok: _ok, ...missing } = failure
      return { usable: false, backend: 'local', ...missing }
    }
  }
}

// Never runs the model: real init failures surface lazily at Finish
// (docs/memory/model-management.md -> Embedder failures).
export function resolveEmbedderGate(
  app: {
    embeddingModelId: string | null
    embeddingProviderId: string | null
    defaultStorySettings: Partial<StorySettings>
    providers: readonly { id: string; type: string; endpoint?: string }[]
  },
  installedLocal: readonly InstalledModelInfo[],
): EmbedderGateResult {
  const backend = app.defaultStorySettings.embeddingBackend ?? 'local'
  const resolution = resolveEmbedderConfig(
    null,
    {
      embeddingModelId: app.embeddingModelId,
      embeddingProviderId: app.embeddingProviderId,
      defaultStorySettings: { embeddingBackend: app.defaultStorySettings.embeddingBackend },
    },
    { installedLocal },
  )

  if (!resolution.ok) return embedderGateBlocked(resolution, backend)

  const config = resolution.config
  if (config.backend === 'local') return { usable: true, config }
  // A provider that can't embed passes every other check and then fails at
  // commit time, so the gate has to reject it here rather than promise usable.
  const block = providerEmbeddingBlock(
    app.providers.find((entry) => entry.id === config.providerId),
  )
  return block === null
    ? { usable: true, config }
    : { usable: false, backend: 'provider', reason: block }
}
