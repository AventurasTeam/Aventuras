import { eq, sql, type AnyColumn, type SQL } from 'drizzle-orm'
import type { SQLiteUpdateSetSource } from 'drizzle-orm/sqlite-core'

import { APP_SETTINGS_SINGLETON_ID, appSettings, type SqlOp } from '@/lib/db'
import { appSettingsStore, rereadAppSettingsAfterWrite } from '@/lib/stores'

import {
  AppSettingsNotSavedError,
  AppSettingsStaleReferenceError,
  AppSettingsStaleStoreError,
  type RefusalOptions,
} from './errors'
import { jsonArg, jsonRewriteArrayElementById } from './json-write'
import type { DbCtx } from '../types'

/** The singleton row's `UPDATE`, as one op of a batch; it stamps `updated_at`. */
export function appSettingsUpdateOp(
  db: DbCtx['db'],
  set: SQLiteUpdateSetSource<typeof appSettings>,
): SqlOp {
  return db
    .update(appSettings)
    .set({ ...set, updatedAt: Date.now() })
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    .toSQL()
}

/**
 * Re-reads the row into the store, which also registers the stored secrets for redaction. A
 * missing row matched no write: `AppSettingsNotSavedError`. Otherwise the write landed, so a
 * failed re-read is "saved, store stale", never a failed save.
 */
export async function rehydrateOrThrowStale(ctx: Pick<DbCtx, 'db'>): Promise<void> {
  const result = await rereadAppSettingsAfterWrite(ctx.db)
  if (result.status === 'no-row') throw new AppSettingsNotSavedError()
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

/** Whether two id lists hold the same ids, ignoring order and repeats, as SQL's `EXCEPT` does. */
export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  const held = new Set(b)
  return new Set(a).size === held.size && a.every((id) => held.has(id))
}

/** `sameIds` negated, in SQL: true when either query returns a value the other doesn't. */
export function idSetsDiffer(a: SQL, b: SQL): SQL {
  return sql`(EXISTS (${a} EXCEPT ${b}) OR EXISTS (${b} EXCEPT ${a}))`
}

function anyMissing(ids: readonly string[], column: AnyColumn): SQL {
  return sql`EXISTS (SELECT 1 FROM json_each(${jsonArg(ids)}) wanted WHERE NOT EXISTS (
    SELECT 1 FROM json_each(${column}) present
    WHERE json_extract(present.value, '$.id') = wanted.value))`
}

/** The columns a guard's refusal reads from the row, as stored. */
export type GuardedRow = Pick<
  typeof appSettings.$inferSelect,
  | 'providers'
  | 'profiles'
  | 'assignments'
  | 'defaultProviderId'
  | 'embeddingProviderId'
  | 'embeddingModelId'
  | 'defaultStorySettings'
>

/** A predicate a batch's write requires; when it holds, its op touches nothing. */
export type BatchGuard = {
  /** `before` the writes reads the row the batch found; `after` judges what the writes leave. */
  readonly at: 'before' | 'after'
  /** True when the batch must not land. */
  readonly violated: SQL
  /**
   * Builds this guard's error, judged from the row once the batch rolled back; null when it held.
   * An `after` guard reads the row as the batch found it, so it applies the writes itself.
   */
  readonly refusal: (row: GuardedRow) => ((options: RefusalOptions) => Error) | null
}

// A violated guard sets providers to NULL, which the column's NOT NULL refuses, rolling the whole
// batch back.
function guardOp(db: DbCtx['db'], violated: SQL): SqlOp {
  return appSettingsUpdateOp(db, {
    providers: sql`CASE WHEN ${violated} THEN NULL ELSE ${appSettings.providers} END`,
  })
}

async function readGuardedRow(db: DbCtx['db']): Promise<GuardedRow | undefined> {
  const [row] = await db
    .select({
      providers: appSettings.providers,
      profiles: appSettings.profiles,
      assignments: appSettings.assignments,
      defaultProviderId: appSettings.defaultProviderId,
      embeddingProviderId: appSettings.embeddingProviderId,
      embeddingModelId: appSettings.embeddingModelId,
      defaultStorySettings: appSettings.defaultStorySettings,
    })
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return row
}

/**
 * Runs `ops` as one transaction between the guards' ops. A batch a guard refused rolls back whole
 * and throws that guard's error, the batch's error as its cause, after re-reading the store; any
 * other failure rethrows as is. Doesn't rehydrate on success.
 */
export async function runGuarded(
  guards: readonly BatchGuard[],
  ops: readonly SqlOp[],
  ctx: DbCtx,
): Promise<void> {
  const opsAt = (at: BatchGuard['at']) =>
    guards.filter((guard) => guard.at === at).map((guard) => guardOp(ctx.db, guard.violated))
  try {
    await ctx.runInTransaction([...opsAt('before'), ...ops, ...opsAt('after')])
  } catch (error) {
    // Told apart by the row, never the error text, which differs between the SQLite drivers.
    const row = await readGuardedRow(ctx.db).catch(() => undefined)
    const refusal =
      row === undefined
        ? null
        : (guards.map((guard) => guard.refusal(row)).find((found) => found !== null) ?? null)
    if (refusal === null) throw error
    // The store must show the row the refusal judged, or the caller's own reason can't show.
    const reread = await rereadAppSettingsAfterWrite(ctx.db)
    throw refusal({ cause: error, storeReloaded: reread.status === 'ok' })
  }
}

/** Refuses a batch whose row no longer holds an id in `refs`: `AppSettingsStaleReferenceError`. */
export function referenceGuard(refs: References): BatchGuard {
  return {
    at: 'before',
    violated: sql`${anyMissing(refs.providerIds, appSettings.providers)}
      OR ${anyMissing(refs.profileIds, appSettings.profiles)}`,
    refusal: (row) => {
      const missing = missingReferences(refs, row)
      return missing === null
        ? null
        : (options) => new AppSettingsStaleReferenceError(missing, options)
    },
  }
}

export function runReferenceGuarded(
  refs: References,
  ops: readonly SqlOp[],
  ctx: DbCtx,
): Promise<void> {
  return runGuarded([referenceGuard(refs)], ops, ctx)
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
