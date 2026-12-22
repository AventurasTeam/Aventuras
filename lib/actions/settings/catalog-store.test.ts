import type { LanguageModelUsage } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { hasFetchedModelList } from '@/lib/ai'
import {
  __resetTruncationCheck,
  checkInputTokens,
  configureTruncationNotice,
  type TruncationNotice,
} from '@/lib/ai/truncation-check'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type CachedModel,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { breakTheReRead, rowProvider, storeProviders } from './__tests__/settings-fixtures'
import { clearModelCache, storeModelCatalog, type FetchedCatalog } from './catalog-store'
import { AppSettingsNotSavedError } from './errors'
import { removeCustomModelId } from './model-lists'
import { recordProviderEmbeddingDim } from './providers'

let testDb: Awaited<ReturnType<typeof createTestDb>>
const ctx = () => ({ db: testDb.db, runInTransaction: testDb.runInTransaction })

beforeEach(async () => {
  testDb = await createTestDb()
  await testDb.db
    .insert(appSettings)
    .values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS })
})
afterEach(() => {
  vi.restoreAllMocks()
  resetAllStores()
})

const FETCHED_AT = 1_733_300_000_000

const P1: ProviderInstance = {
  id: 'p1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-catalog-store',
  endpoint: 'http://x/v1',
  favoriteModelIds: [],
}

/** Changes the row behind the store's back. */
function writeRowProviders(providers: ProviderInstance[]): void {
  testDb.sqlite
    .prepare('UPDATE app_settings SET providers = ? WHERE id = ?')
    .run(JSON.stringify(providers), APP_SETTINGS_SINGLETON_ID)
}

function rowProvidersText(): string {
  const row = testDb.sqlite
    .prepare('SELECT providers FROM app_settings WHERE id = ?')
    .get(APP_SETTINGS_SINGLETON_ID) as { providers: string }
  return row.providers
}

function fetchedFrom(
  endpoint: string | undefined,
  models: CachedModel[],
  fetchedAt = FETCHED_AT,
): FetchedCatalog {
  return { endpoint, models, fetchedAt }
}

describe('storeModelCatalog: the endpoint guard', () => {
  it('lands a list fetched from http://x/v1 while the stored endpoint is http://x/v1/', async () => {
    await storeProviders(testDb.db, [{ ...P1, endpoint: 'http://x/v1/' }])

    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), ctx())).toBe(
      'landed',
    )

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      { id: 'm1', listed: true },
    ])
    expect(rowProvider(testDb.sqlite, 'p1').cachedAt).toBe(FETCHED_AT)
    expect(appSettingsStore.getAppSettings().providers[0].cachedModels).toStrictEqual([
      { id: 'm1', listed: true },
    ])
  })

  it('reports endpoint-changed while the stored endpoint is http://y/v1, writing and re-reading nothing', async () => {
    await storeProviders(testDb.db, [
      { ...P1, endpoint: 'http://y/v1', cachedModels: [{ id: 'old' }], cachedAt: 1 },
    ])
    const before = rowProvidersText()
    const run = vi.fn(testDb.runInTransaction)
    const select = vi.spyOn(testDb.db, 'select')

    expect(
      await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), {
        db: testDb.db,
        runInTransaction: run,
      }),
    ).toBe('endpoint-changed')

    expect(run).not.toHaveBeenCalled()
    expect(select).not.toHaveBeenCalled()
    expect(rowProvidersText()).toBe(before)
  })

  it('lands for a provider with no endpoint, fetched with none', async () => {
    const native: ProviderInstance = {
      id: 'p1',
      type: 'openrouter',
      displayName: 'OpenRouter',
      apiKey: 'sk-or-catalog-store',
      favoriteModelIds: [],
    }
    await storeProviders(testDb.db, [native])

    expect(await storeModelCatalog('p1', fetchedFrom(undefined, [{ id: 'a' }]), ctx())).toBe(
      'landed',
    )

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([{ id: 'a', listed: true }])
    expect(rowProvider(testDb.sqlite, 'p1').cachedAt).toBe(FETCHED_AT)
  })

  it('reports endpoint-changed for a provider no longer stored, writing nothing', async () => {
    await storeProviders(testDb.db, [P1])
    const run = vi.fn(testDb.runInTransaction)

    expect(
      await storeModelCatalog('p-gone', fetchedFrom('http://x/v1', [{ id: 'm1' }]), {
        db: testDb.db,
        runInTransaction: run,
      }),
    ).toBe('endpoint-changed')

    expect(run).not.toHaveBeenCalled()
  })

  it.each<[string, ProviderInstance[]]>([
    ['moved to http://y/v1', [{ ...P1, endpoint: 'http://y/v1' }]],
    ['emptied of the provider', []],
  ])(
    'reports endpoint-changed when the row was %s after the store was read, catching the store up',
    async (_label, row) => {
      await storeProviders(testDb.db, [{ ...P1, cachedModels: [{ id: 'old' }], cachedAt: 1 }])
      writeRowProviders(row)
      const before = rowProvidersText()

      expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), ctx())).toBe(
        'endpoint-changed',
      )

      expect(rowProvidersText()).toBe(before)
      expect(appSettingsStore.getAppSettings().providers).toStrictEqual(row)
    },
  )

  it.each<[string, FetchedCatalog]>([
    [
      'a model whose window is not an integer',
      fetchedFrom('http://x/v1', [{ id: 'm1', capabilities: { contextWindow: 1.5 } }]),
    ],
    ['a fetchedAt that is not a number', fetchedFrom('http://x/v1', [], Number.NaN)],
    ['two models sharing an id', fetchedFrom('http://x/v1', [{ id: 'm1' }, { id: 'm1' }])],
  ])('throws before any SQL on %s', async (_label, fetched) => {
    await storeProviders(testDb.db, [P1])
    const before = rowProvidersText()
    const run = vi.fn(testDb.runInTransaction)

    await expect(
      storeModelCatalog('p1', fetched, { db: testDb.db, runInTransaction: run }),
    ).rejects.toThrow()

    expect(run).not.toHaveBeenCalled()
    expect(rowProvidersText()).toBe(before)
  })
})

describe('storeModelCatalog: the merge', () => {
  const M1: CachedModel = {
    id: 'm1',
    capabilities: {
      contextWindow: 32_768,
      toolCalling: true,
      embedding: true,
      embeddingDim: 768,
      reasoning: true,
    },
  }

  it('keeps the stored window, tool flag, embedding and dimension on a bare fetch, dropping the rest', async () => {
    await storeProviders(testDb.db, [{ ...P1, cachedModels: [M1] }])

    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), ctx())).toBe(
      'landed',
    )

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      {
        id: 'm1',
        capabilities: {
          contextWindow: 32_768,
          toolCalling: true,
          embedding: true,
          embeddingDim: 768,
        },
        listed: true,
      },
    ])
  })

  it('takes a published window and tool flag, false included, keeping embedding and the dimension', async () => {
    await storeProviders(testDb.db, [{ ...P1, cachedModels: [M1] }])

    await storeModelCatalog(
      'p1',
      fetchedFrom('http://x/v1', [
        { id: 'm1', capabilities: { contextWindow: 65_536, toolCalling: false } },
      ]),
      ctx(),
    )

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      {
        id: 'm1',
        capabilities: {
          contextWindow: 65_536,
          toolCalling: false,
          embedding: true,
          embeddingDim: 768,
        },
        listed: true,
      },
    ])
  })

  it("keeps a custom id's entry the fetch skips, drops a listed model it skips, and keeps fetch order", async () => {
    await storeProviders(testDb.db, [
      {
        ...P1,
        customModelIds: ['org/model:tag', 'claude-3.5'],
        cachedModels: [
          { id: 'dropped' },
          { id: 'org/model:tag', capabilities: { embedding: true, embeddingDim: 64 } },
          { id: 'claude-3.5', capabilities: { contextWindow: 8_192 } },
        ],
      },
    ])

    expect(
      await storeModelCatalog(
        'p1',
        fetchedFrom('http://x/v1', [{ id: 'b' }, { id: 'claude-3.5' }, { id: 'a' }]),
        ctx(),
      ),
    ).toBe('landed')

    // claude-3.5 is a custom id the fetch lists: one entry, at its fetch position, its window kept.
    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      { id: 'b', listed: true },
      { id: 'claude-3.5', capabilities: { contextWindow: 8_192 }, listed: true },
      { id: 'a', listed: true },
      { id: 'org/model:tag', capabilities: { embedding: true, embeddingDim: 64 } },
    ])
  })

  it('stores cachedAt for a fetch that lists nothing, keeping a custom entry', async () => {
    await storeProviders(testDb.db, [
      { ...P1, customModelIds: ['c1'], cachedModels: [{ id: 'old' }, { id: 'c1' }], cachedAt: 1 },
    ])

    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', [], 42), ctx())).toBe('landed')

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([{ id: 'c1' }])
    expect(rowProvider(testDb.sqlite, 'p1').cachedAt).toBe(42)
  })

  it("merges against the row's cache, so a dimension the row gained after the store's read stays", async () => {
    await storeProviders(testDb.db, [
      { ...P1, cachedModels: [{ id: 'e1', capabilities: { embedding: true } }] },
    ])
    writeRowProviders([
      {
        ...P1,
        cachedModels: [{ id: 'e1', capabilities: { embedding: true, embeddingDim: 1_024 } }],
      },
    ])

    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'e1' }]), ctx())).toBe(
      'landed',
    )

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      { id: 'e1', capabilities: { embedding: true, embeddingDim: 1_024 }, listed: true },
    ])
  })

  it("keeps a custom id's entry by the row's custom ids, not the store's", async () => {
    await storeProviders(testDb.db, [P1])
    writeRowProviders([
      {
        ...P1,
        customModelIds: ['c-new'],
        cachedModels: [{ id: 'c-new', capabilities: { embedding: true, embeddingDim: 64 } }],
      },
    ])

    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), ctx())).toBe(
      'landed',
    )

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      { id: 'm1', listed: true },
      { id: 'c-new', capabilities: { embedding: true, embeddingDim: 64 } },
    ])
  })

  it("leaves a sibling provider's element as it was", async () => {
    const P0: ProviderInstance = {
      ...P1,
      id: 'p0',
      cachedModels: [{ id: 'k', capabilities: { embeddingDim: 8 } }],
      cachedAt: 5,
    }
    await storeProviders(testDb.db, [P0, P1])

    await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), ctx())

    expect(rowProvider(testDb.sqlite, 'p0')).toStrictEqual(P0)
  })
})

describe('storeModelCatalog: the listed flag', () => {
  it('flags each entry the fetch lists, a custom id among them, and no custom-only entry', async () => {
    await storeProviders(testDb.db, [
      {
        ...P1,
        customModelIds: ['c1', 'c2'],
        cachedModels: [{ id: 'c2', capabilities: { embedding: true, embeddingDim: 64 } }],
      },
    ])

    expect(
      await storeModelCatalog(
        'p1',
        fetchedFrom('http://x/v1', [{ id: 'm1' }, { id: 'c1' }]),
        ctx(),
      ),
    ).toBe('landed')

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      { id: 'm1', listed: true },
      { id: 'c1', listed: true },
      { id: 'c2', capabilities: { embedding: true, embeddingDim: 64 } },
    ])
  })

  it('drops the flag from a custom-only entry an earlier refresh listed', async () => {
    await storeProviders(testDb.db, [
      {
        ...P1,
        customModelIds: ['c2'],
        cachedModels: [
          { id: 'c2', capabilities: { contextWindow: 8_192 }, listed: true },
          { id: 'm1', listed: true },
        ],
        cachedAt: 1,
      },
    ])

    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), ctx())).toBe(
      'landed',
    )

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      { id: 'm1', listed: true },
      { id: 'c2', capabilities: { contextWindow: 8_192 } },
    ])
  })
})

describe('storeModelCatalog: the stale store', () => {
  it('throws AppSettingsStaleStoreError when it lands and the re-read fails, the list on disk', async () => {
    await storeProviders(testDb.db, [P1])
    breakTheReRead(testDb.sqlite)

    await expect(
      storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), ctx()),
    ).rejects.toHaveProperty('name', 'AppSettingsStaleStoreError')

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      { id: 'm1', listed: true },
    ])
    expect(rowProvider(testDb.sqlite, 'p1').cachedAt).toBe(FETCHED_AT)
  })

  // The batch commits, then the writer's read-back select fails; the store's re-read runs as usual.
  const failingReadBack = () => ({
    db: testDb.db,
    runInTransaction: async (ops: Parameters<typeof testDb.runInTransaction>[0]) => {
      await testDb.runInTransaction(ops)
      vi.spyOn(testDb.db, 'select').mockImplementationOnce(() => {
        throw new Error('SQLITE_BUSY: database is locked')
      })
    },
  })

  it("reports landed when the read-back fails and the store's re-read holds the list", async () => {
    await storeProviders(testDb.db, [P1])

    expect(
      await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), failingReadBack()),
    ).toBe('landed')

    expect(rowProvider(testDb.sqlite, 'p1').cachedAt).toBe(FETCHED_AT)
    expect(appSettingsStore.getAppSettings().providers[0].cachedAt).toBe(FETCHED_AT)
  })

  it("reports endpoint-changed when the read-back fails and the store's re-read shows the row moved", async () => {
    await storeProviders(testDb.db, [P1])
    writeRowProviders([{ ...P1, endpoint: 'http://y/v1' }])

    expect(
      await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), failingReadBack()),
    ).toBe('endpoint-changed')

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toBeUndefined()
    expect(appSettingsStore.getAppSettings().providers[0].endpoint).toBe('http://y/v1')
  })

  it("throws AppSettingsStaleStoreError when the read-back and the store's re-read both fail", async () => {
    await storeProviders(testDb.db, [P1])
    breakTheReRead(testDb.sqlite)

    await expect(
      storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), failingReadBack()),
    ).rejects.toHaveProperty('name', 'AppSettingsStaleStoreError')

    expect(rowProvider(testDb.sqlite, 'p1').cachedAt).toBe(FETCHED_AT)
  })

  it('reports endpoint-changed, not a stale store, when the statement refuses and the re-read fails', async () => {
    await storeProviders(testDb.db, [P1])
    writeRowProviders([{ ...P1, endpoint: 'http://y/v1' }])
    breakTheReRead(testDb.sqlite)

    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), ctx())).toBe(
      'endpoint-changed',
    )

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toBeUndefined()
  })
})

// The statement matched no row, so nothing saved: never the endpoint-changed a no-op reads as.
describe('the guarded provider writers with no settings row', () => {
  it.each([
    [
      'storeModelCatalog',
      () => storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'm1' }]), ctx()),
    ],
    [
      'recordProviderEmbeddingDim',
      () =>
        recordProviderEmbeddingDim(
          { providerId: 'p1', modelId: 'm1', embeddingDim: 768, endpoint: 'http://x/v1' },
          ctx(),
        ),
    ],
  ])('%s throws the not-saved error and keeps the store', async (_name, write) => {
    await storeProviders(testDb.db, [P1])
    testDb.sqlite.exec('DELETE FROM app_settings')

    await expect(write()).rejects.toBeInstanceOf(AppSettingsNotSavedError)

    expect(appSettingsStore.getAppSettings().providers.map((p) => p.id)).toEqual(['p1'])
  })
})

describe('storeModelCatalog beside the dimension writer', () => {
  // Order matters: the probe's statement runs first and both calls read the store before either
  // re-reads, so a merge from the store's copy would drop the dimension. Keep pre-batch work
  // synchronous: neither writer awaits before runInTransaction, which the test db runs in-line.
  it('a probe for a custom id the fetch skips and the fetch, run together, both land', async () => {
    await storeProviders(testDb.db, [{ ...P1, customModelIds: ['embed-custom'] }])

    const results = await Promise.all([
      recordProviderEmbeddingDim(
        { providerId: 'p1', modelId: 'embed-custom', embeddingDim: 768, endpoint: 'http://x/v1' },
        ctx(),
      ),
      storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'chat-a' }]), ctx()),
    ])

    expect(results).toEqual(['landed', 'landed'])
    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      { id: 'chat-a', listed: true },
      { id: 'embed-custom', capabilities: { embedding: true, embeddingDim: 768 } },
    ])
    expect(rowProvider(testDb.sqlite, 'p1').cachedAt).toBe(FETCHED_AT)
  })

  it('a probe for a model the fetch lists and the fetch, run together, both land', async () => {
    await storeProviders(testDb.db, [
      { ...P1, cachedModels: [{ id: 'embed-b', capabilities: { embedding: true } }] },
    ])

    const results = await Promise.all([
      recordProviderEmbeddingDim(
        { providerId: 'p1', modelId: 'embed-b', embeddingDim: 1_024, endpoint: 'http://x/v1' },
        ctx(),
      ),
      storeModelCatalog(
        'p1',
        fetchedFrom('http://x/v1', [
          { id: 'chat-a' },
          { id: 'embed-b', capabilities: { embedding: true } },
        ]),
        ctx(),
      ),
    ])

    expect(results).toEqual(['landed', 'landed'])
    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      { id: 'chat-a', listed: true },
      { id: 'embed-b', capabilities: { embedding: true, embeddingDim: 1_024 }, listed: true },
    ])
  })

  it('after a fetch that lists nothing, a probe of a non-custom id appends unflagged, so no list reads as fetched', async () => {
    await storeProviders(testDb.db, [
      { ...P1, customModelIds: ['c1'], cachedModels: [{ id: 'c1' }] },
    ])
    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', []), ctx())).toBe('landed')

    expect(
      await recordProviderEmbeddingDim(
        { providerId: 'p1', modelId: 'e1', embeddingDim: 768, endpoint: 'http://x/v1' },
        ctx(),
      ),
    ).toBe('landed')

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([
      { id: 'c1' },
      { id: 'e1', capabilities: { embedding: true, embeddingDim: 768 } },
    ])
    expect(rowProvider(testDb.sqlite, 'p1').cachedAt).toBe(FETCHED_AT)
    expect(hasFetchedModelList(rowProvider(testDb.sqlite, 'p1'))).toBe(false)
  })
})

describe('the fetched-list predicate through the writers', () => {
  it('reads true after a fetch that lists only a custom id', async () => {
    await storeProviders(testDb.db, [{ ...P1, customModelIds: ['c1'] }])

    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', [{ id: 'c1' }]), ctx())).toBe(
      'landed',
    )

    expect(hasFetchedModelList(rowProvider(testDb.sqlite, 'p1'))).toBe(true)
  })

  it('reads false once a custom id an empty fetch kept is removed, its entry dropped', async () => {
    await storeProviders(testDb.db, [
      { ...P1, customModelIds: ['c2'], cachedModels: [{ id: 'c2' }] },
    ])
    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', []), ctx())).toBe('landed')

    await removeCustomModelId('p1', 'c2', ctx())

    expect(rowProvider(testDb.sqlite, 'p1').customModelIds).toStrictEqual([])
    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([])
    expect(hasFetchedModelList(rowProvider(testDb.sqlite, 'p1'))).toBe(false)
  })

  it('reads false once a custom id probed after an empty fetch is removed, its entry dropped', async () => {
    await storeProviders(testDb.db, [{ ...P1, customModelIds: ['c3'] }])
    expect(await storeModelCatalog('p1', fetchedFrom('http://x/v1', []), ctx())).toBe('landed')
    expect(
      await recordProviderEmbeddingDim(
        { providerId: 'p1', modelId: 'c3', embeddingDim: 384, endpoint: 'http://x/v1' },
        ctx(),
      ),
    ).toBe('landed')

    await removeCustomModelId('p1', 'c3', ctx())

    expect(rowProvider(testDb.sqlite, 'p1').cachedModels).toStrictEqual([])
    expect(hasFetchedModelList(rowProvider(testDb.sqlite, 'p1'))).toBe(false)
  })
})

describe('clearModelCache', () => {
  const CLEAR_CACHE_PROVIDER: ProviderInstance = {
    id: 'prov-clear',
    type: 'openai-compatible',
    displayName: 'Local',
    apiKey: 'sk-clear-key',
    endpoint: 'http://x/v1',
    favoriteModelIds: ['m1'],
    customModelIds: ['custom-1'],
    cachedModels: [{ id: 'm1', capabilities: { contextWindow: 8192 } }, { id: 'custom-1' }],
    cachedAt: 1000,
    contextWindowOverrides: { m1: 4096 },
    capabilityOverrides: { m1: { toolCalling: false } },
  }

  const CLEAR_CACHE_SIBLING: ProviderInstance = {
    id: 'prov-kept',
    type: 'anthropic',
    displayName: 'Claude',
    apiKey: 'sk-kept-key',
    favoriteModelIds: [],
    cachedModels: [{ id: 'claude-x' }],
    cachedAt: 2000,
  }

  const CLEAR_CACHE_USAGE: LanguageModelUsage = {
    inputTokens: 10,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokens: 10,
    outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
    totalTokens: undefined,
  }

  afterEach(() => {
    __resetTruncationCheck()
    resetAllStores()
  })

  async function seedClearCache() {
    const seeded = await createTestDb()
    await seeded.db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      providers: [CLEAR_CACHE_PROVIDER, CLEAR_CACHE_SIBLING],
    })
    await rehydrateAppSettings(seeded.db)
    return seeded
  }

  function clearCacheRow(seeded: Awaited<ReturnType<typeof seedClearCache>>) {
    return seeded.sqlite
      .prepare('SELECT * FROM app_settings WHERE id = ?')
      .get(APP_SETTINGS_SINGLETON_ID) as Record<string, unknown>
  }

  function suspectClearCacheTruncation(providerId: string): void {
    checkInputTokens({
      usage: CLEAR_CACHE_USAGE,
      estimate: 100,
      providerId,
      modelId: 'm1',
      providerType: 'openai-compatible',
    })
  }

  it('clears the detected list and cachedAt, keeps the user fields, and re-arms only that provider', async () => {
    const seeded = await seedClearCache()
    const sink = vi.fn<(notice: TruncationNotice) => void>()
    configureTruncationNotice(sink)
    suspectClearCacheTruncation('prov-clear')
    suspectClearCacheTruncation('prov-kept')

    await clearModelCache('prov-clear', {
      db: seeded.db,
      runInTransaction: seeded.runInTransaction,
    })

    const [cleared, kept] = JSON.parse(
      clearCacheRow(seeded).providers as string,
    ) as ProviderInstance[]
    expect(cleared).toMatchObject({
      favoriteModelIds: ['m1'],
      customModelIds: ['custom-1'],
      contextWindowOverrides: { m1: 4096 },
      capabilityOverrides: { m1: { toolCalling: false } },
    })
    expect(Object.keys(cleared)).not.toContain('cachedModels')
    expect(Object.keys(cleared)).not.toContain('cachedAt')
    expect(kept).toStrictEqual(CLEAR_CACHE_SIBLING)
    expect(
      appSettingsStore.getAppSettings().providers.find((p) => p.id === 'prov-clear'),
    ).toStrictEqual(cleared)

    suspectClearCacheTruncation('prov-clear')
    suspectClearCacheTruncation('prov-kept')
    expect(sink.mock.calls.map(([notice]) => notice.providerId)).toEqual([
      'prov-clear',
      'prov-kept',
      'prov-clear',
    ])
  })

  it('re-arms the notice once the batch lands, though the re-read then fails', async () => {
    const seeded = await seedClearCache()
    const sink = vi.fn<(notice: TruncationNotice) => void>()
    configureTruncationNotice(sink)
    suspectClearCacheTruncation('prov-clear')
    breakTheReRead(seeded.sqlite)

    await expect(
      clearModelCache('prov-clear', { db: seeded.db, runInTransaction: seeded.runInTransaction }),
    ).rejects.toMatchObject({ name: 'AppSettingsStaleStoreError' })

    suspectClearCacheTruncation('prov-clear')
    expect(sink).toHaveBeenCalledTimes(2)
  })

  it('refuses a provider the row lost after the store read it, writing nothing and re-arming nothing', async () => {
    const seeded = await seedClearCache()
    const sink = vi.fn<(notice: TruncationNotice) => void>()
    configureTruncationNotice(sink)
    suspectClearCacheTruncation('prov-clear')
    seeded.sqlite.exec(`UPDATE app_settings SET providers = json_remove(providers, '$[0]')`)
    const before = clearCacheRow(seeded)

    await expect(
      clearModelCache('prov-clear', { db: seeded.db, runInTransaction: seeded.runInTransaction }),
    ).rejects.toMatchObject({
      name: 'AppSettingsStaleReferenceError',
      missingProviderIds: ['prov-clear'],
    })

    expect(clearCacheRow(seeded)).toEqual(before)
    expect(appSettingsStore.getAppSettings().providers.map((p) => p.id)).toEqual(['prov-kept'])
    suspectClearCacheTruncation('prov-clear')
    expect(sink).toHaveBeenCalledTimes(1)
  })

  it('refuses a provider the store does not hold, writing nothing', async () => {
    const seeded = await seedClearCache()
    const before = clearCacheRow(seeded)
    await expect(
      clearModelCache('prov-gone', { db: seeded.db, runInTransaction: seeded.runInTransaction }),
    ).rejects.toMatchObject({
      name: 'AppSettingsStaleReferenceError',
      missingProviderIds: ['prov-gone'],
    })
    expect(clearCacheRow(seeded)).toEqual(before)
  })
})
