import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { __setMainPlatformForTest } from './execution-providers'
import { embedderCallHandlers } from './handlers'
import { setRuntimeEp } from './runtime-ep'
import { __setPipelineFactoryForTest, embed, evictPipeline, removeInstalledModel } from './service'
import type { EmbedderWriteResult } from './types'

// paths.ts imports electron's app for the default root; every call here passes its own root.
vi.mock('electron', () => ({ app: { getPath: () => '/unused-userdata' } }))

const MODEL_ID = 'Acme/Ep-Model'
const DIR_NAME = 'acme--ep-model'

// The change as main answers it, inside the handlers' per-folder call count.
const changeEp = (root: string, args: unknown) => embedderCallHandlers(root).setRuntimeEp(args)

// Observes each retire; the module's state stays the one the handlers share.
const retireHook = vi.hoisted(() => ({ onRetire: null as ((modelDir: string) => void) | null }))

vi.mock('./service', async (importOriginal) => {
  const actual = await importOriginal<{ retirePipeline: (modelDir: string) => void }>()
  return {
    ...actual,
    retirePipeline: (modelDir: string) => {
      retireHook.onRetire?.(modelDir)
      actual.retirePipeline(modelDir)
    },
  }
})

type FakeTensor = { tolist: () => number[][]; dims: number[] }

const unitVectors = async (texts: string[]): Promise<FakeTensor> => ({
  tolist: () => texts.map(() => [1, 0]),
  dims: [texts.length, 2],
})

function fakePipeline(
  run: (texts: string[]) => Promise<FakeTensor>,
  dispose: () => Promise<void> = async () => {},
) {
  // A fresh function per pipeline: assigning onto a shared `run` would give every fake one dispose.
  return Object.assign((texts: string[]) => run(texts), {
    tokenizer: (text: string) => ({ input_ids: { dims: [1, text.length] } }),
    dispose,
  })
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

const tempRoots: string[] = []

function tempRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(root)
  return root
}

function modelFolder(opts: { withMeta: boolean }): { root: string; dir: string } {
  const root = tempRoot('embedders-runtime-ep-')
  const dir = join(root, DIR_NAME)
  mkdirSync(dir)
  if (opts.withMeta) writeFileSync(join(dir, 'meta.json'), JSON.stringify({ id: MODEL_ID }))
  return { root, dir }
}

const readRuntime = (dir: string): unknown =>
  JSON.parse(readFileSync(join(dir, 'runtime.json'), 'utf8'))

const leftovers = (dir: string): string[] =>
  readdirSync(dir).filter((name) => name.endsWith('.tmp'))

// Linux's table is cpu alone, so only another platform's tells a written EP from the fallback.
beforeEach(() => {
  __setMainPlatformForTest('darwin')
})

afterEach(() => {
  retireHook.onRetire = null
  __setMainPlatformForTest(null)
  __setPipelineFactoryForTest(null)
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('setRuntimeEp', () => {
  it('writes { ep, source } for an EP the table holds, and the next embed builds once under it', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const builds: string[] = []
    __setPipelineFactoryForTest(async (_modelDir, ep) => {
      builds.push(ep)
      return fakePipeline(unitVectors)
    })
    await embed({ modelDir: dir, texts: ['a'] })

    await expect(
      changeEp(root, { modelId: MODEL_ID, ep: 'coreml', source: 'user', test: false }),
    ).resolves.toEqual({ ok: true })

    expect(readRuntime(dir)).toEqual({ ep: 'coreml', source: 'user' })
    expect(leftovers(dir)).toEqual([])
    await embed({ modelDir: dir, texts: ['b'] })
    await embed({ modelDir: dir, texts: ['c'] })
    expect(builds).toEqual(['cpu', 'coreml'])
  })

  // Retiring first would let an embed arriving during the write cache a session under the old file.
  it('writes runtime.json before it retires the cached pipeline', async () => {
    const { root } = modelFolder({ withMeta: true })
    let seenAtRetire: unknown = null
    retireHook.onRetire = (modelDir) => {
      seenAtRetire = existsSync(join(modelDir, 'runtime.json')) ? readRuntime(modelDir) : null
    }

    await changeEp(root, { modelId: MODEL_ID, ep: 'coreml', source: 'user', test: false })

    expect(seenAtRetire).toEqual({ ep: 'coreml', source: 'user' })
  })

  it('writes the catalog source as given, replacing an earlier file', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    writeFileSync(join(dir, 'runtime.json'), JSON.stringify({ ep: 'coreml', source: 'user' }))

    await changeEp(root, { modelId: MODEL_ID, ep: 'cpu', source: 'catalog', test: false })

    expect(readRuntime(dir)).toEqual({ ep: 'cpu', source: 'catalog' })
  })

  it("accepts an install's staged folder, which holds no meta.json yet", async () => {
    const { root, dir } = modelFolder({ withMeta: false })

    await expect(
      changeEp(root, { modelId: MODEL_ID, ep: 'coreml', source: 'user', test: false }),
    ).resolves.toEqual({ ok: true })

    expect(readRuntime(dir)).toEqual({ ep: 'coreml', source: 'user' })
  })

  it("refuses an EP outside this machine's table, writing and evicting nothing", async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const dispose = vi.fn(async () => {})
    let builds = 0
    __setPipelineFactoryForTest(async () => {
      builds += 1
      return fakePipeline(unitVectors, dispose)
    })
    await embed({ modelDir: dir, texts: ['a'] })

    await expect(
      changeEp(root, { modelId: MODEL_ID, ep: 'dml', source: 'user', test: true }),
    ).resolves.toEqual({
      ok: false,
      message: 'Execution provider "dml" is not available on this platform',
    })

    expect(existsSync(join(dir, 'runtime.json'))).toBe(false)
    await embed({ modelDir: dir, texts: ['b'] })
    expect(builds).toBe(1)
    expect(dispose).not.toHaveBeenCalled()
  })

  it('refuses an id with no folder, creating none', async () => {
    const { root } = modelFolder({ withMeta: true })

    await expect(
      changeEp(root, { modelId: 'acme/never-installed', ep: 'cpu', source: 'user', test: false }),
    ).resolves.toEqual({ ok: false, message: 'No model folder for "acme/never-installed"' })

    expect(existsSync(join(root, 'acme--never-installed'))).toBe(false)
  })

  it('refuses a model folder that is a link, writing nothing through it', async () => {
    const root = tempRoot('embedders-runtime-ep-')
    const target = tempRoot('embedders-runtime-ep-target-')
    symlinkSync(target, join(root, DIR_NAME))

    await expect(
      changeEp(root, { modelId: MODEL_ID, ep: 'cpu', source: 'user', test: false }),
    ).resolves.toEqual({ ok: false, message: expect.stringMatching(/symbolic link/) })

    expect(readdirSync(target)).toEqual([])
  })

  it('refuses a runtime.json that is a symbolic link and writes nothing through it', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const outside = join(tempRoot('embedders-runtime-ep-outside-'), 'runtime.json')
    writeFileSync(outside, '{"ep":"cpu","source":"user"}')
    symlinkSync(outside, join(dir, 'runtime.json'))

    const result = await changeEp(root, {
      modelId: MODEL_ID,
      ep: 'coreml',
      source: 'user',
      test: false,
    })

    expect(result).toEqual({ ok: false, message: expect.stringMatching(/symbolic link/) })
    expect(readFileSync(outside, 'utf8')).toBe('{"ep":"cpu","source":"user"}')
    expect(lstatSync(join(dir, 'runtime.json')).isSymbolicLink()).toBe(true)
  })

  it('refuses an id the id rule refuses and writes nothing into its folder', async () => {
    const root = tempRoot('embedders-runtime-ep-')
    const dir = join(root, 'acme--model.')
    mkdirSync(dir)
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ id: 'acme/model.' }))

    await expect(
      changeEp(root, { modelId: 'acme/model.', ep: 'coreml', source: 'user', test: false }),
    ).resolves.toEqual({
      ok: false,
      message: expect.stringContaining('Invalid model id "acme/model."'),
    })
    expect(readdirSync(dir)).toEqual(['meta.json'])
  })

  it('refuses an id that escapes the root', async () => {
    const { root } = modelFolder({ withMeta: true })

    await expect(
      changeEp(root, { modelId: '../outside', ep: 'cpu', source: 'user', test: false }),
    ).resolves.toEqual({
      ok: false,
      message: expect.stringContaining('Invalid model id "../outside"'),
    })
  })

  it.each<[string, unknown, string]>([
    ['no payload', undefined, 'Malformed execution-provider request'],
    [
      'a non-string id',
      { modelId: 7, ep: 'cpu', source: 'user', test: false },
      'modelId must be a string',
    ],
    [
      'a non-string EP',
      { modelId: MODEL_ID, ep: null, source: 'user', test: false },
      'ep must be a string',
    ],
    [
      'an unknown source',
      { modelId: MODEL_ID, ep: 'cpu', source: 'device', test: false },
      'source must be "catalog" or "user"',
    ],
    [
      'a missing test flag',
      { modelId: MODEL_ID, ep: 'cpu', source: 'user' },
      'test must be a boolean',
    ],
  ])('refuses %s, writing nothing', async (_label, args, message) => {
    const { root, dir } = modelFolder({ withMeta: true })

    await expect(changeEp(root, args)).resolves.toEqual({
      ok: false,
      message,
    })

    expect(existsSync(join(dir, 'runtime.json'))).toBe(false)
  })
})

describe('setRuntimeEp with test: true', () => {
  it('smoke-tests a pipeline built under the new EP outside the cache, disposes it, then writes and retires', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const builds: string[] = []
    const disposed: string[] = []
    __setPipelineFactoryForTest(async (_modelDir, ep) => {
      builds.push(ep)
      return fakePipeline(unitVectors, async () => {
        disposed.push(ep)
      })
    })
    await embed({ modelDir: dir, texts: ['a'] })

    await expect(
      changeEp(root, { modelId: MODEL_ID, ep: 'coreml', source: 'user', test: true }),
    ).resolves.toEqual({ ok: true })

    expect(builds).toEqual(['cpu', 'coreml'])
    await vi.waitFor(() => expect(disposed).toEqual(['coreml', 'cpu']))
    expect(readRuntime(dir)).toEqual({ ep: 'coreml', source: 'user' })
    await embed({ modelDir: dir, texts: ['b'] })
    expect(builds).toEqual(['cpu', 'coreml', 'coreml'])
  })

  it('writes nothing and keeps the cached pipeline when the test build fails', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const builds: string[] = []
    const dispose = vi.fn(async () => {})
    __setPipelineFactoryForTest(async (_modelDir, ep) => {
      builds.push(ep)
      if (ep === 'coreml') throw new Error('CoreML could not compile the graph')
      return fakePipeline(unitVectors, dispose)
    })
    await embed({ modelDir: dir, texts: ['a'] })

    await expect(
      changeEp(root, { modelId: MODEL_ID, ep: 'coreml', source: 'user', test: true }),
    ).resolves.toEqual({ ok: false, message: 'CoreML could not compile the graph' })

    expect(existsSync(join(dir, 'runtime.json'))).toBe(false)
    await embed({ modelDir: dir, texts: ['b'] })
    expect(builds).toEqual(['cpu', 'coreml'])
    expect(dispose).not.toHaveBeenCalled()
  })

  it('writes nothing and disposes the test pipeline when its embed fails', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const disposed: string[] = []
    __setPipelineFactoryForTest(async (_modelDir, ep) =>
      fakePipeline(
        async (texts) => {
          if (ep === 'coreml') throw new Error('CoreML run failed')
          return unitVectors(texts)
        },
        async () => {
          disposed.push(ep)
        },
      ),
    )
    await embed({ modelDir: dir, texts: ['a'] })

    await expect(
      changeEp(root, { modelId: MODEL_ID, ep: 'coreml', source: 'user', test: true }),
    ).resolves.toEqual({ ok: false, message: 'CoreML run failed' })

    expect(disposed).toEqual(['coreml'])
    expect(existsSync(join(dir, 'runtime.json'))).toBe(false)
  })

  it.each<[string, number[], string]>([
    [
      'NaN',
      [Number.NaN, Number.NaN],
      'Execution provider "coreml" produced an embedding with a non-finite value',
    ],
    [
      'infinite',
      [Number.POSITIVE_INFINITY, 0],
      'Execution provider "coreml" produced an embedding with a non-finite value',
    ],
    ['empty', [], 'Execution provider "coreml" produced an empty embedding'],
  ])('writes nothing when the test embedding is %s', async (_label, vector, message) => {
    const { root, dir } = modelFolder({ withMeta: true })
    __setPipelineFactoryForTest(async () =>
      fakePipeline(async (texts) => ({
        tolist: () => texts.map(() => vector),
        dims: [texts.length, vector.length],
      })),
    )

    await expect(
      changeEp(root, { modelId: MODEL_ID, ep: 'coreml', source: 'user', test: true }),
    ).resolves.toEqual({ ok: false, message })

    expect(existsSync(join(dir, 'runtime.json'))).toBe(false)
  })
})

describe('the retired pipeline', () => {
  it('is disposed only once the call running on the folder settles', async () => {
    const { root } = modelFolder({ withMeta: true })
    const gate = deferred()
    const runStarted = deferred()
    const dispose = vi.fn(async () => {})
    __setPipelineFactoryForTest(async () =>
      fakePipeline(async (texts) => {
        runStarted.resolve()
        await gate.promise
        return unitVectors(texts)
      }, dispose),
    )
    const calls = embedderCallHandlers(root)
    const running = calls.embed({ modelId: MODEL_ID, texts: ['a'] })
    await runStarted.promise

    await expect(
      calls.setRuntimeEp({ modelId: MODEL_ID, ep: 'coreml', source: 'user', test: false }),
    ).resolves.toEqual({ ok: true })
    await new Promise((resolve) => setImmediate(resolve))
    expect(dispose).not.toHaveBeenCalled()

    gate.resolve()
    await expect(running).resolves.toMatchObject({ ok: true })
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1))
  })

  it('is disposed only once the last of two calls running on the folder settles', async () => {
    const { root } = modelFolder({ withMeta: true })
    const firstGate = deferred()
    const secondGate = deferred()
    const firstStarted = deferred()
    const secondStarted = deferred()
    let runs = 0
    const dispose = vi.fn(async () => {})
    __setPipelineFactoryForTest(async () =>
      fakePipeline(async (texts) => {
        runs += 1
        if (runs === 1) {
          firstStarted.resolve()
          await firstGate.promise
        } else {
          secondStarted.resolve()
          await secondGate.promise
        }
        return unitVectors(texts)
      }, dispose),
    )
    const calls = embedderCallHandlers(root)
    const first = calls.embed({ modelId: MODEL_ID, texts: ['a'] })
    const second = calls.embed({ modelId: MODEL_ID, texts: ['b'] })
    await Promise.all([firstStarted.promise, secondStarted.promise])

    await expect(
      calls.setRuntimeEp({ modelId: MODEL_ID, ep: 'coreml', source: 'user', test: false }),
    ).resolves.toEqual({ ok: true })

    firstGate.resolve()
    await expect(first).resolves.toMatchObject({ ok: true })
    await new Promise((resolve) => setImmediate(resolve))
    expect(dispose).not.toHaveBeenCalled()

    secondGate.resolve()
    await expect(second).resolves.toMatchObject({ ok: true })
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1))
  })

  it('is disposed by an evict while it waits for the folder to go idle', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const gate = deferred()
    const runStarted = deferred()
    const dispose = vi.fn(async () => {})
    __setPipelineFactoryForTest(async () =>
      fakePipeline(async (texts) => {
        runStarted.resolve()
        await gate.promise
        return unitVectors(texts)
      }, dispose),
    )
    const calls = embedderCallHandlers(root)
    const running = calls.embed({ modelId: MODEL_ID, texts: ['a'] })
    await runStarted.promise
    await calls.setRuntimeEp({ modelId: MODEL_ID, ep: 'coreml', source: 'user', test: false })
    expect(dispose).not.toHaveBeenCalled()

    await evictPipeline(dir)

    expect(dispose).toHaveBeenCalledTimes(1)
    gate.resolve()
    await running
    await new Promise((resolve) => setImmediate(resolve))
    expect(dispose).toHaveBeenCalledTimes(1)
  })

  // The release has already dequeued it, so an evict for a Remove finds nothing left to dispose.
  it('holds an evict until the release the folder going idle started has finished', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const runGate = deferred()
    const runStarted = deferred()
    const disposeGate = deferred()
    const disposeStarted = deferred()
    __setPipelineFactoryForTest(async () =>
      fakePipeline(
        async (texts) => {
          runStarted.resolve()
          await runGate.promise
          return unitVectors(texts)
        },
        async () => {
          disposeStarted.resolve()
          await disposeGate.promise
        },
      ),
    )
    const calls = embedderCallHandlers(root)
    const running = calls.embed({ modelId: MODEL_ID, texts: ['a'] })
    await runStarted.promise
    await calls.setRuntimeEp({ modelId: MODEL_ID, ep: 'coreml', source: 'user', test: false })
    runGate.resolve()
    await running
    await disposeStarted.promise

    let evicted = false
    const evicting = evictPipeline(dir).then(() => {
      evicted = true
    })
    await new Promise((resolve) => setImmediate(resolve))
    expect(evicted).toBe(false)

    disposeGate.resolve()
    await evicting
    expect(evicted).toBe(true)
  })
})

// A renderer reload resets the renderer's hold, so main's count must cover the change too.
describe("an EP change in main's per-folder call count", () => {
  it('refuses a Remove on the folder while the change runs, and allows one once it ends', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const testRunning = deferred()
    const testGate = deferred()
    __setPipelineFactoryForTest(async (_modelDir, ep) =>
      fakePipeline(async (texts) => {
        if (ep === 'coreml') {
          testRunning.resolve()
          await testGate.promise
        }
        return unitVectors(texts)
      }),
    )
    const calls = embedderCallHandlers(root)
    const changing = calls.setRuntimeEp({
      modelId: MODEL_ID,
      ep: 'coreml',
      source: 'user',
      test: true,
    })
    await testRunning.promise

    await expect(
      removeInstalledModel({ modelId: MODEL_ID }, { root, runExclusive: calls.runExclusive }),
    ).resolves.toEqual({ ok: false, reason: 'busy' })
    expect(existsSync(join(dir, 'meta.json'))).toBe(true)

    testGate.resolve()
    await expect(changing).resolves.toEqual({ ok: true })
    await expect(
      removeInstalledModel({ modelId: MODEL_ID }, { root, runExclusive: calls.runExclusive }),
    ).resolves.toEqual({ ok: true })
    expect(existsSync(dir)).toBe(false)
  })

  it('refuses a second change on the folder while one runs, and takes one once it ends', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const testRunning = deferred()
    const testGate = deferred()
    const tested: string[] = []
    __setPipelineFactoryForTest(async (_modelDir, ep) =>
      fakePipeline(async (texts) => {
        tested.push(ep)
        if (ep === 'coreml') {
          testRunning.resolve()
          await testGate.promise
        }
        return unitVectors(texts)
      }),
    )
    const calls = embedderCallHandlers(root)
    const first = calls.setRuntimeEp({
      modelId: MODEL_ID,
      ep: 'coreml',
      source: 'user',
      test: true,
    })
    await testRunning.promise

    await expect(
      calls.setRuntimeEp({ modelId: MODEL_ID, ep: 'cpu', source: 'user', test: true }),
    ).resolves.toEqual({ ok: false, reason: 'change-running' })
    expect(tested).toEqual(['coreml'])

    testGate.resolve()
    await expect(first).resolves.toEqual({ ok: true })
    expect(readRuntime(dir)).toEqual({ ep: 'coreml', source: 'user' })
    await expect(
      calls.setRuntimeEp({ modelId: MODEL_ID, ep: 'cpu', source: 'user', test: true }),
    ).resolves.toEqual({ ok: true })
    expect(readRuntime(dir)).toEqual({ ep: 'cpu', source: 'user' })
  })

  it('releases the pipeline it retires once its own count drops, after it answers', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const disposeGate = deferred()
    const busyAtDispose: boolean[] = []
    const calls = embedderCallHandlers(root)
    __setPipelineFactoryForTest(async () =>
      fakePipeline(unitVectors, async () => {
        busyAtDispose.push(calls.isFolderBusy(dir))
        await disposeGate.promise
      }),
    )
    await calls.embed({ modelId: MODEL_ID, texts: ['a'] })
    const answered = vi.fn()

    const changing = calls
      .setRuntimeEp({ modelId: MODEL_ID, ep: 'coreml', source: 'user', test: false })
      .then(answered)

    await vi.waitFor(() => expect(busyAtDispose).toEqual([false]))
    expect(answered).toHaveBeenCalledWith({ ok: true })
    disposeGate.resolve()
    await changing
  })

  it("counts an install's test-free write on its staged folder, leaving the count at zero", async () => {
    const { root, dir } = modelFolder({ withMeta: false })
    const calls = embedderCallHandlers(root)
    const busyAtRetire: boolean[] = []
    retireHook.onRetire = (modelDir) => busyAtRetire.push(calls.isFolderBusy(modelDir))

    await expect(
      calls.setRuntimeEp({ modelId: MODEL_ID, ep: 'coreml', source: 'user', test: false }),
    ).resolves.toEqual({ ok: true })

    expect(busyAtRetire).toEqual([true])
    expect(readRuntime(dir)).toEqual({ ep: 'coreml', source: 'user' })
    expect(calls.isFolderBusy(dir)).toBe(false)
  })

  // The change has answered, so the Remove passes main's busy check while the old pipeline it
  // retired is still being disposed: the evict must wait for that release.
  it('holds a Remove issued right after the change answers until the old pipeline is disposed', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    const disposeGate = deferred()
    const disposeStarted = deferred()
    __setPipelineFactoryForTest(async () =>
      fakePipeline(unitVectors, async () => {
        disposeStarted.resolve()
        await disposeGate.promise
      }),
    )
    const calls = embedderCallHandlers(root)
    await calls.embed({ modelId: MODEL_ID, texts: ['a'] })
    await expect(
      calls.setRuntimeEp({ modelId: MODEL_ID, ep: 'coreml', source: 'user', test: false }),
    ).resolves.toEqual({ ok: true })
    await disposeStarted.promise

    const removing = removeInstalledModel(
      { modelId: MODEL_ID },
      { root, runExclusive: calls.runExclusive },
    )
    // By the end of a later Remove of as many files that nothing holds, this one would be done too.
    const free = modelFolder({ withMeta: true })
    writeFileSync(join(free.dir, 'runtime.json'), '{}')
    await expect(
      removeInstalledModel(
        { modelId: MODEL_ID },
        { root: free.root, runExclusive: calls.runExclusive },
      ),
    ).resolves.toEqual({ ok: true })
    expect(existsSync(join(dir, 'meta.json'))).toBe(true)

    disposeGate.resolve()
    await expect(removing).resolves.toEqual({ ok: true })
    expect(existsSync(dir)).toBe(false)
  })

  it.each<[string, unknown]>([
    ['a malformed payload', { modelId: MODEL_ID, ep: 'cpu', source: 'user' }],
    ['an id escaping the root', { modelId: '../outside', ep: 'cpu', source: 'user', test: false }],
    ['an EP outside the table', { modelId: MODEL_ID, ep: 'dml', source: 'user', test: false }],
    ['an id with no folder', { modelId: 'acme/absent', ep: 'cpu', source: 'user', test: false }],
  ])('refuses %s without counting a call', async (_label, args) => {
    const { root } = modelFolder({ withMeta: true })
    const runOnFolder = vi.fn((_modelDir: string, change: () => Promise<EmbedderWriteResult>) =>
      change(),
    )

    await expect(setRuntimeEp(args, { root, runOnFolder })).resolves.toMatchObject({ ok: false })

    expect(runOnFolder).not.toHaveBeenCalled()
    expect(readdirSync(root)).toEqual([DIR_NAME])
  })
})
