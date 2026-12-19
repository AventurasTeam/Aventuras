import { eq, sql, type SQL } from 'drizzle-orm'
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core'

import { APP_SETTINGS_SINGLETON_ID } from './app-settings-defaults'
import { appSettings } from '../schema'
import { rowQuery, type DbCtx, type RowQuery, type SqlOp } from '../types'

const dialect = new SQLiteSyncDialect()

function storedPredicate(providerId: string): SQL<number> {
  return sql<number>`EXISTS (SELECT 1 FROM json_each(app_settings.providers) p
    WHERE json_extract(p.value, '$.id') = ${providerId})`
}

// Anything but a definite 0, a missing row included, can't say the provider is gone.
function readsGone(value: unknown): boolean {
  return value === 0
}

/**
 * A batch op that fails the batch, rolling it back whole, once no element of
 * `app_settings.providers` carries `providerId`: it sets the NOT NULL column to NULL.
 * With no `app_settings` row it matches nothing and the batch commits.
 */
export function providerStoredGuardOp(providerId: string): SqlOp {
  const query = dialect.sqlToQuery(
    sql`UPDATE app_settings
      SET providers = CASE WHEN ${storedPredicate(providerId)} THEN providers ELSE NULL END
      WHERE id = ${APP_SETTINGS_SINGLETON_ID}`,
  )
  return { sql: query.sql, params: query.params }
}

/** One row, `[1]` while the provider is stored and `[0]` once it isn't; no row without the singleton. */
export function providerStoredQuery(providerId: string): RowQuery {
  const query = dialect.sqlToQuery(
    sql`SELECT ${storedPredicate(providerId)} FROM app_settings WHERE id = ${APP_SETTINGS_SINGLETON_ID}`,
  )
  return rowQuery(query.sql, query.params)
}

/** A drizzle handle, or a positional-row reader for callers that hold no drizzle handle. */
export type ProviderGuardedDb =
  | Pick<DbCtx, 'db' | 'runInTransaction'>
  | {
      runInTransaction: DbCtx['runInTransaction']
      queryAll: (sql: string, params: unknown[]) => Promise<unknown[][]>
    }

export type ProviderGuard = {
  /** The provider the batch writes a reference to; null runs the batch unguarded. */
  providerId: string | null
  /** The writer's refusal, thrown once a failed batch re-reads the provider as gone. */
  refused: (providerId: string, cause: unknown) => Error
}

// Told apart by the row, never the error text, which differs between the SQLite drivers.
async function providerGone(db: ProviderGuardedDb, providerId: string): Promise<boolean> {
  try {
    if ('queryAll' in db) {
      const query = providerStoredQuery(providerId)
      const rows = await db.queryAll(query.sql, query.params)
      return readsGone(rows[0]?.[0])
    }
    const rows = await db.db
      .select({ stored: storedPredicate(providerId) })
      .from(appSettings)
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    return readsGone(rows[0]?.stored)
  } catch {
    return false
  }
}

/**
 * Runs `ops` as one batch behind `providerStoredGuardOp` when `guard.providerId` is set.
 * A failed batch that re-reads the provider as gone throws `guard.refused`; any other
 * failure, or a re-read that can't say, rethrows the batch's own error.
 */
export async function runProviderGuardedBatch(
  db: ProviderGuardedDb,
  ops: readonly SqlOp[],
  guard: ProviderGuard,
): Promise<void> {
  const { providerId } = guard
  if (providerId == null) return db.runInTransaction([...ops])
  try {
    await db.runInTransaction([providerStoredGuardOp(providerId), ...ops])
  } catch (error) {
    if (await providerGone(db, providerId)) throw guard.refused(providerId, error)
    throw error
  }
}
