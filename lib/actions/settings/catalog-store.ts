import { eq, sql, type SQL } from 'drizzle-orm'

import { clearTruncationNotices, normalizeEndpoint } from '@/lib/ai'
import {
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  providerInstanceSchema,
  type CachedModel,
  type ProviderInstance,
} from '@/lib/db'
import { appSettingsStore, rereadAppSettingsAfterWrite } from '@/lib/stores'

import {
  AppSettingsNotSavedError,
  AppSettingsStaleReferenceError,
  AppSettingsStaleStoreError,
} from './errors'
import { jsonArg, jsonRewriteArrayElementById } from './json-write'
import { appSettingsUpdateOp, rehydrateOrThrowStale, runReferenceGuarded } from './persist'
import type { DbCtx } from '../types'

/** A guarded writer stored its value, or found the provider gone or its endpoint changed. */
export type GuardedWriteResult = 'landed' | 'endpoint-changed'

export type FetchedCatalog = {
  /** The provider's `endpoint` field the list was fetched from; absent for a native type with none. */
  endpoint: string | undefined
  models: readonly CachedModel[]
  fetchedAt: number
}

// The merge joins stored entries by id: a repeated fetched id lands twice, then doubles each store.
const fetchedModelsSchema = providerInstanceSchema.shape.cachedModels
  .unwrap()
  .refine((models) => new Set(models.map((model) => model.id)).size === models.length, {
    error: 'A fetched model list repeats an id',
  })
const cachedAtSchema = providerInstanceSchema.shape.cachedAt.unwrap()

type RowRead = { status: 'no-row' } | { status: 'read'; provider: ProviderInstance | undefined }

/**
 * The provider element as the row holds it after a committed batch, unparsed. A failed or empty
 * read asks the store's re-read instead, which tells a missing row from a failed read, and throws
 * `AppSettingsStaleStoreError` when it fails too.
 */
async function readRowProvider(db: DbCtx['db'], providerId: string): Promise<RowRead> {
  let row: { providers: readonly ProviderInstance[] } | undefined
  try {
    ;[row] = await db
      .select({ providers: appSettings.providers })
      .from(appSettings)
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  } catch {
    row = undefined
  }
  if (row !== undefined) {
    return { status: 'read', provider: row.providers.find((p) => p.id === providerId) }
  }
  const reread = await rereadAppSettingsAfterWrite(db)
  if (reread.status === 'no-row') return { status: 'no-row' }
  if (reread.status !== 'ok') throw new AppSettingsStaleStoreError()
  const { providers } = appSettingsStore.getAppSettings()
  return { status: 'read', provider: providers.find((p) => p.id === providerId) }
}

/**
 * Writes `rewrite(element)` over the stored provider `providerId`, a statement that guards itself
 * in SQL, then reads the row back: `landed` when `isLanded` holds for it, else `endpoint-changed`.
 * No settings row means the statement matched nothing: `AppSettingsNotSavedError`. A failed store
 * re-read, after a landing or after a failed read-back, throws `AppSettingsStaleStoreError`; not
 * exported from the barrel.
 */
export async function runGuardedProviderWrite(
  providerId: string,
  rewrite: (elem: SQL) => SQL,
  isLanded: (row: ProviderInstance) => boolean,
  ctx: DbCtx,
): Promise<GuardedWriteResult> {
  const providers = jsonRewriteArrayElementById(appSettings.providers, providerId, rewrite)
  await ctx.runInTransaction([appSettingsUpdateOp(ctx.db, { providers })])
  // runInTransaction reports nothing, so whether the statement matched is read back.
  const read = await readRowProvider(ctx.db, providerId)
  if (read.status === 'no-row') throw new AppSettingsNotSavedError()
  const row = read.provider
  if (row === undefined || !isLanded(row)) {
    // Nothing landed: this re-read only catches the store up, so its status isn't this write's.
    await rereadAppSettingsAfterWrite(ctx.db)
    return 'endpoint-changed'
  }
  await rehydrateOrThrowStale(ctx)
  return 'landed'
}

// Merged from the row, not the store, so a dimension probed meanwhile on a fetched or custom id
// stays. Uncorrelated re-read so `stored` materializes and joins by id indexed (correlated is
// O(n·m)). `->` keeps a flag a JSON boolean (json_extract gives 1); json_patch onto '{}' drops
// nulls of keys `stored` lacks.
// Only this fetch's entries carry `listed`; a kept custom entry loses an earlier fetch's.
function landCatalogExpr(
  elem: SQL,
  providerId: string,
  held: ProviderInstance,
  models: readonly CachedModel[],
  fetchedAt: number,
): SQL {
  return sql`CASE WHEN json_extract(${elem}, '$.endpoint') IS ${held.endpoint ?? null}
    THEN json_set(${elem}, '$.cachedModels', json((
      WITH stored_provider(doc) AS (
        SELECT el.value FROM ${appSettings} cur, json_each(cur.providers) el
        WHERE cur.id = ${APP_SETTINGS_SINGLETON_ID}
          AND json_extract(el.value, '$.id') = ${providerId}),
      stored(pos, id, entry, caps) AS MATERIALIZED (
        SELECT s.key, json_extract(s.value, '$.id'), s.value, s.value -> '$.capabilities'
        FROM stored_provider,
          json_each(COALESCE(json_extract(stored_provider.doc, '$.cachedModels'), '[]')) s),
      fetched(pos, id, caps) AS MATERIALIZED (
        SELECT f.key, json_extract(f.value, '$.id'), COALESCE(f.value -> '$.capabilities', '{}')
        FROM json_each(${jsonArg(models)}) f),
      landed(pos, id, caps) AS (
        SELECT f.pos, f.id, json_patch(
          json_patch('{}', json_object(
            'contextWindow', s.caps -> '$.contextWindow',
            'toolCalling', s.caps -> '$.toolCalling',
            'embedding', s.caps -> '$.embedding',
            'embeddingDim', s.caps -> '$.embeddingDim')),
          f.caps)
        FROM fetched f LEFT JOIN stored s ON s.id = f.id),
      merged(part, pos, entry) AS (
        SELECT 0, pos, CASE WHEN caps = '{}' THEN json_object('id', id, 'listed', json('true'))
            ELSE json_object('id', id, 'capabilities', json(caps), 'listed', json('true')) END
        FROM landed
        UNION ALL
        SELECT 1, s.pos, json_remove(s.entry, '$.listed') FROM stored s
        WHERE s.id IN (SELECT c.value FROM stored_provider,
            json_each(COALESCE(json_extract(stored_provider.doc, '$.customModelIds'), '[]')) c)
          AND s.id NOT IN (SELECT id FROM fetched))
      SELECT json_group_array(json(entry) ORDER BY part, pos) FROM merged)),
    '$.cachedAt', ${jsonArg(fetchedAt)})
    ELSE ${elem} END`
}

/**
 * Stores one catalog fetch with `cachedAt`. `endpoint-changed`, with nothing written, when the
 * provider is gone or its endpoint is no longer the one fetched from, in the store or in the row.
 * A failed store re-read, after a landing or after a failed read-back, throws
 * `AppSettingsStaleStoreError`, and a missing settings row `AppSettingsNotSavedError`.
 */
export async function storeModelCatalog(
  providerId: string,
  fetched: FetchedCatalog,
  ctx: DbCtx,
): Promise<GuardedWriteResult> {
  const models = fetchedModelsSchema.parse(fetched.models)
  const fetchedAt = cachedAtSchema.parse(fetched.fetchedAt)
  const held = appSettingsStore.getAppSettings().providers.find((p) => p.id === providerId)
  if (held === undefined) return 'endpoint-changed'
  if (normalizeEndpoint(held.endpoint) !== normalizeEndpoint(fetched.endpoint)) {
    return 'endpoint-changed'
  }

  return runGuardedProviderWrite(
    providerId,
    (elem) => landCatalogExpr(elem, providerId, held, models, fetchedAt),
    (row) => row.endpoint === held.endpoint && row.cachedAt === fetchedAt,
    ctx,
  )
}

/**
 * `Clear model cache`: drops the detected list and `cachedAt`, keeps the user's lists and
 * overrides, and re-arms the provider's truncation notice. A provider the store or the row no
 * longer holds throws `AppSettingsStaleReferenceError` with nothing written.
 */
export async function clearModelCache(providerId: string, ctx: DbCtx): Promise<void> {
  if (!appSettingsStore.getAppSettings().providers.some((p) => p.id === providerId)) {
    throw new AppSettingsStaleReferenceError({ providerIds: [providerId] })
  }
  await runReferenceGuarded(
    { providerIds: [providerId], profileIds: [] },
    [
      appSettingsUpdateOp(ctx.db, {
        providers: jsonRewriteArrayElementById(
          appSettings.providers,
          providerId,
          (elem) => sql`json_remove(${elem}, '$.cachedModels', '$.cachedAt')`,
        ),
      }),
    ],
    ctx,
  )
  // The cache is gone once the batch lands, whether or not the re-read below succeeds.
  clearTruncationNotices(providerId)
  await rehydrateOrThrowStale(ctx)
}
