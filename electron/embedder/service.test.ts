import { existsSync, lstatSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, join, sep } from 'node:path'

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { deletePartial } from './downloads'
import { __setMainPlatformForTest } from './execution-providers'
import { embedderCallHandlers, type RunExclusive } from './handlers'
import { requireModelDir } from './paths'
import {
  __setPipelineFactoryForTest,
  __setTokenizerFactoryForTest,
  countTokens,
  embed,
  evictPipeline,
  listInstalled,
  readRuntimeEp,
  removeInstalledModel,
  smokeTest,
} from './service'

const { USERDATA } = vi.hoisted(() => ({
  USERDATA: `${process.env.TMPDIR ?? '/tmp'}/ave-service-test-${process.pid}-${Math.random()
    .toString(36)
    .slice(2)}`,
}))

vi.mock('electron', () => ({ app: { getPath: () => USERDATA } }))

// Lets a test make the folder listing fail after the real lstat has seen the folder.
const readdirHook = vi.hoisted(() => ({ failWith: null as string | null }))

// Stands in for a file the OS refuses to delete: a remove of that path, or of a folder holding it, fails.
const rmHook = vi.hoisted(() => ({ lockedPath: null as string | null }))

type FsPromises = Record<string, (...args: unknown[]) => Promise<unknown>>

async function removeAllBut(fs: FsPromises, path: string, keep: string): Promise<void> {
  if (path === keep) return
  if (!keep.startsWith(`${path}${sep}`)) {
    await fs.rm(path, { recursive: true, force: true })
    return
  }
  for (const name of (await fs.readdir(path)) as string[]) {
    await removeAllBut(fs, join(path, name), keep)
  }
}

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<FsPromises>()
  return {
    ...actual,
    readdir: async (...args: unknown[]) => {
      if (readdirHook.failWith !== null) {
        throw Object.assign(new Error(`${readdirHook.failWith}: listing failed`), {
          code: readdirHook.failWith,
        })
      }
      return actual.readdir(...args)
    },
    rm: async (...args: unknown[]) => {
      const target = String(args[0])
      const locked = rmHook.lockedPath
      if (locked !== null && (locked === target || locked.startsWith(`${target}${sep}`))) {
        // Like a recursive remove that hits a locked file: everything else goes, then it throws.
        await removeAllBut(actual, target, locked)
        throw Object.assign(new Error(`EACCES: permission denied, rm '${locked}'`), {
          code: 'EACCES',
        })
      }
      return actual.rm(...args)
    },
  }
})

// Fails one synchronous fs call on one path, as a folder deleted or locked mid-scan does.
const syncFsFault = vi.hoisted(() => ({
  call: null as string | null,
  path: null as string | null,
  code: null as string | null,
}))

type FsSync = Record<string, (...args: unknown[]) => unknown>

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<FsSync>()
  const faultable =
    (name: string) =>
    (...args: unknown[]) => {
      const { call, path, code } = syncFsFault
      if (call === name && path === String(args[0])) {
        throw Object.assign(new Error(`${code}: ${name} '${path}'`), { code })
      }
      return actual[name](...args)
    }
  return { ...actual, readdirSync: faultable('readdirSync'), lstatSync: faultable('lstatSync') }
})

const embeddersDir = join(USERDATA, 'embedders')

// embed() re-encodes through the pipeline's own tokenizer to learn what was cut.
function stubPipeline(
  run: (texts: string[]) => Promise<{ tolist: () => number[][]; dims: number[] }>,
  tokenizer: { count: (text: string) => number; limit?: number } = { count: () => 1 },
) {
  const encode = (text: string) => ({ input_ids: { dims: [1, tokenizer.count(text)] } })
  return Object.assign(run, {
    tokenizer: Object.assign(
      encode,
      tokenizer.limit === undefined ? {} : { model_max_length: tokenizer.limit },
    ),
  })
}

afterAll(() => {
  __setPipelineFactoryForTest(null)
  rmSync(USERDATA, { recursive: true, force: true })
})

describe('pipeline cache eviction', () => {
  it('rebuilds the pipeline after evictPipeline so a re-download is not served stale', async () => {
    let builds = 0
    __setPipelineFactoryForTest(async () => {
      builds += 1
      return stubPipeline(async (texts: string[]) => ({
        tolist: () => texts.map(() => [1, 2, 3]),
        dims: [texts.length, 3],
      }))
    })

    const dir = '/models/x'
    await embed({ modelDir: dir, texts: ['a'] })
    await embed({ modelDir: dir, texts: ['b'] })
    expect(builds).toBe(1)

    await evictPipeline(dir)
    await embed({ modelDir: dir, texts: ['c'] })
    expect(builds).toBe(2)

    __setPipelineFactoryForTest(null)
  })

  describe('when a build fails', () => {
    afterEach(() => {
      __setPipelineFactoryForTest(null)
      __setTokenizerFactoryForTest(null)
    })

    it('builds the pipeline afresh on the next call', async () => {
      let builds = 0
      __setPipelineFactoryForTest(async () => {
        builds += 1
        if (builds === 1) throw new Error('model.onnx missing')
        return stubPipeline(async (texts: string[]) => ({
          tolist: () => texts.map(() => [1]),
          dims: [texts.length, 1],
        }))
      })

      await embed({ modelDir: '/models/retry', texts: ['a'] })

      await expect(embed({ modelDir: '/models/retry', texts: ['a'] })).resolves.toMatchObject({
        ok: true,
      })
      expect(builds).toBe(2)
    })

    it('loads the tokenizer afresh on the next call', async () => {
      let loads = 0
      __setTokenizerFactoryForTest(async () => {
        loads += 1
        if (loads === 1) throw new Error('tokenizer.json missing')
        return (text: string) => ({ input_ids: { dims: [1, text.length] } })
      })

      await countTokens({ modelDir: '/models/retry-tokens', texts: ['a'] })

      await expect(
        countTokens({ modelDir: '/models/retry-tokens', texts: ['ab'] }),
      ).resolves.toEqual({ ok: true, counts: [2] })
      expect(loads).toBe(2)
    })
  })

  describe('when a build an evict dropped fails after its rebuild', () => {
    afterEach(() => {
      __setPipelineFactoryForTest(null)
      __setTokenizerFactoryForTest(null)
    })

    it('keeps the rebuilt pipeline cached, so the next evict releases it', async () => {
      const dir = '/models/evict-pending'
      const dispose = vi.fn(async () => {})
      let failFirstBuild: (error: Error) => void = () => {}
      let builds = 0
      __setPipelineFactoryForTest(() => {
        builds += 1
        if (builds === 1) {
          return new Promise<never>((_resolve, reject) => {
            failFirstBuild = reject
          })
        }
        return Promise.resolve(
          Object.assign(
            stubPipeline(async (texts: string[]) => ({
              tolist: () => texts.map(() => [1]),
              dims: [texts.length, 1],
            })),
            { dispose },
          ),
        )
      })

      const stale = embed({ modelDir: dir, texts: ['a'] })
      const eviction = evictPipeline(dir)
      await embed({ modelDir: dir, texts: ['b'] })
      failFirstBuild(new Error('stale build failed'))
      await expect(stale).resolves.toMatchObject({ ok: false, error: { kind: 'init' } })
      await eviction

      await evictPipeline(dir)

      expect(builds).toBe(2)
      expect(dispose).toHaveBeenCalledTimes(1)
    })

    it('keeps the reloaded tokenizer cached', async () => {
      const dir = '/models/evict-pending-tokens'
      const encode = (text: string) => ({ input_ids: { dims: [1, text.length] } })
      let failFirstLoad: (error: Error) => void = () => {}
      let loads = 0
      __setTokenizerFactoryForTest(() => {
        loads += 1
        if (loads === 1) {
          return new Promise<never>((_resolve, reject) => {
            failFirstLoad = reject
          })
        }
        return Promise.resolve(encode)
      })

      const stale = countTokens({ modelDir: dir, texts: ['a'] })
      await evictPipeline(dir)
      await countTokens({ modelDir: dir, texts: ['bb'] })
      failFirstLoad(new Error('stale load failed'))
      await expect(stale).resolves.toMatchObject({ ok: false, error: { kind: 'init' } })

      await expect(countTokens({ modelDir: dir, texts: ['ccc'] })).resolves.toEqual({
        ok: true,
        counts: [3],
      })
      expect(loads).toBe(2)
    })
  })
})

describe('chunked embed', () => {
  const numberedTexts = (n: number): string[] => Array.from({ length: n }, (_, i) => `t${i}`)

  type FakeTensor = { tolist: () => number[][]; dims: number[] }

  // setImmediate, not a microtask: onnxruntime-node@1.21 (dist/backend.js:44-55)
  // calls the native session inside one, and only that timing shows a cancel's true
  // cost. Vectors carry their text's index so a mis-sliced chunk shows as content.
  function recordingFactory(calls: number[], onCall?: () => void) {
    return async () =>
      stubPipeline(
        (texts: string[]) =>
          new Promise<FakeTensor>((resolve, reject) => {
            setImmediate(() => {
              calls.push(texts.length)
              // onnxruntime-node rejects from inside the same setImmediate, so a
              // throwing onCall models a failed run, not an escaped callback.
              try {
                onCall?.()
                resolve({
                  tolist: () => texts.map((text) => [Number(text.slice(1))]),
                  dims: [texts.length, 1],
                })
              } catch (error) {
                reject(error instanceof Error ? error : new Error(String(error)))
              }
            })
          }),
      )
  }

  it('feeds the pipeline 16 texts per call and concatenates in order', async () => {
    const calls: number[] = []
    __setPipelineFactoryForTest(recordingFactory(calls))

    const result = await embed({ modelDir: '/models/chunked', texts: numberedTexts(40) })

    expect(calls).toEqual([16, 16, 8])
    expect(result).toEqual({
      ok: true,
      vectors: Array.from({ length: 40 }, (_, i) => [i]),
      dim: 1,
      truncated: [],
    })
  })

  // Main is blocked in native code for the whole run, so a cancel can only arrive
  // as a macrotask between chunks — which is what makes the loop's yield observable.
  it('burns only the running chunk when a cancel arrives as a macrotask', async () => {
    const controller = new AbortController()
    const calls: number[] = []
    __setPipelineFactoryForTest(
      recordingFactory(calls, () => {
        if (calls.length === 1) setImmediate(() => controller.abort())
      }),
    )

    const result = await embed({
      modelDir: '/models/mid-abort',
      texts: numberedTexts(80),
      signal: controller.signal,
    })

    expect(result).toEqual({ ok: false, error: { kind: 'cancelled', message: 'embed cancelled' } })
    expect(calls).toEqual([16])
  })

  // lib/retrieval/sync.ts promises no partial-success path: a half-synced index
  // mis-ranks silently, so the discard is pinned rather than left to block scope.
  it('discards every earlier chunk when one throws', async () => {
    const calls: number[] = []
    __setPipelineFactoryForTest(
      recordingFactory(calls, () => {
        if (calls.length === 3) throw new Error('onnx run failed')
      }),
    )

    const result = await embed({ modelDir: '/models/mid-throw', texts: numberedTexts(80) })

    expect(result).toEqual({ ok: false, error: { kind: 'call', message: 'onnx run failed' } })
    expect(calls).toEqual([16, 16, 16])
  })

  // A real graph has one output width, but per-chunk assignment makes a dim change
  // representable — last-chunk-wins would pass the facade's dim check regardless.
  it('fails rather than letting a later chunk redefine the dim', async () => {
    const calls: number[] = []
    __setPipelineFactoryForTest(async () =>
      stubPipeline(
        (texts: string[]) =>
          new Promise<FakeTensor>((resolve) => {
            setImmediate(() => {
              calls.push(texts.length)
              const dim = calls.length === 1 ? 3 : 5
              resolve({
                tolist: () => texts.map(() => Array.from({ length: dim }, () => 0)),
                dims: [texts.length, dim],
              })
            })
          }),
      ),
    )

    const result = await embed({ modelDir: '/models/dim-drift', texts: numberedTexts(32) })

    expect(result).toEqual({
      ok: false,
      error: { kind: 'call', message: 'embedding dim changed mid-embed: expected 3, got 5' },
    })
    expect(calls).toEqual([16, 16])
  })

  // The loop's check runs before each chunk, so a one-chunk embed has no boundary
  // left for a cancel to land on: without the post-loop re-check it reports success.
  it('reports a cancel that lands during the only chunk', async () => {
    const controller = new AbortController()
    const calls: number[] = []
    __setPipelineFactoryForTest(
      recordingFactory(calls, () => {
        setImmediate(() => controller.abort())
      }),
    )

    const result = await embed({
      modelDir: '/models/single-chunk-abort',
      texts: numberedTexts(8),
      signal: controller.signal,
    })

    expect(result).toEqual({ ok: false, error: { kind: 'cancelled', message: 'embed cancelled' } })
    expect(calls).toEqual([8])
  })

  it('runs no pipeline call at all when the signal is already aborted', async () => {
    const calls: number[] = []
    __setPipelineFactoryForTest(recordingFactory(calls))

    const result = await embed({
      modelDir: '/models/pre-abort',
      texts: numberedTexts(4),
      signal: AbortSignal.abort(),
    })

    expect(result).toEqual({ ok: false, error: { kind: 'cancelled', message: 'embed cancelled' } })
    expect(calls).toEqual([])
  })

  it.each([
    ['NaN', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
  ])('fails as a call error when a later chunk holds %s, returning no vectors', async (_l, bad) => {
    const calls: number[] = []
    __setPipelineFactoryForTest(async () =>
      stubPipeline(async (texts: string[]) => {
        calls.push(texts.length)
        const poisoned = calls.length === 2
        return {
          tolist: () => texts.map((_text, i) => [poisoned && i === 3 ? bad : 0.5, 0.5]),
          dims: [texts.length, 2],
        }
      }),
    )

    const result = await embed({ modelDir: '/models/non-finite', texts: numberedTexts(32) })

    expect(result).toEqual({
      ok: false,
      error: { kind: 'call', message: 'The model produced an embedding with a non-finite value' },
    })
    expect(calls).toEqual([16, 16])
  })

  it('fails a smoke test whose vector holds a non-finite value', async () => {
    __setPipelineFactoryForTest(async () =>
      stubPipeline(async (texts: string[]) => ({
        tolist: () => texts.map(() => [Number.NaN, 1]),
        dims: [texts.length, 2],
      })),
    )

    await expect(smokeTest({ modelDir: '/models/non-finite-smoke' })).resolves.toEqual({
      ok: false,
      error: { kind: 'call', message: 'The model produced an embedding with a non-finite value' },
    })
  })
})

describe('listInstalled', () => {
  beforeEach(() => {
    rmSync(embeddersDir, { recursive: true, force: true })
    mkdirSync(embeddersDir, { recursive: true })
  })

  function writeFolder(dirName: string, files: Record<string, string>): string {
    const dir = join(embeddersDir, dirName)
    mkdirSync(dir, { recursive: true })
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content)
    return dir
  }

  const LEGACY_META = JSON.stringify({ id: 'Xenova/all-MiniLM-L6-v2', installedAt: 123 })

  it('skips a folder without meta.json', () => {
    writeFolder('partial--model', { 'model.onnx': 'weights' })

    expect(listInstalled()).toEqual([])
  })

  it('lists a folder without model.onnx, with its top-level file names and its size', () => {
    const dir = writeFolder('xenova--all-minilm-l6-v2', {
      'meta.json': LEGACY_META,
      'config.json': '{}',
      'tokenizer.json': '{}',
    })
    mkdirSync(join(dir, 'nested'))
    writeFileSync(join(dir, 'nested', 'extra.bin'), 'xy')

    const installed = listInstalled()

    expect(installed).toHaveLength(1)
    const [folder] = installed
    expect(folder).toMatchObject({
      id: 'Xenova/all-MiniLM-L6-v2',
      dirName: 'xenova--all-minilm-l6-v2',
      sizeBytes: Buffer.byteLength(LEGACY_META) + 2 + 2 + 2,
      meta: { ok: true, value: { id: 'Xenova/all-MiniLM-L6-v2', installedAt: 123 } },
      runtime: null,
      lastTest: null,
    })
    expect([...folder.fileNames].sort()).toEqual(['config.json', 'meta.json', 'tokenizer.json'])
  })

  it('lists a folder holding invalid JSON as a parse failure, under its derived id', () => {
    writeFolder('corrupt--model', { 'meta.json': '{ not valid json', 'model.onnx': 'weights' })

    expect(listInstalled()).toEqual([
      expect.objectContaining({
        id: 'corrupt/model',
        dirName: 'corrupt--model',
        meta: { ok: false, error: expect.any(String) },
      }),
    ])
  })

  it('reads runtime.json and a malformed last-test.json as null', () => {
    writeFolder('xenova--all-minilm-l6-v2', {
      'meta.json': LEGACY_META,
      'runtime.json': JSON.stringify({ ep: 'cpu', source: 'user' }),
      'last-test.json': '{ truncated',
    })

    expect(listInstalled()).toEqual([
      expect.objectContaining({ runtime: { ep: 'cpu', source: 'user' }, lastTest: null }),
    ])
  })

  it('reads last-test.json and a malformed runtime.json as null', () => {
    writeFolder('xenova--all-minilm-l6-v2', {
      'meta.json': LEGACY_META,
      'runtime.json': '{ truncated',
      'last-test.json': JSON.stringify({ at: 1, ok: true }),
    })

    expect(listInstalled()).toEqual([
      expect.objectContaining({ runtime: null, lastTest: { at: 1, ok: true } }),
    ])
  })

  describe('when a read fails mid-scan', () => {
    afterEach(() => {
      syncFsFault.call = null
      syncFsFault.path = null
      syncFsFault.code = null
      vi.restoreAllMocks()
    })

    function failCall(call: 'readdirSync' | 'lstatSync', path: string, code: string): void {
      syncFsFault.call = call
      syncFsFault.path = path
      syncFsFault.code = code
    }

    it('drops only that folder, and warns naming it', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      writeFolder('valid--model', {
        'meta.json': JSON.stringify({ id: 'valid/model', installedAt: 1 }),
      })
      failCall('readdirSync', writeFolder('broken--model', { 'meta.json': '{}' }), 'EIO')

      expect(listInstalled().map((folder) => folder.dirName)).toEqual(['valid--model'])
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('broken--model'),
        expect.objectContaining({ code: 'EIO' }),
      )
    })

    it('drops a folder deleted beside the scan without a warning', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      writeFolder('valid--model', {
        'meta.json': JSON.stringify({ id: 'valid/model', installedAt: 1 }),
      })
      failCall('readdirSync', writeFolder('gone--model', { 'meta.json': '{}' }), 'ENOENT')

      expect(listInstalled().map((folder) => folder.dirName)).toEqual(['valid--model'])
      expect(warn).not.toHaveBeenCalled()
    })

    it('drops a folder holding a file it cannot measure', () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const dir = writeFolder('xenova--all-minilm-l6-v2', {
        'meta.json': LEGACY_META,
        'model.onnx': 'weights',
      })
      failCall('lstatSync', join(dir, 'model.onnx'), 'EIO')

      expect(listInstalled()).toEqual([])
    })

    it('keeps a folder listed, counting the file as empty, when a file vanishes before its size is read', () => {
      const dir = writeFolder('xenova--all-minilm-l6-v2', {
        'meta.json': LEGACY_META,
        'last-test.json.tmp': 'xyz',
      })
      failCall('lstatSync', join(dir, 'last-test.json.tmp'), 'ENOENT')

      expect(listInstalled()).toEqual([
        expect.objectContaining({
          dirName: 'xenova--all-minilm-l6-v2',
          sizeBytes: Buffer.byteLength(LEGACY_META),
        }),
      ])
    })
  })

  it('counts a linked file as the link, never as the file it points at', () => {
    const outside = join(USERDATA, 'linked-weights.bin')
    writeFileSync(outside, Buffer.alloc(100_000))
    const dir = writeFolder('xenova--all-minilm-l6-v2', { 'meta.json': LEGACY_META })
    symlinkSync(outside, join(dir, 'model.onnx'))

    expect(listInstalled()).toEqual([
      expect.objectContaining({
        dirName: 'xenova--all-minilm-l6-v2',
        // A symlink's own size is the length of the path it holds.
        sizeBytes: Buffer.byteLength(LEGACY_META) + Buffer.byteLength(outside),
      }),
    ])
  })

  it('lists nothing when the embedders root is absent', () => {
    rmSync(embeddersDir, { recursive: true, force: true })

    expect(listInstalled()).toEqual([])
  })
})

// Truncation is what makes an over-long field vanish from the index without a
// trace, so the only defence is the embed reporting which texts it cut.
describe('truncation reporting', () => {
  const run = async (texts: string[]) => ({
    tolist: () => texts.map(() => [1]),
    dims: [texts.length, 1],
  })
  const byLength = (limit: number) => ({ count: (text: string) => text.length, limit })

  afterEach(() => {
    __setPipelineFactoryForTest(null)
  })

  it('names the index of every text that overran the window', async () => {
    __setPipelineFactoryForTest(async () => stubPipeline(run, byLength(4)))

    const result = await embed({
      modelDir: '/models/trunc',
      texts: ['ab', 'abcdefgh', 'abc', 'abcde'],
    })

    expect(result).toMatchObject({ ok: true, truncated: [1, 3] })
  })

  it('reports none when every text fits inside the window', async () => {
    __setPipelineFactoryForTest(async () => stubPipeline(run, byLength(64)))

    const result = await embed({ modelDir: '/models/fits', texts: ['ab', 'abc'] })

    expect(result).toMatchObject({ ok: true, truncated: [] })
  })

  // A tokenizer with no model_max_length does not truncate either, so silence here
  // is the truth rather than a missing check.
  it('reports none when the tokenizer declares no window', async () => {
    __setPipelineFactoryForTest(async () =>
      stubPipeline(run, { count: (text: string) => text.length }),
    )

    const result = await embed({ modelDir: '/models/nolimit', texts: ['a'.repeat(5000)] })

    expect(result).toMatchObject({ ok: true, truncated: [] })
  })

  // Indices are into the whole request, not into the chunk that carried the text —
  // a chunk-local index would name the wrong row for anything past the first 16.
  it('reports indices across chunk boundaries', async () => {
    __setPipelineFactoryForTest(async () => stubPipeline(run, byLength(4)))
    const texts = Array.from({ length: 40 }, (_, i) => (i === 17 || i === 33 ? 'abcdefgh' : 'ab'))

    const result = await embed({ modelDir: '/models/chunk-trunc', texts })

    expect(result).toMatchObject({ ok: true, truncated: [17, 33] })
  })
})

// The window is inclusive: transformers.js truncates TO model_max_length, so a text
// landing exactly on it loses nothing and must not be reported.
describe('truncation boundary', () => {
  afterEach(() => {
    __setPipelineFactoryForTest(null)
  })

  it('does not report a text sitting exactly on the window', async () => {
    __setPipelineFactoryForTest(async () =>
      stubPipeline(
        async (texts: string[]) => ({
          tolist: () => texts.map(() => [1]),
          dims: [texts.length, 1],
        }),
        { count: (text: string) => text.length, limit: 4 },
      ),
    )

    const result = await embed({ modelDir: '/models/edge', texts: ['abcd', 'abcde'] })

    expect(result).toMatchObject({ ok: true, truncated: [1] })
  })
})

// Separate tokenizer cache: a live count in the composer must not build a ~300MB session.
describe('countTokens', () => {
  const encoder = (count: (text: string) => number) =>
    Object.assign((text: string) => ({ input_ids: { dims: [1, count(text)] } }), {})

  afterEach(() => {
    __setTokenizerFactoryForTest(null)
    __setPipelineFactoryForTest(null)
  })

  it('returns one exact count per text', async () => {
    __setTokenizerFactoryForTest(async () => encoder((text) => text.length))

    const result = await countTokens({ modelDir: '/models/count', texts: ['ab', 'abcde'] })

    expect(result).toEqual({ ok: true, counts: [2, 5] })
  })

  it('builds no inference pipeline', async () => {
    let pipelineBuilds = 0
    __setPipelineFactoryForTest(async () => {
      pipelineBuilds += 1
      throw new Error('a token count must not reach the model')
    })
    __setTokenizerFactoryForTest(async () => encoder((text) => text.length))

    await countTokens({ modelDir: '/models/no-session', texts: ['abc'] })

    expect(pipelineBuilds).toBe(0)
  })

  it('loads the tokenizer once across calls', async () => {
    let builds = 0
    __setTokenizerFactoryForTest(async () => {
      builds += 1
      return encoder((text) => text.length)
    })

    await countTokens({ modelDir: '/models/cached', texts: ['a'] })
    await countTokens({ modelDir: '/models/cached', texts: ['bb'] })

    expect(builds).toBe(1)
  })

  it('surfaces a failed tokenizer load as an init envelope', async () => {
    __setTokenizerFactoryForTest(async () => {
      throw new Error('tokenizer.json missing')
    })

    const result = await countTokens({ modelDir: '/models/broken', texts: ['a'] })

    expect(result).toEqual({
      ok: false,
      error: { kind: 'init', message: 'tokenizer.json missing' },
    })
  })

  it('answers an empty request without loading anything', async () => {
    let builds = 0
    __setTokenizerFactoryForTest(async () => {
      builds += 1
      return encoder(() => 1)
    })

    expect(await countTokens({ modelDir: '/models/empty', texts: [] })).toEqual({
      ok: true,
      counts: [],
    })
    expect(builds).toBe(0)
  })
})

describe('removeInstalledModel', () => {
  const root = join(USERDATA, 'remove-root')
  const MODEL = 'Xenova/all-MiniLM-L6-v2'
  // No call or other delete holds the folder.
  const alone: RunExclusive = async (_dir, work) => ({ busy: false, value: await work() })
  const unitVectors = async (texts: string[]) => ({
    tolist: () => texts.map(() => [1, 0]),
    dims: [texts.length, 2],
  })

  function installFolder(modelId: string, meta = '{}'): string {
    const dir = requireModelDir(modelId, root)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'meta.json'), meta)
    writeFileSync(join(dir, 'model.onnx'), 'onnx')
    return dir
  }

  afterEach(() => {
    __setPipelineFactoryForTest(null)
    __setTokenizerFactoryForTest(null)
    rmSync(root, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  it('disposes the cached pipeline while the folder is still there, then deletes it, so a reinstall builds afresh', async () => {
    const dir = installFolder(MODEL)
    const disposedWithFolder: boolean[] = []
    let builds = 0
    __setPipelineFactoryForTest(async () => {
      builds += 1
      return Object.assign(stubPipeline(unitVectors), {
        dispose: async () => {
          // Records at completion: a release the remove doesn't await lands after the delete.
          await new Promise((resolve) => setTimeout(resolve, 20))
          disposedWithFolder.push(existsSync(dir))
        },
      })
    })
    await embed({ modelDir: dir, texts: ['a'] })

    await expect(
      removeInstalledModel({ modelId: MODEL }, { root, runExclusive: alone }),
    ).resolves.toEqual({ ok: true })

    expect(disposedWithFolder).toEqual([true])
    expect(existsSync(dir)).toBe(false)
    installFolder(MODEL)
    await embed({ modelDir: dir, texts: ['b'] })
    expect(builds).toBe(2)
  })

  it('drops the cached tokenizer with it', async () => {
    const dir = installFolder(MODEL)
    let builds = 0
    __setTokenizerFactoryForTest(async () => {
      builds += 1
      return (text: string) => ({ input_ids: { dims: [1, text.length] } })
    })
    await countTokens({ modelDir: dir, texts: ['abc'] })

    await removeInstalledModel({ modelId: MODEL }, { root, runExclusive: alone })
    installFolder(MODEL)
    await countTokens({ modelDir: dir, texts: ['abc'] })

    expect(builds).toBe(2)
  })

  it('deletes a damaged folder whose listed id breaks the id rule', async () => {
    const dir = join(root, 'damaged')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'meta.json'), '{ not json')
    expect(listInstalled(root).map((folder) => folder.id)).toEqual(['damaged'])

    await expect(
      removeInstalledModel({ modelId: 'damaged' }, { root, runExclusive: alone }),
    ).resolves.toEqual({ ok: true })

    expect(existsSync(dir)).toBe(false)
  })

  it('deletes a folder whose manifest is corrupt by the id derived from its name', async () => {
    const dir = installFolder('acme/custom-embedder', '{ not json')

    await expect(
      removeInstalledModel({ modelId: 'acme/custom-embedder' }, { root, runExclusive: alone }),
    ).resolves.toEqual({ ok: true })

    expect(existsSync(dir)).toBe(false)
  })

  it.each<[string, unknown]>([
    ['no payload', undefined],
    ['a null payload', null],
    ['a bare id in place of the payload', MODEL],
    ['a payload without an id', {}],
    ['a non-string id', { modelId: 7 }],
  ])('refuses %s with an envelope and deletes nothing', async (_label, args) => {
    const dir = installFolder(MODEL)

    await expect(removeInstalledModel(args, { root, runExclusive: alone })).resolves.toEqual({
      ok: false,
      message: 'modelId must be a string',
    })

    expect(existsSync(dir)).toBe(true)
  })

  it('refuses an id that escapes the root and deletes nothing', async () => {
    const outside = join(USERDATA, 'outside')
    mkdirSync(outside, { recursive: true })

    await expect(
      removeInstalledModel({ modelId: '../outside' }, { root, runExclusive: alone }),
    ).resolves.toEqual({
      ok: false,
      message: expect.stringContaining('Invalid model id "../outside"'),
    })

    expect(existsSync(outside)).toBe(true)
  })

  it("is busy while one of main's own calls runs on the folder, evicting and deleting nothing", async () => {
    const dir = installFolder(MODEL)
    const calls = embedderCallHandlers(root)
    let finish = () => {}
    const finished = new Promise<void>((resolve) => {
      finish = resolve
    })
    let running = false
    const dispose = vi.fn(async () => {})
    __setPipelineFactoryForTest(async () =>
      Object.assign(
        stubPipeline(async (texts) => {
          running = true
          await finished
          return unitVectors(texts)
        }),
        { dispose },
      ),
    )
    const smoke = calls.smokeTest({ modelId: MODEL })
    await vi.waitFor(() => expect(running).toBe(true))

    await expect(
      removeInstalledModel({ modelId: MODEL }, { root, runExclusive: calls.runExclusive }),
    ).resolves.toEqual({ ok: false, reason: 'busy' })

    expect(existsSync(dir)).toBe(true)
    expect(dispose).not.toHaveBeenCalled()
    finish()
    await smoke
    await expect(
      removeInstalledModel({ modelId: MODEL }, { root, runExclusive: calls.runExclusive }),
    ).resolves.toEqual({ ok: true })
  })

  it('refuses every call, a second remove and a partial delete while it runs, then deletes', async () => {
    const dir = installFolder(MODEL)
    // Without it a partial delete asks for the folder rather than keeping it as an install.
    rmSync(join(dir, 'meta.json'))
    const calls = embedderCallHandlers(root)
    let disposing = () => {}
    const disposed = new Promise<void>((resolve) => {
      disposing = resolve
    })
    let disposeStarted = false
    let builds = 0
    __setPipelineFactoryForTest(async () => {
      builds += 1
      return Object.assign(stubPipeline(unitVectors), {
        dispose: async () => {
          disposeStarted = true
          await disposed
        },
      })
    })
    await calls.embed({ modelId: MODEL, texts: ['warm'] })
    __setTokenizerFactoryForTest(async () => (text: string) => ({
      input_ids: { dims: [1, text.length] },
    }))

    const removing = removeInstalledModel(
      { modelId: MODEL },
      { root, runExclusive: calls.runExclusive },
    )
    await vi.waitFor(() => expect(disposeStarted).toBe(true))
    try {
      const refused = {
        ok: false,
        error: { kind: 'init', message: expect.stringContaining('remove') },
      }
      await expect(calls.embed({ modelId: MODEL, texts: ['a'] })).resolves.toEqual(refused)
      await expect(calls.countTokens({ modelId: MODEL, texts: ['a'] })).resolves.toEqual(refused)
      await expect(calls.smokeTest({ modelId: MODEL })).resolves.toEqual(refused)
      await expect(
        calls.setRuntimeEp({ modelId: MODEL, ep: 'cpu', source: 'user', test: false }),
      ).resolves.toEqual({ ok: false, message: expect.stringContaining('remove') })
      await expect(
        removeInstalledModel({ modelId: MODEL }, { root, runExclusive: calls.runExclusive }),
      ).resolves.toEqual({ ok: false, reason: 'busy' })
      await expect(deletePartial(dir, { runExclusive: calls.runExclusive })).resolves.toBe('busy')
    } finally {
      disposing()
    }

    await expect(removing).resolves.toEqual({ ok: true })
    expect(builds).toBe(1)
    expect(existsSync(dir)).toBe(false)
  })

  it('still deletes the folder when releasing the pipeline throws, and warns naming it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dir = installFolder(MODEL)
    __setPipelineFactoryForTest(async () =>
      Object.assign(stubPipeline(unitVectors), {
        dispose: async () => {
          throw new Error('session already released')
        },
      }),
    )
    await embed({ modelDir: dir, texts: ['a'] })

    await expect(
      removeInstalledModel({ modelId: MODEL }, { root, runExclusive: alone }),
    ).resolves.toEqual({ ok: true })

    expect(existsSync(dir)).toBe(false)
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(dir),
      expect.objectContaining({ message: 'session already released' }),
    )
  })

  it('treats a folder that is already gone as removed', async () => {
    await expect(
      removeInstalledModel({ modelId: MODEL }, { root, runExclusive: alone }),
    ).resolves.toEqual({ ok: true })
  })

  describe('when the folder vanishes between the stat and the listing', () => {
    afterEach(() => {
      readdirHook.failWith = null
    })

    it('counts a concurrent remove that won the race as removed', async () => {
      installFolder(MODEL)
      readdirHook.failWith = 'ENOENT'

      await expect(
        removeInstalledModel({ modelId: MODEL }, { root, runExclusive: alone }),
      ).resolves.toEqual({ ok: true })
    })

    it('still fails on any other listing error', async () => {
      installFolder(MODEL)
      readdirHook.failWith = 'EACCES'

      await expect(
        removeInstalledModel({ modelId: MODEL }, { root, runExclusive: alone }),
      ).resolves.toEqual({ ok: false, message: expect.stringContaining('EACCES') })
    })
  })

  it('removes a model folder that is a symlink as the link only, leaving its target alone', async () => {
    const outside = join(USERDATA, 'linked-target')
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(outside, 'meta.json'), '{}')
    writeFileSync(join(outside, 'keep.txt'), 'keep')
    const dir = requireModelDir(MODEL, root)
    mkdirSync(root, { recursive: true })
    symlinkSync(outside, dir)

    await expect(
      removeInstalledModel({ modelId: MODEL }, { root, runExclusive: alone }),
    ).resolves.toEqual({ ok: true })

    expect(() => lstatSync(dir)).toThrow()
    expect(existsSync(join(outside, 'keep.txt'))).toBe(true)
    expect(existsSync(join(outside, 'meta.json'))).toBe(true)
    rmSync(outside, { recursive: true, force: true })
  })

  it('removes a symlinked entry inside the folder as the link only', async () => {
    const outside = join(USERDATA, 'linked-entry-target')
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(outside, 'keep.txt'), 'keep')
    const dir = installFolder(MODEL)
    symlinkSync(outside, join(dir, 'onnx'))

    await expect(
      removeInstalledModel({ modelId: MODEL }, { root, runExclusive: alone }),
    ).resolves.toEqual({ ok: true })

    expect(existsSync(dir)).toBe(false)
    expect(existsSync(join(outside, 'keep.txt'))).toBe(true)
    rmSync(outside, { recursive: true, force: true })
  })

  describe('when an entry cannot be deleted', () => {
    afterEach(() => {
      rmHook.lockedPath = null
    })

    it('keeps meta.json, so the folder still lists as damaged', async () => {
      const dir = installFolder(MODEL)
      const stuck = join(dir, 'stuck')
      mkdirSync(stuck)
      writeFileSync(join(stuck, 'weights.bin'), 'bin')
      rmHook.lockedPath = join(stuck, 'weights.bin')

      await expect(
        removeInstalledModel({ modelId: MODEL }, { root, runExclusive: alone }),
      ).resolves.toEqual({ ok: false, message: expect.stringContaining('EACCES') })

      expect(existsSync(join(dir, 'meta.json'))).toBe(true)
      expect(listInstalled(root).map((folder) => folder.dirName)).toEqual([basename(dir)])
    })
  })
})

describe('the execution provider a pipeline builds under', () => {
  const root = join(USERDATA, 'ep-root')
  const MODEL = 'Acme/Ep-Model'
  const unitVectors = async (texts: string[]) => ({
    tolist: () => texts.map(() => [1, 0]),
    dims: [texts.length, 2],
  })

  // Linux's table is cpu alone, so only another platform's tells a read EP from the fallback.
  beforeEach(() => {
    __setMainPlatformForTest('darwin')
  })

  afterEach(() => {
    __setMainPlatformForTest(null)
    __setPipelineFactoryForTest(null)
    rmSync(root, { recursive: true, force: true })
  })

  function modelFolder(runtime?: string): string {
    const dir = requireModelDir(MODEL, root)
    mkdirSync(dir, { recursive: true })
    if (runtime !== undefined) writeFileSync(join(dir, 'runtime.json'), runtime)
    return dir
  }

  async function epsBuiltFor(dir: string): Promise<string[]> {
    const eps: string[] = []
    __setPipelineFactoryForTest(async (_modelDir, ep) => {
      eps.push(ep)
      return stubPipeline(unitVectors)
    })
    await embed({ modelDir: dir, texts: ['a'] })
    return eps
  }

  it("builds under runtime.json's EP when this machine's table holds it", async () => {
    const dir = modelFolder(JSON.stringify({ ep: 'coreml', source: 'user' }))

    await expect(epsBuiltFor(dir)).resolves.toEqual(['coreml'])
  })

  it.each<[string, string | undefined]>([
    ['no runtime.json', undefined],
    ['a runtime.json that is not JSON', '{ not json'],
    ['a runtime.json naming no EP', JSON.stringify({ source: 'user' })],
    // The listing and the native reader read these as absent, so the picker shows the fallback.
    ['a runtime.json naming no source', JSON.stringify({ ep: 'coreml' })],
    ['a runtime.json naming an unknown source', JSON.stringify({ ep: 'coreml', source: 'device' })],
    [
      'an EP the table lacks (a folder from another device)',
      JSON.stringify({ ep: 'dml', source: 'user' }),
    ],
  ])('builds under CPU with %s', async (_label, runtime) => {
    const dir = modelFolder(runtime)

    await expect(epsBuiltFor(dir)).resolves.toEqual(['cpu'])
  })

  it('ignores a runtime.json that is a link, building under CPU', async () => {
    const dir = modelFolder()
    const outside = join(USERDATA, 'ep-outside.json')
    writeFileSync(outside, JSON.stringify({ ep: 'coreml', source: 'user' }))
    symlinkSync(outside, join(dir, 'runtime.json'))

    await expect(epsBuiltFor(dir)).resolves.toEqual(['cpu'])
  })

  it('reads the table of the machine it runs on', () => {
    __setMainPlatformForTest('linux')
    const dir = modelFolder(JSON.stringify({ ep: 'coreml', source: 'user' }))

    expect(readRuntimeEp(dir)).toBe('cpu')
  })
})
