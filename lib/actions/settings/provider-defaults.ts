import { sql, type SQL } from 'drizzle-orm'

import {
  checkableModelIds,
  modelSettingsOf,
  overrideSettingsOf,
  PROVIDER_DEFAULTS,
  sameProfileName,
  type ProviderDefaultsTable,
  type ProviderTypeDefaults,
} from '@/lib/ai'
import {
  appSettings,
  modelProfileSchema,
  type ModelProfile,
  type ProviderInstance,
  type SqlOp,
} from '@/lib/db'
import { generateId } from '@/lib/ids'
import { appSettingsStore } from '@/lib/stores'

import { AppSettingsStaleViewError } from './errors'
import { jsonArg } from './json-write'
import {
  appSettingsUpdateOp,
  referenceGuard,
  rehydrateOrThrowStale,
  runGuarded,
  type BatchGuard,
} from './persist'
import type { DbCtx } from '../types'

export type ResetProfilesResult =
  | { path: 'defaults'; sourceType: ProviderInstance['type'] }
  | { path: 'no-defaults'; sourceType: ProviderInstance['type'] | null }

type ProfileSeed = { profiles: ModelProfile[]; assignments: Record<string, string> }

const NARRATIVE_NAME = 'Narrative'

// Assignments resolve by name, and the Profiles tab refuses a name another profile has ignoring
// case, so a repeated name would seed a profile that can't be assigned or saved.
function assertNamesUnique(entry: ProviderTypeDefaults): void {
  const seen: string[] = []
  for (const name of [NARRATIVE_NAME, ...entry.agentProfiles.map((profile) => profile.name)]) {
    if (seen.some((earlier) => sameProfileName(earlier, name))) {
      throw new Error(`Provider defaults name "${name}" twice`)
    }
    seen.push(name)
  }
}

function unsetSeed(): ProfileSeed {
  return {
    profiles: [
      modelProfileSchema.parse({ id: generateId('prof'), kind: 'narrative', name: NARRATIVE_NAME }),
    ],
    assignments: {},
  }
}

function entrySeed(
  entry: ProviderTypeDefaults,
  providerId: string,
  modelIds: readonly string[],
): ProfileSeed {
  assertNamesUnique(entry)
  const listed = new Set(modelIds)
  // An empty list is unknown, not wrong (R25): only a list that lacks the model leaves it unset.
  const modelRefOf = (modelId: string) =>
    listed.size > 0 && !listed.has(modelId) ? {} : { modelRef: { providerId, modelId } }
  const narrative = modelProfileSchema.parse({
    ...overrideSettingsOf('narrative', entry.narrative),
    ...modelRefOf(entry.narrative.modelId),
    id: generateId('prof'),
    kind: 'narrative',
    name: NARRATIVE_NAME,
  })
  const agents = entry.agentProfiles.map(({ name, description, defaults }) =>
    modelProfileSchema.parse({
      ...modelSettingsOf(defaults),
      ...modelRefOf(defaults.modelId),
      id: generateId('prof'),
      kind: 'agent',
      name,
      description,
    }),
  )
  const idByName = new Map(agents.map((profile) => [profile.name, profile.id]))
  const assignments: Record<string, string> = {}
  for (const [agent, profileName] of Object.entries(entry.defaultAssignments)) {
    if (profileName === undefined) continue
    const profileId = idByName.get(profileName)
    if (profileId === undefined) {
      throw new Error(
        `Provider defaults assign ${agent} to "${profileName}", which they don't hold`,
      )
    }
    assignments[agent] = profileId
  }
  return { profiles: [narrative, ...agents], assignments }
}

/**
 * The profiles and assignments a provider's type seeds, as one `UPDATE` replacing both columns;
 * runs nothing. A type with no entry seeds one unset narrative profile and no assignments. Throws
 * on an entry that names a profile twice (trimmed, ignoring case) or assigns an unknown name.
 */
export function buildProfileSeedOps(
  input: {
    provider: Pick<ProviderInstance, 'id' | 'type' | 'cachedAt' | 'cachedModels' | 'customModelIds'>
    table?: ProviderDefaultsTable
  },
  db: DbCtx['db'],
): SqlOp[] {
  const { provider } = input
  const entry = (input.table ?? PROVIDER_DEFAULTS)[provider.type]
  const seed =
    entry === undefined ? unsetSeed() : entrySeed(entry, provider.id, checkableModelIds(provider))
  return [appSettingsUpdateOp(db, seed)]
}

// `checkableModelIds` in SQL, as a set: listed entries and custom ids, none without a fetched list.
function checkableIdsOf(provider: SQL): SQL {
  const listed = sql`json_each(${provider}, '$.cachedModels') m
    WHERE json_extract(m.value, '$.listed') = 1`
  const fetched = sql`(json_extract(${provider}, '$.cachedAt') IS NOT NULL
    AND EXISTS (SELECT 1 FROM ${listed}))`
  // Wrapped: a bare UNION would bind to an EXCEPT written before it.
  return sql`SELECT id FROM (
    SELECT json_extract(m.value, '$.id') AS id FROM ${listed} AND ${fetched}
    UNION SELECT c.value FROM json_each(${provider}, '$.customModelIds') c WHERE ${fetched})`
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  const held = new Set(b)
  return new Set(a).size === held.size && a.every((id) => held.has(id))
}

/**
 * Refuses a seed built from a default the row no longer holds: `default_provider_id`, and that
 * provider's type and checkable ids, or its absence, as the store showed them.
 */
function defaultProviderGuard(
  defaultProviderId: string | null,
  provider: ProviderInstance | undefined,
): BatchGuard {
  const stored = sql`(SELECT p.value FROM json_each(${appSettings.providers}) p
    WHERE json_extract(p.value, '$.id') = ${defaultProviderId})`
  const ids = provider === undefined ? [] : checkableModelIds(provider)
  const wanted = sql`SELECT value FROM json_each(${jsonArg(ids)})`
  const providerMoved =
    provider === undefined
      ? sql`${stored} IS NOT NULL`
      : sql`json_extract(${stored}, '$.type') IS NOT ${provider.type}
          OR EXISTS (${checkableIdsOf(stored)} EXCEPT ${wanted})
          OR EXISTS (${wanted} EXCEPT ${checkableIdsOf(stored)})`
  return {
    at: 'before',
    violated: sql`${appSettings.defaultProviderId} IS NOT ${defaultProviderId} OR ${providerMoved}`,
    refusal: (row) => {
      const held = row.providers.find((p) => p.id === defaultProviderId)
      const same =
        row.defaultProviderId === defaultProviderId &&
        (provider === undefined
          ? held === undefined
          : held !== undefined &&
            held.type === provider.type &&
            sameIds(checkableModelIds(held), ids))
      return same
        ? null
        : (options) => new AppSettingsStaleViewError('the default provider', options)
    },
  }
}

/** Refuses a reset whose row holds another set of profiles than the confirm counted. */
function discardSetGuard(profileIds: readonly string[]): BatchGuard {
  const stored = sql`SELECT json_extract(p.value, '$.id') FROM json_each(${appSettings.profiles}) p`
  const counted = sql`SELECT value FROM json_each(${jsonArg(profileIds)})`
  return {
    at: 'before',
    violated: sql`EXISTS (${stored} EXCEPT ${counted}) OR EXISTS (${counted} EXCEPT ${stored})`,
    refusal: (row) =>
      sameIds(
        row.profiles.map((profile) => profile.id),
        profileIds,
      )
        ? null
        : (options) => new AppSettingsStaleViewError('the profiles the reset discards', options),
  }
}

/**
 * `Reset Profiles to defaults`: re-seeds both columns from the stored default provider's type.
 * No default provider, or one no longer stored, takes the no-defaults path with no source type.
 * `profileIds` are the profiles the confirm counted. Nothing is written when the row no longer
 * holds the default the store showed, what the seed reads from its provider, or those profiles:
 * a provider gone throws `AppSettingsStaleReferenceError`, any other change
 * `AppSettingsStaleViewError`.
 */
export async function resetProfiles(
  confirmed: { profileIds: readonly string[] },
  ctx: DbCtx,
  opts?: { table?: ProviderDefaultsTable },
): Promise<ResetProfilesResult> {
  const table = opts?.table ?? PROVIDER_DEFAULTS
  const { providers, defaultProviderId } = appSettingsStore.getAppSettings()
  const provider = providers.find((p) => p.id === defaultProviderId)
  const guards = [
    ...(provider === undefined
      ? []
      : [referenceGuard({ providerIds: [provider.id], profileIds: [] })]),
    defaultProviderGuard(defaultProviderId, provider),
    discardSetGuard(confirmed.profileIds),
  ]
  const ops =
    provider === undefined
      ? [appSettingsUpdateOp(ctx.db, unsetSeed())]
      : buildProfileSeedOps({ provider, table }, ctx.db)
  await runGuarded(guards, ops, ctx)
  await rehydrateOrThrowStale(ctx)
  if (provider === undefined) return { path: 'no-defaults', sourceType: null }
  return table[provider.type] === undefined
    ? { path: 'no-defaults', sourceType: provider.type }
    : { path: 'defaults', sourceType: provider.type }
}
