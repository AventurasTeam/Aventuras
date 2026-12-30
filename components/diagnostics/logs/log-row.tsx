import { useMemo, type ReactElement } from 'react'
import { View } from 'react-native'

import { JSONViewer } from '@/components/compounds/json-viewer'
import { breakable, WORD_BREAK } from '@/components/ui/breakable'
import { JSONBlock } from '@/components/ui/json-block'
import { formatJSON } from '@/components/ui/json-block-format'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import {
  eventNameOf,
  subsystemOf,
  type LogEntry,
  type LogKind,
  type LogLevel,
} from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { formatClock, formatSessionDate } from '../format'
import {
  PhoneRow,
  RowControls,
  RowDisclosure,
  TIME_CLASS,
  useRowSheet,
  type RowActionProps,
} from '../row-disclosure'
import { BodyLine, RowChip, RowText } from '../row-text'
import { logLevelTone } from './logs-model'

export type LogRowProps = {
  entry: LogEntry
  /** Inline below the wide row; the Sheet of the two-line one. */
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  showActionChip: boolean
  /** The phone's two lines and Sheet at any tier, for a pane too narrow for the columns. */
  stacked?: boolean
} & RowActionProps

const LOG_ROW_TEST_ID = 'diagnostics-log-row'
// Fixed, and wider than any level's chip at any density, so the kinds start in line.
const LEVEL_COLUMN_CLASS = 'w-20 shrink-0 items-start'
// One width, so the previews start in line; two lines hold the longest kind within the row's
// height. Of the fixed columns it alone gives way, by the same amount in every row.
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
  kind: LogKind
  numberOfLines?: number
  className?: string
}): ReactElement {
  return (
    <Text
      size="xs"
      numberOfLines={numberOfLines}
      className={cn('font-mono font-normal', className)}
    >
      <RowText variant="muted" className="font-mono font-normal">
        {`${subsystemOf(kind)}.`}
      </RowText>
      {WORD_BREAK}
      <Text size="xs" className="font-mono font-normal text-fg-primary">
        {breakable(eventNameOf(kind))}
      </Text>
    </Text>
  )
}

function LogBody({ entry: { kind, emittedAt, fields } }: { entry: LogEntry }): ReactElement {
  return (
    <View className="gap-1">
      <BodyLine>{`${kind} · ${formatSessionDate(emittedAt)}`}</BodyLine>
      <JSONBlock data={fields} />
      {Object.keys(fields).length === 0 ? (
        <Text size="xs" variant="muted">
          {t('diagnostics:logs.emptyFields')}
        </Text>
      ) : null}
    </View>
  )
}

function LogCells({ entry }: { entry: LogEntry }): ReactElement {
  const preview = useMemo(() => cappedPreview(formatJSON(entry.fields, 0)), [entry.fields])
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
      content={<LogBody entry={entry} />}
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
            <LogBody entry={entry} />
          </JSONViewer>
        ) : null
      }
    />
  )
}

/** One log entry: an expandable row, or on phone and when `stacked` two lines that open a Sheet. */
export function LogRow(props: LogRowProps): ReactElement {
  const phone = useTier() === 'phone'
  return phone || props.stacked ? <PhoneLogRow {...props} /> : <WideLogRow {...props} />
}
