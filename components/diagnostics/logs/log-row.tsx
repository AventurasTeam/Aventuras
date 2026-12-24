import { useMemo, type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'

import { JSONViewer } from '@/components/compounds/json-viewer'
import { JSONBlock } from '@/components/ui/json-block'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import type { LogEntry, LogLevel } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { formatClock } from '../format'
import { PhoneRow, RowControls, RowDisclosure, TIME_CLASS, useRowSheet } from '../row-disclosure'
import { RowChip, RowText } from '../row-text'
import { fieldsPreview, kindParts, logFieldsDisplay, logLevelTone } from './logs-model'

export type LogRowProps = {
  entry: LogEntry
  /** Inline below the row on tablet and desktop; the row's Sheet on phone. */
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  showActionChip: boolean
  /** Beside the trigger on tablet and desktop; on phone the same action is `sheetAction`. */
  trailingAction?: ReactNode
  /** One header action in the phone Sheet; a press closes the Sheet first. */
  sheetAction?: { label: string; onPress: () => void }
}

const LOG_ROW_TEST_ID = 'diagnostics-log-row'
// Fixed, and wider than any level's chip at any density, so the kinds start in line.
const LEVEL_COLUMN_CLASS = 'w-20 shrink-0 items-start'
// One width, so the previews start in line; two lines hold the longest kind within the row's
// height. It alone gives way in a narrow pane, by the same amount in every row.
const KIND_COLUMN_CLASS = 'w-56 min-w-0 shrink'
// Past what a desktop line draws, so the row's name takes in no whole stack. Cut in the middle: a
// main-process entry tells its origin in its last field.
const PREVIEW_HEAD = 240
const PREVIEW_TAIL = 60

function cappedPreview(preview: string): string {
  if (preview.length <= PREVIEW_HEAD + PREVIEW_TAIL) return preview
  return `${preview.slice(0, PREVIEW_HEAD)}…${preview.slice(-PREVIEW_TAIL)}`
}

function LevelChip({ level }: { level: LogLevel }): ReactElement {
  return <RowChip tone={logLevelTone(level)}>{t(`diagnostics:logs.row.levels.${level}`)}</RowChip>
}

function KindText({
  kind,
  numberOfLines,
  className,
}: {
  kind: string
  numberOfLines?: number
  className?: string
}): ReactElement {
  const { subsystem, event } = kindParts(kind)
  return (
    <Text
      size="xs"
      numberOfLines={numberOfLines}
      className={cn('font-mono font-normal', className)}
    >
      {subsystem !== '' ? (
        <RowText variant="muted" className="font-mono font-normal">
          {`${subsystem}.`}
        </RowText>
      ) : null}
      <Text size="xs" className="font-mono font-normal text-fg-primary">
        {event}
      </Text>
    </Text>
  )
}

function LogFields({ fields }: { fields: Record<string, unknown> }): ReactElement {
  const display = useMemo(() => logFieldsDisplay(fields), [fields])
  return (
    <View className="gap-1">
      {display.kind === 'json' ? (
        <JSONBlock data={display.data} />
      ) : (
        <JSONBlock text={display.text} />
      )}
      {Object.keys(fields).length === 0 ? (
        <Text size="xs" variant="muted">
          {t('diagnostics:logs.emptyFields')}
        </Text>
      ) : null}
    </View>
  )
}

function LogCells({ entry }: { entry: LogEntry }): ReactElement {
  const preview = useMemo(() => cappedPreview(fieldsPreview(entry.fields)), [entry.fields])
  return (
    <>
      <RowText variant="muted" className={TIME_CLASS}>
        {formatClock(entry.emittedAt)}
      </RowText>
      <View className={LEVEL_COLUMN_CLASS}>
        <LevelChip level={entry.level} />
      </View>
      <KindText kind={entry.kind} numberOfLines={2} className={KIND_COLUMN_CLASS} />
      <RowText variant="muted" numberOfLines={1} className="min-w-0 flex-1 font-mono font-normal">
        {preview}
      </RowText>
    </>
  )
}

function WideLogRow({
  entry,
  expanded,
  onExpandedChange,
  showActionChip,
  trailingAction,
}: LogRowProps): ReactElement {
  return (
    <RowDisclosure
      testID={LOG_ROW_TEST_ID}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      cells={<LogCells entry={entry} />}
      beside={
        <RowControls
          actionId={entry.actionId}
          showActionChip={showActionChip}
          trailingAction={trailingAction}
        />
      }
      content={<LogFields fields={entry.fields} />}
    />
  )
}

function PhoneLogRow({
  entry,
  expanded,
  onExpandedChange,
  showActionChip,
  sheetAction,
}: LogRowProps): ReactElement {
  const sheet = useRowSheet(expanded, onExpandedChange)
  const time = formatClock(entry.emittedAt)
  return (
    <PhoneRow
      testID={LOG_ROW_TEST_ID}
      onPress={() => onExpandedChange(true)}
      firstLine={
        <>
          <RowText variant="muted" className={TIME_CLASS}>
            {time}
          </RowText>
          <LevelChip level={entry.level} />
        </>
      }
      secondLine={<KindText kind={entry.kind} />}
      actionId={entry.actionId}
      showActionChip={showActionChip}
      sheet={
        sheet.mounted ? (
          <JSONViewer
            open={sheet.open}
            onOpenChange={onExpandedChange}
            title={t('diagnostics:logs.sheetTitle', { kind: entry.kind, time })}
            editHint={false}
            headerAction={sheetAction}
          >
            <LogFields fields={entry.fields} />
          </JSONViewer>
        ) : null
      }
    />
  )
}

/** One log entry: an expandable row on tablet and desktop, a press that opens a Sheet on phone. */
export function LogRow(props: LogRowProps): ReactElement {
  const tier = useTier()
  return tier === 'phone' ? <PhoneLogRow {...props} /> : <WideLogRow {...props} />
}
