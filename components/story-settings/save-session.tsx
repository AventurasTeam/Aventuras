import { type ReactElement, type ReactNode } from 'react'

import {
  createSaveSession,
  type CommitErrorKind,
  type SaveOutcome,
  type SaveSessionApi as CoreSaveSessionApi,
  type SessionPart,
} from '@/components/settings/save-session-core'
import {
  StorySettingsStaleStoreError,
  StorySettingsUnreadableError,
  type StorySettingsPatch,
  type StorySettingsSessionPatch,
} from '@/lib/actions'
import type { StoryDefinition, StoryInfoPatch } from '@/lib/db'
import { logger } from '@/lib/diagnostics'

import { type FlaggedField } from './save-session-state'
import { storySettingsTabOrder, type StorySettingsTabId } from './tabs'

// Read per call: vitest leaves __DEV__ undefined, so the checks run there, and a test can stub
// it false to reach the production branch.
function inDev(): boolean {
  return typeof __DEV__ === 'undefined' || __DEV__
}

/** `devChecks` is an injectable seam: production takes the logging branch, never the throw. */
export function reportKeyCollision(
  owners: Map<string, string>,
  id: string,
  patch: Record<string, unknown>,
  devChecks: boolean = inDev(),
): void {
  for (const key of Object.keys(patch)) {
    const owner = owners.get(key)
    if (owner === undefined) {
      owners.set(key, id)
      continue
    }
    const message = `Story Settings sections "${owner}" and "${id}" both patch the top-level key "${key}". The merge is shallow, so one clobbers the other and the winner depends on mount order.`
    // A wiring error, not a runtime condition: the screen doc assigns each
    // top-level key to exactly one tab. Dev throws, which refuses the save
    // rather than clobbering; prod logs and merges, since refusing every save
    // is worse than a shallow one when `stories` carries no delta to undo.
    if (devChecks) throw new Error(message)
    logger.error('action_layer.story_settings_key_collision', { owner, sectionId: id, key })
  }
}

type SectionDraft = {
  settings: StorySettingsPatch
  columns: StoryInfoPatch
  definition: Partial<StoryDefinition>
}

/** The save was refused whole, and the route has shown why: the session reads it as invalid. */
export class StorySettingsInvalidSaveError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorySettingsInvalidSaveError'
  }
}

// `stories` carries no delta, so the save is one write; a key is absent when no section set it.
function mergeSectionDrafts(
  parts: readonly SessionPart<SectionDraft>[],
): StorySettingsSessionPatch {
  let settings: StorySettingsPatch = {}
  let columns: StoryInfoPatch = {}
  let definition: Partial<StoryDefinition> = {}
  const settingsOwners = new Map<string, string>()
  const columnOwners = new Map<string, string>()
  const definitionOwners = new Map<string, string>()
  for (const { id, contribution } of parts) {
    reportKeyCollision(settingsOwners, id, contribution.settings)
    reportKeyCollision(columnOwners, id, contribution.columns)
    reportKeyCollision(definitionOwners, id, contribution.definition)
    settings = { ...settings, ...contribution.settings }
    columns = { ...columns, ...contribution.columns }
    definition = { ...definition, ...contribution.definition }
  }
  return {
    ...(Object.keys(settings).length > 0 ? { settings } : {}),
    ...(Object.keys(columns).length > 0 ? { columns } : {}),
    ...(Object.keys(definition).length > 0 ? { definition } : {}),
  }
}

function classifyCommitError(error: unknown): CommitErrorKind {
  if (error instanceof StorySettingsStaleStoreError) return 'stale-store'
  if (error instanceof StorySettingsUnreadableError) return 'unreadable'
  if (error instanceof StorySettingsInvalidSaveError) return 'refused'
  return 'failed'
}

const {
  SaveSessionProvider: CoreSaveSessionProvider,
  useSaveSession: useCoreSaveSession,
  useSection: useCoreSection,
} = createSaveSession<StorySettingsTabId, SectionDraft, StorySettingsSessionPatch>({
  surface: 'Story Settings',
  names: {
    provider: 'StorySettingsSaveSessionProvider',
    useSession: 'useStorySettingsSaveSession',
    useSection: 'useStorySettingsSection',
  },
  logPrefix: 'action_layer.story_settings',
  tabOrder: storySettingsTabOrder,
  merge: mergeSectionDrafts,
  classifyError: classifyCommitError,
  singleDirtyTab: true,
  // A save whose re-read failed gives the story's row all it wrote, so a reset reads saved values.
  resetOnStaleStore: true,
})

// No section here registers an owner, so `discardOwner` could only no-op.
type SaveSessionApi = Omit<CoreSaveSessionApi<StorySettingsTabId>, 'discardOwner'>

type ProviderProps = {
  /**
   * Commits every dirty section's merged patch as ONE write. Called at most once
   * per save, never with an empty patch; a key is absent when no section set it.
   */
  onCommit: (patch: StorySettingsSessionPatch) => Promise<unknown>
  onSaved?: () => void
  onSaveFailed?: (error: unknown) => void
  /**
   * Whether a dirty flagged field needs confirming before the commit. Fails closed:
   * true unless `storyHasTurns` reported none, so a pending or failed read keeps asking.
   */
  confirmFlagged: boolean
  children: ReactNode
}

export function StorySettingsSaveSessionProvider(props: ProviderProps): ReactElement {
  return <CoreSaveSessionProvider {...props} />
}

export function useStorySettingsSaveSession(): SaveSessionApi {
  return useCoreSaveSession()
}

type SectionRegistration = {
  id: string
  /** Owning tab. Its rail position drives this section's save-bar label order. */
  tab: StorySettingsTabId
  /** Order among the tab's sections, lowest first; absent reads as 0, and ties fall to `id`. */
  rank?: number
  /**
   * User-recognizable labels, e.g. `['suggestions', 'suggestion count']`.
   * Empty means clean, which also gates whether the save merges this section.
   */
  dirtyFields: readonly string[]
  /**
   * This section's contribution to the surface's single save. Called only during a
   * save, so it may close over draft state freely, but **twice** — once to build the
   * write, once after it lands to check whether the draft moved in flight — so keep it
   * free of side effects. Never called while clean. Return the edits held, so the save
   * writes nothing another screen may have changed, and never a diff against the live row,
   * which comes back empty from the second call.
   *
   * Sections must own disjoint **top-level** `StorySettings` keys. Every value is
   * replaced wholesale, nested objects and arrays included, so two sections splitting
   * one key clobber each other; a collision refuses the save in dev and logs in prod.
   */
  getPatch: () => StorySettingsPatch
  /**
   * This section's `stories` column patch, written in the same transaction as the
   * settings keys. Same contract as `getPatch`, except it may carry only the changed
   * columns — then diff against the section's own baseline, never the live row: the
   * second call runs after the store refresh, where a live-row diff comes back empty
   * and the section's reset is skipped. Omit when the section edits no columns.
   */
  getColumnPatch?: () => StoryInfoPatch
  /**
   * This section's `stories.definition` keys, written in the same transaction. Same contract as
   * `getPatch`. Omit when the section edits none.
   */
  getDefinitionPatch?: () => Partial<StoryDefinition>
  /**
   * Non-null while this section is dirty but cannot be written — a
   * user-facing reason (e.g. "Two categories share a label"). The provider
   * refuses the save; the surface renders this beside the dirty-field list.
   * Ignored while the section is clean, since a clean section is never merged.
   */
  invalidReason?: string
  /**
   * The definitional fields among this section's dirty ones. When the story
   * has turns, a save listing any raises the confirmation modal first.
   */
  flaggedFields?: readonly FlaggedField[]
  /** One line the confirmation adds under its fields; it raises none by itself. */
  confirmNote?: string
  /**
   * Drop this section's local draft so it re-derives from the `settings` prop. Fires on Discard,
   * and after a save for each section whose draft still matches what was written.
   *
   * `settings` is post-save here: the awaited commit re-reads the store or hands it what was
   * written, and the callback ref is set during render (an effect would read pre-save values).
   */
  reset: () => void
}

/**
 * Joins a section to the surface's save session. Call from inside the section
 * component; it may be called with fresh arrays and closures every render.
 */
export function useStorySettingsSection({
  getPatch,
  getColumnPatch,
  getDefinitionPatch,
  ...registration
}: SectionRegistration): void {
  useCoreSection({
    ...registration,
    getContribution: () => ({
      settings: getPatch(),
      columns: getColumnPatch?.() ?? {},
      definition: getDefinitionPatch?.() ?? {},
    }),
  })
}

export type { SaveOutcome, SaveSessionApi, SectionRegistration }
