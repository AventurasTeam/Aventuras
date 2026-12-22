import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type ProviderInstance,
  type SqlOp,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import {
  AppSettingsNotSavedError,
  AppSettingsStaleReferenceError,
  AppSettingsStaleStoreError,
} from './errors'
import {
  appSettingsUpdateOp,
  persistAppSettingsOps,
  rehydrateOrThrowStale,
  runReferenceGuarded,
  sameIds,
} from './persist'
import { addProvider, setDefaultProvider } from './providers'

type TestDb = Awaited<ReturnType<typeof createTestDb>>
type Row = Record<string, unknown>

let t: TestDb

beforeEach(async () => {
  t = await createTestDb()
  await t.db.insert(appSettings).values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS })
  await rehydrateAppSettings(t.db)
})
afterEach(() => {
  resetAllStores()
})

const PROVIDER: ProviderInstance = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-test',
  endpoint: 'http://x/v1',
  favoriteModelIds: [],
}

function row(id: string = APP_SETTINGS_SINGLETON_ID): Row {
  return t.sqlite.prepare('SELECT * FROM app_settings WHERE id = ?').get(id) as Row
}

function ctx() {
  return { db: t.db, runInTransaction: t.runInTransaction }
}

// Store re-read fails while the writer's own columns still land: the schema rejects this density.
function corruptAppearance(): void {
  t.sqlite.exec(`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
}

// Counts the batches and the selects reaching the database (rehydrateAppSettings' re-read is one).
function counted(run: (ops: SqlOp[]) => Promise<void> = (ops) => t.runInTransaction(ops)) {
  let selects = 0
  const db = new Proxy(t.db, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown
      if (typeof value !== 'function') return value
      if (prop !== 'select') return value.bind(target)
      return (...args: unknown[]) => {
        selects += 1
        return (value as (...a: unknown[]) => unknown).apply(target, args)
      }
    },
  })
  const runInTransaction = vi.fn(run)
  return { ctx: { db, runInTransaction }, runInTransaction, selects: () => selects }
}

describe('AppSettingsStaleStoreError', () => {
  it('names itself, so a caller can tell a landed write from a failed one', () => {
    const error = new AppSettingsStaleStoreError()
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('AppSettingsStaleStoreError')
  })
})

describe('AppSettingsStaleReferenceError', () => {
  it('carries the missing ids and names each in its message', () => {
    const error = new AppSettingsStaleReferenceError({
      providerIds: ['prov-gone'],
      profileIds: ['prof-gone', 'prof-also-gone'],
    })
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('AppSettingsStaleReferenceError')
    expect(error.missingProviderIds).toEqual(['prov-gone'])
    expect(error.missingProfileIds).toEqual(['prof-gone', 'prof-also-gone'])
    expect(error.message).toContain('prov-gone')
    expect(error.message).toContain('prof-gone')
    expect(error.message).toContain('prof-also-gone')
  })

  it('reads an absent list as empty', () => {
    const error = new AppSettingsStaleReferenceError({ profileIds: ['prof-gone'] })
    expect(error.missingProviderIds).toEqual([])
    expect(error.missingProfileIds).toEqual(['prof-gone'])
  })
})

describe('appSettingsUpdateOp', () => {
  it('updates the singleton row and no other', async () => {
    await t.db.insert(appSettings).values({ id: 'other' })
    const other = row('other')

    await t.runInTransaction([appSettingsUpdateOp(t.db, { defaultProviderId: 'prov-1' })])

    expect(row().default_provider_id).toBe('prov-1')
    expect(row('other')).toEqual(other)
  })

  it('stamps updated_at with the time of the write', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
    onTestFinished(() => {
      vi.restoreAllMocks()
    })

    await t.runInTransaction([appSettingsUpdateOp(t.db, { defaultProviderId: 'prov-1' })])

    expect(row().updated_at).toBe(1_800_000_000_000)
  })
})

describe('rehydrateOrThrowStale', () => {
  it('loads the row into the store', async () => {
    t.sqlite.exec(`UPDATE app_settings SET default_provider_id = 'prov-raw'`)

    await rehydrateOrThrowStale({ db: t.db })

    expect(appSettingsStore.getAppSettings().defaultProviderId).toBe('prov-raw')
  })

  it('throws the stale-store error when the row no longer parses', async () => {
    corruptAppearance()

    await expect(rehydrateOrThrowStale({ db: t.db })).rejects.toHaveProperty(
      'name',
      'AppSettingsStaleStoreError',
    )
  })

  // A missing row matched no UPDATE, so the store keeps what it showed rather than the defaults.
  it('throws the not-saved error for a missing row, keeping the store', async () => {
    t.sqlite.exec(`UPDATE app_settings SET default_provider_id = 'prov-raw'`)
    await rehydrateOrThrowStale({ db: t.db })
    t.sqlite.exec(`DELETE FROM app_settings`)

    await expect(rehydrateOrThrowStale({ db: t.db })).rejects.toBeInstanceOf(
      AppSettingsNotSavedError,
    )
    expect(appSettingsStore.getAppSettings().defaultProviderId).toBe('prov-raw')
  })
})

describe('persistAppSettingsOps', () => {
  it('writes nothing and re-reads nothing for an empty list', async () => {
    const { ctx: counting, runInTransaction, selects } = counted()
    const before = row()

    await persistAppSettingsOps([], counting)

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(selects()).toBe(0)
    expect(row()).toEqual(before)
  })

  it('runs every op in one batch, then re-reads the store once', async () => {
    const { ctx: counting, runInTransaction, selects } = counted()

    await persistAppSettingsOps(
      [
        appSettingsUpdateOp(t.db, { defaultProviderId: 'prov-1' }),
        appSettingsUpdateOp(t.db, { embeddingModelId: 'emb-1' }),
      ],
      counting,
    )

    expect(runInTransaction).toHaveBeenCalledTimes(1)
    expect(runInTransaction.mock.calls[0][0]).toHaveLength(2)
    expect(selects()).toBe(1)
    expect(appSettingsStore.getAppSettings()).toMatchObject({
      defaultProviderId: 'prov-1',
      embeddingModelId: 'emb-1',
    })
  })

  it('rethrows a failed batch without re-reading', async () => {
    const { ctx: counting, selects } = counted(() => Promise.reject(new Error('disk full')))

    await expect(
      persistAppSettingsOps([appSettingsUpdateOp(t.db, { defaultProviderId: 'prov-1' })], counting),
    ).rejects.toThrow('disk full')
    expect(selects()).toBe(0)
  })

  it('throws the not-saved error for a write with no row to land on', async () => {
    t.sqlite.exec(`DELETE FROM app_settings`)

    await expect(
      persistAppSettingsOps([appSettingsUpdateOp(t.db, { defaultProviderId: 'prov-1' })], ctx()),
    ).rejects.toHaveProperty('name', 'AppSettingsNotSavedError')
    expect(appSettingsStore.getAppSettings().defaultProviderId).toBeNull()
  })

  it('throws the stale-store error after a landed write whose re-read fails', async () => {
    corruptAppearance()

    await expect(
      persistAppSettingsOps([appSettingsUpdateOp(t.db, { defaultProviderId: 'prov-1' })], ctx()),
    ).rejects.toHaveProperty('name', 'AppSettingsStaleStoreError')
    expect(row().default_provider_id).toBe('prov-1')
  })
})

describe('sameIds', () => {
  it.each<[string[], string[], boolean]>([
    [['a', 'b'], ['b', 'a'], true],
    [['a', 'a'], ['a'], true],
    [[], [], true],
    [['a'], ['b'], false],
    [['a', 'b'], ['a', 'c'], false],
    [['a', 'b'], ['a'], false],
  ])('%j and %j: %s', (a, b, same) => {
    expect(sameIds(a, b)).toBe(same)
    expect(sameIds(b, a)).toBe(same)
  })
})

describe('runReferenceGuarded', () => {
  it("keeps the batch's own error as the cause of the stale-reference error", async () => {
    const batchError = new Error('database is locked')
    const failing = { db: t.db, runInTransaction: () => Promise.reject(batchError) }

    const error = await runReferenceGuarded(
      { providerIds: ['prov-gone'], profileIds: [] },
      [appSettingsUpdateOp(t.db, { defaultProviderId: 'prov-gone' })],
      failing,
    ).catch((thrown: unknown) => thrown)

    expect(error).toBeInstanceOf(AppSettingsStaleReferenceError)
    expect(error).toHaveProperty('missingProviderIds', ['prov-gone'])
    expect(error).toHaveProperty('cause', batchError)
  })
})

describe('the providers.ts writers under a failed re-read', () => {
  it('addProvider throws the stale-store error, and the row holds the provider', async () => {
    corruptAppearance()

    await expect(addProvider(PROVIDER, ctx())).rejects.toHaveProperty(
      'name',
      'AppSettingsStaleStoreError',
    )
    expect(JSON.parse(row().providers as string)).toEqual([PROVIDER])
    expect(appSettingsStore.getAppSettings().providers).toEqual([])
  })

  const writes: [string, () => Promise<void>, (r: Row) => void][] = [
    [
      'setDefaultProvider',
      async () => {
        // Its reference guard refuses a provider the row doesn't hold.
        t.sqlite
          .prepare('UPDATE app_settings SET providers = json(?)')
          .run(JSON.stringify([PROVIDER]))
        await setDefaultProvider('prov-1', ctx())
      },
      (r) => expect(r.default_provider_id).toBe('prov-1'),
    ],
  ]

  it.each(writes)(
    '%s throws the stale-store error, and the row holds its write',
    async (_name, write, landed) => {
      corruptAppearance()

      await expect(write()).rejects.toHaveProperty('name', 'AppSettingsStaleStoreError')
      landed(row())
    },
  )
})
