import type { StorySettings } from '@/lib/db'

import type { InstalledModelInfo } from './installed'
import { providerEmbeddingBlock, type ProviderEmbeddingBlock } from './provider-support'
import { resolveEmbedderConfig, type ModelFilesMissing } from './resolve-config'
import type { EmbedderConfig } from './types'

// 'no-model' is backend-dependent (local: none selected; provider: no name entered); `backend`
// picks the copy. 'no-provider' = never selected or instance deleted.
// 'provider-missing-endpoint' is fixed on the providers tab, not the memory tab.
export type EmbedderGateResult =
  | { usable: true; config: EmbedderConfig }
  | {
      usable: false
      backend: 'local' | 'provider'
      reason: 'no-model' | 'missing-local-integration' | ProviderEmbeddingBlock
    }
  | {
      usable: false
      backend: 'local' | 'provider'
      reason: 'model-not-installed'
      modelId: string
    }
  | ({ usable: false; backend: 'local'; modelId: string } & ModelFilesMissing)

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

  if (!resolution.ok) {
    const { ok: _ok, ...failure } = resolution
    return failure.reason === 'model-files-missing'
      ? { usable: false, backend: 'local', ...failure }
      : { usable: false, backend, ...failure }
  }

  const config = resolution.config
  if (config.backend === 'local') return { usable: true, config }
  // A provider that can't embed passes every other check and then fails at
  // commit time, so the gate has to reject it here rather than promise usable.
  const block = providerEmbeddingBlock(
    app.providers.find((entry) => entry.id === config.providerId),
  )
  return block === null ? { usable: true, config } : { usable: false, backend, reason: block }
}
