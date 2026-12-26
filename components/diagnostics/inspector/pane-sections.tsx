import { ArrowUpRight } from 'lucide-react-native'
import type { ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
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
import { DeltaLogHubRow } from '../delta-log/delta-log-hub-row'
import type { DeltaRowView } from '../delta-log/use-delta-row-views'
import { LogRow } from '../logs/log-row'
import type { RowActionProps } from '../row-disclosure'

const EMPTY_LINE = {
  calls: 'noCalls',
  logs: 'noLogs',
  deltas: 'noDeltas',
} as const satisfies Record<PaneSection, string>
// A run's writes are never evicted: only the capture that names them is.
const CAVEAT = {
  calls: 'mayBeMissing',
  logs: 'mayBeMissing',
  deltas: 'deltasMayBeMissing',
} as const satisfies Record<PaneSection, string>

function headingText({ section, count }: Extract<PaneItem, { kind: 'heading' }>): string {
  // Only the Deltas rows are read, so only their count can be unknown.
  return count === null
    ? t('diagnostics:turns.sections.deltasUncounted')
    : t(`diagnostics:turns.sections.${section}`, { count })
}

function SectionHeading({ children }: { children: string }): ReactElement {
  return (
    <Heading level={3} size="xs" variant="muted" className="uppercase tracking-wide">
      {children}
    </Heading>
  )
}

/** Stands for a section's rows, and ends it in a rule as they do. */
function SectionLine({ children }: { children: string }): ReactElement {
  return (
    <View className="border-b border-border px-row-x-sm pb-3 pt-row-y-sm">
      <Text size="xs" variant="muted" className="italic">
        {children}
      </Text>
    </View>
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

/** One write, with its way to the Delta log on the row and in its viewer's header. */
function PaneDeltaRow({
  view,
  expanded,
  onExpandedChange,
  showActionChip,
}: {
  view: DeltaRowView
  /** Its Raw JSON viewer, a Sheet at every tier, is open. */
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  showActionChip: boolean
}): ReactElement {
  const { actionId, branchId, id } = view.delta
  const open = () =>
    void diagnosticsHubStore.arrive(
      { tab: 'deltas', actionId, focusBranchId: branchId, focusDeltaId: id },
      db,
    )
  return (
    <DeltaLogHubRow
      view={view}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      showActionChip={showActionChip}
      trailingAction={
        <IconAction icon={ArrowUpRight} label={t('diagnostics:turns.open.deltas')} onPress={open} />
      }
      sheetAction={{
        label: `${t('diagnostics:turns.open.deltasShort')}${LABEL_SLACK}`,
        onPress: open,
      }}
    />
  )
}

export type PaneRowProps = {
  item: PaneItem
  /** Calls and Logs rows take their two-line form. */
  stacked: boolean
  /** Where rows span runs, each names its own. */
  showActionChip: boolean
  /** A call's, a log line's or a delta's alone: no other item opens. */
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
          <SectionHeading>{headingText(item)}</SectionHeading>
          {item.mayBeMissing ? (
            <Text size="xs" variant="muted" className="italic">
              {t(`diagnostics:turns.sections.${CAVEAT[item.section]}`)}
            </Text>
          ) : null}
        </View>
      )
    case 'empty':
      return (
        <SectionLine>{t(`diagnostics:turns.sections.${EMPTY_LINE[item.section]}`)}</SectionLine>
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
    case 'note':
      return (
        <SectionLine>
          {item.note === 'loading'
            ? t('diagnostics:turns.sections.deltasLoading')
            : t('diagnostics:turns.sections.deltasFailed')}
        </SectionLine>
      )
    case 'delta':
      return (
        <PaneDeltaRow
          view={item.view}
          expanded={expanded}
          onExpandedChange={onExpandedChange}
          showActionChip={showActionChip}
        />
      )
  }
}
