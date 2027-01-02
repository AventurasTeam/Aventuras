import { useCallback, useMemo, type ReactElement, type ReactNode } from 'react'

import {
  createSaveSession,
  type CommitErrorKind,
  type SaveSessionApi,
  type SaveSessionProviderProps,
  type SessionPart,
} from '@/components/settings/save-session-core'
import {
  AppSettingsStaleReferenceError,
  AppSettingsStaleStoreError,
  commitAppSettingsOps,
  ProfileNameTakenError,
  type AppSettingsOp,
} from '@/lib/actions'
import type { DbCtx } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import { appSettingsTabOrder, type AppSettingsFormTabId } from './tabs'

// Node (vitest) leaves __DEV__ undefined, so the check runs there too.
const DEV_CHECKS = typeof __DEV__ === 'undefined' || __DEV__

type WrittenKey = { element: string; key: string }

function patchKeys(patch: {
  readonly set?: object
  readonly remove?: readonly string[]
}): string[] {
  return [...Object.keys(patch.set ?? {}), ...(patch.remove ?? [])]
}

function writtenKeys(op: AppSettingsOp): WrittenKey[] {
  switch (op.kind) {
    case 'patch-provider':
      return patchKeys(op.patch).map((key) => ({ element: `providers[${op.providerId}]`, key }))
    case 'patch-profile':
      return patchKeys(op.patch).map((key) => ({ element: `profiles[${op.profileId}]`, key }))
    case 'set-assignment':
      return [{ element: 'assignments', key: op.agent }]
    case 'patch-default-story-settings':
      return patchKeys(op.patch).map((key) => ({ element: 'defaultStorySettings', key }))
    case 'set-default-suggestion-categories':
      return [{ element: 'defaultSuggestionCategories', key: op.mode }]
    case 'set-lore-create-cap':
      return [{ element: 'appSettings', key: 'closeLoreCreateCap' }]
  }
}

function reportCollision(
  owner: string,
  sectionId: string,
  element: string,
  key: string,
  devChecks: boolean,
): void {
  // A wiring error: each key of a card, a profile or a slot belongs to one section. Dev refuses
  // the save; prod keeps both ops, which apply in list order, rather than refusing every save.
  if (devChecks) {
    throw new Error(
      `App Settings sections "${owner}" and "${sectionId}" both write ${element}.${key}`,
    )
  }
  logger.error('action_layer.app_settings_key_collision', { owner, sectionId, element, key })
}

/** The dirty sections' ops as one list, in the order given; `devChecks` is the dev-check seam. */
export function mergeAppSettingsOps(
  parts: readonly SessionPart<readonly AppSettingsOp[]>[],
  devChecks: boolean = DEV_CHECKS,
): AppSettingsOp[] {
  const owners = new Map<string, string>()
  const merged: AppSettingsOp[] = []
  for (const part of parts) {
    for (const op of part.contribution) {
      for (const { element, key } of writtenKeys(op)) {
        const slot = `${element}.${key}`
        const owner = owners.get(slot)
        if (owner === undefined) owners.set(slot, part.id)
        else if (owner !== part.id) reportCollision(owner, part.id, element, key, devChecks)
      }
      merged.push(op)
    }
  }
  return merged
}

export function classifyAppSettingsCommitError(error: unknown): CommitErrorKind {
  if (error instanceof AppSettingsStaleStoreError) return 'stale-store'
  // A name the row's other profiles took is refused whole too; the reloaded store shows the clash.
  // Unreloaded, the store can't show either reason, so the save reports a failure.
  if (error instanceof AppSettingsStaleReferenceError || error instanceof ProfileNameTakenError) {
    return error.storeReloaded ? 'stale-reference' : 'failed'
  }
  return 'failed'
}

const core = createSaveSession<AppSettingsFormTabId, readonly AppSettingsOp[], AppSettingsOp[]>({
  surface: 'App Settings',
  names: {
    provider: 'AppSettingsSaveSessionProvider',
    useSession: 'useAppSettingsSaveSession',
    useSection: 'useAppSettingsSection',
  },
  logPrefix: 'action_layer.app_settings',
  tabOrder: appSettingsTabOrder,
  merge: mergeAppSettingsOps,
  classifyError: classifyAppSettingsCommitError,
  singleDirtyTab: true,
  resetOnStaleStore: true,
})

export const AppSettingsSaveSessionProvider: (
  props: SaveSessionProviderProps<AppSettingsOp[]>,
) => ReactElement = core.SaveSessionProvider
const useCoreSaveSession = core.useSaveSession
const useCoreSection = core.useSection

function providerOwner(providerId: string): string {
  return `provider:${providerId}`
}

/** Omits `discardOwner`: owners are keyed internally, so only `discardProvider` names one. */
export type AppSettingsSaveSessionApi = Omit<
  SaveSessionApi<AppSettingsFormTabId>,
  'discardOwner'
> & {
  /** Resets every section registered with this provider's id. */
  discardProvider: (providerId: string) => void
}

export function useAppSettingsSaveSession(): AppSettingsSaveSessionApi {
  const session = useCoreSaveSession()
  const { discardOwner } = session
  const discardProvider = useCallback(
    (providerId: string) => discardOwner(providerOwner(providerId)),
    [discardOwner],
  )
  return useMemo(() => ({ ...session, discardProvider }), [session, discardProvider])
}

export type AppSettingsSectionRegistration = {
  id: string
  tab: AppSettingsFormTabId
  /** Order among the tab's sections, lowest first; absent reads as 0, ties fall to `id`. */
  rank?: number
  /** Keys the section to its provider so `discardProvider` resets it with the others. */
  providerId?: string
  dirtyFields: readonly string[]
  /** This section's ops for the save; side-effect free. */
  getOps: () => readonly AppSettingsOp[]
  /**
   * The draft the after-commit check compares, read before and after the commit. Required: the
   * commit reloads the stored values an op was built against, so ops can't show a draft that moved.
   */
  getDraftSnapshot: () => unknown
  invalidReason?: string
  reset: () => void
}

export function useAppSettingsSection({
  id,
  tab,
  rank,
  providerId,
  dirtyFields,
  getOps,
  getDraftSnapshot,
  invalidReason,
  reset,
}: AppSettingsSectionRegistration): void {
  useCoreSection({
    id,
    tab,
    rank,
    owner: providerId === undefined ? undefined : providerOwner(providerId),
    dirtyFields,
    getContribution: getOps,
    getDraftSnapshot,
    invalidReason,
    reset,
  })
}

function announceSaved(): void {
  toast.success(t('settings:save.saved'))
}

// A stale store means the write landed: telling the user it failed sends them to enter it again.
function reportSaveFailed(error: unknown): void {
  const stale = error instanceof AppSettingsStaleStoreError
  // The core wraps a section's build failure in a message naming only the section.
  const cause =
    error instanceof Error && error.cause !== undefined ? { cause: messageOf(error.cause) } : {}
  logger.error('action_layer.app_settings_save_failed', {
    stale,
    error: messageOf(error),
    ...cause,
  })
  if (stale) toast.warning(t('settings:save.stale'))
  else if (error instanceof ProfileNameTakenError) {
    const { names } = error
    toast.error(t('settings:save.nameTaken', { count: names.length, names: names.join(', ') }))
  } else toast.error(t('settings:save.failed'))
}

/** The route's session: the real commit, its toasts and its logs. Pass a stable `ctx`. */
export function AppSettingsSaveSession({
  ctx,
  children,
}: {
  ctx: DbCtx
  children: ReactNode
}): ReactElement {
  const onCommit = useCallback((ops: AppSettingsOp[]) => commitAppSettingsOps(ops, ctx), [ctx])
  return (
    <AppSettingsSaveSessionProvider
      onCommit={onCommit}
      onSaved={announceSaved}
      onSaveFailed={reportSaveFailed}
    >
      {children}
    </AppSettingsSaveSessionProvider>
  )
}
