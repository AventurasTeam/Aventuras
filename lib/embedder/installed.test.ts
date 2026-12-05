import { describe, expect, it } from 'vitest'

import type { EmbedderInstalledFolder } from '@/types/embedder-bridge'

import {
  deriveInstalledModels,
  findInstalledModel,
  isInstalledModelReady,
  localModelMetaSchema,
  parseLastTest,
  type InstalledModelInfo,
} from './installed'

const MINILM = 'Xenova/all-MiniLM-L6-v2'
const MINILM_DIR = 'xenova--all-minilm-l6-v2'
const GEMMA = 'onnx-community/embeddinggemma-300m-ONNX'
const GEMMA_DIR = 'onnx-community--embeddinggemma-300m-onnx'
const HF = 'acme/tiny-embed'
const HF_DIR = 'acme--tiny-embed'
// Spelled out rather than read from CORE_LOCAL_FILES, so a broken constant can't carry its tests along.
const CORE = ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json']

const HF_META = {
  id: HF,
  source: 'hf-id',
  installedAt: 1_700_000_000_000,
  dim: 256,
  files: [...CORE, 'model.onnx_data'],
  documentPrefix: 'passage: ',
  queryPrefix: 'query: ',
}

function folder(
  dirName: string,
  overrides: Partial<EmbedderInstalledFolder> = {},
): EmbedderInstalledFolder {
  return {
    id: dirName,
    dirName,
    sizeBytes: 4096,
    fileNames: ['meta.json', ...CORE],
    meta: { ok: true, value: {} },
    runtime: null,
    lastTest: null,
    ...overrides,
  }
}

function manifest(value: unknown): EmbedderInstalledFolder['meta'] {
  return { ok: true, value }
}

function deriveOne(input: EmbedderInstalledFolder): InstalledModelInfo {
  const derived = deriveInstalledModels([input])
  if (derived.length !== 1) throw new Error(`expected one derived model, got ${derived.length}`)
  return derived[0]
}

function readyLegacyMiniLm(): InstalledModelInfo {
  return deriveOne(folder(MINILM_DIR, { meta: manifest({ id: MINILM, installedAt: 123 }) }))
}

describe('deriveInstalledModels', () => {
  it('backfills a legacy curated manifest from the bundled catalog', () => {
    const model = readyLegacyMiniLm()

    expect(model).toEqual({
      id: MINILM,
      dirName: MINILM_DIR,
      sizeBytes: 4096,
      corruptMeta: false,
      source: 'catalog',
      installedAt: 123,
      dim: 384,
      files: CORE,
      missingFiles: [],
    })
    expect(isInstalledModelReady(model)).toBe(true)
  })

  it('names the sidecar a legacy EmbeddingGemma install is missing', () => {
    const model = deriveOne(
      folder(GEMMA_DIR, {
        meta: manifest({ id: GEMMA, installedAt: 5 }),
        fileNames: ['meta.json', ...CORE],
      }),
    )

    expect(model).toMatchObject({
      id: GEMMA,
      corruptMeta: false,
      dim: 768,
      missingFiles: ['model_quantized.onnx_data'],
    })
    expect(isInstalledModelReady(model)).toBe(false)
  })

  it('keeps a complete current manifest with its prefixes, and reads it ready', () => {
    const model = deriveOne(
      folder(HF_DIR, {
        meta: manifest(HF_META),
        fileNames: ['meta.json', ...CORE, 'model.onnx_data'],
      }),
    )

    expect(model).toEqual({
      id: HF,
      dirName: HF_DIR,
      sizeBytes: 4096,
      corruptMeta: false,
      source: 'hf-id',
      installedAt: 1_700_000_000_000,
      dim: 256,
      files: [...CORE, 'model.onnx_data'],
      documentPrefix: 'passage: ',
      queryPrefix: 'query: ',
      missingFiles: [],
    })
    expect(isInstalledModelReady(model)).toBe(true)
  })

  it('lists missing files core-first and once each, across the core set and the manifest', () => {
    const model = deriveOne(
      folder(HF_DIR, {
        meta: manifest({ ...HF_META, files: ['weights.onnx_data', ...CORE] }),
        fileNames: ['meta.json', 'model.onnx', 'config.json'],
      }),
    )

    expect(model.missingFiles).toEqual([
      'tokenizer.json',
      'tokenizer_config.json',
      'weights.onnx_data',
    ])
    expect(isInstalledModelReady(model)).toBe(false)
  })

  it('checks the four core files even when the manifest omits them', () => {
    const model = deriveOne(
      folder(HF_DIR, {
        meta: manifest({ ...HF_META, files: ['model.onnx'] }),
        fileNames: ['meta.json', 'model.onnx', 'tokenizer.json', 'tokenizer_config.json'],
      }),
    )

    expect(model.missingFiles).toEqual(['config.json'])
  })

  it.each<[string, string, EmbedderInstalledFolder['meta'], string]>([
    [
      'a meta.json that does not parse',
      MINILM_DIR,
      { ok: false, error: 'Unexpected token' },
      'xenova/all-minilm-l6-v2',
    ],
    ['a meta.json holding no object', HF_DIR, manifest(42), 'acme/tiny-embed'],
    [
      'a non-catalog manifest without a dim',
      HF_DIR,
      manifest({ id: HF, source: 'hf-id', installedAt: 1, files: CORE }),
      'acme/tiny-embed',
    ],
    ['a dim of 0', HF_DIR, manifest({ ...HF_META, dim: 0 }), 'acme/tiny-embed'],
    ['a fractional dim', HF_DIR, manifest({ ...HF_META, dim: 1.5 }), 'acme/tiny-embed'],
    ['an unknown source', HF_DIR, manifest({ ...HF_META, source: 'url' }), 'acme/tiny-embed'],
    [
      'a legacy manifest whose id is not in the catalog',
      HF_DIR,
      manifest({ id: HF, installedAt: 1 }),
      'acme/tiny-embed',
    ],
    [
      'a legacy-shaped manifest carrying a current field',
      MINILM_DIR,
      manifest({ id: MINILM, installedAt: 1, source: 'catalog' }),
      'xenova/all-minilm-l6-v2',
    ],
    ['a manifest naming another folder', 'other--folder', manifest(HF_META), 'other/folder'],
  ])('reads %s as a damaged install under its folder-derived id', (_label, dirName, meta, id) => {
    const model = deriveOne(folder(dirName, { meta, sizeBytes: 777 }))

    expect(model).toEqual({
      id,
      dirName,
      sizeBytes: 777,
      corruptMeta: true,
      source: null,
      installedAt: null,
      dim: null,
      files: [],
      missingFiles: [],
    })
    expect(isInstalledModelReady(model)).toBe(false)
  })

  it.each<'catalog' | 'user'>(['catalog', 'user'])(
    'reads a runtime.json whose provider was chosen by %s',
    (source) => {
      const model = deriveOne(
        folder(MINILM_DIR, {
          meta: manifest({ id: MINILM, installedAt: 1 }),
          runtime: { ep: 'cpu', source, note: 'ignored' },
        }),
      )

      expect(model.runtimeEp).toEqual({ ep: 'cpu', source })
    },
  )

  it.each<[string, unknown]>([
    ['a bad source', { ep: 'cpu', source: 'auto' }],
    ['no ep', { source: 'user' }],
    ['an empty ep', { ep: '', source: 'user' }],
    ['a bare string', 'cpu'],
  ])(
    'leaves runtimeEp unset for a runtime.json with %s, and the install intact',
    (_label, runtime) => {
      const model = deriveOne(
        folder(MINILM_DIR, { meta: manifest({ id: MINILM, installedAt: 1 }), runtime }),
      )

      expect(model).not.toHaveProperty('runtimeEp')
      expect(model.corruptMeta).toBe(false)
      expect(isInstalledModelReady(model)).toBe(true)
    },
  )

  it.each<[string, unknown]>([
    ['a pass', { at: 1_700_000_000_000, ok: true }],
    ['a failure', { at: 1_700_000_000_000, ok: false, message: 'session failed to load' }],
  ])('reads a last test that was %s', (_label, lastTest) => {
    const model = deriveOne(
      folder(MINILM_DIR, { meta: manifest({ id: MINILM, installedAt: 1 }), lastTest }),
    )

    expect(model.lastTest).toEqual(lastTest)
  })

  it.each<[string, unknown]>([
    ['no time', { ok: true }],
    ['a failure without a message', { at: 1, ok: false }],
    ['a string time', { at: 'yesterday', ok: true }],
    ['a non-boolean outcome', { at: 1, ok: 'yes' }],
  ])(
    'leaves lastTest unset for a last-test.json with %s, and the install intact',
    (_label, lastTest) => {
      const model = deriveOne(
        folder(MINILM_DIR, { meta: manifest({ id: MINILM, installedAt: 1 }), lastTest }),
      )

      expect(model).not.toHaveProperty('lastTest')
      expect(isInstalledModelReady(model)).toBe(true)
    },
  )

  it('derives each folder on its own, so a damaged one leaves its neighbours intact', () => {
    const derived = deriveInstalledModels([
      folder(HF_DIR, { meta: { ok: false, error: 'Unexpected end of JSON input' } }),
      folder(MINILM_DIR, { meta: manifest({ id: MINILM, installedAt: 1 }) }),
    ])

    expect(derived.map((model) => [model.dirName, isInstalledModelReady(model)])).toEqual([
      [HF_DIR, false],
      [MINILM_DIR, true],
    ])
  })
})

describe('isInstalledModelReady', () => {
  it.each([0, 1.5])('is false for a non-corrupt entry whose dim is %s', (dim) => {
    const ready = readyLegacyMiniLm()
    if (ready.corruptMeta) throw new Error('fixture should derive ready')
    const badDim: InstalledModelInfo = { ...ready, dim }

    expect(isInstalledModelReady(badDim)).toBe(false)
  })
})

describe('parseLastTest', () => {
  it('keeps a pass without a stray message, and a failure with its message', () => {
    expect(parseLastTest({ at: 1, ok: true, message: 'stray' })).toEqual({ at: 1, ok: true })
    expect(parseLastTest({ at: 2, ok: false, message: 'boom' })).toEqual({
      at: 2,
      ok: false,
      message: 'boom',
    })
  })

  it.each<[string, unknown]>([
    ['null', null],
    ['no time', { ok: true }],
    ['a failure without a message', { at: 1, ok: false }],
    ['a string time', { at: '1', ok: true }],
  ])('reads %s as no last test', (_label, value) => {
    expect(parseLastTest(value)).toBeUndefined()
  })
})

describe('findInstalledModel', () => {
  const installed = deriveInstalledModels([
    folder(HF_DIR, {
      meta: manifest(HF_META),
      fileNames: ['meta.json', ...CORE, 'model.onnx_data'],
    }),
    folder(MINILM_DIR, { meta: { ok: false, error: 'Unexpected token' } }),
  ])

  it('finds a valid install by its exact id', () => {
    expect(findInstalledModel(installed, HF)).toMatchObject({ dirName: HF_DIR, corruptMeta: false })
  })

  // Review Focus 1: a story stores the catalog's mixed-case id; the damaged row's id is lowercase.
  it("finds a damaged install by the folder a story's mixed-case id names", () => {
    expect(findInstalledModel(installed, MINILM)).toMatchObject({
      id: 'xenova/all-minilm-l6-v2',
      dirName: MINILM_DIR,
      corruptMeta: true,
    })
  })

  it('matches a valid install by exact id only, never by folder', () => {
    expect(findInstalledModel(installed, 'ACME/Tiny-Embed')).toBeUndefined()
  })

  it('finds nothing for a model with no folder', () => {
    expect(findInstalledModel(installed, GEMMA)).toBeUndefined()
  })
})

describe('localModelMetaSchema', () => {
  it("accepts canon's manifest with its prefixes", () => {
    expect(localModelMetaSchema.parse(HF_META)).toEqual(HF_META)
  })

  it('refuses a manifest without its file list', () => {
    expect(
      localModelMetaSchema.safeParse({ id: HF, source: 'hf-id', installedAt: 1, dim: 256 }).success,
    ).toBe(false)
  })
})
