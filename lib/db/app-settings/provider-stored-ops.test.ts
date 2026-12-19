import type { DatabaseSync, SQLInputValue } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { providerStoredGuardOp, providerStoredQuery } from './provider-stored-ops'
import { createTestDb } from '../__tests__/test-db'
import type { SqlOp } from '../types'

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
