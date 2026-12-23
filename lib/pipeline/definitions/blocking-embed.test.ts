import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  STORY_SETTINGS_DEFAULTS,
  type ProviderInstance,
  type StorySettings,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  appSettingsStore,
  rehydrateAppSettings,
  rehydrateStories,
  resetAllStores,
} from '@/lib/stores'

import {
  EMBED_TIMED_OUT_DETAIL,
  embedTimeoutFailure,
  resolveStoryEmbedder,
  settleResolve,
} from './blocking-embed'
import {
  __resetRunTimeEmbeddingProbe,
  configureRunTimeEmbeddingProbe,
  __runTimeEmbeddingProbeConfigured,
  type RunTimeEmbeddingProbe,
} from './run-time-embedding-probe'

const { storedDims } = vi.hoisted(() => ({
  storedDims: vi.fn<(storyId: string, modelId: string) => Promise<number[]>>(),
}))

// No bridge to list vec tables through; each test says where the story's vectors are.
vi.mock('@/lib/embedder-swap', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  storyVectorDims: storedDims,
}))

const MODEL = 'text-embedding-3-small'

function provider(cachedModels: NonNullable<ProviderInstance['cachedModels']>): ProviderInstance {
  return {
    id: 'prov-1',
    type: 'openai-compatible',
    displayName: 'Local',
    apiKey: 'k',
    endpoint: 'http://localhost:1234/v1',
    favoriteModelIds: [],
    cachedModels,
  }
}

/** Seeds the row and both stores the live resolve reads; returns the story's settings. */
async function seedStory(
  providers: ProviderInstance[],
  over: Partial<StorySettings> = {},
): Promise<StorySettings> {
  const { db, sqlite } = await createTestDb()
  await db
    .insert(appSettings)
    .values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS, providers })
  await rehydrateAppSettings(db)
  const settings: StorySettings = {
    ...STORY_SETTINGS_DEFAULTS,
    embeddingBackend: 'provider',
    embedding_provider_id: 'prov-1',
    embedding_model_id: MODEL,
    ...over,
  }
  sqlite
    .prepare('INSERT INTO stories (id, title, settings, created_at, updated_at) VALUES (?,?,?,?,?)')
    .run('s1', 'S', JSON.stringify(settings), 1000, 1000)
  await rehydrateStories(db)
  return settings
}

beforeEach(() => {
  storedDims.mockReset().mockResolvedValue([])
})

afterEach(() => {
  __resetRunTimeEmbeddingProbe()
  resetAllStores()
})

describe('resolveStoryEmbedder on a provider model with no known dim (R17)', () => {
  it('probes once with the live provider value and the story model, and resolves at the probed dim', async () => {
    const settings = await seedStory([provider([{ id: MODEL, capabilities: { embedding: true } }])])
    const probe = vi.fn<RunTimeEmbeddingProbe>(async () => ({ ok: true, dim: 1536, ms: 4 }))
    configureRunTimeEmbeddingProbe(probe)
    const signal = new AbortController().signal

    const resolved = await resolveStoryEmbedder('s1', settings, signal, 'act_1')

    expect(resolved).toEqual({
      config: {
        backend: 'provider',
        providerId: 'prov-1',
        modelId: MODEL,
        dim: 1536,
        truncation: null,
      },
      dim: 1536,
    })
    expect(probe).toHaveBeenCalledTimes(1)
    expect(probe.mock.calls[0]?.[0]).toBe(appSettingsStore.getAppSettings().providers[0])
    expect(probe.mock.calls[0]?.[1]).toBe(MODEL)
    expect(probe.mock.calls[0]?.[2]).toBe(signal)
    expect(probe.mock.calls[0]?.[3]).toBe('act_1')
  })

  it('fails the run as init with the probe message after one call when the probe fails', async () => {
    const settings = await seedStory([provider([{ id: MODEL, capabilities: { embedding: true } }])])
    const probe = vi.fn<RunTimeEmbeddingProbe>(async () => ({
      ok: false,
      kind: 'call',
      message: 'HTTP 404: model not found',
    }))
    configureRunTimeEmbeddingProbe(probe)

    await expect(
      resolveStoryEmbedder('s1', settings, new AbortController().signal, 'act_1'),
    ).resolves.toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail:
          'embedder dim probe failed for model text-embedding-3-small: HTTP 404: model not found',
        staleCount: null,
      },
    })
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('fails the run as init while boot has wired no probe', async () => {
    const settings = await seedStory([provider([{ id: MODEL, capabilities: { embedding: true } }])])

    await expect(
      resolveStoryEmbedder('s1', settings, new AbortController().signal, 'act_1'),
    ).resolves.toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail:
          'embedder dim probe failed for model text-embedding-3-small: run-time embedding probe not configured',
        staleCount: null,
      },
    })
  })

  it('fails the run as unconfigured, probing nothing, for a provider the settings no longer hold', async () => {
    const settings = await seedStory([])
    const probe = vi.fn<RunTimeEmbeddingProbe>()
    configureRunTimeEmbeddingProbe(probe)

    await expect(
      resolveStoryEmbedder('s1', settings, new AbortController().signal, 'act_1'),
    ).resolves.toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'embedder not configured: provider prov-1 not found',
        staleCount: null,
      },
    })
    expect(probe).not.toHaveBeenCalled()
  })

  it('leaves a truncating story with an unknown native dim alone, reading at its effective dim', async () => {
    const settings = await seedStory(
      [provider([{ id: MODEL, capabilities: { embedding: true, matryoshkaSupported: true } }])],
      { effectiveDim: 512 },
    )
    const probe = vi.fn<RunTimeEmbeddingProbe>()
    configureRunTimeEmbeddingProbe(probe)

    await expect(
      resolveStoryEmbedder('s1', settings, new AbortController().signal, 'act_1'),
    ).resolves.toEqual({
      config: {
        backend: 'provider',
        providerId: 'prov-1',
        modelId: MODEL,
        dim: null,
        truncation: { effectiveDim: 512, serverSide: true },
      },
      dim: 512,
    })
    expect(probe).not.toHaveBeenCalled()
  })

  it('reads a cached dimension without probing', async () => {
    const settings = await seedStory([
      provider([{ id: MODEL, capabilities: { embedding: true, embeddingDim: 768 } }]),
    ])
    const probe = vi.fn<RunTimeEmbeddingProbe>()
    configureRunTimeEmbeddingProbe(probe)

    await expect(
      resolveStoryEmbedder('s1', settings, new AbortController().signal, 'act_1'),
    ).resolves.toEqual({
      config: {
        backend: 'provider',
        providerId: 'prov-1',
        modelId: MODEL,
        dim: 768,
        truncation: null,
      },
      dim: 768,
    })
    expect(probe).not.toHaveBeenCalled()
  })
})

// retrieval.md → Capability flags — provider-side: a served dim the story's vectors aren't in.
describe('resolveStoryEmbedder on a provider serving another dim than the story stores', () => {
  const failure = (stored: string, served: number) => ({
    status: 'failed',
    error: {
      kind: 'embedder',
      reason: 'init',
      detail: `the story's vectors for ${MODEL} are stored at dim ${stored}, but its provider serves dim ${served}; re-index the story`,
      staleCount: null,
    },
  })

  it('fails the run when a cleared cache re-probes onto another dim', async () => {
    const settings = await seedStory([provider([{ id: MODEL, capabilities: { embedding: true } }])])
    configureRunTimeEmbeddingProbe(async () => ({ ok: true, dim: 768, ms: 3 }))
    storedDims.mockResolvedValue([1536])

    await expect(
      resolveStoryEmbedder('s1', settings, new AbortController().signal, 'act_1'),
    ).resolves.toEqual(failure('1536', 768))
    expect(storedDims).toHaveBeenCalledWith('s1', MODEL)
  })

  it('fails the run on a cached dim the story stores none of its vectors at', async () => {
    const settings = await seedStory([
      provider([{ id: MODEL, capabilities: { embedding: true, embeddingDim: 768 } }]),
    ])
    storedDims.mockResolvedValue([384, 1536])

    await expect(
      resolveStoryEmbedder('s1', settings, new AbortController().signal, 'act_1'),
    ).resolves.toEqual(failure('384/1536', 768))
  })

  it('reads at a dim one of the story families holds', async () => {
    const settings = await seedStory([
      provider([{ id: MODEL, capabilities: { embedding: true, embeddingDim: 768 } }]),
    ])
    storedDims.mockResolvedValue([768, 1536])

    await expect(
      resolveStoryEmbedder('s1', settings, new AbortController().signal, 'act_1'),
    ).resolves.toMatchObject({ dim: 768 })
  })
})

describe('the run-time probe slot', () => {
  it('reads unconfigured until a probe is wired, and again after a reset', () => {
    expect(__runTimeEmbeddingProbeConfigured()).toBe(false)
    configureRunTimeEmbeddingProbe(async () => ({ ok: true, dim: 384, ms: 1 }))
    expect(__runTimeEmbeddingProbeConfigured()).toBe(true)
    __resetRunTimeEmbeddingProbe()
    expect(__runTimeEmbeddingProbeConfigured()).toBe(false)
  })
})

describe('settleResolve', () => {
  const live = { expired: () => false }

  it('returns the value with the bound unexpired when nothing cancels', async () => {
    const value = { dim: 384 }

    expect(await settleResolve(async () => value, new AbortController().signal, live)).toEqual({
      status: 'settled',
      value,
      expired: false,
    })
  })

  it('reports a bound that expired while the resolve ran', async () => {
    expect(
      await settleResolve(async () => 'resolved', new AbortController().signal, {
        expired: () => true,
      }),
    ).toEqual({ status: 'settled', value: 'resolved', expired: true })
  })

  // The listing and the stored-dims read run on past an expiry, so a read taken before the
  // resolve would miss the expiry that landed inside it.
  it('reads the bound once the resolve has settled, not before', async () => {
    let expired = false

    const settled = await settleResolve(
      async () => {
        expired = true
        return 'resolved'
      },
      new AbortController().signal,
      { expired: () => expired },
    )

    expect(settled).toEqual({ status: 'settled', value: 'resolved', expired: true })
  })

  // An expiry that lands after the settle belongs to the caller's next step, not to the resolve.
  it('reads the bound with no await after the settle', async () => {
    let expired = false

    const settled = await settleResolve(
      () => {
        const resolved = Promise.resolve('resolved')
        void resolved.then(() =>
          queueMicrotask(() => {
            expired = true
          }),
        )
        return resolved
      },
      new AbortController().signal,
      { expired: () => expired },
    )

    expect(settled).toEqual({ status: 'settled', value: 'resolved', expired: false })
  })

  it('returns aborted for a cancel that lands during a resolve that then settles, the bound expired too', async () => {
    const controller = new AbortController()

    const settled = await settleResolve(
      async () => {
        controller.abort()
        return 'resolved'
      },
      controller.signal,
      { expired: () => true },
    )

    expect(settled).toEqual({ status: 'aborted' })
  })

  it('returns aborted for a cancel that lands during a resolve that then rejects', async () => {
    const controller = new AbortController()

    const settled = await settleResolve(
      async () => {
        controller.abort()
        throw new Error('listing failed')
      },
      controller.signal,
      live,
    )

    expect(settled).toEqual({ status: 'aborted' })
  })

  it.each([
    { path: 'settles', rejects: false, expired: false },
    { path: 'rejects', rejects: true, expired: true },
  ])(
    'returns aborted for a cancel during a resolve that $path, bound expired: $expired',
    async ({ rejects, expired }) => {
      const controller = new AbortController()

      const settled = await settleResolve(
        async () => {
          controller.abort()
          if (rejects) throw new Error('listing failed')
          return 'resolved'
        },
        controller.signal,
        { expired: () => expired },
      )

      expect(settled).toEqual({ status: 'aborted' })
    },
  )

  it('rethrows the rejection itself when nothing cancels, the bound expired or not', async () => {
    const error = new Error('listing failed')

    await expect(
      settleResolve(
        async () => {
          throw error
        },
        new AbortController().signal,
        { expired: () => true },
      ),
    ).rejects.toBe(error)
  })

  it('rethrows a thrown value that is no Error as it was', async () => {
    await expect(
      settleResolve(
        async () => {
          throw 'bridge gone'
        },
        new AbortController().signal,
        live,
      ),
    ).rejects.toBe('bridge gone')
  })
})

describe('embedTimeoutFailure', () => {
  it('fails the run as the embedder call a timeout is', () => {
    expect(EMBED_TIMED_OUT_DETAIL).toBe('embed timed out after 300000ms')
    expect(embedTimeoutFailure()).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'call',
        detail: 'embed timed out after 300000ms',
        staleCount: null,
      },
    })
  })
})
