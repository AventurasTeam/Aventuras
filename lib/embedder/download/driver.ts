// Desktop DialogDriver: bridges the shipped embedder-download-dialog to
// window.aventurasEmbedder (electron/embedder, exposed via preload). See
// docs/memory/model-management.md → Download flow for the on-disk contract.
import type { DialogDriver } from '@/components/compounds/embedder-download-dialog-machine'
import { logger } from '@/lib/diagnostics'
import type { EmbedderAttestation, EmbedderBridge } from '@/types/embedder-bridge'

import { buildDownloadPlan, findPlanRow, requireCatalogDim } from './catalog-files'
import { EmbedderDownloadError } from './failure'
import { fetchModelCard, resolveHfModel } from './model-card'
import type { CatalogModelEntry } from '../catalog'
import { smokeTestLocal } from '../local/runtime'

// Thrown when the user cancels: distinguishes a deliberate stop from a network
// failure so the dialog doesn't render "your download failed".
class DownloadCancelledError extends Error {
  readonly cancelled = true
  constructor() {
    super('Download cancelled')
  }
}

function resolveBridge(): EmbedderBridge {
  const bridge = globalThis.window?.aventurasEmbedder
  if (!bridge) {
    throw new Error('Embedder bridge unavailable — Electron preload not loaded.')
  }
  return bridge
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

// createEmbedderDownloadDriver(entry) closes over the catalog entry it was
// opened for — hosts (settings tab, onboarding) create one driver instance
// per dialog open, matching the shipped dialog's memoized-init contract.
export function createEmbedderDownloadDriver(entry: CatalogModelEntry): DialogDriver {
  const plan = buildDownloadPlan(entry)

  // Files whose bridge-side download reported a sha256 mismatch. Desktop's
  // main-process downloader (electron/embedder/downloads.ts) hashes the
  // stream while writing it to disk and compares against expectedSha256
  // before the .part → final rename, so by the time downloadFile below
  // resolves, a file's bytes are already known-good or known-bad — there's
  // no separate re-read+rehash to do from the renderer. computeSha256 just
  // replays that verdict for the dialog's 'verifying' state.
  const mismatchedRepoPaths = new Set<string>()

  return {
    fetchModelCard,

    resolveHfModel,

    async downloadFile({ url, targetPath, onProgress }) {
      const row = findPlanRow(plan, { url, targetPath })
      // A retry must not inherit a stale mismatch flag from a prior attempt
      // at this same file.
      mismatchedRepoPaths.delete(row.repoPath)
      const bridge = resolveBridge()

      // Subscribe before invoking the download so no early progress event is
      // missed. Progress arrives over one shared IPC channel for every
      // in-flight file, so filter to the file this call is actually for.
      const unsubscribe = bridge.onDownloadProgress((progress) => {
        if (progress.modelId !== entry.id || progress.fileName !== row.fileName) return
        onProgress(progress.bytesReceived, progress.bytesTotal)
      })

      try {
        const result = await bridge.downloadFile({
          url: row.url,
          modelId: entry.id,
          fileName: row.fileName,
          expectedSha256: row.expectedSha256,
        })
        if (result.ok) return
        if (result.reason === 'cancelled') {
          throw new DownloadCancelledError()
        }
        logger.error('embedder.download_file_failed', {
          modelId: entry.id,
          fileName: row.fileName,
          reason: result.reason,
          message: result.message,
        })
        if (result.reason === 'hash-mismatch') {
          // Resolve rather than throw: throwing here would route the failure
          // through the 'downloading' state's generic download-failed action
          // (network/disk framing, per the machine's reducer). The pattern doc
          // wants sha256 mismatches to surface as their own 'hash-mismatch'
          // failure, which only the 'verifying' state's computeSha256 path
          // produces — so let this file "complete" and let computeSha256 below
          // report the mismatch when the dialog gets there.
          mismatchedRepoPaths.add(row.repoPath)
          return
        }
        // Network/disk failures are genuine download failures — no verification
        // step to defer to, so surface them immediately via the normal
        // download-failed path, carrying main's own classification.
        throw new EmbedderDownloadError(result.reason, result.message)
      } finally {
        unsubscribe()
      }
    },

    async computeSha256(filePath) {
      const row = findPlanRow(plan, { url: filePath, targetPath: filePath })
      if (mismatchedRepoPaths.has(row.repoPath)) {
        throw new Error(`sha256 mismatch for ${row.fileName} (detected during download)`)
      }
      // Already verified inline during the download above — echo the
      // known-good expected hash rather than re-reading the file over IPC.
      return row.expectedSha256
    },

    async cancelDownload() {
      await resolveBridge().cancelDownload({ modelId: entry.id })
    },

    async smokeTestEmbed() {
      // `ep` isn't threaded to the bridge: transformers.js picks its own
      // WASM/CPU backend, so there's no EP choice to forward at this layer.
      const { dim } = await smokeTestLocal(entry.id)
      return requireCatalogDim(entry, dim)
    },

    async persistInstall({ meta, licenseText, dim }) {
      const licenseSha256 = await sha256Hex(licenseText)
      const attestation: EmbedderAttestation = {
        timestamp: Date.now(),
        licenseSha256,
        sourceUrl: meta.source,
        revision: meta.revision,
      }
      await resolveBridge().persistInstall({
        modelId: entry.id,
        licenseText,
        attestation,
        manifest: { source: 'catalog', dim, files: Object.keys(entry.files) },
      })
    },

    async deletePartial() {
      await resolveBridge().deletePartial({ modelId: entry.id })
    },
  }
}
