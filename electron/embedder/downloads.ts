import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { lstat, mkdir, open, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { CORE_LOCAL_FILES } from './core-files'
import { claimFolder } from './folder-claims'
import type { RunExclusive } from './handlers'
import { isValidModelId } from './import-rules'
import {
  assertSafeFileName,
  assertSha256,
  holdsManifest,
  inspectForWrite,
  UnsafeWriteTargetError,
} from './paths'
import { messageOf } from './thrown'
import type {
  EmbedderAttestation,
  EmbedderDeletePartialOutcome,
  EmbedderDownloadReason,
  EmbedderManifestInput,
} from './types'
import { StalledWriteError, writeAll } from './write-all'
import { mainLog } from '../observability/logger'

export type DownloadResult =
  | { ok: true; sha256: string }
  | { ok: false; reason: 'hash-mismatch'; message: string; sha256: string }
  | { ok: false; reason: Exclude<EmbedderDownloadReason, 'hash-mismatch'>; message: string }

type DownloadArgs = {
  url: string
  destDir: string
  fileName: string
  expectedSha256: string | null
  signal?: AbortSignal
  onProgress?: (bytesReceived: number, bytesTotal: number) => void
}

const DISK_ERROR_CODES = new Set(['ENOSPC', 'EDQUOT', 'EACCES', 'EROFS', 'EMFILE', 'ENFILE'])

// Emit progress at most every 256KB (plus a terminal emit) to bound IPC chatter.
const PROGRESS_INTERVAL_BYTES = 256 * 1024

function isDiskError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    DISK_ERROR_CODES.has((error as { code?: string }).code ?? '')
  )
}

async function hashExistingBytes(hash: ReturnType<typeof createHash>, path: string): Promise<void> {
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
}

type Refusal = { reason: 'invalid-request' | 'disk'; message: string }

// Refuses a link on the write path (bytes would leave the root) and a folder holding meta.json (a
// committed install). A folder that is a file, or any check the disk fails, is left to mkdir.
async function downloadRefusal(
  destDir: string,
  partPath: string,
  finalPath: string,
): Promise<Refusal | null> {
  try {
    if ((await inspectForWrite(destDir)) !== 'directory') return null
    if (await holdsManifest(destDir)) {
      return {
        reason: 'invalid-request',
        message: `Refusing to download into an installed model: ${destDir}`,
      }
    }
    await inspectForWrite(partPath)
    await inspectForWrite(finalPath)
    return null
  } catch (error) {
    const reason = error instanceof UnsafeWriteTargetError ? 'invalid-request' : 'disk'
    return { reason, message: messageOf(error) }
  }
}

// A stage and an install commit don't wait on a download, so the folder can become an install while
// the request is out: each write after it checks again. A refused .part, which no install lists, goes.
async function lateRefusal(
  destDir: string,
  partPath: string,
  finalPath: string,
): Promise<Refusal | null> {
  const refusal = await downloadRefusal(destDir, partPath, finalPath)
  // Only inside a real folder: through a linked one the rm would reach outside the root.
  if (refusal !== null && (await holdsManifest(destDir).catch(() => false))) {
    await rm(partPath, { force: true }).catch((cleanupError: unknown) => {
      mainLog.warn('embedder.file_cleanup_failed', {
        file: partPath,
        error: messageOf(cleanupError),
      })
    })
  }
  return refusal
}

// Assumes one in-flight download per file: the download dialog serializes the
// catalog's files, so a single .part per fileName is never contended. Concurrent
// writers to the same .part would corrupt both the file and its running hash.
export async function downloadFile(args: DownloadArgs): Promise<DownloadResult> {
  return downloadAttempt(args, false)
}

async function downloadAttempt(
  args: DownloadArgs,
  retriedAfter416: boolean,
): Promise<DownloadResult> {
  const { url, destDir, fileName, expectedSha256, signal, onProgress } = args
  const finalPath = join(destDir, fileName)
  const partPath = `${finalPath}.part`

  if (signal?.aborted) return { ok: false, reason: 'cancelled', message: 'Download cancelled' }

  const refusal = await downloadRefusal(destDir, partPath, finalPath)
  if (refusal !== null) return { ok: false, ...refusal }

  try {
    await mkdir(destDir, { recursive: true })
  } catch (error) {
    return { ok: false, reason: 'disk', message: messageOf(error) }
  }

  // A completed file from an earlier attempt is already renamed into place, so
  // a retry would otherwise re-pull the entire manifest to reach the one file
  // that actually failed. Re-hash it instead and skip if it still matches.
  if (expectedSha256 !== null && existsSync(finalPath)) {
    try {
      const existing = createHash('sha256')
      await hashExistingBytes(existing, finalPath)
      const sha256 = existing.digest('hex')
      if (sha256 === expectedSha256.toLowerCase()) {
        const size = statSync(finalPath).size
        onProgress?.(size, size)
        return { ok: true, sha256 }
      }
      await rm(finalPath, { force: true })
    } catch (error) {
      return { ok: false, reason: 'disk', message: messageOf(error) }
    }
  }

  // With no published hash nothing tells a stale .part from this revision's bytes: start over.
  const existingSize = expectedSha256 !== null && existsSync(partPath) ? statSync(partPath).size : 0

  let response: Response
  try {
    response = await fetch(url, {
      ...(existingSize > 0 ? { headers: { Range: `bytes=${existingSize}-` } } : {}),
      ...(signal ? { signal } : {}),
    })
  } catch (error) {
    if (signal?.aborted) return { ok: false, reason: 'cancelled', message: 'Download cancelled' }
    return { ok: false, reason: 'network', message: messageOf(error) }
  }

  if (response.status === 416) {
    // The .part is already >= the server's file size. If it verifies, it's a
    // complete download that never got renamed; otherwise it's stale — discard
    // and restart from scratch.
    if (expectedSha256 !== null && existsSync(partPath)) {
      try {
        const existingHash = createHash('sha256')
        await hashExistingBytes(existingHash, partPath)
        const sha256 = existingHash.digest('hex')
        if (sha256 === expectedSha256.toLowerCase()) {
          const refusal = await lateRefusal(destDir, partPath, finalPath)
          if (refusal !== null) return { ok: false, ...refusal }
          await rename(partPath, finalPath)
          const size = statSync(finalPath).size
          onProgress?.(size, size)
          return { ok: true, sha256 }
        }
      } catch (error) {
        return { ok: false, reason: 'disk', message: messageOf(error) }
      }
    }
    // A second 416 with no partial left to resume means the server rejects the
    // bare request too — recursing again would spin without bound.
    if (retriedAfter416) {
      return {
        ok: false,
        reason: 'network',
        message: 'Server rejected the range request and no resumable partial remains',
      }
    }
    await rm(partPath, { force: true })
    return downloadAttempt(args, true)
  }

  if (response.status !== 200 && response.status !== 206) {
    return { ok: false, reason: 'network', message: `Unexpected status ${response.status}` }
  }
  if (!response.body) {
    return { ok: false, reason: 'network', message: 'Response had no body' }
  }

  const openRefused = await lateRefusal(destDir, partPath, finalPath)
  if (openRefused !== null) {
    await response.body.cancel().catch(() => {})
    return { ok: false, ...openRefused }
  }

  // A 206 whose range doesn't actually start where our .part ends would splice
  // mismatched bytes onto it, so treat that as a fresh download instead.
  const rangeStart = Number(
    /^bytes\s+(\d+)-/.exec(response.headers.get('content-range') ?? '')?.[1],
  )
  const resuming = existingSize > 0 && response.status === 206 && rangeStart === existingSize
  const hash = createHash('sha256')
  // A missing content-length (chunked transfer) means the total is unknown; -1
  // signals that to the progress UI rather than a 0 that reads as "no bytes".
  const contentLength = response.headers.has('content-length')
    ? Number(response.headers.get('content-length'))
    : -1

  let received = 0
  let total = 0
  let handle: Awaited<ReturnType<typeof open>>

  try {
    if (resuming) {
      await hashExistingBytes(hash, partPath)
      received = existingSize
      total = contentLength < 0 ? -1 : existingSize + contentLength
      handle = await open(partPath, 'a')
    } else {
      // Fresh download, or the server ignored our Range header (200) — start clean.
      if (existsSync(partPath)) await rm(partPath)
      handle = await open(partPath, 'w')
      total = contentLength
    }
  } catch (error) {
    return { ok: false, reason: 'disk', message: messageOf(error) }
  }

  let lastEmitted = 0
  try {
    const reader = response.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      hash.update(value)
      await writeAll(handle, value)
      received += value.byteLength
      if (received - lastEmitted >= PROGRESS_INTERVAL_BYTES) {
        onProgress?.(received, total)
        lastEmitted = received
      }
    }
  } catch (error) {
    // A dropped connection leaves the .part in place so a later call can resume;
    // deletePartial is the cleanup path for an abandoned install. Swallow a close
    // failure so it can't replace the error that actually caused the abort.
    await handle.close().catch(() => {})
    if (signal?.aborted) return { ok: false, reason: 'cancelled', message: 'Download cancelled' }
    if (isDiskError(error) || error instanceof StalledWriteError) {
      return { ok: false, reason: 'disk', message: messageOf(error) }
    }
    return { ok: false, reason: 'network', message: messageOf(error) }
  }

  try {
    await handle.close()
  } catch (error) {
    return { ok: false, reason: 'disk', message: messageOf(error) }
  }

  // The whole file is in: a response that named no length has its size now.
  if (received !== lastEmitted || total < 0) onProgress?.(received, total < 0 ? received : total)

  const sha256 = hash.digest('hex')
  if (expectedSha256 !== null && sha256 !== expectedSha256.toLowerCase()) {
    await rm(partPath, { force: true })
    return {
      ok: false,
      reason: 'hash-mismatch',
      message: 'SHA-256 did not match expected hash',
      sha256,
    }
  }

  const renameRefused = await lateRefusal(destDir, partPath, finalPath)
  if (renameRefused !== null) return { ok: false, ...renameRefused }
  try {
    await rename(partPath, finalPath)
  } catch (error) {
    return { ok: false, reason: 'disk', message: messageOf(error) }
  }

  return { ok: true, sha256 }
}

// Keyed by the source union: a new member fails to compile until it is listed here.
const MANIFEST_SOURCES = {
  catalog: true,
  'hf-id': true,
  'custom-import': true,
} as const satisfies Record<EmbedderManifestInput['source'], true>

function isManifestSource(value: unknown): value is EmbedderManifestInput['source'] {
  return typeof value === 'string' && Object.hasOwn(MANIFEST_SOURCES, value)
}

// An empty prefix is left out of meta.json: it would store a field that changes nothing.
function optionalPrefix(value: unknown, field: string): string | undefined {
  if (value === undefined || value === '') return undefined
  if (typeof value === 'string') return value
  throw new Error(`Invalid manifest ${field}: expected a string`)
}

// The renderer is not trusted: the manifest is rebuilt from checked fields, so no other key
// (an `id`, an `installedAt`) reaches meta.json.
function validatedManifest(manifest: unknown): EmbedderManifestInput {
  if (typeof manifest !== 'object' || manifest === null) {
    throw new Error('Invalid manifest: expected an object')
  }
  const {
    source,
    dim,
    files,
    documentPrefix: rawDocumentPrefix,
    queryPrefix: rawQueryPrefix,
  } = manifest as Record<string, unknown>
  if (!isManifestSource(source)) throw new Error(`Invalid manifest source: ${String(source)}`)
  if (typeof dim !== 'number' || !Number.isInteger(dim) || dim <= 0) {
    throw new Error(`Invalid manifest dim: ${String(dim)}`)
  }
  if (!Array.isArray(files)) {
    throw new Error('Invalid manifest files: expected a list of file names')
  }
  const fileNames: string[] = []
  for (const file of files) {
    // assertSafeFileName's regex would accept a number coerced to its digits.
    if (typeof file !== 'string') {
      throw new Error(`Invalid manifest files: ${String(file)} is not a file name`)
    }
    if (fileNames.includes(file)) throw new Error(`Invalid manifest files: ${file} is listed twice`)
    fileNames.push(assertSafeFileName(file))
  }
  const missing = CORE_LOCAL_FILES.filter((core) => !fileNames.includes(core))
  if (missing.length > 0) {
    throw new Error(`Invalid manifest files: missing ${missing.join(', ')}`)
  }
  const documentPrefix = optionalPrefix(rawDocumentPrefix, 'documentPrefix')
  const queryPrefix = optionalPrefix(rawQueryPrefix, 'queryPrefix')
  // A curated model's prefixes are the catalog's: the resolver ignores a manifest's.
  if (source === 'catalog' && (documentPrefix !== undefined || queryPrefix !== undefined)) {
    throw new Error('Invalid manifest: a catalog install carries no prefixes')
  }
  return {
    source,
    dim,
    files: fileNames,
    ...(documentPrefix === undefined ? {} : { documentPrefix }),
    ...(queryPrefix === undefined ? {} : { queryPrefix }),
  }
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`Invalid attestation ${field}: expected a string`)
  return value
}

const HF_MODEL_PAGE = 'https://huggingface.co/'
const COMMIT_SHA = /^[0-9a-f]{40}$/

function validatedSourceUrl(value: unknown): string {
  const sourceUrl = requireString(value, 'sourceUrl')
  if (
    !sourceUrl.startsWith(HF_MODEL_PAGE) ||
    !isValidModelId(sourceUrl.slice(HF_MODEL_PAGE.length))
  ) {
    throw new Error(`Invalid attestation sourceUrl: ${sourceUrl} is not a Hugging Face model page`)
  }
  return sourceUrl
}

function validatedRevision(value: unknown): string {
  const revision = requireString(value, 'revision')
  if (!COMMIT_SHA.test(revision)) {
    throw new Error(`Invalid attestation revision: ${revision} is not a commit SHA`)
  }
  return revision
}

// Exactly the manifest's files, each with its hash.
function validatedFileHashes(
  value: unknown,
  manifestFiles: readonly string[],
): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid attestation files: expected a record of file hashes')
  }
  const hashes: Record<string, string> = {}
  for (const [name, hash] of Object.entries(value)) {
    if (!manifestFiles.includes(assertSafeFileName(name))) {
      throw new Error(`Invalid attestation files: ${name} is not in the manifest`)
    }
    hashes[name] = assertSha256(hash, name)
  }
  const missing = manifestFiles.filter((name) => !Object.hasOwn(hashes, name))
  if (missing.length > 0) {
    throw new Error(`Invalid attestation files: no hash for ${missing.join(', ')}`)
  }
  return hashes
}

// Hashed here, from the text LICENSE.txt receives (writeFile encodes a string as UTF-8): a hash the
// renderer named could describe any text.
function licenseSha256(licenseText: string | null): string {
  if (licenseText === null) throw new Error('A licensed install needs its license text')
  return createHash('sha256').update(licenseText, 'utf8').digest('hex')
}

// Rebuilt from checked fields, as the manifest is, so no unknown key reaches .attestation.
function validatedAttestation(
  value: unknown,
  manifest: EmbedderManifestInput,
  licenseText: string | null,
): EmbedderAttestation {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Invalid attestation: expected an object')
  }
  const raw = value as Record<string, unknown>
  if (raw.source !== manifest.source) {
    throw new Error(
      `Attestation source ${String(raw.source)} does not match manifest source ${manifest.source}`,
    )
  }
  // The acceptance came before this commit on the same clock: a later one was never accepted.
  const { timestamp } = raw
  if (
    typeof timestamp !== 'number' ||
    !Number.isFinite(timestamp) ||
    timestamp <= 0 ||
    timestamp > Date.now()
  ) {
    throw new Error(`Invalid attestation timestamp: ${String(timestamp)}`)
  }
  switch (manifest.source) {
    case 'catalog':
      return {
        source: 'catalog',
        timestamp,
        licenseSha256: licenseSha256(licenseText),
        sourceUrl: validatedSourceUrl(raw.sourceUrl),
        revision: validatedRevision(raw.revision),
      }
    case 'hf-id': {
      const { licenseKind } = raw
      if (licenseKind !== 'license' && licenseKind !== 'model-card') {
        throw new Error(`Invalid attestation licenseKind: ${String(licenseKind)}`)
      }
      return {
        source: 'hf-id',
        timestamp,
        licenseName: requireString(raw.licenseName, 'licenseName'),
        licenseKind,
        licenseSha256: licenseSha256(licenseText),
        sourceUrl: validatedSourceUrl(raw.sourceUrl),
        revision: validatedRevision(raw.revision),
        files: validatedFileHashes(raw.files, manifest.files),
      }
    }
    case 'custom-import':
      if (raw.userAttested !== true) {
        throw new Error('Invalid attestation: a custom import must be user-attested')
      }
      return {
        source: 'custom-import',
        timestamp,
        userAttested: true,
        files: validatedFileHashes(raw.files, manifest.files),
      }
  }
}

// A custom import fetched no license, so it writes none; every other source agreed to one.
function validatedLicenseText(
  value: unknown,
  source: EmbedderManifestInput['source'],
): string | null {
  if (source === 'custom-import') {
    if (value !== null) throw new Error('A custom import carries no license text')
    return null
  }
  if (typeof value !== 'string') throw new Error(`A ${source} install needs its license text`)
  return value
}

// A commit follows the download or stage that filled the folder; it never makes the folder.
async function prepareInstallFolder(destDir: string, files: readonly string[]): Promise<void> {
  const folder = await inspectForWrite(destDir)
  if (folder === 'absent') throw new Error(`Refusing to install into a missing folder: ${destDir}`)
  if (folder === 'file') throw new Error(`Refusing to install into a file: ${destDir}`)
  if (await holdsManifest(destDir)) {
    throw new Error(`Refusing to install over an installed model: ${destDir}`)
  }
  for (const name of files) {
    if ((await inspectForWrite(join(destDir, name))) !== 'file') {
      throw new Error(`Refusing to install: ${name} is not a file in ${destDir}`)
    }
  }
}

// meta.json is the install's commit marker: a failure before the rename must leave none.
async function commitManifest(destDir: string, meta: Record<string, unknown>): Promise<void> {
  const tempPath = join(destDir, `meta.json.${randomUUID()}.tmp`)
  await writeFile(tempPath, JSON.stringify(meta, null, 2), { flag: 'wx' })
  try {
    await rename(tempPath, join(destDir, 'meta.json'))
  } catch (error) {
    await rm(tempPath, { force: true })
    throw error
  }
}

/** Commits an install into `destDir`. The other fields are the renderer's `EmbedderPersistInstallArgs`,
 *  unchecked: each is validated before anything is written. */
export async function persistInstall(args: {
  destDir: string
  modelId: string
  source: unknown
  licenseText: unknown
  attestation: unknown
  manifest: unknown
}): Promise<void> {
  const manifest = validatedManifest(args.manifest)
  if (args.source !== manifest.source) {
    throw new Error(
      `Install source ${String(args.source)} does not match manifest source ${manifest.source}`,
    )
  }
  const licenseText = validatedLicenseText(args.licenseText, manifest.source)
  const attestation = validatedAttestation(args.attestation, manifest, licenseText)
  const release = claimFolder(args.destDir)
  if (release === null) throw new Error(`Refusing to install: ${args.destDir} is being written`)
  try {
    await prepareInstallFolder(args.destDir, manifest.files)
    const licensePath = join(args.destDir, 'LICENSE.txt')
    const attestationPath = join(args.destDir, '.attestation')
    const targets = [attestationPath, join(args.destDir, 'meta.json')]
    if (licenseText !== null) targets.push(licensePath)
    // Every target is checked before the first write, so a refused link leaves the folder as it was.
    await Promise.all(targets.map((target) => inspectForWrite(target)))
    if (licenseText !== null) await writeFile(licensePath, licenseText)
    await writeFile(attestationPath, JSON.stringify(attestation, null, 2))
    await commitManifest(args.destDir, { id: args.modelId, installedAt: Date.now(), ...manifest })
  } finally {
    release()
  }
}

/**
 * Deletes an abandoned install's folder; one with a regular meta.json is committed and stays
 * (`'kept-installed'`). `beforeDelete` (main evicts the pipeline) runs first. A link is unlinked,
 * never followed. A folder a stage or commit holds is `'claimed'` (it could commit mid-check); one
 * a call of main's or a remove holds is `'busy'` (a reload resets the renderer's hold, not this),
 * and from the eviction to the delete no call starts on it.
 */
export async function deletePartial(
  destDir: string,
  opts: { runExclusive: RunExclusive; beforeDelete?: () => Promise<void> },
): Promise<EmbedderDeletePartialOutcome> {
  const release = claimFolder(destDir)
  if (release === null) return 'claimed'
  try {
    const folder = await lstat(destDir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (folder?.isDirectory() && (await holdsManifest(destDir))) return 'kept-installed'
    const run = await opts.runExclusive(
      destDir,
      async (): Promise<EmbedderDeletePartialOutcome> => {
        await opts.beforeDelete?.()
        if (folder === null) return 'absent'
        // Without recursion rm drops a link itself; a real folder goes whole.
        await rm(destDir, { recursive: folder.isDirectory(), force: true })
        return 'deleted'
      },
    )
    return run.busy ? 'busy' : run.value
  } finally {
    release()
  }
}
