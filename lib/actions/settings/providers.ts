import { sql, type SQL } from 'drizzle-orm'

import { normalizeEndpoint } from '@/lib/ai'
import {
  AGENT_IDS,
  type ModelProfile,
  type ProviderInstance,
  appSettings,
  modelProfileSchema,
  providerInstanceSchema,
} from '@/lib/db'
import { generateId } from '@/lib/ids'
import { appSettingsStore, rehydrateAppSettings } from '@/lib/stores'

import { readRowProvider, type GuardedWriteResult } from './catalog-store'
import { AppSettingsStaleReferenceError } from './errors'
import {
  jsonArg,
  jsonMergeArrayElementById,
  jsonRewriteArrayElementById,
  jsonUpsertArrayElementById,
} from './json-write'
import { appSettingsUpdateOp, persistAppSettingsOps, rehydrateOrThrowStale } from './persist'
import type { DbCtx } from '../types'

export async function addProvider(provider: ProviderInstance, ctx: DbCtx): Promise<void> {
  const parsed = providerInstanceSchema.parse(provider)
  await persistAppSettingsOps(
    [
      appSettingsUpdateOp(ctx.db, {
        providers: sql`json_insert(${appSettings.providers}, '$[#]', ${jsonArg(parsed)})`,
      }),
    ],
    ctx,
  )
}

export async function updateProvider(
  id: string,
  patch: Partial<ProviderInstance>,
  ctx: DbCtx,
): Promise<void> {
  const current = appSettingsStore.getAppSettings().providers
  if (!current.some((p) => p.id === id)) {
    throw new Error(`Provider with id "${id}" not found`)
  }
  // Only the patch is validated here; the merged row is re-parsed by
  // rehydrateAppSettings on read-back.
  const parsed = providerInstanceSchema.partial().parse(patch)
  await persistAppSettingsOps(
    [
      appSettingsUpdateOp(ctx.db, {
        providers: jsonMergeArrayElementById(appSettings.providers, id, parsed),
      }),
    ],
    ctx,
  )
}

// The nested upsert runs inside SQLite so two probes for different models on one provider cannot
// each persist a cachedModels snapshot taken before the other landed. Probe dedup (embedder.ts) is
// keyed by `providerId:modelId`, so those two calls are concurrent by design.
function upsertCachedModelCapabilities(
  elem: SQL,
  heldEndpoint: string | undefined,
  modelId: string,
  embeddingDim: number,
): SQL {
  const patch = { capabilities: { embedding: true, embeddingDim } }
  const cached = sql`COALESCE(json_extract(${elem}, '$.cachedModels'), '[]')`
  // json() around the subquery: SQLite 3.54 drops the JSON subtype across a scalar subquery, and
  // json_set would then store the array as a quoted string.
  return sql`CASE WHEN json_extract(${elem}, '$.endpoint') IS ${heldEndpoint ?? null}
    THEN json_set(${elem}, '$.cachedModels', json((
      SELECT json_group_array(json(merged)) FROM (
        SELECT CASE WHEN json_extract(model.value, '$.id') = ${modelId}
                    THEN json_patch(model.value, ${jsonArg(patch)})
                    ELSE model.value END AS merged
        FROM json_each(${cached}) model
        UNION ALL
        SELECT ${jsonArg({ id: modelId, ...patch })}
        WHERE NOT EXISTS (
          SELECT 1 FROM json_each(${cached}) probe
          WHERE json_extract(probe.value, '$.id') = ${modelId})))))
    ELSE ${elem} END`
}

/**
 * Stores a probed dimension, with `embedding`, on the model's cached entry while the provider's
 * endpoint is still the one probed; `endpoint-changed` writes nothing. Never sets `cachedAt`: a
 * probed entry is not a fetched list (C10).
 */
export async function recordProviderEmbeddingDim(
  input: {
    providerId: string
    modelId: string
    embeddingDim: number
    endpoint: string | undefined
  },
  ctx: DbCtx,
): Promise<GuardedWriteResult> {
  const { providerId, modelId, embeddingDim } = input
  if (!Number.isInteger(embeddingDim) || embeddingDim < 1) {
    throw new Error(`Invalid embedding dimension: ${embeddingDim}`)
  }
  const held = appSettingsStore.getAppSettings().providers.find((p) => p.id === providerId)
  if (held === undefined) throw new AppSettingsStaleReferenceError({ providerIds: [providerId] })
  if (normalizeEndpoint(input.endpoint) !== normalizeEndpoint(held.endpoint)) {
    return 'endpoint-changed'
  }

  const providers = jsonRewriteArrayElementById(appSettings.providers, providerId, (elem) =>
    upsertCachedModelCapabilities(elem, held.endpoint, modelId, embeddingDim),
  )
  await ctx.runInTransaction([appSettingsUpdateOp(ctx.db, { providers })])
  // runInTransaction reports nothing, so whether the statement matched is read back.
  const row = await readRowProvider(ctx.db, providerId)
  const landed =
    row !== undefined &&
    row.endpoint === held.endpoint &&
    row.cachedModels?.find((model) => model.id === modelId)?.capabilities?.embeddingDim ===
      embeddingDim
  if (!landed) {
    // Nothing landed: this re-read only catches the store up, so its status isn't this write's.
    await rehydrateAppSettings(ctx.db)
    return 'endpoint-changed'
  }
  await rehydrateOrThrowStale(ctx)
  return 'landed'
}

export async function setDefaultProvider(id: string | null, ctx: DbCtx): Promise<void> {
  await persistAppSettingsOps([appSettingsUpdateOp(ctx.db, { defaultProviderId: id })], ctx)
}

export async function upsertProfile(profile: ModelProfile, ctx: DbCtx): Promise<void> {
  const parsed = modelProfileSchema.parse(profile)
  await persistAppSettingsOps(
    [
      appSettingsUpdateOp(ctx.db, {
        profiles: jsonUpsertArrayElementById(appSettings.profiles, parsed.id, parsed),
      }),
    ],
    ctx,
  )
}

export async function setAssignments(
  assignments: Record<string, string>,
  ctx: DbCtx,
): Promise<void> {
  await persistAppSettingsOps([appSettingsUpdateOp(ctx.db, { assignments })], ctx)
}

// One-control "use this model for narrative and agent tasks": creates a fresh
// narrative + agent profile, assigns ALL six agents to the agent profile, and
// sets the default provider. Replaces any existing profiles/assignments (the
// interim form owns exactly one provider until the settings screen (M7)).
export async function quickWireModel(
  modelRef: { providerId: string; modelId: string },
  ctx: DbCtx,
): Promise<void> {
  const narrative: ModelProfile = modelProfileSchema.parse({
    id: generateId('prof'),
    kind: 'narrative',
    name: 'Narrative',
    modelRef,
  })
  const agent: ModelProfile = modelProfileSchema.parse({
    id: generateId('prof'),
    kind: 'agent',
    name: 'Agent tasks',
    modelRef,
    structuredOutput: 'auto',
  })
  const assignments: Record<string, string> = {}
  for (const id of AGENT_IDS) assignments[id] = agent.id

  await persistAppSettingsOps(
    [
      appSettingsUpdateOp(ctx.db, {
        profiles: [narrative, agent],
        assignments,
        defaultProviderId: modelRef.providerId,
      }),
    ],
    ctx,
  )
}
