// Native DialogDriver: expo-file-system downloads + react-native-quick-crypto
// streaming sha256 + direct fs persist/delete. See
// docs/memory/model-management.md → Download flow for the on-disk contract.
//
// expo-file-system's new File/Directory API (used elsewhere in this module,
// e.g. local/paths.native.ts) has no resumable-download entry point with a
// progress callback — File.downloadFileAsync is fire-and-forget. The legacy
// API's createDownloadResumable is the only one that gives both, so this file
// imports it explicitly from 'expo-file-system/legacy' alongside the new
// Directory/File classes for everything else.
import { File, type Directory } from 'expo-file-system'
import { createDownloadResumable } from 'expo-file-system/legacy'

import type { DialogDriver } from '@/components/compounds/embedder-download-dialog-machine'
import { logger } from '@/lib/diagnostics'
import type { EmbedderAttestation } from '@/types/embedder-bridge'

import { buildDownloadPlan, findPlanRow, requireCatalogDim } from './catalog-files'
import { EmbedderDownloadError } from './failure'
import { fetchModelCard, resolveHfModel } from './model-card'
import type { CatalogModelEntry } from '../catalog'
import { localModelMetaSchema, type LocalModelMeta } from '../installed'
import { lazyModule } from '../lazy-module'
import { modelDir } from '../local/paths.native'
import { evictBundle, smokeTestLocal } from '../local/runtime.native'

const HASH_CHUNK_BYTES = 1024 * 1024

// Waits between in-session resume attempts after a connection drop; a hard
// offline surfaces the failure after the last retry (~7s).
const BLIP_BACKOFF_MS = [1000, 2000, 4000]

// The slice of react-native-quick-crypto this driver touches. A structural
// surface (rather than `typeof import(...)`, which the type-import lint
// forbids, or a banned namespace import) keeps the module off the top-level
// import graph entirely — mirrors local/runtime.native.ts's OrtRuntime. The
// package doesn't export its `Hash` class type, so this is hand-written
// rather than imported.
type QuickCryptoHash = {
  update(data: Uint8Array | string, inputEncoding?: string): unknown
  digest(encoding: 'hex'): string
}
type QuickCrypto = { createHash: (algorithm: 'sha256') => QuickCryptoHash }

// react-native-quick-crypto's module-eval performs a native JSI install, so it
// must never be imported at the top level — the lib/embedder barrel is
// reachable from config-presence checks that run before a model is installed
// (and before the dev-client is rebuilt). Load it lazily, only inside the
// hashing call sites.
const loadQuickCrypto = lazyModule(
  () => import('react-native-quick-crypto') as unknown as Promise<QuickCrypto>,
)

// Reads the file in fixed-size chunks so a large model.onnx never has to sit
// fully in memory at once, per the task's streaming-hash requirement.
async function hashFile(file: File): Promise<string> {
  const { createHash } = await loadQuickCrypto()
  const hash = createHash('sha256')
  const handle = file.open()
  try {
    let remaining = file.size
    while (remaining > 0) {
      const bytes = handle.readBytes(Math.min(HASH_CHUNK_BYTES, remaining))
      if (bytes.length === 0) break
      hash.update(bytes)
      remaining -= bytes.length
    }
  } finally {
    handle.close()
  }
  return hash.digest('hex') as string
}

async function sha256Hex(text: string): Promise<string> {
  const { createHash } = await loadQuickCrypto()
  // update()'s two-arg overload (data + inputEncoding) returns a Buffer, not
  // the Hash instance, so it can't chain into digest() — call them separately.
  const hash = createHash('sha256')
  hash.update(text, 'utf8')
  return hash.digest('hex') as string
}

// createEmbedderDownloadDriver(entry) closes over the catalog entry it was
// opened for — hosts (settings tab, onboarding) create one driver instance
// per dialog open, matching the shipped dialog's memoized-init contract.
// Thrown when the user cancels: distinguishes a deliberate stop from a network
// failure so the dialog doesn't render "your download failed".
class DownloadCancelledError extends Error {
  readonly cancelled = true
  constructor() {
    super('Download cancelled')
  }
}

// expo's File.rename refuses an existing destination, so a reinstall drops the old manifest just
// before the rename; a crash between the two leaves no meta.json, which every scan reads as partial.
function writeManifest(dir: Directory, manifest: LocalModelMeta): void {
  const temp = new File(dir, `meta.json.${crypto.randomUUID()}.tmp`)
  temp.write(JSON.stringify(manifest, null, 2))
  try {
    const current = new File(dir, 'meta.json')
    if (current.exists) current.delete()
    temp.rename('meta.json')
  } catch (error) {
    // The rename's error is the one to report: a stray temp file never reads as a manifest.
    try {
      if (temp.exists) temp.delete()
    } catch (cleanupError) {
      logger.warn('embedder.manifest_temp_cleanup_failed', {
        dir: dir.uri,
        error: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
      })
    }
    throw error
  }
}

export function createEmbedderDownloadDriver(entry: CatalogModelEntry): DialogDriver {
  const plan = buildDownloadPlan(entry)
  let inFlight: ReturnType<typeof createDownloadResumable> | null = null
  let cancelled = false

  return {
    fetchModelCard,

    resolveHfModel,

    async downloadFile({ url, targetPath, onProgress }) {
      const row = findPlanRow(plan, { url, targetPath })
      const dir = modelDir(entry.id)
      if (!dir.exists) dir.create({ intermediates: true })

      // Stage to `<fileName>.part` and rename into place only once the
      // transfer completes, so an interrupted download never leaves a
      // partial file sitting at the canonical install path. A leftover
      // `.part` from a previous launch is discarded rather than resumed.
      // A completed file from an earlier attempt short-circuits, so a retry
      // re-transfers only what actually failed rather than the whole manifest.
      const existingFinal = new File(dir, row.fileName)
      if (existingFinal.exists) {
        const existingHash = await hashFile(existingFinal)
        if (existingHash === row.expectedSha256) {
          const size = existingFinal.size ?? 0
          onProgress(size, size)
          return
        }
        existingFinal.delete()
      }

      const partFile = new File(dir, `${row.fileName}.part`)
      if (partFile.exists) partFile.delete()

      const resumable = createDownloadResumable(
        row.url,
        partFile.uri,
        {},
        ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
          onProgress(totalBytesWritten, totalBytesExpectedToWrite)
        },
      )

      // In-session network-blip resume: a dropped connection rejects
      // downloadAsync, so continue the same resumable from its .part with
      // backoff before surfacing the failure.
      inFlight = resumable
      let result: Awaited<ReturnType<typeof resumable.downloadAsync>>
      try {
        for (let attempt = 0; ; attempt += 1) {
          try {
            result = attempt === 0 ? await resumable.downloadAsync() : await resumable.resumeAsync()
            break
          } catch (error) {
            if (cancelled) throw new DownloadCancelledError()
            // Only the last error escapes, so log each attempt — otherwise a
            // disk-full followed by a transient blip reports the wrong cause.
            logger.warn('embedder.download_attempt_failed', {
              modelId: entry.id,
              fileName: row.fileName,
              attempt,
              error: error instanceof Error ? error.message : String(error),
            })
            if (attempt >= BLIP_BACKOFF_MS.length) throw error
            await new Promise((resolve) => setTimeout(resolve, BLIP_BACKOFF_MS[attempt]))
            if (cancelled) throw new DownloadCancelledError()
          }
        }
      } finally {
        inFlight = null
      }
      if (cancelled) throw new DownloadCancelledError()
      if (!result) {
        throw new EmbedderDownloadError('network', `Download of ${row.fileName} did not complete`)
      }
      if (result.status < 200 || result.status >= 300) {
        throw new EmbedderDownloadError(
          'network',
          `Unexpected status ${result.status} downloading ${row.fileName}`,
        )
      }

      // expo's File.rename throws when the destination exists (no POSIX
      // overwrite) — a completed file from a prior failed run would otherwise
      // brick every re-download of this model.
      const finalFile = new File(dir, row.fileName)
      if (finalFile.exists) finalFile.delete()
      partFile.rename(row.fileName)
    },

    // Native has no separate stream-time verification (unlike desktop, which
    // hashes inline in the main process while writing) — this does the real
    // work of reading the just-downloaded file back and hashing it. The
    // dialog's 'verifying' effect compares the result against its own
    // expectedSha256 map and dispatches verify-progress/verify-failed itself.
    async computeSha256(filePath) {
      const row = findPlanRow(plan, { url: filePath, targetPath: filePath })
      const dir = modelDir(entry.id)
      // Mirrors desktop's `expectedSha256.toLowerCase()` tolerance (electron/
      // embedder/downloads.ts) — the container compares this against the
      // catalog's expected hash with a strict `!==`.
      return (await hashFile(new File(dir, row.fileName))).toLowerCase()
    },

    async smokeTestEmbed() {
      const { dim } = await smokeTestLocal(entry.id)
      return requireCatalogDim(entry, dim)
    },

    async persistInstall({ meta, licenseText, dim }) {
      const timestamp = Date.now()
      const manifest = localModelMetaSchema.parse({
        id: entry.id,
        source: 'catalog',
        installedAt: timestamp,
        dim,
        files: Object.keys(entry.files),
      })
      const attestation: EmbedderAttestation = {
        source: 'catalog',
        timestamp,
        licenseSha256: await sha256Hex(licenseText),
        sourceUrl: meta.source,
        revision: meta.revision,
      }
      const dir = modelDir(entry.id)
      if (!dir.exists) dir.create({ intermediates: true })
      new File(dir, 'LICENSE.txt').write(licenseText)
      new File(dir, '.attestation').write(JSON.stringify(attestation, null, 2))
      writeManifest(dir, manifest)
    },

    async cancelDownload() {
      cancelled = true
      // pauseAsync rather than cancelAsync: cancelAsync also unlinks the .part,
      // which races the deletePartial the dialog runs once this settles.
      await inFlight?.pauseAsync().catch(() => {})
      inFlight = null
    },

    async deletePartial() {
      await evictBundle(entry.id)
      const dir = modelDir(entry.id)
      if (dir.exists) dir.delete()
    },
  }
}
