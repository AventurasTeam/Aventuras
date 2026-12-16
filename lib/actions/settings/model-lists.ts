import { sql, type SQL } from 'drizzle-orm'

import type { CapabilityOverride } from '@/lib/db'

import { capabilityOverrideExpr } from './model-overrides'
import { persistProviderRewrite } from './persist'
import type { DbCtx } from '../types'

type ModelList = 'favoriteModelIds' | 'customModelIds'

const LIST_PATH: Record<ModelList, SQL> = {
  favoriteModelIds: sql.raw(`'$.favoriteModelIds'`),
  customModelIds: sql.raw(`'$.customModelIds'`),
}

// `customModelIds` is optional; an absent list reads as empty.
function listOf(elem: SQL, list: ModelList): SQL {
  return sql`COALESCE(json_extract(${elem}, ${LIST_PATH[list]}), '[]')`
}

function listHas(elem: SQL, list: ModelList, modelId: string): SQL {
  return sql`EXISTS (SELECT 1 FROM json_each(${listOf(elem, list)}) lst WHERE lst.value = ${modelId})`
}

// Both edits are guarded against the row, not the store: a present id adds nothing and an absent
// one removes nothing, so the element passes through as stored.
function withIdAdded(elem: SQL, list: ModelList, modelId: string): SQL {
  return sql`CASE WHEN ${listHas(elem, list, modelId)} THEN ${elem}
    ELSE json_set(${elem}, ${LIST_PATH[list]}, json_insert(${listOf(elem, list)}, '$[#]', ${modelId}))
    END`
}

function withoutId(elem: SQL, list: ModelList, modelId: string): SQL {
  return sql`json_set(${elem}, ${LIST_PATH[list]}, json((
    SELECT json_group_array(lst.value) FROM json_each(${listOf(elem, list)}) lst
    WHERE lst.value <> ${modelId})))`
}

function withIdRemoved(elem: SQL, list: ModelList, modelId: string): SQL {
  return sql`CASE WHEN ${listHas(elem, list, modelId)}
    THEN ${withoutId(elem, list, modelId)}
    ELSE ${elem} END`
}

async function writeList(
  providerId: string,
  modelId: string,
  rewrite: (elem: SQL) => SQL,
  ctx: DbCtx,
): Promise<void> {
  if (modelId === '') throw new Error('A model id is required')
  await persistProviderRewrite(providerId, rewrite, ctx)
}

export async function addFavoriteModel(
  providerId: string,
  modelId: string,
  ctx: DbCtx,
): Promise<void> {
  await writeList(
    providerId,
    modelId,
    (elem) => withIdAdded(elem, 'favoriteModelIds', modelId),
    ctx,
  )
}

export async function removeFavoriteModel(
  providerId: string,
  modelId: string,
  ctx: DbCtx,
): Promise<void> {
  await writeList(
    providerId,
    modelId,
    (elem) => withIdRemoved(elem, 'favoriteModelIds', modelId),
    ctx,
  )
}

/** Adds a custom id; `opts.override` sets its capability override in the same statement. */
export async function addCustomModelId(
  providerId: string,
  modelId: string,
  ctx: DbCtx,
  opts?: { override?: Partial<CapabilityOverride> },
): Promise<void> {
  const override = opts?.override
  await writeList(
    providerId,
    modelId,
    (elem) => {
      const added = withIdAdded(elem, 'customModelIds', modelId)
      return override === undefined
        ? added
        : capabilityOverrideExpr(added, modelId, { set: override })
    },
    ctx,
  )
}

// A listed entry stays: the next refresh lists it again (C10). Guarded on the array, so a provider
// with no cache doesn't gain an empty one.
function withUnlistedEntryDropped(elem: SQL, modelId: string): SQL {
  return sql`CASE WHEN json_type(${elem}, '$.cachedModels') = 'array'
    THEN json_set(${elem}, '$.cachedModels', json((
      SELECT json_group_array(json(cm.value)) FROM json_each(${elem}, '$.cachedModels') cm
      WHERE json_extract(cm.value, '$.id') IS NOT ${modelId}
         OR json_extract(cm.value, '$.listed') IS NOT NULL)))
    ELSE ${elem} END`
}

/**
 * Removes the id from `customModelIds`, and its cached entry when no fetch listed it (C10); its
 * favourite and overrides stay.
 */
export async function removeCustomModelId(
  providerId: string,
  modelId: string,
  ctx: DbCtx,
): Promise<void> {
  // Guarded on membership: an id that isn't custom keeps its entry, a probe's included.
  await writeList(
    providerId,
    modelId,
    (elem) => sql`CASE WHEN ${listHas(elem, 'customModelIds', modelId)}
      THEN ${withoutId(withUnlistedEntryDropped(elem, modelId), 'customModelIds', modelId)}
      ELSE ${elem} END`,
    ctx,
  )
}
