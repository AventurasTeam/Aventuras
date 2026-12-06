import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveModel } from '@/lib/ai'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { redactHeaderValue, __resetHttpCallKnownSecrets } from '@/lib/diagnostics'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import {
  addProvider,
  addProviderOps,
  quickWireModel,
  recordProviderEmbeddingDim,
  updateProvider,
} from './providers'

let db: Awaited<ReturnType<typeof createTestDb>>['db']
let runInTransaction: Awaited<ReturnType<typeof createTestDb>>['runInTransaction']

beforeEach(async () => {
  ;({ db, runInTransaction } = await createTestDb())
  await db.insert(appSettings).values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS })
  await rehydrateAppSettings(db)
})
afterEach(() => {
  resetAllStores()
  __resetHttpCallKnownSecrets()
})

const oaiProvider = {
  id: 'prov-1',
  type: 'openai-compatible' as const,
  displayName: 'Local',
  apiKey: 'k',
  endpoint: 'http://x/v1',
  favoriteModelIds: [],
}

describe('provider mutators', () => {
  it('addProvider persists and rehydrates the store', async () => {
    await addProvider(oaiProvider, { db, runInTransaction })
    const cfg = appSettingsStore.getAppSettings()
    expect(cfg.providers).toHaveLength(1)
    expect(cfg.providers[0].id).toBe('prov-1')
  })

  it('quickWireModel wires narrative + one agent profile + all six assignments', async () => {
    await addProvider(oaiProvider, { db, runInTransaction })
    await quickWireModel({ providerId: 'prov-1', modelId: 'm-1' }, { db, runInTransaction })

    const cfg = appSettingsStore.getAppSettings()
    expect(cfg.profiles.filter((p) => p.kind === 'narrative')).toHaveLength(1)
    expect(cfg.profiles.filter((p) => p.kind === 'agent')).toHaveLength(1)
    expect(Object.keys(cfg.assignments).sort()).toEqual(
      ['classifier', 'lore-mgmt', 'retrieval', 'suggestion', 'translation', 'wizard-assist'].sort(),
    )

    const config = {
      providers: cfg.providers,
      profiles: cfg.profiles,
      assignments: cfg.assignments,
    }
    expect(resolveModel('narrative', config)).toMatchObject({ ok: true, modelId: 'm-1' })
    expect(resolveModel('wizard-assist', config)).toMatchObject({ ok: true, modelId: 'm-1' })
  })

  it('keeps both dims when two models on one provider are recorded concurrently', async () => {
    await addProvider(oaiProvider, { db, runInTransaction })

    await Promise.all([
      recordProviderEmbeddingDim(
        { providerId: 'prov-1', modelId: 'm-a', embeddingDim: 1024, endpoint: 'http://x/v1' },
        { db, runInTransaction },
      ),
      recordProviderEmbeddingDim(
        { providerId: 'prov-1', modelId: 'm-b', embeddingDim: 512, endpoint: 'http://x/v1' },
        { db, runInTransaction },
      ),
    ])

    const cached = appSettingsStore.getAppSettings().providers[0].cachedModels ?? []
    expect(cached.find((m) => m.id === 'm-a')?.capabilities?.embeddingDim).toBe(1024)
    expect(cached.find((m) => m.id === 'm-b')?.capabilities?.embeddingDim).toBe(512)
  })

  it('keeps a concurrent updateProvider from another surface, not just sibling dims', async () => {
    await addProvider(oaiProvider, { db, runInTransaction })

    await Promise.all([
      recordProviderEmbeddingDim(
        { providerId: 'prov-1', modelId: 'm-a', embeddingDim: 1024, endpoint: 'http://x/v1' },
        { db, runInTransaction },
      ),
      updateProvider('prov-1', { set: { displayName: 'Renamed' } }, { db, runInTransaction }),
    ])

    const provider = appSettingsStore.getAppSettings().providers[0]
    expect(provider.displayName).toBe('Renamed')
    expect(provider.cachedModels?.find((m) => m.id === 'm-a')?.capabilities?.embeddingDim).toBe(
      1024,
    )
  })

  it('registers the configured provider key for httpCallSink redaction', async () => {
    await addProvider({ ...oaiProvider, apiKey: 'sk-secret-xyz' }, { db, runInTransaction })
    expect(redactHeaderValue('Bearer sk-secret-xyz')).toBe('***')
  })

  it('rejects an invalid provider shape at the boundary', async () => {
    const bad = { id: 'x', type: 'nope', displayName: 'X', apiKey: 'k', favoriteModelIds: [] }
    // @ts-expect-error invalid provider type — rejected by Zod at the write boundary
    await expect(addProvider(bad, { db, runInTransaction })).rejects.toThrow()
  })
})

describe('recordProviderEmbeddingDim', () => {
  const ctx = () => ({ db, runInTransaction })
  const dim = (fields: { modelId?: string; embeddingDim?: number; endpoint?: string }) => ({
    providerId: 'prov-1',
    modelId: fields.modelId ?? 'm-a',
    embeddingDim: fields.embeddingDim ?? 1024,
    endpoint: 'endpoint' in fields ? fields.endpoint : 'http://x/v1',
  })

  async function rowProvider(id: string): Promise<ProviderInstance | undefined> {
    const [row] = await db.select({ providers: appSettings.providers }).from(appSettings)
    return row.providers.find((p) => p.id === id)
  }

  // Behind the store's back: the store keeps the endpoint it read.
  async function moveRowEndpoint(endpoint: string): Promise<void> {
    await db
      .update(appSettings)
      .set({ providers: [{ ...oaiProvider, endpoint }] })
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  }

  // The re-read fails while the providers column still lands: the schema rejects this density.
  async function breakTheReRead(): Promise<void> {
    await db.run(sql`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
  }

  it('lands for the endpoint the store holds, compared normalized', async () => {
    await addProvider(oaiProvider, ctx())

    expect(await recordProviderEmbeddingDim(dim({ endpoint: ' http://x/v1/ ' }), ctx())).toBe(
      'landed',
    )

    expect((await rowProvider('prov-1'))?.cachedModels).toEqual([
      { id: 'm-a', capabilities: { embedding: true, embeddingDim: 1024 } },
    ])
  })

  it.each([0, -1, 1.5])('rejects a dimension of %s before any SQL', async (embeddingDim) => {
    await addProvider(oaiProvider, ctx())
    const run = vi.fn(runInTransaction)

    await expect(
      recordProviderEmbeddingDim(dim({ embeddingDim }), { db, runInTransaction: run }),
    ).rejects.toThrow('Invalid embedding dimension')
    expect(run).not.toHaveBeenCalled()
  })

  it('throws AppSettingsStaleReferenceError for a provider the store does not hold, before any SQL', async () => {
    await addProvider(oaiProvider, ctx())
    const run = vi.fn(runInTransaction)

    const error = await recordProviderEmbeddingDim(
      { ...dim({}), providerId: 'prov-gone' },
      { db, runInTransaction: run },
    ).catch((thrown: unknown) => thrown)

    expect(error).toHaveProperty('name', 'AppSettingsStaleReferenceError')
    expect(error).toHaveProperty('missingProviderIds', ['prov-gone'])
    expect(run).not.toHaveBeenCalled()
  })

  it('reports endpoint-changed for an endpoint the store no longer holds, writing and re-reading nothing', async () => {
    await addProvider({ ...oaiProvider, endpoint: 'http://y/v1' }, ctx())
    const before = await rowProvider('prov-1')
    const run = vi.fn(runInTransaction)
    const select = vi.spyOn(db, 'select')

    expect(await recordProviderEmbeddingDim(dim({}), { db, runInTransaction: run })).toBe(
      'endpoint-changed',
    )

    expect(run).not.toHaveBeenCalled()
    expect(select).not.toHaveBeenCalled()
    select.mockRestore()
    expect(await rowProvider('prov-1')).toEqual(before)
  })

  it('reports endpoint-changed when the row moved after the store was read, and catches the store up', async () => {
    await addProvider(oaiProvider, ctx())
    await moveRowEndpoint('http://y/v1')

    expect(await recordProviderEmbeddingDim(dim({}), ctx())).toBe('endpoint-changed')

    expect((await rowProvider('prov-1'))?.cachedModels).toBeUndefined()
    expect(appSettingsStore.getAppSettings().providers[0].endpoint).toBe('http://y/v1')
  })

  it('reports endpoint-changed, not a stale store, when the statement refuses and the re-read fails', async () => {
    await addProvider(oaiProvider, ctx())
    await moveRowEndpoint('http://y/v1')
    await breakTheReRead()

    expect(await recordProviderEmbeddingDim(dim({}), ctx())).toBe('endpoint-changed')

    expect((await rowProvider('prov-1'))?.cachedModels).toBeUndefined()
  })

  it('throws AppSettingsStaleStoreError when it lands and the re-read fails, the dimension on disk', async () => {
    await addProvider(oaiProvider, ctx())
    await breakTheReRead()

    await expect(recordProviderEmbeddingDim(dim({}), ctx())).rejects.toHaveProperty(
      'name',
      'AppSettingsStaleStoreError',
    )

    expect((await rowProvider('prov-1'))?.cachedModels).toEqual([
      { id: 'm-a', capabilities: { embedding: true, embeddingDim: 1024 } },
    ])
  })

  // The batch commits, then the writer's read-back select fails; the store's re-read runs as usual.
  const failingReadBack = () => ({
    db,
    runInTransaction: async (ops: Parameters<typeof runInTransaction>[0]) => {
      await runInTransaction(ops)
      vi.spyOn(db, 'select').mockImplementationOnce(() => {
        throw new Error('SQLITE_BUSY: database is locked')
      })
    },
  })

  it("reports landed when the read-back fails and the store's re-read holds the dimension", async () => {
    await addProvider(oaiProvider, ctx())

    expect(await recordProviderEmbeddingDim(dim({}), failingReadBack())).toBe('landed')

    const landed = [{ id: 'm-a', capabilities: { embedding: true, embeddingDim: 1024 } }]
    expect((await rowProvider('prov-1'))?.cachedModels).toEqual(landed)
    expect(appSettingsStore.getAppSettings().providers[0].cachedModels).toEqual(landed)
  })

  it("reports endpoint-changed when the read-back fails and the store's re-read shows the row moved", async () => {
    await addProvider(oaiProvider, ctx())
    await moveRowEndpoint('http://y/v1')

    expect(await recordProviderEmbeddingDim(dim({}), failingReadBack())).toBe('endpoint-changed')

    expect((await rowProvider('prov-1'))?.cachedModels).toBeUndefined()
    expect(appSettingsStore.getAppSettings().providers[0].endpoint).toBe('http://y/v1')
  })

  it("throws AppSettingsStaleStoreError when the read-back and the store's re-read both fail", async () => {
    await addProvider(oaiProvider, ctx())
    await breakTheReRead()

    await expect(recordProviderEmbeddingDim(dim({}), failingReadBack())).rejects.toHaveProperty(
      'name',
      'AppSettingsStaleStoreError',
    )

    expect((await rowProvider('prov-1'))?.cachedModels).toEqual([
      { id: 'm-a', capabilities: { embedding: true, embeddingDim: 1024 } },
    ])
  })

  it('never sets cachedAt, even appending the first entry to an empty cache', async () => {
    await addProvider(oaiProvider, ctx())

    expect(await recordProviderEmbeddingDim(dim({}), ctx())).toBe('landed')

    const stored = await rowProvider('prov-1')
    expect(stored?.cachedModels).toEqual([
      { id: 'm-a', capabilities: { embedding: true, embeddingDim: 1024 } },
    ])
    expect(stored).not.toHaveProperty('cachedAt')
  })

  it("updates a cached model's entry once a fetch has landed", async () => {
    await addProvider(
      {
        ...oaiProvider,
        cachedModels: [{ id: 'm1', capabilities: { contextWindow: 8192 } }],
        cachedAt: 1000,
      },
      ctx(),
    )

    expect(await recordProviderEmbeddingDim(dim({ modelId: 'm1', embeddingDim: 768 }), ctx())).toBe(
      'landed',
    )

    const stored = await rowProvider('prov-1')
    expect(stored?.cachedModels).toEqual([
      { id: 'm1', capabilities: { contextWindow: 8192, embedding: true, embeddingDim: 768 } },
    ])
    expect(stored?.cachedAt).toBe(1000)
  })

  it('appends a custom id the cache does not hold once a fetch has landed', async () => {
    await addProvider(
      { ...oaiProvider, customModelIds: ['c2'], cachedModels: [{ id: 'm1' }], cachedAt: 1000 },
      ctx(),
    )

    expect(await recordProviderEmbeddingDim(dim({ modelId: 'c2', embeddingDim: 384 }), ctx())).toBe(
      'landed',
    )

    expect((await rowProvider('prov-1'))?.cachedModels).toEqual([
      { id: 'm1' },
      { id: 'c2', capabilities: { embedding: true, embeddingDim: 384 } },
    ])
  })

  it('appends an id the cache does not hold while no fetch has landed', async () => {
    await addProvider({ ...oaiProvider, cachedModels: [{ id: 'm1' }] }, ctx())

    expect(await recordProviderEmbeddingDim(dim({ modelId: 'e1', embeddingDim: 384 }), ctx())).toBe(
      'landed',
    )

    expect((await rowProvider('prov-1'))?.cachedModels).toEqual([
      { id: 'm1' },
      { id: 'e1', capabilities: { embedding: true, embeddingDim: 384 } },
    ])
  })

  it('keeps the listed flag on a listed entry it updates', async () => {
    await addProvider(
      { ...oaiProvider, cachedModels: [{ id: 'm1', listed: true }], cachedAt: 1000 },
      ctx(),
    )

    expect(await recordProviderEmbeddingDim(dim({ modelId: 'm1', embeddingDim: 768 }), ctx())).toBe(
      'landed',
    )

    expect((await rowProvider('prov-1'))?.cachedModels).toStrictEqual([
      { id: 'm1', listed: true, capabilities: { embedding: true, embeddingDim: 768 } },
    ])
  })

  it.each<[string, ProviderInstance]>([
    [
      'a custom id beside a fetched list',
      {
        ...oaiProvider,
        customModelIds: ['c2'],
        cachedModels: [{ id: 'm1', listed: true }],
        cachedAt: 1000,
      },
    ],
    ['an id while no fetch has landed', { ...oaiProvider }],
  ])('appends %s with no listed flag', async (_label, provider) => {
    await addProvider(provider, ctx())
    const modelId = provider.customModelIds?.[0] ?? 'e1'

    expect(await recordProviderEmbeddingDim(dim({ modelId, embeddingDim: 384 }), ctx())).toBe(
      'landed',
    )

    const appended = (await rowProvider('prov-1'))?.cachedModels?.find((m) => m.id === modelId)
    expect(appended).toStrictEqual({
      id: modelId,
      capabilities: { embedding: true, embeddingDim: 384 },
    })
  })

  it('appends a non-custom id the cache does not hold once a fetch has landed, unflagged, cachedAt kept', async () => {
    await addProvider(
      { ...oaiProvider, cachedModels: [{ id: 'm1', listed: true }], cachedAt: 1000 },
      ctx(),
    )

    expect(await recordProviderEmbeddingDim(dim({ modelId: 'e1', embeddingDim: 384 }), ctx())).toBe(
      'landed',
    )

    const stored = await rowProvider('prov-1')
    expect(stored?.cachedModels).toStrictEqual([
      { id: 'm1', listed: true },
      { id: 'e1', capabilities: { embedding: true, embeddingDim: 384 } },
    ])
    expect(stored?.cachedAt).toBe(1000)
  })

  it("updates a held claude-3.5's entry by its literal id, leaving a claude-3 sibling alone", async () => {
    await addProvider(
      {
        ...oaiProvider,
        cachedModels: [
          { id: 'claude-3', capabilities: { contextWindow: 8192 } },
          { id: 'claude-3.5', capabilities: { contextWindow: 16384 } },
        ],
        cachedAt: 1000,
      },
      ctx(),
    )

    expect(
      await recordProviderEmbeddingDim(dim({ modelId: 'claude-3.5', embeddingDim: 64 }), ctx()),
    ).toBe('landed')

    expect((await rowProvider('prov-1'))?.cachedModels).toStrictEqual([
      { id: 'claude-3', capabilities: { contextWindow: 8192 } },
      {
        id: 'claude-3.5',
        capabilities: { contextWindow: 16384, embedding: true, embeddingDim: 64 },
      },
    ])
  })

  it.each(['claude-3.5', 'org/model:tag'])(
    'stores the dimension of %s under its literal id',
    async (modelId) => {
      await addProvider(oaiProvider, ctx())

      expect(await recordProviderEmbeddingDim(dim({ modelId, embeddingDim: 64 }), ctx())).toBe(
        'landed',
      )

      expect((await rowProvider('prov-1'))?.cachedModels).toEqual([
        { id: modelId, capabilities: { embedding: true, embeddingDim: 64 } },
      ])
    },
  )

  it('lands for a native provider with no endpoint, probed with none', async () => {
    await addProvider(
      {
        id: 'prov-native',
        type: 'openrouter',
        displayName: 'OpenRouter',
        apiKey: 'sk-or-dim',
        favoriteModelIds: [],
      },
      ctx(),
    )

    expect(
      await recordProviderEmbeddingDim(
        { providerId: 'prov-native', modelId: 'embed-n', embeddingDim: 512, endpoint: undefined },
        ctx(),
      ),
    ).toBe('landed')

    expect((await rowProvider('prov-native'))?.cachedModels).toEqual([
      { id: 'embed-n', capabilities: { embedding: true, embeddingDim: 512 } },
    ])
  })
})

describe('addProvider and the default provider', () => {
  const ctx = () => ({ db, runInTransaction })
  const second = { ...oaiProvider, id: 'prov-2', displayName: 'Second', apiKey: 'k2' }

  async function storedRow() {
    const [row] = await db
      .select({
        providers: appSettings.providers,
        defaultProviderId: appSettings.defaultProviderId,
      })
      .from(appSettings)
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    return row
  }

  it('makes the first provider added the default', async () => {
    await addProvider(oaiProvider, ctx())

    expect((await storedRow()).defaultProviderId).toBe('prov-1')
    expect(appSettingsStore.getAppSettings().defaultProviderId).toBe('prov-1')
  })

  it('leaves the default as it is when a second provider is added', async () => {
    await addProvider(oaiProvider, ctx())
    await addProvider(second, ctx())

    expect((await storedRow()).defaultProviderId).toBe('prov-1')
  })

  it('leaves the default on the first provider when quickWireModel picks a model on the second', async () => {
    await addProvider(oaiProvider, ctx())
    await addProvider(second, ctx())
    expect((await storedRow()).defaultProviderId).toBe('prov-1')

    await quickWireModel({ providerId: 'prov-2', modelId: 'm-2' }, ctx())

    expect((await storedRow()).defaultProviderId).toBe('prov-1')
    const cfg = appSettingsStore.getAppSettings()
    expect(cfg.defaultProviderId).toBe('prov-1')
    expect(cfg.profiles.map((p) => p.modelRef)).toEqual([
      { providerId: 'prov-2', modelId: 'm-2' },
      { providerId: 'prov-2', modelId: 'm-2' },
    ])
  })

  it('makes the added provider the default when providers are stored but none is the default', async () => {
    await db
      .update(appSettings)
      .set({ providers: [oaiProvider], defaultProviderId: null })
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    await rehydrateAppSettings(db)

    await addProvider(second, ctx())

    const row = await storedRow()
    expect(row.providers.map((p) => p.id)).toEqual(['prov-1', 'prov-2'])
    expect(row.defaultProviderId).toBe('prov-2')
  })

  it('stores a value inserted with a cached dimension as given', async () => {
    const probed = {
      ...oaiProvider,
      cachedModels: [{ id: 'embed-1', capabilities: { embedding: true, embeddingDim: 768 } }],
    }

    await addProvider(probed, ctx())

    expect((await storedRow()).providers).toStrictEqual([probed])
    expect(appSettingsStore.getAppSettings().providers[0].cachedModels).toEqual(probed.cachedModels)
  })

  it('addProviderOps builds one statement and writes nothing until it runs', async () => {
    const before = await storedRow()

    const ops = addProviderOps(oaiProvider, db)

    expect(ops).toHaveLength(1)
    expect(await storedRow()).toEqual(before)
    await runInTransaction(ops)
    expect(await storedRow()).toEqual({ providers: [oaiProvider], defaultProviderId: 'prov-1' })
    // An op builder re-reads nothing: the transaction its caller runs owns the re-read.
    expect(appSettingsStore.getAppSettings().providers).toEqual([])
  })

  it('addProviderOps throws on a value the schema rejects, building nothing', () => {
    // @ts-expect-error an unknown provider type, rejected before any op is built
    expect(() => addProviderOps({ ...oaiProvider, type: 'nope' }, db)).toThrow()
  })
})
