import { eq, sql, type AnyColumn, type SQL } from 'drizzle-orm'
import type { SQLiteUpdateSetSource } from 'drizzle-orm/sqlite-core'

import { APP_SETTINGS_SINGLETON_ID, appSettings, type SqlOp } from '@/lib/db'
import { appSettingsStore, rehydrateAppSettings } from '@/lib/stores'

import { AppSettingsStaleReferenceError, AppSettingsStaleStoreError } from './errors'
import { jsonArg, jsonRewriteArrayElementById } from './json-write'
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

/** The provider and profile ids a batch writes to or points at. */
export type References = { providerIds: readonly string[]; profileIds: readonly string[] }

type HeldElements = { providers: readonly { id: string }[]; profiles: readonly { id: string }[] }

export function missingReferences(refs: References, held: HeldElements): References | null {
  const providerIds = refs.providerIds.filter((id) => !held.providers.some((p) => p.id === id))
  const profileIds = refs.profileIds.filter((id) => !held.profiles.some((p) => p.id === id))
  return providerIds.length > 0 || profileIds.length > 0 ? { providerIds, profileIds } : null
}

function anyMissing(ids: readonly string[], column: AnyColumn): SQL {
  return sql`EXISTS (SELECT 1 FROM json_each(${jsonArg(ids)}) wanted WHERE NOT EXISTS (
    SELECT 1 FROM json_each(${column}) present
    WHERE json_extract(present.value, '$.id') = wanted.value))`
}

// First in the batch and read against the row, not the store: an id deleted since the store's
// read sets providers to NULL, which the column's NOT NULL refuses, rolling the whole batch back.
function referenceGuardOp(db: DbCtx['db'], refs: References): SqlOp {
  return appSettingsUpdateOp(db, {
    providers: sql`CASE
      WHEN ${anyMissing(refs.providerIds, appSettings.providers)}
        OR ${anyMissing(refs.profileIds, appSettings.profiles)}
      THEN NULL ELSE ${appSettings.providers} END`,
  })
}

async function missingFromRow(refs: References, db: DbCtx['db']): Promise<References | null> {
  const [row] = await db
    .select({ providers: appSettings.providers, profiles: appSettings.profiles })
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return row === undefined ? null : missingReferences(refs, row)
}

/**
 * Runs `ops` as one transaction that rolls back whole when the row no longer holds an id in
 * `refs`; that throws `AppSettingsStaleReferenceError`, the batch's error as its cause, after
 * re-reading the store. Doesn't rehydrate on success.
 */
export async function runReferenceGuarded(
  refs: References,
  ops: readonly SqlOp[],
  ctx: DbCtx,
): Promise<void> {
  try {
    await ctx.runInTransaction([referenceGuardOp(ctx.db, refs), ...ops])
  } catch (error) {
    // Told apart by the row, never the error text, which differs between the SQLite drivers.
    const missing = await missingFromRow(refs, ctx.db).catch(() => null)
    if (missing === null) throw error
    // The store then drops what the row lost, so the caller's own invalid reason shows.
    await rehydrateAppSettings(ctx.db)
    throw new AppSettingsStaleReferenceError(missing, { cause: error })
  }
}

/**
 * Writes `rewrite(element)` over the stored provider `providerId` in one statement and rehydrates.
 * A provider the store doesn't hold throws `AppSettingsStaleReferenceError` before any SQL, and
 * one the row no longer holds throws it with nothing written.
 */
export async function persistProviderRewrite(
  providerId: string,
  rewrite: (elem: SQL) => SQL,
  ctx: DbCtx,
): Promise<void> {
  if (!appSettingsStore.getAppSettings().providers.some((p) => p.id === providerId)) {
    throw new AppSettingsStaleReferenceError({ providerIds: [providerId] })
  }
  const providers = jsonRewriteArrayElementById(appSettings.providers, providerId, rewrite)
  await runReferenceGuarded(
    { providerIds: [providerId], profileIds: [] },
    [appSettingsUpdateOp(ctx.db, { providers })],
    ctx,
  )
  await rehydrateOrThrowStale(ctx)
}
