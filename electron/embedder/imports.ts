import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, realpath, rm, stat, type FileHandle } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'

import { claimFolder } from './folder-claims'
import {
  IMPORT_JSON_FILES,
  importSetProblem,
  isValidModelId,
  type ImportSetProblem,
} from './import-rules'
import { embeddersRoot, holdsManifest, inspectForWrite, requireModelDir } from './paths'
import { evictPipeline } from './service'
import { messageOf } from './thrown'
import type { EmbedderBridge } from './types'

type PickResult = Awaited<ReturnType<EmbedderBridge['pickImportFiles']>>
type StageResult = Awaited<ReturnType<EmbedderBridge['stageImport']>>

/** The name the user picked, and the resolved path main copies from. */
type PickedFile = { name: string; path: string; sizeBytes: number }

type ShowOpenDialog = (opts: {
  properties: ('openFile' | 'multiSelections' | 'noResolveAliases')[]
}) => Promise<{ canceled: boolean; filePaths: string[] }>

const GRAPH_FILE = 'model.onnx'

function refused(message: string): StageResult {
  return { ok: false, reason: 'invalid-request', message }
}

// macOS and Windows volumes are case-insensitive by default: a recased path is the same file.
function isInside(root: string, path: string): boolean {
  const fold = (value: string): string =>
    process.platform === 'linux' ? value : value.toLowerCase()
  return fold(path) === fold(root) || fold(path).startsWith(fold(root) + sep)
}

// The root may not exist before the first install; nothing can resolve into it then.
async function realRootOf(root: string): Promise<string> {
  const resolved = resolve(root)
  try {
    return await realpath(resolved)
  } catch {
    return resolved
  }
}

function describeProblem(problem: ImportSetProblem): string {
  switch (problem.kind) {
    case 'graph-count':
      return `Pick exactly one .onnx graph; the pick holds ${problem.count}`
    case 'missing':
      return `The pick lacks ${problem.files.join(', ')}`
    case 'unexpected':
      return `The pick holds files an install can't use: ${problem.files.join(', ')}`
  }
}

function compareNames(a: string, b: string): number {
  if (a < b) return -1
  return a > b ? 1 : 0
}

/** Manifest order: the graph as model.onnx, the sidecars by name, then the three JSON files. */
function stagingPlan(files: readonly PickedFile[]): { source: PickedFile; fileName: string }[] {
  const rank = (name: string): number => {
    if (name.endsWith('.onnx')) return 0
    const json = IMPORT_JSON_FILES.indexOf(name)
    return json === -1 ? 1 : 2 + json
  }
  return [...files]
    .sort((a, b) => rank(a.name) - rank(b.name) || compareNames(a.name, b.name))
    .map((source) => ({
      source,
      fileName: source.name.endsWith('.onnx') ? GRAPH_FILE : source.name,
    }))
}

// A short write leaves the rest of the chunk to write: the hash must describe the bytes on disk.
async function writeAll(output: FileHandle, bytes: Buffer): Promise<void> {
  let offset = 0
  while (offset < bytes.length) {
    const { bytesWritten } = await output.write(bytes, offset, bytes.length - offset)
    if (bytesWritten <= 0) throw new Error('A write to the import folder made no progress')
    offset += bytesWritten
  }
}

async function copyHashing(
  source: PickedFile,
  target: string,
  root: string,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted()
  // Re-resolved: the picked path could have been swapped for a link since the pick.
  const real = await realpath(source.path)
  if (isInside(root, real)) throw new Error(`${source.name} is inside the embedders folder`)
  if (!(await stat(real)).isFile()) throw new Error(`${source.name} is not a regular file`)
  const hash = createHash('sha256')
  const input = await open(real, 'r')
  try {
    // `wx` never writes through a link placed in the folder after it was cleared.
    const output = await open(target, 'wx')
    try {
      // A stream built on an aborted signal emits an error no `for await` catches (Node 24).
      signal.throwIfAborted()
      for await (const chunk of input.createReadStream({ signal, autoClose: false })) {
        hash.update(chunk as Buffer)
        await writeAll(output, chunk as Buffer)
      }
    } finally {
      await output.close()
    }
  } finally {
    await input.close()
  }
  signal.throwIfAborted()
  return hash.digest('hex')
}

/**
 * Custom-import picks, owned by main: the renderer holds an opaque handle, never a path.
 * `root` defaults to userData's embedders/. `isFolderBusy` is main's own count of embedder calls on
 * a folder: a renderer reload resets the renderer's hold, not this, so a stage checks it too.
 */
export function createImportPicks(deps: {
  root?: string
  showOpenDialog: ShowOpenDialog
  isFolderBusy: (dir: string) => boolean
}): {
  pick(senderId: number): ReturnType<EmbedderBridge['pickImportFiles']>
  stage(senderId: number, args: unknown): ReturnType<EmbedderBridge['stageImport']>
  cancelStage(senderId: number, modelId: string): void
  release(senderId: number, handle: string): void
  releaseFor(senderId: number): void
} {
  // Resolved per call: main builds this before `app.setName` has fixed the userData path.
  const rootOf = (): string => deps.root ?? embeddersRoot()
  const picks = new Map<string, { senderId: number; files: readonly PickedFile[] }>()
  const staging = new Map<string, { senderId: number; controller: AbortController }>()
  // Picks still in the OS dialog, per sender: a document that goes meanwhile marks its picks stale.
  const pending = new Map<number, Set<{ stale: boolean }>>()

  async function pick(senderId: number): Promise<PickResult> {
    const attempt = { stale: false }
    const senderPicks = pending.get(senderId) ?? new Set()
    pending.set(senderId, senderPicks)
    senderPicks.add(attempt)
    try {
      // macOS would hand back a link's target: the Hugging Face cache's snapshot files are links.
      const chosen = await deps.showOpenDialog({
        properties: ['openFile', 'multiSelections', 'noResolveAliases'],
      })
      if (chosen.canceled || chosen.filePaths.length === 0) return { ok: true, pick: null }
      const root = await realRootOf(rootOf())
      const files: PickedFile[] = []
      for (const picked of chosen.filePaths) {
        const name = basename(picked)
        const path = await realpath(picked)
        if (isInside(root, path)) {
          return {
            ok: false,
            message: `${name} is inside the embedders folder; pick files from elsewhere`,
          }
        }
        const info = await stat(path)
        if (!info.isFile()) return { ok: false, message: `${name} is not a regular file` }
        files.push({ name, path, sizeBytes: info.size })
      }
      // Its paths would outlive the document that asked for them.
      if (attempt.stale) return { ok: true, pick: null }
      const handle = randomUUID()
      picks.set(handle, { senderId, files })
      return {
        ok: true,
        pick: { handle, files: files.map(({ name, sizeBytes }) => ({ name, sizeBytes })) },
      }
    } catch (error) {
      return { ok: false, message: messageOf(error) }
    } finally {
      senderPicks.delete(attempt)
      if (senderPicks.size === 0 && pending.get(senderId) === senderPicks) pending.delete(senderId)
    }
  }

  async function stageInto(
    dir: string,
    modelId: string,
    files: readonly PickedFile[],
    signal: AbortSignal,
  ): Promise<StageResult> {
    try {
      if ((await inspectForWrite(dir)) === 'file') {
        return refused(`The folder for "${modelId}" is a file`)
      }
      if (await holdsManifest(dir)) return refused(`"${modelId}" is already installed`)
    } catch (error) {
      return refused(messageOf(error))
    }
    const inUse = refused(
      `"${modelId}" is in use: an embedder call is running on its folder. Try again in a moment.`,
    )
    if (deps.isFolderBusy(dir)) return inUse
    const root = await realRootOf(rootOf())
    try {
      // A leftover partial: no scan lists it, and a session cached on it would outlive its files.
      await evictPipeline(dir)
      if (deps.isFolderBusy(dir)) return inUse
      await rm(dir, { recursive: true, force: true })
      await mkdir(dir, { recursive: true })
      const staged: { fileName: string; sha256: string }[] = []
      for (const { source, fileName } of stagingPlan(files)) {
        staged.push({
          fileName,
          sha256: await copyHashing(source, join(dir, fileName), root, signal),
        })
      }
      return { ok: true, files: staged }
    } catch (error) {
      await rm(dir, { recursive: true, force: true }).catch((cleanupError: unknown) => {
        console.warn(`[embedder] removing the failed import's folder ${dir} failed:`, cleanupError)
      })
      if (signal.aborted) return { ok: false, reason: 'cancelled', message: 'Import cancelled' }
      return { ok: false, reason: 'disk', message: messageOf(error) }
    }
  }

  async function stage(senderId: number, args: unknown): Promise<StageResult> {
    const { handle, modelId } = (args ?? {}) as { handle?: unknown; modelId?: unknown }
    if (typeof handle !== 'string' || typeof modelId !== 'string') {
      return refused('handle and modelId must be strings')
    }
    const picked = picks.get(handle)
    if (picked === undefined || picked.senderId !== senderId) {
      return refused('Unknown or released import pick')
    }
    if (!isValidModelId(modelId)) return refused(`Invalid model id "${modelId}"`)
    let dir: string
    try {
      dir = requireModelDir(modelId, rootOf())
    } catch (error) {
      return refused(messageOf(error))
    }
    const problem = importSetProblem(picked.files)
    if (problem !== null) return refused(describeProblem(problem))
    if (staging.has(dir)) return refused(`"${modelId}" is already being imported`)
    const releaseFolder = claimFolder(dir)
    if (releaseFolder === null) return refused(`"${modelId}" is being installed`)
    const controller = new AbortController()
    staging.set(dir, { senderId, controller })
    try {
      return await stageInto(dir, modelId, picked.files, controller.signal)
    } finally {
      staging.delete(dir)
      releaseFolder()
    }
  }

  function cancelStage(senderId: number, modelId: string): void {
    let dir: string
    try {
      dir = requireModelDir(modelId, rootOf())
    } catch {
      return
    }
    const running = staging.get(dir)
    if (running?.senderId === senderId) running.controller.abort()
  }

  function release(senderId: number, handle: string): void {
    if (picks.get(handle)?.senderId === senderId) picks.delete(handle)
  }

  function releaseFor(senderId: number): void {
    for (const attempt of pending.get(senderId) ?? []) attempt.stale = true
    pending.delete(senderId)
    for (const [handle, picked] of picks) {
      if (picked.senderId === senderId) picks.delete(handle)
    }
    // The folder stays claimed until the aborted stage's cleanup has run: stage releases it then.
    for (const running of staging.values()) {
      if (running.senderId === senderId) running.controller.abort()
    }
  }

  return { pick, stage, cancelStage, release, releaseFor }
}
