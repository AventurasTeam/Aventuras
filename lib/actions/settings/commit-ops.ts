import { eq, sql, type AnyColumn, type SQL } from 'drizzle-orm'

import { clearTruncationNotices, normalizeEndpoint } from '@/lib/ai'
import {
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type AgentId,
  type DbCtx,
  type ModelProfile,
  type ProviderInstance,
  type SqlOp,
} from '@/lib/db'
import { appSettingsStore, rehydrateAppSettings } from '@/lib/stores'

import {
  applyProfilePatch,
  applyProviderPatch,
  profilePatchExpr,
  providerPatchExpr,
  type AppliedProfilePatch,
  type AppliedProviderPatch,
  type EndpointWipe,
  type ProfilePatch,
  type ProviderPatch,
} from './element-patch'
import { AppSettingsStaleReferenceError } from './errors'
import { jsonArg, jsonMergeObject, jsonRewriteArrayElementById } from './json-write'
import { appSettingsUpdateOp, rehydrateOrThrowStale } from './persist'

/**
 * One change a save session commits. None adds or removes an array element: adding and deleting
 * are immediate writers of their own.
 */
export type AppSettingsOp =
  | { readonly kind: 'patch-provider'; readonly providerId: string; readonly patch: ProviderPatch }
  | { readonly kind: 'patch-profile'; readonly profileId: string; readonly patch: ProfilePatch }
  | { readonly kind: 'set-assignment'; readonly agent: AgentId; readonly profileId: string | null }

type PlannedOp =
  | {
      kind: 'patch-provider'
      providerId: string
      applied: AppliedProviderPatch
      wipe: EndpointWipe
    }
  | { kind: 'patch-profile'; profileId: string; applied: AppliedProfilePatch }
  | { kind: 'set-assignment'; agent: AgentId; profileId: string | null }

type References = { providerIds: readonly string[]; profileIds: readonly string[] }

type HeldElements = { providers: readonly { id: string }[]; profiles: readonly { id: string }[] }

function missingReferences(refs: References, held: HeldElements): References | null {
  const providerIds = refs.providerIds.filter((id) => !held.providers.some((p) => p.id === id))
  const profileIds = refs.profileIds.filter((id) => !held.profiles.some((p) => p.id === id))
  return providerIds.length > 0 || profileIds.length > 0 ? { providerIds, profileIds } : null
}

// Normalized against the working element; when that matches, the statement still wipes if the
// row's raw endpoint is no longer the one held, since a spurious wipe costs only a refetch.
function endpointWipe(held: ProviderInstance, applied: AppliedProviderPatch): EndpointWipe {
  const touchesEndpoint =
    applied.patch.set.endpoint !== undefined || applied.patch.remove.includes('endpoint')
  if (!touchesEndpoint) return { kind: 'none' }
  if (normalizeEndpoint(held.endpoint) !== normalizeEndpoint(applied.element.endpoint)) {
    return { kind: 'always' }
  }
  return { kind: 'if-stored-differs', held: held.endpoint }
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
function planOps(ops: readonly AppSettingsOp[]): { planned: PlannedOp[]; refs: References } {
  const held = appSettingsStore.getAppSettings()
  const refs = referencesOf(ops)
  const missing = missingReferences(refs, held)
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
      planned.push({
        kind: op.kind,
        providerId: op.providerId,
        applied,
        wipe: endpointWipe(current, applied),
      })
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
  return { planned, refs }
}

function opStatement(db: DbCtx['db'], op: PlannedOp): SqlOp {
  switch (op.kind) {
    case 'patch-provider': {
      const { providerId, applied, wipe } = op
      return appSettingsUpdateOp(db, {
        providers: jsonRewriteArrayElementById(appSettings.providers, providerId, (elem) =>
          providerPatchExpr(elem, applied, wipe),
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

function anyMissing(ids: readonly string[], column: AnyColumn): SQL {
  return sql`EXISTS (SELECT 1 FROM json_each(${jsonArg(ids)}) wanted WHERE NOT EXISTS (
    SELECT 1 FROM json_each(${column}) present
    WHERE json_extract(present.value, '$.id') = wanted.value))`
}

// First in the batch and read against the row, not the store: an id deleted since the store's
// read sets providers to NULL, which the column's NOT NULL refuses, rolling the whole batch back.
function referenceGuardOp(db: DbCtx['db'], refs: References): SqlOp {
  return appSettingsUpdateOp(db, {
    providers: sql`CASE
      WHEN ${anyMissing(refs.providerIds, appSettings.providers)}
        OR ${anyMissing(refs.profileIds, appSettings.profiles)}
      THEN NULL ELSE ${appSettings.providers} END`,
  })
}

async function missingFromRow(refs: References, db: DbCtx['db']): Promise<References | null> {
  const [row] = await db
    .select({ providers: appSettings.providers, profiles: appSettings.profiles })
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return row === undefined ? null : missingReferences(refs, row)
}

/**
 * A save session's commit: every op in one transaction, then one re-read. A reference to a provider
 * or profile no longer stored throws `AppSettingsStaleReferenceError` with nothing written, whether
 * the store or only the row has lost it; a write that landed with a failed re-read throws
 * `AppSettingsStaleStoreError`.
 */
export async function commitAppSettingsOps(
  ops: readonly AppSettingsOp[],
  ctx: DbCtx,
): Promise<void> {
  if (ops.length === 0) return
  const { planned, refs } = planOps(ops)
  try {
    await ctx.runInTransaction([
      referenceGuardOp(ctx.db, refs),
      ...planned.map((op) => opStatement(ctx.db, op)),
    ])
  } catch (error) {
    // Told apart by the row, never the error text, which differs between the SQLite drivers.
    const missing = await missingFromRow(refs, ctx.db).catch(() => null)
    if (missing === null) throw error
    // The store then drops what the row lost, so the tab's own invalid reason shows.
    await rehydrateAppSettings(ctx.db)
    throw new AppSettingsStaleReferenceError(missing)
  }
  const rearmed = new Set(
    planned.flatMap((op) =>
      op.kind === 'patch-provider' && op.wipe.kind === 'always' ? [op.providerId] : [],
    ),
  )
  // The cache is gone once the batch lands, whether or not the re-read below succeeds.
  for (const providerId of rearmed) clearTruncationNotices(providerId)
  await rehydrateOrThrowStale(ctx)
}
