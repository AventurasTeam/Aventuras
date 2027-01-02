import { clearTruncationNotices } from '@/lib/ai'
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
import {
  appSettingsUpdateOp,
  missingReferences,
  referenceGuard,
  rehydrateOrThrowStale,
  runGuarded,
  type BatchGuard,
  type References,
} from './persist'
import { profileNameGuard } from './profile-name-guard'
import {
  planStoryDefaultsOp,
  storyDefaultsStatement,
  type HeldStoryDefaults,
  type PlannedStoryDefaultsOp,
  type StoryDefaultsOp,
} from './story-defaults'

/**
 * One change a save session commits. None adds or deletes a provider or a profile: those are
 * immediate writers of their own.
 */
export type AppSettingsOp =
  | { readonly kind: 'patch-provider'; readonly providerId: string; readonly patch: ProviderPatch }
  | { readonly kind: 'patch-profile'; readonly profileId: string; readonly patch: ProfilePatch }
  | { readonly kind: 'set-assignment'; readonly agent: AgentId; readonly profileId: string | null }
  | StoryDefaultsOp

type PlannedOp =
  | { kind: 'patch-provider'; providerId: string; applied: AppliedProviderPatch }
  | { kind: 'patch-profile'; profileId: string; applied: AppliedProfilePatch }
  | { kind: 'set-assignment'; agent: AgentId; profileId: string | null }
  | PlannedStoryDefaultsOp

function referencesOf(ops: readonly AppSettingsOp[]): References {
  const providerIds = new Set<string>()
  const profileIds = new Set<string>()
  for (const op of ops) {
    switch (op.kind) {
      case 'patch-provider':
        providerIds.add(op.providerId)
        break
      case 'patch-profile': {
        profileIds.add(op.profileId)
        const modelProviderId = op.patch.set?.modelRef?.providerId
        if (modelProviderId !== undefined) providerIds.add(modelProviderId)
        break
      }
      case 'set-assignment':
        if (op.profileId !== null) profileIds.add(op.profileId)
        break
      case 'patch-default-story-settings':
      case 'set-default-suggestion-categories':
      case 'set-lore-create-cap':
        break
      // Every kind is named: one added later can't skip the reference guard unseen.
      default: {
        const unreachable: never = op
        return unreachable
      }
    }
  }
  return { providerIds: [...providerIds], profileIds: [...profileIds] }
}

// References are checked before any patch is parsed, so a stale one reports as stale whatever else
// the list holds. Then each op applies to a working copy in list order, so a later op on an element
// sees the earlier one's result, as its statement does in SQL.
function planOps(ops: readonly AppSettingsOp[]): { planned: PlannedOp[]; refs: References } {
  const held = appSettingsStore.getAppSettings()
  const refs = referencesOf(ops)
  const missing = missingReferences(refs, held)
  if (missing !== null) throw new AppSettingsStaleReferenceError(missing)
  const providers = new Map<string, ProviderInstance>(held.providers.map((p) => [p.id, p]))
  const profiles = new Map<string, ModelProfile>(held.profiles.map((p) => [p.id, p]))
  let defaults: HeldStoryDefaults = held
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
    } else if (op.kind === 'set-assignment') {
      planned.push(op)
    } else {
      const next = planStoryDefaultsOp(defaults, op)
      defaults = next.held
      planned.push(next.planned)
    }
  }
  return { planned, refs }
}

// A later rename of one profile replaces an earlier one, as its statement does in SQL.
function renamesOf(planned: readonly PlannedOp[]): Map<string, string> {
  const names = new Map<string, string>()
  for (const op of planned) {
    if (op.kind === 'patch-profile' && op.applied.patch.set.name !== undefined) {
      names.set(op.profileId, op.applied.element.name)
    }
  }
  return names
}

function guardsOf(planned: readonly PlannedOp[], refs: References): BatchGuard[] {
  const renames = [...renamesOf(planned)].map(([id, name]) => ({ id, name }))
  return renames.length === 0
    ? [referenceGuard(refs)]
    : [referenceGuard(refs), profileNameGuard(renames)]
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
    case 'patch-default-story-settings':
    case 'set-default-suggestion-categories':
    case 'set-lore-create-cap':
      return storyDefaultsStatement(db, op)
  }
}

/**
 * A save session's commit: every op in one transaction, then one re-read. A reference to a provider
 * or profile no longer stored throws `AppSettingsStaleReferenceError` with nothing written, whether
 * the store or only the row has lost it; a rename the row's names refuse throws
 * `ProfileNameTakenError`, nothing written; a write that landed with a failed re-read throws
 * `AppSettingsStaleStoreError`.
 */
export async function commitAppSettingsOps(
  ops: readonly AppSettingsOp[],
  ctx: DbCtx,
): Promise<void> {
  if (ops.length === 0) return
  const { planned, refs } = planOps(ops)
  await runGuarded(
    guardsOf(planned, refs),
    planned.map((op) => opStatement(ctx.db, op)),
    ctx,
  )
  // The cache is gone once the batch lands, whether or not the re-read below succeeds.
  for (const op of planned) {
    if (op.kind === 'patch-provider' && op.applied.wipe.kind === 'always') {
      clearTruncationNotices(op.providerId)
    }
  }
  await rehydrateOrThrowStale(ctx)
}
