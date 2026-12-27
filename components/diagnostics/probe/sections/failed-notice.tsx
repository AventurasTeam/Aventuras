import { type ReactElement } from 'react'
import { ScrollView, View } from 'react-native'

import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import type { ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'

import { capturedParts, capturedSentence } from './failed-notice-model'
import { ProbeNotice } from '../probe-notice'
import { stageLabel } from '../stage-label'

const TEST_ID = 'probe-failed-notice'

// The scroller grows by default: at 0 a short notice takes its own height, under the ceiling.
const CAPPED = { flexGrow: 0, maxHeight: '33%' } as const

/**
 * Why a failed capture holds what it holds. It has no control: v1 offers no fix from a capture
 * (memory-probe.md → Failed retrieval capture). All its text is primary, since secondary text
 * falls under 4.5:1 on the danger tint in one theme.
 */
export function FailedNotice({
  payload,
  capped = false,
}: {
  payload: ProbeCapturePayload
  /** Over a table: at most a third of the parent's height, scrolling inside itself. */
  capped?: boolean
}): ReactElement | null {
  if (payload.failure_reason === null) return null

  const notice = (
    <ProbeNotice tone="danger">
      <View className="gap-1">
        <Heading level={3} size="sm">
          {t('diagnostics:probe.sections.failed.headline')}
        </Heading>
        {/* The detail stays out of `t()`: it is whatever a provider or SQLite wrote. */}
        <Text size="sm" selectable className="[overflow-wrap:anywhere]">
          {t('diagnostics:probe.sections.failed.fault', {
            reason: t(`diagnostics:probe.sections.failed.reasons.${payload.failure_reason}`),
            stage: stageLabel(payload.failure_stage),
          })}{' '}
          {payload.failure_detail}
        </Text>
        <Text size="sm">{capturedSentence(capturedParts(payload))}</Text>
      </View>
    </ProbeNotice>
  )

  if (!capped) return <View testID={TEST_ID}>{notice}</View>
  return (
    <ScrollView testID={TEST_ID} style={CAPPED} keyboardShouldPersistTaps="handled">
      {notice}
    </ScrollView>
  )
}
