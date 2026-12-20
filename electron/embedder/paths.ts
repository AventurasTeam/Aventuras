import { existsSync, readdirSync, type Stats } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'

import { app } from 'electron'

import { CORE_LOCAL_FILES } from './core-files'
import { isValidModelId, isWritableSidecar } from './import-rules'

// Canon roots the embedders dir at Electron's per-app userData on every desktop
// platform (docs/memory/model-management.md → Storage layout), so models sit next
// to the SQLite DB. userData already carries dev/prod separation (dev sets
// app.setName('aventuras-dev') in main.ts), so this root inherits it for free.
export function embeddersRoot(): string {
  return join(app.getPath('userData'), 'embedders')
}

export function sanitizeModelDirName(id: string): string {
  return id.toLowerCase().replaceAll('/', '--')
}

export function resolveModelDir(root: string, id: string): string {
  const segments = id.split(/[/\\]/)
  if (segments.some((s) => s === '.' || s === '..' || s.length === 0)) {
    throw new Error(`Invalid model id (path traversal): ${id}`)
  }

  const name = sanitizeModelDirName(id)
  if (name.includes(sep) || name.includes('/')) {
    throw new Error(`Invalid model id: ${id}`)
  }

  const rootResolved = resolve(root)
  const dir = resolve(rootResolved, name)
  if (dir !== join(rootResolved, name) || !dir.startsWith(rootResolved + sep)) {
    throw new Error(`Invalid model id (escapes root): ${id}`)
  }

  if (existsSync(rootResolved)) {
    const clash = readdirSync(rootResolved).find(
      (folder) => folder.toLowerCase() === name && folder !== name,
    )
    if (clash) throw new Error(`Model id collides with existing folder: ${clash}`)
  }

  return dir
}

/** `id`'s folder under `root`, userData's embedders/ by default, for an id the import id rule
 *  accepts; a refused id throws, naming it. */
export function requireModelDir(id: string, root?: string): string {
  if (!isValidModelId(id)) {
    throw new Error(`Invalid model id "${id}": not <namespace>/<model> by the id rule`)
  }
  return requireListedModelDir(id, root)
}

/** `requireModelDir` without the id rule: a damaged folder's listed id (its name, `--` read as `/`)
 *  can break the rule, and Remove must still reach it. */
export function requireListedModelDir(id: string, root?: string): string {
  try {
    return resolveModelDir(root ?? embeddersRoot(), id)
  } catch (error) {
    throw new Error(
      `Invalid model id "${id}": ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

// Leading char excludes '.', so '.' / '..' / dotfiles can't be written, and the
// class excludes both separators — join() can then never escape the model dir.
const SAFE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

export function assertSafeFileName(fileName: string): string {
  if (!SAFE_FILE_NAME.test(fileName)) {
    throw new Error(`Invalid file name: ${fileName}`)
  }
  return fileName
}

const DOWNLOADABLE_CORE_FILES: readonly string[] = CORE_LOCAL_FILES

/**
 * A name an install plan downloads: a core file or a sidecar, matched exactly. Every other name
 * throws, the folder's own files among them, also as a case variant (`META.JSON`) or with a
 * trailing dot (`meta.json.`), which a case-insensitive volume or Win32 writes as the file itself.
 */
export function assertDownloadFileName(fileName: string): string {
  if (!DOWNLOADABLE_CORE_FILES.includes(fileName) && !isWritableSidecar(fileName)) {
    throw new Error(`Not a model file a download writes: ${fileName}`)
  }
  return fileName
}

// The renderer is not a trusted principal: it renders remote model-card HTML, so
// a sanitizer bypass must not become "main fetches any origin on demand".
const ALLOWED_DOWNLOAD_ORIGIN = 'https://huggingface.co'

export function assertAllowedDownloadUrl(url: string): string {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error(`Invalid download URL: ${url}`)
  }
  if (parsed.origin !== ALLOWED_DOWNLOAD_ORIGIN) {
    throw new Error(`Download URL origin not allowed: ${parsed.origin}`)
  }
  return url
}

const SHA256_HEX = /^[0-9a-f]{64}$/i

export function assertSha256(value: unknown, fileName: string): string {
  if (typeof value !== 'string' || !SHA256_HEX.test(value)) {
    throw new Error(`Missing or malformed expected SHA-256 for ${fileName}`)
  }
  return value
}

/** A request's expected hash: null passes; a non-null value must be 64 hex digits. */
export function assertOptionalSha256(value: unknown, fileName: string): string | null {
  return value === null ? null : assertSha256(value, fileName)
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

/** The guard's own refusal, told apart from a failing disk. */
export class UnsafeWriteTargetError extends Error {}

/**
 * What a write lands on, read by lstat so a link is never followed. A link or special file throws
 * `UnsafeWriteTargetError`: writing through it would carry the bytes outside the embedders root.
 */
export async function inspectForWrite(path: string): Promise<'absent' | 'file' | 'directory'> {
  let stats: Stats
  try {
    stats = await lstat(path)
  } catch (error) {
    if (isMissing(error)) return 'absent'
    throw error
  }
  if (stats.isSymbolicLink()) {
    throw new UnsafeWriteTargetError(`Refusing to write through a symbolic link: ${path}`)
  }
  if (stats.isFile()) return 'file'
  if (stats.isDirectory()) return 'directory'
  throw new UnsafeWriteTargetError(`Refusing to write through a special file: ${path}`)
}

/** Whether `dir` is a real folder holding a regular meta.json: a committed install, as every scan
 *  reads one. A link to either reads as false. */
export async function holdsManifest(dir: string): Promise<boolean> {
  try {
    if (!(await lstat(dir)).isDirectory()) return false
    return (await lstat(join(dir, 'meta.json'))).isFile()
  } catch (error) {
    if (isMissing(error)) return false
    throw error
  }
}
