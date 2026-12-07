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

import type {
  DialogDriver,
  StagedImportFile,
} from '@/components/compounds/embedder-download-dialog-machine'
import { logger } from '@/lib/diagnostics'

import { EmbedderDownloadError } from './failure'
import { isValidModelId, resolveHfModel } from './hf-model'
import { resolveImportPick } from './import-pick.native'
import { importSetProblem, type ImportSetProblem } from './import-set'
import { checkInstallArgs } from './install-args'
import { fetchModelCard } from './model-card'
import { localModelMetaSchema, type LocalModelMeta } from '../installed'
import { lazyModule } from '../lazy-module'
import { modelDir } from '../local/paths.native'
import { evictBundle, setLocalModelEp, smokeTestLocal } from '../local/runtime.native'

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
// fully in memory at once.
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

// A committed install is never a partial: no download, stage or delete touches a folder holding one.
function holdsManifest(dir: Directory): boolean {
  return new File(dir, 'meta.json').exists
}

class ImportCancelledError extends Error {
  readonly cancelled = true
  constructor() {
    super('Import cancelled')
  }
}

// Main's manifest file-name rule (electron/embedder/paths.ts): a sidecar keeps its picked name on disk.
const SAFE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

function importSetMessage(problem: ImportSetProblem): string {
  switch (problem.kind) {
    case 'graph-count':
      return `Pick exactly one .onnx graph (${problem.count} picked)`
    case 'missing':
      return `Missing ${problem.files.join(', ')}`
    case 'unexpected':
      return `Not part of a model: ${problem.files.join(', ')}`
  }
}

// The graph is renamed model.onnx; sidecars keep the name their graph references, the JSON files theirs.
function stagedFileName(pickedName: string): string {
  return pickedName.endsWith('.onnx') ? 'model.onnx' : pickedName
}

async function stagePick(
  modelId: string,
  handle: string,
  isCancelled: () => boolean,
): Promise<StagedImportFile[]> {
  const picked = resolveImportPick(handle)
  if (!picked) throw new Error('This file pick is no longer available; pick the files again')
  if (!isValidModelId(modelId)) throw new Error(`${modelId} is not a valid model id`)
  const problem = importSetProblem(picked)
  if (problem) throw new Error(importSetMessage(problem))
  const targets = picked.map((file) => ({ uri: file.uri, fileName: stagedFileName(file.name) }))
  const unsafe = targets.find((target) => !SAFE_FILE_NAME.test(target.fileName))
  if (unsafe) {
    throw new Error(
      `${unsafe.fileName} can't be imported: a model file name uses only letters, digits, '.', '_' and '-'`,
    )
  }

  const dir = modelDir(modelId)
  if (holdsManifest(dir)) throw new Error(`${modelId} is already installed`)
  if (dir.exists) {
    // A leftover partial: a smoke test that failed in it may have left its session cached.
    await evictBundle(modelId)
    dir.delete()
  }
  dir.create({ intermediates: true })

  const staged: StagedImportFile[] = []
  try {
    for (const target of targets) {
      if (isCancelled()) throw new ImportCancelledError()
      const file = new File(dir, target.fileName)
      new File(target.uri).copy(file)
      staged.push({ fileName: target.fileName, sha256: (await hashFile(file)).toLowerCase() })
    }
    if (isCancelled()) throw new ImportCancelledError()
  } catch (error) {
    if (dir.exists) dir.delete()
    throw error
  }
  return staged
}

// One driver per dialog open (hosts create it with the dialog); every call names its model.
export function createEmbedderDownloadDriver(): DialogDriver {
  let inFlight: ReturnType<typeof createDownloadResumable> | null = null
  let cancelled = false
  let stageCancelled = false
  let staging: Promise<StagedImportFile[]> | null = null

  return {
    fetchModelCard,

    resolveHfModel,

    async downloadFile({ modelId, row, onProgress }) {
      // Each attempt starts uncancelled: a Cancel stops the attempt it lands on, never the next.
      cancelled = false
      const dir = modelDir(modelId)
      if (holdsManifest(dir)) {
        throw new EmbedderDownloadError(
          'invalid-request',
          `${modelId} is already installed; refusing to download over it`,
        )
      }
      if (!dir.exists) dir.create({ intermediates: true })

      // Stage to `<fileName>.part` and rename into place only once the
      // transfer completes, so an interrupted download never leaves a
      // partial file sitting at the canonical install path. A leftover
      // `.part` from a previous launch is discarded rather than resumed.
      // A completed file from an earlier attempt short-circuits only when its
      // hash is published and matches; a file with none downloads again (it is
      // small: an HF-id JSON file outside LFS).
      const existingFinal = new File(dir, row.fileName)
      if (existingFinal.exists) {
        if (row.expectedSha256 !== null && (await hashFile(existingFinal)) === row.expectedSha256) {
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
        // A Cancel that landed while the steps above awaited had no transfer to pause.
        if (cancelled) throw new DownloadCancelledError()
        for (let attempt = 0; ; attempt += 1) {
          try {
            result = attempt === 0 ? await resumable.downloadAsync() : await resumable.resumeAsync()
            break
          } catch (error) {
            if (cancelled) throw new DownloadCancelledError()
            // Only the last error escapes, so log each attempt — otherwise a
            // disk-full followed by a transient blip reports the wrong cause.
            logger.warn('embedder.download_attempt_failed', {
              modelId,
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

    // Native has no stream-time hash (desktop hashes inline in main): this reads the
    // downloaded file back. The container compares it with the row's expected hash.
    async computeSha256({ modelId, fileName }) {
      return (await hashFile(new File(modelDir(modelId), fileName))).toLowerCase()
    },

    async cancelDownload() {
      cancelled = true
      // pauseAsync rather than cancelAsync: cancelAsync also unlinks the .part,
      // which races the deletePartial the dialog runs once this settles.
      await inFlight?.pauseAsync().catch(() => {})
      inFlight = null
    },

    async stageImport({ modelId, bundle }) {
      stageCancelled = false
      const run = stagePick(modelId, bundle.handle, () => stageCancelled)
      staging = run
      try {
        return await run
      } finally {
        if (staging === run) staging = null
      }
    },

    async cancelStage() {
      stageCancelled = true
      // The stage deletes its folder when it sees the flag; this settles once it has.
      await staging?.catch(() => {})
    },

    async writeRuntimeEp({ modelId, ep }) {
      await setLocalModelEp(modelId, ep, 'user', { test: false })
    },

    smokeTestEmbed: ({ modelId }) => smokeTestLocal(modelId),

    async persistInstall(args) {
      const { modelId } = args
      const { licenseText, attestation, manifest } = await checkInstallArgs(args, sha256Hex)
      const meta = localModelMetaSchema.parse({
        id: modelId,
        installedAt: attestation.timestamp,
        ...manifest,
      })
      const dir = modelDir(modelId)
      if (!dir.exists) dir.create({ intermediates: true })
      if (licenseText !== null) new File(dir, 'LICENSE.txt').write(licenseText)
      new File(dir, '.attestation').write(JSON.stringify(attestation, null, 2))
      writeManifest(dir, meta)
    },

    async deletePartial(modelId) {
      const dir = modelDir(modelId)
      if (holdsManifest(dir)) return
      await evictBundle(modelId)
      if (dir.exists) dir.delete()
    },
  }
}
