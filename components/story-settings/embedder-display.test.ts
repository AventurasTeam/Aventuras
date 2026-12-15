import { describe, expect, it } from 'vitest'

import type { ProviderInstance } from '@/lib/db'
import {
  getDefaultCatalogEntry,
  type CatalogModelEntry,
  type EmbedderPlatformKey,
  type InstalledModelInfo,
  type StoryEmbedderSettings,
} from '@/lib/embedder'
import { corruptInstalledModel, installedModel } from '@/lib/embedder/__tests__/installed-fixtures'

import { resolveStoryEmbedderDisplay } from './embedder-display'

const MINILM = 'Xenova/all-MiniLM-L6-v2'
const CUSTOM = 'acme/tiny-embed'
const CURATED_ID = 'acme/curated-embed'

// Shipped entries default to cpu everywhere, which a wrong platform key would still pass.
const CURATED: CatalogModelEntry = {
  ...getDefaultCatalogEntry(),
  id: CURATED_ID,
  displayName: 'Acme Curated',
  default_ep: { android: 'nnapi', ios: 'cpu', linux: 'cpu', macos: 'coreml', windows: 'dml' },
}

const curatedCatalog = (modelId: string): CatalogModelEntry | undefined =>
  modelId === CURATED_ID ? CURATED : undefined

const PROVIDER: ProviderInstance = {
  id: 'prov-local',
  type: 'openai-compatible',
  displayName: 'Local llama',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'embed-1536', capabilities: { embedding: true, embeddingDim: 1536 } },
    { id: 'embed-512', capabilities: { embedding: true, embeddingDim: 512 } },
  ],
}

const local = (modelId: string): StoryEmbedderSettings => ({
  embeddingBackend: 'local',
  embedding_model_id: modelId,
})

const viaProvider = (
  providerId: string | undefined,
  modelId = 'embed-1536',
  effectiveDim?: number,
): StoryEmbedderSettings => ({
  embeddingBackend: 'provider',
  embedding_model_id: modelId,
  embedding_provider_id: providerId,
  effectiveDim,
})

const identity = (settings: StoryEmbedderSettings) =>
  resolveStoryEmbedderDisplay(settings, [], [PROVIDER], 'linux').identity

const ep = (
  settings: StoryEmbedderSettings,
  installed: readonly InstalledModelInfo[] | null,
  key: EmbedderPlatformKey | null,
) =>
  resolveStoryEmbedderDisplay(settings, installed, [PROVIDER], key, curatedCatalog)
    .executionProvider

const dimRow = (settings: StoryEmbedderSettings) =>
  resolveStoryEmbedderDisplay(settings, null, [PROVIDER], 'linux').effectiveDim

describe('resolveStoryEmbedderDisplay — identity', () => {
  it("pairs a local catalog model's display name with its raw id", () => {
    expect(identity(local(MINILM))).toEqual({
      name: 'MiniLM-L6 (lightweight)',
      nameMuted: false,
      rawId: 'Xenova/all-MiniLM-L6-v2',
    })
  })

  it('drops the raw id when a catalog display name is the id itself', () => {
    const sameName: CatalogModelEntry = { ...CURATED, displayName: CURATED_ID }
    expect(
      resolveStoryEmbedderDisplay(local(CURATED_ID), [], [], 'linux', () => sameName).identity,
    ).toEqual({ name: 'acme/curated-embed', nameMuted: false, rawId: null })
  })

  it('shows a local non-catalog id raw, alone', () => {
    expect(identity(local(CUSTOM))).toEqual({
      name: null,
      nameMuted: false,
      rawId: 'acme/tiny-embed',
    })
  })

  it("pairs a provider's display name with the raw id", () => {
    expect(identity(viaProvider('prov-local'))).toEqual({
      name: 'Local llama',
      nameMuted: false,
      rawId: 'embed-1536',
    })
  })

  it("names a provider's copy of a catalog id by the provider, not the catalog", () => {
    expect(identity(viaProvider('prov-local', MINILM))).toEqual({
      name: 'Local llama',
      nameMuted: false,
      rawId: 'Xenova/all-MiniLM-L6-v2',
    })
  })

  it('reads a provider id naming no provider as a removed provider', () => {
    expect(identity(viaProvider('prov-deleted'))).toEqual({
      name: 'Removed provider',
      nameMuted: true,
      rawId: 'embed-1536',
    })
  })

  it.each([undefined, '', '  '])('reads provider id %j as no provider configured', (providerId) => {
    expect(identity(viaProvider(providerId))).toEqual({
      name: 'No provider configured',
      nameMuted: true,
      rawId: 'embed-1536',
    })
  })

  it.each([local(''), local('   '), viaProvider('prov-local', ''), viaProvider(undefined, '')])(
    'reads a blank model id as no model configured (case %#)',
    (settings) => {
      expect(identity(settings)).toEqual({
        name: 'No model configured',
        nameMuted: true,
        rawId: null,
      })
    },
  )
})

describe('resolveStoryEmbedderDisplay — execution provider', () => {
  it("reads a catalog-sourced runtime.json as the catalog default, over the entry's own default", () => {
    const installed = [installedModel(CURATED_ID, { runtimeEp: { ep: 'cpu', source: 'catalog' } })]
    expect(ep(local(CURATED_ID), installed, 'android')).toBe('cpu (catalog default)')
  })

  it('reads a user-set EP on a catalog model as an override', () => {
    const installed = [installedModel(CURATED_ID, { runtimeEp: { ep: 'nnapi', source: 'user' } })]
    expect(ep(local(CURATED_ID), installed, 'android')).toBe('nnapi (override)')
  })

  it('reads a user-set EP on a non-catalog model as set by you', () => {
    const installed = [installedModel(CUSTOM, { runtimeEp: { ep: 'nnapi', source: 'user' } })]
    expect(ep(local(CUSTOM), installed, 'android')).toBe('nnapi (set by you)')
  })

  it.each<[EmbedderPlatformKey, string]>([
    ['android', 'nnapi (catalog default)'],
    ['macos', 'coreml (catalog default)'],
    ['windows', 'dml (catalog default)'],
    ['linux', 'cpu (catalog default)'],
  ])(
    "on %s, reads a catalog model with no runtime.json as the entry's default: %s",
    (key, line) => {
      expect(ep(local(CURATED_ID), [installedModel(CURATED_ID)], key)).toBe(line)
    },
  )

  it("reads a catalog model that isn't installed as the entry's default", () => {
    expect(ep(local(CURATED_ID), [], 'windows')).toBe('dml (catalog default)')
  })

  it('reads an installed non-catalog model with no runtime.json as cpu (default)', () => {
    expect(ep(local(CUSTOM), [installedModel(CUSTOM)], 'windows')).toBe('cpu (default)')
  })

  it('finds a damaged install by its folder name', () => {
    const damaged: InstalledModelInfo = {
      ...corruptInstalledModel('acme--tiny-embed'),
      runtimeEp: { ep: 'dml', source: 'user' },
    }
    expect(ep(local('Acme/Tiny-Embed'), [damaged], 'windows')).toBe('dml (set by you)')
  })

  describe('an EP the platform table lacks (a folder from another device) reads as absent', () => {
    it("on a catalog model, the entry's default for the platform", () => {
      const installed = [
        installedModel(CURATED_ID, { runtimeEp: { ep: 'coreml', source: 'user' } }),
      ]
      expect(ep(local(CURATED_ID), installed, 'android')).toBe('nnapi (catalog default)')
    })

    it('on a non-catalog model, cpu (default)', () => {
      const installed = [installedModel(CUSTOM, { runtimeEp: { ep: 'dml', source: 'user' } })]
      expect(ep(local(CUSTOM), installed, 'linux')).toBe('cpu (default)')
    })
  })

  describe('no line', () => {
    it('while the listing is null', () => {
      expect(ep(local(CURATED_ID), null, 'android')).toBeNull()
    })

    it("for a non-catalog model that isn't installed", () => {
      expect(ep(local(CUSTOM), [installedModel(CURATED_ID)], 'android')).toBeNull()
    })

    it('on an unknown platform', () => {
      expect(ep(local(CURATED_ID), [installedModel(CURATED_ID)], null)).toBeNull()
    })

    it('on a provider story', () => {
      expect(
        ep(viaProvider('prov-local', CURATED_ID), [installedModel(CURATED_ID)], 'android'),
      ).toBeNull()
    })

    it('for a blank model id', () => {
      expect(ep(local(''), [installedModel(CURATED_ID)], 'android')).toBeNull()
    })
  })
})

describe('resolveStoryEmbedderDisplay — effective dim', () => {
  it("reads the truncation from the provider's probed native dim", () => {
    expect(dimRow(viaProvider('prov-local', 'embed-1536', 512))).toBe(
      '512 dim (truncated from 1536 dim, Matryoshka)',
    )
  })

  it('reads plain Matryoshka when the native dim is unknown', () => {
    expect(dimRow(viaProvider('prov-local', 'embed-unlisted', 512))).toBe('512 dim (Matryoshka)')
  })

  it('reads plain Matryoshka when the native dim equals the effective dim', () => {
    expect(dimRow(viaProvider('prov-local', 'embed-512', 512))).toBe('512 dim (Matryoshka)')
  })

  it('reads plain Matryoshka when a re-probe leaves the native dim below the effective dim', () => {
    expect(dimRow(viaProvider('prov-local', 'embed-512', 1024))).toBe('1024 dim (Matryoshka)')
  })

  it('has no row on a provider story without an effective dim', () => {
    expect(dimRow(viaProvider('prov-local', 'embed-1536'))).toBeNull()
  })

  it('has no row on a local story, whatever its settings hold', () => {
    expect(dimRow({ ...local(MINILM), effectiveDim: 512 })).toBeNull()
  })
})

describe('resolveStoryEmbedderDisplay — backend and label', () => {
  it('carries the backend and the shared model label', () => {
    expect(resolveStoryEmbedderDisplay(local(MINILM), null, [], 'linux')).toMatchObject({
      backend: 'local',
      modelLabel: 'MiniLM-L6 (lightweight)',
    })
    expect(
      resolveStoryEmbedderDisplay(viaProvider('prov-local', MINILM), null, [PROVIDER], 'linux'),
    ).toMatchObject({ backend: 'provider', modelLabel: 'Xenova/all-MiniLM-L6-v2' })
    expect(resolveStoryEmbedderDisplay(local(''), null, [], 'linux').modelLabel).toBeNull()
  })

  it('reads the model label from the injected catalog', () => {
    expect(
      resolveStoryEmbedderDisplay(local(CURATED_ID), null, [], 'linux', curatedCatalog).modelLabel,
    ).toBe('Acme Curated')
  })
})
