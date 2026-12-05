import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type DbCtx,
  type ModelProfile,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { commitAppSettingsOps, type AppSettingsOp } from './commit-ops'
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

// An unparseable value in a column no op touches: the write lands, the re-read reports config-corrupt.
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
    await rehydrateAppSettings(t.db)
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
