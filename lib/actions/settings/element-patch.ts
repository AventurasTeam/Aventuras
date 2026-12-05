import { sql, type SQL } from 'drizzle-orm'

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
  set?: Partial<Pick<ProviderInstance, (typeof PROVIDER_PATCH_SET_KEYS)[number]>>
  remove?: readonly (typeof PROVIDER_PATCH_REMOVE_KEYS)[number][]
}

type ProfileFields = Omit<ModelProfile, 'id' | 'kind'>

/** The profile keys the schema lets go missing: the only ones a patch may remove. */
export type OptionalProfileKey = {
  [K in keyof ProfileFields]-?: object extends Pick<ProfileFields, K> ? K : never
}[keyof ProfileFields]

export type ProfilePatch = { set?: Partial<ProfileFields>; remove?: readonly OptionalProfileKey[] }

const PROVIDER_SETTABLE: ReadonlySet<string> = new Set<string>(PROVIDER_PATCH_SET_KEYS)
const PROVIDER_REMOVABLE: ReadonlySet<string> = new Set<string>(PROVIDER_PATCH_REMOVE_KEYS)
// Read from the schema, so a field added to a profile is patchable with no edit here. A required
// key passes this check; the parse of the merged profile refuses its removal.
const PROFILE_KEYS: ReadonlySet<string> = new Set(
  Object.keys(modelProfileSchema.shape).filter((key) => key !== 'id' && key !== 'kind'),
)

// json_patch merges an object key by key: a merged header map keeps a header the user deleted, a
// null among customJson's values would delete its key, and modelRef must land with both its keys.
const PROVIDER_WHOLE_KEYS: ReadonlySet<string> = new Set(['customHeaders'])
const PROFILE_WHOLE_KEYS: ReadonlySet<string> = new Set(['customJson', 'modelRef'])

type CheckedPatch = { set: Record<string, unknown>; remove: readonly string[] }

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
  // would strip it and drop the caller's field unseen.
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

/**
 * The provider as `patch` leaves it, parsed: the values its statement writes. Throws, before any
 * SQL, on a key the patch may not touch and on a merged element the schema rejects.
 */
export function applyProviderPatch(
  current: ProviderInstance,
  patch: ProviderPatch,
): ProviderInstance {
  const checked = checkedPatch('provider', patch, PROVIDER_SETTABLE, PROVIDER_REMOVABLE)
  return providerInstanceSchema.parse(withPatch(current, checked))
}

/** The profile as `patch` leaves it, parsed; throws as `applyProviderPatch` does. */
export function applyProfilePatch(current: ModelProfile, patch: ProfilePatch): ModelProfile {
  const checked = checkedPatch('profile', patch, PROFILE_KEYS, PROFILE_KEYS)
  return modelProfileSchema.parse(withPatch(current, checked))
}

// Every path is `$.<key>` for a key checkedPatch admitted from a closed set, never an id.
function elementPatchExpr(
  elem: SQL,
  { set, remove }: CheckedPatch,
  applied: object,
  whole: ReadonlySet<string>,
): SQL {
  const values = applied as Record<string, unknown>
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

/** `elem`, a stored provider element, with `patch` written; `applied` is `applyProviderPatch`'s result. */
export function providerPatchExpr(elem: SQL, patch: ProviderPatch, applied: ProviderInstance): SQL {
  const checked = checkedPatch('provider', patch, PROVIDER_SETTABLE, PROVIDER_REMOVABLE)
  return elementPatchExpr(elem, checked, applied, PROVIDER_WHOLE_KEYS)
}

/** `elem`, a stored profile element, with `patch` written; `applied` is `applyProfilePatch`'s result. */
export function profilePatchExpr(elem: SQL, patch: ProfilePatch, applied: ModelProfile): SQL {
  const checked = checkedPatch('profile', patch, PROFILE_KEYS, PROFILE_KEYS)
  return elementPatchExpr(elem, checked, applied, PROFILE_WHOLE_KEYS)
}
