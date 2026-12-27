import type { ReactElement } from 'react'

import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'

import { ProbeNotice } from './probe-notice'

type FailedWritesLineProps = {
  count: number
  /** Makes `Logs` a link. */
  onOpenLogs?: () => void
}

// Stands where the tab's name goes, so a translator gets the sentence whole and places it freely.
const LOGS_SLOT = '<logs>'

/** Captures that failed to save in a row; nothing for none. */
export function FailedWritesLine({
  count,
  onOpenLogs,
}: FailedWritesLineProps): ReactElement | null {
  if (count === 0) return null
  const [before, after] = t('diagnostics:probe.list.failedWrites.line', {
    count,
    logs: LOGS_SLOT,
  }).split(LOGS_SLOT)
  const logs = t('diagnostics:tabs.logs')
  return (
    <ProbeNotice tone="warning">
      <Text size="sm" className="text-fg-primary">
        {before}
        {onOpenLogs === undefined ? (
          logs
        ) : (
          <Text
            size="sm"
            accessibilityRole="link"
            onPress={onOpenLogs}
            {...webEnterProps(onOpenLogs)}
            className="text-fg-primary underline"
          >
            {logs}
          </Text>
        )}
        {after}
      </Text>
    </ProbeNotice>
  )
}
