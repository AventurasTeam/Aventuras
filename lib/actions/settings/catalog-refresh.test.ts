import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CatalogFailureKind } from '@/lib/ai'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  setHttpCallKnownSecretValues,
} from '@/lib/diagnostics'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { refreshProviderCatalog } from './catalog-refresh'
import { recordProviderEmbeddingDim, updateProvider } from './providers'

// Calls through; a case makes one write throw.
vi.mock('./providers', { spy: true })

let db: Awaited<ReturnType<typeof createTestDb>>['db']
let runInTransaction: Awaited<ReturnType<typeof createTestDb>>['runInTransaction']
const ctx = () => ({ db, runInTransaction })

beforeEach(async () => {
  ;({ db, runInTransaction } = await createTestDb())
  await db.insert(appSettings).values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS })
  clearBuffers()
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  resetAllStores()
  setHttpCallKnownSecretValues([])
  __resetDiagnosticsGate()
})

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-stored-key',
  endpoint: 'http://stored.test/v1',
  favoriteModelIds: [],
}

async function storeProviders(providers: ProviderInstance[]): Promise<void> {
  await db
    .update(appSettings)
    .set({ providers })
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  expect(await rehydrateAppSettings(db)).toEqual({ status: 'ok' })
}

function stored(id: string): ProviderInstance | undefined {
  return appSettingsStore.getAppSettings().providers.find((p) => p.id === id)
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function requestOf(input: RequestInfo | URL, init?: RequestInit): Request {
  return input instanceof Request ? input : new Request(input, init)
}

/** Answers each request as it arrives; returns every request seen. */
function stubFetch(answer: (request: Request) => Response | Promise<Response>): Request[] {
  const requests: Request[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = requestOf(input, init)
      requests.push(request)
      return answer(request)
    }),
  )
  return requests
}

type Pending = { request: Request; answer: (response: Response) => void }

/** Holds each request until the test answers it. */
function deferFetch(): Pending[] {
  const pending: Pending[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          pending.push({ request: requestOf(input, init), answer: resolve })
        }),
    ),
  )
  return pending
}

function logsOf(kind: string): Record<string, unknown>[] {
  return getDiagnosticsSnapshot()
    .logEntries.filter((entry) => entry.kind === kind)
    .map((entry) => entry.fields)
}

type Failure = { kind: CatalogFailureKind; status?: number }

const FAILURES: [string, () => Response | Promise<Response>, Failure][] = [
  ['a 401', () => json({ error: 'bad key' }, 401), { kind: 'auth', status: 401 }],
  ['a 500', () => json({ error: 'boom' }, 500), { kind: 'http', status: 500 }],
  [
    'an HTML 200',
    () =>
      new Response('<!doctype html><title>Sign in to the network</title>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    { kind: 'http', status: 200 },
  ],
  ['a rejected fetch', () => Promise.reject(new TypeError('Failed to fetch')), { kind: 'network' }],
]

describe('refreshProviderCatalog', () => {
  it('fetches with the stored endpoint and key, and stores the list with cachedAt', async () => {
    await storeProviders([LOCAL])
    const requests = stubFetch(() =>
      json({ data: [{ id: 'm-a', max_model_len: 8192 }, { id: 'nomic-embed-text' }] }),
    )
    const before = Date.now()

    expect(await refreshProviderCatalog('prov_local', ctx())).toEqual({ ok: true, count: 2 })

    expect(requests.map((request) => request.url)).toEqual(['http://stored.test/v1/models'])
    expect(requests[0].headers.get('authorization')).toBe('Bearer sk-stored-key')
    const provider = stored('prov_local')
    expect(provider?.cachedModels).toEqual([
      { id: 'm-a', capabilities: { contextWindow: 8192 } },
      { id: 'nomic-embed-text', capabilities: { embedding: true } },
    ])
    expect(provider?.cachedAt).toBeGreaterThanOrEqual(before)
    expect(provider?.cachedAt).toBeLessThanOrEqual(Date.now())
    expect(logsOf('provider.catalog_refreshed')).toEqual([
      { providerId: 'prov_local', type: 'openai-compatible', count: 2 },
    ])
    expect(logsOf('provider.catalog_refresh_failed')).toEqual([])
  })

  it('stores an empty list with cachedAt', async () => {
    await storeProviders([{ ...LOCAL, cachedModels: [{ id: 'old-model' }], cachedAt: 1 }])
    stubFetch(() => json({ data: [] }))
    const before = Date.now()

    expect(await refreshProviderCatalog('prov_local', ctx())).toEqual({ ok: true, count: 0 })

    expect(stored('prov_local')?.cachedModels).toEqual([])
    expect(stored('prov_local')?.cachedAt).toBeGreaterThanOrEqual(before)
  })

  it.each(FAILURES)(
    'writes nothing and logs the kind, never the URL or key, after %s',
    async (_label, answer, failure) => {
      const before: ProviderInstance = {
        ...LOCAL,
        cachedModels: [{ id: 'old-model' }],
        cachedAt: 1,
      }
      await storeProviders([before])
      stubFetch(answer)

      expect(await refreshProviderCatalog('prov_local', ctx())).toEqual({ ok: false, ...failure })

      expect(stored('prov_local')).toEqual(before)
      expect(logsOf('provider.catalog_refresh_failed')).toEqual([
        { providerId: 'prov_local', type: 'openai-compatible', ...failure },
      ])
      expect(logsOf('provider.catalog_refreshed')).toEqual([])
    },
  )

  it('is superseded, fetching nothing, for a provider not stored', async () => {
    await storeProviders([LOCAL])
    const requests = stubFetch(() => json({ data: [] }))

    expect(await refreshProviderCatalog('prov_gone', ctx())).toEqual({
      ok: false,
      kind: 'superseded',
    })
    expect(requests).toEqual([])
  })

  it('is superseded and writes nothing when the provider goes while its fetch runs', async () => {
    const other: ProviderInstance = { ...LOCAL, id: 'prov_other', endpoint: 'http://other.test/v1' }
    await storeProviders([LOCAL, other])
    const pending = deferFetch()
    const refreshing = refreshProviderCatalog('prov_local', ctx())
    await vi.waitFor(() => expect(pending).toHaveLength(1))

    await storeProviders([other])
    pending[0].answer(json({ data: [{ id: 'm-a' }] }))

    expect(await refreshing).toEqual({ ok: false, kind: 'superseded' })
    expect(appSettingsStore.getAppSettings().providers).toEqual([other])
    expect(logsOf('provider.catalog_refreshed')).toEqual([])
  })

  it('keeps a dimension probed while its fetch ran', async () => {
    await storeProviders([
      { ...LOCAL, cachedModels: [{ id: 'nomic-embed-text', capabilities: { embedding: true } }] },
    ])
    const pending = deferFetch()
    const refreshing = refreshProviderCatalog('prov_local', ctx())
    await vi.waitFor(() => expect(pending).toHaveLength(1))

    await recordProviderEmbeddingDim('prov_local', 'nomic-embed-text', 768, ctx())
    pending[0].answer(json({ data: [{ id: 'nomic-embed-text' }] }))

    expect(await refreshing).toEqual({ ok: true, count: 1 })
    expect(stored('prov_local')?.cachedModels).toEqual([
      { id: 'nomic-embed-text', capabilities: { embedding: true, embeddingDim: 768 } },
    ])
  })

  it('keeps the stored window, tool flag, dimension and tagged-block flag the server leaves out', async () => {
    const cachedModels = [
      {
        id: 'seed/narrative',
        capabilities: { contextWindow: 32_768, toolCalling: true, taggedBlockReliable: true },
      },
      { id: 'nomic-embed-text', capabilities: { embedding: true, embeddingDim: 768 } },
    ]
    await storeProviders([{ ...LOCAL, cachedModels }])
    stubFetch(() => json({ data: [{ id: 'seed/narrative' }, { id: 'nomic-embed-text' }] }))

    expect(await refreshProviderCatalog('prov_local', ctx())).toEqual({ ok: true, count: 2 })

    expect(stored('prov_local')?.cachedModels).toEqual(cachedModels)
  })

  it('lets a configuration error through, fetching and logging nothing', async () => {
    const endpointless: ProviderInstance = {
      id: 'prov_local',
      type: 'openai-compatible',
      displayName: 'Local',
      apiKey: 'sk-stored-key',
      favoriteModelIds: [],
    }
    await storeProviders([endpointless])
    const requests = stubFetch(() => json({ data: [] }))

    await expect(refreshProviderCatalog('prov_local', ctx())).rejects.toThrow(
      'requires an endpoint',
    )

    expect(requests).toEqual([])
    expect(logsOf('provider.catalog_refresh_failed')).toEqual([])
  })

  it('throws a failed write', async () => {
    await storeProviders([LOCAL])
    stubFetch(() => json({ data: [{ id: 'm-a' }] }))
    vi.mocked(updateProvider).mockRejectedValueOnce(new Error('disk I/O error'))

    await expect(refreshProviderCatalog('prov_local', ctx())).rejects.toThrow('disk I/O error')

    expect(stored('prov_local')?.cachedAt).toBeUndefined()
  })
})
