import type { LanguageModelUsage } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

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
  type DbCtx,
  type ModelProfile,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { __resetHttpCallKnownSecrets, redactHeaderValue, redactHeaders } from '@/lib/diagnostics'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { commitAppSettingsOps, type AppSettingsOp } from './commit-ops'
import { deleteProfile } from './profiles'
import { updateProvider } from './providers'

const PROV_1: ProviderInstance = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-local-key',
  endpoint: 'http://x/v1',
  favoriteModelIds: ['m1'],
  customModelIds: ['custom-1'],
  cachedModels: [{ id: 'm1', capabilities: { contextWindow: 8192 } }, { id: 'custom-1' }],
  cachedAt: 1000,
  contextWindowOverrides: { m1: 4096 },
  capabilityOverrides: { m1: { toolCalling: false } },
  customHeaders: { 'X-A': 'a', 'X-B': 'b' },
  embedBatchTokenLimit: 8192,
}

// A native type: no endpoint stored.
const PROV_2: ProviderInstance = {
  id: 'prov-2',
  type: 'anthropic',
  displayName: 'Claude',
  apiKey: 'sk-ant-key',
  favoriteModelIds: [],
  cachedModels: [{ id: 'claude-x' }],
  cachedAt: 2000,
}

const NARRATIVE: ModelProfile = {
  id: 'prof-n',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: 'prov-1', modelId: 'm1' },
}

const AGENT_A: ModelProfile = {
  id: 'prof-a',
  kind: 'agent',
  name: 'Agent A',
  modelRef: { providerId: 'prov-1', modelId: 'm1' },
  temperature: 0.5,
}

const AGENT_B: ModelProfile = { id: 'prof-b', kind: 'agent', name: 'Agent B' }

let t: Awaited<ReturnType<typeof createTestDb>>
let ctx: DbCtx

beforeEach(async () => {
  t = await createTestDb()
  ctx = { db: t.db, runInTransaction: t.runInTransaction }
  await t.db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    providers: [PROV_1, PROV_2],
    profiles: [NARRATIVE, AGENT_A, AGENT_B],
    assignments: { classifier: 'prof-a', suggestion: 'prof-a' },
    defaultProviderId: 'prov-1',
  })
  await rehydrateAppSettings(t.db)
})

afterEach(() => {
  resetAllStores()
})

// Every column as SQLite stores it, JSON columns as their text: equal means byte-identical.
function rawRow(): Record<string, unknown> {
  return t.sqlite
    .prepare('SELECT * FROM app_settings WHERE id = ?')
    .get(APP_SETTINGS_SINGLETON_ID) as Record<string, unknown>
}

function rowColumn<T>(name: 'providers' | 'profiles' | 'assignments'): T {
  return JSON.parse(rawRow()[name] as string) as T
}

function rowProvider(id: string): ProviderInstance {
  const found = rowColumn<ProviderInstance[]>('providers').find((p) => p.id === id)
  if (found === undefined) throw new Error(`The row holds no provider ${id}`)
  return found
}

function rowProfile(id: string): ModelProfile {
  const found = rowColumn<ModelProfile[]>('profiles').find((p) => p.id === id)
  if (found === undefined) throw new Error(`The row holds no profile ${id}`)
  return found
}

function storeProvider(id: string): ProviderInstance {
  const found = appSettingsStore.getAppSettings().providers.find((p) => p.id === id)
  if (found === undefined) throw new Error(`The store holds no provider ${id}`)
  return found
}

const commit = (ops: readonly AppSettingsOp[]): Promise<void> => commitAppSettingsOps(ops, ctx)

const rename = (providerId: string, displayName: string): AppSettingsOp => ({
  kind: 'patch-provider',
  providerId,
  patch: { set: { displayName } },
})

// An unparseable value in a column no op touches: the write lands, the re-read is config-corrupt.
function breakTheReRead(): void {
  t.sqlite.exec(`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
}

// Records each transaction and each select, the store's re-read among them, in order.
function recordingCtx(): { ctx: DbCtx; events: string[] } {
  const events: string[] = []
  const db = new Proxy(t.db, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown
      if (typeof value !== 'function') return value
      if (prop !== 'select') return value.bind(target) as unknown
      return (...args: unknown[]) => {
        events.push('select')
        return (value as (...a: unknown[]) => unknown).apply(target, args)
      }
    },
  })
  return {
    events,
    ctx: {
      db,
      runInTransaction: async (ops) => {
        events.push('transaction')
        await t.runInTransaction(ops)
      },
    },
  }
}

describe('commitAppSettingsOps', () => {
  it('writes and re-reads nothing for an empty list', async () => {
    const before = rawRow()
    const { ctx: recorded, events } = recordingCtx()
    await commitAppSettingsOps([], recorded)
    expect(events).toEqual([])
    expect(rawRow()).toEqual(before)
  })

  it('lands a provider patch, a profile patch and two slots in one transaction, then one re-read', async () => {
    const { ctx: recorded, events } = recordingCtx()
    await commitAppSettingsOps(
      [
        rename('prov-1', 'Renamed'),
        { kind: 'patch-profile', profileId: 'prof-a', patch: { set: { temperature: 1.1 } } },
        { kind: 'set-assignment', agent: 'lore-mgmt', profileId: 'prof-b' },
        { kind: 'set-assignment', agent: 'suggestion', profileId: null },
      ],
      recorded,
    )
    expect(events).toEqual(['transaction', 'select'])
    expect(rowProvider('prov-1').displayName).toBe('Renamed')
    expect(rowProfile('prof-a').temperature).toBe(1.1)
    expect(rowColumn('assignments')).toStrictEqual({ classifier: 'prof-a', 'lore-mgmt': 'prof-b' })
    expect(appSettingsStore.getAppSettings().assignments).toStrictEqual({
      classifier: 'prof-a',
      'lore-mgmt': 'prof-b',
    })
    expect(storeProvider('prov-1').displayName).toBe('Renamed')
  })

  it("writes only the slot an op names, so a slot reassigned in the row since the store's read keeps its value", async () => {
    t.sqlite.exec(
      `UPDATE app_settings SET assignments = json_set(assignments, '$.suggestion', 'prof-b')`,
    )
    await commit([{ kind: 'set-assignment', agent: 'classifier', profileId: 'prof-b' }])
    expect(rowColumn('assignments')).toStrictEqual({ classifier: 'prof-b', suggestion: 'prof-b' })
  })

  it('removes endpoint, customHeaders and embedBatchTokenLimit from the row and the store', async () => {
    await commit([
      {
        kind: 'patch-provider',
        providerId: 'prov-1',
        patch: { remove: ['endpoint', 'customHeaders', 'embedBatchTokenLimit'] },
      },
    ])
    for (const held of [rowProvider('prov-1'), storeProvider('prov-1')]) {
      expect(held.displayName).toBe('Local')
      expect(Object.keys(held)).not.toContain('endpoint')
      expect(Object.keys(held)).not.toContain('customHeaders')
      expect(Object.keys(held)).not.toContain('embedBatchTokenLimit')
    }
  })

  it('replaces custom headers whole', async () => {
    await commit([
      {
        kind: 'patch-provider',
        providerId: 'prov-1',
        patch: { set: { customHeaders: { 'X-A': 'a' } } },
      },
    ])
    expect(rowProvider('prov-1').customHeaders).toStrictEqual({ 'X-A': 'a' })
  })

  it("writes a profile's customJson whole, its nulls and empty objects kept", async () => {
    await commit([
      {
        kind: 'patch-profile',
        profileId: 'prof-a',
        patch: { set: { customJson: { a: null, b: { c: 1 } } } },
      },
    ])
    expect(rowProfile('prof-a').customJson).toStrictEqual({ a: null, b: { c: 1 } })
    await commit([
      { kind: 'patch-profile', profileId: 'prof-a', patch: { set: { customJson: { b: {} } } } },
    ])
    expect(rowProfile('prof-a').customJson).toStrictEqual({ b: {} })
  })

  it("removes a profile's model", async () => {
    await commit([{ kind: 'patch-profile', profileId: 'prof-a', patch: { remove: ['modelRef'] } }])
    expect(rowProfile('prof-a').name).toBe('Agent A')
    expect(Object.keys(rowProfile('prof-a'))).not.toContain('modelRef')
  })

  it.each<[string, AppSettingsOp]>([
    [
      'a remove naming a required key',
      { kind: 'patch-profile', profileId: 'prof-a', patch: { remove: ['name'] } as never },
    ],
    [
      'a set naming a key the patch type lacks',
      {
        kind: 'patch-provider',
        providerId: 'prov-1',
        patch: { set: { favoriteModelIds: ['m9'] } } as never,
      },
    ],
    [
      'a set of a header name desktop drops',
      {
        kind: 'patch-provider',
        providerId: 'prov-1',
        patch: { set: { customHeaders: { 'X-A': 'a', Cookie: 'session=1' } } },
      },
    ],
  ])('refuses %s before any SQL, every column byte-identical', async (_label, bad) => {
    const before = rawRow()
    const { ctx: recorded, events } = recordingCtx()
    await expect(
      commitAppSettingsOps([rename('prov-1', 'Renamed'), bad], recorded),
    ).rejects.toThrow()
    expect(events).toEqual([])
    expect(rawRow()).toEqual(before)
  })

  it.each<[string, AppSettingsOp, { missingProviderIds: string[]; missingProfileIds: string[] }]>([
    [
      'a patch of an absent provider',
      rename('prov-gone', 'X'),
      { missingProviderIds: ['prov-gone'], missingProfileIds: [] },
    ],
    [
      'a patch of an absent profile',
      { kind: 'patch-profile', profileId: 'prof-gone', patch: { set: { name: 'X' } } },
      { missingProviderIds: [], missingProfileIds: ['prof-gone'] },
    ],
    [
      'a slot assigned to an absent profile',
      { kind: 'set-assignment', agent: 'lore-mgmt', profileId: 'prof-gone' },
      { missingProviderIds: [], missingProfileIds: ['prof-gone'] },
    ],
    [
      'a modelRef naming an absent provider',
      {
        kind: 'patch-profile',
        profileId: 'prof-a',
        patch: { set: { modelRef: { providerId: 'prov-gone', modelId: 'm1' } } },
      },
      { missingProviderIds: ['prov-gone'], missingProfileIds: [] },
    ],
  ])(
    'refuses %s with AppSettingsStaleReferenceError, nothing written',
    async (_label, op, missing) => {
      const before = rawRow()
      const { ctx: recorded, events } = recordingCtx()
      await expect(commitAppSettingsOps([op], recorded)).rejects.toMatchObject({
        name: 'AppSettingsStaleReferenceError',
        ...missing,
      })
      expect(events).toEqual([])
      expect(rawRow()).toEqual(before)
    },
  )

  it('names every missing id in one error', async () => {
    await expect(
      commit([
        rename('prov-gone', 'X'),
        { kind: 'set-assignment', agent: 'lore-mgmt', profileId: 'prof-gone' },
        rename('prov-gone-2', 'Y'),
      ]),
    ).rejects.toMatchObject({
      name: 'AppSettingsStaleReferenceError',
      missingProviderIds: ['prov-gone', 'prov-gone-2'],
      missingProfileIds: ['prof-gone'],
    })
  })

  it('reports a stale reference before an invalid patch earlier in the list', async () => {
    const before = rawRow()
    await expect(
      commit([
        {
          kind: 'patch-provider',
          providerId: 'prov-1',
          patch: { set: { displayName: 1 as never } },
        },
        { kind: 'set-assignment', agent: 'lore-mgmt', profileId: 'prof-gone' },
      ]),
    ).rejects.toMatchObject({
      name: 'AppSettingsStaleReferenceError',
      missingProfileIds: ['prof-gone'],
    })
    expect(rawRow()).toEqual(before)
  })

  it('throws AppSettingsStaleStoreError when the write lands and the re-read fails', async () => {
    breakTheReRead()
    await expect(commit([rename('prov-1', 'Renamed')])).rejects.toMatchObject({
      name: 'AppSettingsStaleStoreError',
    })
    expect(rowProvider('prov-1').displayName).toBe('Renamed')
  })

  it('lands a rename and then a key change on one provider in one list', async () => {
    await commit([
      rename('prov-1', 'Renamed'),
      { kind: 'patch-provider', providerId: 'prov-1', patch: { set: { apiKey: 'sk-new-key' } } },
    ])
    expect(rowProvider('prov-1')).toMatchObject({ displayName: 'Renamed', apiKey: 'sk-new-key' })
  })
})

describe('updateProvider', () => {
  it('commits one provider patch', async () => {
    await updateProvider(
      'prov-1',
      { set: { displayName: 'Renamed' }, remove: ['customHeaders'] },
      ctx,
    )
    const stored = rowProvider('prov-1')
    expect(stored.displayName).toBe('Renamed')
    expect(Object.keys(stored)).not.toContain('customHeaders')
    expect(storeProvider('prov-1')).toStrictEqual(stored)
  })

  it('refuses a provider the store does not hold, writing nothing', async () => {
    const before = rawRow()
    await expect(
      updateProvider('prov-gone', { set: { displayName: 'X' } }, ctx),
    ).rejects.toMatchObject({
      name: 'AppSettingsStaleReferenceError',
      missingProviderIds: ['prov-gone'],
    })
    expect(rawRow()).toEqual(before)
  })
})

describe('the endpoint wipe', () => {
  const USER_FIELDS = {
    favoriteModelIds: PROV_1.favoriteModelIds,
    customModelIds: PROV_1.customModelIds,
    contextWindowOverrides: PROV_1.contextWindowOverrides,
    capabilityOverrides: PROV_1.capabilityOverrides,
  }

  // Reported input far under the estimate: a suspected truncation, noticed once per provider+model.
  const LOW_USAGE: LanguageModelUsage = {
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

  let sink: Mock<(notice: TruncationNotice) => void>

  beforeEach(() => {
    sink = vi.fn<(notice: TruncationNotice) => void>()
    configureTruncationNotice(sink)
  })

  afterEach(() => {
    __resetTruncationCheck()
  })

  function suspectTruncation(providerId: string): void {
    checkInputTokens({
      usage: LOW_USAGE,
      estimate: 100,
      providerId,
      modelId: 'm1',
      providerType: 'openai-compatible',
    })
  }

  const setEndpoint = (providerId: string, endpoint: string): AppSettingsOp => ({
    kind: 'patch-provider',
    providerId,
    patch: { set: { endpoint } },
  })

  function expectCacheCleared(provider: ProviderInstance): void {
    expect(provider).toMatchObject(USER_FIELDS)
    expect(Object.keys(provider)).not.toContain('cachedModels')
    expect(Object.keys(provider)).not.toContain('cachedAt')
  }

  // The store still holds http://x/v1.
  function moveRowEndpointTo(endpoint: string): void {
    t.sqlite.exec(
      `UPDATE app_settings SET providers = json_set(providers, '$[0].endpoint', '${endpoint}')`,
    )
  }

  it('keeps the cache when the normalized endpoint is unchanged', async () => {
    await commit([setEndpoint('prov-1', 'http://x/v1/ ')])
    const stored = rowProvider('prov-1')
    expect(stored.endpoint).toBe('http://x/v1/ ')
    expect(stored.cachedModels).toStrictEqual(PROV_1.cachedModels)
    expect(stored.cachedAt).toBe(1000)
  })

  it.each<[string, AppSettingsOp]>([
    ['changed', setEndpoint('prov-1', 'http://y/v1')],
    ['removed', { kind: 'patch-provider', providerId: 'prov-1', patch: { remove: ['endpoint'] } }],
  ])('clears the cache and keeps the user fields when the endpoint is %s', async (_label, op) => {
    await commit([op])
    expectCacheCleared(rowProvider('prov-1'))
    expect(rowProvider('prov-2').cachedModels).toStrictEqual(PROV_2.cachedModels)
  })

  it("clears the cache when the row's endpoint moved on since the store's read", async () => {
    moveRowEndpointTo('http://y/v1')
    await commit([setEndpoint('prov-1', 'http://x/v1/')])
    const stored = rowProvider('prov-1')
    expect(stored.endpoint).toBe('http://x/v1/')
    expectCacheCleared(stored)
  })

  it("clears the cache when the row lost its endpoint since the store's read", async () => {
    t.sqlite.exec(`UPDATE app_settings SET providers = json_remove(providers, '$[0].endpoint')`)
    await commit([setEndpoint('prov-1', 'http://x/v1/')])
    const stored = rowProvider('prov-1')
    expect(stored.endpoint).toBe('http://x/v1/')
    expectCacheCleared(stored)
  })

  it("clears the cache of a provider stored with no endpoint when the row gained one since the store's read", async () => {
    t.sqlite.exec(
      `UPDATE app_settings SET providers = json_set(providers, '$[1].endpoint', 'http://z/v1')`,
    )
    await commit([setEndpoint('prov-2', '')])
    const stored = rowProvider('prov-2')
    expect(stored.endpoint).toBe('')
    expect(Object.keys(stored)).not.toContain('cachedModels')
    expect(Object.keys(stored)).not.toContain('cachedAt')
  })

  it("keeps the cache on a rename while the row's endpoint moved on", async () => {
    moveRowEndpointTo('http://y/v1')
    await commit([rename('prov-1', 'Renamed')])
    expect(rowProvider('prov-1').cachedModels).toStrictEqual(PROV_1.cachedModels)
  })

  it('keeps the cache of a provider with no endpoint patched to an empty one', async () => {
    await commit([setEndpoint('prov-2', '')])
    const stored = rowProvider('prov-2')
    expect(stored.endpoint).toBe('')
    expect(stored.cachedModels).toStrictEqual(PROV_2.cachedModels)
    expect(stored.cachedAt).toBe(2000)
  })

  it('re-arms the truncation notice for the provider whose endpoint changed, and no other', async () => {
    suspectTruncation('prov-1')
    suspectTruncation('prov-2')
    await commit([setEndpoint('prov-1', 'http://x/v1/')])
    suspectTruncation('prov-1')
    expect(sink).toHaveBeenCalledTimes(2)

    await commit([setEndpoint('prov-1', 'http://y/v1')])
    suspectTruncation('prov-1')
    suspectTruncation('prov-2')
    expect(sink.mock.calls.map(([notice]) => notice.providerId)).toEqual([
      'prov-1',
      'prov-2',
      'prov-1',
    ])
  })

  it('re-arms the notice once the batch lands, though the re-read then fails', async () => {
    suspectTruncation('prov-1')
    breakTheReRead()
    await expect(commit([setEndpoint('prov-1', 'http://y/v1')])).rejects.toMatchObject({
      name: 'AppSettingsStaleStoreError',
    })
    suspectTruncation('prov-1')
    expect(sink).toHaveBeenCalledTimes(2)
  })

  it('applies two endpoint changes on one provider in order: x to y and back clears the cache', async () => {
    suspectTruncation('prov-1')
    await commit([setEndpoint('prov-1', 'http://y/v1'), setEndpoint('prov-1', 'http://x/v1')])
    const stored = rowProvider('prov-1')
    expect(stored.endpoint).toBe('http://x/v1')
    expectCacheCleared(stored)
    suspectTruncation('prov-1')
    expect(sink).toHaveBeenCalledTimes(2)
  })

  it('judges a second endpoint op against the first: x to x/ and back keeps the cache', async () => {
    suspectTruncation('prov-1')
    await commit([setEndpoint('prov-1', 'http://x/v1/'), setEndpoint('prov-1', 'http://x/v1')])
    const stored = rowProvider('prov-1')
    expect(stored.endpoint).toBe('http://x/v1')
    expect(stored.cachedModels).toStrictEqual(PROV_1.cachedModels)
    expect(stored.cachedAt).toBe(1000)
    suspectTruncation('prov-1')
    expect(sink).toHaveBeenCalledTimes(1)
  })
})

describe('the in-batch reference guard', () => {
  // The row loses the element after the store's read; the store still holds it.
  function deleteFromRow(column: 'providers' | 'profiles', id: string): void {
    t.sqlite.exec(
      `UPDATE app_settings SET ${column} = (SELECT json_group_array(json(value)) FROM json_each(${column}) WHERE json_extract(value, '$.id') <> '${id}')`,
    )
  }

  function storeIds(column: 'providers' | 'profiles'): string[] {
    const held = appSettingsStore.getAppSettings()
    return column === 'providers' ? held.providers.map((p) => p.id) : held.profiles.map((p) => p.id)
  }

  it.each<
    [
      string,
      'providers' | 'profiles',
      string,
      AppSettingsOp,
      { missingProviderIds: string[]; missingProfileIds: string[] },
    ]
  >([
    [
      'a slot assigned to a profile',
      'profiles',
      'prof-b',
      { kind: 'set-assignment', agent: 'lore-mgmt', profileId: 'prof-b' },
      { missingProviderIds: [], missingProfileIds: ['prof-b'] },
    ],
    [
      'a modelRef naming a provider',
      'providers',
      'prov-2',
      {
        kind: 'patch-profile',
        profileId: 'prof-a',
        patch: { set: { modelRef: { providerId: 'prov-2', modelId: 'claude-x' } } },
      },
      { missingProviderIds: ['prov-2'], missingProfileIds: [] },
    ],
    [
      'a patch of a provider',
      'providers',
      'prov-2',
      rename('prov-2', 'Renamed'),
      { missingProviderIds: ['prov-2'], missingProfileIds: [] },
    ],
  ])(
    'refuses %s deleted since the store read, the row unchanged and the store reloaded',
    async (_label, column, id, op, missing) => {
      deleteFromRow(column, id)
      expect(storeIds(column)).toContain(id)
      const before = rawRow()

      await expect(commit([op])).rejects.toMatchObject({
        name: 'AppSettingsStaleReferenceError',
        ...missing,
      })

      expect(rawRow()).toEqual(before)
      expect(storeIds(column)).not.toContain(id)
    },
  )

  it('rethrows a batch failure that no missing reference explains', async () => {
    const failing: DbCtx = {
      db: t.db,
      runInTransaction: () => Promise.reject(new Error('disk I/O error')),
    }
    const before = rawRow()
    await expect(
      commitAppSettingsOps(
        [{ kind: 'set-assignment', agent: 'lore-mgmt', profileId: 'prof-b' }],
        failing,
      ),
    ).rejects.toMatchObject({ name: 'Error', message: 'disk I/O error' })
    expect(rawRow()).toEqual(before)
  })
})

describe('commitAppSettingsOps — profile names', () => {
  const renameProfile = (profileId: string, name: string): AppSettingsOp => ({
    kind: 'patch-profile',
    profileId,
    patch: { set: { name } },
  })

  const rowNames = () => rowColumn<ModelProfile[]>('profiles').map((p) => [p.id, p.name])

  it("refuses a rename to another profile's name, trimmed and ignoring case, writing nothing", async () => {
    const before = rawRow()

    await expect(commit([renameProfile('prof-a', ' agent B ')])).rejects.toMatchObject({
      name: 'ProfileNameTakenError',
      names: [' agent B '],
    })

    expect(rawRow()).toEqual(before)
  })

  it('refuses a rename to a name the row took after the store read it, and reloads the store', async () => {
    t.sqlite.exec(`UPDATE app_settings SET profiles = json_set(profiles, '$[2].name', 'Scout')`)
    const before = rawRow()

    await expect(commit([renameProfile('prof-a', 'scout')])).rejects.toMatchObject({
      name: 'ProfileNameTakenError',
      names: ['scout'],
    })

    expect(rawRow()).toEqual(before)
    expect(appSettingsStore.getAppSettings().profiles.map((p) => p.name)).toEqual([
      'Narrative',
      'Agent A',
      'Scout',
    ])
  })

  it('writes two profiles swapping names in one commit', async () => {
    await commit([renameProfile('prof-a', 'Agent B'), renameProfile('prof-b', 'Agent A')])

    expect(rowNames()).toEqual([
      ['prof-n', 'Narrative'],
      ['prof-a', 'Agent B'],
      ['prof-b', 'Agent A'],
    ])
  })

  it("writes a rename that only changes the case of the profile's own name", async () => {
    await commit([renameProfile('prof-a', 'AGENT A')])

    expect(rowProfile('prof-a').name).toBe('AGENT A')
  })

  it('judges only the names the commit writes, not a clash it leaves alone', async () => {
    t.sqlite.exec(`UPDATE app_settings SET profiles = json_set(profiles, '$[2].name', 'agent a')`)
    expect(await rehydrateAppSettings(t.db)).toEqual({ status: 'ok' })

    await commit([renameProfile('prof-n', 'Story')])

    expect(rowNames()).toEqual([
      ['prof-n', 'Story'],
      ['prof-a', 'Agent A'],
      ['prof-b', 'agent a'],
    ])
  })

  it('names the later of two renames of one profile, which the batch leaves', async () => {
    const before = rawRow()

    await expect(
      commit([renameProfile('prof-a', 'Scout'), renameProfile('prof-a', 'agent b')]),
    ).rejects.toMatchObject({ name: 'ProfileNameTakenError', names: ['agent b'] })

    expect(rawRow()).toEqual(before)
  })

  it('names, of a swap with a third rename onto one of its names, only the clashing pair', async () => {
    const before = rawRow()

    await expect(
      commit([
        renameProfile('prof-a', 'Agent B'),
        renameProfile('prof-b', 'Agent A'),
        renameProfile('prof-n', 'agent a'),
      ]),
    ).rejects.toMatchObject({ name: 'ProfileNameTakenError', names: ['Agent A', 'agent a'] })

    expect(rawRow()).toEqual(before)
  })
})

describe('the redaction set, through updateProvider', () => {
  const NEW_KEY = 'sk-rotated-key-0002'

  beforeEach(async () => {
    __resetHttpCallKnownSecrets()
    expect(await rehydrateAppSettings(t.db)).toEqual({ status: 'ok' })
  })
  afterEach(() => {
    __resetHttpCallKnownSecrets()
  })

  it('keeps the replaced key redacted beside the new one, and hides a new custom header by name', async () => {
    expect(redactHeaderValue('Bearer sk-local-key')).toBe('***')
    expect(redactHeaderValue(`Bearer ${NEW_KEY}`)).toBe(`Bearer ${NEW_KEY}`)
    expect(redactHeaders({ 'x-proxy-auth': 'on' })).toEqual({ 'x-proxy-auth': 'on' })

    await updateProvider(
      'prov-1',
      { set: { apiKey: NEW_KEY, customHeaders: { 'X-Proxy-Auth': 'on' } } },
      ctx,
    )

    expect(storeProvider('prov-1').apiKey).toBe(NEW_KEY)
    expect(redactHeaderValue('Bearer sk-local-key')).toBe('***')
    expect(redactHeaderValue(`Bearer ${NEW_KEY}`)).toBe('***')
    expect(redactHeaders({ 'x-proxy-auth': 'on' })).toEqual({ 'x-proxy-auth': '***' })
  })
})

describe('deleteProfile, then a commit (Definition of done, Profiles)', () => {
  it('leaves classifier and suggestion unset after a commit that changes only lore-mgmt', async () => {
    expect(
      await deleteProfile('prof-a', { liveAgents: ['classifier', 'suggestion'] }, ctx),
    ).toStrictEqual({
      status: 'deleted',
      unsetAgents: ['classifier', 'suggestion'],
    })

    await commit([{ kind: 'set-assignment', agent: 'lore-mgmt', profileId: 'prof-b' }])

    expect(rowColumn('assignments')).toStrictEqual({ 'lore-mgmt': 'prof-b' })
    expect(appSettingsStore.getAppSettings().assignments).toStrictEqual({ 'lore-mgmt': 'prof-b' })
  })
})
