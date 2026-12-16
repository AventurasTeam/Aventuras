import {
  checkableModelIds,
  modelSettingsOf,
  overrideSettingsOf,
  PROVIDER_DEFAULTS,
  type ProviderDefaultsTable,
  type ProviderTypeDefaults,
} from '@/lib/ai'
import { modelProfileSchema, type ModelProfile, type ProviderInstance, type SqlOp } from '@/lib/db'
import { generateId } from '@/lib/ids'
import { appSettingsStore } from '@/lib/stores'

import {
  appSettingsUpdateOp,
  persistAppSettingsOps,
  rehydrateOrThrowStale,
  runReferenceGuarded,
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
  const seen = new Set<string>()
  for (const name of [NARRATIVE_NAME, ...entry.agentProfiles.map((profile) => profile.name)]) {
    const folded = name.trim().toLowerCase()
    if (seen.has(folded)) throw new Error(`Provider defaults name "${name}" twice`)
    seen.add(folded)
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

/**
 * `Reset Profiles to defaults`: re-seeds both columns from the stored default provider's type.
 * No default provider, or one no longer stored, takes the no-defaults path with no source type.
 * A defaults seed whose provider the row no longer holds throws `AppSettingsStaleReferenceError`
 * with nothing written.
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
  const ops = buildProfileSeedOps({ provider, table }, ctx.db)
  if (table[provider.type] === undefined) {
    await persistAppSettingsOps(ops, ctx)
    return { path: 'no-defaults', sourceType: provider.type }
  }
  await runReferenceGuarded({ providerIds: [provider.id], profileIds: [] }, ops, ctx)
  await rehydrateOrThrowStale(ctx)
  return { path: 'defaults', sourceType: provider.type }
}
