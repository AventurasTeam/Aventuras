import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type ProviderInstance,
  type StorySettings,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
} from '@/lib/diagnostics'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import {
  commitProviderEmbedderDefault,
  ensureProviderEmbeddingDim,
  probeEmbeddingDimAtRunTime,
  probeEmbeddingDimForProvider,
  probeProviderEmbeddingDim,
  setDefaultEffectiveDim,
  setEmbedderDefaults,
  setEmbedderDefaultsOps,
  type EmbedderDefaultsInput,
  type RunEmbedderProbe,
} from './embedder'
import { AppSettingsStaleStoreError, AppSettingsStaleViewError } from './errors'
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

  it('takes a local default naming no provider, and a provider default naming both ids', () => {
    expectTypeOf<{
      backend: 'local'
      modelId: null
      providerId: null
    }>().toExtend<EmbedderDefaultsInput>()
    expectTypeOf<{
      backend: 'local'
      modelId: string
      providerId: string
    }>().not.toExtend<EmbedderDefaultsInput>()
    expectTypeOf<{
      backend: 'provider'
      modelId: string
      providerId: null
    }>().not.toExtend<EmbedderDefaultsInput>()
    expectTypeOf<{
      backend: 'provider'
      modelId: null
      providerId: string
    }>().not.toExtend<EmbedderDefaultsInput>()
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
      undefined,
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
      // Outside a run: no action id to stamp on the probe's call.
      undefined,
    )
    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
    ])
  })

  it('fails as provider-removed without probing a provider the store does not hold', async () => {
    const runTest = vi.fn<RunEmbedderProbe>()

    await expect(
      probeProviderEmbeddingDim({ providerId: 'prov-missing', modelId: 'embed-1' }, ctx(), runTest),
    ).resolves.toEqual({
      ok: false,
      kind: 'provider-removed',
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
    'fails as provider-removed, never rejecting, when the provider is removed %s while it probes',
    async (_label, rehydrate) => {
      await addProvider(provider, ctx())
      const runTest = vi.fn<RunEmbedderProbe>(async () => {
        await storeProviders([], { rehydrate })
        return { ok: true, dim: 1536, ms: 12 }
      })

      await expect(probeProviderEmbeddingDim(EMBED_1, ctx(), runTest)).resolves.toEqual({
        ok: false,
        kind: 'provider-removed',
        message: 'The provider was removed while probing',
      })

      expect(await storedProviders()).toEqual([])
    },
  )

  it('rejects with AppSettingsStaleStoreError, the dimension in the row, when the store re-read fails (C2)', async () => {
    await addProvider(provider, ctx())
    // The re-read fails while the providers column still lands: the schema rejects this density.
    await db.run(sql`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    await expect(probeProviderEmbeddingDim(EMBED_1, ctx(), runTest)).rejects.toBeInstanceOf(
      AppSettingsStaleStoreError,
    )

    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
    ])
  })

  it('reports the endpoint changed, storing nothing, when a failed read-back and re-read leave no dimension at the probed endpoint', async () => {
    await addProvider(provider, ctx())
    let failNextSelect = false
    const flaky = new Proxy(db, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver)
        if (prop === 'select' && failNextSelect) {
          failNextSelect = false
          return () => {
            throw new Error('read-back failed')
          }
        }
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const movedBeforeTheWrite: typeof runInTransaction = async (ops) => {
      // The endpoint moves in SQL before the record's statement, which then matches nothing.
      await db.run(
        sql`UPDATE app_settings SET providers = json_set(providers, '$[0].endpoint', 'http://moved.test/v1')`,
      )
      await db.run(sql`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
      failNextSelect = true
      await runInTransaction(ops)
    }
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    await expect(
      probeProviderEmbeddingDim(
        EMBED_1,
        { db: flaky, runInTransaction: movedBeforeTheWrite },
        runTest,
      ),
    ).resolves.toEqual({
      ok: false,
      kind: 'endpoint-changed',
      message: 'The provider changed while probing',
    })

    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true } },
    ])
  })

  it('reports the endpoint changed, not stale, when the confirming read of a stale record also fails', async () => {
    await addProvider(provider, ctx())
    let failSelects = false
    const unreadable = new Proxy(db, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver)
        if (prop === 'select' && failSelects) {
          return () => {
            throw new Error('row unreadable')
          }
        }
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const unreadableAfterTheWrite: typeof runInTransaction = async (ops) => {
      await runInTransaction(ops)
      await db.run(sql`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
      failSelects = true
    }
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    await expect(
      probeProviderEmbeddingDim(
        EMBED_1,
        { db: unreadable, runInTransaction: unreadableAfterTheWrite },
        runTest,
      ),
    ).resolves.toEqual({
      ok: false,
      kind: 'endpoint-changed',
      message: 'The provider changed while probing',
    })
  })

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

  it('leaves no timer pending once the probe settles', async () => {
    await addProvider(provider, ctx())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    await expect(probeProviderEmbeddingDim(EMBED_1, ctx(), runTest)).resolves.toEqual({
      ok: true,
      dim: 1536,
      ms: 12,
    })

    expect(vi.getTimerCount()).toBe(0)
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

const LOCAL_MODEL = 'Xenova/all-MiniLM-L6-v2'
const OTHER_LOCAL = 'Xenova/bge-small-en-v1.5'

type StoredDefaults = {
  modelId: string | null
  providerId: string | null
  defaults: Partial<StorySettings>
}

async function storeDefaults(stored: StoredDefaults): Promise<void> {
  await db
    .update(appSettings)
    .set({
      embeddingModelId: stored.modelId,
      embeddingProviderId: stored.providerId,
      defaultStorySettings: stored.defaults,
    })
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
}

async function storedDefaults(): Promise<StoredDefaults> {
  const [row] = await db
    .select({
      modelId: appSettings.embeddingModelId,
      providerId: appSettings.embeddingProviderId,
      defaults: appSettings.defaultStorySettings,
    })
    .from(appSettings)
  return row
}

const PROVIDER_DEFAULT_AT_512: StoredDefaults = {
  modelId: 'embed-1',
  providerId: 'prov-1',
  defaults: { embeddingBackend: 'provider', effectiveDim: 512 },
}

describe('setEmbedderDefaultsOps, its statement run on its own', () => {
  it.each<[string, StoredDefaults, EmbedderDefaultsInput, StoredDefaults]>([
    [
      'another model id removes the default effective dim',
      PROVIDER_DEFAULT_AT_512,
      { backend: 'provider', providerId: 'prov-1', modelId: 'embed-2' },
      { modelId: 'embed-2', providerId: 'prov-1', defaults: { embeddingBackend: 'provider' } },
    ],
    [
      'another provider id removes it',
      PROVIDER_DEFAULT_AT_512,
      { backend: 'provider', providerId: 'prov-2', modelId: 'embed-1' },
      { modelId: 'embed-1', providerId: 'prov-2', defaults: { embeddingBackend: 'provider' } },
    ],
    [
      'a switch to the local backend naming no provider removes it, and stores no provider id',
      PROVIDER_DEFAULT_AT_512,
      { backend: 'local', modelId: LOCAL_MODEL },
      { modelId: LOCAL_MODEL, providerId: null, defaults: { embeddingBackend: 'local' } },
    ],
    [
      'the same backend, provider and model keep it',
      PROVIDER_DEFAULT_AT_512,
      { backend: 'provider', providerId: 'prov-1', modelId: 'embed-1' },
      PROVIDER_DEFAULT_AT_512,
    ],
    [
      'a provider id where none was stored removes it',
      {
        modelId: 'embed-1',
        providerId: null,
        defaults: { embeddingBackend: 'provider', effectiveDim: 512 },
      },
      { backend: 'provider', providerId: 'prov-1', modelId: 'embed-1' },
      { modelId: 'embed-1', providerId: 'prov-1', defaults: { embeddingBackend: 'provider' } },
    ],
    [
      'an absent stored backend reads as local, so the same local model keeps it',
      { modelId: LOCAL_MODEL, providerId: null, defaults: { effectiveDim: 512 } },
      { backend: 'local', providerId: null, modelId: LOCAL_MODEL },
      {
        modelId: LOCAL_MODEL,
        providerId: null,
        defaults: { embeddingBackend: 'local', effectiveDim: 512 },
      },
    ],
    [
      'a model named where the stored local default had none removes it',
      {
        modelId: null,
        providerId: null,
        defaults: { embeddingBackend: 'local', effectiveDim: 512 },
      },
      { backend: 'local', providerId: null, modelId: LOCAL_MODEL },
      { modelId: LOCAL_MODEL, providerId: null, defaults: { embeddingBackend: 'local' } },
    ],
    [
      'a stored provider backend switched to local alone removes it',
      {
        modelId: 'embed-1',
        providerId: null,
        defaults: { embeddingBackend: 'provider', effectiveDim: 512 },
      },
      { backend: 'local', providerId: null, modelId: 'embed-1' },
      { modelId: 'embed-1', providerId: null, defaults: { embeddingBackend: 'local' } },
    ],
  ])('%s', async (_label, stored, input, expected) => {
    await storeDefaults(stored)

    await runInTransaction(setEmbedderDefaultsOps(input, db))

    expect(await storedDefaults()).toEqual(expected)
  })
})

describe('setEmbedderDefaults over a stored default effective dim', () => {
  it.each<[string, EmbedderDefaultsInput, number | undefined]>([
    [
      'another model id removes it',
      { backend: 'provider', providerId: 'prov-1', modelId: 'embed-2' },
      undefined,
    ],
    [
      'a switch to the local backend removes it',
      { backend: 'local', providerId: null, modelId: LOCAL_MODEL },
      undefined,
    ],
    [
      'the same backend, provider and model keep it',
      { backend: 'provider', providerId: 'prov-1', modelId: 'embed-1' },
      512,
    ],
  ])('%s, and the store re-reads the row', async (_label, input, effectiveDim) => {
    await storeDefaults(PROVIDER_DEFAULT_AT_512)

    await setEmbedderDefaults(input, ctx())

    expect((await storedDefaults()).defaults.effectiveDim).toBe(effectiveDim)
    expect(appSettingsStore.getAppSettings().defaultStorySettings.effectiveDim).toBe(effectiveDim)
    expect(appSettingsStore.getAppSettings().embeddingModelId).toBe(input.modelId)
  })

  it('throws AppSettingsStaleStoreError when the store cannot re-read the row it wrote', async () => {
    // A provider the schema rejects: the write lands, the re-read fails.
    await storeProviders([{ id: 'broken' } as unknown as ProviderInstance], { rehydrate: false })

    await expect(
      setEmbedderDefaults({ backend: 'local', providerId: null, modelId: LOCAL_MODEL }, ctx()),
    ).rejects.toBeInstanceOf(AppSettingsStaleStoreError)
    expect((await storedDefaults()).modelId).toBe(LOCAL_MODEL)
  })
})

describe('setDefaultEffectiveDim', () => {
  const SHOWN: EmbedderDefaultsInput = {
    backend: 'provider',
    providerId: 'prov-1',
    modelId: 'embed-1',
  }

  beforeEach(async () => {
    await storeDefaults({
      modelId: 'embed-1',
      providerId: 'prov-1',
      defaults: { embeddingBackend: 'provider' },
    })
    await rehydrateAppSettings(db)
  })

  it('stores a dimension for the default shown, and the store re-reads it', async () => {
    await setDefaultEffectiveDim(512, SHOWN, ctx())

    expect((await storedDefaults()).defaults.effectiveDim).toBe(512)
    expect(appSettingsStore.getAppSettings().defaultStorySettings.effectiveDim).toBe(512)
  })

  it('removes the key on null, leaving no null value behind', async () => {
    await setDefaultEffectiveDim(512, SHOWN, ctx())

    await setDefaultEffectiveDim(null, SHOWN, ctx())

    const { defaults } = await storedDefaults()
    expect(defaults).not.toHaveProperty('effectiveDim')
    expect(appSettingsStore.getAppSettings().defaultStorySettings).not.toHaveProperty(
      'effectiveDim',
    )
  })

  it('stores a dimension for a local default shown when the row stores no backend, read as local', async () => {
    await storeDefaults({ modelId: LOCAL_MODEL, providerId: null, defaults: {} })
    await rehydrateAppSettings(db)

    await setDefaultEffectiveDim(384, { backend: 'local', modelId: LOCAL_MODEL }, ctx())

    expect((await storedDefaults()).defaults.effectiveDim).toBe(384)
  })

  it.each<[string, StoredDefaults]>([
    [
      'another model id',
      {
        modelId: 'embed-2',
        providerId: 'prov-1',
        defaults: { embeddingBackend: 'provider', effectiveDim: 1024 },
      },
    ],
    [
      'another provider id',
      {
        modelId: 'embed-1',
        providerId: 'prov-2',
        defaults: { embeddingBackend: 'provider', effectiveDim: 1024 },
      },
    ],
    [
      'the local backend, its ids alike',
      {
        modelId: 'embed-1',
        providerId: 'prov-1',
        defaults: { embeddingBackend: 'local', effectiveDim: 1024 },
      },
    ],
  ])(
    'refuses with nothing written when the row’s default differs from the one shown: %s',
    async (_, row) => {
      // The row moves under a store that still shows SHOWN.
      await storeDefaults(row)

      await expect(setDefaultEffectiveDim(256, SHOWN, ctx())).rejects.toBeInstanceOf(
        AppSettingsStaleViewError,
      )

      expect(await storedDefaults()).toEqual(row)
    },
  )

  it('re-reads the store on a refusal, so it shows the stored default', async () => {
    await storeDefaults({
      modelId: 'embed-2',
      providerId: 'prov-1',
      defaults: { embeddingBackend: 'provider' },
    })

    await expect(setDefaultEffectiveDim(256, SHOWN, ctx())).rejects.toMatchObject({
      name: 'AppSettingsStaleViewError',
      storeReloaded: true,
    })

    expect(appSettingsStore.getAppSettings().embeddingModelId).toBe('embed-2')
  })

  it('refuses an edit made from a stale copy that still shows the old default, writing nothing', async () => {
    // A switch to embed-2 landed, but the store couldn't re-read it and still shows embed-1.
    await storeDefaults({
      modelId: 'embed-2',
      providerId: 'prov-1',
      defaults: { embeddingBackend: 'provider' },
    })
    await db.run(sql`UPDATE app_settings SET appearance = json('{"density":"x"}')`)

    await expect(setDefaultEffectiveDim(256, SHOWN, ctx())).rejects.toMatchObject({
      name: 'AppSettingsStaleViewError',
      storeReloaded: false,
    })

    expect((await storedDefaults()).defaults).not.toHaveProperty('effectiveDim')
    expect(appSettingsStore.getAppSettings().embeddingModelId).toBe('embed-1')
  })

  it.each([0, -1, 1.5, Number.NaN, 9007199254740992])(
    'rejects %s before writing anything',
    async (dim) => {
      await expect(setDefaultEffectiveDim(dim, SHOWN, ctx())).rejects.toThrow(
        `Invalid effective dimension: ${dim}`,
      )
      expect((await storedDefaults()).defaults).not.toHaveProperty('effectiveDim')
    },
  )
})

describe('commitProviderEmbedderDefault (probe, then commit)', () => {
  async function storedPointers() {
    const { modelId, providerId, defaults } = await storedDefaults()
    return { modelId, providerId, backend: defaults.embeddingBackend }
  }

  beforeEach(async () => {
    await addProvider(provider, ctx())
    await setEmbedderDefaults({ backend: 'local', modelId: LOCAL_MODEL, providerId: null }, ctx())
  })

  it('leaves the stored default as it was when the probe fails', async () => {
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({
      ok: false,
      kind: 'call',
      message: 'HTTP 500',
    }))

    await expect(commitProviderEmbedderDefault(EMBED_1, ctx(), runTest)).resolves.toEqual({
      ok: false,
      kind: 'call',
      message: 'HTTP 500',
    })

    expect(await storedPointers()).toEqual({
      modelId: LOCAL_MODEL,
      providerId: null,
      backend: 'local',
    })
  })

  it('leaves the stored default as it was when the record finds the provider changed', async () => {
    const runTest = vi.fn<RunEmbedderProbe>(async () => {
      await storeProviders([{ ...provider, endpoint: 'http://moved.test/v1' }], { rehydrate: true })
      return { ok: true, dim: 1536, ms: 12 }
    })

    await expect(commitProviderEmbedderDefault(EMBED_1, ctx(), runTest)).resolves.toEqual({
      ok: false,
      kind: 'endpoint-changed',
      message: 'The provider changed while probing',
    })

    expect(await storedPointers()).toEqual({
      modelId: LOCAL_MODEL,
      providerId: null,
      backend: 'local',
    })
  })

  it('commits the pick and its dimension when the probe succeeds', async () => {
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    await expect(commitProviderEmbedderDefault(EMBED_1, ctx(), runTest)).resolves.toEqual({
      ok: true,
      dim: 1536,
      ms: 12,
    })

    expect(await storedPointers()).toEqual({
      modelId: 'embed-1',
      providerId: 'prov-1',
      backend: 'provider',
    })
    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
    ])
    expect(appSettingsStore.getAppSettings().embeddingModelId).toBe('embed-1')
  })

  it('rejects with the record’s own error, writing nothing, when the dimension record fails', async () => {
    const diskError = new Error('disk I/O error')
    const failing: typeof runInTransaction = async () => {
      throw diskError
    }
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    await expect(
      commitProviderEmbedderDefault(EMBED_1, { db, runInTransaction: failing }, runTest),
    ).rejects.toBe(diskError)

    expect(await storedPointers()).toEqual({
      modelId: LOCAL_MODEL,
      providerId: null,
      backend: 'local',
    })
    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true } },
    ])
  })

  describe('when the dimension record cannot re-read the store (C2)', () => {
    const MOVED = 'http://moved.test/v1'
    const breakStoreReads = () =>
      db.run(sql`UPDATE app_settings SET appearance = json('{"density":"x"}')`)

    /**
     * The first write (the dimension's record) is followed by a failing re-read; with `mendTo`,
     * the second write (the default's commit) finds the row readable again.
     */
    function staleAfterTheRecord(mendTo?: typeof appSettings.$inferSelect.appearance) {
      let writes = 0
      const run: typeof runInTransaction = async (ops) => {
        writes += 1
        if (writes === 2 && mendTo !== undefined) {
          await db.update(appSettings).set({ appearance: mendTo })
        }
        await runInTransaction(ops)
        if (writes === 1) await breakStoreReads()
      }
      return run
    }

    const probed = () => vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    it('moves the default and resolves ok when the row holds the dimension and the store re-reads', async () => {
      const [{ appearance }] = await db
        .select({ appearance: appSettings.appearance })
        .from(appSettings)

      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db, runInTransaction: staleAfterTheRecord(appearance) },
          probed(),
        ),
      ).resolves.toEqual({ ok: true, dim: 1536, ms: 0 })

      expect(await storedPointers()).toEqual({
        modelId: 'embed-1',
        providerId: 'prov-1',
        backend: 'provider',
      })
      expect(appSettingsStore.getAppSettings().embeddingModelId).toBe('embed-1')
      expect(
        appSettingsStore.getAppSettings().providers[0].cachedModels?.[0].capabilities?.embeddingDim,
      ).toBe(1536)
    })

    it('writes nothing and reports the endpoint changed when the row does not hold the dimension', async () => {
      let failNextSelect = false
      const flaky = new Proxy(db, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver)
          if (prop === 'select' && failNextSelect) {
            failNextSelect = false
            return () => {
              throw new Error('read-back failed')
            }
          }
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
      let writes = 0
      const moved: typeof runInTransaction = async (ops) => {
        writes += 1
        if (writes === 1) {
          // The endpoint moves in SQL before the record's statement, which then matches nothing.
          await db.run(
            sql`UPDATE app_settings SET providers = json_set(providers, '$[0].endpoint', ${MOVED})`,
          )
          await breakStoreReads()
          failNextSelect = true
        }
        await runInTransaction(ops)
      }

      await expect(
        commitProviderEmbedderDefault(EMBED_1, { db: flaky, runInTransaction: moved }, probed()),
      ).resolves.toEqual({
        ok: false,
        kind: 'endpoint-changed',
        message: 'The provider changed while probing',
      })

      expect(await storedPointers()).toEqual({
        modelId: LOCAL_MODEL,
        providerId: null,
        backend: 'local',
      })
      expect((await storedProviders())[0].cachedModels).toEqual([
        { id: 'embed-1', capabilities: { embedding: true } },
      ])
    })

    it('writes nothing when the endpoint moves after the record landed and the read-back fails', async () => {
      let failNextSelect = false
      const flaky = new Proxy(db, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver)
          if (prop === 'select' && failNextSelect) {
            failNextSelect = false
            return () => {
              throw new Error('read-back failed')
            }
          }
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
      let writes = 0
      const movedAfter: typeof runInTransaction = async (ops) => {
        writes += 1
        await runInTransaction(ops)
        if (writes === 1) {
          // The dimension is in the row, but under the endpoint that has since moved.
          await db.run(
            sql`UPDATE app_settings SET providers = json_set(providers, '$[0].endpoint', ${MOVED})`,
          )
          await breakStoreReads()
          failNextSelect = true
        }
      }

      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db: flaky, runInTransaction: movedAfter },
          probed(),
        ),
      ).resolves.toEqual({
        ok: false,
        kind: 'endpoint-changed',
        message: 'The provider changed while probing',
      })

      expect(await storedPointers()).toEqual({
        modelId: LOCAL_MODEL,
        providerId: null,
        backend: 'local',
      })
      expect((await storedProviders())[0].cachedModels).toEqual([
        { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
      ])
    })

    it('writes nothing and reports the endpoint changed when the endpoint moves between the row confirming the dimension and the commit', async () => {
      const [{ appearance }] = await db
        .select({ appearance: appSettings.appearance })
        .from(appSettings)
      let writes = 0
      const movedBeforeTheCommit: typeof runInTransaction = async (ops) => {
        writes += 1
        if (writes === 2) {
          await db.update(appSettings).set({ appearance })
          await db.run(
            sql`UPDATE app_settings SET providers = json_set(providers, '$[0].endpoint', ${MOVED})`,
          )
        }
        await runInTransaction(ops)
        if (writes === 1) await breakStoreReads()
      }

      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db, runInTransaction: movedBeforeTheCommit },
          probed(),
        ),
      ).resolves.toEqual({
        ok: false,
        kind: 'endpoint-changed',
        message: 'The provider changed while probing',
      })

      // The second write is the commit's own batch, which its guard rolled back whole.
      expect(writes).toBe(2)
      expect(await storedPointers()).toEqual({
        modelId: LOCAL_MODEL,
        providerId: null,
        backend: 'local',
      })
      const [stored] = await storedProviders()
      expect(stored.endpoint).toBe(MOVED)
      expect(stored.cachedModels).toEqual([
        { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
      ])
    })

    // app-settings.md → Memory: the commit refuses once the dimension it probed has moved.
    it('writes nothing and reports the endpoint changed when another probe replaces the dimension before the commit', async () => {
      const [{ appearance }] = await db
        .select({ appearance: appSettings.appearance })
        .from(appSettings)
      let writes = 0
      const replacedBeforeTheCommit: typeof runInTransaction = async (ops) => {
        writes += 1
        if (writes === 2) {
          await db.update(appSettings).set({ appearance })
          await db.run(
            sql`UPDATE app_settings SET providers = json_set(providers, '$[0].cachedModels[0].capabilities.embeddingDim', 768)`,
          )
        }
        await runInTransaction(ops)
        if (writes === 1) await breakStoreReads()
      }

      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db, runInTransaction: replacedBeforeTheCommit },
          probed(),
        ),
      ).resolves.toEqual({
        ok: false,
        kind: 'endpoint-changed',
        message: 'The provider changed while probing',
      })

      expect(writes).toBe(2)
      expect(await storedPointers()).toEqual({
        modelId: LOCAL_MODEL,
        providerId: null,
        backend: 'local',
      })
      expect((await storedProviders())[0].cachedModels).toEqual([
        { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 768 } },
      ])
    })

    it('writes nothing and reports the provider removed when it goes between the row confirming the dimension and the commit', async () => {
      const [{ appearance }] = await db
        .select({ appearance: appSettings.appearance })
        .from(appSettings)
      let writes = 0
      const removedBeforeTheCommit: typeof runInTransaction = async (ops) => {
        writes += 1
        if (writes === 2) {
          await db.update(appSettings).set({ appearance })
          await db.run(sql`UPDATE app_settings SET providers = json('[]')`)
        }
        await runInTransaction(ops)
        if (writes === 1) await breakStoreReads()
      }

      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db, runInTransaction: removedBeforeTheCommit },
          probed(),
        ),
      ).resolves.toEqual({
        ok: false,
        kind: 'provider-removed',
        message: 'The provider was removed while probing',
      })

      expect(writes).toBe(2)
      expect(await storedPointers()).toEqual({
        modelId: LOCAL_MODEL,
        providerId: null,
        backend: 'local',
      })
      expect(await storedProviders()).toEqual([])
    })

    it.each(['before', 'after'] as const)(
      'moves the default when the endpoint gained a trailing slash %s the dimension record',
      async (when) => {
        const [{ appearance }] = await db
          .select({ appearance: appSettings.appearance })
          .from(appSettings)
        await storeProviders([{ ...provider, endpoint: 'http://x/v1' }], { rehydrate: true })
        const respelled = vi.fn<RunEmbedderProbe>(async () => {
          if (when === 'before') {
            await storeProviders([{ ...provider, endpoint: 'http://x/v1/' }], { rehydrate: true })
          }
          return { ok: true, dim: 1536, ms: 12 }
        })
        let failNextSelect = false
        const flaky = new Proxy(db, {
          get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver)
            if (prop === 'select' && failNextSelect) {
              failNextSelect = false
              return () => {
                throw new Error('read-back failed')
              }
            }
            return typeof value === 'function' ? value.bind(target) : value
          },
        })
        let writes = 0
        const mendedOnTheCommit: typeof runInTransaction = async (ops) => {
          writes += 1
          if (writes === 2) await db.update(appSettings).set({ appearance })
          await runInTransaction(ops)
          if (writes === 1) {
            if (when === 'after') {
              // The dimension is in the row under the old spelling; the store never hears of this.
              await db.run(
                sql`UPDATE app_settings SET providers = json_set(providers, '$[0].endpoint', 'http://x/v1/')`,
              )
            }
            await breakStoreReads()
            failNextSelect = true
          }
        }

        await expect(
          commitProviderEmbedderDefault(
            EMBED_1,
            { db: flaky, runInTransaction: mendedOnTheCommit },
            respelled,
          ),
        ).resolves.toEqual({ ok: true, dim: 1536, ms: 0 })

        expect(await storedPointers()).toEqual({
          modelId: 'embed-1',
          providerId: 'prov-1',
          backend: 'provider',
        })
      },
    )

    it('rejects stale with the default written when the commit’s own re-read fails too', async () => {
      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db, runInTransaction: staleAfterTheRecord() },
          probed(),
        ),
      ).rejects.toBeInstanceOf(AppSettingsStaleStoreError)

      expect(await storedPointers()).toEqual({
        modelId: 'embed-1',
        providerId: 'prov-1',
        backend: 'provider',
      })
      expect((await storedProviders())[0].cachedModels).toEqual([
        { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
      ])
    })

    it('writes nothing and reports the pick superseded when a newer default write began while it probed', async () => {
      const newer = vi.fn<RunEmbedderProbe>(async () => {
        await setEmbedderDefaults(
          { backend: 'local', modelId: OTHER_LOCAL, providerId: null },
          ctx(),
        )
        return { ok: true, dim: 1536, ms: 12 }
      })
      const [{ appearance }] = await db
        .select({ appearance: appSettings.appearance })
        .from(appSettings)
      let writes = 0
      const stale = staleAfterTheRecord(appearance)
      const counted: typeof runInTransaction = async (ops) => {
        writes += 1
        await stale(ops)
      }

      await expect(
        commitProviderEmbedderDefault(EMBED_1, { db, runInTransaction: counted }, newer),
      ).resolves.toEqual({ ok: false, kind: 'superseded' })

      expect(writes).toBe(1)
      expect(await storedPointers()).toEqual({
        modelId: OTHER_LOCAL,
        providerId: null,
        backend: 'local',
      })
      expect((await storedProviders())[0].cachedModels).toEqual([
        { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
      ])
    })
  })

  describe('when a newer default write begins while the pick probes (the latest pick wins)', () => {
    const EMBED_2 = { providerId: 'prov-1', modelId: 'embed-2' }
    const EMBED_3 = { providerId: 'prov-1', modelId: 'embed-3' }

    beforeEach(async () => {
      await storeProviders(
        [
          {
            ...provider,
            cachedModels: [
              { id: 'embed-1', capabilities: { embedding: true } },
              { id: 'embed-2', capabilities: { embedding: true, embeddingDim: 768 } },
              { id: 'embed-3', capabilities: { embedding: true } },
            ],
          },
        ],
        { rehydrate: true },
      )
    })

    const storedDims = async () =>
      Object.fromEntries(
        ((await storedProviders())[0].cachedModels ?? []).map((model) => [
          model.id,
          model.capabilities?.embeddingDim,
        ]),
      )

    it('keeps a cached provider pick made while an earlier pick probed, storing the earlier pick’s dimension', async () => {
      const held = heldProbe(1536)
      const late = commitProviderEmbedderDefault(EMBED_1, ctx(), held.runTest)
      await vi.waitFor(() => expect(held.runTest).toHaveBeenCalled())

      await expect(commitProviderEmbedderDefault(EMBED_2, ctx(), vi.fn())).resolves.toEqual({
        ok: true,
        dim: 768,
        ms: 0,
      })
      held.release()

      await expect(late).resolves.toEqual({ ok: false, kind: 'superseded' })
      expect(await storedPointers()).toEqual({
        modelId: 'embed-2',
        providerId: 'prov-1',
        backend: 'provider',
      })
      expect(await storedDims()).toEqual({ 'embed-1': 1536, 'embed-2': 768, 'embed-3': undefined })
      expect(appSettingsStore.getAppSettings().embeddingModelId).toBe('embed-2')
    })

    it('keeps a local pick made while a provider pick probed, storing the provider pick’s dimension', async () => {
      const held = heldProbe(1536)
      const late = commitProviderEmbedderDefault(EMBED_1, ctx(), held.runTest)
      await vi.waitFor(() => expect(held.runTest).toHaveBeenCalled())

      await setEmbedderDefaults({ backend: 'local', modelId: OTHER_LOCAL, providerId: null }, ctx())
      held.release()

      await expect(late).resolves.toEqual({ ok: false, kind: 'superseded' })
      expect(await storedPointers()).toEqual({
        modelId: OTHER_LOCAL,
        providerId: null,
        backend: 'local',
      })
      expect(await storedDims()).toEqual({ 'embed-1': 1536, 'embed-2': 768, 'embed-3': undefined })
    })

    it('commits the later of two probing picks whichever finishes first', async () => {
      const first = heldProbe(1536)
      const second = heldProbe(1024)
      const earlier = commitProviderEmbedderDefault(EMBED_1, ctx(), first.runTest)
      await vi.waitFor(() => expect(first.runTest).toHaveBeenCalled())
      const later = commitProviderEmbedderDefault(EMBED_3, ctx(), second.runTest)
      await vi.waitFor(() => expect(second.runTest).toHaveBeenCalled())

      first.release()
      await expect(earlier).resolves.toEqual({ ok: false, kind: 'superseded' })
      second.release()
      await expect(later).resolves.toEqual({ ok: true, dim: 1024, ms: 1 })

      expect(await storedPointers()).toEqual({
        modelId: 'embed-3',
        providerId: 'prov-1',
        backend: 'provider',
      })
      expect(await storedDims()).toEqual({ 'embed-1': 1536, 'embed-2': 768, 'embed-3': 1024 })
    })

    it('commits each pick when one finishes before the next begins', async () => {
      const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

      await expect(commitProviderEmbedderDefault(EMBED_1, ctx(), runTest)).resolves.toEqual({
        ok: true,
        dim: 1536,
        ms: 12,
      })
      expect((await storedPointers()).modelId).toBe('embed-1')
      await expect(commitProviderEmbedderDefault(EMBED_2, ctx(), runTest)).resolves.toEqual({
        ok: true,
        dim: 768,
        ms: 0,
      })

      expect(await storedPointers()).toEqual({
        modelId: 'embed-2',
        providerId: 'prov-1',
        backend: 'provider',
      })
    })
  })

  it('commits a model whose dimension is already stored, without probing', async () => {
    await storeProviders(
      [
        {
          ...provider,
          cachedModels: [{ id: 'embed-1', capabilities: { embedding: true, embeddingDim: 768 } }],
        },
      ],
      { rehydrate: true },
    )
    const runTest = vi.fn<RunEmbedderProbe>()

    await expect(commitProviderEmbedderDefault(EMBED_1, ctx(), runTest)).resolves.toEqual({
      ok: true,
      dim: 768,
      ms: 0,
    })

    expect(runTest).not.toHaveBeenCalled()
    expect(await storedPointers()).toEqual({
      modelId: 'embed-1',
      providerId: 'prov-1',
      backend: 'provider',
    })
  })

  describe('when the provider changes between the dimension and the default’s write', () => {
    const LOCAL_AT_384: StoredDefaults = {
      modelId: LOCAL_MODEL,
      providerId: null,
      defaults: { embeddingBackend: 'local', effectiveDim: 384 },
    }
    const removeProvider = () => db.run(sql`UPDATE app_settings SET providers = json('[]')`)
    const moveEndpoint = () =>
      db.run(
        sql`UPDATE app_settings SET providers = json_set(providers, '$[0].endpoint', 'http://moved.test/v1')`,
      )

    /** Runs `change` in SQL just before the `nth` batch, the default's own on the cached path. */
    function changedBefore(change: () => Promise<unknown>, nth = 1) {
      let writes = 0
      const run: typeof runInTransaction = async (ops) => {
        writes += 1
        if (writes === nth) await change()
        await runInTransaction(ops)
      }
      return run
    }

    beforeEach(async () => {
      await storeProviders(
        [
          {
            ...provider,
            cachedModels: [{ id: 'embed-1', capabilities: { embedding: true, embeddingDim: 768 } }],
          },
        ],
        { rehydrate: true },
      )
      await storeDefaults(LOCAL_AT_384)
      await rehydrateAppSettings(db)
    })

    it('reports the provider removed and writes nothing when a delete lands before the write', async () => {
      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db, runInTransaction: changedBefore(removeProvider) },
          vi.fn(),
        ),
      ).resolves.toEqual({
        ok: false,
        kind: 'provider-removed',
        message: 'The provider was removed while probing',
      })

      expect(await storedDefaults()).toEqual({
        modelId: 'Xenova/all-MiniLM-L6-v2',
        providerId: null,
        defaults: { embeddingBackend: 'local', effectiveDim: 384 },
      })
      expect(await storedProviders()).toEqual([])
    })

    it('reports the provider removed when a delete lands after a probe’s record', async () => {
      await storeProviders([provider], { rehydrate: true })
      const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db, runInTransaction: changedBefore(removeProvider, 2) },
          runTest,
        ),
      ).resolves.toEqual({
        ok: false,
        kind: 'provider-removed',
        message: 'The provider was removed while probing',
      })

      expect(runTest).toHaveBeenCalledTimes(1)
      expect(await storedDefaults()).toEqual({
        modelId: 'Xenova/all-MiniLM-L6-v2',
        providerId: null,
        defaults: { embeddingBackend: 'local', effectiveDim: 384 },
      })
    })

    it('reports the endpoint changed and writes nothing when the endpoint moves before the write', async () => {
      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db, runInTransaction: changedBefore(moveEndpoint) },
          vi.fn(),
        ),
      ).resolves.toEqual({
        ok: false,
        kind: 'endpoint-changed',
        message: 'The provider changed while probing',
      })

      expect(await storedDefaults()).toEqual({
        modelId: 'Xenova/all-MiniLM-L6-v2',
        providerId: null,
        defaults: { embeddingBackend: 'local', effectiveDim: 384 },
      })
      expect((await storedProviders())[0].endpoint).toBe('http://moved.test/v1')
    })

    it('reports the endpoint changed and writes nothing when another probe replaced the dimension before the write', async () => {
      const replaceDimension = () =>
        db.run(
          sql`UPDATE app_settings SET providers = json_set(providers, '$[0].cachedModels[0].capabilities.embeddingDim', 1536)`,
        )

      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db, runInTransaction: changedBefore(replaceDimension) },
          vi.fn(),
        ),
      ).resolves.toEqual({
        ok: false,
        kind: 'endpoint-changed',
        message: 'The provider changed while probing',
      })

      expect(await storedDefaults()).toEqual({
        modelId: 'Xenova/all-MiniLM-L6-v2',
        providerId: null,
        defaults: { embeddingBackend: 'local', effectiveDim: 384 },
      })
      expect((await storedProviders())[0].cachedModels?.[0].capabilities?.embeddingDim).toBe(1536)
    })

    it('rejects with the batch’s own error, writing nothing, when the row still holds the dimension', async () => {
      const diskError = new Error('disk I/O error')
      const failing: typeof runInTransaction = async () => {
        throw diskError
      }

      await expect(
        commitProviderEmbedderDefault(EMBED_1, { db, runInTransaction: failing }, vi.fn()),
      ).rejects.toBe(diskError)

      expect(await storedDefaults()).toEqual({
        modelId: 'Xenova/all-MiniLM-L6-v2',
        providerId: null,
        defaults: { embeddingBackend: 'local', effectiveDim: 384 },
      })
    })

    it('rejects with the batch’s own error when the row can’t be read to tell why it failed', async () => {
      const diskError = new Error('disk I/O error')
      let batchFailed = false
      const unreadable = new Proxy(db, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver)
          if (prop === 'select' && batchFailed) {
            return () => {
              throw new Error('read failed')
            }
          }
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
      const failing: typeof runInTransaction = async () => {
        batchFailed = true
        throw diskError
      }

      await expect(
        commitProviderEmbedderDefault(
          EMBED_1,
          { db: unreadable, runInTransaction: failing },
          vi.fn(),
        ),
      ).rejects.toBe(diskError)
    })
  })
})

describe('probeEmbeddingDimAtRunTime (R17)', () => {
  const NATIVE_UNTRUNCATED = {
    backend: 'provider',
    providerId: 'prov-1',
    modelId: 'embed-1',
    dim: null,
    truncation: null,
  }

  beforeEach(async () => {
    await addProvider(provider, ctx())
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
  })
  afterEach(() => {
    __resetDiagnosticsGate()
    clearBuffers()
  })

  /** The run-time probe's record warns, as [level, kind, actionId, fields]. */
  const recordWarns = () =>
    getDiagnosticsSnapshot()
      .logEntries.filter((entry) => entry.kind.startsWith('embedder.run_probe_record_'))
      .map((entry) => [entry.level, entry.kind, entry.actionId, entry.fields])

  it('probes once under the run signal, stores the dimension and returns it', async () => {
    const stored = appSettingsStore.getAppSettings().providers[0]
    const signal = new AbortController().signal
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({ ok: true, dim: 1536, ms: 12 }))

    await expect(
      probeEmbeddingDimAtRunTime(
        { provider: stored, modelId: 'embed-1', signal, actionId: 'act_run' },
        ctx(),
        runTest,
      ),
    ).resolves.toEqual({ ok: true, dim: 1536, ms: 12 })

    expect(runTest).toHaveBeenCalledTimes(1)
    expect(runTest).toHaveBeenCalledWith(NATIVE_UNTRUNCATED, stored, signal, 'act_run')
    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 1536 } },
    ])
  })

  it('returns the probed dimension, stores none and logs the refusal when the endpoint moves meanwhile', async () => {
    const stored = appSettingsStore.getAppSettings().providers[0]
    const runTest = vi.fn<RunEmbedderProbe>(async () => {
      await storeProviders([{ ...provider, endpoint: 'http://moved.test/v1', cachedModels: [] }], {
        rehydrate: true,
      })
      return { ok: true, dim: 1536, ms: 12 }
    })

    await expect(
      probeEmbeddingDimAtRunTime(
        {
          provider: stored,
          modelId: 'embed-1',
          signal: new AbortController().signal,
          actionId: 'act_run',
        },
        ctx(),
        runTest,
      ),
    ).resolves.toEqual({ ok: true, dim: 1536, ms: 12 })

    expect((await storedProviders())[0].cachedModels).toEqual([])
    expect(recordWarns()).toEqual([
      [
        'warn',
        'embedder.run_probe_record_refused',
        'act_run',
        { providerId: 'prov-1', modelId: 'embed-1' },
      ],
    ])
  })

  it('returns the probed dimension, stores none and logs the failure when the provider is removed meanwhile', async () => {
    const stored = appSettingsStore.getAppSettings().providers[0]
    const runTest = vi.fn<RunEmbedderProbe>(async () => {
      await storeProviders([], { rehydrate: true })
      return { ok: true, dim: 1536, ms: 12 }
    })

    await expect(
      probeEmbeddingDimAtRunTime(
        {
          provider: stored,
          modelId: 'embed-1',
          signal: new AbortController().signal,
          actionId: 'act_run',
        },
        ctx(),
        runTest,
      ),
    ).resolves.toEqual({ ok: true, dim: 1536, ms: 12 })

    expect(await storedProviders()).toEqual([])
    expect(recordWarns()).toEqual([
      [
        'warn',
        'embedder.run_probe_record_failed',
        'act_run',
        {
          providerId: 'prov-1',
          modelId: 'embed-1',
          error: 'App settings no longer hold provider prov-1',
        },
      ],
    ])
  })

  it('returns a failed probe as it came and records nothing', async () => {
    const stored = appSettingsStore.getAppSettings().providers[0]
    const runTest = vi.fn<RunEmbedderProbe>(async () => ({
      ok: false,
      kind: 'call',
      message: 'HTTP 503',
    }))

    await expect(
      probeEmbeddingDimAtRunTime(
        {
          provider: stored,
          modelId: 'embed-1',
          signal: new AbortController().signal,
          actionId: 'act_run',
        },
        ctx(),
        runTest,
      ),
    ).resolves.toEqual({ ok: false, kind: 'call', message: 'HTTP 503' })

    expect((await storedProviders())[0].cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true } },
    ])
    expect(recordWarns()).toEqual([])
  })
})
