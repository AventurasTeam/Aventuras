import { sql } from 'drizzle-orm'

import { LIVE_AGENT_IDS, type LiveAgentId } from '@/lib/ai'
import {
  AGENT_IDS,
  type AgentId,
  type ModelProfile,
  appSettings,
  modelProfileSchema,
} from '@/lib/db'
import { generateId } from '@/lib/ids'
import { appSettingsStore } from '@/lib/stores'

import { AppSettingsStaleReferenceError, AppSettingsStaleViewError } from './errors'
import { jsonArg } from './json-write'
import {
  appSettingsUpdateOp,
  referenceGuard,
  rehydrateOrThrowStale,
  runGuarded,
  type BatchGuard,
} from './persist'
import { profileNameGuard } from './profile-name-guard'
import type { DbCtx } from '../types'

export type CreateProfileInput = { name: string; description?: string } & Partial<
  Omit<ModelProfile, 'id' | 'kind' | 'name' | 'description'>
>

export type DeleteProfileResult =
  | { status: 'deleted'; readonly unsetAgents: readonly AgentId[] }
  | { status: 'refused-narrative' }
  | { status: 'missing' }

// A key outside the schema throws rather than being stripped, as the patch builder's do.
const newProfileSchema = modelProfileSchema.strict()

/**
 * Appends an agent profile under a fresh id, with no `modelRef` unless the input gives one. A name
 * another profile has, trimmed and ignoring case, throws `ProfileNameTakenError`, nothing written.
 */
export async function createProfile(input: CreateProfileInput, ctx: DbCtx): Promise<string> {
  // `id` and `kind` go after the fields, so no caller can name either.
  const profile = newProfileSchema.parse({ ...input, id: generateId('prof'), kind: 'agent' })
  await runGuarded(
    [profileNameGuard([{ id: profile.id, name: profile.name }])],
    [
      appSettingsUpdateOp(ctx.db, {
        profiles: sql`json_insert(${appSettings.profiles}, '$[#]', ${jsonArg(profile)})`,
      }),
    ],
    ctx,
  )
  await rehydrateOrThrowStale(ctx)
  return profile.id
}

/**
 * Appends a copy of the saved profile's every field but `id`, `kind` and `name`, read from the row
 * in the batch; the copy is always an agent profile. Refuses a name as `createProfile` does.
 */
export async function duplicateProfile(
  profileId: string,
  opts: { name: string },
  ctx: DbCtx,
): Promise<string> {
  if (!appSettingsStore.getAppSettings().profiles.some((p) => p.id === profileId)) {
    throw new AppSettingsStaleReferenceError({ profileIds: [profileId] })
  }
  const id = generateId('prof')
  // The row's copy, not the store's: a change whose re-read failed is already the saved profile.
  const source = sql`(SELECT p.value FROM json_each(${appSettings.profiles}) p
    WHERE json_extract(p.value, '$.id') = ${profileId})`
  const copy = sql`json_set(${source}, '$.id', ${id}, '$.kind', 'agent', '$.name', ${opts.name})`
  await runGuarded(
    [
      referenceGuard({ providerIds: [], profileIds: [profileId] }),
      profileNameGuard([{ id, name: opts.name }]),
    ],
    [
      appSettingsUpdateOp(ctx.db, {
        profiles: sql`json_insert(${appSettings.profiles}, '$[#]', ${copy})`,
      }),
    ],
    ctx,
  )
  await rehydrateOrThrowStale(ctx)
  return id
}

function sameAgents(a: readonly LiveAgentId[], b: readonly LiveAgentId[]): boolean {
  return a.length === b.length && a.every((agent) => b.includes(agent))
}

// The live agents only: `translation` and `retrieval` have no row, so the confirm never names them
// and the delete unsets them silently.
function deleteImpactGuard(profileId: string, liveAgents: readonly LiveAgentId[]): BatchGuard {
  const assigned = sql`SELECT a.key FROM json_each(${appSettings.assignments}) a
    WHERE a.value = ${profileId} AND a.key IN (SELECT value FROM json_each(${jsonArg(LIVE_AGENT_IDS)}))`
  const confirmed = sql`SELECT value FROM json_each(${jsonArg(liveAgents)})`
  return {
    at: 'before',
    violated: sql`EXISTS (${assigned} EXCEPT ${confirmed}) OR EXISTS (${confirmed} EXCEPT ${assigned})`,
    refusal: (row) => {
      const stored = LIVE_AGENT_IDS.filter((agent) => row.assignments[agent] === profileId)
      return sameAgents(stored, liveAgents)
        ? null
        : (options) =>
            new AppSettingsStaleViewError(
              `the live agents assigned to profile ${profileId}`,
              options,
            )
    },
  }
}

/**
 * Removes an agent profile and every assignment naming it in one statement, both matched in SQL
 * so a slot without a row assigned since the store was read is unset too. `liveAgents` is the
 * confirm's list: when the row's live agents on the profile differ, it throws
 * `AppSettingsStaleViewError`, nothing written. `unsetAgents` is the store's view.
 */
export async function deleteProfile(
  profileId: string,
  confirmed: { liveAgents: readonly LiveAgentId[] },
  ctx: DbCtx,
): Promise<DeleteProfileResult> {
  const { profiles, assignments } = appSettingsStore.getAppSettings()
  const profile = profiles.find((p) => p.id === profileId)
  if (profile === undefined) return { status: 'missing' }
  if (profile.kind === 'narrative') return { status: 'refused-narrative' }
  const unsetAgents = AGENT_IDS.filter((agent) => assignments[agent] === profileId)
  await runGuarded(
    [deleteImpactGuard(profileId, confirmed.liveAgents)],
    [
      appSettingsUpdateOp(ctx.db, {
        profiles: sql`(SELECT json_group_array(json(p.value))
          FROM json_each(${appSettings.profiles}) p
          WHERE json_extract(p.value, '$.id') IS NOT ${profileId})`,
        assignments: sql`(SELECT json_group_object(a.key, a.value)
          FROM json_each(${appSettings.assignments}) a
          WHERE a.value IS NOT ${profileId})`,
      }),
    ],
    ctx,
  )
  await rehydrateOrThrowStale(ctx)
  return { status: 'deleted', unsetAgents }
}
