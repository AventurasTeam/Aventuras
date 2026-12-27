import { useRef, type ReactElement } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { saveJsonFile } from '@/lib/avts'
import { t } from '@/lib/i18n'
import { captureExportFile, type StoredCapture } from '@/lib/probe'
import { runAction } from '@/lib/utils'

// Async, so a build that throws rejects and runAction reports it like a failed save.
async function saveCapture(capture: StoredCapture): Promise<void> {
  await saveJsonFile(captureExportFile(capture))
}

/** memory-probe.md → Export format: the file holds prose, so it asks before it saves. */
export function ExportCaptureConfirm({
  capture,
  onClose,
}: {
  /** The capture to export; null keeps the dialog closed. */
  capture: StoredCapture | null
  onClose: () => void
}): ReactElement {
  const focused = useIsRouteFocused()
  const saving = useRef(false)
  const exportCapture = () => {
    // Two presses can land before a render, and each would save a file.
    if (capture === null || saving.current) return
    saving.current = true
    runAction(
      saveCapture(capture).finally(() => {
        saving.current = false
      }),
      {
        event: 'app.probe_capture_export_failed',
        toastMessage: t('diagnostics:probe.capture.export.failed'),
        context: { branchId: capture.branchId, captureId: capture.id },
      },
    )
  }
  return (
    <AlertDialog
      open={focused && capture !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('diagnostics:probe.capture.export.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('diagnostics:probe.capture.export.description')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="secondary">
              <Text>{t('cancel')}</Text>
            </Button>
          </AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button variant="primary" onPress={exportCapture}>
              <Text>{t('diagnostics:probe.capture.export.confirm')}</Text>
            </Button>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
