// Desktop DialogDriver: bridges the download dialog to window.aventurasEmbedder
// (electron/embedder, exposed via preload). See
// docs/memory/model-management.md → Download flow for the on-disk contract.
import type { DialogDriver } from '@/components/compounds/embedder-download-dialog-machine'
import { logger } from '@/lib/diagnostics'
import type { EmbedderBridge } from '@/types/embedder-bridge'

import { EmbedderDownloadError } from './failure'
import { resolveHfModel } from './hf-model'
import { checkInstallArgs } from './install-args'
import { fetchModelCard } from './model-card'
import { setLocalModelEp, smokeTestLocal } from '../local/runtime'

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

function hashKey(modelId: string, fileName: string): string {
  return `${modelId}::${fileName}`
}

// One driver per dialog open (hosts create it with the dialog); every call names its model.
export function createEmbedderDownloadDriver(): DialogDriver {
  // Main hashes each file while streaming it to disk; the dialog's verify step compares these.
  const streamedHashes = new Map<string, string>()

  return {
    fetchModelCard,

    resolveHfModel,

    async downloadFile({ modelId, row, onProgress }) {
      const key = hashKey(modelId, row.fileName)
      // A retry must not inherit the hash of an earlier attempt at this file.
      streamedHashes.delete(key)
      const bridge = resolveBridge()

      // Subscribe before invoking the download so no early progress event is
      // missed. Progress arrives over one shared IPC channel for every
      // in-flight file, so filter to the file this call is actually for.
      const unsubscribe = bridge.onDownloadProgress((progress) => {
        if (progress.modelId !== modelId || progress.fileName !== row.fileName) return
        onProgress(progress.bytesReceived, progress.bytesTotal)
      })

      try {
        const result = await bridge.downloadFile({
          url: row.url,
          modelId,
          fileName: row.fileName,
          expectedSha256: row.expectedSha256,
        })
        if (result.ok) {
          streamedHashes.set(key, result.sha256)
          return
        }
        if (result.reason === 'hash-mismatch') {
          logger.error('embedder.download_file_failed', {
            modelId,
            fileName: row.fileName,
            reason: result.reason,
            message: result.message,
          })
          // Resolved rather than thrown: the verify step's comparison turns this hash into
          // hash-mismatch, which carries no Retry; a throw here would read as a retryable
          // download failure.
          streamedHashes.set(key, result.sha256)
          return
        }
        if (result.reason === 'cancelled') throw new DownloadCancelledError()
        logger.error('embedder.download_file_failed', {
          modelId,
          fileName: row.fileName,
          reason: result.reason,
          message: result.message,
        })
        throw new EmbedderDownloadError(result.reason, result.message)
      } finally {
        unsubscribe()
      }
    },

    async computeSha256({ modelId, fileName }) {
      const hash = streamedHashes.get(hashKey(modelId, fileName))
      if (hash === undefined) throw new Error(`No completed download of ${fileName} to verify`)
      return hash
    },

    async cancelDownload(modelId) {
      await resolveBridge().cancelDownload({ modelId })
    },

    async stageImport({ modelId, bundle }) {
      const result = await resolveBridge().stageImport({ handle: bundle.handle, modelId })
      if (result.ok) return result.files
      if (result.reason === 'cancelled') throw new DownloadCancelledError()
      logger.error('embedder.stage_import_failed', {
        modelId,
        reason: result.reason,
        message: result.message,
      })
      throw new Error(result.message)
    },

    async cancelStage(modelId) {
      await resolveBridge().cancelStage({ modelId })
    },

    async writeRuntimeEp({ modelId, ep }) {
      await setLocalModelEp(modelId, ep, 'user', { test: false })
    },

    smokeTestEmbed: ({ modelId }) => smokeTestLocal(modelId),

    async persistInstall(args) {
      const checked = await checkInstallArgs(args, sha256Hex)
      await resolveBridge().persistInstall({ modelId: args.modelId, ...checked })
    },

    async deletePartial(modelId) {
      await resolveBridge().deletePartial({ modelId })
    },
  }
}
