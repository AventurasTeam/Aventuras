import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  useForm,
  type DefaultValues,
  type FieldValues,
  type Resolver,
  type UseFormReturn,
} from 'react-hook-form'

import { logger } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

export type RowCommitResult = { status: 'ok' } | { status: 'rejected'; reason: string }

/** What a Save asks before it writes, all of it translated: one dialog, however many lines. */
export type RowSaveConfirm = {
  title: string
  lines: readonly string[]
  /** A bulleted list under the lines, e.g. the places a retire takes with it. */
  items: readonly string[]
  confirmLabel: string
}

export type RowSaveOutcome =
  /** Nothing to write; a leave waiting on the session was released. */
  | { status: 'noop' }
  | { status: 'busy' }
  /** The draft cannot be written; nothing was attempted. */
  | { status: 'invalid'; reason: string }
  /**
   * Parked behind `pendingConfirm`; `resolveConfirm` writes or drops it. Nothing parks when the
   * row switched while the Save validated.
   */
  | { status: 'confirm' }
  /** The write landed. The session may still be dirty with an edit typed while it ran. */
  | { status: 'committed' }
  | { status: 'rejected'; reason: string }

export type RowSaveSessionOptions<Draft extends FieldValues> = {
  /** Identity of the row under edit (a `create:` key in create mode); a change resets the form. */
  rowKey: string
  /**
   * The committed values, which Discard restores. A same-row change refreshes untouched
   * fields, keeps touched ones; memoize by row identity to skip the deep-compare fallback.
   */
  values: Draft
  /**
   * `values` with its lists in the order `shown` holds them, so a save or a re-read of the row moves
   * nothing under the hand; a row switch takes `values` as it comes. Stable identity.
   */
  arrange?: (values: Draft, shown: Draft) => Draft
  resolver: Resolver<Draft>
  /** Top-level field name → the user-recognizable label the save bar lists. */
  fieldLabel: (field: string) => string
  /** A validation issue message (a key) → its translated text for the bar's notice. */
  issueText: (message: string) => string
  /** Translated generic failure for a throw in validation or the commit; raw errors are logged. */
  failureText: () => string
  /**
   * Writes the draft as one delta action group. Receives the raw form values, not the resolver's
   * parsed output. Expected refusals resolve `rejected` with a translated reason.
   *
   * A create calls `created` with its row's `rowKey` before anything opens that row: what was
   * typed since the Save then stays, as edits over the row.
   */
  commit: (draft: Draft, created: (rowKey: string) => void) => Promise<RowCommitResult>
  /**
   * What to ask before writing a valid draft; null writes it straight away. The Save parks until
   * `resolveConfirm`, and writes the draft as it stands then.
   */
  confirmBeforeCommit?: (draft: Draft) => RowSaveConfirm | null
  /**
   * A save failed, with its translated reason — also when the form has since moved to another
   * row, which keeps no `saveError` for it. The bar's notice is tooltip-only on phone; toast this.
   */
  onRejected?: (reason: string) => void
  /** Handed the session's leave routing while mounted, and null on unmount. */
  onSession?: (handle: RowSessionHandle | null) => void
}

export type RowSaveSession<Draft extends FieldValues> = {
  form: UseFormReturn<Draft>
  /**
   * False for the render a `rowKey` switch takes to reach the form. Mount fields only while true:
   * on native one mounted with the switch shows the previous row
   * (docs/implementation/lessons-learned/rhf-native-passive-subscription.md). A switch to the row
   * a create wrote keeps it true: unmounted, a field loses the focus of who still types in it.
   */
  formHoldsRow: boolean
  dirty: boolean
  /** Labels of the dirty top-level fields, in draft order. */
  dirtyFields: readonly string[]
  /** The first validation issue, translated; null while the draft is writable. */
  invalidReason: string | null
  /** From validation until the commit settles; Discard and dialog answers are ignored meanwhile. */
  saving: boolean
  /** This row's last failed save; cleared as a retry starts writing, on discard, on row switch. */
  saveError: string | null
  save: () => Promise<RowSaveOutcome>
  discard: () => void
  /**
   * Runs `proceed` now while clean with no save out; otherwise queues it, until that save ends or
   * behind Save / Discard / Cancel.
   */
  requestLeave: (proceed: () => void) => void
  pendingLeave: boolean
  resolveLeave: (outcome: 'save' | 'discard' | 'cancel') => void
  /** The question a parked Save asks, held until its confirmed write settles; null when none. */
  pendingConfirm: RowSaveConfirm | null
  /** Writes the parked Save, or drops it with the leaves that were waiting on it. */
  resolveConfirm: (outcome: 'save' | 'cancel') => void
}

/** What a surface needs from a row session to route its transitions (row switch, `←`, GO TO). */
export type RowSessionHandle = {
  dirty: boolean
  /** Dirty, or a save is out: what the surface's navigation guard arms on. */
  holdsLeave: boolean
  requestLeave: (proceed: () => void) => void
}

type Attempt = { outcome: RowSaveOutcome; clean: boolean }

type Written<Draft> =
  | { status: 'invalid'; reason: string }
  | { status: 'confirm'; ask: RowSaveConfirm }
  | { status: 'rejected'; reason: string }
  | { status: 'ok'; draft: Draft }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

// react-hook-form writes nested fields in place, so a committed draft must not share them.
function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneValue) as T
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cloneValue(v)])) as T
  }
  return value
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameValue(item, b[i]))
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a)
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
    )
  }
  return false
}

// react-hook-form marks nested fields as objects/arrays of booleans.
function hasDirty(value: unknown): boolean {
  if (value === true) return true
  if (Array.isArray(value)) return value.some(hasDirty)
  if (value != null && typeof value === 'object') return Object.values(value).some(hasDirty)
  return false
}

/** Depth-first: the first message in a (possibly nested) errors tree. */
function firstIssue(node: object): string | null {
  for (const value of Object.values(node)) {
    if (value == null || typeof value !== 'object') continue
    // A leaf error; its `ref` is the input element, whose React internals are cyclic.
    if ('type' in value && typeof value.type === 'string') {
      if ('message' in value && typeof value.message === 'string' && value.message !== '') {
        return value.message
      }
      continue
    }
    const nested = firstIssue(value)
    if (nested != null) return nested
  }
  return null
}

/**
 * save-sessions.md: one form per row, explicit Save/Discard, a leave queue transitions route
 * through. Not the Story Settings session — that one aggregates sections into one write.
 */
export function useRowSaveSession<Draft extends FieldValues>({
  rowKey,
  values,
  arrange,
  resolver,
  fieldLabel,
  issueText,
  failureText,
  commit,
  confirmBeforeCommit,
  onRejected,
  onSession,
}: RowSaveSessionOptions<Draft>): RowSaveSession<Draft> {
  // react-hook-form mutates formState in place; compiled memos keyed on it would go stale.
  'use no memo'
  const form = useForm<Draft>({
    defaultValues: values as DefaultValues<Draft>,
    resolver,
    mode: 'onChange',
  })
  // Read in render so the formState proxy subscribes. `dirty` derives from `dirtyFields`, not
  // `isDirty`, so it can never disagree with the labels the bar lists.
  const { dirtyFields: dirtyMap, errors } = form.formState

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [pendingLeave, setPendingLeave] = useState(false)
  const [pendingConfirm, setPendingConfirmState] = useState<RowSaveConfirm | null>(null)
  const pendingConfirmRef = useRef<RowSaveConfirm | null>(null)
  // How many queued leaves were waiting on the Save when it parked: a cancel drops only those.
  const parkedIntentsRef = useRef(0)
  const setPendingConfirm = useCallback((ask: RowSaveConfirm | null) => {
    pendingConfirmRef.current = ask
    setPendingConfirmState(ask)
  }, [])
  // Callbacks decide on refs: state renders late, and Cmd-S can race the dialog's Save.
  const busyRef = useRef(false)
  // The fields the save that is out changes, as it writes them; null with none out.
  const writingRef = useRef<Readonly<Record<string, unknown>> | null>(null)
  // The row the save that is out created, and what it wrote, until the form moves to a row.
  const createdRef = useRef<{ rowKey: string; draft: Record<string, unknown> } | null>(null)
  const [createdKey, setCreatedKey] = useState<string | null>(null)
  // Oldest first: a window close and a back can both be outstanding.
  const intentsRef = useRef<(() => void)[]>([])
  const appliedRef = useRef({ rowKey, values })
  // Store patches the form took: a save asks whether one landed while it was out, and one that takes
  // the save's own write back leaves the values as they were.
  const refreshesRef = useRef(0)
  // The baseline the form last took, arranged: Discard keeps its order.
  const shownRef = useRef(values)
  // The render snapshot trails a trigger(), an edit or a reset by a render; the subscription sees
  // every emission, so a Save or leave raised in the same tick reads the form as it is.
  const errorsRef = useRef<object>(errors)
  const dirtyRef = useRef<object>(dirtyMap)
  // react-hook-form stores errors only for the fields an edit validated, so the whole draft is
  // checked apart from them: Save disables for an untouched invalid field without flagging it.
  const [draftIssue, setDraftIssue] = useState<string | null>(null)

  // Passive, after react-hook-form's own mount effect: subscribing flags the form mounted.
  useEffect(
    () =>
      form.subscribe({
        formState: { errors: true, dirtyFields: true },
        callback: (state) => {
          if (state.errors != null) errorsRef.current = state.errors
          if (state.dirtyFields != null) dirtyRef.current = state.dirtyFields
        },
      }),
    [form],
  )

  useEffect(() => {
    let latest = 0
    const unsubscribe = form.subscribe({
      formState: { values: true },
      callback: ({ values: draft }) => {
        const run = ++latest
        // Inside the chain: Resolver may be synchronous, and a sync throw would skip the catch.
        Promise.resolve()
          .then(() => resolver(draft, undefined, { fields: {}, shouldUseNativeValidation: false }))
          .then((result) => {
            if (run === latest) setDraftIssue(firstIssue(result.errors))
          })
          .catch((error: unknown) => {
            logger.error('app.row_save_validate_failed', { error: messageOf(error) })
          })
      },
    })
    return () => {
      latest = Number.NaN
      unsubscribe()
    }
  }, [form, resolver])

  // Layout, not passive: the new row must never paint with the previous row's draft.
  useLayoutEffect(() => {
    const applied = appliedRef.current
    appliedRef.current = { rowKey, values }
    const switched = applied.rowKey !== rowKey
    const created = createdRef.current?.rowKey === rowKey ? createdRef.current.draft : null
    if (switched) {
      createdRef.current = null
      setSaveError(null)
      // A question about the previous row's draft has nothing left to answer, unless its confirmed
      // write is still running: that clears it once it settles.
      if (!busyRef.current) setPendingConfirm(null)
      writingRef.current = null
      if (created == null) {
        shownRef.current = values
        form.reset(values)
        return
      }
    } else if (sameValue(applied.values, values)) return
    refreshesRef.current += 1
    // Refreshes untouched fields on a store patch (a pass under a blocked pane, an undo), else a
    // later save writes stale values back. Per top-level field: a path-wise merge would graft onto
    // whichever array row shifted into the index.
    const current: Record<string, unknown> = form.getValues()
    const touched: Record<string, unknown> = form.formState.dirtyFields
    const next = arrange?.(values, current as Draft) ?? values
    shownRef.current = next
    const merged: Record<string, unknown> = { ...next }
    const writing: Record<string, unknown> = { ...writingRef.current }
    for (const field of Object.keys(current)) {
      // Put back on its old value while a save writes another, a field reads untouched.
      const putBack = Object.hasOwn(writing, field) && !sameValue(current[field], writing[field])
      const edited =
        created != null
          ? !sameValue(current[field], created[field])
          : putBack || hasDirty(touched[field])
      if (edited) merged[field] = current[field]
      // It holds the row's own value from here on, not what the save sent.
      else delete writing[field]
    }
    if (writingRef.current !== null) writingRef.current = writing
    const hadIssues = Object.keys(errorsRef.current).length > 0
    // Two resets rebase the draft on the refreshed row, so a patch matching the draft reads clean.
    form.reset(next, { keepErrors: true })
    form.reset(merged as Draft, { keepDefaultValues: true, keepErrors: true })
    // Re-checked against the refreshed values, so an invalid draft never looks writable.
    if (hadIssues) {
      void form.trigger().catch((error: unknown) => {
        logger.error('app.row_save_validate_failed', { error: messageOf(error) })
      })
    }
  }, [rowKey, values, arrange, form, setPendingConfirm])

  // Set in a layout effect, so the re-render it causes follows the reset above and lands before paint.
  const [formRowKey, setFormRowKey] = useState(rowKey)
  useLayoutEffect(() => {
    setFormRowKey(rowKey)
    setCreatedKey(null)
  }, [rowKey])

  const settleIntents = useCallback(() => {
    const queued = intentsRef.current
    if (queued.length === 0) return
    // Cleared first so an intent that unmounts the surface can't see itself still queued.
    intentsRef.current = []
    setPendingLeave(false)
    for (const proceed of queued) {
      try {
        proceed()
      } catch (error) {
        logger.error('app.row_save_leave_failed', { error: messageOf(error) })
      }
    }
  }, [])

  const clearIntents = useCallback(() => {
    intentsRef.current = []
    setPendingLeave(false)
  }, [])

  const reportRejection = useCallback(
    (reason: string) => {
      try {
        onRejected?.(reason)
      } catch (error) {
        logger.error('app.row_save_rejected_handler_failed', { error: messageOf(error) })
      }
    },
    [onRejected],
  )

  const write = useCallback(
    async (confirmed: boolean): Promise<Written<Draft>> => {
      try {
        if (!(await form.trigger())) {
          const issue = firstIssue(errorsRef.current)
          return { status: 'invalid', reason: issue == null ? '' : issueText(issue) }
        }
        const draft = cloneValue(form.getValues())
        setSaveError(null)
        const ask = confirmed ? null : (confirmBeforeCommit?.(draft) ?? null)
        if (ask != null) return { status: 'confirm', ask }
        const { rowKey: writtenFrom } = appliedRef.current
        // Against what was shown: a list only standing in another order than stored isn't written.
        const shown: Record<string, unknown> = shownRef.current
        writingRef.current = Object.fromEntries(
          Object.entries(draft).filter(([field, value]) => !sameValue(value, shown[field])),
        )
        const result = await commit(draft, (key) => {
          // The form has moved on, and holds another row's draft.
          if (appliedRef.current.rowKey !== writtenFrom) return
          createdRef.current = { rowKey: key, draft }
          setCreatedKey(key)
        })
        return result.status === 'ok' ? { status: 'ok', draft } : result
      } catch (error) {
        // Raw errors (SQLITE_BUSY, a resolver bug) are for the log, not the user.
        logger.error('app.row_save_failed', { error: messageOf(error) })
        return { status: 'rejected', reason: failureText() }
      }
    },
    [form, commit, confirmBeforeCommit, issueText, failureText],
  )

  // Clean at the saved values unless an edit was typed while the write ran; returns whether clean.
  const rebase = useCallback(
    (draft: Draft, refreshed: boolean): boolean => {
      const stored = appliedRef.current.values
      // A store row that landed mid-commit is a truer baseline than the draft that was sent.
      const current: Record<string, unknown> = form.getValues()
      const baseline = refreshed ? (arrange?.(stored, current as Draft) ?? stored) : draft
      shownRef.current = baseline
      const touched: Record<string, unknown> = form.formState.dirtyFields
      const sent: Record<string, unknown> = draft
      // Any move off the draft is a mid-commit edit, a revert to the original included; only after
      // a refresh must it also be touched, since the refresh moved the untouched fields itself.
      const typed = Object.keys(current).filter(
        (field) =>
          (!refreshed || hasDirty(touched[field])) && !sameValue(current[field], sent[field]),
      )
      form.reset(baseline, { keepErrors: typed.length > 0 })
      if (typed.length === 0) return true
      const kept = Object.fromEntries(typed.map((field) => [field, current[field]]))
      form.reset({ ...baseline, ...kept }, { keepDefaultValues: true, keepErrors: true })
      return false
    },
    [form, arrange],
  )

  const attempt = useCallback(
    async (confirmed: boolean): Promise<Attempt> => {
      const { rowKey: key } = appliedRef.current
      const refreshes = refreshesRef.current
      const written = await write(confirmed)
      if (written.status === 'invalid') {
        return { outcome: written, clean: !hasDirty(dirtyRef.current) }
      }
      if (written.status === 'confirm') {
        // Not across a row switch: the question would be about a draft the form no longer holds.
        if (appliedRef.current.rowKey === key) {
          parkedIntentsRef.current = intentsRef.current.length
          setPendingConfirm(written.ask)
        }
        return { outcome: { status: 'confirm' }, clean: false }
      }
      if (written.status === 'rejected') reportRejection(written.reason)
      const outcome: RowSaveOutcome = written.status === 'ok' ? { status: 'committed' } : written
      // The form moved to another row mid-write: nothing here is that row's to carry, and a queued
      // leave waits only on an edit of its own (a clean session satisfies it, as a noop save does).
      if (appliedRef.current.rowKey !== key) {
        return { outcome, clean: !hasDirty(dirtyRef.current) }
      }
      if (written.status === 'rejected') {
        setSaveError(written.reason)
        // Nothing was written, so a draft put back on the stored values has nothing left to ask.
        return { outcome, clean: !hasDirty(dirtyRef.current) }
      }
      return { outcome, clean: rebase(written.draft, refreshesRef.current !== refreshes) }
    },
    [write, rebase, reportRejection, setPendingConfirm],
  )

  // `confirmed` is the user's consent; only resolveConfirm passes true.
  const runSave = useCallback(
    async (confirmed: boolean): Promise<RowSaveOutcome> => {
      if (busyRef.current) return { status: 'busy' }
      // A parked Save moves only through resolveConfirm or a discard.
      if (!confirmed && pendingConfirmRef.current != null) return { status: 'confirm' }
      if (!hasDirty(dirtyRef.current)) {
        // Nothing to write, so a leave waiting on this save is already satisfied.
        settleIntents()
        return { status: 'noop' }
      }
      busyRef.current = true
      setSaving(true)
      let result: Attempt
      try {
        result = await attempt(confirmed)
      } finally {
        busyRef.current = false
        writingRef.current = null
        setSaving(false)
      }
      // A leave waits for a clean session, not just a landed write.
      if (result.clean) settleIntents()
      return result.outcome
    },
    [attempt, settleIntents],
  )

  const save = useCallback(() => runSave(false), [runSave])

  const discard = useCallback(() => {
    // A save in flight owns the outcome; the bar's disabled buttons are presentation.
    if (busyRef.current) return
    setSaveError(null)
    setPendingConfirm(null)
    form.reset(arrange?.(values, shownRef.current) ?? values)
  }, [form, values, arrange, setPendingConfirm])

  const resolveConfirm = useCallback(
    (outcome: 'save' | 'cancel') => {
      if (pendingConfirmRef.current == null || busyRef.current) return
      // The user did not consent, so a leave waiting on this Save must not fire later either. One
      // raised while the question hid the leave dialog was never declined, so it gets that dialog.
      if (outcome === 'cancel') {
        setPendingConfirm(null)
        intentsRef.current = intentsRef.current.slice(parkedIntentsRef.current)
        setPendingLeave(intentsRef.current.length > 0)
        return
      }
      // Held until the write settles, however it ends: a waiting leave's dialog can't open over it.
      void runSave(true).finally(() => setPendingConfirm(null))
    },
    [runSave, setPendingConfirm],
  )

  const requestLeave = useCallback((proceed: () => void) => {
    // A save that is out holds a leave to its end: a value put back on the stored one reads clean
    // while another is being written.
    if (!busyRef.current && !hasDirty(dirtyRef.current)) {
      proceed()
      return
    }
    intentsRef.current = [...intentsRef.current, proceed]
    setPendingLeave(true)
  }, [])

  const resolveLeave = useCallback(
    (outcome: 'save' | 'discard' | 'cancel') => {
      if (busyRef.current) return
      // Cancel drops every queued leave: the user asked to stay, so none may navigate later.
      if (intentsRef.current.length === 0 || outcome === 'cancel') {
        clearIntents()
        return
      }
      if (outcome === 'discard') {
        discard()
        settleIntents()
        return
      }
      // save() drains the queue once the session is clean; a rejection keeps the three choices.
      void save()
    },
    [clearIntents, discard, save, settleIntents],
  )

  const dirtyByField: Record<string, unknown> = dirtyMap
  // Draft order first; a field the committed values omit still counts once dirtied.
  const dirtyFields = [...new Set([...Object.keys(values), ...Object.keys(dirtyByField)])]
    .filter((field) => hasDirty(dirtyByField[field]))
    .map((field) => fieldLabel(field))
  const dirty = dirtyFields.length > 0
  const holdsLeave = dirty || saving
  const issue = firstIssue(errors) ?? (dirty ? draftIssue : null)

  // Undoing every edit leaves the edited fields' issues behind; a clean draft shows none.
  useEffect(() => {
    if (!dirty) form.clearErrors()
  }, [dirty, form])

  useEffect(() => {
    if (onSession == null) return
    onSession({ dirty, holdsLeave, requestLeave })
    return () => onSession(null)
  }, [onSession, dirty, holdsLeave, requestLeave])

  return {
    form,
    formHoldsRow: formRowKey === rowKey || createdKey === rowKey,
    dirty,
    dirtyFields,
    invalidReason: issue == null ? null : issueText(issue),
    saving,
    saveError,
    save,
    discard,
    requestLeave,
    pendingLeave,
    resolveLeave,
    pendingConfirm,
    resolveConfirm,
  }
}
