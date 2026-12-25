import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'

import { chapterImpactLines } from '@/components/chapters/chapter-impact-lines'
import {
  describeDeltaReplayError,
  readNewerPairCount,
  readUndoImpact,
  readUndoTarget,
  redoLastAction,
  undoLastAction,
  type DbCtx,
  type RedoGroup,
  type UndoRejectionCode,
  type UndoResult,
} from '@/lib/actions'
import type { Delta } from '@/lib/db'
import {
  isDiagnosticsDebugEnabled,
  isDiagnosticsEnabled,
  logger,
  startStallMeter,
} from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { generationStore, undoRedoStore } from '@/lib/stores'
import { toast } from '@/lib/toast'
import { describeRedoTarget, describeUndoGroup, type UndoDescription } from '@/lib/undo'

import { UndoConfirm } from './undo-confirm'
import {
  deletedRowsOf,
  firstRowOf,
  liveRowsOf,
  snapshotRowsOf,
  undoConfirmRows,
  undoConfirmTitle,
  undoNames,
  undoTargetText,
  type UndoNames,
  type UnseenUndoDescription,
} from './undo-copy'
import { useAliveRef } from './use-alive-ref'

type Op = 'undo' | 'redo'
/** The keyboard's refusals are silent, by the native convention; every other origin's toast. */
type Origin = 'menu' | 'keyboard' | 'confirm' | 'notice'

type Refusal = { code: UndoRejectionCode; reason: string }

type Target = {
  actionId: string
  description: UndoDescription
  deltas: readonly Delta[]
  names: UndoNames
}

type Confirm = {
  target: Target & { description: UnseenUndoDescription }
  title: string
  lines: string[]
}

type OpenedRedo = { group: RedoGroup; label: string }

const NOTHING: Refusal = { code: 'nothing-to-apply', reason: 'nothing to apply' }
const GATED: Refusal = { code: 'gated', reason: 'generation in flight' }

const CLOSE_KINDS: ReadonlySet<UndoDescription['kind']> = new Set(['close', 'rerun', 'keptClose'])

function redoNames(group: RedoGroup): UndoNames {
  return undoNames(firstRowOf(liveRowsOf(group.branchId), snapshotRowsOf(group.snapshots)))
}

function redoMenuLabel(group: RedoGroup): string {
  return undoTargetText(describeRedoTarget(group), redoNames(group), 'redoMenu')
}

function redoLabelOf(top: RedoGroup | undefined, opened: OpenedRedo | null): string | null {
  if (top == null) return null
  if (top === opened?.group) return opened.label
  return redoMenuLabel(top)
}

function rowLines(target: Target, branchId: string): string[] {
  const rows = firstRowOf(liveRowsOf(branchId), deletedRowsOf(target.deltas))
  return undoConfirmRows(target.deltas, target.names, rows)
}

// The confirm still lists the rows, and the undo reports its own failure.
function logImpactReadFailed(branchId: string, err: unknown): void {
  logger.error('reader.undo_impact_read_failed', {
    branchId,
    error: err instanceof Error ? err.message : String(err),
  })
}

// Default-lane React work a reversal schedules (effects' setState, refetches keyed on its settle)
// runs after its promise resolves, so a second window follows it.
const TAIL_MS = 250

// Timed only while its debug entry would land; only the reversal's own await is in the window
// (a close's confirm wait is the user's). The entry lands after the tail; the caller never waits.
async function timedReversal(
  kind: 'reader.undo_measured' | 'reader.redo_measured',
  actionId: string,
  reverse: () => Promise<UndoResult>,
): Promise<UndoResult> {
  if (!isDiagnosticsEnabled() || !isDiagnosticsDebugEnabled()) return reverse()
  const meter = startStallMeter()
  let result: UndoResult | undefined
  try {
    result = await reverse()
    return result
  } finally {
    const { wallMs, longestGapMs } = meter.stop()
    if (result?.status === 'ok') {
      const tail = startStallMeter()
      setTimeout(() => {
        const { longestGapMs: tailGapMs } = tail.stop()
        logger.debug(kind, { wallMs, longestGapMs, tailGapMs, actionId })
      }, TAIL_MS)
    }
  }
}

/**
 * A re-run's undo that committed its close undone, then failed syncing the stores: the close is
 * gone all the same, so it reads as the undo that landed. Any other failure is not this.
 */
function closeUndoneBySyncFailure(e: unknown): UndoResult | null {
  const rerun = describeDeltaReplayError(e)?.rerun
  if (rerun?.journal !== 'undone') return null
  return { status: 'ok', closeUndone: { chapterNumber: rerun.chapterNumber } }
}

/**
 * reader-composer.md → Undo and redo: each press names what it reverses, an unseen target confirms
 * first, and the undo reverses exactly the action it named. Every undo that lands shows a notice,
 * a newer one replacing the older, with Redo while the redo stack's top is what it undid.
 */
export function useReaderUndo({
  branchId,
  ctx,
  isFocused,
  held,
  isBlocked,
}: {
  branchId: string
  ctx: DbCtx
  isFocused: boolean
  /** An entry's inline editor is open: undo and redo wait, the notice's Redo included. */
  held: boolean
  /**
   * A Send's dispatch in flight or a switch's reader hold, read live: undo and redo wait for both,
   * since a Send runs its pre-registration awaits before the generation gate rises.
   */
  isBlocked: () => boolean
}): {
  undoLabel: string
  redoLabel: string | null
  onMenuOpenChange: (open: boolean) => void
  undo: (origin: 'menu' | 'keyboard') => void
  redo: (origin: 'menu' | 'keyboard') => void
  confirmOpen: boolean
  confirm: JSX.Element | null
} {
  const [menuTarget, setMenuTarget] = useState<Target | null>(null)
  // Redo's names read live rows no hook here subscribes to, so each menu open labels it afresh.
  const [openedRedo, setOpenedRedo] = useState<OpenedRedo | null>(null)
  const menuTargetRef = useRef<Target | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const busyRef = useRef(false)
  const noticeRef = useRef<string | null>(null)
  // Each open resolves afresh; a resolution an older open started is dropped.
  const resolveSeqRef = useRef(0)
  // Read after an await: a confirm resolved once focus left or an editor opened is dropped.
  const liveRef = useRef({ branchId, isFocused, held })
  useEffect(() => {
    liveRef.current = { branchId, isFocused, held }
  })
  const aliveRef = useAliveRef()

  const showMenuTarget = useCallback((target: Target | null) => {
    menuTargetRef.current = target
    setMenuTarget(target)
  }, [])

  // The notice's Redo belongs to the reader that showed it, so it goes with that reader.
  useLayoutEffect(() => {
    showMenuTarget(null)
    setConfirm(null)
    return () => {
      if (noticeRef.current != null) toast.dismiss(noticeRef.current)
      noticeRef.current = null
    }
  }, [branchId, showMenuTarget])

  // A confirm held on a screen that lost focus would undo unasked once it came back.
  useEffect(() => {
    if (!isFocused) setConfirm(null)
  }, [isFocused])

  const resolve = useCallback(async (): Promise<Target | null> => {
    const read = await readUndoTarget(branchId, ctx)
    if (read == null) return null
    return {
      actionId: read.actionId,
      description: describeUndoGroup(read.deltas),
      deltas: read.deltas,
      names: undoNames(
        firstRowOf(liveRowsOf(branchId), deletedRowsOf(read.deltas)),
        read.entryPositions,
      ),
    }
  }, [branchId, ctx])

  // Every refusal is logged; an integrity one is an error, never "Nothing to undo".
  const report = useCallback(
    (op: Op, refusal: Refusal, origin: Origin) => {
      const isUndo = op === 'undo'
      const fields = { branchId, code: refusal.code, reason: refusal.reason }
      if (refusal.code === 'integrity')
        logger.error(isUndo ? 'reader.undo_failed' : 'reader.redo_failed', fields)
      else logger.debug(isUndo ? 'reader.undo_rejected' : 'reader.redo_rejected', fields)
      if (origin === 'keyboard' || !aliveRef.current) return
      if (refusal.code === 'integrity')
        toast.error(t(isUndo ? 'reader:actions.undoFailed' : 'reader:actions.redoFailed'))
      else if (refusal.code === 'target-moved' && isUndo) toast.info(t('reader:undo.targetMoved'))
      else if (refusal.code === 'nothing-to-apply' || refusal.code === 'target-moved')
        toast.info(t(isUndo ? 'reader:actions.nothingToUndo' : 'reader:actions.nothingToRedo'))
      else if (refusal.code === 'gated') toast.info(t('reader:actions.blockedWhileGenerating'))
      else if (refusal.code === 'branch-not-loaded') toast.info(t('reader:hydrationLoading'))
    },
    [aliveRef, branchId],
  )

  // A newer notice replaces the older, so a notice's Redo is always the redo stack's top.
  const announce = useCallback((message: string, redo?: () => void) => {
    if (noticeRef.current != null) toast.dismiss(noticeRef.current)
    noticeRef.current = toast.info(
      message,
      redo == null ? undefined : { action: { label: t('reader:undo.noticeRedo'), onPress: redo } },
    )
  }, [])

  const runRedo = useCallback(
    async (origin: Origin, expectedActionId?: string) => {
      const group = undoRedoStore.peekRedoGroup(branchId)
      if (group == null) {
        report('redo', NOTHING, origin)
        return
      }
      // Read before the redo lands: a redone delete takes the row its name came from.
      const notice = undoTargetText(describeRedoTarget(group), redoNames(group), 'redoNotice')
      const actionId = expectedActionId ?? group.actionId
      const result = await timedReversal('reader.redo_measured', actionId, () =>
        redoLastAction(branchId, ctx, { expectedActionId: actionId }),
      )
      if (result.status === 'rejected') report('redo', result, origin)
      else if (aliveRef.current) announce(notice)
    },
    [aliveRef, announce, branchId, ctx, report],
  )

  const guarded = useCallback(
    (op: Op, run: () => Promise<void>) => {
      if (busyRef.current) return
      busyRef.current = true
      // Not runAction: its toast can't see whether the reader is gone.
      void run()
        .finally(() => {
          busyRef.current = false
        })
        .catch((err: unknown) => {
          logger.error(op === 'redo' ? 'reader.redo_failed' : 'reader.undo_failed', {
            error: err instanceof Error ? err.message : String(err),
          })
          if (aliveRef.current)
            toast.error(
              t(op === 'redo' ? 'reader:actions.redoFailed' : 'reader:actions.undoFailed'),
            )
        })
    },
    [aliveRef],
  )

  // Its Redo would be stale: the undo cleared the stack.
  const warnCloseUndone = useCallback((chapterNumber: number) => {
    if (noticeRef.current != null) toast.dismiss(noticeRef.current)
    noticeRef.current = null
    toast.warning(t('reader:undo.closeUndone', { number: chapterNumber }))
  }, [])

  const runUndo = useCallback(
    async (target: Target, origin: Origin) => {
      // Names resolve against the stores, so read them before an undo removes a created row.
      const notice = undoTargetText(target.description, target.names, 'notice')
      const result = await timedReversal('reader.undo_measured', target.actionId, () =>
        undoLastAction(branchId, ctx, { expectedActionId: target.actionId }),
      ).catch((e: unknown) => {
        const undone = closeUndoneBySyncFailure(e)
        if (undone == null) throw e
        logger.error('reader.undo_failed', {
          branchId,
          committed: true,
          error: e instanceof Error ? e.message : String(e),
        })
        return undone
      })
      showMenuTarget(null)
      if (result.status === 'rejected') {
        report('undo', result, origin)
        return
      }
      // It reports a state change and offers no action, so it posts though the reader is gone.
      if (result.closeUndone != null) {
        warnCloseUndone(result.closeUndone.chapterNumber)
        return
      }
      if (!aliveRef.current) return
      // A re-run's undo can't be redone and clears the stack, so its notice offers no Redo.
      const redoable = undoRedoStore.peekRedoGroup(branchId)?.actionId === target.actionId
      announce(
        notice,
        redoable
          ? () => {
              // redoLastAction doesn't read the reader's blocks, and a gone reader has no Redo left.
              if (!aliveRef.current || isBlocked()) return
              if (liveRef.current.held) toast.info(t('reader:editFocus.held'))
              else guarded('redo', () => runRedo('notice', target.actionId))
            }
          : undefined,
      )
    },
    [
      aliveRef,
      announce,
      branchId,
      ctx,
      guarded,
      isBlocked,
      report,
      runRedo,
      showMenuTarget,
      warnCloseUndone,
    ],
  )

  const confirmLines = useCallback(
    async (target: Target): Promise<string[]> => {
      if (CLOSE_KINDS.has(target.description.kind)) {
        const impact = await readUndoImpact(branchId, target.actionId, ctx).catch(
          (err: unknown) => {
            logImpactReadFailed(branchId, err)
            return null
          },
        )
        const lines = impact == null ? [] : chapterImpactLines(impact)
        // The warning after the undo stays for a close that turns unrestorable past this read.
        const closeUndone =
          impact?.closeUndone == null
            ? []
            : [t('reader:undo.confirmCloseUndone', { number: impact.closeUndone.chapterNumber })]
        if (lines.length > 0) return [...lines, ...closeUndone]
        return [...rowLines(target, branchId), ...closeUndone]
      }
      const newerPairs = await readNewerPairCount(branchId, target, ctx).catch((err: unknown) => {
        logImpactReadFailed(branchId, err)
        return 0
      })
      const rows = rowLines(target, branchId)
      return newerPairs === 0
        ? rows
        : [...rows, t('reader:undo.confirmNewerPair', { count: newerPairs })]
    },
    [branchId, ctx],
  )

  const undo = useCallback(
    (origin: 'menu' | 'keyboard') =>
      guarded('undo', async () => {
        if (isBlocked()) {
          report('undo', GATED, origin)
          return
        }
        const started = branchId
        // Read after each await: the reader unmounted, lost focus or opened an editor meanwhile.
        // A dispatch or a hold is read live: the ref follows a render, which may not have run.
        const stale = () => {
          const live = liveRef.current
          return (
            !aliveRef.current ||
            live.branchId !== started ||
            !live.isFocused ||
            live.held ||
            isBlocked()
          )
        }
        const target = (origin === 'menu' ? menuTargetRef.current : null) ?? (await resolve())
        if (stale()) return
        if (target == null) {
          report('undo', NOTHING, origin)
          return
        }
        const { description } = target
        if (description.seen) {
          await runUndo(target, origin)
          return
        }
        // Only a turn's undo passes a run, and a turn is always seen: never ask what the gate
        // refuses.
        if (generationStore.isUserEditBlocked()) {
          report('undo', GATED, origin)
          return
        }
        const lines = await confirmLines(target)
        if (stale()) return
        // A run can start while the lines are read.
        if (generationStore.isUserEditBlocked()) {
          report('undo', GATED, origin)
          return
        }
        setConfirm({
          target: { ...target, description },
          title: undoConfirmTitle(description, target.names),
          lines,
        })
      }),
    [aliveRef, branchId, confirmLines, guarded, isBlocked, report, resolve, runUndo],
  )

  const redo = useCallback(
    (origin: 'menu' | 'keyboard') =>
      guarded('redo', async () => {
        if (isBlocked()) {
          report('redo', GATED, origin)
          return
        }
        await runRedo(origin)
      }),
    [guarded, isBlocked, report, runRedo],
  )

  const onMenuOpenChange = useCallback(
    (open: boolean) => {
      const seq = ++resolveSeqRef.current
      showMenuTarget(null)
      if (!open) return
      const top = undoRedoStore.peekRedoGroup(branchId)
      setOpenedRedo(top == null ? null : { group: top, label: redoMenuLabel(top) })
      resolve().then(
        (target) => {
          if (resolveSeqRef.current === seq) showMenuTarget(target)
        },
        (err: unknown) =>
          logger.error('reader.undo_target_read_failed', {
            branchId,
            error: err instanceof Error ? err.message : String(err),
          }),
      )
    },
    [branchId, resolve, showMenuTarget],
  )

  const redoTop = undoRedoStore.useRedoTop(branchId)
  const redoLabel = redoLabelOf(redoTop, openedRedo)
  const undoLabel =
    menuTarget == null
      ? t('reader:actions.undo')
      : undoTargetText(menuTarget.description, menuTarget.names, 'menu')

  const confirmUndo = useCallback(() => {
    if (confirm == null) return
    setConfirm(null)
    guarded('undo', () => runUndo(confirm.target, 'confirm'))
  }, [confirm, guarded, runUndo])
  const cancelConfirm = useCallback(() => setConfirm(null), [])

  const confirmElement =
    confirm != null && isFocused ? (
      <UndoConfirm
        open
        title={confirm.title}
        lines={confirm.lines}
        onConfirm={confirmUndo}
        onCancel={cancelConfirm}
      />
    ) : null

  return {
    undoLabel,
    redoLabel,
    onMenuOpenChange,
    undo,
    redo,
    confirmOpen: confirm != null,
    confirm: confirmElement,
  }
}
