import type { ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { EmptyState } from '@/components/ui/empty-state'
import { t } from '@/lib/i18n'
import type { ProbeOpen } from '@/lib/stores'

import { ReadFailed } from './read-failed'
import { useOpenedCapture, type OpenedCaptureRead } from './use-opened-capture'

function Unreadable({ sentence }: { sentence: string }): ReactElement {
  return <EmptyState title={`${sentence}${LABEL_SLACK}`} />
}

/** What stands in the place of a capture's sections. */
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
export function OpenedCapture({ open }: { open: ProbeOpen }): ReactElement {
  const { branchId, captureId } = open
  const read = useOpenedCapture({ branchId, captureId })
  return (
    <View testID="diagnostics-opened-capture" className="min-h-0 flex-1">
      {/* Bounded and no scroller: the sections' virtualized table scrolls inside it. Keyed: another
          capture can open under this body. */}
      <View key={`${branchId}:${captureId}`} className="min-h-0 flex-1 overflow-hidden">
        <StateLine read={read} />
      </View>
    </View>
  )
}
