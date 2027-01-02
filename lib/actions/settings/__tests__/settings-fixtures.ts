import type { DatabaseSync } from 'node:sqlite'

import { eq } from 'drizzle-orm'
import { expect, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type DbCtx,
  type ProviderInstance,
  type SqlOp,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { rehydrateAppSettings } from '@/lib/stores'

type TestDb = Awaited<ReturnType<typeof createTestDb>>

/** Fails the store's re-read while a writer's own columns still land: the schema rejects this density. */
export function breakTheReRead(sqlite: DatabaseSync): void {
  sqlite.exec(`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
}

/** The provider as the row stores it; throws when the row holds none under `id`. */
export function rowProvider(sqlite: DatabaseSync, id: string): ProviderInstance {
  const row = sqlite
    .prepare('SELECT providers FROM app_settings WHERE id = ?')
    .get(APP_SETTINGS_SINGLETON_ID) as { providers: string }
  const found = (JSON.parse(row.providers) as ProviderInstance[]).find((p) => p.id === id)
  if (found === undefined) throw new Error(`The row holds no provider ${id}`)
  return found
}

/** Writes the row's providers and loads the row into the store. */
export async function storeProviders(
  db: TestDb['db'],
  providers: ProviderInstance[],
): Promise<void> {
  await db
    .update(appSettings)
    .set({ providers })
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  expect(await rehydrateAppSettings(db)).toEqual({ status: 'ok' })
}

/** A fresh database holding the settings row (defaults, then `row`), loaded into the store; its batches are spied. */
export async function seedSettings(row: Partial<typeof appSettings.$inferInsert> = {}) {
  const t = await createTestDb()
  await t.db
    .insert(appSettings)
    .values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS, ...row })
  const hydrated = await rehydrateAppSettings(t.db)
  if (hydrated.status !== 'ok') throw new Error(`seed rejected: ${hydrated.error}`)
  const runInTransaction = vi.fn((ops: SqlOp[]) => t.runInTransaction(ops))
  const ctx: DbCtx = { db: t.db, runInTransaction }
  const readRow = () =>
    t.sqlite
      .prepare('SELECT * FROM app_settings WHERE id = ?')
      .get(APP_SETTINGS_SINGLETON_ID) as Record<string, unknown>
  const appearance = String(readRow().appearance)
  return {
    sqlite: t.sqlite,
    ctx,
    runInTransaction,
    row: readRow,
    provider: (id: string) => rowProvider(t.sqlite, id),
    breakTheReRead: () => breakTheReRead(t.sqlite),
    /** The re-read works again after `breakTheReRead`. */
    mendTheReRead: () => {
      t.sqlite.prepare('UPDATE app_settings SET appearance = ?').run(appearance)
    },
  }
}
