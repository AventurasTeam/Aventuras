import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { mkdir, open, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { CORE_LOCAL_FILES } from './core-files'
import { assertSafeFileName } from './paths'
import type { EmbedderAttestation, EmbedderDownloadReason, EmbedderManifestInput } from './types'

export type DownloadResult =
  | { ok: true }
  | { ok: false; reason: EmbedderDownloadReason; message: string }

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

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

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
      if (existing.digest('hex') === expectedSha256.toLowerCase()) {
        const size = statSync(finalPath).size
        onProgress?.(size, size)
        return { ok: true }
      }
      await rm(finalPath, { force: true })
    } catch (error) {
      return { ok: false, reason: 'disk', message: messageOf(error) }
    }
  }

  const existingSize = existsSync(partPath) ? statSync(partPath).size : 0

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
        if (existingHash.digest('hex') === expectedSha256.toLowerCase()) {
          await rename(partPath, finalPath)
          return { ok: true }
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
      await handle.write(value)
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
    if (isDiskError(error)) return { ok: false, reason: 'disk', message: messageOf(error) }
    return { ok: false, reason: 'network', message: messageOf(error) }
  }

  try {
    await handle.close()
  } catch (error) {
    return { ok: false, reason: 'disk', message: messageOf(error) }
  }

  if (received !== lastEmitted) onProgress?.(received, total)

  if (expectedSha256 !== null && hash.digest('hex') !== expectedSha256.toLowerCase()) {
    await rm(partPath, { force: true })
    return { ok: false, reason: 'hash-mismatch', message: 'SHA-256 did not match expected hash' }
  }

  try {
    await rename(partPath, finalPath)
  } catch (error) {
    return { ok: false, reason: 'disk', message: messageOf(error) }
  }

  return { ok: true }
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

function optionalPrefix(value: unknown, field: string): string | undefined {
  if (value === undefined || typeof value === 'string') return value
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
    fileNames.push(assertSafeFileName(file))
  }
  const missing = CORE_LOCAL_FILES.filter((core) => !fileNames.includes(core))
  if (missing.length > 0) {
    throw new Error(`Invalid manifest files: missing ${missing.join(', ')}`)
  }
  const documentPrefix = optionalPrefix(rawDocumentPrefix, 'documentPrefix')
  const queryPrefix = optionalPrefix(rawQueryPrefix, 'queryPrefix')
  return {
    source,
    dim,
    files: fileNames,
    ...(documentPrefix === undefined ? {} : { documentPrefix }),
    ...(queryPrefix === undefined ? {} : { queryPrefix }),
  }
}

export async function persistInstall(args: {
  destDir: string
  modelId: string
  licenseText: string
  attestation: EmbedderAttestation
  manifest: EmbedderManifestInput
}): Promise<void> {
  const manifest = validatedManifest(args.manifest)
  const installedAt = args.attestation.timestamp
  if (!Number.isFinite(installedAt)) {
    throw new Error(`Invalid attestation timestamp: ${String(installedAt)}`)
  }
  await mkdir(args.destDir, { recursive: true })
  await writeFile(join(args.destDir, 'LICENSE.txt'), args.licenseText)
  await writeFile(join(args.destDir, '.attestation'), JSON.stringify(args.attestation, null, 2))
  // meta.json is the install's commit marker: a failure before the rename must leave none.
  const tempPath = join(args.destDir, `meta.json.${randomUUID()}.tmp`)
  await writeFile(tempPath, JSON.stringify({ id: args.modelId, installedAt, ...manifest }, null, 2))
  try {
    await rename(tempPath, join(args.destDir, 'meta.json'))
  } catch (error) {
    await rm(tempPath, { force: true })
    throw error
  }
}

export async function deletePartial(destDir: string): Promise<void> {
  await rm(destDir, { recursive: true, force: true })
}
