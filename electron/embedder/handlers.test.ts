import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

import { embedderCallHandlers } from './handlers'
import { requireListedModelDir, requireModelDir } from './paths'
import { __setPipelineFactoryForTest, __setTokenizerFactoryForTest } from './service'

// Every call here passes ROOT, so userData is never read; the factory may not reach outer bindings.
vi.mock('electron', () => ({ app: { getPath: () => '/unused-userdata' } }))

const ROOT = mkdtempSync(join(tmpdir(), 'ave-handlers-test-'))
const MODEL = 'Xenova/all-MiniLM-L6-v2'

const countingTokenizer = (text: string) => ({ input_ids: { dims: [1, text.length] } })

function stubPipeline() {
  return Object.assign(
    async (texts: string[]) => ({ tolist: () => texts.map(() => [1, 0]), dims: [texts.length, 2] }),
    { tokenizer: countingTokenizer },
  )
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

afterEach(() => {
  __setPipelineFactoryForTest(null)
  __setTokenizerFactoryForTest(null)
})

afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

describe('isFolderBusy', () => {
  it('is true while a call on the folder runs and false once it settles', async () => {
    const tokenizerLoaded = deferred()
    __setTokenizerFactoryForTest(async () => {
      await tokenizerLoaded.promise
      return countingTokenizer
    })
    const calls = embedderCallHandlers(ROOT)
    const dir = requireModelDir(MODEL, ROOT)
    expect(calls.isFolderBusy(dir)).toBe(false)

    const counting = calls.countTokens({ modelId: MODEL, texts: ['abc'] })

    expect(calls.isFolderBusy(dir)).toBe(true)
    expect(calls.isFolderBusy(requireModelDir('acme/other', ROOT))).toBe(false)
    tokenizerLoaded.resolve()
    await expect(counting).resolves.toEqual({ ok: true, counts: [3] })
    expect(calls.isFolderBusy(dir)).toBe(false)
  })

  it('stays busy until the last of two overlapping calls settles', async () => {
    const pipelineLoaded = deferred()
    __setTokenizerFactoryForTest(async () => countingTokenizer)
    __setPipelineFactoryForTest(async () => {
      await pipelineLoaded.promise
      return stubPipeline()
    })
    const calls = embedderCallHandlers(ROOT)
    const dir = requireModelDir(MODEL, ROOT)

    const embedding = calls.embed({ modelId: MODEL, texts: ['a'] })
    await calls.countTokens({ modelId: MODEL, texts: ['a'] })

    expect(calls.isFolderBusy(dir)).toBe(true)
    pipelineLoaded.resolve()
    await embedding
    expect(calls.isFolderBusy(dir)).toBe(false)
  })
})

describe('the id rule', () => {
  const BAD_ID = 'acme/model.'

  it.each<[string, (calls: ReturnType<typeof embedderCallHandlers>) => Promise<unknown>]>([
    ['embed', (calls) => calls.embed({ modelId: BAD_ID, texts: ['a'] })],
    ['countTokens', (calls) => calls.countTokens({ modelId: BAD_ID, texts: ['a'] })],
    ['smokeTest', (calls) => calls.smokeTest({ modelId: BAD_ID })],
  ])('refuses %s on an id the rule refuses, though its folder exists', async (_name, call) => {
    const built: string[] = []
    __setTokenizerFactoryForTest(async (modelDir) => {
      built.push(modelDir)
      return countingTokenizer
    })
    __setPipelineFactoryForTest(async (modelDir) => {
      built.push(modelDir)
      return stubPipeline()
    })
    mkdirSync(requireListedModelDir(BAD_ID, ROOT), { recursive: true })

    await expect(call(embedderCallHandlers(ROOT))).rejects.toThrow(`Invalid model id "${BAD_ID}"`)
    expect(built).toEqual([])
  })
})

describe('runExclusive', () => {
  it('is busy while a call counts on the folder, and runs once the call settles', async () => {
    const tokenizerLoaded = deferred()
    __setTokenizerFactoryForTest(async () => {
      await tokenizerLoaded.promise
      return countingTokenizer
    })
    const calls = embedderCallHandlers(ROOT)
    const dir = requireModelDir(MODEL, ROOT)
    const work = vi.fn(async () => 'done')

    const counting = calls.countTokens({ modelId: MODEL, texts: ['abc'] })
    await expect(calls.runExclusive(dir, work)).resolves.toEqual({ busy: true })
    expect(work).not.toHaveBeenCalled()

    tokenizerLoaded.resolve()
    await counting
    await expect(calls.runExclusive(dir, work)).resolves.toEqual({ busy: false, value: 'done' })
  })

  it('refuses calls and a second run on its folder while it runs, and frees the folder after', async () => {
    __setTokenizerFactoryForTest(async () => countingTokenizer)
    const calls = embedderCallHandlers(ROOT)
    const dir = requireModelDir(MODEL, ROOT)
    const held = deferred()

    const running = calls.runExclusive(dir, () => held.promise)
    expect(calls.isFolderBusy(dir)).toBe(true)
    await expect(calls.countTokens({ modelId: MODEL, texts: ['abc'] })).resolves.toEqual({
      ok: false,
      error: { kind: 'init', message: expect.stringContaining('remove') },
    })
    await expect(calls.runExclusive(dir, async () => 'second')).resolves.toEqual({ busy: true })
    await expect(calls.countTokens({ modelId: 'acme/other', texts: ['abc'] })).resolves.toEqual({
      ok: true,
      counts: [3],
    })

    held.resolve()
    await expect(running).resolves.toEqual({ busy: false, value: undefined })
    expect(calls.isFolderBusy(dir)).toBe(false)
    await expect(calls.countTokens({ modelId: MODEL, texts: ['abc'] })).resolves.toEqual({
      ok: true,
      counts: [3],
    })
  })
})
