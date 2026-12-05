import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'
import type { EmbedderBridge } from '@/types/embedder-bridge'

import type { InstalledModelInfo, ReadyInstalledModel } from './installed'
import { __resetRemovalMarksForTest, tryMarkLocalModelForRemoval } from './local/removal-mark'
import { testInstalledModel } from './test-installed'

type EmbedResult = Awaited<ReturnType<EmbedderBridge['embed']>>
type RecordResult = Awaited<ReturnType<EmbedderBridge['recordTestOutcome']>>

const AT = 1_700_000_000_000

// Non-catalog: its config comes from the manifest alone, no prefix and its installed dim.
const TINY: ReadyInstalledModel = {
  id: 'acme/tiny-embed',
  dirName: 'acme--tiny-embed',
  sizeBytes: 1024,
  corruptMeta: false,
  source: 'custom-import',
  installedAt: AT,
  dim: 2,
  files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
  missingFiles: [],
}

const ONE_VECTOR: EmbedResult = { ok: true, vectors: [[0.6, 0.8]], dim: 2, truncated: [] }
const RECORDED: RecordResult = { ok: true }

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

function stubBridge(bridge: {
  embed: EmbedderBridge['embed']
  recordTestOutcome: EmbedderBridge['recordTestOutcome']
}) {
  const embed = vi.fn(bridge.embed)
  const recordTestOutcome = vi.fn(bridge.recordTestOutcome)
  vi.stubGlobal('window', { aventurasEmbedder: { embed, recordTestOutcome } })
  return { embed, recordTestOutcome }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  __resetRemovalMarksForTest()
})

describe('testInstalledModel', () => {
  it('records a passing test and returns its result', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(AT)
    const bridge = stubBridge({
      embed: async () => ONE_VECTOR,
      recordTestOutcome: async () => RECORDED,
    })

    await expect(testInstalledModel(TINY)).resolves.toEqual({ ok: true, dim: 2, ms: 0 })

    expect(bridge.embed).toHaveBeenCalledWith({
      modelId: TINY.id,
      texts: ['embedder health check'],
    })
    expect(bridge.recordTestOutcome).toHaveBeenCalledTimes(1)
    expect(bridge.recordTestOutcome).toHaveBeenCalledWith({
      modelId: TINY.id,
      outcome: { at: AT, ok: true },
    })
  })

  it('records a failing test with its message', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(AT)
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const bridge = stubBridge({
      embed: async () => ({ ok: false, error: { kind: 'init', message: 'session never came up' } }),
      recordTestOutcome: async () => RECORDED,
    })

    await expect(testInstalledModel(TINY)).resolves.toEqual({
      ok: false,
      kind: 'init',
      message: 'session never came up',
    })
    expect(bridge.recordTestOutcome).toHaveBeenCalledWith({
      modelId: TINY.id,
      outcome: { at: AT, ok: false, message: 'session never came up' },
    })
  })

  it('holds the model from the embed through the record', async () => {
    const embedded = deferred<EmbedResult>()
    const recorded = deferred<RecordResult>()
    const bridge = stubBridge({
      embed: () => embedded.promise,
      recordTestOutcome: () => recorded.promise,
    })

    const result = testInstalledModel(TINY)
    await vi.waitFor(() => expect(bridge.embed).toHaveBeenCalled())
    expect(tryMarkLocalModelForRemoval(TINY.id)).toEqual({ ok: false, reason: 'held' })

    embedded.resolve(ONE_VECTOR)
    await vi.waitFor(() => expect(bridge.recordTestOutcome).toHaveBeenCalled())
    // Past the embed: a remove now would delete the folder the record is writing into.
    expect(tryMarkLocalModelForRemoval(TINY.id)).toEqual({ ok: false, reason: 'held' })

    recorded.resolve(RECORDED)
    await expect(result).resolves.toMatchObject({ ok: true })
    const mark = tryMarkLocalModelForRemoval(TINY.id)
    expect(mark.ok).toBe(true)
    if (mark.ok) mark.release()
  })

  it('refuses a model being removed, without embedding or recording', async () => {
    const bridge = stubBridge({
      embed: async () => ONE_VECTOR,
      recordTestOutcome: async () => RECORDED,
    })
    const mark = tryMarkLocalModelForRemoval(TINY.id)
    expect(mark.ok).toBe(true)

    await expect(testInstalledModel(TINY)).resolves.toMatchObject({ ok: false, kind: 'init' })
    expect(bridge.embed).not.toHaveBeenCalled()
    expect(bridge.recordTestOutcome).not.toHaveBeenCalled()
  })

  it.each<[string, InstalledModelInfo]>([
    ['missing a file', { ...TINY, missingFiles: ['tokenizer.json'] }],
    [
      'with a corrupt manifest',
      {
        id: TINY.id,
        dirName: TINY.dirName,
        sizeBytes: TINY.sizeBytes,
        corruptMeta: true,
        source: null,
        installedAt: null,
        dim: null,
        files: [],
        missingFiles: [],
      },
    ],
  ])('refuses an install %s without touching the bridge', async (_label, model) => {
    const bridge = stubBridge({
      embed: async () => ONE_VECTOR,
      recordTestOutcome: async () => RECORDED,
    })

    await expect(testInstalledModel(model)).resolves.toMatchObject({ ok: false, kind: 'init' })
    expect(bridge.embed).not.toHaveBeenCalled()
    expect(bridge.recordTestOutcome).not.toHaveBeenCalled()
  })

  it('refuses a catalog install no integration is registered for, without touching the bridge', async () => {
    const bridge = stubBridge({
      embed: async () => ONE_VECTOR,
      recordTestOutcome: async () => RECORDED,
    })

    await expect(testInstalledModel({ ...TINY, source: 'catalog' })).resolves.toEqual({
      ok: false,
      kind: 'init',
      message: 'No embedder integration registered for model "acme/tiny-embed"',
    })
    expect(bridge.embed).not.toHaveBeenCalled()
    expect(bridge.recordTestOutcome).not.toHaveBeenCalled()
  })

  it.each<[string, () => Promise<RecordResult>]>([
    ['refused', async () => ({ ok: false, message: 'disk full' })],
    [
      'rejected',
      async () => {
        throw new Error('disk full')
      },
    ],
  ])('logs a %s record and still returns the test result', async (_label, recordTestOutcome) => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    stubBridge({ embed: async () => ONE_VECTOR, recordTestOutcome })

    await expect(testInstalledModel(TINY)).resolves.toMatchObject({ ok: true, dim: 2 })
    expect(warn).toHaveBeenCalledWith('embedder.test_outcome_record_failed', {
      modelId: TINY.id,
      error: 'disk full',
    })
  })
})
