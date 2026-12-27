import type { ReactElement } from 'react'
import { ScrollView, View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { EmptyState } from '@/components/ui/empty-state'
import { t } from '@/lib/i18n'
import type { ProbeOpenCapture } from '@/lib/stores'

import { CaptureHeader } from './capture-header'
import { ReadFailed } from './read-failed'
import { useOpenedCapture, type OpenedCaptureRead } from './use-opened-capture'

function Unreadable({ sentence }: { sentence: string }): ReactElement {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" className="min-h-0 flex-1">
      <EmptyState title={`${sentence}${LABEL_SLACK}`} />
    </ScrollView>
  )
}

/** No sections yet (M7b); only a failed or unreadable read says anything in their place. */
function StateLine({ read }: { read: OpenedCaptureRead }): ReactElement | null {
  switch (read.status) {
    case 'loading':
    case 'ready':
      return null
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
      {/* No sections yet (M7b): their virtualized table will scroll in this box, so it doesn't. */}
      <View key={captureKey} className="min-h-0 flex-1 overflow-hidden">
        <StateLine read={read} />
      </View>
    </View>
  )
}
