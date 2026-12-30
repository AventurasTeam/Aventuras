import type { ReactElement } from 'react'
import { View } from 'react-native'

import { JSONBlock } from '@/components/ui/json-block'
import { Text } from '@/components/ui/text'
import type { HttpCall } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'

import { formatDuration, formatSessionDate } from '../format'
import { BodyLine } from '../row-text'
import { callSections, type BodyDisplay, type CallSection } from './call-log-model'

type BodyNote = Extract<BodyDisplay, { kind: 'note' }>['note']

function noteText(note: BodyNote): string {
  switch (note) {
    case 'evicted-request':
      return t('diagnostics:calls.notes.evictedRequest')
    case 'evicted-response':
      return t('diagnostics:calls.notes.evictedResponse')
    case 'not-captured':
      return t('diagnostics:calls.notes.notCaptured')
  }
}

function Body({ body, copyLabel }: { body: BodyDisplay; copyLabel: string }): ReactElement | null {
  switch (body.kind) {
    case 'none':
      return null
    case 'json':
      return <JSONBlock data={body.data} copyLabel={copyLabel} />
    case 'text':
      return <JSONBlock text={body.text} copyLabel={copyLabel} />
    case 'note':
      return (
        <Text size="xs" variant="muted" className="py-2 italic">
          {noteText(body.note)}
        </Text>
      )
  }
}

/** Canon's `─── Response ───`: a label between two rules. */
function Divider({ label }: { label: string }): ReactElement {
  return (
    <View className="flex-row items-center gap-2 pt-3">
      <View className="h-px flex-1 bg-border" />
      <Text size="xs" variant="muted">
        {label}
      </Text>
      <View className="h-px flex-1 bg-border" />
    </View>
  )
}

function Section({ section }: { section: CallSection }): ReactElement {
  switch (section.kind) {
    case 'request':
      return (
        <View>
          <JSONBlock
            data={section.meta}
            copyLabel={t('diagnostics:calls.expansion.copy.request')}
          />
          <Body body={section.body} copyLabel={t('diagnostics:calls.expansion.copy.requestBody')} />
        </View>
      )
    case 'waiting':
      return (
        <View>
          <Divider label={t('diagnostics:calls.expansion.response')} />
          <Text size="sm" variant="muted" className="py-2">
            {t('diagnostics:calls.expansion.waiting')}
          </Text>
        </View>
      )
    case 'response': {
      const { status, headers, durationMs, toHeaders } = section.meta
      const duration = formatDuration(durationMs)
      return (
        <View>
          <Divider label={t('diagnostics:calls.expansion.response')} />
          <JSONBlock
            data={{
              status,
              headers,
              duration: toHeaders
                ? t('diagnostics:calls.durationToHeaders', { duration })
                : duration,
            }}
            copyLabel={t('diagnostics:calls.expansion.copy.response')}
          />
          <Body
            body={section.body}
            copyLabel={t('diagnostics:calls.expansion.copy.responseBody')}
          />
        </View>
      )
    }
    case 'error':
      return (
        <View>
          <Divider label={t('diagnostics:calls.expansion.error')} />
          <JSONBlock data={section.meta} copyLabel={t('diagnostics:calls.expansion.copy.error')} />
          <Body
            body={section.body}
            copyLabel={t('diagnostics:calls.expansion.copy.responseBody')}
          />
        </View>
      )
  }
}

export function CallLogExpansion({ call }: { call: HttpCall }): ReactElement {
  return (
    <View className="gap-1">
      <BodyLine>{formatSessionDate(call.startedAt)}</BodyLine>
      {callSections(call).map((section) => (
        <Section key={section.kind} section={section} />
      ))}
    </View>
  )
}
