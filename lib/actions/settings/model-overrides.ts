import { sql, type SQL } from 'drizzle-orm'

import { capabilityOverrideSchema, providerInstanceSchema, type CapabilityOverride } from '@/lib/db'

import { jsonArg } from './json-write'
import { persistProviderRewrite } from './persist'
import type { DbCtx } from '../types'

export type CapabilityOverrideChange = {
  readonly set?: Readonly<Partial<CapabilityOverride>>
  readonly remove?: readonly (keyof CapabilityOverride)[]
}

const overrideSetSchema = capabilityOverrideSchema.partial().strict()
const contextWindowSchema = providerInstanceSchema.shape.contextWindowOverrides.unwrap().valueType

// zod's record parse skips a `__proto__` key before any key schema runs, so the re-read would drop it.
function assertOverrideKey(modelId: string): void {
  if (modelId === '__proto__') throw new Error('"__proto__" can\'t key a model override')
}

// The model's value in a json_patch (RFC 7386): set keys as parsed, removed keys as null.
function overridePatch(change: CapabilityOverrideChange): Record<string, unknown> {
  const parsed = overrideSetSchema.parse(change.set ?? {})
  const set: Record<string, unknown> = Object.fromEntries(
    Object.entries(parsed).filter(([, value]) => value !== undefined),
  )
  if (parsed.matryoshkaDims !== undefined) {
    set.matryoshkaDims = [...new Set(parsed.matryoshkaDims)].sort((a, b) => a - b)
  }
  const removed: Record<string, null> = {}
  for (const key of change.remove ?? []) {
    if (!Object.hasOwn(capabilityOverrideSchema.shape, key)) {
      throw new Error(`"${key}" is not a capability override key`)
    }
    if (Object.hasOwn(set, key)) {
      throw new Error(`Capability override "${key}" is both set and removed`)
    }
    removed[key] = null
  }
  return { ...set, ...removed }
}

/** `elem` (a provider element) with `modelId`'s override changed; not exported from the barrel. */
export function capabilityOverrideExpr(
  elem: SQL,
  modelId: string,
  change: CapabilityOverrideChange,
): SQL {
  assertOverrideKey(modelId)
  const merged = sql`json_patch(
    COALESCE(json_extract(${elem}, '$.capabilityOverrides'), '{}'),
    ${jsonArg({ [modelId]: overridePatch(change) })})`
  // An emptied model is dropped, never stored as {}; json_each renders an object minified, so '{}'
  // is its only spelling.
  return sql`json_set(${elem}, '$.capabilityOverrides', json((
    SELECT json_group_object(ov.key, json(ov.value)) FROM json_each(${merged}) ov
    WHERE ov.value <> '{}')))`
}

// Removes `capabilities.contextWindow`, and `capabilities` itself when that was its only key.
function withoutDetectedWindow(entry: SQL): SQL {
  return sql`CASE
    WHEN json_extract(json_remove(${entry}, '$.capabilities.contextWindow'), '$.capabilities') = '{}'
      THEN json_remove(${entry}, '$.capabilities')
    ELSE json_remove(${entry}, '$.capabilities.contextWindow') END`
}

export async function setCapabilityOverride(
  providerId: string,
  modelId: string,
  change: CapabilityOverrideChange,
  ctx: DbCtx,
): Promise<void> {
  await persistProviderRewrite(
    providerId,
    (elem) => capabilityOverrideExpr(elem, modelId, change),
    ctx,
  )
}

export async function setContextWindowOverride(
  providerId: string,
  modelId: string,
  tokens: number | null,
  ctx: DbCtx,
): Promise<void> {
  assertOverrideKey(modelId)
  if (tokens !== null && !contextWindowSchema.safeParse(tokens).success) {
    throw new Error(`Invalid context window: ${tokens}`)
  }
  // A null value deletes the key (RFC 7386); the object is built in JS, so the id stays literal.
  await persistProviderRewrite(
    providerId,
    (elem) => sql`json_set(${elem}, '$.contextWindowOverrides', json_patch(
      COALESCE(json_extract(${elem}, '$.contextWindowOverrides'), '{}'),
      ${jsonArg({ [modelId]: tokens })}))`,
    ctx,
  )
}

export async function clearDetectedContextWindow(
  providerId: string,
  modelId: string,
  ctx: DbCtx,
): Promise<void> {
  // Guarded on the array so a provider with no cache doesn't gain an empty one.
  await persistProviderRewrite(
    providerId,
    (elem) => sql`CASE WHEN json_type(${elem}, '$.cachedModels') = 'array'
      THEN json_set(${elem}, '$.cachedModels', json((
        SELECT json_group_array(json(
          CASE WHEN json_extract(cm.value, '$.id') = ${modelId}
               THEN ${withoutDetectedWindow(sql`cm.value`)}
               ELSE cm.value END))
        FROM json_each(${elem}, '$.cachedModels') cm)))
      ELSE ${elem} END`,
    ctx,
  )
}
