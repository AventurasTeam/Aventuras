import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'

import { logger } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

import {
  cloneDraft,
  computeSessionSnapshot,
  railOrdered,
  removeSection,
  sameDraft,
  upsertSection,
  type FlaggedField,
  type SaveSessionSnapshot,
  type SectionDirtyState,
} from './save-session-snapshot'

// Read per call: vitest leaves __DEV__ undefined, so the checks run there, and a test can stub
// it false to reach the production branch.
function devChecks(): boolean {
  return typeof __DEV__ === 'undefined' || __DEV__
}

/**
 * What a save did. `committed` means the write is on disk — `storeStale` only
 * says the re-read afterwards failed, and `stillDirty` that an edit landed
 * while the write was in flight, so neither contradicts it.
 */
export type SaveOutcome =
  | { status: 'noop' }
  | { status: 'busy' }
  /**
   * A dirty section's draft cannot be written, and nothing was. `reason` is the refusing
   * section's own; absent when the commit found the problem before the section published one.
   */
  | { status: 'invalid'; reason?: string }
  /** A flagged field is dirty under `confirmFlagged`; the confirmation dialog owns the next step. */
  | { status: 'confirm' }
  | { status: 'committed'; stillDirty: boolean; storeStale: boolean }
  | { status: 'rejected'; error: unknown }

/**
 * How the session reads a commit's throw. `stale-store`: written, only the re-read failed.
 * `unreadable`: written, the stored result no longer parses. `stale-reference`: refused whole
 * because a draft names something gone, or something the row no longer admits; the reloaded
 * store shows why. `refused`: refused whole by a check no section had failed, whose reason the
 * surface shows itself. `failed`: anything else.
 */
export type CommitErrorKind =
  | 'stale-store'
  | 'unreadable'
  | 'stale-reference'
  | 'refused'
  | 'failed'

/** One dirty section's part of a save. */
export type SessionPart<TContribution> = { id: string; contribution: TContribution }

export type SaveSessionConfig<TTab extends string, TContribution, TPayload> = {
  /** Names the surface in wiring errors: 'Story Settings' | 'App Settings'. */
  surface: string
  /** The surface's exported names, for the error a hook used outside its provider throws. */
  names: { provider: string; useSession: string; useSection: string }
  /** e.g. 'action_layer.story_settings'; kinds are `${logPrefix}_save_blocked` etc. */
  logPrefix: `action_layer.${string}`
  /** Rail position: orders the save bar's fields and the parts `merge` receives. */
  tabOrder: (tab: TTab) => number
  /** Dirty sections' contributions in rail order (tab, rank, id); may throw on a collision. */
  merge: (parts: readonly SessionPart<TContribution>[]) => TPayload
  classifyError: (error: unknown) => CommitErrorKind
  /** Dirty sections must share one tab: a second dirty tab throws in dev and logs in production. */
  singleDirtyTab?: boolean
  /**
   * A stale-store commit resets the drafts that didn't move, as a clean commit does, instead of
   * keeping them: with one dirty tab allowed, a kept draft behind a tab switch the save released
   * would leave two.
   */
  resetOnStaleStore?: boolean
}

export type SaveSessionProviderProps<TPayload> = {
  /** Commits the merged write. Called at most once per save, never when nothing is dirty. */
  onCommit: (payload: TPayload) => Promise<unknown>
  onSaved?: () => void
  /** Called for every commit that throws, written or not, except one that reads `invalid`. */
  onSaveFailed?: (error: unknown) => void
  /** Whether a dirty flagged field needs confirming before the commit. Defaults to false. */
  confirmFlagged?: boolean
  children: ReactNode
}

export type SaveSessionApi<TTab extends string> = {
  snapshot: SaveSessionSnapshot<TTab>
  saving: boolean
  save: () => Promise<SaveOutcome>
  /** Resets every section. Ignored while a commit is in flight. */
  discard: () => void
  /** Resets every section registered with `owner`. Ignored while a commit is in flight. */
  discardOwner: (owner: string) => void
  /** Runs `proceed` now, or queues it while `holdsLeave`. */
  requestLeave: (proceed: () => void) => void
  /** An edit is unsaved, a save is out or a leave waits: what a surface's navigation guard arms on. */
  holdsLeave: boolean
  pendingLeave: boolean
  /**
   * The waiting leave is over an edit no Save can write: made while a save was out whose store
   * re-read failed, it reads clean beside the old value. Discard and Cancel alone answer it.
   */
  unsavableLeave: boolean
  resolveLeave: (outcome: 'save' | 'discard' | 'cancel') => void
  pendingConfirmation: boolean
  resolveConfirmation: (outcome: 'save' | 'cancel') => void
}

export type SectionRegistration<TTab extends string, TContribution> = {
  id: string
  /** Owning tab. Its rail position orders this section's save-bar labels and its part. */
  tab: TTab
  /**
   * Order among the tab's sections, lowest first, e.g. a card's position in its list. Absent
   * reads as 0; ties fall to `id`.
   */
  rank?: number
  /** Groups sections for `discardOwner`, e.g. every section on one provider's card. */
  owner?: string
  /** User-recognizable labels. Empty means clean, which also gates whether the save merges it. */
  dirtyFields: readonly string[]
  /**
   * This section's part of the write, read once per save to build it. Side-effect free:
   * without `getDraftSnapshot` it is read a second time after the commit.
   */
  getContribution: () => TContribution
  /**
   * What the after-commit check compares, read before and after: a draft that moved in flight
   * stays dirty. Defaults to `getContribution`; a contribution diffing against the live store
   * must supply its draft, since the commit's rehydrate empties that diff.
   */
  getDraftSnapshot?: () => unknown
  /**
   * Non-null while dirty but unwritable: a user-facing reason the provider refuses the save with
   * and the surface shows beside the dirty-field list. Ignored while clean.
   */
  invalidReason?: string
  /** The flagged fields among this section's dirty ones, for the save-time confirmation. */
  flaggedFields?: readonly FlaggedField[]
  /** One line the confirmation adds under its fields; it raises none by itself. */
  confirmNote?: string
  /**
   * Drop this section's local draft so it re-derives from stored values. Fires on Discard, on
   * `discardOwner` for its owner, and after a save for each section whose draft still matches
   * what that save wrote.
   */
  reset: () => void
}

type SectionCallbacks<TContribution> = {
  owner?: string
  getContribution: () => TContribution
  getDraftSnapshot?: () => unknown
  reset: () => void
}

/**
 * The session's whole mutable state, one object so the synchronous mirror can't drift from
 * what's rendered: `saving` and `pendingLeave` project from it.
 */
type SessionState<TTab extends string> = {
  sections: readonly SectionDirtyState<TTab>[]
  committing: boolean
  /** The definitional-change confirmation is up: a save parked behind it, then its commit. */
  confirming: boolean
  /** A save landed under an edit: once the sections republish, the waiting leave goes or stays. */
  deciding: boolean
  /** The last save that landed couldn't re-read the store. */
  storeStale: boolean
  /**
   * Waiting leave intents, oldest first. A list: a window close and a back-navigation can both
   * be outstanding, and dropping one strands it — main keeps holding a close nobody confirms.
   */
  intents: readonly (() => void)[]
}

/** Section-only wiring, split off the API so a session consumer can't publish dirty state. */
type SectionRegistry<TTab extends string, TContribution> = {
  publish: (state: SectionDirtyState<TTab>) => void
  unpublish: (id: string) => void
  attach: (id: string, callbacks: { current: SectionCallbacks<TContribution> }) => () => void
}

function dirtyIds(sections: readonly SectionDirtyState<string>[]): Set<string> {
  return new Set(sections.filter((s) => s.dirtyFields.length > 0).map((s) => s.id))
}

// A save that is out holds a leave too, until its end: a draft put back on the stored value reads
// clean while another value is being written. So does a leave that waits, since its dialog can stay
// up over a session that reads clean, and a second leave would go past it.
function mustHoldLeave(state: SessionState<string>): boolean {
  return (
    state.committing ||
    state.deciding ||
    state.intents.length > 0 ||
    dirtyIds(state.sections).size > 0
  )
}

export function createSaveSession<TTab extends string, TContribution, TPayload>(
  config: SaveSessionConfig<TTab, TContribution, TPayload>,
): {
  SaveSessionProvider: (props: SaveSessionProviderProps<TPayload>) => ReactElement
  useSaveSession: () => SaveSessionApi<TTab>
  useSection: (registration: SectionRegistration<TTab, TContribution>) => void
} {
  const { surface, names, logPrefix, tabOrder, merge, classifyError } = config
  const singleDirtyTab = config.singleDirtyTab ?? false
  const resetOnStaleStore = config.resetOnStaleStore ?? false
  const kind = (event: string): `action_layer.${string}` => `${logPrefix}_${event}`
  const emptyState: SessionState<TTab> = {
    sections: [],
    committing: false,
    confirming: false,
    deciding: false,
    storeStale: false,
    intents: [],
  }

  const SaveSessionContext = createContext<SaveSessionApi<TTab> | null>(null)
  const SectionRegistryContext = createContext<SectionRegistry<TTab, TContribution> | null>(null)

  // Every tab change while dirty goes through requestLeave, so a second dirty tab means some
  // path switched tabs around the guard.
  function reportCrossTabDirty(
    other: SectionDirtyState<TTab>,
    next: SectionDirtyState<TTab>,
  ): void {
    if (devChecks()) {
      throw new Error(
        `${surface} sections "${other.id}" (tab "${other.tab}") and "${next.id}" (tab "${next.tab}") are dirty at once. Only the shown tab may be dirty: a tab change while dirty must go through requestLeave.`,
      )
    }
    logger.error(kind('cross_tab_dirty'), {
      sectionId: next.id,
      tab: next.tab,
      otherSectionId: other.id,
      otherTab: other.tab,
    })
  }

  function SaveSessionProvider({
    onCommit,
    onSaved,
    onSaveFailed,
    confirmFlagged = false,
    children,
  }: SaveSessionProviderProps<TPayload>): ReactElement {
    const [state, setState] = useState<SessionState<TTab>>(emptyState)

    // Rendered state lands a tick late, so synchronous guards read this (Cmd-S can race the
    // leave guard's save); writing both through `update` keeps them in step.
    const stateRef = useRef(state)
    const confirmFlaggedRef = useRef(confirmFlagged)
    confirmFlaggedRef.current = confirmFlagged

    const update = useCallback((fn: (prev: SessionState<TTab>) => SessionState<TTab>) => {
      const next = fn(stateRef.current)
      if (next === stateRef.current) return
      stateRef.current = next
      setState(next)
    }, [])

    // Callbacks live in refs, never in state: sections hand us fresh closures on
    // every render and storing them would re-render the whole surface each time.
    const callbacksRef = useRef(new Map<string, { current: SectionCallbacks<TContribution> }>())

    const publish = useCallback(
      (section: SectionDirtyState<TTab>) => {
        if (singleDirtyTab && section.dirtyFields.length > 0) {
          const other = stateRef.current.sections.find(
            (s) => s.id !== section.id && s.dirtyFields.length > 0 && s.tab !== section.tab,
          )
          if (other != null) reportCrossTabDirty(other, section)
        }
        update((prev) => {
          const sections = upsertSection(prev.sections, section)
          return sections === prev.sections ? prev : { ...prev, sections }
        })
      },
      [update],
    )

    const unpublish = useCallback(
      (id: string) => {
        update((prev) => {
          const sections = removeSection(prev.sections, id)
          return sections === prev.sections ? prev : { ...prev, sections }
        })
      },
      [update],
    )

    const attach = useCallback(
      (id: string, callbacks: { current: SectionCallbacks<TContribution> }) => {
        const map = callbacksRef.current
        // Registries are id-keyed: a duplicate id overwrites the first's callbacks and dirty
        // fields, and either unmount's `unpublish` strips both. Unrecoverable, so fail.
        if (devChecks() && map.has(id)) {
          throw new Error(
            `Two ${surface} sections registered the id "${id}". Section ids must be unique across the surface.`,
          )
        }
        map.set(id, callbacks)
        return () => {
          // A remount can attach the replacement before this cleanup runs; without
          // the identity check it would delete the live registration.
          if (map.get(id) === callbacks) map.delete(id)
        }
      },
      [],
    )

    const snapshot = useMemo(
      () => computeSessionSnapshot(state.sections, tabOrder),
      [state.sections],
    )

    // `ids` undefined resets every section (Discard); a set resets only those, so
    // an edit made mid-commit isn't reverted with the sections the save wrote.
    const resetSections = useCallback((ids?: ReadonlySet<string>) => {
      for (const [id, entry] of callbacksRef.current.entries()) {
        if (ids != null && !ids.has(id)) continue
        try {
          entry.current.reset()
        } catch (error) {
          // Isolated: one section's failure must not strand the rest mid-reset.
          logger.error(kind('reset_failed'), { sectionId: id, error: messageOf(error) })
        }
      }
    }, [])

    // Drains every waiting intent. Cleared before running them so an intent that
    // navigates and unmounts the surface can't see itself still queued.
    const settleIntents = useCallback(() => {
      const intents = stateRef.current.intents
      if (intents.length === 0) return
      update((prev) => ({ ...prev, intents: [] }))
      for (const proceed of intents) {
        try {
          proceed()
        } catch (error) {
          // Isolated: one intent failing must not strand the rest.
          logger.error(kind('leave_failed'), { error: messageOf(error) })
        }
      }
    }, [update])

    // After the sections' own effects, so a draft put back over the written value has published.
    useEffect(() => {
      if (!state.deciding || !stateRef.current.deciding) return
      update((prev) => ({ ...prev, deciding: false }))
      if (dirtyIds(stateRef.current.sections).size === 0) settleIntents()
    }, [state.deciding, settleIntents, update])

    // `confirmed` is the user's consent; only `resolveConfirmation` passes true.
    const commit = useCallback(
      async (confirmed: boolean): Promise<SaveOutcome> => {
        if (stateRef.current.committing) return { status: 'busy' }
        // A parked session moves only through resolveConfirmation or discard.
        if (!confirmed && stateRef.current.confirming) return { status: 'confirm' }

        // Clean sections are skipped: every panel stays mounted, so reading all would write a
        // never-visited tab's mount-time values over whatever changed them since.
        const dirty = dirtyIds(stateRef.current.sections)
        // Nothing to write: the session is clean, so a waiting leave is already satisfied, unless
        // it is an `unsavableLeave`.
        if (dirty.size === 0) {
          if (!stateRef.current.storeStale) settleIntents()
          return { status: 'noop' }
        }

        // Refused, not failed: a waiting leave stays queued (Discard and Cancel remain; Save
        // re-arms once valid).
        const current = computeSessionSnapshot(stateRef.current.sections, tabOrder)
        if (current.invalid != null) {
          // The section id, not the reason: the reason is translated UI copy, so it
          // changes meaning per locale and never names which section refused.
          logger.warn(kind('save_blocked'), { sectionId: current.invalid.sectionId })
          return { status: 'invalid', reason: current.invalid.reason }
        }

        // Parked, not refused: the dialog re-enters through resolveConfirmation,
        // and a leave waiting on this save keeps waiting with it.
        if (confirmFlaggedRef.current && !confirmed && current.flaggedFields.length > 0) {
          update((prev) => ({ ...prev, confirming: true }))
          return { status: 'confirm' }
        }

        // What each section's draft looked like when its part was read, so an
        // edit made while the write was in flight isn't re-derived away after it.
        const committed = new Map<string, unknown>()
        let storeStale = false
        // The outcome of a save whose drafts need no check after it.
        let ended: SaveOutcome | null = null

        update((prev) => ({ ...prev, committing: true, deciding: false }))
        try {
          // One merged write, not a commit per section: a failure part-way through
          // N writes would strand the earlier ones with no undo.
          const parts: SessionPart<TContribution>[] = []
          for (const section of railOrdered(stateRef.current.sections, tabOrder)) {
            if (!dirty.has(section.id)) continue
            const entry = callbacksRef.current.get(section.id)
            if (entry == null) continue
            try {
              const contribution = entry.current.getContribution()
              const draft = entry.current.getDraftSnapshot
                ? entry.current.getDraftSnapshot()
                : contribution
              committed.set(section.id, cloneDraft(draft))
              parts.push({ id: section.id, contribution })
            } catch (error) {
              // Name the offender: otherwise a section's serialization bug is
              // indistinguishable from a write failure.
              throw new Error(`${surface} section "${section.id}" failed to build its patch`, {
                cause: error,
              })
            }
          }
          await onCommit(merge(parts))
        } catch (error) {
          const errorKind = classifyError(error)
          if (errorKind === 'stale-reference' || errorKind === 'refused') {
            // The check above, found late: nothing was written, so nothing failed and a waiting
            // leave stays queued. The reason may publish after this, from what is read again.
            const { invalid } = computeSessionSnapshot(stateRef.current.sections, tabOrder)
            logger.warn(kind('save_blocked'), {
              sectionId: invalid?.sectionId,
              cause: errorKind,
            })
            ended =
              invalid == null
                ? { status: 'invalid' }
                : { status: 'invalid', reason: invalid.reason }
          } else {
            try {
              onSaveFailed?.(error)
            } catch (handlerError) {
              // Isolated so commit never rejects: every caller fires it with `void`.
              logger.error(kind('save_failed_handler_failed'), {
                error: messageOf(handlerError),
                saveError: messageOf(error),
              })
            }
            // Also on disk, and the store is current — the stored result just no longer parses,
            // so the surface drops to its corrupt state and there is nothing left to re-save.
            if (errorKind === 'unreadable') {
              ended = { status: 'committed', stillDirty: false, storeStale: false }
            } else if (errorKind === 'stale-store') storeStale = true
            else ended = { status: 'rejected', error }
          }
        } finally {
          update((prev) => ({ ...prev, committing: false }))
        }

        if (ended != null) {
          // With nothing written, drafts put back on the stored values leave nothing to ask about.
          if (ended.status === 'committed' || dirtyIds(stateRef.current.sections).size === 0) {
            settleIntents()
          }
          return ended
        }

        // Written: nothing below may report a save failure, and each step is isolated so one
        // can't strand the rest. A section whose draft didn't move re-derives from the store.
        const persisted = new Set<string>()
        // Maybe unsaved where it reads clean: a draft put back on the old value does until the
        // store shows the written one. Live registrations only, so an unmounted one holds nothing.
        const moved = new Set<string>()
        for (const [id, entry] of callbacksRef.current.entries()) {
          if (!committed.has(id)) continue
          try {
            const draft = entry.current.getDraftSnapshot
              ? entry.current.getDraftSnapshot()
              : entry.current.getContribution()
            if (sameDraft(draft, committed.get(id))) persisted.add(id)
            else moved.add(id)
          } catch (error) {
            // Treat an unreadable draft as changed: skipping a reset costs a stale
            // save bar, resetting one the user has moved on from costs their edit.
            moved.add(id)
            logger.error(kind('reset_check_failed'), { sectionId: id, error: messageOf(error) })
          }
        }
        // Kept over a stale store: a reset would re-derive them from pre-save values.
        const keepsDrafts = storeStale && !resetOnStaleStore
        if (!keepsDrafts) resetSections(persisted)
        // A stale store already reported through onSaveFailed; a "saved" toast would contradict it.
        if (!storeStale) {
          try {
            onSaved?.()
          } catch (error) {
            logger.error(kind('post_commit_failed'), { error: messageOf(error) })
          }
        }
        // Any save satisfies a waiting leave (the back arrow stays live mid-commit), but not over
        // an edit that landed mid-write: it is unsaved, and proceeding would drop it. A current
        // store tells which edits those are; over a stale one, every draft that moved counts.
        const edited =
          moved.size > 0 ||
          [...dirtyIds(stateRef.current.sections)].some((id) => !persisted.has(id))
        update((prev) => ({ ...prev, storeStale, deciding: edited && !storeStale }))
        if (!edited) settleIntents()
        return { status: 'committed', stillDirty: edited || keepsDrafts, storeStale }
      },
      [onCommit, onSaved, onSaveFailed, resetSections, settleIntents, update],
    )

    const save = useCallback(() => commit(false), [commit])

    const discard = useCallback(() => {
      // A commit in flight owns the outcome, as in `resolveLeave`: the write lands regardless,
      // so reverting drafts would leave the session clean showing the values being discarded.
      if (stateRef.current.committing) {
        logger.warn(kind('discard_ignored'), {})
        return
      }
      resetSections()
      // A parked save has nothing left to confirm once its drafts are gone.
      update((prev) => (prev.confirming ? { ...prev, confirming: false } : prev))
    }, [resetSections, update])

    const discardOwner = useCallback(
      (owner: string) => {
        // Same rule as `discard`: the commit in flight owns the outcome.
        if (stateRef.current.committing) {
          logger.warn(kind('discard_ignored'), { owner })
          return
        }
        const owned = new Set<string>()
        for (const [id, entry] of callbacksRef.current.entries()) {
          if (entry.current.owner === owner) owned.add(id)
        }
        if (owned.size === 0) return
        resetSections(owned)
        // The parked save may have been confirming the fields just thrown away; the
        // next Save re-asks for whatever is still flagged.
        update((prev) => (prev.confirming ? { ...prev, confirming: false } : prev))
      },
      [resetSections, update],
    )

    const requestLeave = useCallback(
      (proceed: () => void) => {
        if (!mustHoldLeave(stateRef.current)) {
          proceed()
          return
        }
        update((prev) => ({ ...prev, intents: [...prev.intents, proceed] }))
      },
      [update],
    )

    const resolveLeave = useCallback(
      (outcome: 'save' | 'discard' | 'cancel') => {
        // A commit in flight owns the outcome; the dialog's disabled buttons are
        // presentation, not enforcement.
        if (stateRef.current.committing) {
          logger.warn(kind('leave_ignored'), { outcome })
          return
        }
        if (stateRef.current.intents.length === 0 || outcome === 'cancel') {
          // Cancel drops every queued intent, not just the newest: the user asked
          // to stay, so nothing outstanding may quietly navigate later.
          update((prev) => (prev.intents.length === 0 ? prev : { ...prev, intents: [] }))
          return
        }
        if (outcome === 'discard') {
          discard()
          settleIntents()
          return
        }
        // Intents outlive the commit (save() drains them once clean), so a failure or a
        // mid-write edit leaves the same three choices instead of dropping the navigation.
        void save()
      },
      [discard, save, settleIntents, update],
    )

    const resolveConfirmation = useCallback(
      (outcome: 'save' | 'cancel') => {
        if (!stateRef.current.confirming) return
        // The confirmed commit owns the outcome, same as `resolveLeave`.
        if (stateRef.current.committing) {
          logger.warn(kind('confirmation_ignored'), { outcome })
          return
        }
        if (outcome === 'cancel') {
          // Back to the editor: the user did not consent, so a leave that was
          // waiting on this save must not fire later either.
          update((prev) => ({ ...prev, confirming: false, intents: [] }))
          return
        }
        // Held until the commit settles, however it ends: the dialog shows its
        // saving state, and a queued leave's dialog can't open over the write.
        void commit(true).finally(() =>
          update((prev) => (prev.confirming ? { ...prev, confirming: false } : prev)),
        )
      },
      [commit, update],
    )

    const holdsLeave = mustHoldLeave(state)
    const pendingLeave = state.intents.length > 0
    const unsavableLeave =
      pendingLeave && state.storeStale && !state.committing && snapshot.dirtyFields.length === 0
    const api = useMemo<SaveSessionApi<TTab>>(
      () => ({
        snapshot,
        saving: state.committing,
        save,
        discard,
        discardOwner,
        requestLeave,
        holdsLeave,
        pendingLeave,
        unsavableLeave,
        resolveLeave,
        pendingConfirmation: state.confirming,
        resolveConfirmation,
      }),
      [
        snapshot,
        state.committing,
        state.confirming,
        pendingLeave,
        unsavableLeave,
        save,
        discard,
        discardOwner,
        requestLeave,
        holdsLeave,
        resolveLeave,
        resolveConfirmation,
      ],
    )

    const registry = useMemo<SectionRegistry<TTab, TContribution>>(
      () => ({ publish, unpublish, attach }),
      [publish, unpublish, attach],
    )

    return (
      <SaveSessionContext.Provider value={api}>
        <SectionRegistryContext.Provider value={registry}>
          {children}
        </SectionRegistryContext.Provider>
      </SaveSessionContext.Provider>
    )
  }

  function useSaveSession(): SaveSessionApi<TTab> {
    const api = useContext(SaveSessionContext)
    if (api == null) {
      throw new Error(`${names.useSession} must be used inside ${names.provider}`)
    }
    return api
  }

  /** Joins a section to the save session; fresh arrays and closures every render are fine. */
  function useSection({
    id,
    tab,
    rank,
    owner,
    dirtyFields,
    getContribution,
    getDraftSnapshot,
    invalidReason,
    flaggedFields,
    confirmNote,
    reset,
  }: SectionRegistration<TTab, TContribution>): void {
    const registry = useContext(SectionRegistryContext)
    if (registry == null) {
      throw new Error(`${names.useSection} must be used inside ${names.provider}`)
    }
    const { publish, unpublish, attach } = registry

    // Written during render, not in an effect: a reset fired right after an awaited commit
    // must read the props React already rendered from the refreshed store.
    const callbacksRef = useRef<SectionCallbacks<TContribution>>({
      owner,
      getContribution,
      getDraftSnapshot,
      reset,
    })
    callbacksRef.current = { owner, getContribution, getDraftSnapshot, reset }

    useEffect(() => attach(id, callbacksRef), [attach, id])

    // A fresh array literal each render would re-fire the effect forever, so it keys on a
    // serialized form and publishes the real array.
    const fieldsRef = useRef(dirtyFields)
    fieldsRef.current = dirtyFields
    const flaggedRef = useRef(flaggedFields)
    flaggedRef.current = flaggedFields
    const dirtyKey = JSON.stringify(dirtyFields)
    const flaggedKey = JSON.stringify(flaggedFields ?? [])
    useEffect(() => {
      // '' satisfies `!= null`: published verbatim it would refuse every save with a blank
      // reason. The throw is compiled out of user builds, hence also the coerce.
      if (devChecks() && invalidReason === '') {
        throw new Error(`${surface} section "${id}" published an empty invalidReason.`)
      }
      publish({
        id,
        tab,
        rank,
        dirtyFields: fieldsRef.current,
        invalidReason: invalidReason || undefined,
        flaggedFields: flaggedRef.current,
        confirmNote,
      })
    }, [publish, id, tab, rank, dirtyKey, flaggedKey, invalidReason, confirmNote])

    useEffect(() => () => unpublish(id), [unpublish, id])
  }

  return { SaveSessionProvider, useSaveSession, useSection }
}
