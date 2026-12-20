import { describe, expect, it } from 'vitest'

import {
  EMBEDDER_CATALOG,
  embedderCatalogSchema,
  getCatalogEntry,
  getCatalogEntryForFolder,
  getDefaultCatalogEntry,
  localModelMaxInputTokens,
} from './catalog'
import { EMBEDDER_INTEGRATIONS } from './integrations'

const REVISION_RE = /^[0-9a-f]{40}$/
const SHA256_RE = /^[0-9a-f]{64}$/

describe('EMBEDDER_CATALOG', () => {
  it('parses with at least one model', () => {
    expect(EMBEDDER_CATALOG.models.length).toBeGreaterThan(0)
  })

  it('default entry is the MiniLM id', () => {
    const defaultEntry = getDefaultCatalogEntry()
    expect(defaultEntry.id).toBe('Xenova/all-MiniLM-L6-v2')
    expect(defaultEntry.tags).toContain('default')
  })

  it('every catalog entry has an EMBEDDER_INTEGRATIONS record', () => {
    for (const model of EMBEDDER_CATALOG.models) {
      expect(EMBEDDER_INTEGRATIONS[model.id]).toBeDefined()
    }
  })

  it('every huggingfaceRevision is a full commit hash', () => {
    for (const model of EMBEDDER_CATALOG.models) {
      expect(model.huggingfaceRevision).toMatch(REVISION_RE)
    }
  })

  it('every file carries a sha256 hex digest', () => {
    for (const model of EMBEDDER_CATALOG.models) {
      for (const file of Object.values(model.files)) {
        expect(file.sha256).toMatch(SHA256_RE)
      }
    }
  })

  it('EmbeddingGemma entry carries a weights-sidecar files entry', () => {
    const gemma = getCatalogEntry('onnx-community/embeddinggemma-300m-ONNX')
    expect(gemma?.files['model_quantized.onnx_data']?.repoPath).toBe(
      'onnx/model_quantized.onnx_data',
    )
  })

  it('every catalog entry includes config.json in its files map', () => {
    for (const model of EMBEDDER_CATALOG.models) {
      expect(model.files['config.json'].repoPath).toBe('config.json')
    }
  })

  it('getCatalogEntry returns undefined for an unknown id', () => {
    expect(getCatalogEntry('nonexistent/model')).toBeUndefined()
  })

  it('getCatalogEntryForFolder finds an entry by an id in other casing, as its folder does', () => {
    expect(getCatalogEntry('xenova/all-minilm-l6-v2')).toBeUndefined()
    expect(getCatalogEntryForFolder('xenova/all-minilm-l6-v2')?.id).toBe('Xenova/all-MiniLM-L6-v2')
    expect(getCatalogEntryForFolder('nonexistent/model')).toBeUndefined()
  })

  // Main can't read the catalog, so on desktop a curated model with no runtime.json runs CPU.
  it('defaults every entry to CPU on the three desktop platforms', () => {
    for (const model of EMBEDDER_CATALOG.models) {
      const { linux, macos, windows } = model.default_ep
      expect({ id: model.id, linux, macos, windows }).toEqual({
        id: model.id,
        linux: 'cpu',
        macos: 'cpu',
        windows: 'cpu',
      })
    }
  })
})

describe('embedderCatalogSchema', () => {
  function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    const file = (repoPath: string) => ({ repoPath, sha256: 'a'.repeat(64) })
    return {
      id: 'acme/model',
      displayName: 'Model',
      shortDescription: 'desc',
      size_bytes: 1,
      dim: 384,
      maxInputTokens: 512,
      huggingfaceRevision: 'b'.repeat(40),
      files: {
        'model.onnx': file('onnx/model.onnx'),
        'config.json': file('config.json'),
        'tokenizer.json': file('tokenizer.json'),
        'tokenizer_config.json': file('tokenizer_config.json'),
      },
      default_ep: { android: 'cpu', ios: 'cpu', linux: 'cpu', macos: 'cpu', windows: 'cpu' },
      tags: ['default'],
      ...overrides,
    }
  }

  function parse(
    models: Record<string, unknown>[],
  ): ReturnType<typeof embedderCatalogSchema.parse> {
    return embedderCatalogSchema.parse({ version: '1', models })
  }

  it('accepts a well-formed catalog', () => {
    expect(() => parse([entry()])).not.toThrow()
  })

  it('rejects a file whose sha256 is not a 64-char hex digest', () => {
    const files = entry().files as Record<string, unknown>
    expect(() =>
      parse([entry({ files: { ...files, 'model.onnx': { repoPath: 'x', sha256: 'nope' } } })]),
    ).toThrow()
  })

  it('rejects a file entry with no sha256 at all — verification must not be skippable', () => {
    const files = entry().files as Record<string, unknown>
    expect(() =>
      parse([
        entry({ files: { ...files, 'model.onnx_data': { repoPath: 'onnx/model.onnx_data' } } }),
      ]),
    ).toThrow()
  })

  it('accepts a sidecar file beside the core files', () => {
    const files = entry().files as Record<string, unknown>
    const sidecar = { repoPath: 'onnx/model.onnx_data', sha256: 'c'.repeat(64) }
    expect(parse([entry({ files: { ...files, 'model.onnx_data': sidecar } })])).toBeTruthy()
  })

  it.each(['meta.json', 'LICENSE.txt', 'README.md', 'META.JSON', 'model.onnx_data.'])(
    'rejects a file keyed %s, which main never downloads',
    (name) => {
      const files = entry().files as Record<string, unknown>
      const file = { repoPath: name, sha256: 'c'.repeat(64) }
      expect(() => parse([entry({ files: { ...files, [name]: file } })])).toThrow(name)
    },
  )

  it('rejects an entry missing config.json', () => {
    const files = { ...(entry().files as Record<string, unknown>) }
    delete files['config.json']
    expect(() => parse([entry({ files })])).toThrow()
  })

  it.each<[string, Record<string, string>]>([
    ['an EP left out of its platform', { android: 'xnnpack' }],
    ["another platform's EP", { linux: 'dml' }],
    ['an EP no runtime has', { windows: 'cuda' }],
    ['a miscased EP', { macos: 'CPU' }],
  ])('rejects a default_ep naming %s', (_label, override) => {
    const defaults = entry().default_ep as Record<string, string>
    expect(() => parse([entry({ default_ep: { ...defaults, ...override } })])).toThrow()
  })

  it("accepts a default_ep naming each platform's own non-CPU EP", () => {
    const default_ep = {
      android: 'nnapi',
      ios: 'cpu',
      linux: 'cpu',
      macos: 'coreml',
      windows: 'dml',
    }
    expect(parse([entry({ default_ep })]).models[0].default_ep).toEqual(default_ep)
  })

  it('rejects a catalog with two default-tagged models', () => {
    expect(() => parse([entry(), entry({ id: 'acme/other' })])).toThrow(/exactly one/)
  })

  it('rejects a catalog with no default-tagged model', () => {
    expect(() => parse([entry({ tags: ['mobile'] })])).toThrow(/exactly one/)
  })
})

// The window decides what gets silently dropped, so an entry omitting it must not parse.
describe('maxInputTokens', () => {
  it('is declared by every catalog entry', () => {
    for (const model of EMBEDDER_CATALOG.models) {
      expect(model.maxInputTokens).toBeGreaterThan(0)
    }
  })

  // Known answers, read from each model's own installed tokenizer_config.json.
  it('matches the tokenizer each model actually ships', () => {
    expect(localModelMaxInputTokens('Xenova/all-MiniLM-L6-v2')).toBe(512)
    expect(localModelMaxInputTokens('onnx-community/embeddinggemma-300m-ONNX')).toBe(2048)
  })

  it('is undefined for a model the catalog does not carry', () => {
    expect(localModelMaxInputTokens('acme/not-in-catalog')).toBeUndefined()
  })

  it('rejects a catalog entry that omits it', () => {
    const { maxInputTokens: _omitted, ...withoutWindow } = {
      id: 'acme/model',
      displayName: 'Model',
      shortDescription: 'desc',
      size_bytes: 1,
      dim: 384,
      maxInputTokens: 512,
      huggingfaceRevision: 'b'.repeat(40),
      files: {
        'model.onnx': { repoPath: 'onnx/model.onnx', sha256: 'a'.repeat(64) },
        'config.json': { repoPath: 'config.json', sha256: 'a'.repeat(64) },
        'tokenizer.json': { repoPath: 'tokenizer.json', sha256: 'a'.repeat(64) },
        'tokenizer_config.json': { repoPath: 'tokenizer_config.json', sha256: 'a'.repeat(64) },
      },
      default_ep: { android: 'cpu', ios: 'cpu', linux: 'cpu', macos: 'cpu', windows: 'cpu' },
      tags: ['default'],
    }
    expect(() => embedderCatalogSchema.parse({ version: '1', models: [withoutWindow] })).toThrow()
  })
})
