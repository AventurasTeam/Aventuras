// Native DialogDriver: expo-file-system downloads + quick-crypto streaming sha256 + direct fs
// persist/delete (docs/memory/model-management.md → Download flow). expo-file-system/legacy
// covers what File can't: progress on a resumable download, and a copy from a content:// pick.
import { File, type Directory } from 'expo-file-system'
import { copyAsync, createDownloadResumable } from 'expo-file-system/legacy'

import type {
  DialogDriver,
  StagedImportFile,
} from '@/components/compounds/embedder-download-dialog-machine'
import { logger } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

import { EmbedderDownloadError, ImportCancelledError } from './failure'
import { resolveHfModel } from './hf-model'
import { resolveImportPick } from './import-pick.native'
import { importSetProblem, type ImportSetProblem } from './import-set'
import { checkInstallArgs } from './install-args'
import { fetchModelCard } from './model-card'
import { localModelMetaSchema, type LocalModelMeta } from '../installed'
import { lazyModule } from '../lazy-module'
import { requireModelDir } from '../local/paths.native'
import { evictBundle, setLocalModelEp, smokeTestLocal } from '../local/runtime.native'

const HASH_CHUNK_BYTES = 1024 * 1024
// Android's setTimeout(0) waits for the next frame, so the hash yields per time budget, not per
// chunk; 50 ms of hashing between yields keeps a press's wait under ~100 ms.
const HASH_YIELD_BUDGET_MS = 50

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

// The read and the hash run on the JS thread: a macrotask lets a frame, a press and a Cancel
// through while a large graph hashes.
const yieldToEventLoop = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0)
  })

// Chunked so a large model.onnx never sits fully in memory.
async function hashFile(file: File): Promise<string> {
  const { createHash } = await loadQuickCrypto()
  const hash = createHash('sha256')
  const handle = file.open()
  try {
    let remaining = file.size
    let sliceStart = performance.now()
    while (remaining > 0) {
      const bytes = handle.readBytes(Math.min(HASH_CHUNK_BYTES, remaining))
      if (bytes.length === 0) break
      hash.update(bytes)
      remaining -= bytes.length
      if (remaining > 0 && performance.now() - sliceStart >= HASH_YIELD_BUDGET_MS) {
        await yieldToEventLoop()
        sliceStart = performance.now()
      }
    }
  } finally {
    handle.close()
  }
  // Callers hash files back to back with no macrotask between them: without this, one file's last
  // stretch runs on into the next file's first.
  await yieldToEventLoop()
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

// Into an absent meta.json only: expo's File.rename refuses an existing destination, so a manifest
// that landed since the commit's check fails the commit instead of being replaced.
function writeManifest(dir: Directory, manifest: LocalModelMeta): void {
  const temp = new File(dir, `meta.json.${crypto.randomUUID()}.tmp`)
  try {
    temp.write(JSON.stringify(manifest, null, 2))
    temp.rename('meta.json')
  } catch (error) {
    // The rename's error is the one to report: a stray temp file never reads as a manifest.
    try {
      if (temp.exists) temp.delete()
    } catch (cleanupError) {
      logger.warn('embedder.manifest_temp_cleanup_failed', {
        dir: dir.uri,
        error: messageOf(cleanupError),
      })
    }
    throw error
  }
}

// A committed install is never a partial: no download, stage or delete touches a folder holding one.
function holdsManifest(dir: Directory): boolean {
  return new File(dir, 'meta.json').exists
}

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
  const dir = requireModelDir(modelId)
  const problem = importSetProblem(picked)
  if (problem) throw new Error(importSetMessage(problem))
  const targets = picked.map((file) => ({ uri: file.uri, fileName: stagedFileName(file.name) }))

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
      // File.copy rejects a content:// source and runs on the JS thread; the legacy copy streams natively.
      await copyAsync({ from: target.uri, to: file.uri })
      staged.push({ fileName: target.fileName, sha256: (await hashFile(file)).toLowerCase() })
    }
    if (isCancelled()) throw new ImportCancelledError()
  } catch (error) {
    // The copy's error is the one to report: a folder left behind with no meta.json is a partial.
    try {
      if (dir.exists) dir.delete()
    } catch (cleanupError) {
      logger.warn('embedder.import_cleanup_failed', {
        dir: dir.uri,
        error: messageOf(cleanupError),
      })
    }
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
      const dir = requireModelDir(modelId)
      if (holdsManifest(dir)) {
        throw new EmbedderDownloadError(
          'invalid-request',
          `${modelId} is already installed; refusing to download over it`,
        )
      }
      if (!dir.exists) dir.create({ intermediates: true })

      // Stage to `<fileName>.part`, rename once complete: an interrupted download never leaves a
      // partial at the install path; a leftover `.part` is discarded, not resumed. A finished file
      // skips only on a matching published hash; one without (small non-LFS JSON) redownloads.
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
              error: messageOf(error),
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
      // The whole file is in: a transfer that named no length reported its total as unknown.
      const size = new File(dir, row.fileName).size ?? 0
      onProgress(size, size)
    },

    // Native has no stream-time hash (desktop hashes inline in main), so read the file back.
    async computeSha256({ modelId, fileName }) {
      return (await hashFile(new File(requireModelDir(modelId), fileName))).toLowerCase()
    },

    async cancelDownload(modelId) {
      cancelled = true
      const transfer = inFlight
      inFlight = null
      if (transfer === null) return
      try {
        // pauseAsync rather than cancelAsync: cancelAsync also unlinks the .part,
        // which races the deletePartial the dialog runs once this settles.
        await transfer.pauseAsync()
      } catch (error) {
        // A transfer left running would hold the model's next attempt: stop it outright.
        logger.warn('embedder.download_pause_failed', { modelId, error: messageOf(error) })
        try {
          await transfer.cancelAsync()
        } catch (cancelError) {
          logger.warn('embedder.download_cancel_failed', { modelId, error: messageOf(cancelError) })
        }
      }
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
      const { modelId, licenseText, attestation, manifest } = checkInstallArgs(args)
      const dir = requireModelDir(modelId)
      const meta = localModelMetaSchema.parse({
        id: modelId,
        installedAt: attestation.timestamp,
        ...manifest,
      })
      // Hashed from the text LICENSE.txt receives, as desktop main does.
      const recorded =
        licenseText === null
          ? attestation
          : { ...attestation, licenseSha256: await sha256Hex(licenseText) }
      // Checked after the hash's await, with nothing awaited from here to the manifest's rename.
      if (holdsManifest(dir)) throw new Error(`${modelId} is already installed; refusing to commit`)
      // File.exists is false for a folder: each listed file must be a file a download or stage left.
      const absent = meta.files.filter((name) => !new File(dir, name).exists)
      if (absent.length > 0) {
        throw new Error(`Refusing to commit ${modelId}: ${absent.join(', ')} not in its folder`)
      }
      if (licenseText !== null) new File(dir, 'LICENSE.txt').write(licenseText)
      new File(dir, '.attestation').write(JSON.stringify(recorded, null, 2))
      writeManifest(dir, meta)
    },

    async deletePartial(modelId) {
      const dir = requireModelDir(modelId)
      if (holdsManifest(dir)) return 'kept-installed'
      await evictBundle(modelId)
      if (!dir.exists) return 'absent'
      dir.delete()
      return 'deleted'
    },
  }
}
