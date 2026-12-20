import { describe, expect, it } from 'vitest'

import type { DownloadPlanRow, HfGraphOption, ResolvedHfModel } from '@/lib/embedder'

import {
  type AcceptedLicense,
  type CatalogEntry,
  type DialogAction,
  type DialogState,
  type FailReason,
  type HfInstallOptions,
  type HfSeed,
  type ImportBundle,
  type ImportFailure,
  type ImportValues,
  type ModelMeta,
  initialState,
  reducer,
} from './embedder-download-dialog-machine'

const sampleEntry: CatalogEntry = {
  id: 'minilm-l6',
  displayName: 'MiniLM-L6 (lightweight)',
  source: 'huggingface.co/Xenova/all-MiniLM-L6-v2-q8',
  revision: 'abc123def456',
  sizeBytes: 25_000_000,
  files: ['model.onnx', 'tokenizer.json', 'tokenizer_config.json'],
}

const sampleMeta: ModelMeta = {
  displayName: sampleEntry.displayName,
  source: sampleEntry.source,
  revision: sampleEntry.revision,
  sizeBytes: sampleEntry.sizeBytes,
  fileCount: sampleEntry.files.length,
}

const HF_ID = 'acme/tiny-embedder'
const HF_SHA = '5090578d9565bb06545b4552f76e6bc2c93e4a66'
const CORE_BYTES = 712_677

const planRow = (repoPath: string, fileName: string, sizeBytes: number): DownloadPlanRow => ({
  url: `https://huggingface.co/${HF_ID}/resolve/${HF_SHA}/${repoPath}`,
  fileName,
  repoPath,
  expectedSha256: null,
  sizeBytes,
})

const quantizedGraph: HfGraphOption = {
  repoPath: 'onnx/model_quantized.onnx',
  sizeBytes: 23_000_000,
  sidecars: [],
  graph: planRow('onnx/model_quantized.onnx', 'model.onnx', 23_000_000),
}

const shardedGraph: HfGraphOption = {
  repoPath: 'onnx/model_fp16.onnx',
  sizeBytes: 300_000_000,
  sidecars: [
    planRow('onnx/model_fp16.onnx_data', 'model_fp16.onnx_data', 200_000_000),
    planRow('onnx/model_fp16.onnx_data_1', 'model_fp16.onnx_data_1', 99_500_000),
  ],
  graph: planRow('onnx/model_fp16.onnx', 'model.onnx', 500_000),
}

const hfOptions: HfInstallOptions = {
  ep: 'cpu',
  documentPrefix: '',
  queryPrefix: '',
  graphRepoPath: quantizedGraph.repoPath,
}

// The three JSON files total CORE_BYTES.
const hfModel: ResolvedHfModel = {
  id: HF_ID,
  revision: HF_SHA,
  sourceUrl: `https://huggingface.co/${HF_ID}`,
  coreFiles: [
    planRow('config.json', 'config.json', 650),
    planRow('tokenizer.json', 'tokenizer.json', 711_661),
    planRow('tokenizer_config.json', 'tokenizer_config.json', 366),
  ],
  graphs: [quantizedGraph, shardedGraph],
}

const hfSeed: HfSeed = { model: hfModel, options: hfOptions }

// What hfLicense's Accept carries into ep-picker.
const hfAccepted: AcceptedLicense = { text: '', name: '', kind: 'model-card' }

const hfMeta: ModelMeta = {
  displayName: HF_ID,
  source: `https://huggingface.co/${HF_ID}`,
  revision: HF_SHA,
  sizeBytes: CORE_BYTES + quantizedGraph.sizeBytes,
  fileCount: 4,
}

const hfCardFetched: DialogAction = {
  type: 'card-fetched',
  meta: hfMeta,
  licenseText: '',
  licenseName: '',
  licenseKind: 'model-card',
  variant: 'hf-id',
  hf: hfSeed,
}

type LicenseState = Extract<DialogState, { kind: 'license' }>

const hfLicense: LicenseState = {
  kind: 'license',
  meta: hfMeta,
  licenseText: '',
  licenseName: '',
  licenseKind: 'model-card',
  variant: 'hf-id',
  hf: hfSeed,
}

const catalogLicense: LicenseState = {
  kind: 'license',
  meta: sampleMeta,
  licenseText: '…',
  licenseName: 'Apache 2.0',
  licenseKind: 'license',
  variant: 'catalog',
}

const sampleBundle: ImportBundle = {
  handle: 'pick-1',
  files: [
    { name: 'model_quantized.onnx', sizeBytes: 42_000_000 },
    { name: 'model_quantized.onnx_data', sizeBytes: 300_000_000 },
    { name: 'config.json', sizeBytes: 1_000 },
    { name: 'tokenizer.json', sizeBytes: 1_200_000 },
    { name: 'tokenizer_config.json', sizeBytes: 3_000 },
  ],
}
const BUNDLE_BYTES = 42_000_000 + 300_000_000 + 1_000 + 1_200_000 + 3_000

const importValues: ImportValues = {
  modelId: 'my-org/my-finetune',
  options: { ep: 'nnapi', documentPrefix: 'search_document: ', queryPrefix: '' },
}

describe('initialState', () => {
  it('catalog init jumps to card-fetch with derived meta', () => {
    expect(initialState({ kind: 'catalog', entry: sampleEntry }, 'cpu')).toEqual({
      kind: 'card-fetch',
      meta: sampleMeta,
    })
  })

  it('hf-id init with non-empty input goes to resolving with that input', () => {
    expect(initialState({ kind: 'hf-id', input: HF_ID }, 'cpu')).toEqual({
      kind: 'resolving',
      input: HF_ID,
    })
  })

  it('hf-id init with empty input goes to hf-input', () => {
    expect(initialState({ kind: 'hf-id', input: '' }, 'cpu')).toEqual({ kind: 'hf-input' })
  })

  it('import init opens import-confirm with an empty id, empty prefixes and the given EP', () => {
    expect(initialState({ kind: 'import', bundle: sampleBundle }, 'cpu')).toEqual({
      kind: 'import-confirm',
      bundle: sampleBundle,
      values: {
        modelId: '',
        options: { ep: 'cpu', documentPrefix: '', queryPrefix: '' },
      },
      failure: null,
    })
  })

  it("import init takes the host's default EP", () => {
    const state = initialState({ kind: 'import', bundle: sampleBundle }, 'xnnpack')
    expect(state.kind === 'import-confirm' && state.values.options.ep).toBe('xnnpack')
  })
})

describe('reducer — the HF-id path', () => {
  it('runs hf-input → resolving → license → ep-picker → downloading → verifying → done', () => {
    let state = initialState({ kind: 'hf-id', input: '' }, 'cpu')
    const kinds: string[] = [state.kind]
    const step = (action: DialogAction) => {
      state = reducer(state, action)
      kinds.push(state.kind)
    }

    step({ type: 'submit-hf-input', input: HF_ID })
    step(hfCardFetched)
    step({ type: 'license-accepted' })
    step({ type: 'ep-confirmed', options: { ...hfOptions, graphRepoPath: shardedGraph.repoPath } })
    step({
      type: 'files-planned',
      files: ['model.onnx', 'model_fp16.onnx_data', 'model_fp16.onnx_data_1', 'config.json'],
    })
    step({ type: 'all-downloaded' })
    step({ type: 'verify-progress', file: 'config.json', result: 'hashed' })
    step({ type: 'all-verified', modelId: HF_ID })

    expect(kinds).toEqual([
      'hf-input',
      'resolving',
      'license',
      'ep-picker',
      'downloading',
      'downloading',
      'verifying',
      'verifying',
      'done',
    ])
    expect(state).toEqual({
      kind: 'done',
      modelId: HF_ID,
      meta: { ...hfMeta, sizeBytes: CORE_BYTES + 300_000_000, fileCount: 6 },
    })
  })

  it('carries the variant and the HF seed from resolving into license', () => {
    expect(reducer({ kind: 'resolving', input: HF_ID }, hfCardFetched)).toEqual(hfLicense)
  })

  it('license-accepted on an HF-id license opens ep-picker with the seed and the license', () => {
    expect(reducer(hfLicense, { type: 'license-accepted' })).toEqual({
      kind: 'ep-picker',
      meta: hfMeta,
      hf: hfSeed,
      license: hfAccepted,
    })
  })

  it('types an HF-id license and its card-fetched action as carrying the seed', () => {
    const { hf: _seed, ...seedlessState } = hfLicense
    // @ts-expect-error an HF-id license without its seed would leave Accept with nowhere to go
    const license: LicenseState = seedlessState
    const { hf: _actionSeed, ...seedlessAction } = hfCardFetched
    // @ts-expect-error an HF-id card-fetched carries the seed its license needs
    const action: DialogAction = seedlessAction
    expect('hf' in license).toBe(false)
    expect('hf' in action).toBe(false)
  })

  it('types HF-id options as naming a graph and import values as naming none', () => {
    const { graphRepoPath: _path, ...graphless } = hfOptions
    // @ts-expect-error an HF-id download needs the graph it fetches
    const options: HfInstallOptions = graphless
    const values: ImportValues = {
      modelId: 'my-org/my-finetune',
      // @ts-expect-error an import picks no graph
      options: { ...graphless, graphRepoPath: null },
    }
    expect('graphRepoPath' in options).toBe(false)
    expect(values.modelId).toBe('my-org/my-finetune')
  })

  it('types the resolved model as holding at least one graph', () => {
    // @ts-expect-error an ep-picker over no graph would leave Continue with nothing to download
    const model: ResolvedHfModel = { ...hfModel, graphs: [] }
    expect(model.graphs).toHaveLength(0)
  })

  it('ep-confirmed sizes the download from the default graph when that one is kept', () => {
    const state = reducer(
      { kind: 'ep-picker', meta: hfMeta, hf: hfSeed, license: hfAccepted },
      { type: 'ep-confirmed', options: hfOptions },
    )
    expect(state).toEqual({
      kind: 'downloading',
      meta: { ...hfMeta, sizeBytes: CORE_BYTES + 23_000_000, fileCount: 4 },
      progressByFile: {},
    })
  })

  it.each([
    ['not-found', 'not found'],
    ['gated', 'gated'],
    ['unreachable', 'HTTP 503'],
    ['rate-limited', 'HTTP 429'],
    ['refused', 'HTTP 451'],
  ] as const)('resolve-failed (%s) fails as resolve-failed with its cause', (cause, message) => {
    expect(
      reducer({ kind: 'resolving', input: HF_ID }, { type: 'resolve-failed', cause, message }),
    ).toEqual({
      kind: 'failed',
      meta: null,
      reason: { kind: 'resolve-failed', cause, message },
    })
  })

  it('a card fetch that fails after resolution reads as unreachable', () => {
    expect(
      reducer(
        { kind: 'resolving', input: HF_ID },
        { type: 'card-fetch-failed', message: 'timeout' },
      ),
    ).toEqual({
      kind: 'failed',
      meta: null,
      reason: { kind: 'resolve-failed', cause: 'unreachable', message: 'timeout' },
    })
  })

  it('validation-failed is reachable from resolving', () => {
    expect(
      reducer(
        { kind: 'resolving', input: HF_ID },
        { type: 'validation-failed', missingFiles: ['model.onnx'] },
      ),
    ).toEqual({
      kind: 'failed',
      meta: null,
      reason: { kind: 'validation-failed', missingFiles: ['model.onnx'] },
    })
  })

  it('the collision outcome is reachable from resolving', () => {
    const collision = { kind: 'installed' } as const
    expect(
      reducer(
        { kind: 'resolving', input: HF_ID },
        { type: 'collision', modelId: HF_ID, collision },
      ),
    ).toEqual({
      kind: 'failed',
      meta: null,
      reason: { kind: 'collision', modelId: HF_ID, collision },
    })
  })

  it('retry from resolve-failed returns to hf-input', () => {
    const failed: DialogState = {
      kind: 'failed',
      meta: null,
      reason: { kind: 'resolve-failed', cause: 'not-found', message: 'not found' },
    }
    expect(reducer(failed, { type: 'retry' })).toEqual({ kind: 'hf-input' })
  })

  it.each<FailReason>([
    { kind: 'collision', modelId: HF_ID, collision: { kind: 'installed' } },
    { kind: 'validation-failed', missingFiles: ['config.json'] },
  ])('$kind takes no retry', (reason) => {
    const failed: DialogState = { kind: 'failed', meta: null, reason }
    expect(reducer(failed, { type: 'retry' })).toBe(failed)
  })
})

describe('reducer — the import loop', () => {
  it('confirm → importing → back to import-confirm with the failure and values kept → importing → done', () => {
    let state = initialState({ kind: 'import', bundle: sampleBundle }, 'cpu')

    state = reducer(state, { type: 'import-confirmed', values: importValues })
    expect(state).toEqual({
      kind: 'importing',
      bundle: sampleBundle,
      values: importValues,
      phase: 'copying',
    })

    state = reducer(state, { type: 'import-phase', phase: 'testing' })
    expect(state).toEqual({
      kind: 'importing',
      bundle: sampleBundle,
      values: importValues,
      phase: 'testing',
    })

    const failure: ImportFailure = {
      kind: 'smoke-test-failed',
      ep: 'nnapi',
      message: 'NNAPI rejected the graph',
      filesRemoved: true,
    }
    state = reducer(state, { type: 'import-failed', failure })
    expect(state).toEqual({
      kind: 'import-confirm',
      bundle: sampleBundle,
      values: importValues,
      failure,
    })

    const onCpu: ImportValues = { ...importValues, options: { ...importValues.options, ep: 'cpu' } }
    state = reducer(state, { type: 'import-confirmed', values: onCpu })
    expect(state).toEqual({
      kind: 'importing',
      bundle: sampleBundle,
      values: onCpu,
      phase: 'copying',
    })

    state = reducer(state, { type: 'all-verified', modelId: onCpu.modelId })
    expect(state).toEqual({
      kind: 'done',
      modelId: 'my-org/my-finetune',
      meta: {
        displayName: 'my-org/my-finetune',
        source: 'custom-import',
        revision: '',
        sizeBytes: BUNDLE_BYTES,
        fileCount: 5,
      },
    })
  })

  it('cancel from import-confirm and from importing fails as cancelled', () => {
    const confirm = initialState({ kind: 'import', bundle: sampleBundle }, 'cpu')
    const importing = reducer(confirm, { type: 'import-confirmed', values: importValues })

    for (const state of [confirm, importing]) {
      expect(reducer(state, { type: 'cancel' })).toEqual({
        kind: 'failed',
        meta: null,
        reason: { kind: 'cancelled' },
      })
    }
  })
})

describe('reducer — embedder errors', () => {
  const importing: DialogState = {
    kind: 'importing',
    bundle: sampleBundle,
    values: importValues,
    phase: 'copying',
  }

  it.each([
    ['downloading', { kind: 'downloading', meta: sampleMeta, progressByFile: {} }],
    ['verifying', { kind: 'verifying', meta: sampleMeta, verifyByFile: {} }],
  ] as const)('%s fails as embedder-error with the message', (_kind, state) => {
    expect(reducer(state, { type: 'embedder-error', message: 'a remove is under way' })).toEqual({
      kind: 'failed',
      meta: sampleMeta,
      reason: { kind: 'embedder-error', message: 'a remove is under way' },
    })
  })

  it('importing fails as embedder-error, its meta derived from the bundle', () => {
    const state = reducer(importing, { type: 'embedder-error', message: 'a remove is under way' })
    expect(state).toEqual({
      kind: 'failed',
      meta: expect.objectContaining({ displayName: 'my-org/my-finetune', fileCount: 5 }),
      reason: { kind: 'embedder-error', message: 'a remove is under way' },
    })
  })

  it('embedder-error takes no retry', () => {
    const failed = reducer(importing, { type: 'embedder-error', message: 'x' })
    expect(reducer(failed, { type: 'retry' })).toBe(failed)
  })
})

describe('reducer — actions a state does not take leave it unchanged', () => {
  it.each([
    [{ kind: 'hf-input' }, { type: 'license-accepted' }],
    [
      { kind: 'resolving', input: HF_ID },
      { type: 'import-confirmed', values: importValues },
    ],
    [catalogLicense, { type: 'ep-confirmed', options: hfOptions }],
    [
      { kind: 'ep-picker', meta: hfMeta, hf: hfSeed, license: hfAccepted },
      { type: 'license-accepted' },
    ],
    [
      initialState({ kind: 'import', bundle: sampleBundle }, 'cpu'),
      { type: 'all-verified', modelId: 'x' },
    ],
    [
      { kind: 'downloading', meta: sampleMeta, progressByFile: {} },
      { type: 'import-phase', phase: 'saving' },
    ],
  ] as const)('%#', (state, action) => {
    expect(reducer(state as DialogState, action as DialogAction)).toBe(state)
  })
})

describe('reducer — card-fetch state', () => {
  it('card-fetched transitions to a catalog license', () => {
    const after = reducer(
      { kind: 'card-fetch', meta: sampleMeta },
      {
        type: 'card-fetched',
        meta: sampleMeta,
        licenseText: '…',
        licenseName: 'Apache 2.0',
        licenseKind: 'license',
        variant: 'catalog',
      },
    )
    expect(after).toEqual(catalogLicense)
  })

  it('card-fetch-failed transitions to failed with card-fetch-failed reason', () => {
    expect(
      reducer(
        { kind: 'card-fetch', meta: sampleMeta },
        { type: 'card-fetch-failed', message: 'Network unreachable' },
      ),
    ).toEqual({
      kind: 'failed',
      meta: sampleMeta,
      reason: { kind: 'card-fetch-failed', message: 'Network unreachable' },
    })
  })

  it('cancel from card-fetch fails as cancelled', () => {
    expect(reducer({ kind: 'card-fetch', meta: sampleMeta }, { type: 'cancel' })).toEqual({
      kind: 'failed',
      meta: sampleMeta,
      reason: { kind: 'cancelled' },
    })
  })
})

describe('reducer — license state', () => {
  it('license-accepted on a catalog license still goes straight to downloading', () => {
    expect(reducer(catalogLicense, { type: 'license-accepted' })).toEqual({
      kind: 'downloading',
      meta: sampleMeta,
      progressByFile: {},
    })
  })

  it.each([catalogLicense, hfLicense])(
    'license-declined lands on declined, not done',
    (license) => {
      const declined = reducer(license, { type: 'license-declined' })
      expect(declined).toEqual({ kind: 'declined', meta: license.meta })
      expect(reducer(declined, { type: 'cancel' })).toBe(declined)
      expect(reducer(declined, { type: 'all-verified', modelId: 'x' })).toBe(declined)
    },
  )
})

describe('reducer — downloading state', () => {
  it('download-progress updates per-file progress', () => {
    const after = reducer(
      { kind: 'downloading', meta: sampleMeta, progressByFile: {} },
      {
        type: 'download-progress',
        file: 'model.onnx',
        bytesReceived: 5_000_000,
        bytesTotal: 25_000_000,
      },
    )
    expect(after).toEqual({
      kind: 'downloading',
      meta: sampleMeta,
      progressByFile: {
        'model.onnx': { kind: 'downloading', bytesReceived: 5_000_000, bytesTotal: 25_000_000 },
      },
    })
  })

  it('download-complete marks file done, preserving bytesTotal for the running total', () => {
    const after = reducer(
      {
        kind: 'downloading',
        meta: sampleMeta,
        progressByFile: {
          'model.onnx': { kind: 'downloading', bytesReceived: 25_000_000, bytesTotal: 25_000_000 },
        },
      },
      { type: 'download-complete', file: 'model.onnx' },
    )
    expect(after.kind === 'downloading' && after.progressByFile['model.onnx']).toEqual({
      kind: 'done',
      bytesTotal: 25_000_000,
    })
  })

  it('files-planned seeds every file as waiting without clobbering in-flight progress', () => {
    const after = reducer(
      {
        kind: 'downloading',
        meta: sampleMeta,
        progressByFile: {
          'model.onnx': { kind: 'downloading', bytesReceived: 1_000, bytesTotal: 25_000_000 },
        },
      },
      { type: 'files-planned', files: ['model.onnx', 'tokenizer.json'] },
    )
    expect(after.kind === 'downloading' && after.progressByFile).toEqual({
      'model.onnx': { kind: 'downloading', bytesReceived: 1_000, bytesTotal: 25_000_000 },
      'tokenizer.json': { kind: 'waiting' },
    })
  })

  it('all-downloaded transitions downloading to verifying with all files pending', () => {
    const after = reducer(
      {
        kind: 'downloading',
        meta: sampleMeta,
        progressByFile: { 'model.onnx': { kind: 'done' }, 'tokenizer.json': { kind: 'done' } },
      },
      { type: 'all-downloaded' },
    )
    expect(after).toEqual({
      kind: 'verifying',
      meta: sampleMeta,
      verifyByFile: { 'model.onnx': 'pending', 'tokenizer.json': 'pending' },
    })
  })

  it.each([true, false])(
    'download-failed fails with the reason, whether the files went (%s) included',
    (filesRemoved) => {
      const after = reducer(
        { kind: 'downloading', meta: sampleMeta, progressByFile: {} },
        {
          type: 'download-failed',
          path: 'hf-id',
          file: 'model.onnx',
          code: 'disk',
          detail: 'ENOSPC',
          filesRemoved,
        },
      )
      expect(after).toEqual({
        kind: 'failed',
        meta: sampleMeta,
        reason: {
          kind: 'download-failed',
          path: 'hf-id',
          failingFile: 'model.onnx',
          code: 'disk',
          detail: 'ENOSPC',
          filesRemoved,
        },
      })
    },
  )

  it('retry from download-failed restarts the downloading manifest', () => {
    const after = reducer(
      {
        kind: 'failed',
        meta: sampleMeta,
        reason: {
          kind: 'download-failed',
          path: 'catalog',
          failingFile: 'model.onnx',
          code: 'network',
          detail: 'reset',
          filesRemoved: false,
        },
      },
      { type: 'retry' },
    )
    expect(after).toEqual({ kind: 'downloading', meta: sampleMeta, progressByFile: {} })
  })

  it('a mismatch streamed mid-download is a terminal hash mismatch, before any verify step', () => {
    const downloading: DialogState = {
      kind: 'downloading',
      meta: sampleMeta,
      progressByFile: { 'model.onnx': { kind: 'done' }, 'config.json': { kind: 'waiting' } },
    }
    const failed = reducer(downloading, {
      type: 'verify-failed',
      path: 'hf-id',
      file: 'model.onnx',
      filesRemoved: true,
    })
    expect(failed).toEqual({
      kind: 'failed',
      meta: sampleMeta,
      reason: {
        kind: 'hash-mismatch',
        path: 'hf-id',
        failingFile: 'model.onnx',
        filesRemoved: true,
      },
    })
    expect(reducer(failed, { type: 'retry' })).toBe(failed)
  })

  it('cancel from downloading fails as cancelled', () => {
    const after = reducer(
      { kind: 'downloading', meta: sampleMeta, progressByFile: {} },
      { type: 'cancel' },
    )
    expect(after).toEqual({ kind: 'failed', meta: sampleMeta, reason: { kind: 'cancelled' } })
  })
})

describe('reducer — verifying state', () => {
  const verifying: DialogState = {
    kind: 'verifying',
    meta: sampleMeta,
    verifyByFile: { 'model.onnx': 'pending', 'config.json': 'pending' },
  }

  it.each(['ok', 'hashed'] as const)('verify-progress records %s', (result) => {
    const after = reducer(verifying, { type: 'verify-progress', file: 'config.json', result })
    expect(after.kind === 'verifying' && after.verifyByFile['config.json']).toBe(result)
  })

  it('all-verified transitions verifying to done with the model id', () => {
    expect(
      reducer(verifying, { type: 'all-verified', modelId: 'Xenova/all-MiniLM-L6-v2' }),
    ).toEqual({
      kind: 'done',
      meta: sampleMeta,
      modelId: 'Xenova/all-MiniLM-L6-v2',
    })
  })

  it.each([true, false])(
    'a digest that was computed and differed is a terminal hash mismatch (files gone: %s)',
    (filesRemoved) => {
      const failed = reducer(verifying, {
        type: 'verify-failed',
        path: 'catalog',
        file: 'model.onnx',
        filesRemoved,
      })
      expect(failed).toEqual({
        kind: 'failed',
        meta: sampleMeta,
        reason: { kind: 'hash-mismatch', path: 'catalog', failingFile: 'model.onnx', filesRemoved },
      })
      expect(reducer(failed, { type: 'retry' })).toBe(failed)
    },
  )

  it('a digest that could not be computed is a retryable, message-carrying failure', () => {
    const failed = reducer(verifying, {
      type: 'verify-error',
      file: 'model.onnx',
      message: 'quick-crypto unavailable',
    })
    expect(failed).toEqual({
      kind: 'failed',
      meta: sampleMeta,
      reason: {
        kind: 'verify-error',
        failingFile: 'model.onnx',
        message: 'quick-crypto unavailable',
      },
    })
    expect(reducer(failed, { type: 'retry' }).kind).toBe('downloading')
  })

  it('a failed load is smoke-test-failed carrying the attempted EP and its error, and stays terminal', () => {
    const failed = reducer(verifying, {
      type: 'smoke-test-failed',
      ep: 'nnapi',
      epPicked: true,
      message: 'unsupported operator',
      filesRemoved: false,
    })
    expect(failed).toEqual({
      kind: 'failed',
      meta: sampleMeta,
      reason: {
        kind: 'smoke-test-failed',
        ep: 'nnapi',
        epPicked: true,
        message: 'unsupported operator',
        filesRemoved: false,
      },
    })
    expect(reducer(failed, { type: 'all-verified', modelId: 'x' })).toBe(failed)
    expect(reducer(failed, { type: 'retry' })).toBe(failed)
  })

  it('a dimension that disagrees with the catalog is its own terminal failure, naming both', () => {
    const failed = reducer(verifying, {
      type: 'dim-mismatch',
      dim: 512,
      expected: 384,
      filesRemoved: true,
    })
    expect(failed).toEqual({
      kind: 'failed',
      meta: sampleMeta,
      reason: { kind: 'dim-mismatch', dim: 512, expected: 384, filesRemoved: true },
    })
    expect(reducer(failed, { type: 'retry' })).toBe(failed)
  })

  it('a failed runtime.json write is its own terminal failure, carrying its error', () => {
    const failed = reducer(verifying, {
      type: 'runtime-write-failed',
      message: 'EACCES: permission denied',
      filesRemoved: false,
    })
    expect(failed).toEqual({
      kind: 'failed',
      meta: sampleMeta,
      reason: {
        kind: 'runtime-write-failed',
        message: 'EACCES: permission denied',
        filesRemoved: false,
      },
    })
    expect(reducer(failed, { type: 'retry' })).toBe(failed)
  })

  it.each([true, false])(
    'persist-failed fails with the reason, whether the files went (%s) included',
    (filesRemoved) => {
      expect(
        reducer(verifying, { type: 'persist-failed', message: 'disk full', filesRemoved }),
      ).toEqual({
        kind: 'failed',
        meta: sampleMeta,
        reason: { kind: 'persist-failed', message: 'disk full', filesRemoved },
      })
    },
  )
})

describe('reducer — failed state', () => {
  it('retry from card-fetch-failed returns to card-fetch', () => {
    const failed: DialogState = {
      kind: 'failed',
      meta: sampleMeta,
      reason: { kind: 'card-fetch-failed', message: 'network' },
    }
    expect(reducer(failed, { type: 'retry' })).toEqual({ kind: 'card-fetch', meta: sampleMeta })
  })

  it.each(['not-found', 'gated', 'unreachable', 'rate-limited'] as const)(
    'retry from a %s resolve returns to the input',
    (cause) => {
      const failed: DialogState = {
        kind: 'failed',
        meta: null,
        reason: { kind: 'resolve-failed', cause, message: '' },
      }
      expect(reducer(failed, { type: 'retry' })).toEqual({ kind: 'hf-input' })
    },
  )

  it('a refused resolve stays where it is on retry: asking again gets the same answer', () => {
    const failed: DialogState = {
      kind: 'failed',
      meta: null,
      reason: { kind: 'resolve-failed', cause: 'refused', message: 'HTTP 451' },
    }
    expect(reducer(failed, { type: 'retry' })).toBe(failed)
  })

  it('close leaves a failed state as it is (the container resolves)', () => {
    const failed: DialogState = {
      kind: 'failed',
      meta: sampleMeta,
      reason: { kind: 'hash-mismatch', path: 'catalog', failingFile: 'x', filesRemoved: true },
    }
    expect(reducer(failed, { type: 'close' })).toBe(failed)
  })
})
