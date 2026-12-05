import { describe, expect, it } from 'vitest'

import type { StorySettings } from '@/lib/db'
import { findInstalledModel } from '@/lib/embedder'

import {
  corruptInstalledModel,
  installedModel,
  readyInstalledModel,
} from './__tests__/installed-fixtures'
import {
  embedderReadDim,
  localEmbedderConfig,
  resolveEmbedderConfig,
  type EmbedderAppDefaults,
} from './resolve-config'
import {
  EmbedderCallError,
  EmbedderInitError,
  type EmbedderConfig,
  type EmbedderTruncation,
} from './types'

type StoryInput = Pick<
  StorySettings,
  'embeddingBackend' | 'embedding_model_id' | 'embedding_provider_id'
>

const appDefaults = (overrides: Partial<EmbedderAppDefaults> = {}): EmbedderAppDefaults => ({
  embeddingModelId: null,
  embeddingProviderId: null,
  defaultStorySettings: {},
  ...overrides,
})

describe('resolveEmbedderConfig', () => {
  it('story settings win over app defaults (local model precedence)', () => {
    const story: StoryInput = {
      embeddingBackend: 'local',
      embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
      embedding_provider_id: undefined,
    }
    const app = appDefaults({
      embeddingModelId: 'some-other-model-id',
      defaultStorySettings: { embeddingBackend: 'provider' },
    })

    const result = resolveEmbedderConfig(story, app, {
      installedLocal: [installedModel('Xenova/all-MiniLM-L6-v2')],
    })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'local',
        modelId: 'Xenova/all-MiniLM-L6-v2',
        dim: 384,
        documentPrefix: '',
        queryPrefix: '',
      },
    })
  })

  it('null story falls back to app defaults, local happy path', () => {
    const app = appDefaults({ embeddingModelId: 'Xenova/all-MiniLM-L6-v2' })

    const result = resolveEmbedderConfig(null, app, {
      installedLocal: [installedModel('Xenova/all-MiniLM-L6-v2')],
    })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'local',
        modelId: 'Xenova/all-MiniLM-L6-v2',
        dim: 384,
        documentPrefix: '',
        queryPrefix: '',
      },
    })
  })

  it('null story + no explicit app backend defaults to local', () => {
    const app = appDefaults({
      embeddingModelId: 'Xenova/all-MiniLM-L6-v2',
      defaultStorySettings: {},
    })

    const result = resolveEmbedderConfig(null, app, {
      installedLocal: [installedModel('Xenova/all-MiniLM-L6-v2')],
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.config.backend).toBe('local')
    }
  })

  it('local backend with missing model id fails with no-model', () => {
    const story: StoryInput = {
      embeddingBackend: 'local',
      embedding_model_id: '',
      embedding_provider_id: undefined,
    }

    const result = resolveEmbedderConfig(story, appDefaults(), { installedLocal: [] })

    expect(result).toEqual({ ok: false, reason: 'no-model' })
  })

  it('null story + no app model id fails with no-model', () => {
    const result = resolveEmbedderConfig(null, appDefaults({ embeddingModelId: null }), {
      installedLocal: [],
    })

    expect(result).toEqual({ ok: false, reason: 'no-model' })
  })

  it('provider backend with missing provider id fails with no-provider', () => {
    const story: StoryInput = {
      embeddingBackend: 'provider',
      embedding_model_id: 'text-embedding-3-small',
      embedding_provider_id: undefined,
    }

    const result = resolveEmbedderConfig(story, appDefaults(), { installedLocal: [] })

    expect(result).toEqual({ ok: false, reason: 'no-provider' })
  })

  it('provider backend with empty-string provider id fails with no-provider', () => {
    const story: StoryInput = {
      embeddingBackend: 'provider',
      embedding_model_id: 'text-embedding-3-small',
      embedding_provider_id: '',
    }

    const result = resolveEmbedderConfig(story, appDefaults(), { installedLocal: [] })

    expect(result).toEqual({ ok: false, reason: 'no-provider' })
  })

  it('provider backend with provider id but missing model id fails with no-model', () => {
    const story: StoryInput = {
      embeddingBackend: 'provider',
      embedding_model_id: '',
      embedding_provider_id: 'openai',
    }

    const result = resolveEmbedderConfig(story, appDefaults(), { installedLocal: [] })

    expect(result).toEqual({ ok: false, reason: 'no-model' })
  })

  it('treats a whitespace-only model id as missing rather than usable', () => {
    const story: StoryInput = {
      embeddingBackend: 'provider',
      embedding_model_id: '   ',
      embedding_provider_id: 'openai',
    }

    const result = resolveEmbedderConfig(story, appDefaults(), { installedLocal: [] })

    expect(result).toEqual({ ok: false, reason: 'no-model' })
  })

  it('treats a whitespace-only provider id as missing rather than usable', () => {
    const story: StoryInput = {
      embeddingBackend: 'provider',
      embedding_model_id: 'text-embedding-3-small',
      embedding_provider_id: '  \t ',
    }

    const result = resolveEmbedderConfig(story, appDefaults(), { installedLocal: [] })

    expect(result).toEqual({ ok: false, reason: 'no-provider' })
  })

  it('provider happy path uses opts.providerDim', () => {
    const story: StoryInput = {
      embeddingBackend: 'provider',
      embedding_model_id: 'text-embedding-3-small',
      embedding_provider_id: 'openai',
    }

    const result = resolveEmbedderConfig(story, appDefaults(), {
      installedLocal: [],
      providerDim: 1536,
    })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'provider',
        providerId: 'openai',
        modelId: 'text-embedding-3-small',
        dim: 1536,
        truncation: null,
      },
    })
  })

  it('provider happy path without providerDim resolves dim null (unknown until first embed)', () => {
    const story: StoryInput = {
      embeddingBackend: 'provider',
      embedding_model_id: 'text-embedding-3-small',
      embedding_provider_id: 'openai',
    }

    const result = resolveEmbedderConfig(story, appDefaults(), { installedLocal: [] })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'provider',
        providerId: 'openai',
        modelId: 'text-embedding-3-small',
        dim: null,
        truncation: null,
      },
    })
  })

  it('provider story with effectiveDim + matryoshkaSupported resolves serverSide truncation', () => {
    const story: StoryInput & { effectiveDim: number } = {
      embeddingBackend: 'provider',
      embedding_model_id: 'text-embedding-3-small',
      embedding_provider_id: 'openai',
      effectiveDim: 1024,
    }

    const result = resolveEmbedderConfig(story, appDefaults(), {
      installedLocal: [],
      providerDim: 1536,
      matryoshkaSupported: true,
    })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'provider',
        providerId: 'openai',
        modelId: 'text-embedding-3-small',
        dim: 1536,
        truncation: { effectiveDim: 1024, serverSide: true },
      },
    })
  })

  it('provider story with effectiveDim but no matryoshkaSupported resolves client-only truncation', () => {
    const story: StoryInput & { effectiveDim: number } = {
      embeddingBackend: 'provider',
      embedding_model_id: 'text-embedding-3-small',
      embedding_provider_id: 'openai',
      effectiveDim: 1024,
    }

    const result = resolveEmbedderConfig(story, appDefaults(), {
      installedLocal: [],
      providerDim: 1536,
    })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'provider',
        providerId: 'openai',
        modelId: 'text-embedding-3-small',
        dim: 1536,
        truncation: { effectiveDim: 1024, serverSide: false },
      },
    })
  })

  it('local backend ignores effectiveDim entirely', () => {
    const story: StoryInput & { effectiveDim: number } = {
      embeddingBackend: 'local',
      embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
      embedding_provider_id: undefined,
      effectiveDim: 1024,
    }

    const result = resolveEmbedderConfig(story, appDefaults(), {
      installedLocal: [installedModel('Xenova/all-MiniLM-L6-v2')],
      matryoshkaSupported: true,
    })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'local',
        modelId: 'Xenova/all-MiniLM-L6-v2',
        dim: 384,
        documentPrefix: '',
        queryPrefix: '',
      },
    })
    if (result.ok) {
      expect(result.config).not.toHaveProperty('effectiveDim')
    }
  })

  it('null story falls back to app defaults, provider path', () => {
    const app = appDefaults({
      embeddingModelId: 'text-embedding-3-small',
      embeddingProviderId: 'openai',
      defaultStorySettings: { embeddingBackend: 'provider' },
    })

    const result = resolveEmbedderConfig(null, app, { installedLocal: [], providerDim: 1536 })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'provider',
        providerId: 'openai',
        modelId: 'text-embedding-3-small',
        dim: 1536,
        truncation: null,
      },
    })
  })
})

describe('embedderReadDim', () => {
  const provider = (dim: number | null, truncation: EmbedderTruncation | null): EmbedderConfig => ({
    backend: 'provider',
    providerId: 'openai',
    modelId: 'text-embedding-3-large',
    dim,
    truncation,
  })

  it("reads a local config at the config's own dim, not the catalog's", () => {
    expect(
      embedderReadDim({
        backend: 'local',
        modelId: 'Xenova/all-MiniLM-L6-v2',
        dim: 512,
        documentPrefix: '',
        queryPrefix: '',
      }),
    ).toBe(512)
  })

  it('reads an untruncated provider config at its probed native dim', () => {
    expect(embedderReadDim(provider(3072, null))).toBe(3072)
  })

  it('cannot answer for an unprobed, untruncated provider config', () => {
    expect(embedderReadDim(provider(null, null))).toBeNull()
  })

  // The one cell where this diverges from the swap engine's configStorageDim,
  // which stays null here so a staging run can adopt the served dim instead.
  it("reads an unprobed truncating provider config at the story's locked dim", () => {
    expect(embedderReadDim(provider(null, { effectiveDim: 512, serverSide: true }))).toBe(512)
  })

  it('clamps a truncation wider than the native dim', () => {
    expect(embedderReadDim(provider(768, { effectiveDim: 1536, serverSide: false }))).toBe(768)
  })

  it('honours a truncation narrower than the native dim', () => {
    expect(embedderReadDim(provider(1536, { effectiveDim: 512, serverSide: false }))).toBe(512)
  })
})

describe('EmbedderInitError', () => {
  it('carries a kind discriminant, is an Error, and preserves cause', () => {
    const cause = new Error('native module missing')
    const error = new EmbedderInitError('init failed', cause)

    expect(error.kind).toBe('init')
    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(EmbedderInitError)
    expect(error.cause).toBe(cause)
    expect(error.message).toBe('init failed')
  })
})

describe('EmbedderCallError', () => {
  it('carries a kind discriminant, is an Error, and preserves cause', () => {
    const cause = new Error('network timeout')
    const error = new EmbedderCallError('call failed', cause)

    expect(error.kind).toBe('call')
    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(EmbedderCallError)
    expect(error.cause).toBe(cause)
    expect(error.message).toBe('call failed')
  })
})

describe('resolveEmbedderConfig against the installed listing', () => {
  const MINILM = 'Xenova/all-MiniLM-L6-v2'
  const GEMMA = 'onnx-community/embeddinggemma-300m-ONNX'
  const CUSTOM = 'acme/custom-embed'

  const localStory = (modelId: string): StoryInput => ({
    embeddingBackend: 'local',
    embedding_model_id: modelId,
    embedding_provider_id: undefined,
  })

  it('reads a model absent from the listing as not installed', () => {
    const result = resolveEmbedderConfig(localStory(MINILM), appDefaults(), {
      installedLocal: [installedModel(GEMMA)],
    })

    expect(result).toEqual({ ok: false, reason: 'model-not-installed', modelId: MINILM })
  })

  it('reads an id the catalog has never heard of, not installed, as not installed', () => {
    const result = resolveEmbedderConfig(localStory('acme/never-installed'), appDefaults(), {
      installedLocal: [],
    })

    expect(result).toEqual({
      ok: false,
      reason: 'model-not-installed',
      modelId: 'acme/never-installed',
    })
  })

  it('reports a damaged install with the files it is missing', () => {
    const result = resolveEmbedderConfig(localStory(MINILM), appDefaults(), {
      installedLocal: [installedModel(MINILM, { missingFiles: ['tokenizer.json'] })],
    })

    expect(result).toEqual({
      ok: false,
      reason: 'model-files-missing',
      modelId: MINILM,
      missingFiles: ['tokenizer.json'],
      corruptMeta: false,
    })
  })

  it('finds a corrupt manifest by its folder, though the story id is mixed-case', () => {
    const corrupt = corruptInstalledModel('xenova--all-minilm-l6-v2')
    // The derived id is lowercase; the story keeps the catalog's mixed-case id.
    expect(corrupt.id).toBe('xenova/all-minilm-l6-v2')
    expect(findInstalledModel([corrupt], MINILM)).toBe(corrupt)

    const result = resolveEmbedderConfig(localStory(MINILM), appDefaults(), {
      installedLocal: [corrupt],
    })

    expect(result).toEqual({
      ok: false,
      reason: 'model-files-missing',
      modelId: MINILM,
      missingFiles: [],
      corruptMeta: true,
    })
  })

  it('reads a not-ready install that lacks no file as damaged, never as an empty file list', () => {
    const result = resolveEmbedderConfig(localStory(MINILM), appDefaults(), {
      installedLocal: [installedModel(MINILM, { dim: 0 })],
    })

    expect(result).toEqual({
      ok: false,
      reason: 'model-files-missing',
      modelId: MINILM,
      missingFiles: [],
      corruptMeta: true,
    })
  })

  it('fails a curated install that has no integration row', () => {
    const id = 'acme/curated-without-row'

    const result = resolveEmbedderConfig(localStory(id), appDefaults(), {
      installedLocal: [installedModel(id, { source: 'catalog', dim: 512 })],
    })

    expect(result).toEqual({ ok: false, reason: 'missing-local-integration' })
  })

  it.each(['constructor', '__proto__'])(
    'fails a curated install named %s, a key the integration map only inherits',
    (id) => {
      const result = resolveEmbedderConfig(localStory(id), appDefaults(), {
        installedLocal: [installedModel(id, { source: 'catalog' })],
      })

      expect(result).toEqual({ ok: false, reason: 'missing-local-integration' })
    },
  )

  it("resolves a ready curated install at its installed dim, under its integration's prefixes", () => {
    // 512, not the catalog's 768: only the install can be where the dim came from.
    const result = resolveEmbedderConfig(localStory(GEMMA), appDefaults(), {
      installedLocal: [installedModel(GEMMA, { dim: 512 })],
    })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'local',
        modelId: GEMMA,
        dim: 512,
        documentPrefix: 'title: none | text: ',
        queryPrefix: 'task: search result | query: ',
      },
    })
  })

  it("resolves a ready non-catalog install under its manifest's prefixes", () => {
    const install = installedModel(CUSTOM, {
      source: 'hf-id',
      dim: 1024,
      documentPrefix: 'passage: ',
      queryPrefix: 'query: ',
    })

    const result = resolveEmbedderConfig(localStory(CUSTOM), appDefaults(), {
      installedLocal: [install],
    })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'local',
        modelId: CUSTOM,
        dim: 1024,
        documentPrefix: 'passage: ',
        queryPrefix: 'query: ',
      },
    })
  })

  it("gives a non-catalog install whose manifest sets no prefixes ''", () => {
    const result = resolveEmbedderConfig(localStory(CUSTOM), appDefaults(), {
      installedLocal: [installedModel(CUSTOM, { source: 'custom-import', dim: 1024 })],
    })

    expect(result).toEqual({
      ok: true,
      config: { backend: 'local', modelId: CUSTOM, dim: 1024, documentPrefix: '', queryPrefix: '' },
    })
  })

  it('reports no-model before reading the listing', () => {
    const result = resolveEmbedderConfig(localStory('  '), appDefaults(), {
      installedLocal: [installedModel(MINILM)],
    })

    expect(result).toEqual({ ok: false, reason: 'no-model' })
  })

  it('leaves the provider arm as it was when a listing is passed', () => {
    const story: StoryInput = {
      embeddingBackend: 'provider',
      embedding_model_id: 'text-embedding-3-small',
      embedding_provider_id: 'openai',
    }

    const result = resolveEmbedderConfig(story, appDefaults(), {
      installedLocal: [],
      providerDim: 1536,
    })

    expect(result).toEqual({
      ok: true,
      config: {
        backend: 'provider',
        providerId: 'openai',
        modelId: 'text-embedding-3-small',
        dim: 1536,
        truncation: null,
      },
    })
  })
})

describe('localEmbedderConfig', () => {
  it("builds a curated install's config from its integration row", () => {
    expect(
      localEmbedderConfig(readyInstalledModel('onnx-community/embeddinggemma-300m-ONNX')),
    ).toEqual({
      ok: true,
      config: {
        backend: 'local',
        modelId: 'onnx-community/embeddinggemma-300m-ONNX',
        dim: 768,
        documentPrefix: 'title: none | text: ',
        queryPrefix: 'task: search result | query: ',
      },
    })
  })

  // A manifest's prefixes never stand in for a curated model's integration row.
  it('ignores manifest prefixes on a curated install', () => {
    const install = readyInstalledModel('Xenova/all-MiniLM-L6-v2', { documentPrefix: 'stray: ' })

    expect(localEmbedderConfig(install)).toMatchObject({
      ok: true,
      config: { documentPrefix: '', queryPrefix: '' },
    })
  })

  it('refuses a curated install with no integration row', () => {
    expect(
      localEmbedderConfig(readyInstalledModel('acme/curated-without-row', { source: 'catalog' })),
    ).toEqual({ ok: false, reason: 'missing-local-integration' })
  })
})
