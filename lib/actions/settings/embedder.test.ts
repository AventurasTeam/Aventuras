import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import {
  ensureProviderEmbeddingDim,
  probeEmbeddingDimForProvider,
  probeProviderEmbeddingDim,
  setEmbedderDefaults,
  type RunEmbedderProbe,
} from './embedder'
import { addProvider } from './providers'

let db: Awaited<ReturnType<typeof createTestDb>>['db']
let runInTransaction: Awaited<ReturnType<typeof createTestDb>>['runInTransaction']

beforeEach(async () => {
  ;({ db, runInTransaction } = await createTestDb())
  await db.insert(appSettings).values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS })
  await rehydrateAppSettings(db)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  resetAllStores()
})

describe('setEmbedderDefaults', () => {
  it('persists model id, provider id, and backend in one write', async () => {
    await setEmbedderDefaults(
      { backend: 'provider', modelId: 'text-embedding-3-small', providerId: 'prov-1' },
      { db, runInTransaction },
    )

    const cfg = appSettingsStore.getAppSettings()
    expect(cfg.embeddingModelId).toBe('text-embedding-3-small')
    expect(cfg.embeddingProviderId).toBe('prov-1')
    expect(cfg.defaultStorySettings.embeddingBackend).toBe('provider')
  })

  it('local backend nulls providerId even if input.providerId is set', async () => {
    await setEmbedderDefaults(
      { backend: 'local', modelId: 'Xenova/all-MiniLM-L6-v2', providerId: 'prov-1' },
      { db, runInTransaction },
    )

    const cfg = appSettingsStore.getAppSettings()
    expect(cfg.embeddingModelId).toBe('Xenova/all-MiniLM-L6-v2')
    expect(cfg.embeddingProviderId).toBeNull()
    expect(cfg.defaultStorySettings.embeddingBackend).toBe('local')
  })

  it('switching backend local -> provider -> local nulls providerId appropriately', async () => {
    await setEmbedderDefaults(
      { backend: 'local', modelId: 'Xenova/all-MiniLM-L6-v2', providerId: null },
      { db, runInTransaction },
    )
    expect(appSettingsStore.getAppSettings().embeddingProviderId).toBeNull()

    await setEmbedderDefaults(
      { backend: 'provider', modelId: 'text-embedding-3-small', providerId: 'prov-1' },
      { db, runInTransaction },
    )
    expect(appSettingsStore.getAppSettings().embeddingProviderId).toBe('prov-1')
    expect(appSettingsStore.getAppSettings().defaultStorySettings.embeddingBackend).toBe('provider')

    await setEmbedderDefaults(
      { backend: 'local', modelId: 'Xenova/all-MiniLM-L6-v2', providerId: null },
      { db, runInTransaction },
    )
    const cfg = appSettingsStore.getAppSettings()
    expect(cfg.embeddingProviderId).toBeNull()
    expect(cfg.embeddingModelId).toBe('Xenova/all-MiniLM-L6-v2')
    expect(cfg.defaultStorySettings.embeddingBackend).toBe('local')
  })

  it('merges embeddingBackend off the DB row, not a stale store cache', async () => {
    // No rehydrate: the store still holds the pre-write defaults, so a
    // read-modify-write sourced from it would drop activePackId.
    await db
      .update(appSettings)
      .set({ defaultStorySettings: { activePackId: 'some-pack' } })
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))

    await setEmbedderDefaults(
      { backend: 'provider', modelId: 'text-embedding-3-small', providerId: 'prov-1' },
      { db, runInTransaction },
    )

    const cfg = appSettingsStore.getAppSettings()
    expect(cfg.defaultStorySettings.activePackId).toBe('some-pack')
    expect(cfg.defaultStorySettings.embeddingBackend).toBe('provider')
  })

  it('rehydrates the store snapshot after the write', async () => {
    expect(appSettingsStore.getAppSettings().embeddingModelId).toBeNull()

    await setEmbedderDefaults(
      { backend: 'local', modelId: 'Xenova/all-MiniLM-L6-v2', providerId: null },
      { db, runInTransaction },
    )

    expect(appSettingsStore.getAppSettings().embeddingModelId).toBe('Xenova/all-MiniLM-L6-v2')
  })
})

const provider: ProviderInstance = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Provider',
  apiKey: 'k',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedModels: [{ id: 'embed-1', capabilities: { embedding: true } }],
}
const EMBED_1 = { providerId: 'prov-1', modelId: 'embed-1' }

const ctx = () => ({ db, runInTransaction })

async function storeProviders(
  providers: ProviderInstance[],
  opts: { rehydrate: boolean },
): Promise<void> {
  await db
    .update(appSettings)
    .set({ providers })
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  if (opts.rehydrate) await rehydrateAppSettings(db)
}

async function storedProviders(): Promise<ProviderInstance[]> {
  const [row] = await db.select({ providers: appSettings.providers }).from(appSettings)
  return row.providers
}

/** A probe whose every call waits for `release`, then answers `dim`. */
function heldProbe(dim = 1536) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const runTest = vi.fn<RunEmbedderProbe>(async () => {
    await gate
    return { ok: true, dim, ms: 1 }
  })
  return { runTest, release: () => release() }
}

describe('probeEmbeddingDimForProvider (the value form)', () => {
  const unsaved: ProviderInstance = {
    id: 'prov-unsaved',
    type: 'openai-compatible',
    displayName: 'Typed in onboarding',
    apiKey: 'sk-onboarding-typed-key',
    endpoint: 'http://unsaved.test/v1',
    favoriteModelIds: [],
  }

  it('probes a provider never stored, native and untruncated, writing nothing to the row or the store', async () => {
    await addProvider(provider, ctx())
    const [rowBefore] = await db.select().from(appSettings)
    const storeBefore = appSettingsStore.getAppSettings()
    const signal = new AbortController().signal
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1024, ms: 7 }))

    await expect(
      probeEmbeddingDimForProvider(unsaved, 'embed-new', { signal, runTest }),
    ).resolves.toEqual({ ok: true, dim: 1024, ms: 7 })

    // dim: null declares the native dimension unknown; 0 would type-check and make the service
    // reject every response.
    expect(runTest).toHaveBeenCalledWith(
      {
        backend: 'provider',
        providerId: 'prov-unsaved',
        modelId: 'embed-new',
        dim: null,
        truncation: null,
      },
      unsaved,
      signal,
    )
    const [rowAfter] = await db.select().from(appSettings)
    expect(rowAfter).toEqual(rowBefore)
    expect(appSettingsStore.getAppSettings()).toEqual(storeBefore)
  })

  it.each<[number, string]>([
    [0, 'The provider answered an embedding dimension of 0'],
    [1.5, 'The provider answered an embedding dimension of 1.5'],
    [-768, 'The provider answered an embedding dimension of -768'],
  ])('fails as a call when the probe answers dimension %s', async (dim, message) => {
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim, ms: 3 }))

    await expect(probeEmbeddingDimForProvider(unsaved, 'embed-new', { runTest })).resolves.toEqual({
      ok: false,
      kind: 'call',
      message,
    })
  })

  it('passes a failed probe through unchanged', async () => {
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({
      ok: false,
      kind: 'init',
      message: 'HTTP 401: bad key',
    }))

    await expect(probeEmbeddingDimForProvider(unsaved, 'embed-new', { runTest })).resolves.toEqual({
      ok: false,
      kind: 'init',
      message: 'HTTP 401: bad key',
    })
  })
})

describe('probeProviderEmbeddingDim', () => {
  it('probes the stored provider under a signal and stores the native dimension', async () => {
    await addProvider(provider, ctx())
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    await expect(probeProviderEmbeddingDim(EMBED_1, ctx(), runTest)).resolves.toEqual({
      ok: true,
      dim: 1536,
      ms: 12,
    })

    expect(runTest).toHaveBeenCalledWith(
      {
        backend: 'provider',
        providerId: 'prov-1',
        modelId: 'embed-1',
        dim: null,
        truncation: null,
      },
      expect.objectContaining({ id: 'prov-1' }),
      expect.any(AbortSignal),
    )
    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
    ])
  })

  it('fails as init without probing a provider the store does not hold', async () => {
    const runTest = vi.fn<RunEmbedderProbe>()

    await expect(
      probeProviderEmbeddingDim({ providerId: 'prov-missing', modelId: 'embed-1' }, ctx(), runTest),
    ).resolves.toEqual({
      ok: false,
      kind: 'init',
      message: 'Provider prov-missing is not configured',
    })
    expect(runTest).not.toHaveBeenCalled()
  })

  it.each<[string, boolean]>([
    ['in the row and the store', true],
    ['in the row alone, the store left stale', false],
  ])(
    'fails as endpoint-changed and stores no dimension when the endpoint moves %s while it probes',
    async (_label, rehydrate) => {
      await addProvider(provider, ctx())
      const runTest = vi.fn<RunEmbedderProbe>(async () => {
        await storeProviders(
          [{ ...provider, endpoint: 'http://moved.test/v1', cachedModels: [] }],
          {
            rehydrate,
          },
        )
        return { ok: true, dim: 1536, ms: 12 }
      })

      await expect(probeProviderEmbeddingDim(EMBED_1, ctx(), runTest)).resolves.toEqual({
        ok: false,
        kind: 'endpoint-changed',
        message: 'The provider changed while probing',
      })

      expect((await storedProviders())[0].cachedModels).toEqual([])
    },
  )

  it.each<[string, boolean]>([
    ['with the store re-read', true],
    ['from the row alone, the store left stale', false],
  ])(
    'fails as init, never rejecting, when the provider is removed %s while it probes',
    async (_label, rehydrate) => {
      await addProvider(provider, ctx())
      const runTest = vi.fn<RunEmbedderProbe>(async () => {
        await storeProviders([], { rehydrate })
        return { ok: true, dim: 1536, ms: 12 }
      })

      await expect(probeProviderEmbeddingDim(EMBED_1, ctx(), runTest)).resolves.toEqual({
        ok: false,
        kind: 'init',
        message: 'The provider was removed while probing',
      })

      expect(await storedProviders()).toEqual([])
    },
  )

  it('stores one entry on a provider with no cached models and leaves it unfetched (C10)', async () => {
    await addProvider(
      {
        id: 'prov-1',
        type: 'openai-compatible',
        displayName: 'Provider',
        apiKey: 'k',
        endpoint: 'http://localhost:1234/v1',
        favoriteModelIds: [],
      },
      ctx(),
    )
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    await expect(probeProviderEmbeddingDim(EMBED_1, ctx(), runTest)).resolves.toEqual({
      ok: true,
      dim: 1536,
      ms: 12,
    })

    const [stored] = await storedProviders()
    expect(stored.cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
    ])
    expect(stored).not.toHaveProperty('cachedAt')
  })

  it('stores the dimension of a non-custom id the cache lacks once a fetch has landed', async () => {
    await addProvider({ ...provider, cachedAt: 1000 }, ctx())
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    await expect(
      probeProviderEmbeddingDim(
        { providerId: 'prov-1', modelId: 'embed-unlisted' },
        ctx(),
        runTest,
      ),
    ).resolves.toEqual({ ok: true, dim: 1536, ms: 12 })

    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true } },
      { id: 'embed-unlisted', capabilities: { embedding: true, embeddingDim: 1536 } },
    ])
  })

  it('fails a probe still running at 30 seconds as a timed-out call, storing nothing', async () => {
    await addProvider(provider, ctx())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const runTest = vi.fn<RunEmbedderProbe>(
      (_config, _provider, signal) =>
        new Promise<Awaited<ReturnType<RunEmbedderProbe>>>((resolve) => {
          signal?.addEventListener('abort', () =>
            resolve({ ok: false, kind: 'call', message: 'This operation was aborted' }),
          )
        }),
    )

    const pending = probeProviderEmbeddingDim(EMBED_1, ctx(), runTest)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(runTest.mock.calls[0]?.[2]?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    await expect(pending).resolves.toEqual({
      ok: false,
      kind: 'call',
      message: 'The probe timed out after 30 seconds',
    })
    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true } },
    ])
  })
})

describe('ensureProviderEmbeddingDim', () => {
  it('uses a cached native dimension without probing again', async () => {
    await addProvider(
      {
        ...provider,
        cachedModels: [{ id: 'embed-1', capabilities: { embedding: true, embeddingDim: 768 } }],
      },
      ctx(),
    )
    const runTest = vi.fn<RunEmbedderProbe>()

    await expect(ensureProviderEmbeddingDim(EMBED_1, ctx(), runTest)).resolves.toEqual({
      ok: true,
      dim: 768,
      ms: 0,
    })
    expect(runTest).not.toHaveBeenCalled()
  })

  it('probes once for two concurrent calls on one model', async () => {
    await addProvider(provider, ctx())
    const { runTest, release } = heldProbe()

    const first = ensureProviderEmbeddingDim(EMBED_1, ctx(), runTest)
    const second = ensureProviderEmbeddingDim(EMBED_1, ctx(), runTest)
    release()

    await expect(Promise.all([first, second])).resolves.toEqual([
      { ok: true, dim: 1536, ms: 1 },
      { ok: true, dim: 1536, ms: 1 },
    ])
    expect(runTest).toHaveBeenCalledTimes(1)
  })

  it('does not join a pending probe once the endpoint changed', async () => {
    await addProvider(provider, ctx())
    const { runTest, release } = heldProbe()

    const first = ensureProviderEmbeddingDim(EMBED_1, ctx(), runTest)
    await storeProviders([{ ...provider, endpoint: 'http://moved.test/v1' }], { rehydrate: true })
    const second = ensureProviderEmbeddingDim(EMBED_1, ctx(), runTest)
    release()

    await expect(Promise.all([first, second])).resolves.toEqual([
      { ok: false, kind: 'endpoint-changed', message: 'The provider changed while probing' },
      { ok: true, dim: 1536, ms: 1 },
    ])
    expect(runTest).toHaveBeenCalledTimes(2)
    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
    ])
  })

  it('joins a pending probe when the endpoint only gained a trailing slash', async () => {
    await addProvider({ ...provider, endpoint: 'http://x/v1' }, ctx())
    const { runTest, release } = heldProbe()

    const first = ensureProviderEmbeddingDim(EMBED_1, ctx(), runTest)
    await storeProviders([{ ...provider, endpoint: 'http://x/v1/' }], { rehydrate: true })
    const second = ensureProviderEmbeddingDim(EMBED_1, ctx(), runTest)
    release()

    await expect(Promise.all([first, second])).resolves.toEqual([
      { ok: true, dim: 1536, ms: 1 },
      { ok: true, dim: 1536, ms: 1 },
    ])
    expect(runTest).toHaveBeenCalledTimes(1)
  })

  it('keeps apart two provider and model pairs whose ids hold a colon', async () => {
    await addProvider({ ...provider, id: 'p', cachedModels: [] }, ctx())
    await addProvider({ ...provider, id: 'p:a', cachedModels: [] }, ctx())
    const { runTest, release } = heldProbe()

    const first = ensureProviderEmbeddingDim({ providerId: 'p', modelId: 'a:b' }, ctx(), runTest)
    const second = ensureProviderEmbeddingDim({ providerId: 'p:a', modelId: 'b' }, ctx(), runTest)
    release()

    await expect(Promise.all([first, second])).resolves.toEqual([
      { ok: true, dim: 1536, ms: 1 },
      { ok: true, dim: 1536, ms: 1 },
    ])
    expect(runTest).toHaveBeenCalledTimes(2)
  })
})
