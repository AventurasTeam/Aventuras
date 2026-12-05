import {
  appSettings,
  type AgentId,
  type DbCtx,
  type ModelProfile,
  type ProviderInstance,
  type SqlOp,
} from '@/lib/db'
import { appSettingsStore } from '@/lib/stores'

import {
  applyProfilePatch,
  applyProviderPatch,
  profilePatchExpr,
  providerPatchExpr,
  type AppliedProfilePatch,
  type AppliedProviderPatch,
  type ProfilePatch,
  type ProviderPatch,
} from './element-patch'
import { AppSettingsStaleReferenceError } from './errors'
import { jsonMergeObject, jsonRewriteArrayElementById } from './json-write'
import { appSettingsUpdateOp, rehydrateOrThrowStale } from './persist'

/**
 * One change a save session commits. None adds or removes an array element: adding and deleting
 * are immediate writers of their own.
 */
export type AppSettingsOp =
  | { kind: 'patch-provider'; providerId: string; patch: ProviderPatch }
  | { kind: 'patch-profile'; profileId: string; patch: ProfilePatch }
  | { kind: 'set-assignment'; agent: AgentId; profileId: string | null }

type PlannedOp =
  | { kind: 'patch-provider'; providerId: string; applied: AppliedProviderPatch }
  | { kind: 'patch-profile'; profileId: string; applied: AppliedProfilePatch }
  | { kind: 'set-assignment'; agent: AgentId; profileId: string | null }

type References = { providerIds: readonly string[]; profileIds: readonly string[] }

type HeldElements = { providers: readonly { id: string }[]; profiles: readonly { id: string }[] }

function missingReferences(refs: References, held: HeldElements): References | null {
  const providerIds = refs.providerIds.filter((id) => !held.providers.some((p) => p.id === id))
  const profileIds = refs.profileIds.filter((id) => !held.profiles.some((p) => p.id === id))
  return providerIds.length > 0 || profileIds.length > 0 ? { providerIds, profileIds } : null
}

function referencesOf(ops: readonly AppSettingsOp[]): References {
  const providerIds = new Set<string>()
  const profileIds = new Set<string>()
  for (const op of ops) {
    if (op.kind === 'patch-provider') {
      providerIds.add(op.providerId)
    } else if (op.kind === 'patch-profile') {
      profileIds.add(op.profileId)
      const modelProviderId = op.patch.set?.modelRef?.providerId
      if (modelProviderId !== undefined) providerIds.add(modelProviderId)
    } else if (op.profileId !== null) {
      profileIds.add(op.profileId)
    }
  }
  return { providerIds: [...providerIds], profileIds: [...profileIds] }
}

// References are checked before any patch is parsed, so a stale one reports as stale whatever else
// the list holds. Then each op applies to a working copy in list order, so a later op on an element
// sees the earlier one's result, as its statement does in SQL.
function planOps(ops: readonly AppSettingsOp[]): PlannedOp[] {
  const held = appSettingsStore.getAppSettings()
  const missing = missingReferences(referencesOf(ops), held)
  if (missing !== null) throw new AppSettingsStaleReferenceError(missing)
  const providers = new Map<string, ProviderInstance>(held.providers.map((p) => [p.id, p]))
  const profiles = new Map<string, ModelProfile>(held.profiles.map((p) => [p.id, p]))
  const planned: PlannedOp[] = []
  for (const op of ops) {
    if (op.kind === 'patch-provider') {
      const current = providers.get(op.providerId)
      if (current === undefined) {
        throw new AppSettingsStaleReferenceError({ providerIds: [op.providerId] })
      }
      const applied = applyProviderPatch(current, op.patch)
      providers.set(op.providerId, applied.element)
      planned.push({ kind: op.kind, providerId: op.providerId, applied })
    } else if (op.kind === 'patch-profile') {
      const current = profiles.get(op.profileId)
      if (current === undefined) {
        throw new AppSettingsStaleReferenceError({ profileIds: [op.profileId] })
      }
      const applied = applyProfilePatch(current, op.patch)
      profiles.set(op.profileId, applied.element)
      planned.push({ kind: op.kind, profileId: op.profileId, applied })
    } else {
      planned.push(op)
    }
  }
  return planned
}

function opStatement(db: DbCtx['db'], op: PlannedOp): SqlOp {
  switch (op.kind) {
    case 'patch-provider': {
      const { providerId, applied } = op
      return appSettingsUpdateOp(db, {
        providers: jsonRewriteArrayElementById(appSettings.providers, providerId, (elem) =>
          providerPatchExpr(elem, applied),
        ),
      })
    }
    case 'patch-profile': {
      const { profileId, applied } = op
      return appSettingsUpdateOp(db, {
        profiles: jsonRewriteArrayElementById(appSettings.profiles, profileId, (elem) =>
          profilePatchExpr(elem, applied),
        ),
      })
    }
    case 'set-assignment': {
      const { agent, profileId } = op
      // One key, never the whole record: a slot changed in the row since the store's read keeps it.
      return appSettingsUpdateOp(db, {
        assignments: jsonMergeObject(appSettings.assignments, { [agent]: profileId }),
      })
    }
  }
}

/**
 * A save session's commit: every op in one transaction, then one re-read. An op naming a provider
 * or profile the store doesn't hold throws `AppSettingsStaleReferenceError` with nothing written; a
 * write that landed with a failed re-read throws `AppSettingsStaleStoreError`.
 */
export async function commitAppSettingsOps(
  ops: readonly AppSettingsOp[],
  ctx: DbCtx,
): Promise<void> {
  if (ops.length === 0) return
  const planned = planOps(ops)
  await ctx.runInTransaction(planned.map((op) => opStatement(ctx.db, op)))
  await rehydrateOrThrowStale(ctx)
}
