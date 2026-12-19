import type { DatabaseSync, SQLInputValue } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import {
  providerStoredGuardOp,
  providerStoredQuery,
  runProviderGuardedBatch,
  type ProviderGuardedDb,
} from './provider-stored-ops'
import { createTestDb } from '../__tests__/test-db'
import type { SqlOp } from '../types'

type TestDb = Awaited<ReturnType<typeof createTestDb>>

const STORED = JSON.stringify([
  { id: 'prov_a', name: 'A' },
  { id: 'prov_b', name: 'B' },
])

describe('provider stored ops', () => {
  let sqlite: DatabaseSync
  let runInTransaction: (ops: SqlOp[]) => Promise<void>

  beforeEach(async () => {
    const testDb = await createTestDb()
    sqlite = testDb.sqlite
    runInTransaction = testDb.runInTransaction
    sqlite
      .prepare(
        "INSERT INTO app_settings (id, providers, default_provider_id) VALUES ('singleton', ?, ?)",
      )
      .run(STORED, 'prov_a')
  })

  const markOp: SqlOp = {
    sql: "UPDATE app_settings SET default_provider_id = 'prov_b' WHERE id = 'singleton'",
    params: [],
  }

  function row(): { providers: string; default_provider_id: string } {
    return sqlite
      .prepare("SELECT providers, default_provider_id FROM app_settings WHERE id = 'singleton'")
      .get() as { providers: string; default_provider_id: string }
  }

  function stored(providerId: string): unknown[][] {
    const query = providerStoredQuery(providerId)
    return (
      sqlite.prepare(query.sql).all(...(query.params as SQLInputValue[])) as Record<
        string,
        unknown
      >[]
    ).map((r) => Object.values(r))
  }

  it('lets the batch commit while the provider is stored, leaving providers as it was', async () => {
    await runInTransaction([providerStoredGuardOp('prov_b'), markOp])

    expect(row()).toEqual({ providers: STORED, default_provider_id: 'prov_b' })
  })

  it('fails the batch whole once no element carries the id', async () => {
    await expect(runInTransaction([providerStoredGuardOp('prov_gone'), markOp])).rejects.toThrow()

    expect(row()).toEqual({ providers: STORED, default_provider_id: 'prov_a' })
  })

  it('matches the id exactly, not a name or a prefix', async () => {
    await expect(runInTransaction([providerStoredGuardOp('A'), markOp])).rejects.toThrow()
    await expect(runInTransaction([providerStoredGuardOp('prov_'), markOp])).rejects.toThrow()

    expect(row().default_provider_id).toBe('prov_a')
  })

  it('reads whether the provider is stored', () => {
    expect(stored('prov_a')).toEqual([[1]])
    expect(stored('prov_gone')).toEqual([[0]])
  })

  it('returns no row without the app settings singleton, so a reader cannot take it for not stored', () => {
    sqlite.prepare('DELETE FROM app_settings').run()

    expect(stored('prov_a')).toEqual([])
  })
})

class RefusedError extends Error {
  constructor(
    readonly providerId: string,
    options?: ErrorOptions,
  ) {
    super(`refused ${providerId}`, options)
  }
}

const refused = (providerId: string, cause: unknown) => new RefusedError(providerId, { cause })

type ReadPath = 'drizzle' | 'queryAll'

describe.each<ReadPath>(['drizzle', 'queryAll'])(
  'runProviderGuardedBatch, re-reading through %s',
  (path) => {
    let testDb: TestDb
    let seen: SqlOp[][]
    let readFails: boolean

    const markOp: SqlOp = {
      sql: "UPDATE app_settings SET default_provider_id = 'prov_b' WHERE id = 'singleton'",
      params: [],
    }

    beforeEach(async () => {
      testDb = await createTestDb()
      seen = []
      readFails = false
      storeProviders(testDb.sqlite, STORED)
    })

    function storeProviders(sqlite: DatabaseSync, providers: string): void {
      sqlite
        .prepare(
          `INSERT INTO app_settings (id, providers, default_provider_id) VALUES ('singleton', ?, 'prov_a')
           ON CONFLICT (id) DO UPDATE SET providers = excluded.providers`,
        )
        .run(providers)
    }

    function guardedDb(
      runInTransaction: (ops: SqlOp[]) => Promise<void> = testDb.runInTransaction,
    ): ProviderGuardedDb {
      const recordingRun = async (ops: SqlOp[]) => {
        seen.push(ops)
        return runInTransaction(ops)
      }
      if (path === 'queryAll') {
        return {
          runInTransaction: recordingRun,
          queryAll: async (sql, params) => {
            if (readFails) throw new Error('read failed')
            const stmt = testDb.sqlite.prepare(sql)
            stmt.setReturnArrays(true)
            return stmt.all(...(params as SQLInputValue[])) as unknown as unknown[][]
          },
        }
      }
      const db = new Proxy(testDb.db, {
        get: (target, key, receiver) =>
          key === 'select' && readFails
            ? () => {
                throw new Error('read failed')
              }
            : Reflect.get(target, key, receiver),
      })
      return { db, runInTransaction: recordingRun }
    }

    function defaultProviderId(): string {
      return (
        testDb.sqlite
          .prepare("SELECT default_provider_id FROM app_settings WHERE id = 'singleton'")
          .get() as { default_provider_id: string }
      ).default_provider_id
    }

    async function batchError(run: Promise<void>): Promise<unknown> {
      return run.then(
        () => {
          throw new Error('expected the batch to fail')
        },
        (error: unknown) => error,
      )
    }

    it('runs the batch with the guard op first while the provider is stored', async () => {
      await runProviderGuardedBatch(guardedDb(), [markOp], { providerId: 'prov_b', refused })

      expect(seen).toEqual([[providerStoredGuardOp('prov_b'), markOp]])
      expect(defaultProviderId()).toBe('prov_b')
    })

    it('runs the batch unguarded without a provider id, even with none stored', async () => {
      storeProviders(testDb.sqlite, '[]')

      await runProviderGuardedBatch(guardedDb(), [markOp], { providerId: null, refused })

      expect(seen).toEqual([[markOp]])
      expect(defaultProviderId()).toBe('prov_b')
    })

    it('reports the provider removed when the guard refuses, nothing written', async () => {
      let batchFailure: unknown
      const run = (ops: SqlOp[]) =>
        testDb.runInTransaction(ops).catch((error: unknown) => {
          batchFailure = error
          throw error
        })

      const error = await batchError(
        runProviderGuardedBatch(guardedDb(run), [markOp], { providerId: 'prov_gone', refused }),
      )

      expect(error).toBeInstanceOf(RefusedError)
      expect(error).toMatchObject({ providerId: 'prov_gone', cause: batchFailure })
      expect(batchFailure).toBeInstanceOf(Error)
      expect(defaultProviderId()).toBe('prov_a')
    })

    it("rethrows the batch's own error while the provider is still stored", async () => {
      const boom = new Error('database or disk is full')

      await expect(
        runProviderGuardedBatch(
          guardedDb(() => Promise.reject(boom)),
          [markOp],
          {
            providerId: 'prov_b',
            refused,
          },
        ),
      ).rejects.toBe(boom)
    })

    it("rethrows the batch's own error when the re-read fails", async () => {
      readFails = true
      let batchFailure: unknown
      const run = (ops: SqlOp[]) =>
        testDb.runInTransaction(ops).catch((error: unknown) => {
          batchFailure = error
          throw error
        })

      const error = await batchError(
        runProviderGuardedBatch(guardedDb(run), [markOp], { providerId: 'prov_gone', refused }),
      )

      expect(batchFailure).toBeInstanceOf(Error)
      expect(error).toBe(batchFailure)
    })

    it("rethrows the batch's own error when no app settings row exists to read", async () => {
      testDb.sqlite.prepare('DELETE FROM app_settings').run()
      const boom = new Error('database or disk is full')

      await expect(
        runProviderGuardedBatch(
          guardedDb(() => Promise.reject(boom)),
          [markOp],
          {
            providerId: 'prov_b',
            refused,
          },
        ),
      ).rejects.toBe(boom)
    })

    it('lets the batch commit with no app settings row: the guard matches nothing', async () => {
      testDb.sqlite.prepare('DELETE FROM app_settings').run()
      const insertOp: SqlOp = {
        sql: "INSERT INTO app_settings (id, default_provider_id) VALUES ('singleton', 'prov_b')",
        params: [],
      }

      await runProviderGuardedBatch(guardedDb(), [insertOp], { providerId: 'prov_gone', refused })

      expect(defaultProviderId()).toBe('prov_b')
    })

    describe('on an element carrying the id key twice', () => {
      beforeEach(() => {
        storeProviders(testDb.sqlite, '[{"id":"prov_first","id":"prov_last","name":"A"}]')
      })

      it('reports removed the id the guard refuses', async () => {
        const error = await batchError(
          runProviderGuardedBatch(guardedDb(), [markOp], { providerId: 'prov_last', refused }),
        )

        expect(error).toBeInstanceOf(RefusedError)
        expect(defaultProviderId()).toBe('prov_a')
      })

      it('reads as stored the id the guard lets through', async () => {
        const boom = new Error('database or disk is full')

        await runProviderGuardedBatch(guardedDb(), [markOp], { providerId: 'prov_first', refused })
        await expect(
          runProviderGuardedBatch(
            guardedDb(() => Promise.reject(boom)),
            [markOp],
            {
              providerId: 'prov_first',
              refused,
            },
          ),
        ).rejects.toBe(boom)
        expect(defaultProviderId()).toBe('prov_b')
      })
    })
  },
)
