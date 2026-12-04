import { eq } from 'drizzle-orm'
import type { SQLiteUpdateSetSource } from 'drizzle-orm/sqlite-core'

import { APP_SETTINGS_SINGLETON_ID, appSettings, type SqlOp } from '@/lib/db'
import { rehydrateAppSettings } from '@/lib/stores'

import { AppSettingsStaleStoreError } from './errors'
import type { DbCtx } from '../types'

/** The singleton row's `UPDATE`, as one op of a batch. */
export function appSettingsUpdateOp(
  db: DbCtx['db'],
  set: SQLiteUpdateSetSource<typeof appSettings>,
): SqlOp {
  return db
    .update(appSettings)
    .set(set)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    .toSQL()
}

/**
 * Re-reads the row into the store, which also registers the stored secrets for redaction. The
 * write already landed, so a failed re-read is "saved, store stale", never a failed save.
 */
export async function rehydrateOrThrowStale(ctx: Pick<DbCtx, 'db'>): Promise<void> {
  const result = await rehydrateAppSettings(ctx.db)
  if (result.status !== 'ok') throw new AppSettingsStaleStoreError()
}

/** Runs `ops` as one transaction, then re-reads the store; an empty list writes and reads nothing. */
export async function persistAppSettingsOps(ops: readonly SqlOp[], ctx: DbCtx): Promise<void> {
  if (ops.length === 0) return
  await ctx.runInTransaction([...ops])
  await rehydrateOrThrowStale(ctx)
}
