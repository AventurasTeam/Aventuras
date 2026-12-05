import type { StorySettings } from '@/lib/db'

import type { InstalledModelInfo } from './installed'
import { providerEmbeddingBlock, type ProviderEmbeddingBlock } from './provider-support'
import { resolveEmbedderConfig } from './resolve-config'
import type { EmbedderConfig } from './types'

// Consumer notes for UI copy (wizard entry, settings surfaces):
// - 'no-model' is backend-dependent: local means no model selected, provider
//   means no model name entered. The blocked arm carries `backend` so callers
//   can route to the surface that can actually fix it.
// - 'no-provider' covers both never-selected and selected-but-instance-deleted.
// - 'model-files-missing' carries the files; `corruptMeta` means the manifest
//   itself is unreadable, so there is no file list to name.
// - 'provider-missing-endpoint' is the one blocked reason whose fix lives on the
//   providers tab rather than the memory tab.
export type EmbedderGateResult =
  | { usable: true; config: EmbedderConfig }
  | {
      usable: false
      backend: 'local' | 'provider'
      reason:
        | 'no-model'
        | 'model-not-installed'
        | 'missing-local-integration'
        | ProviderEmbeddingBlock
    }
  | {
      usable: false
      backend: 'local'
      reason: 'model-files-missing'
      missingFiles: string[]
      corruptMeta: boolean
    }

// Reads what is selected and what the listing says is on disk, never runs the
// model: real init failures surface lazily at Finish — see
// docs/memory/model-management.md -> Embedder failures.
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
    if (resolution.reason === 'model-files-missing') {
      return {
        usable: false,
        backend: 'local',
        reason: resolution.reason,
        missingFiles: resolution.missingFiles,
        corruptMeta: resolution.corruptMeta,
      }
    }
    const { reason } = resolution
    return {
      usable: false,
      backend,
      reason:
        reason === 'no-model' || reason === 'no-provider' || reason === 'missing-local-integration'
          ? reason
          : 'model-not-installed',
    }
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
