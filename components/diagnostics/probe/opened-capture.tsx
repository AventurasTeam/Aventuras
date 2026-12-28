import type { ReactElement } from 'react'
import { ScrollView, View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { EmptyState } from '@/components/ui/empty-state'
import { t } from '@/lib/i18n'
import type { StoredCapture } from '@/lib/probe'
import {
  diagnosticsHubStore,
  type ProbeOpenCapture,
  type ProbeSlot,
  type ProbeView,
} from '@/lib/stores'

import { CaptureHeader } from './capture-header'
import { ReadFailed } from './read-failed'
import { CaptureSections } from './sections'
import { useOpenedCapture, type OpenedCaptureRead } from './use-opened-capture'

function Unreadable({ sentence }: { sentence: string }): ReactElement {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" className="min-h-0 flex-1">
      <EmptyState title={`${sentence}${LABEL_SLACK}`} />
    </ScrollView>
  )
}

/** A press can land once another capture is open, whose view isn't this one's to write. */
function withViewOf(slot: ProbeSlot, of: ProbeOpenCapture, view: ProbeView): ProbeSlot {
  const { open } = slot
  if (open?.kind !== 'capture') return slot
  if (open.branchId !== of.branchId || open.captureId !== of.captureId) return slot
  return { ...slot, view }
}

function ReadyCapture({ open, capture }: { open: ProbeOpenCapture; capture: StoredCapture }) {
  const view = diagnosticsHubStore.useHub((state) => state.slots.probe.view)
  return (
    <CaptureSections
      capture={capture}
      view={view}
      onViewChange={(next) =>
        diagnosticsHubStore.setSlot('probe', (slot) => withViewOf(slot, open, next))
      }
    />
  )
}

function CaptureBody({
  open,
  read,
}: {
  open: ProbeOpenCapture
  read: OpenedCaptureRead
}): ReactElement | null {
  switch (read.status) {
    case 'loading':
      return null
    case 'ready':
      return <ReadyCapture open={open} capture={read.capture} />
    case 'failed':
      return (
        <ReadFailed
          title={t('diagnostics:probe.capture.failed')}
          retryLabel={t('diagnostics:probe.capture.retry')}
          onRetry={read.retry}
        />
      )
    case 'older-version':
      return <Unreadable sentence={t('diagnostics:probe.capture.unreadable.olderVersion')} />
    case 'damaged':
      return <Unreadable sentence={t('diagnostics:probe.capture.unreadable.damaged')} />
  }
}

/** The capture the slot names, in the list's place. */
export function OpenedCapture({ open }: { open: ProbeOpenCapture }): ReactElement {
  const { branchId, captureId } = open
  const read = useOpenedCapture({ branchId, captureId })
  const captureKey = `${branchId}:${captureId}`
  return (
    <View testID="diagnostics-opened-capture" className="min-h-0 flex-1">
      {/* Keyed: another capture can open under this body, and must not find its confirm open. */}
      <CaptureHeader key={`header ${captureKey}`} open={open} read={read} />
      {/* Never a scroller: the sections scroll inside it, their table virtualized. */}
      <View key={captureKey} className="min-h-0 flex-1 overflow-hidden">
        <CaptureBody open={open} read={read} />
      </View>
    </View>
  )
}
