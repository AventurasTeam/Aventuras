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
 * because a draft names something gone. `failed`: anything else.
 */
export type CommitErrorKind = 'stale-store' | 'unreadable' | 'stale-reference' | 'failed'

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
  /** Dirty sections' contributions in rail order (then id); may throw on a collision. */
  merge: (parts: readonly SessionPart<TContribution>[]) => TPayload
  classifyError: (error: unknown) => CommitErrorKind
  /** Only the shown tab may be dirty: a second dirty tab throws in dev and logs in production. */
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
  /** Called for every failed commit except a stale reference, which reports `invalid`. */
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
  requestLeave: (proceed: () => void) => void
  pendingLeave: boolean
  resolveLeave: (outcome: 'save' | 'discard' | 'cancel') => void
  pendingConfirmation: boolean
  resolveConfirmation: (outcome: 'save' | 'cancel') => void
}

export type SectionRegistration<TTab extends string, TContribution> = {
  id: string
  /** Owning tab. Its rail position orders this section's save-bar labels and its part. */
  tab: TTab
  /** Groups sections for `discardOwner`, e.g. every section on one provider's card. */
  owner?: string
  /**
   * User-recognizable labels. Empty means clean, which also gates whether the
   * save merges this section.
   */
  dirtyFields: readonly string[]
  /**
   * This section's part of the write, read once per save to build it. Side-effect free:
   * without `getDraftSnapshot` it is read a second time after the commit.
   */
  getContribution: () => TContribution
  /**
   * What the after-commit check compares, read before and after the commit: a section whose
   * draft moved in flight stays dirty, any other resets. Defaults to `getContribution`. A section
   * whose contribution diffs against the live store must supply its draft here, since the commit's
   * rehydrate empties that diff and would read as an edit made in flight.
   */
  getDraftSnapshot?: () => unknown
  /**
   * Non-null while this section is dirty but cannot be written: a user-facing
   * reason. The provider refuses the save; the surface shows it beside the
   * dirty-field list. Ignored while the section is clean.
   */
  invalidReason?: string
  /** The flagged fields among this section's dirty ones, for the save-time confirmation. */
  flaggedFields?: readonly FlaggedField[]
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
 * The session's whole mutable state. One object so the synchronous mirror
 * below can't drift from what's rendered: `saving` and `pendingLeave` are
 * projections of this, never separate cells that need keeping in step.
 */
type SessionState<TTab extends string> = {
  sections: readonly SectionDirtyState<TTab>[]
  committing: boolean
  /**
   * The definitional-change confirmation is up: a save parked behind it, then
   * the commit it confirmed, until that commit settles.
   */
  confirming: boolean
  /**
   * Leave intents waiting on the session, oldest first. A list, not one slot:
   * a window close and a back-navigation can both be outstanding, and dropping
   * the earlier one strands whoever queued it — the main process keeps holding
   * a close nobody will ever confirm.
   */
  intents: readonly (() => void)[]
}

/** Section-only wiring. Split off the API so a consumer of the
 *  session can't publish dirty state without registering callbacks for it. */
type SectionRegistry<TTab extends string, TContribution> = {
  publish: (state: SectionDirtyState<TTab>) => void
  unpublish: (id: string) => void
  attach: (id: string, callbacks: { current: SectionCallbacks<TContribution> }) => () => void
}

function dirtyIds(sections: readonly SectionDirtyState<string>[]): Set<string> {
  return new Set(sections.filter((s) => s.dirtyFields.length > 0).map((s) => s.id))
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
    intents: [],
  }

  const SaveSessionContext = createContext<SaveSessionApi<TTab> | null>(null)
  const SectionRegistryContext = createContext<SectionRegistry<TTab, TContribution> | null>(null)

  function railOrdered(sections: readonly SectionDirtyState<TTab>[]): SectionDirtyState<TTab>[] {
    return [...sections].sort(
      (a, b) => tabOrder(a.tab) - tabOrder(b.tab) || a.id.localeCompare(b.id),
    )
  }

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

    // Rendered state lands a tick late, so every synchronous guard reads this
    // instead — Cmd-S can race the leave guard's own save. Writing both through
    // `update` is what keeps the two from disagreeing.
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
        // Every registry here is id-keyed, so two live sections sharing an id are
        // indistinguishable: the second overwrites the first's callbacks and its
        // published dirty fields, and `unpublish` then strips the pair on either
        // unmount. Nothing can reconstruct the loser, so this is a wiring error to
        // fail on, not a state to recover from.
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

    // `confirmed` is the user's consent; only `resolveConfirmation` passes true.
    const commit = useCallback(
      async (confirmed: boolean): Promise<SaveOutcome> => {
        if (stateRef.current.committing) return { status: 'busy' }
        // A parked session moves only through resolveConfirmation or discard.
        if (!confirmed && stateRef.current.confirming) return { status: 'confirm' }

        // Clean sections are skipped rather than trusted to contribute nothing: every
        // panel stays mounted, so an unconditional read would write a never-visited
        // tab's mount-time values over whatever changed them since.
        const dirty = dirtyIds(stateRef.current.sections)
        // Nothing to write. A leave waiting on this is already satisfied — the
        // session is clean — so proceed rather than stranding it.
        if (dirty.size === 0) {
          settleIntents()
          return { status: 'noop' }
        }

        // Refused, not failed: nothing was attempted, so a waiting leave stays queued
        // rather than settled or dropped — Discard and Cancel remain, and Save re-arms
        // once valid.
        const current = computeSessionSnapshot(stateRef.current.sections, tabOrder)
        if (current.invalidReason != null) {
          // The section id, not the reason: the reason is translated UI copy, so it
          // changes meaning per locale and never names which section refused.
          logger.warn(kind('save_blocked'), { sectionId: current.invalidSectionId })
          return { status: 'invalid', reason: current.invalidReason }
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

        update((prev) => ({ ...prev, committing: true }))
        try {
          // One merged write, not a commit per section: a failure part-way through
          // N writes would strand the earlier ones with no undo.
          const parts: SessionPart<TContribution>[] = []
          for (const section of railOrdered(stateRef.current.sections)) {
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
          if (errorKind === 'stale-reference') {
            // The check above, found late: the write rolled back whole, so nothing is on
            // disk, nothing failed, and a waiting leave stays queued. The section publishes
            // its reason from the reloaded store, which may land after this runs.
            const blocked = computeSessionSnapshot(stateRef.current.sections, tabOrder)
            logger.warn(kind('save_blocked'), {
              sectionId: blocked.invalidSectionId,
              cause: 'stale-reference',
            })
            return blocked.invalidReason == null
              ? { status: 'invalid' }
              : { status: 'invalid', reason: blocked.invalidReason }
          }
          try {
            onSaveFailed?.(error)
          } catch (handlerError) {
            // Isolated so commit never rejects: every caller fires it with `void`.
            logger.error(kind('save_failed_handler_failed'), {
              error: messageOf(handlerError),
              saveError: messageOf(error),
            })
          }
          // The write landed and only the store re-read failed, so this is not a save failure.
          // Sections keep their drafts — a reset would re-derive them from a store still holding
          // pre-save values — but the data is on disk, so a waiting leave must not be refused.
          if (errorKind === 'stale-store' && !resetOnStaleStore) {
            settleIntents()
            return { status: 'committed', stillDirty: true, storeStale: true }
          }
          // Also on disk, and the store is current — the stored result just no longer parses,
          // so the surface drops to its corrupt state and there is nothing left to re-save.
          if (errorKind === 'unreadable') {
            settleIntents()
            return { status: 'committed', stillDirty: false, storeStale: false }
          }
          if (errorKind !== 'stale-store') return { status: 'rejected', error }
          storeStale = true
        } finally {
          update((prev) => ({ ...prev, committing: false }))
        }

        // Past the commit — the write is on disk, so nothing below may report a save failure,
        // and each step is isolated so one failure can't strand the rest. A section whose draft
        // didn't move re-derives from the now-updated store, landing clean.
        const persisted = new Set<string>()
        for (const [id, entry] of callbacksRef.current.entries()) {
          if (!committed.has(id)) continue
          try {
            const draft = entry.current.getDraftSnapshot
              ? entry.current.getDraftSnapshot()
              : entry.current.getContribution()
            if (sameDraft(draft, committed.get(id))) persisted.add(id)
          } catch (error) {
            // Treat an unreadable draft as changed: skipping a reset costs a stale
            // save bar, resetting one the user has moved on from costs their edit.
            logger.error(kind('reset_check_failed'), { sectionId: id, error: messageOf(error) })
          }
        }
        resetSections(persisted)
        // A stale store already reported through onSaveFailed; a "saved" toast would contradict it.
        if (!storeStale) {
          try {
            onSaved?.()
          } catch (error) {
            logger.error(kind('post_commit_failed'), { error: messageOf(error) })
          }
        }
        // Any save satisfies a waiting leave, not just the one the guard started — the back
        // arrow stays live during a commit. Only once the session is actually clean, though:
        // an edit that landed mid-write is still unsaved, and proceeding would drop it.
        const stillDirty = [...dirtyIds(stateRef.current.sections)].some((id) => !persisted.has(id))
        if (!stillDirty) settleIntents()
        return { status: 'committed', stillDirty, storeStale }
      },
      [onCommit, onSaved, onSaveFailed, resetSections, settleIntents, update],
    )

    const save = useCallback(() => commit(false), [commit])

    const discard = useCallback(() => {
      // A commit in flight owns the outcome, same as `resolveLeave`: the write
      // lands regardless, so reverting the drafts here would leave the session
      // clean and showing the values the user just asked to throw away.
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
        if (dirtyIds(stateRef.current.sections).size === 0) {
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
        // The intents outlive the commit — save() drains them once the session is
        // actually clean — so the dialog can disable itself while the write runs.
        // A failure, or an edit that landed mid-write, leaves the user on the same
        // three choices rather than dropping the navigation they asked for.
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

    const api = useMemo<SaveSessionApi<TTab>>(
      () => ({
        snapshot,
        saving: state.committing,
        save,
        discard,
        discardOwner,
        requestLeave,
        pendingLeave: state.intents.length > 0,
        resolveLeave,
        pendingConfirmation: state.confirming,
        resolveConfirmation,
      }),
      [
        snapshot,
        state.committing,
        state.confirming,
        state.intents,
        save,
        discard,
        discardOwner,
        requestLeave,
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

  /**
   * Joins a section to the surface's save session. Call from inside the section
   * component; it may be called with fresh arrays and closures every render.
   */
  function useSection({
    id,
    tab,
    owner,
    dirtyFields,
    getContribution,
    getDraftSnapshot,
    invalidReason,
    flaggedFields,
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

    // A fresh array literal every render would re-fire this effect forever, so the
    // effect keys on a serialized form while publishing the real array. No
    // round-trip: upsertSection already does the per-field comparison.
    const fieldsRef = useRef(dirtyFields)
    fieldsRef.current = dirtyFields
    const flaggedRef = useRef(flaggedFields)
    flaggedRef.current = flaggedFields
    const dirtyKey = JSON.stringify(dirtyFields)
    const flaggedKey = JSON.stringify(flaggedFields ?? [])
    useEffect(() => {
      // Empty string still satisfies `!= null`, so publishing it verbatim would
      // refuse every save with a blank reason and leave Discard the only exit.
      // The throw is compiled out of the builds users run, hence also the coerce.
      if (devChecks() && invalidReason === '') {
        throw new Error(`${surface} section "${id}" published an empty invalidReason.`)
      }
      publish({
        id,
        tab,
        dirtyFields: fieldsRef.current,
        invalidReason: invalidReason || undefined,
        flaggedFields: flaggedRef.current,
      })
    }, [publish, id, tab, dirtyKey, flaggedKey, invalidReason])

    useEffect(() => () => unpublish(id), [unpublish, id])
  }

  return { SaveSessionProvider, useSaveSession, useSection }
}
