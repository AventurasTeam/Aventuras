import { ArrowUpRight } from 'lucide-react-native'
import type { ReactElement } from 'react'
import { Platform, View } from 'react-native'

import { ANDROID_LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Heading } from '@/components/ui/heading'
import { IconAction } from '@/components/ui/icon-action'
import { Text } from '@/components/ui/text'
import { db } from '@/lib/db'
import type { HttpCall, LogEntry } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore } from '@/lib/stores'

import type { PaneItem, PaneSection } from './pane-items'
import { PhaseGantt } from './phase-gantt'
import { CallLogRow } from '../call-log/call-log-row'
import { LogRow } from '../logs/log-row'
import type { RowActionProps } from '../row-disclosure'

const EMPTY_LINE = { calls: 'noCalls', logs: 'noLogs' } as const satisfies Record<
  PaneSection,
  string
>

// A Sheet's button is as wide as its label, which Android can wrap out of view.
const LABEL_SLACK = Platform.OS === 'android' ? ANDROID_LABEL_SLACK : ''

function SectionHeading({ children }: { children: string }): ReactElement {
  return (
    <Heading level={3} size="xs" variant="muted" className="uppercase tracking-wide">
      {children}
    </Heading>
  )
}

/** The way to the row in its own tab. The inspector's slot stays, so coming back finds it whole. */
function sourceAction(
  tab: 'calls' | 'logs',
  { id, actionId }: HttpCall | LogEntry,
): RowActionProps {
  // Never so for a row in scope, which its run's id put there.
  if (actionId === undefined) return {}
  const open = () => void diagnosticsHubStore.arrive({ tab, actionId, focusEntryId: id }, db)
  return {
    trailingAction: (
      <IconAction icon={ArrowUpRight} label={t(`diagnostics:turns.open.${tab}`)} onPress={open} />
    ),
    sheetAction: {
      label: `${t(`diagnostics:turns.open.${tab}Short`)}${LABEL_SLACK}`,
      onPress: open,
    },
  }
}

export type PaneRowProps = {
  item: PaneItem
  /** Calls and Logs rows take their two-line form. */
  stacked: boolean
  /** Where rows span runs, each names its own. */
  showActionChip: boolean
  /** A call's or a log line's alone: no other item opens. */
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
}

/** One item of the pane's list. */
export function PaneRow({
  item,
  stacked,
  showActionChip,
  expanded,
  onExpandedChange,
}: PaneRowProps): ReactElement {
  switch (item.kind) {
    case 'reason':
      return (
        // A bare text in a list item is inline on web, where padding insets its first line alone.
        <View className="px-row-x-sm pt-3">
          <Text size="sm" variant="secondary" selectable className="italic">
            {item.text}
          </Text>
        </View>
      )
    case 'timeline':
      return (
        <View className="gap-2 border-b border-border px-row-x-sm py-3">
          <SectionHeading>{t('diagnostics:turns.sections.timeline')}</SectionHeading>
          <PhaseGantt runs={item.runs} grouped={item.grouped} />
        </View>
      )
    case 'heading':
      return (
        <View className="gap-1 px-row-x-sm pb-1 pt-4">
          <SectionHeading>
            {t(`diagnostics:turns.sections.${item.section}`, { count: item.count })}
          </SectionHeading>
          {item.mayBeMissing ? (
            <Text size="xs" variant="muted" className="italic">
              {t('diagnostics:turns.sections.mayBeMissing')}
            </Text>
          ) : null}
        </View>
      )
    case 'empty':
      return (
        <View className="border-b border-border px-row-x-sm pb-3 pt-row-y-sm">
          <Text size="sm" variant="muted">
            {t(`diagnostics:turns.sections.${EMPTY_LINE[item.section]}`)}
          </Text>
        </View>
      )
    case 'call':
      return (
        <CallLogRow
          call={item.call}
          expanded={expanded}
          onExpandedChange={onExpandedChange}
          showActionChip={showActionChip}
          stacked={stacked}
          {...sourceAction('calls', item.call)}
        />
      )
    case 'log':
      return (
        <LogRow
          entry={item.entry}
          expanded={expanded}
          onExpandedChange={onExpandedChange}
          showActionChip={showActionChip}
          stacked={stacked}
          {...sourceAction('logs', item.entry)}
        />
      )
  }
}
