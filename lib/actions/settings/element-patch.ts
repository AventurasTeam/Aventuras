import { sql, type SQL } from 'drizzle-orm'

import { normalizeEndpoint } from '@/lib/ai'
import {
  modelProfileSchema,
  providerInstanceSchema,
  type ModelProfile,
  type ProviderInstance,
} from '@/lib/db'

import { jsonArg } from './json-write'

export const PROVIDER_PATCH_SET_KEYS = [
  'displayName',
  'apiKey',
  'endpoint',
  'customHeaders',
  'embedBatchTokenLimit',
] as const
export const PROVIDER_PATCH_REMOVE_KEYS = [
  'endpoint',
  'customHeaders',
  'embedBatchTokenLimit',
] as const

/** A provider card's own fields. Model lists, overrides and the cache have writers of their own. */
export type ProviderPatch = {
  readonly set?: Readonly<Partial<Pick<ProviderInstance, (typeof PROVIDER_PATCH_SET_KEYS)[number]>>>
  readonly remove?: readonly (typeof PROVIDER_PATCH_REMOVE_KEYS)[number][]
}

type ProfileFields = Omit<ModelProfile, 'id' | 'kind'>

/** The profile keys the schema lets go missing: the only ones a patch may remove. */
export type OptionalProfileKey = {
  [K in keyof ProfileFields]-?: object extends Pick<ProfileFields, K> ? K : never
}[keyof ProfileFields]

export type ProfilePatch = {
  readonly set?: Readonly<Partial<ProfileFields>>
  readonly remove?: readonly OptionalProfileKey[]
}

/** What a provider patch does to the model cache; `applyProviderPatch` decides it. */
export type EndpointWipe =
  | { kind: 'none' }
  | { kind: 'always' }
  | { kind: 'if-stored-differs'; held: string | undefined }

const PROVIDER_SETTABLE: ReadonlySet<string> = new Set<string>(PROVIDER_PATCH_SET_KEYS)
const PROVIDER_REMOVABLE: ReadonlySet<string> = new Set<string>(PROVIDER_PATCH_REMOVE_KEYS)
// Read from the schema, so a field added to a profile is patchable with no edit here. A required
// key passes this check; the parse of the merged profile refuses its removal.
const PROFILE_KEYS: ReadonlySet<string> = new Set(
  Object.keys(modelProfileSchema.shape).filter((key) => key !== 'id' && key !== 'kind'),
)

// json_patch merges key by key: a merged value keeps stored keys the new one lacks (a header the
// user deleted, a model ref's), and a null among customJson's values would delete its key.
const PROVIDER_WHOLE_KEYS: ReadonlySet<string> = new Set(['customHeaders'])
const PROFILE_WHOLE_KEYS: ReadonlySet<string> = new Set(['customJson', 'modelRef'])

type CheckedPatch = {
  readonly set: Readonly<Record<string, unknown>>
  readonly remove: readonly string[]
}

declare const applied: unique symbol

/** Minted by `applyProviderPatch` alone, so the statement writes the element its patch produced. */
export type AppliedProviderPatch = {
  /** The provider as the patch leaves it, parsed: the values the statement writes. */
  readonly element: ProviderInstance
  readonly patch: CheckedPatch
  readonly wipe: EndpointWipe
  readonly [applied]: true
}

/** Minted by `applyProfilePatch` alone, as `AppliedProviderPatch` is. */
export type AppliedProfilePatch = {
  readonly element: ModelProfile
  readonly patch: CheckedPatch
  readonly [applied]: true
}

function checkedPatch(
  element: 'provider' | 'profile',
  patch: { set?: object; remove?: readonly string[] },
  settable: ReadonlySet<string>,
  removable: ReadonlySet<string>,
): CheckedPatch {
  // An explicit undefined typechecks under Partial and has no JSON form: it leaves the key as is.
  const set = Object.fromEntries(
    Object.entries(patch.set ?? {}).filter(([, value]) => value !== undefined),
  )
  const remove = patch.remove ?? []
  // The patch type is a compile-time claim: a key it doesn't list throws here, where the parse
  // would strip it unseen or keep a field this patch may not touch.
  for (const key of Object.keys(set)) {
    if (!settable.has(key)) throw new Error(`A ${element} patch can't set "${key}"`)
  }
  for (const key of remove) {
    if (!removable.has(key)) throw new Error(`A ${element} patch can't remove "${key}"`)
    if (key in set) throw new Error(`A ${element} patch both sets and removes "${key}"`)
  }
  return { set, remove }
}

function withPatch(current: object, { set, remove }: CheckedPatch): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries({ ...current, ...set }).filter(([key]) => !remove.includes(key)),
  )
}

// Normalized against the working element; when that matches, the statement still wipes if the
// row's raw endpoint is no longer the working one's, since a spurious wipe costs only a refetch.
function endpointWipe(
  working: ProviderInstance,
  patch: CheckedPatch,
  element: ProviderInstance,
): EndpointWipe {
  const touchesEndpoint = patch.set.endpoint !== undefined || patch.remove.includes('endpoint')
  if (!touchesEndpoint) return { kind: 'none' }
  if (normalizeEndpoint(working.endpoint) !== normalizeEndpoint(element.endpoint)) {
    return { kind: 'always' }
  }
  return { kind: 'if-stored-differs', held: working.endpoint }
}

/**
 * `patch` applied to the provider and parsed, with the cache wipe it calls for. Throws, before any
 * SQL, on a key the patch may not touch and on a merged element the schema rejects.
 */
export function applyProviderPatch(
  current: ProviderInstance,
  patch: ProviderPatch,
): AppliedProviderPatch {
  const checked = checkedPatch('provider', patch, PROVIDER_SETTABLE, PROVIDER_REMOVABLE)
  const element = providerInstanceSchema.parse(withPatch(current, checked))
  const wipe = endpointWipe(current, checked, element)
  return { element, patch: checked, wipe } as AppliedProviderPatch
}

/** `patch` applied to the profile and parsed; throws as `applyProviderPatch` does. */
export function applyProfilePatch(current: ModelProfile, patch: ProfilePatch): AppliedProfilePatch {
  const checked = checkedPatch('profile', patch, PROFILE_KEYS, PROFILE_KEYS)
  const element = modelProfileSchema.parse(withPatch(current, checked))
  return { element, patch: checked } as AppliedProfilePatch
}

// Every path is `$.<key>` for a key checkedPatch admitted from a closed set, never an id.
function elementPatchExpr(
  elem: SQL,
  { set, remove }: CheckedPatch,
  element: object,
  whole: ReadonlySet<string>,
): SQL {
  const values = element as Record<string, unknown>
  const merge: Record<string, unknown> = {}
  for (const key of Object.keys(set)) {
    if (!whole.has(key)) merge[key] = values[key]
  }
  // json_patch deletes a key whose patch value is null: the removal mechanism.
  for (const key of remove) {
    if (!whole.has(key)) merge[key] = null
  }
  let expr = Object.keys(merge).length > 0 ? sql`json_patch(${elem}, ${jsonArg(merge)})` : elem
  for (const key of Object.keys(set)) {
    if (whole.has(key)) expr = sql`json_set(${expr}, ${`$.${key}`}, ${jsonArg(values[key])})`
  }
  for (const key of remove) {
    if (whole.has(key)) expr = sql`json_remove(${expr}, ${`$.${key}`})`
  }
  return expr
}

// The user's lists and overrides are keyed by model id and survive; only detected facts go.
function withoutModelCache(expr: SQL): SQL {
  return sql`json_remove(${expr}, '$.cachedModels', '$.cachedAt')`
}

/** `elem`, a stored provider element, with the applied patch written and its cache wipe done. */
export function providerPatchExpr(elem: SQL, { element, patch, wipe }: AppliedProviderPatch): SQL {
  const patched = elementPatchExpr(elem, patch, element, PROVIDER_WHOLE_KEYS)
  switch (wipe.kind) {
    case 'none':
      return patched
    case 'always':
      return withoutModelCache(patched)
    case 'if-stored-differs': {
      // Raw, never normalized: a row whose endpoint moved on since the store's read may hold a
      // cache fetched from elsewhere. `IS NOT` so an absent endpoint compares as NULL.
      const moved = sql`json_extract(${elem}, '$.endpoint') IS NOT ${wipe.held ?? null}`
      return sql`CASE WHEN ${moved} THEN ${withoutModelCache(patched)} ELSE ${patched} END`
    }
  }
}

/** `elem`, a stored profile element, with the applied patch written. */
export function profilePatchExpr(elem: SQL, { element, patch }: AppliedProfilePatch): SQL {
  return elementPatchExpr(elem, patch, element, PROFILE_WHOLE_KEYS)
}
