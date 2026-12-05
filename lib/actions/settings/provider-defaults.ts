import {
  hasFetchedModelList,
  modelSettingsOf,
  overrideSettingsOf,
  PROVIDER_DEFAULTS,
  type ProviderDefaultsTable,
  type ProviderTypeDefaults,
} from '@/lib/ai'
import { modelProfileSchema, type ModelProfile, type ProviderInstance, type SqlOp } from '@/lib/db'
import { generateId } from '@/lib/ids'
import { appSettingsStore } from '@/lib/stores'

import { appSettingsUpdateOp, persistAppSettingsOps } from './persist'
import type { DbCtx } from '../types'

export type ResetProfilesResult = {
  path: 'defaults' | 'no-defaults'
  sourceType: ProviderInstance['type'] | null
}

type ProfileSeed = { profiles: ModelProfile[]; assignments: Record<string, string> }

function unsetSeed(): ProfileSeed {
  return {
    profiles: [
      modelProfileSchema.parse({ id: generateId('prof'), kind: 'narrative', name: 'Narrative' }),
    ],
    assignments: {},
  }
}

function entrySeed(
  entry: ProviderTypeDefaults,
  providerId: string,
  modelIds: readonly string[],
): ProfileSeed {
  const listed = new Set(modelIds)
  // An empty list is unknown, not wrong (R25): only a list that lacks the model leaves it unset.
  const modelRefOf = (modelId: string) =>
    listed.size > 0 && !listed.has(modelId) ? {} : { modelRef: { providerId, modelId } }
  const narrative = modelProfileSchema.parse({
    ...overrideSettingsOf('narrative', entry.narrative),
    ...modelRefOf(entry.narrative.modelId),
    id: generateId('prof'),
    kind: 'narrative',
    name: 'Narrative',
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
 * runs nothing. A type with no entry seeds one unset narrative profile and no assignments.
 */
export function buildProfileSeedOps(
  input: {
    provider: Pick<ProviderInstance, 'id' | 'type'>
    modelIds: readonly string[]
    table?: ProviderDefaultsTable
  },
  db: DbCtx['db'],
): SqlOp[] {
  const entry = (input.table ?? PROVIDER_DEFAULTS)[input.provider.type]
  const seed =
    entry === undefined ? unsetSeed() : entrySeed(entry, input.provider.id, input.modelIds)
  return [appSettingsUpdateOp(db, seed)]
}

// The ids a fetched list makes checkable: its flagged entries and the custom ids (an unflagged
// entry is a probe's or a removed custom id's leftover); none with no fetched list (C10).
function listedModelIds(provider: ProviderInstance): string[] {
  if (!hasFetchedModelList(provider)) return []
  return [
    ...new Set([
      ...(provider.cachedModels ?? []).filter((model) => model.listed === true).map((m) => m.id),
      ...(provider.customModelIds ?? []),
    ]),
  ]
}

/**
 * `Reset Profiles to defaults`: re-seeds both columns from the stored default provider's type.
 * No default provider, or one no longer stored, takes the no-defaults path with no source type.
 */
export async function resetProfiles(
  ctx: DbCtx,
  opts?: { table?: ProviderDefaultsTable },
): Promise<ResetProfilesResult> {
  const table = opts?.table ?? PROVIDER_DEFAULTS
  const { providers, defaultProviderId } = appSettingsStore.getAppSettings()
  const provider = providers.find((p) => p.id === defaultProviderId)
  if (provider === undefined) {
    await persistAppSettingsOps([appSettingsUpdateOp(ctx.db, unsetSeed())], ctx)
    return { path: 'no-defaults', sourceType: null }
  }
  const modelIds = listedModelIds(provider)
  await persistAppSettingsOps(buildProfileSeedOps({ provider, modelIds, table }, ctx.db), ctx)
  return {
    path: table[provider.type] === undefined ? 'no-defaults' : 'defaults',
    sourceType: provider.type,
  }
}
