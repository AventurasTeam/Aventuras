import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'

import { persistInstall } from './downloads'
import { embedderCallHandlers, type RunExclusive } from './handlers'
import { createImportPicks } from './imports'
import { __setPipelineFactoryForTest } from './service'
import type { EmbedderBridge } from './types'
import { mainLog } from '../observability/logger'

// paths.ts imports electron's app for the default root; every test passes its own.
vi.mock('electron', () => ({ app: {} }))

const fsHook = vi.hoisted(() => ({
  failRm: null as ((path: string) => boolean) | null,
  // While set, a writeFile waits on it: holds a persist mid-commit.
  holdWrites: null as Promise<void> | null,
  writesHeld: 0,
  // Runs once a mkdir has made its folder: plants what a racing writer could.
  afterMkdir: null as ((path: string) => void) | null,
  // While set, an open of a file for a new write ('wx') waits on it once the file exists.
  holdCreates: null as Promise<void> | null,
  createsHeld: 0,
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const rm = actual.rm as (path: string, options?: object) => Promise<void>
  const writeFile = actual.writeFile as (...args: unknown[]) => Promise<void>
  const mkdir = actual.mkdir as (path: string, options?: object) => Promise<unknown>
  const open = actual.open as (path: string, flags?: string) => Promise<unknown>
  return {
    ...actual,
    mkdir: async (path: string, options?: object): Promise<unknown> => {
      const made = await mkdir(path, options)
      fsHook.afterMkdir?.(path)
      return made
    },
    open: async (path: string, flags?: string): Promise<unknown> => {
      const handle = await open(path, flags)
      if (flags === 'wx' && fsHook.holdCreates !== null) {
        fsHook.createsHeld += 1
        await fsHook.holdCreates
      }
      return handle
    },
    writeFile: async (...args: unknown[]): Promise<void> => {
      if (fsHook.holdWrites !== null) {
        fsHook.writesHeld += 1
        await fsHook.holdWrites
      }
      return writeFile(...args)
    },
    rm: async (path: string, options?: object): Promise<void> => {
      if (fsHook.failRm?.(path)) throw new Error('EBUSY: resource busy or locked')
      return rm(path, options)
    },
  }
})

const MODEL_ID = 'acme/minilm-import'
const DIR_NAME = 'acme--minilm-import'

const SOURCE_FILES: Record<string, string | Buffer> = {
  'model_quantized.onnx': 'graph bytes',
  'model_quantized.onnx_data': 'external weights',
  'config.json': '{"model_type":"bert"}',
  'tokenizer.json': '{"version":"1.0"}',
  'tokenizer_config.json': '{"model_max_length":512}',
}

/** A pick in no manifest order: JSON files first (out of their own order too), the two sidecars
 *  in reverse name order, the graph last. */
const UNORDERED_FILES: Record<string, string | Buffer> = {
  'tokenizer_config.json': SOURCE_FILES['tokenizer_config.json'],
  'config.json': SOURCE_FILES['config.json'],
  'tokenizer.json': SOURCE_FILES['tokenizer.json'],
  'model_quantized.onnx_data_1': 'more external weights',
  'model_quantized.onnx_data': SOURCE_FILES['model_quantized.onnx_data'],
  'model_quantized.onnx': SOURCE_FILES['model_quantized.onnx'],
}

const tempDirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  vi.restoreAllMocks()
  fsHook.failRm = null
  fsHook.holdWrites = null
  fsHook.writesHeld = 0
  fsHook.afterMkdir = null
  fsHook.holdCreates = null
  fsHook.createsHeld = 0
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const sha = (bytes: string | Buffer): string => createHash('sha256').update(bytes).digest('hex')

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== key))
}

/** Picked files in a folder outside the root, in the record's order. */
function sourceSet(files: Record<string, string | Buffer> = SOURCE_FILES): {
  dir: string
  paths: string[]
} {
  const dir = tempDir('import-source-')
  const paths = Object.entries(files).map(([name, content]) => {
    writeFileSync(join(dir, name), content)
    return join(dir, name)
  })
  return { dir, paths }
}

// No call or delete holds the folder.
const alone: RunExclusive = async (_dir, work) => ({ busy: false, value: await work() })

function createPicks(
  filePaths: string[],
  opts: { root?: string; canceled?: boolean; runExclusive?: RunExclusive } = {},
) {
  const root = opts.root ?? tempDir('import-root-')
  const showOpenDialog = vi.fn(
    async (_opts: { properties: ('openFile' | 'multiSelections' | 'noResolveAliases')[] }) => ({
      canceled: opts.canceled ?? false,
      filePaths,
    }),
  )
  const runExclusive = opts.runExclusive ?? alone
  return { root, showOpenDialog, picks: createImportPicks({ root, showOpenDialog, runExclusive }) }
}

async function pickHandle(
  picks: ReturnType<typeof createImportPicks>,
  senderId = 1,
): Promise<string> {
  const result = await picks.pick(senderId)
  if (!result.ok || result.pick === null) {
    throw new Error(`expected a pick, got ${JSON.stringify(result)}`)
  }
  return result.pick.handle
}

/** The set with a 16 MiB graph and sidecar, so a copy is still running when a test cancels it. */
function largeSourceSet(): { dir: string; paths: string[] } {
  const large = Buffer.alloc(16 * 1024 * 1024, 7)
  return sourceSet({
    ...SOURCE_FILES,
    'model_quantized.onnx': large,
    'model_quantized.onnx_data': large,
  })
}

// Yields to I/O between checks, so a copy in flight advances while this polls.
async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 100_000 && !ready(); i += 1) {
    await new Promise((resolve) => setImmediate(resolve))
  }
  if (!ready()) throw new Error('the condition never held')
}

describe('import pick', () => {
  it('returns names, sizes and a handle, and never a path', async () => {
    const { dir, paths } = sourceSet()
    const { picks, showOpenDialog } = createPicks(paths)

    const result = await picks.pick(1)

    // macOS resolves a picked link to its target unless told not to; the link's name is the file's.
    expect(showOpenDialog).toHaveBeenCalledWith({
      properties: ['openFile', 'multiSelections', 'noResolveAliases'],
    })
    expect(result).toEqual({
      ok: true,
      pick: {
        handle: expect.any(String),
        files: Object.entries(SOURCE_FILES).map(([name, content]) => ({
          name,
          sizeBytes: Buffer.byteLength(content),
        })),
      },
    })
    expect(JSON.stringify(result)).not.toContain(dir)
  })

  it('returns no pick when the user cancels the dialog', async () => {
    const { picks } = createPicks([], { canceled: true })

    await expect(picks.pick(1)).resolves.toEqual({ ok: true, pick: null })
  })

  it('refuses a file inside the embedders root, picked directly or through a link', async () => {
    const root = tempDir('import-root-')
    mkdirSync(join(root, 'xenova--all-minilm-l6-v2'))
    const inside = join(root, 'xenova--all-minilm-l6-v2', 'config.json')
    writeFileSync(inside, '{}')
    const link = join(tempDir('import-source-'), 'config.json')
    symlinkSync(inside, link)

    for (const picked of [inside, link]) {
      const { picks } = createPicks([picked], { root })
      await expect(picks.pick(1)).resolves.toMatchObject({ ok: false })
    }
  })
})

describe('import stage', () => {
  it('copies by handle with the graph renamed model.onnx and the sidecars kept, returning each SHA-256 in manifest order', async () => {
    const { paths } = sourceSet(UNORDERED_FILES)
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)

    const result = await picks.stage(1, { handle, modelId: MODEL_ID })

    expect(result).toEqual({
      ok: true,
      files: [
        { fileName: 'model.onnx', sha256: sha(SOURCE_FILES['model_quantized.onnx']) },
        {
          fileName: 'model_quantized.onnx_data',
          sha256: sha(SOURCE_FILES['model_quantized.onnx_data']),
        },
        {
          fileName: 'model_quantized.onnx_data_1',
          sha256: sha('more external weights'),
        },
        { fileName: 'config.json', sha256: sha(SOURCE_FILES['config.json']) },
        { fileName: 'tokenizer.json', sha256: sha(SOURCE_FILES['tokenizer.json']) },
        { fileName: 'tokenizer_config.json', sha256: sha(SOURCE_FILES['tokenizer_config.json']) },
      ],
    })
    const dir = join(root, DIR_NAME)
    expect(readdirSync(dir).sort()).toEqual([
      'config.json',
      'model.onnx',
      'model_quantized.onnx_data',
      'model_quantized.onnx_data_1',
      'tokenizer.json',
      'tokenizer_config.json',
    ])
    expect(readFileSync(join(dir, 'model.onnx'), 'utf8')).toBe('graph bytes')
  })

  // The Hugging Face cache's snapshot files are links to hash-named blobs.
  it("keeps a linked file's own name and copies its target's bytes", async () => {
    const { paths } = sourceSet(without(SOURCE_FILES, 'model_quantized.onnx'))
    const blobs = tempDir('import-blobs-')
    writeFileSync(join(blobs, '3f9c0a'), 'blob graph')
    const linked = join(tempDir('import-snapshot-'), 'model_quantized.onnx')
    symlinkSync(join(blobs, '3f9c0a'), linked)
    const { picks } = createPicks([linked, ...paths])

    const picked = await picks.pick(1)
    if (!picked.ok || picked.pick === null) throw new Error('expected a pick')
    expect(picked.pick.files[0]).toEqual({ name: 'model_quantized.onnx', sizeBytes: 10 })

    const result = await picks.stage(1, { handle: picked.pick.handle, modelId: MODEL_ID })
    if (!result.ok) throw new Error(`expected a stage, got ${result.message}`)
    expect(result.files[0]).toEqual({ fileName: 'model.onnx', sha256: sha('blob graph') })
  })

  it('refuses an unknown or released handle and creates no folder', async () => {
    const { paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    picks.release(1, handle)

    for (const candidate of ['no-such-handle', handle]) {
      await expect(picks.stage(1, { handle: candidate, modelId: MODEL_ID })).resolves.toMatchObject(
        {
          ok: false,
          reason: 'invalid-request',
        },
      )
    }
    expect(readdirSync(root)).toEqual([])
  })

  it.each([
    '../escape',
    'acme/../escape',
    'acme/model.',
    '.acme/model',
    'acme/a/b',
    'acme/my model',
    'acme',
  ])('refuses the id %s and creates no folder', async (modelId) => {
    const { paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)

    await expect(picks.stage(1, { handle, modelId })).resolves.toMatchObject({
      ok: false,
      reason: 'invalid-request',
    })
    expect(readdirSync(root)).toEqual([])
  })

  it.each<[string, Record<string, string | Buffer>]>([
    ['two graphs', { ...SOURCE_FILES, 'model.onnx': 'fp32 graph' }],
    ['no tokenizer.json', without(SOURCE_FILES, 'tokenizer.json')],
    ['a file an install cannot use', { ...SOURCE_FILES, 'README.md': '# card' }],
  ])('refuses a pick with %s and creates no folder', async (_label, files) => {
    const { paths } = sourceSet(files)
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({
      ok: false,
      reason: 'invalid-request',
    })
    expect(readdirSync(root)).toEqual([])
  })

  it('clears a leftover partial under the id before staging', async () => {
    const { paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    mkdirSync(join(root, DIR_NAME))
    writeFileSync(join(root, DIR_NAME, 'model.onnx.part'), 'abandoned download')
    const handle = await pickHandle(picks)

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({ ok: true })

    expect(readdirSync(join(root, DIR_NAME))).not.toContain('model.onnx.part')
  })

  it('refuses a folder holding meta.json and leaves the install untouched', async () => {
    const { paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const dir = join(root, DIR_NAME)
    mkdirSync(dir)
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ id: MODEL_ID }))
    writeFileSync(join(dir, 'model.onnx'), 'installed weights')
    const handle = await pickHandle(picks)

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({
      ok: false,
      reason: 'invalid-request',
    })
    expect(readdirSync(dir).sort()).toEqual(['meta.json', 'model.onnx'])
    expect(readFileSync(join(dir, 'model.onnx'), 'utf8')).toBe('installed weights')
  })

  it('refuses a staging folder that is a link and writes nothing through it', async () => {
    const { paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const outside = tempDir('import-outside-')
    symlinkSync(outside, join(root, DIR_NAME))
    const handle = await pickHandle(picks)

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({
      ok: false,
      reason: 'invalid-request',
    })
    expect(readdirSync(outside)).toEqual([])
  })

  it('refuses a picked file swapped for a link into the embedders folder after the pick', async () => {
    const { dir: sourceDir, paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    mkdirSync(join(root, 'acme--installed'))
    writeFileSync(join(root, 'acme--installed', 'config.json'), '{"installed":true}')
    rmSync(join(sourceDir, 'config.json'))
    symlinkSync(join(root, 'acme--installed', 'config.json'), join(sourceDir, 'config.json'))

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toEqual({
      ok: false,
      reason: 'disk',
      message: 'config.json is inside the embedders folder',
    })
    expect(existsSync(join(root, DIR_NAME))).toBe(false)
  })

  it('refuses a picked file replaced by a folder after the pick', async () => {
    const { dir: sourceDir, paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    rmSync(join(sourceDir, 'tokenizer.json'))
    mkdirSync(join(sourceDir, 'tokenizer.json'))

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toEqual({
      ok: false,
      reason: 'disk',
      message: 'tokenizer.json is not a regular file',
    })
    expect(existsSync(join(root, DIR_NAME))).toBe(false)
  })

  it('never writes through a link planted in the folder after its clear', async () => {
    const { paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    const dir = join(root, DIR_NAME)
    const victim = join(tempDir('import-outside-'), 'victim.onnx')
    writeFileSync(victim, 'untouched')
    fsHook.afterMkdir = (path) => {
      if (path === dir) symlinkSync(victim, join(dir, 'model.onnx'))
    }

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({
      ok: false,
      reason: 'disk',
      message: expect.stringContaining('EEXIST'),
    })
    expect(readFileSync(victim, 'utf8')).toBe('untouched')
  })

  it('deletes the folder when a copy fails part way', async () => {
    // Picked first, tokenizer_config.json copies last, after the graph and the sidecars land.
    const { dir: sourceDir, paths } = sourceSet(UNORDERED_FILES)
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    rmSync(join(sourceDir, 'tokenizer_config.json'))

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({
      ok: false,
      reason: 'disk',
    })
    expect(existsSync(join(root, DIR_NAME))).toBe(false)
  })

  it('writes every byte of a chunk the disk takes in short writes, hashing what lands', async () => {
    const { paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    const probe = await open(paths[0], 'r')
    const prototype = Object.getPrototypeOf(probe) as FileHandle
    await probe.close()
    const write = prototype.write as (
      this: FileHandle,
      buffer: Buffer,
      offset: number,
      length: number,
    ) => Promise<{ bytesWritten: number; buffer: Buffer }>
    vi.spyOn(prototype, 'write').mockImplementation(function (
      this: FileHandle,
      buffer: Buffer,
      offset = 0,
      length = buffer.length - offset,
    ) {
      return write.call(this, buffer, offset, Math.min(length, 3))
    } as FileHandle['write'])

    const result = await picks.stage(1, { handle, modelId: MODEL_ID })

    expect(result).toMatchObject({ ok: true })
    const dir = join(root, DIR_NAME)
    expect(readFileSync(join(dir, 'model.onnx'), 'utf8')).toBe('graph bytes')
    expect(readFileSync(join(dir, 'tokenizer_config.json'), 'utf8')).toBe(
      '{"model_max_length":512}',
    )
    expect(result.ok && result.files[0]).toEqual({
      fileName: 'model.onnx',
      sha256: sha('graph bytes'),
    })
  })

  it('fails the stage and deletes the folder when a write makes no progress', async () => {
    const { paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    const probe = await open(paths[0], 'r')
    const prototype = Object.getPrototypeOf(probe) as FileHandle
    await probe.close()
    // A second write means the guard let the copy retry: fail it loudly rather than loop.
    const writes = vi.spyOn(prototype, 'write').mockImplementation((async (buffer: Buffer) => {
      if (writes.mock.calls.length > 1) throw new Error('written again after no progress')
      return { bytesWritten: 0, buffer }
    }) as unknown as FileHandle['write'])

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toEqual({
      ok: false,
      reason: 'disk',
      message: 'A write to the model folder made no progress',
    })
    expect(writes).toHaveBeenCalledTimes(1)
    expect(existsSync(join(root, DIR_NAME))).toBe(false)
  })

  it("logs a folder it can't remove after a failed copy and still reports the copy's failure", async () => {
    const { dir: sourceDir, paths } = sourceSet(UNORDERED_FILES)
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    rmSync(join(sourceDir, 'tokenizer_config.json'))
    const dir = join(root, DIR_NAME)
    // Only the cleanup fails: the clear before the copy runs while no graph is staged.
    fsHook.failRm = (path) => path === dir && existsSync(join(dir, 'model.onnx'))
    const warn = vi.spyOn(mainLog, 'warn').mockImplementation(() => {})

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({
      ok: false,
      reason: 'disk',
      message: expect.stringContaining('tokenizer_config.json'),
    })
    expect(warn).toHaveBeenCalledWith('embedder.import_cleanup_failed', {
      dir,
      error: 'EBUSY: resource busy or locked',
    })
  })

  // The graph's target open is held until the cancel lands, so it lands before the read stream exists.
  it('stops a copy cancelled as a file opens and deletes the folder, refusing a second stage meanwhile', async () => {
    const { paths } = largeSourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    const dir = join(root, DIR_NAME)
    const probe = await open(paths[0], 'r')
    const reads = vi.spyOn(Object.getPrototypeOf(probe) as FileHandle, 'createReadStream')
    await probe.close()
    let release = () => {}
    fsHook.holdCreates = new Promise<void>((resolve) => {
      release = resolve
    })

    const staging = picks.stage(1, { handle, modelId: MODEL_ID })
    await until(() => fsHook.createsHeld > 0)
    expect(existsSync(join(dir, 'model.onnx'))).toBe(true)
    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({
      ok: false,
      reason: 'invalid-request',
    })
    picks.cancelStage(1, MODEL_ID)
    fsHook.holdCreates = null
    release()

    await expect(staging).resolves.toEqual({
      ok: false,
      reason: 'cancelled',
      message: 'Import cancelled',
    })
    expect(reads).not.toHaveBeenCalled()
    expect(existsSync(dir)).toBe(false)
  })

  it('aborts a copy cancelled mid-file and deletes the folder', async () => {
    const { paths } = largeSourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    const dir = join(root, DIR_NAME)
    // Every copy writes through a FileHandle, so a write after the cancel means the copy ran on.
    const probe = await open(paths[0], 'r')
    const writes = vi.spyOn(Object.getPrototypeOf(probe), 'write')
    await probe.close()

    const staging = picks.stage(1, { handle, modelId: MODEL_ID })
    await until(() => writes.mock.calls.length > 0)
    picks.cancelStage(1, MODEL_ID)
    const writesAtCancel = writes.mock.calls.length

    await expect(staging).resolves.toEqual({
      ok: false,
      reason: 'cancelled',
      message: 'Import cancelled',
    })
    // At most the chunk in flight lands; the rest of the 16 MiB graph is never copied.
    expect(writes.mock.calls.length - writesAtCancel).toBeLessThanOrEqual(1)
    expect(existsSync(dir)).toBe(false)
  })

  // A failed smoke test sends the user back to pick another provider and import again.
  it('stages again from the same pick after a staged and after a cancelled stage', async () => {
    const { paths } = largeSourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    const dir = join(root, DIR_NAME)

    const probe = await open(paths[0], 'r')
    const writes = vi.spyOn(Object.getPrototypeOf(probe), 'write')
    await probe.close()

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({ ok: true })
    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({ ok: true })
    const writesBefore = writes.mock.calls.length
    const cancelled = picks.stage(1, { handle, modelId: MODEL_ID })
    await until(() => writes.mock.calls.length > writesBefore)
    picks.cancelStage(1, MODEL_ID)
    await expect(cancelled).resolves.toMatchObject({ ok: false, reason: 'cancelled' })

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({ ok: true })
    expect(readdirSync(dir).sort()).toEqual([
      'config.json',
      'model.onnx',
      'model_quantized.onnx_data',
      'tokenizer.json',
      'tokenizer_config.json',
    ])
  })
})

describe('import pick lifetime', () => {
  it("drops one window's picks when it goes and keeps another's", async () => {
    const { paths } = sourceSet()
    const { picks } = createPicks(paths)
    const first = await pickHandle(picks, 1)
    const second = await pickHandle(picks, 2)

    picks.releaseFor(1)

    await expect(picks.stage(1, { handle: first, modelId: MODEL_ID })).resolves.toMatchObject({
      ok: false,
      reason: 'invalid-request',
    })
    await expect(picks.stage(2, { handle: second, modelId: MODEL_ID })).resolves.toMatchObject({
      ok: true,
    })
  })
})

describe('a pick pending across a navigation', () => {
  /** Picks whose OS dialogs stay open until the test answers them, in call order. */
  function heldDialogPicks(filePaths: string[]) {
    const answers: (() => void)[] = []
    const picks = createImportPicks({
      root: tempDir('import-root-'),
      showOpenDialog: () =>
        new Promise((resolve) => {
          answers.push(() => resolve({ canceled: false, filePaths }))
        }),
      runExclusive: alone,
    })
    return { picks, answers }
  }

  it("hands out no pick whose window's document went while its dialog was open", async () => {
    const { paths } = sourceSet()
    const { picks, answers } = heldDialogPicks(paths)

    const stale = picks.pick(1)
    const other = picks.pick(2)
    await until(() => answers.length === 2)
    picks.releaseFor(1)
    answers[0]()
    answers[1]()

    await expect(stale).resolves.toEqual({ ok: true, pick: null })
    const kept = await other
    expect(kept).toMatchObject({ ok: true, pick: { handle: expect.any(String) } })
  })

  it('hands out a pick the reloaded document opens afterwards', async () => {
    const { paths } = sourceSet()
    const { picks, answers } = heldDialogPicks(paths)

    picks.releaseFor(1)
    const fresh = picks.pick(1)
    await until(() => answers.length === 1)
    answers[0]()

    const result = await fresh
    if (!result.ok || result.pick === null) throw new Error('expected a pick')
    await expect(
      picks.stage(1, { handle: result.pick.handle, modelId: MODEL_ID }),
    ).resolves.toMatchObject({ ok: true })
  })
})

describe('import stage lifetime', () => {
  it("aborts a window's running stage when it goes, keeping the folder claimed until its cleanup ends, and leaves another window's stage running", async () => {
    const { paths } = largeSourceSet()
    const { root, picks } = createPicks(paths)
    const goingHandle = await pickHandle(picks, 1)
    const stayingHandle = await pickHandle(picks, 2)
    const laterHandle = await pickHandle(picks, 3)
    const goingDir = join(root, DIR_NAME)
    const stayingDir = join(root, 'acme--other-import')

    const going = picks.stage(1, { handle: goingHandle, modelId: MODEL_ID })
    const staying = picks.stage(2, { handle: stayingHandle, modelId: 'acme/other-import' })
    await until(() => existsSync(join(goingDir, 'model.onnx')))
    picks.releaseFor(1)

    await expect(picks.stage(3, { handle: laterHandle, modelId: MODEL_ID })).resolves.toEqual({
      ok: false,
      reason: 'invalid-request',
      message: `"${MODEL_ID}" is already being imported`,
    })
    await expect(going).resolves.toEqual({
      ok: false,
      reason: 'cancelled',
      message: 'Import cancelled',
    })
    expect(existsSync(goingDir)).toBe(false)
    await expect(staying).resolves.toMatchObject({ ok: true })
    expect(readdirSync(stayingDir)).toContain('model.onnx')
    await expect(picks.stage(3, { handle: laterHandle, modelId: MODEL_ID })).resolves.toMatchObject(
      { ok: true },
    )
  })

  it('refuses a handle another window picked, staging nothing', async () => {
    const { paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks, 1)

    await expect(picks.stage(2, { handle, modelId: MODEL_ID })).resolves.toEqual({
      ok: false,
      reason: 'invalid-request',
      message: 'Unknown or released import pick',
    })
    expect(existsSync(join(root, DIR_NAME))).toBe(false)
  })
})

describe("another window's cancel and release", () => {
  it("leave a stage it doesn't own running", async () => {
    const { paths } = largeSourceSet()
    const { picks } = createPicks(paths)
    const handle = await pickHandle(picks, 1)
    const probe = await open(paths[0], 'r')
    const writes = vi.spyOn(Object.getPrototypeOf(probe), 'write')
    await probe.close()

    const staging = picks.stage(1, { handle, modelId: MODEL_ID })
    await until(() => writes.mock.calls.length > 0)
    picks.cancelStage(2, MODEL_ID)

    await expect(staging).resolves.toMatchObject({ ok: true })
  })

  it("leave a handle it didn't pick usable", async () => {
    const { paths } = sourceSet()
    const { picks } = createPicks(paths)
    const handle = await pickHandle(picks, 1)

    picks.release(2, handle)

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({
      ok: true,
    })
  })
})

describe('one writer per model folder', () => {
  const CORE = ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json']

  // A commit lists only files a stage left in the folder.
  function stagedFolder(dir: string): string {
    mkdirSync(dir, { recursive: true })
    for (const name of CORE) writeFileSync(join(dir, name), `${name} bytes`)
    return dir
  }

  function importCommit(destDir: string, modelId: string) {
    return persistInstall({
      destDir,
      modelId,
      source: 'custom-import',
      licenseText: null,
      attestation: {
        source: 'custom-import',
        timestamp: 1_700_000_000_000,
        userAttested: true,
        files: Object.fromEntries(CORE.map((name) => [name, 'a'.repeat(64)])),
      },
      manifest: { source: 'custom-import', dim: 384, files: CORE },
    })
  }

  it("refuses a stage while the folder's install commits, and stages another folder meanwhile", async () => {
    const { paths } = sourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    const dir = stagedFolder(join(root, DIR_NAME))
    let release = () => {}
    fsHook.holdWrites = new Promise<void>((resolve) => {
      release = resolve
    })

    const committing = importCommit(dir, MODEL_ID)
    try {
      await until(() => fsHook.writesHeld > 0)

      await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toEqual({
        ok: false,
        reason: 'invalid-request',
        message: `"${MODEL_ID}" is being installed`,
      })
      // Settled while the commit is still held: another folder's stage never waits on it.
      await expect(picks.stage(1, { handle, modelId: 'acme/other-import' })).resolves.toMatchObject(
        { ok: true },
      )
    } finally {
      fsHook.holdWrites = null
      release()
    }
    await expect(committing).resolves.toBeUndefined()
    expect(readdirSync(dir).sort()).toEqual(['.attestation', 'meta.json', ...CORE].sort())
    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({
      message: `"${MODEL_ID}" is already installed`,
    })
  })

  it("refuses an install commit while the folder's stage runs, and commits another folder meanwhile", async () => {
    const { paths } = largeSourceSet()
    const { root, picks } = createPicks(paths)
    const handle = await pickHandle(picks)
    const dir = join(root, DIR_NAME)
    const otherDir = stagedFolder(join(root, 'acme--other-import'))

    const staging = picks.stage(1, { handle, modelId: MODEL_ID })
    await until(() => existsSync(join(dir, 'model.onnx')))

    await expect(importCommit(dir, MODEL_ID)).rejects.toThrow(/being written/)
    expect(existsSync(join(dir, 'meta.json'))).toBe(false)
    await expect(importCommit(otherDir, 'acme/other-import')).resolves.toBeUndefined()
    picks.cancelStage(1, MODEL_ID)
    await expect(staging).resolves.toMatchObject({ ok: false, reason: 'cancelled' })
    stagedFolder(dir)
    await expect(importCommit(dir, MODEL_ID)).resolves.toBeUndefined()
  })
})

// A renderer reload resets the renderer's hold on a folder; main's own call count still stands.
describe('a stage into a folder an embedder call runs on', () => {
  afterEach(() => {
    __setPipelineFactoryForTest(null)
  })

  it("stages nothing and disposes nothing while main's call runs, then stages once it ends", async () => {
    const { paths } = sourceSet()
    const root = tempDir('import-root-')
    const calls = embedderCallHandlers(root)
    const { picks } = createPicks(paths, { root, runExclusive: calls.runExclusive })
    const handle = await pickHandle(picks)
    const dir = join(root, DIR_NAME)
    mkdirSync(dir)
    writeFileSync(join(dir, 'model.onnx'), 'leftover graph')
    let finish = () => {}
    const finished = new Promise<void>((resolve) => {
      finish = resolve
    })
    let running = false
    const dispose = vi.fn(async () => {})
    __setPipelineFactoryForTest(async () =>
      Object.assign(
        async (texts: string[]) => {
          running = true
          await finished
          return { tolist: () => texts.map(() => [1, 0]), dims: [texts.length, 2] }
        },
        { tokenizer: () => ({ input_ids: { dims: [1, 1] } }), dispose },
      ),
    )
    const smoke = calls.smokeTest({ modelId: MODEL_ID })
    await until(() => running)

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toEqual({
      ok: false,
      reason: 'invalid-request',
      message: expect.stringContaining('in use'),
    })
    expect(dispose).not.toHaveBeenCalled()
    expect(readdirSync(dir)).toEqual(['model.onnx'])
    expect(readFileSync(join(dir, 'model.onnx'), 'utf8')).toBe('leftover graph')

    finish()
    await expect(smoke).resolves.toMatchObject({ ok: true })
    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({ ok: true })
    expect(dispose).toHaveBeenCalled()
    expect(readFileSync(join(dir, 'model.onnx'), 'utf8')).toBe('graph bytes')
  })

  it("releases a leftover folder's cached session before clearing the folder", async () => {
    const { paths } = sourceSet()
    const root = tempDir('import-root-')
    const { picks } = createPicks(paths, { root })
    const handle = await pickHandle(picks)
    const dir = join(root, DIR_NAME)
    mkdirSync(dir)
    writeFileSync(join(dir, 'model.onnx'), 'leftover graph')
    let graphAtDispose: string | null = null
    __setPipelineFactoryForTest(async () =>
      Object.assign(async () => ({ tolist: () => [[1, 0]], dims: [1, 2] }), {
        tokenizer: () => ({ input_ids: { dims: [1, 1] } }),
        dispose: async () => {
          graphAtDispose = readFileSync(join(dir, 'model.onnx'), 'utf8')
        },
      }),
    )
    // A smoke test that ran on the leftover cached its session.
    await embedderCallHandlers(root).smokeTest({ modelId: MODEL_ID })

    await expect(picks.stage(1, { handle, modelId: MODEL_ID })).resolves.toMatchObject({ ok: true })

    expect(graphAtDispose).toBe('leftover graph')
  })

  it('refuses every call that arrives from the eviction to the last copy, then stages', async () => {
    const { paths } = sourceSet()
    const root = tempDir('import-root-')
    const calls = embedderCallHandlers(root)
    const { picks } = createPicks(paths, { root, runExclusive: calls.runExclusive })
    const handle = await pickHandle(picks)
    const dir = join(root, DIR_NAME)
    mkdirSync(dir)
    writeFileSync(join(dir, 'model.onnx'), 'leftover graph')
    const refused = {
      ok: false,
      error: { kind: 'init', message: expect.stringContaining('replaced') },
    }
    // The eviction disposes the leftover's cached pipeline; a call arrives while it does.
    let duringEviction: unknown = null
    __setPipelineFactoryForTest(async () =>
      Object.assign(async () => ({ tolist: () => [[1, 0]], dims: [1, 2] }), {
        tokenizer: () => ({ input_ids: { dims: [1, 1] } }),
        dispose: async () => {
          duringEviction = await calls.smokeTest({ modelId: MODEL_ID })
        },
      }),
    )
    await calls.smokeTest({ modelId: MODEL_ID })
    let release = () => {}
    fsHook.holdCreates = new Promise<void>((resolve) => {
      release = resolve
    })
    fsHook.createsHeld = 0

    const staging = picks.stage(1, { handle, modelId: MODEL_ID })
    try {
      await until(() => fsHook.createsHeld > 0)
      await expect(calls.countTokens({ modelId: MODEL_ID, texts: ['a'] })).resolves.toEqual(refused)
    } finally {
      fsHook.holdCreates = null
      release()
    }

    await expect(staging).resolves.toMatchObject({ ok: true })
    expect(duringEviction).toEqual(refused)
    expect(readFileSync(join(dir, 'model.onnx'), 'utf8')).toBe('graph bytes')
    expect(calls.isFolderBusy(dir)).toBe(false)
  })
})

describe('the import bridge methods', () => {
  it('take a handle or a model id, never a path', () => {
    expectTypeOf<Parameters<EmbedderBridge['pickImportFiles']>>().toEqualTypeOf<[]>()
    expectTypeOf<Parameters<EmbedderBridge['stageImport']>>().toEqualTypeOf<
      [{ handle: string; modelId: string }]
    >()
    expectTypeOf<Parameters<EmbedderBridge['cancelStage']>>().toEqualTypeOf<[{ modelId: string }]>()
    expectTypeOf<Parameters<EmbedderBridge['releaseImportPick']>>().toEqualTypeOf<
      [{ handle: string }]
    >()
  })
})
