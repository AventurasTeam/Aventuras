import { eq, sql } from 'drizzle-orm'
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
  __resetHttpCallKnownSecrets,
} from '@/lib/diagnostics'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { refreshCatalogsAtLaunch, refreshProviderCatalog } from './catalog-refresh'
import { storeModelCatalog } from './catalog-store'
import { recordProviderEmbeddingDim, updateProvider } from './providers'

// Both call through: a case makes one write throw; the refresh never calls updateProvider.
vi.mock('./catalog-store', { spy: true })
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
  __resetHttpCallKnownSecrets()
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
  [
    'a 200 whose rows carry no id',
    () => json({ data: [{ model: 'm-a' }, { model: 'm-b' }] }),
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
      { id: 'm-a', capabilities: { contextWindow: 8192 }, listed: true },
      { id: 'nomic-embed-text', capabilities: { embedding: true }, listed: true },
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
    expect(logsOf('provider.catalog_refresh_failed')).toEqual([])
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
    expect(logsOf('provider.catalog_refresh_failed')).toEqual([])
  })

  it('keeps a dimension stored before its fetch landed', async () => {
    await storeProviders([
      { ...LOCAL, cachedModels: [{ id: 'nomic-embed-text', capabilities: { embedding: true } }] },
    ])
    const pending = deferFetch()
    const refreshing = refreshProviderCatalog('prov_local', ctx())
    await vi.waitFor(() => expect(pending).toHaveLength(1))

    await recordProviderEmbeddingDim(
      {
        providerId: 'prov_local',
        modelId: 'nomic-embed-text',
        embeddingDim: 768,
        endpoint: LOCAL.endpoint,
      },
      ctx(),
    )
    pending[0].answer(json({ data: [{ id: 'nomic-embed-text' }] }))

    expect(await refreshing).toEqual({ ok: true, count: 1 })
    expect(stored('prov_local')?.cachedModels).toEqual([
      {
        id: 'nomic-embed-text',
        capabilities: { embedding: true, embeddingDim: 768 },
        listed: true,
      },
    ])
  })

  it('keeps the stored window, tool flag and dimension the server leaves out', async () => {
    const cachedModels = [
      {
        id: 'seed/narrative',
        capabilities: { contextWindow: 32_768, toolCalling: true },
      },
      { id: 'nomic-embed-text', capabilities: { embedding: true, embeddingDim: 768 } },
    ]
    await storeProviders([{ ...LOCAL, cachedModels }])
    stubFetch(() => json({ data: [{ id: 'seed/narrative' }, { id: 'nomic-embed-text' }] }))

    expect(await refreshProviderCatalog('prov_local', ctx())).toEqual({ ok: true, count: 2 })

    expect(stored('prov_local')?.cachedModels).toEqual(
      cachedModels.map((model) => ({ ...model, listed: true })),
    )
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
    vi.mocked(storeModelCatalog).mockRejectedValueOnce(new Error('disk I/O error'))

    await expect(refreshProviderCatalog('prov_local', ctx())).rejects.toThrow('disk I/O error')

    expect(stored('prov_local')?.cachedAt).toBeUndefined()
  })

  it('stores through storeModelCatalog alone, handing it the endpoint it fetched from', async () => {
    await storeProviders([LOCAL])
    stubFetch(() => json({ data: [{ id: 'm-a', max_model_len: 8192 }] }))
    const refreshCtx = ctx()

    expect(await refreshProviderCatalog('prov_local', refreshCtx)).toEqual({ ok: true, count: 1 })

    expect(storeModelCatalog).toHaveBeenCalledOnce()
    expect(storeModelCatalog).toHaveBeenCalledWith(
      'prov_local',
      {
        endpoint: 'http://stored.test/v1',
        models: [{ id: 'm-a', capabilities: { contextWindow: 8192 } }],
        fetchedAt: expect.any(Number),
      },
      refreshCtx,
    )
    expect(updateProvider).not.toHaveBeenCalled()
  })

  it('is superseded and writes nothing when the endpoint changes while its fetch runs', async () => {
    await storeProviders([{ ...LOCAL, cachedModels: [{ id: 'old-model' }], cachedAt: 1 }])
    const pending = deferFetch()
    const refreshing = refreshProviderCatalog('prov_local', ctx())
    await vi.waitFor(() => expect(pending).toHaveLength(1))

    const moved: ProviderInstance = { ...LOCAL, endpoint: 'http://moved.test/v1' }
    await storeProviders([moved])
    pending[0].answer(json({ data: [{ id: 'm-a' }] }))

    expect(await refreshing).toEqual({ ok: false, kind: 'superseded' })
    // The endpoint read before the fetch, not the one the store holds by the time it answers.
    expect(storeModelCatalog).toHaveBeenCalledWith(
      'prov_local',
      expect.objectContaining({ endpoint: 'http://stored.test/v1' }),
      expect.anything(),
    )
    expect(stored('prov_local')).toEqual(moved)
    expect(logsOf('provider.catalog_refreshed')).toEqual([])
    expect(logsOf('provider.catalog_refresh_failed')).toEqual([])
  })

  it("keeps a probe's embedding and dimension on a model the id pattern doesn't flag", async () => {
    const probed = { id: 'bge-m3', capabilities: { embedding: true, embeddingDim: 1024 } }
    await storeProviders([{ ...LOCAL, cachedModels: [probed] }])
    stubFetch(() => json({ data: [{ id: 'bge-m3' }] }))

    expect(await refreshProviderCatalog('prov_local', ctx())).toEqual({ ok: true, count: 1 })

    expect(stored('prov_local')?.cachedModels).toEqual([{ ...probed, listed: true }])
  })

  it('lets a stale-store error through unwrapped, with the list on disk', async () => {
    await storeProviders([LOCAL])
    // The re-read fails while the providers column still lands: the schema rejects this density.
    await db.run(sql`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
    stubFetch(() => json({ data: [{ id: 'm-a' }] }))

    await expect(refreshProviderCatalog('prov_local', ctx())).rejects.toHaveProperty(
      'name',
      'AppSettingsStaleStoreError',
    )

    const [row] = await db.select({ providers: appSettings.providers }).from(appSettings)
    expect(row.providers[0].cachedModels).toEqual([{ id: 'm-a', listed: true }])
    expect(row.providers[0].cachedAt).toEqual(expect.any(Number))
    expect(logsOf('provider.catalog_refreshed')).toEqual([])
  })
})

describe('refreshCatalogsAtLaunch', () => {
  const ONE: ProviderInstance = {
    ...LOCAL,
    id: 'prov_one',
    apiKey: 'sk-launch-one',
    endpoint: 'http://one.test/v1',
  }
  const TWO: ProviderInstance = {
    ...LOCAL,
    id: 'prov_two',
    apiKey: 'sk-launch-two',
    endpoint: 'http://two.test/v1',
  }

  // A macrotask: a loop that didn't wait would have sent its next request by then.
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 10))
  const modelIds = (id: string) => stored(id)?.cachedModels?.map((model) => model.id)

  it('refreshes one provider at a time in stored order, each after the last has stored its list', async () => {
    await storeProviders([ONE, TWO])
    const pending = deferFetch()
    const run = refreshCatalogsAtLaunch(ctx())

    await vi.waitFor(() => expect(pending).toHaveLength(1))
    await settle()
    expect(pending.map(({ request }) => request.url)).toEqual(['http://one.test/v1/models'])

    pending[0].answer(json({ data: [{ id: 'one-model' }] }))
    await vi.waitFor(() => expect(pending).toHaveLength(2))
    expect(modelIds('prov_one')).toEqual(['one-model'])
    expect(pending[1].request.url).toBe('http://two.test/v1/models')

    pending[1].answer(json({ data: [{ id: 'two-model' }] }))
    await run
    expect(modelIds('prov_two')).toEqual(['two-model'])
  })

  it('skips an endpoint-less OpenAI-compatible provider and a keyless one whose catalog needs a key', async () => {
    const provider = (
      id: string,
      type: ProviderInstance['type'],
      fields: Partial<ProviderInstance> = {},
    ): ProviderInstance => ({
      id,
      type,
      displayName: id,
      apiKey: '',
      favoriteModelIds: [],
      ...fields,
    })
    await storeProviders([
      provider('oc-no-endpoint', 'openai-compatible', { apiKey: 'sk-oc-key' }),
      provider('oc-blank-endpoint', 'openai-compatible', { apiKey: 'sk-oc-key', endpoint: '   ' }),
      provider('oc-slash-endpoint', 'openai-compatible', { apiKey: 'sk-oc-key', endpoint: '/' }),
      provider('oc-slashes-endpoint', 'openai-compatible', {
        apiKey: 'sk-oc-key',
        endpoint: ' // ',
      }),
      provider('anthropic-keyless', 'anthropic'),
      provider('openai-keyless', 'openai'),
      provider('google-keyless', 'google'),
      provider('anthropic-keyed', 'anthropic', { apiKey: 'sk-ant-key' }),
      provider('openrouter-keyless', 'openrouter'),
      provider('nanogpt-keyless', 'nanogpt'),
      provider('nim-keyless', 'nvidia-nim'),
      provider('oc-keyless', 'openai-compatible', { endpoint: 'http://local.test/v1' }),
    ])
    const requests = stubFetch(() => json({ data: [] }))

    await refreshCatalogsAtLaunch(ctx())

    expect(requests.map((request) => new URL(request.url).host)).toEqual([
      'api.anthropic.com',
      'openrouter.ai',
      'nano-gpt.com',
      'integrate.api.nvidia.com',
      'local.test',
    ])
    expect(
      appSettingsStore
        .getAppSettings()
        .providers.filter((p) => p.cachedAt !== undefined)
        .map((p) => p.id),
    ).toEqual([
      'anthropic-keyed',
      'openrouter-keyless',
      'nanogpt-keyless',
      'nim-keyless',
      'oc-keyless',
    ])
    // A skip that let an endpoint-less provider through would log its configuration error here.
    expect(logsOf('provider.catalog_refresh_failed')).toEqual([])
  })

  it('logs a refresh that throws, redacted, and goes on to the next provider', async () => {
    await storeProviders([ONE, TWO])
    stubFetch(() => json({ data: [{ id: 'listed' }] }))
    vi.mocked(storeModelCatalog).mockRejectedValueOnce(new Error('write failed for sk-launch-one'))

    await expect(refreshCatalogsAtLaunch(ctx())).resolves.toBeUndefined()

    expect(logsOf('provider.catalog_refresh_failed')).toEqual([
      { providerId: 'prov_one', type: 'openai-compatible', error: 'write failed for ***' },
    ])
    expect(stored('prov_one')?.cachedAt).toBeUndefined()
    expect(modelIds('prov_two')).toEqual(['listed'])
  })

  it('goes on to the next provider when one is removed while its fetch runs', async () => {
    await storeProviders([ONE, TWO])
    const pending = deferFetch()
    const run = refreshCatalogsAtLaunch(ctx())
    await vi.waitFor(() => expect(pending).toHaveLength(1))

    await storeProviders([TWO])
    pending[0].answer(json({ data: [{ id: 'one-model' }] }))
    await vi.waitFor(() => expect(pending).toHaveLength(2))
    pending[1].answer(json({ data: [{ id: 'two-model' }] }))

    await expect(run).resolves.toBeUndefined()
    expect(appSettingsStore.getAppSettings().providers.map((p) => p.id)).toEqual(['prov_two'])
    expect(modelIds('prov_two')).toEqual(['two-model'])
    expect(logsOf('provider.catalog_refresh_failed')).toEqual([])
  })

  it('passes over a provider removed before its turn and goes on to the next', async () => {
    const THREE: ProviderInstance = {
      ...LOCAL,
      id: 'prov_three',
      apiKey: 'sk-launch-three',
      endpoint: 'http://three.test/v1',
    }
    await storeProviders([ONE, TWO, THREE])
    const pending = deferFetch()
    const run = refreshCatalogsAtLaunch(ctx())
    await vi.waitFor(() => expect(pending).toHaveLength(1))

    await storeProviders([ONE, THREE])
    pending[0].answer(json({ data: [{ id: 'one-model' }] }))
    await vi.waitFor(() => expect(pending).toHaveLength(2))
    pending[1].answer(json({ data: [{ id: 'three-model' }] }))

    await expect(run).resolves.toBeUndefined()
    expect(pending.map(({ request }) => request.url)).toEqual([
      'http://one.test/v1/models',
      'http://three.test/v1/models',
    ])
    expect(modelIds('prov_three')).toEqual(['three-model'])
    expect(logsOf('provider.catalog_refresh_failed')).toEqual([])
  })

  it('goes on to the next provider after a fetch that fails', async () => {
    await storeProviders([ONE, TWO])
    stubFetch((request) =>
      new URL(request.url).host === 'one.test'
        ? json({ error: 'boom' }, 500)
        : json({ data: [{ id: 'two-model' }] }),
    )

    await expect(refreshCatalogsAtLaunch(ctx())).resolves.toBeUndefined()

    expect(stored('prov_one')?.cachedAt).toBeUndefined()
    expect(modelIds('prov_two')).toEqual(['two-model'])
    expect(logsOf('provider.catalog_refresh_failed')).toEqual([
      { providerId: 'prov_one', type: 'openai-compatible', kind: 'http', status: 500 },
    ])
  })

  it('skips a provider whose key is cleared after the loop starts, before its turn', async () => {
    const ANTHROPIC: ProviderInstance = {
      id: 'prov_anthropic',
      type: 'anthropic',
      displayName: 'Anthropic',
      apiKey: 'sk-ant-launch',
      favoriteModelIds: [],
    }
    await storeProviders([ONE, ANTHROPIC])
    const pending = deferFetch()
    const run = refreshCatalogsAtLaunch(ctx())
    await vi.waitFor(() => expect(pending).toHaveLength(1))

    await storeProviders([ONE, { ...ANTHROPIC, apiKey: '' }])
    pending[0].answer(json({ data: [{ id: 'one-model' }] }))
    await vi.waitFor(() => expect(modelIds('prov_one')).toEqual(['one-model']))
    await settle()

    expect(pending.map(({ request }) => request.url)).toEqual(['http://one.test/v1/models'])
    await expect(run).resolves.toBeUndefined()
    expect(stored('prov_anthropic')?.cachedAt).toBeUndefined()
  })

  it('stores each list through storeModelCatalog with the endpoint it fetched from', async () => {
    await storeProviders([ONE, TWO])
    stubFetch(() => json({ data: [{ id: 'listed' }] }))

    await refreshCatalogsAtLaunch(ctx())

    expect(
      vi
        .mocked(storeModelCatalog)
        .mock.calls.map(([providerId, fetched]) => [providerId, fetched.endpoint]),
    ).toEqual([
      ['prov_one', 'http://one.test/v1'],
      ['prov_two', 'http://two.test/v1'],
    ])
    expect(updateProvider).not.toHaveBeenCalled()
  })
})
