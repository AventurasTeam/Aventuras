import { logger } from '@/lib/diagnostics'
import { resolveEmbedderGate, type InstalledModelInfo } from '@/lib/embedder'

import type { CuratedInstallState } from './onboarding-controller'

/** How the picked curated entry stands on disk: the gate read on it as the local default. */
export function curatedInstallStateOf(
  modelId: string,
  installed: readonly InstalledModelInfo[] | null,
  listingFailed: boolean,
): CuratedInstallState | null {
  if (listingFailed) return { kind: 'listing-failed', modelId }
  if (installed === null) return null
  const gate = resolveEmbedderGate(
    {
      embeddingModelId: modelId,
      embeddingProviderId: null,
      defaultStorySettings: { embeddingBackend: 'local' },
      providers: [],
    },
    installed,
  )
  if (gate.usable) return { kind: 'ready', modelId }
  switch (gate.reason) {
    case 'model-not-installed':
      return { kind: 'absent', modelId }
    case 'model-files-missing':
      return {
        kind: 'damaged',
        modelId,
        files: gate.corruptMeta
          ? { reason: gate.reason, corruptMeta: true, missingFiles: gate.missingFiles }
          : { reason: gate.reason, corruptMeta: false, missingFiles: gate.missingFiles },
      }
    default:
      // A catalog entry with no integration row is a code defect the user can't fix here.
      logger.error('embedder.onboarding_curated_gate_unexpected', { modelId, reason: gate.reason })
      return { kind: 'listing-failed', modelId }
  }
}
