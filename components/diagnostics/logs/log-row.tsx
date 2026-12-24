import { useMemo, type ReactElement, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'

import { JSONViewer } from '@/components/compounds/json-viewer'
import { Chip } from '@/components/ui/chip'
import { JSONBlock } from '@/components/ui/json-block'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import type { LogEntry, LogLevel } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { formatClock } from '../format'
import {
  PHONE_PRESS_CLASS,
  RowActionChip,
  RowControls,
  RowDisclosure,
  useRowSheet,
} from '../row-disclosure'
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
const TIME_CLASS = 'w-16 shrink-0 font-mono text-xs font-normal text-fg-muted'
// Fixed, and wider than any level's chip at any density, so the kinds start in line.
const LEVEL_COLUMN_CLASS = 'w-20 shrink-0 items-start'
// One width, so the previews start in line; two lines hold the longest kind within the row's
// height. It alone gives way in a narrow pane, by the same amount in every row.
const KIND_COLUMN_CLASS = 'w-56 min-w-0 shrink'

function LevelChip({ level }: { level: LogLevel }): ReactElement {
  return <Chip tone={logLevelTone(level)}>{t(`diagnostics:logs.row.levels.${level}`)}</Chip>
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
        <Text size="xs" variant="muted" className="font-mono font-normal">
          {`${subsystem}.`}
        </Text>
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
  const preview = useMemo(() => fieldsPreview(entry.fields), [entry.fields])
  return (
    <>
      <Text className={TIME_CLASS}>{formatClock(entry.emittedAt)}</Text>
      <View className={LEVEL_COLUMN_CLASS}>
        <LevelChip level={entry.level} />
      </View>
      <KindText kind={entry.kind} numberOfLines={2} className={KIND_COLUMN_CLASS} />
      <Text
        size="xs"
        variant="muted"
        numberOfLines={1}
        className="min-w-0 flex-1 font-mono font-normal"
      >
        {preview}
      </Text>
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
    <View testID={LOG_ROW_TEST_ID} className="border-b border-border">
      <RowDisclosure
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
    </View>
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
    <View
      testID={LOG_ROW_TEST_ID}
      className="flex-row items-start gap-2 border-b border-border pr-row-x-sm"
    >
      <Pressable
        role="button"
        accessibilityRole="button"
        onPress={() => onExpandedChange(true)}
        className={PHONE_PRESS_CLASS}
      >
        <View className="flex-row items-center gap-2">
          <Text className={TIME_CLASS}>{time}</Text>
          <LevelChip level={entry.level} />
        </View>
        <KindText kind={entry.kind} />
      </Pressable>
      {showActionChip ? (
        <View className="shrink-0 pt-row-y-sm">
          <RowActionChip actionId={entry.actionId} />
        </View>
      ) : null}
      {sheet.mounted ? (
        <JSONViewer
          open={sheet.open}
          onOpenChange={onExpandedChange}
          title={t('diagnostics:logs.sheetTitle', { kind: entry.kind, time })}
          editHint={false}
          headerAction={sheetAction}
        >
          <LogFields fields={entry.fields} />
        </JSONViewer>
      ) : null}
    </View>
  )
}

/** One log entry: an expandable row on tablet and desktop, a press that opens a Sheet on phone. */
export function LogRow(props: LogRowProps): ReactElement {
  const tier = useTier()
  return tier === 'phone' ? <PhoneLogRow {...props} /> : <WideLogRow {...props} />
}
