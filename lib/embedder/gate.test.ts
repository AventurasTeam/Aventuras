import { describe, expect, it } from 'vitest'

import type { StorySettings } from '@/lib/db'

import { corruptInstalledModel, installedModel } from './__tests__/installed-fixtures'
import { embedderGateBlocked, resolveEmbedderGate, type EmbedderGateBlocked } from './gate'

type GateApp = {
  embeddingModelId: string | null
  embeddingProviderId: string | null
  defaultStorySettings: Partial<StorySettings>
  providers: readonly { id: string; type: string; endpoint?: string }[]
}

const LOCAL_CATALOG_ID = 'Xenova/all-MiniLM-L6-v2'
const CUSTOM_ID = 'acme/custom-embed'

const baseApp = (overrides: Partial<GateApp> = {}): GateApp => ({
  embeddingModelId: null,
  embeddingProviderId: null,
  defaultStorySettings: {},
  providers: [],
  ...overrides,
})

const localApp = (modelId: string): GateApp =>
  baseApp({ embeddingModelId: modelId, defaultStorySettings: { embeddingBackend: 'local' } })

describe('resolveEmbedderGate — local', () => {
  it('passes a ready catalog install at its installed dim', () => {
    // 512, not the catalog's 384: only the install can be where the dim came from.
    expect(
      resolveEmbedderGate(localApp(LOCAL_CATALOG_ID), [
        installedModel(LOCAL_CATALOG_ID, { dim: 512 }),
      ]),
    ).toEqual({
      usable: true,
      config: {
        backend: 'local',
        modelId: LOCAL_CATALOG_ID,
        dim: 512,
        documentPrefix: '',
        queryPrefix: '',
      },
    })
  })

  it('passes a ready non-catalog install under its manifest prefixes', () => {
    const install = installedModel(CUSTOM_ID, {
      source: 'custom-import',
      dim: 1024,
      documentPrefix: 'passage: ',
    })

    expect(resolveEmbedderGate(localApp(CUSTOM_ID), [install])).toEqual({
      usable: true,
      config: {
        backend: 'local',
        modelId: CUSTOM_ID,
        dim: 1024,
        documentPrefix: 'passage: ',
        queryPrefix: '',
      },
    })
  })

  it('blocks a catalog model nobody installed as model-not-installed', () => {
    expect(resolveEmbedderGate(localApp(LOCAL_CATALOG_ID), [])).toEqual({
      usable: false,
      backend: 'local',
      reason: 'model-not-installed',
      modelId: LOCAL_CATALOG_ID,
    })
  })

  it('blocks an id the catalog has never heard of, not installed, as model-not-installed', () => {
    expect(
      resolveEmbedderGate(localApp('not-a-real-model'), [installedModel(LOCAL_CATALOG_ID)]),
    ).toEqual({
      usable: false,
      backend: 'local',
      reason: 'model-not-installed',
      modelId: 'not-a-real-model',
    })
  })

  it('blocks a damaged install with model-files-missing, naming the files', () => {
    const damaged = installedModel(LOCAL_CATALOG_ID, { missingFiles: ['tokenizer.json'] })

    expect(resolveEmbedderGate(localApp(LOCAL_CATALOG_ID), [damaged])).toEqual({
      usable: false,
      backend: 'local',
      reason: 'model-files-missing',
      modelId: LOCAL_CATALOG_ID,
      missingFiles: ['tokenizer.json'],
      corruptMeta: false,
    })
  })

  it('blocks a corrupt manifest, found by its folder, with model-files-missing', () => {
    expect(
      resolveEmbedderGate(localApp(LOCAL_CATALOG_ID), [
        corruptInstalledModel('xenova--all-minilm-l6-v2'),
      ]),
    ).toEqual({
      usable: false,
      backend: 'local',
      reason: 'model-files-missing',
      modelId: LOCAL_CATALOG_ID,
      missingFiles: [],
      corruptMeta: true,
    })
  })

  it('blocks a curated install with no integration row as missing-local-integration', () => {
    const id = 'acme/curated-without-row'

    expect(resolveEmbedderGate(localApp(id), [installedModel(id, { source: 'catalog' })])).toEqual({
      usable: false,
      backend: 'local',
      reason: 'missing-local-integration',
    })
  })

  it('nothing set -> no-model', () => {
    const app = baseApp({ defaultStorySettings: { embeddingBackend: 'local' } })

    expect(resolveEmbedderGate(app, [])).toEqual({
      usable: false,
      backend: 'local',
      reason: 'no-model',
    })
  })

  it('backend default absent -> treated as local', () => {
    const app = baseApp({ embeddingModelId: LOCAL_CATALOG_ID, defaultStorySettings: {} })

    expect(resolveEmbedderGate(app, [installedModel(LOCAL_CATALOG_ID)])).toMatchObject({
      usable: true,
      config: { backend: 'local', modelId: LOCAL_CATALOG_ID },
    })
  })
})

describe('resolveEmbedderGate — provider', () => {
  it('provider happy: provider instance present -> usable, dim unprobed', () => {
    const app = baseApp({
      embeddingModelId: 'text-embedding-3-small',
      embeddingProviderId: 'prov-1',
      defaultStorySettings: { embeddingBackend: 'provider' },
      providers: [
        { id: 'prov-1', type: 'openai-compatible', endpoint: 'http://localhost:1234/v1' },
      ],
    })

    expect(resolveEmbedderGate(app, [])).toEqual({
      usable: true,
      config: {
        backend: 'provider',
        providerId: 'prov-1',
        modelId: 'text-embedding-3-small',
        dim: null,
        truncation: null,
      },
    })
  })

  it.each([undefined, '', '   '])(
    'openai-compatible provider with endpoint %p -> provider-missing-endpoint, not usable',
    (endpoint) => {
      const app = baseApp({
        embeddingModelId: 'text-embedding-3-small',
        embeddingProviderId: 'prov-1',
        defaultStorySettings: { embeddingBackend: 'provider' },
        providers: [
          {
            id: 'prov-1',
            type: 'openai-compatible',
            ...(endpoint === undefined ? {} : { endpoint }),
          },
        ],
      })

      expect(resolveEmbedderGate(app, [])).toEqual({
        usable: false,
        backend: 'provider',
        reason: 'provider-missing-endpoint',
      })
    },
  )

  it('provider id set but instance missing from providers -> no-provider', () => {
    const app = baseApp({
      embeddingModelId: 'text-embedding-3-small',
      embeddingProviderId: 'prov-1',
      defaultStorySettings: { embeddingBackend: 'provider' },
      providers: [],
    })

    expect(resolveEmbedderGate(app, [])).toEqual({
      usable: false,
      backend: 'provider',
      reason: 'no-provider',
    })
  })

  it('provider backend missing model -> no-model', () => {
    const app = baseApp({
      embeddingProviderId: 'prov-1',
      defaultStorySettings: { embeddingBackend: 'provider' },
      providers: [{ id: 'prov-1', type: 'openai-compatible' }],
    })

    expect(resolveEmbedderGate(app, [])).toEqual({
      usable: false,
      backend: 'provider',
      reason: 'no-model',
    })
  })

  it.each(['anthropic', 'openai', 'google', 'openrouter', 'nanogpt', 'nvidia-nim'])(
    'provider type %s cannot embed in v1, so the gate blocks rather than deferring to commit time',
    (type) => {
      const app = baseApp({
        embeddingModelId: 'some-embed-model',
        embeddingProviderId: 'prov-1',
        defaultStorySettings: { embeddingBackend: 'provider' },
        providers: [{ id: 'prov-1', type }],
      })

      expect(resolveEmbedderGate(app, [])).toEqual({
        usable: false,
        backend: 'provider',
        reason: 'provider-cannot-embed',
      })
    },
  )
})

describe('the blocked arm pairs each reason with its backend', () => {
  it('refuses a reason on a backend that cannot produce it (checked by tsc)', () => {
    const misrouted = [
      // @ts-expect-error a provider gate has no local integration to miss
      { usable: false, backend: 'provider', reason: 'missing-local-integration' },
      // @ts-expect-error a local gate has no provider to block
      { usable: false, backend: 'local', reason: 'provider-cannot-embed' },
      // @ts-expect-error only a local model is installed or not
      { usable: false, backend: 'provider', reason: 'model-not-installed', modelId: CUSTOM_ID },
    ] satisfies EmbedderGateBlocked[]
    const noModel = [
      { usable: false, backend: 'local', reason: 'no-model' },
      { usable: false, backend: 'provider', reason: 'no-model' },
    ] satisfies EmbedderGateBlocked[]

    expect([...misrouted, ...noModel]).toHaveLength(5)
  })

  it.each([
    ['no-provider', 'local', 'provider'],
    ['missing-local-integration', 'provider', 'local'],
    ['no-model', 'provider', 'provider'],
    ['no-model', 'local', 'local'],
  ] as const)(
    'maps a %s failure resolved on %s to the %s backend',
    (reason, resolvedOn, backend) => {
      expect(embedderGateBlocked({ ok: false, reason }, resolvedOn)).toEqual({
        usable: false,
        backend,
        reason,
      })
    },
  )
})
