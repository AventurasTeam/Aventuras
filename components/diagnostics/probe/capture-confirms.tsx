import { useRef, type ReactElement } from 'react'

import { DeleteConfirmDialog } from '@/components/compounds/delete-confirm-dialog'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { clearProbeCaptures, deleteProbeCapture } from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { formatEntryRef } from '@/lib/entry-refs'
import { byteSizeLabel, t } from '@/lib/i18n'
import type { StoryCaptureTotals } from '@/lib/probe'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

const ctx = { db, runInTransaction }

/** Named by its entry, or by the time on its card where the summary can't be read. */
export type DeleteCaptureTarget = { branchId: string; captureId: string } & (
  | { entryNumber: number }
  | { time: string }
)

function descriptionOf(target: DeleteCaptureTarget): string {
  return 'time' in target
    ? t('diagnostics:probe.capture.delete.descriptionNoEntry', { time: target.time })
    : t('diagnostics:probe.capture.delete.description', {
        entry: formatEntryRef(target.entryNumber),
      })
}

/**
 * Drops a repeat press while its target's write is out: two can land before a render. By target, so
 * a confirm for another one isn't dropped with it.
 */
function useOneWritePerTarget(): (targetId: string, write: () => Promise<void>) => void {
  const inFlight = useRef(new Set<string>())
  return (targetId, write) => {
    if (inFlight.current.has(targetId)) return
    inFlight.current.add(targetId)
    void write().finally(() => {
      inFlight.current.delete(targetId)
    })
  }
}

export function DeleteCaptureConfirm({
  target,
  onClose,
  onDeleted,
}: {
  /** Null keeps it closed. */
  target: DeleteCaptureTarget | null
  onClose: () => void
  /** Once the delete has committed. */
  onDeleted?: (captureId: string) => void
}): ReactElement {
  const focused = useIsRouteFocused()
  const writeOnce = useOneWritePerTarget()
  const confirm = () => {
    if (target === null) return
    const { branchId, captureId } = target
    writeOnce(captureId, () =>
      deleteProbeCapture({ branchId, captureId }, ctx).then(
        () => onDeleted?.(captureId),
        (error: unknown) => {
          logger.error('app.probe_capture_delete_failed', {
            branchId,
            captureId,
            error: messageOf(error),
          })
          toast.error(t('diagnostics:probe.capture.delete.failed'))
        },
      ),
    )
  }
  return (
    <DeleteConfirmDialog
      open={focused && target !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t('diagnostics:probe.capture.delete.title')}
      description={target === null ? '' : descriptionOf(target)}
      impacts={[]}
      confirmLabel={t('diagnostics:probe.capture.delete.confirm')}
      onConfirm={confirm}
    />
  )
}

export function ClearCapturesConfirm({
  open,
  onOpenChange,
  storyId,
  totals,
  probeOn,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  storyId: string
  totals: StoryCaptureTotals
  probeOn: boolean
}): ReactElement {
  const focused = useIsRouteFocused()
  const writeOnce = useOneWritePerTarget()
  const confirm = () =>
    writeOnce(storyId, () =>
      clearProbeCaptures({ storyId }, ctx).catch((error: unknown) => {
        logger.error('app.probe_captures_clear_failed', { storyId, error: messageOf(error) })
        toast.error(t('diagnostics:probe.list.clear.failed'))
      }),
    )
  return (
    <DeleteConfirmDialog
      open={focused && open}
      onOpenChange={onOpenChange}
      title={t('diagnostics:probe.list.clear.title')}
      description={t('diagnostics:probe.list.clear.description', {
        count: totals.count,
        size: byteSizeLabel(totals.storedBytes),
      })}
      impacts={[
        t('diagnostics:probe.list.clear.everyBranch'),
        ...(probeOn ? [t('diagnostics:probe.list.clear.probeStaysOn')] : []),
      ]}
      confirmLabel={t('diagnostics:probe.list.clear.confirm')}
      onConfirm={confirm}
    />
  )
}
