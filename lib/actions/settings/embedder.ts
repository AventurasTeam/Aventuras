import { eq, sql, type SQL } from 'drizzle-orm'

import { boundedSignal } from '@/lib/abort'
import {
  normalizeEndpoint,
  resolveModelCapabilities,
  type ProviderInstanceWithStub,
} from '@/lib/ai'
import { APP_SETTINGS_SINGLETON_ID, appSettings, type SqlOp } from '@/lib/db'
import { makeLogger } from '@/lib/diagnostics'
import { testEmbedder, type EmbedderTestResult } from '@/lib/embedder'
import { appSettingsStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import type { GuardedWriteResult } from './catalog-store'
import {
  AppSettingsStaleReferenceError,
  AppSettingsStaleStoreError,
  AppSettingsStaleViewError,
} from './errors'
import { jsonArg, jsonMergeObject } from './json-write'
import {
  appSettingsUpdateOp,
  persistAppSettingsOps,
  rehydrateOrThrowStale,
  runGuarded,
  type BatchGuard,
} from './persist'
import { recordProviderEmbeddingDim } from './providers'
import type { DbCtx } from '../types'

/** Matches C1's catalog bound. */
export const EMBEDDING_PROBE_TIMEOUT_MS = 30_000

export type ProviderEmbeddingDimInput = { providerId: string; modelId: string }
export type ProviderEmbeddingDimResult =
  | EmbedderTestResult
  | { ok: false; kind: 'endpoint-changed' | 'provider-removed'; message: string }
export type RunEmbedderProbe = typeof testEmbedder
/** `superseded`: a newer default write began mid-probe; the dim is stored, the default untouched. */
export type ProviderEmbedderCommitResult =
  | ProviderEmbeddingDimResult
  | { ok: false; kind: 'superseded' }

export type EmbedderDefaultsInput =
  | { backend: 'local'; modelId: string | null; providerId?: null }
  | { backend: 'provider'; providerId: string; modelId: string }

const PROVIDER_REMOVED: ProviderEmbeddingDimResult = {
  ok: false,
  kind: 'provider-removed',
  message: 'The provider was removed while probing',
}
const PROVIDER_CHANGED: ProviderEmbeddingDimResult = {
  ok: false,
  kind: 'endpoint-changed',
  message: 'The provider changed while probing',
}

const SUPERSEDED: ProviderEmbedderCommitResult = { ok: false, kind: 'superseded' }

/** Stale after a record the row confirmed: `dim` is the dimension it holds, for a commit to hold. */
class EmbeddingDimRecordedStaleError extends AppSettingsStaleStoreError {
  constructor(readonly dim: number) {
    super()
  }
}

const pendingDimensionProbes = new Map<string, Promise<ProviderEmbeddingDimResult>>()

// Each default write bumps it as it begins; a provider pick writes only while its bump is the
// latest, so a pick that probed past a newer write never undoes it.
let defaultWrites = 0
function beginDefaultWrite(): () => boolean {
  defaultWrites += 1
  const ticket = defaultWrites
  return () => ticket === defaultWrites
}

/**
 * The defaults' one `UPDATE`, unrun, so a caller can compose it into its own transaction.
 * A backend, provider id or model id other than the row's drops the default `effectiveDim`,
 * compared in SQL, where `SET` reads the row as it was. Building it begins a default write: a
 * provider pick still probing then skips its own.
 */
export function setEmbedderDefaultsOps(input: EmbedderDefaultsInput, db: DbCtx['db']): SqlOp[] {
  beginDefaultWrite()
  const providerId = input.backend === 'provider' ? input.providerId : null
  const template = sql`CASE WHEN ${storedDefaultDiffers(input)}
    THEN json_remove(${appSettings.defaultStorySettings}, '$.effectiveDim')
    ELSE ${appSettings.defaultStorySettings} END`
  return [
    appSettingsUpdateOp(db, {
      embeddingModelId: input.modelId,
      embeddingProviderId: providerId,
      defaultStorySettings: sql`json_patch(${template}, ${jsonArg({ embeddingBackend: input.backend })})`,
    }),
  ]
}

export async function setEmbedderDefaults(input: EmbedderDefaultsInput, ctx: DbCtx): Promise<void> {
  await persistAppSettingsOps(setEmbedderDefaultsOps(input, ctx.db), ctx)
}

function storedDefaultDiffers(input: EmbedderDefaultsInput): SQL {
  const providerId = input.backend === 'provider' ? input.providerId : null
  // IS NOT, not <>: both id columns are nullable, and <> against a NULL is never true.
  return sql`(COALESCE(json_extract(${appSettings.defaultStorySettings}, '$.embeddingBackend'), 'local') IS NOT ${input.backend}
    OR ${appSettings.embeddingProviderId} IS NOT ${providerId}
    OR ${appSettings.embeddingModelId} IS NOT ${input.modelId})`
}

/** Refuses a write meant for the default `shown` once the row's default is another. */
function shownDefaultGuard(shown: EmbedderDefaultsInput): BatchGuard {
  return {
    at: 'before',
    violated: storedDefaultDiffers(shown),
    refusal: (row) => {
      const same =
        (row.defaultStorySettings.embeddingBackend ?? 'local') === shown.backend &&
        row.embeddingProviderId === (shown.backend === 'provider' ? shown.providerId : null) &&
        row.embeddingModelId === shown.modelId
      return same
        ? null
        : (options) => new AppSettingsStaleViewError('the default embedder', options)
    },
  }
}

/**
 * The effective dim the wizard pre-selects, for the default embedder `shown`; `null` removes it,
 * leaving the platform suggestion. A row whose default is another throws
 * `AppSettingsStaleViewError`, nothing written.
 */
export async function setDefaultEffectiveDim(
  dim: number | null,
  shown: EmbedderDefaultsInput,
  ctx: DbCtx,
): Promise<void> {
  if (dim !== null && !(Number.isSafeInteger(dim) && dim > 0)) {
    throw new Error(`Invalid effective dimension: ${dim}`)
  }
  await runGuarded(
    [shownDefaultGuard(shown)],
    [
      appSettingsUpdateOp(ctx.db, {
        defaultStorySettings: jsonMergeObject(appSettings.defaultStorySettings, {
          effectiveDim: dim,
        }),
      }),
    ],
    ctx,
  )
  await rehydrateOrThrowStale(ctx)
}

/** C7's value form: native, untruncated, writes nothing. */
export async function probeEmbeddingDimForProvider(
  provider: ProviderInstanceWithStub,
  modelId: string,
  opts: { signal?: AbortSignal; runTest?: RunEmbedderProbe; actionId?: string } = {},
): Promise<EmbedderTestResult> {
  const runTest = opts.runTest ?? testEmbedder
  const result = await runTest(
    { backend: 'provider', providerId: provider.id, modelId, dim: null, truncation: null },
    provider,
    opts.signal,
    opts.actionId,
  )
  if (result.ok && !(Number.isInteger(result.dim) && result.dim > 0)) {
    return {
      ok: false,
      kind: 'call',
      message: `The provider answered an embedding dimension of ${result.dim}`,
    }
  }
  return result
}

/**
 * Probes the stored provider under `EMBEDDING_PROBE_TIMEOUT_MS` and records the dimension against
 * the endpoint it probed. A provider removed or changed meanwhile is a failure to show, never a
 * rejection; `AppSettingsStaleStoreError` propagates, since the dimension landed (the row confirms
 * it first; a confirming read that fails counts as unconfirmed).
 */
export async function probeProviderEmbeddingDim(
  input: ProviderEmbeddingDimInput,
  ctx: DbCtx,
  runTest: RunEmbedderProbe = testEmbedder,
): Promise<ProviderEmbeddingDimResult> {
  const provider = appSettingsStore
    .getAppSettings()
    .providers.find((candidate) => candidate.id === input.providerId)
  // Gone before the probe starts reads as gone during it: the same refusal, one copy for both.
  if (provider == null) {
    return {
      ok: false,
      kind: 'provider-removed',
      message: `Provider ${input.providerId} is not configured`,
    }
  }

  const bounded = boundedSignal(undefined, EMBEDDING_PROBE_TIMEOUT_MS)
  let result: EmbedderTestResult
  try {
    result = await probeEmbeddingDimForProvider(provider, input.modelId, {
      signal: bounded.signal,
      runTest,
    })
  } finally {
    bounded.dispose()
  }
  if (!result.ok) {
    return bounded.expired()
      ? {
          ok: false,
          kind: 'call',
          message: `The probe timed out after ${EMBEDDING_PROBE_TIMEOUT_MS / 1000} seconds`,
        }
      : result
  }

  let stored: GuardedWriteResult
  try {
    stored = await recordProviderEmbeddingDim(
      {
        providerId: provider.id,
        modelId: input.modelId,
        embeddingDim: result.dim,
        endpoint: provider.endpoint,
      },
      ctx,
    )
  } catch (error) {
    if (error instanceof AppSettingsStaleReferenceError) return PROVIDER_REMOVED
    if (error instanceof AppSettingsStaleStoreError) {
      // A stale store can also follow a failed read-back, before landing was known: confirm from
      // the row, so a caller can rely on stale meaning the dimension landed.
      const held = heldDimensionSql(provider.id, input.modelId, provider.endpoint)
      const confirmed = await readHeldDimension(held, ctx.db).then(
        (dim) => dim === result.dim,
        (readError: unknown) => {
          // A read that fails confirms nothing, so it can't stand for a landing.
          makeLogger().warn('embedder.dimension_confirm_failed', {
            providerId: provider.id,
            modelId: input.modelId,
            error: messageOf(readError),
          })
          return false
        },
      )
      if (!confirmed) return PROVIDER_CHANGED
      throw new EmbeddingDimRecordedStaleError(result.dim)
    }
    throw error
  }
  if (stored === 'landed') return result
  // The writer reports a provider gone after its pre-check as endpoint-changed; when its re-read
  // succeeds, the store has already dropped it.
  const held = appSettingsStore
    .getAppSettings()
    .providers.some((candidate) => candidate.id === provider.id)
  return held ? PROVIDER_CHANGED : PROVIDER_REMOVED
}

/**
 * The cached dimension, read through the override merge, else one probe per provider, model and
 * normalized endpoint, so a pick made right after an endpoint save never joins the old one's probe.
 */
export async function ensureProviderEmbeddingDim(
  input: ProviderEmbeddingDimInput,
  ctx: DbCtx,
  runTest: RunEmbedderProbe = testEmbedder,
): Promise<ProviderEmbeddingDimResult> {
  const { providers } = appSettingsStore.getAppSettings()
  const cached = resolveModelCapabilities(input.providerId, input.modelId, providers)?.embeddingDim
  if (cached != null) return { ok: true, dim: cached, ms: 0 }

  const endpoint = providers.find((provider) => provider.id === input.providerId)?.endpoint
  // A tuple, not a joined string: model ids and endpoints both hold ':'.
  const key = JSON.stringify([input.providerId, input.modelId, normalizeEndpoint(endpoint)])
  const active = pendingDimensionProbes.get(key)
  if (active != null) return active

  const probe = probeProviderEmbeddingDim(input, ctx, runTest).finally(() => {
    pendingDimensionProbes.delete(key)
  })
  pendingDimensionProbes.set(key, probe)
  return probe
}

// `normalizeEndpoint` in SQL, an unset endpoint read as ''. It trims ASCII whitespace alone, where
// JS `trim` strips more; every save stores the endpoint JS-trimmed, so both agree on the row.
const TRIMMED = sql`' ' || char(9, 10, 11, 12, 13)`
function normalizedEndpointSql(endpoint: SQL | string | null): SQL {
  return sql`rtrim(trim(COALESCE(${endpoint}, ''), ${TRIMMED}), '/')`
}

/**
 * The embedding dimension the row holds for `modelId` under the provider, at `endpoint`, or NULL;
 * with `expectedDim`, NULL unless the row holds that very dimension (another probe may replace it).
 * One scalar subquery, so a read and the commit's guard test the same thing.
 */
function heldDimensionSql(
  providerId: string,
  modelId: string,
  endpoint: string | undefined,
  expectedDim?: number,
): SQL {
  const sameDim =
    expectedDim === undefined
      ? sql``
      : sql`AND json_extract(m.value, '$.capabilities.embeddingDim') = ${expectedDim}`
  return sql`(SELECT json_extract(m.value, '$.capabilities.embeddingDim')
    FROM json_each(${appSettings.providers}) p, json_each(p.value, '$.cachedModels') m
    WHERE json_extract(p.value, '$.id') = ${providerId}
      AND ${normalizedEndpointSql(sql`json_extract(p.value, '$.endpoint')`)} = ${normalizedEndpointSql(endpoint ?? null)}
      AND json_extract(m.value, '$.id') = ${modelId}
      AND json_extract(m.value, '$.capabilities.embeddingDim') > 0
      ${sameDim}
    LIMIT 1)`
}

/** Moves the default only while the row holds `held`; a NULL `providers` rolls the batch back. */
function heldDimensionCommitOps(
  input: ProviderEmbeddingDimInput,
  held: SQL,
  db: DbCtx['db'],
): SqlOp[] {
  return [
    appSettingsUpdateOp(db, {
      providers: sql`CASE WHEN ${held} IS NOT NULL THEN ${appSettings.providers} ELSE NULL END`,
    }),
    ...setEmbedderDefaultsOps(
      { backend: 'provider', providerId: input.providerId, modelId: input.modelId },
      db,
    ),
  ]
}

/** Why the row refused a held-dimension commit; `null` if it holds the dimension or is missing. */
async function heldDimensionRefusal(
  providerId: string,
  held: SQL,
  db: DbCtx['db'],
): Promise<ProviderEmbeddingDimResult | null> {
  const [row] = await db
    .select({
      listed: sql<number>`EXISTS (SELECT 1 FROM json_each(${appSettings.providers}) p
        WHERE json_extract(p.value, '$.id') = ${providerId})`,
      dim: sql<number | null>`${held}`,
    })
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  if (row == null || row.dim != null) return null
  return row.listed ? PROVIDER_CHANGED : PROVIDER_REMOVED
}

async function readHeldDimension(held: SQL, db: DbCtx['db']): Promise<number | null> {
  const [row] = await db
    .select({ dim: sql<number | null>`${held}` })
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return row?.dim ?? null
}

/**
 * After a landed record's failed re-read (C2): the default moves only if the row still holds the
 * recorded dim at the probed endpoint, checked in the commit's own batch (a NULL `providers` rolls
 * it back whole). Refused writes nothing; landed resolves ok once the store re-reads, stale only if
 * it can't.
 */
async function commitAfterStaleRecord(
  input: ProviderEmbeddingDimInput,
  recordedDim: number,
  probedEndpoint: string | undefined,
  isLatest: () => boolean,
  ctx: DbCtx,
): Promise<ProviderEmbedderCommitResult> {
  if (!isLatest()) return SUPERSEDED
  const held = heldDimensionSql(input.providerId, input.modelId, probedEndpoint, recordedDim)
  try {
    await ctx.runInTransaction(heldDimensionCommitOps(input, held, ctx.db))
  } catch (error) {
    // Told apart by the row, never the error text, which differs between the SQLite drivers.
    const refusal = await heldDimensionRefusal(input.providerId, held, ctx.db).catch(() => null)
    if (refusal !== null) return refusal
    throw error
  }
  await rehydrateOrThrowStale(ctx)
  // The probe's own timing died with its stale error; the dimension is the rehydrated store's.
  const dim = resolveModelCapabilities(
    input.providerId,
    input.modelId,
    appSettingsStore.getAppSettings().providers,
  )?.embeddingDim
  if (dim == null) throw new AppSettingsStaleStoreError()
  return { ok: true, dim, ms: 0 }
}

/**
 * C7's probe before commit: the default moves only once its dimension is stored and no newer
 * default write began meanwhile (`superseded`). A provider removed or changed since is refused.
 */
export async function commitProviderEmbedderDefault(
  input: ProviderEmbeddingDimInput,
  ctx: DbCtx,
  runTest: RunEmbedderProbe = testEmbedder,
): Promise<ProviderEmbedderCommitResult> {
  const isLatest = beginDefaultWrite()
  const probedEndpoint = appSettingsStore
    .getAppSettings()
    .providers.find((provider) => provider.id === input.providerId)?.endpoint
  let result: ProviderEmbeddingDimResult
  try {
    result = await ensureProviderEmbeddingDim(input, ctx, runTest)
  } catch (error) {
    // Stale here means the row confirmed the dimension landed, so the pick still commits, its
    // batch guarded against an endpoint moved since.
    if (error instanceof EmbeddingDimRecordedStaleError) {
      return commitAfterStaleRecord(input, error.dim, probedEndpoint, isLatest, ctx)
    }
    throw error
  }
  if (!result.ok) return result
  if (!isLatest()) return SUPERSEDED
  const held = heldDimensionSql(input.providerId, input.modelId, probedEndpoint, result.dim)
  try {
    await ctx.runInTransaction(heldDimensionCommitOps(input, held, ctx.db))
  } catch (error) {
    // Told apart by the row, never the error text; a failed read refuses nothing.
    const refusal = await heldDimensionRefusal(input.providerId, held, ctx.db).catch(() => null)
    if (refusal !== null) return refusal
    throw error
  }
  await rehydrateOrThrowStale(ctx)
  return result
}

/**
 * R17's probe of a run's provider embedder with no known dimension: once, under the run's signal.
 * A record refused or failed is logged and the probed dimension still returns, since the run's
 * embeds check their vectors against it.
 */
export async function probeEmbeddingDimAtRunTime(
  input: {
    provider: ProviderInstanceWithStub
    modelId: string
    signal: AbortSignal
    actionId: string
  },
  ctx: DbCtx,
  runTest: RunEmbedderProbe = testEmbedder,
): Promise<EmbedderTestResult> {
  const { provider, modelId, signal, actionId } = input
  const result = await probeEmbeddingDimForProvider(provider, modelId, {
    signal,
    runTest,
    actionId,
  })
  if (!result.ok) return result
  const log = makeLogger(actionId)
  try {
    const stored = await recordProviderEmbeddingDim(
      { providerId: provider.id, modelId, embeddingDim: result.dim, endpoint: provider.endpoint },
      ctx,
    )
    if (stored === 'endpoint-changed') {
      log.warn('embedder.run_probe_record_refused', { providerId: provider.id, modelId })
    }
  } catch (error) {
    log.warn('embedder.run_probe_record_failed', {
      providerId: provider.id,
      modelId,
      error: messageOf(error),
    })
  }
  return result
}
