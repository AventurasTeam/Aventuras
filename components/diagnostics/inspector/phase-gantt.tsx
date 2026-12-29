import type { ReactElement, ReactNode } from 'react'
import { ScrollView, View, type ViewStyle } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text, TextClassContext } from '@/components/ui/text'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import type { TurnCapture } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { formatDuration, shortActionId } from '../format'
import { PulseDot } from '../pulse-dot'
import { layoutGantt, type GanttBar, type GanttGroup, type GanttRow } from './gantt-layout'
import { runKindLabel } from './run-labels'
import { useNow } from './use-now'

type GanttProps = { runs: readonly TurnCapture[]; grouped: boolean }

const MIN_BAR_PX = 4
const LABEL_PX = 112
const DURATION_PX = 56
const GAPS_PX = 16
// The gantt is then 334 px at least, and a 360 px phone gives it 336 at the widest density. In less
// room it scrolls, and its durations start out cut.
const MIN_TRACK_PX = 150

const LABEL_COLUMN: ViewStyle = { width: LABEL_PX }
const DURATION_COLUMN: ViewStyle = { width: DURATION_PX }
const SCROLL_CONTENT: ViewStyle = {
  flexGrow: 1,
  minWidth: LABEL_PX + MIN_TRACK_PX + DURATION_PX + GAPS_PX,
}

const BAR_CLASS: Readonly<Record<GanttBar['state'], string>> = {
  done: 'bg-info-mark',
  truncated: 'bg-info-mark',
  open: 'bg-fg-muted',
  failed: 'bg-danger-mark',
}

function barLabel(phase: string, bar: GanttBar): string {
  const duration = formatDuration(bar.durationMs)
  switch (bar.state) {
    case 'open':
      return t('diagnostics:turns.gantt.barRunning', { phase, duration })
    case 'failed':
      return t('diagnostics:turns.gantt.barFailed', { phase, duration })
    case 'done':
    case 'truncated':
      return t('diagnostics:turns.gantt.bar', { phase, duration })
  }
}

function barStyle({ start, end }: GanttBar): ViewStyle {
  return {
    left: `${start * 100}%`,
    width: `${(end - start) * 100}%`,
    minWidth: MIN_BAR_PX,
  }
}

function Bar({ phase, bar }: { phase: string; bar: GanttBar }): ReactElement {
  const label = barLabel(phase, bar)
  return (
    <View
      testID="gantt-bar"
      accessible
      role="img"
      accessibilityLabel={label}
      style={barStyle(bar)}
      className={cn('absolute inset-y-0 rounded-sm', BAR_CLASS[bar.state])}
    >
      {bar.state === 'open' ? (
        <View aria-hidden className="absolute inset-y-0 -right-[4px] justify-center">
          {/* The dot's primary form: its muted one doesn't show on a muted bar. */}
          <TextClassContext.Provider value="text-fg-primary">
            <PulseDot size="sm" accessibilityLabel={label} />
          </TextClassContext.Provider>
        </View>
      ) : null}
    </View>
  )
}

/** A phase's name, its track and its durations, in columns that line up from row to row. */
function GanttColumns({
  label,
  duration,
  children,
}: {
  label?: ReactNode
  duration?: ReactNode
  children: ReactNode
}): ReactElement {
  return (
    <View className="flex-row items-center gap-2">
      <View style={LABEL_COLUMN}>{label}</View>
      <View className="min-w-0 flex-1">{children}</View>
      <View style={DURATION_COLUMN} className="items-end">
        {duration}
      </View>
    </View>
  )
}

function PhaseRow({ row }: { row: GanttRow }): ReactElement {
  return (
    <GanttColumns
      label={
        // The bar says both, so a screen reader hears each once.
        <Text aria-hidden size="xs" variant="secondary" numberOfLines={3} className="font-mono">
          {row.phase}
        </Text>
      }
      duration={row.bars.map((bar) => (
        <Text aria-hidden key={bar.key} size="xs" variant="muted" className="font-mono">
          {`${formatDuration(bar.durationMs)}${LABEL_SLACK}`}
        </Text>
      ))}
    >
      {/* Holds a least-width bar plus the dot's overhang inside the track: in px, like both. */}
      <View className="h-3.5 rounded-sm bg-bg-sunken pr-[8px]">
        <View className="flex-1">
          {row.bars.map((bar) => (
            <Bar key={bar.key} phase={row.phase} bar={bar} />
          ))}
        </View>
      </View>
    </GanttColumns>
  )
}

function RunGroup({ group, grouped }: { group: GanttGroup; grouped: boolean }): ReactElement {
  return (
    <View className="gap-1">
      {grouped ? (
        <Text size="xs" variant="muted" className="font-mono">
          {`${runKindLabel(group.kind)} · ${shortActionId(group.actionId)}`}
        </Text>
      ) : null}
      {group.rows.length === 0 ? (
        <Text size="xs" variant="muted">
          {t('diagnostics:turns.gantt.none')}
        </Text>
      ) : (
        group.rows.map((row) => <PhaseRow key={row.phase} row={row} />)
      )}
    </View>
  )
}

function AxisLabel({ ms }: { ms: number }): ReactElement {
  return (
    <Text size="xs" variant="muted" className="font-mono">
      {`${formatDuration(ms)}${LABEL_SLACK}`}
    </Text>
  )
}

function Axis({ axisMs }: { axisMs: number }): ReactElement {
  return (
    <GanttColumns>
      <View className="flex-row justify-between border-b border-border pb-1">
        <AxisLabel ms={0} />
        <AxisLabel ms={axisMs / 2} />
        <AxisLabel ms={axisMs} />
      </View>
    </GanttColumns>
  )
}

/** The runs' phases on one axis, as of `now`. Too narrow for its track, it scrolls by itself. */
export function PhaseGanttView({ runs, grouped, now }: GanttProps & { now: number }): ReactElement {
  const { axisMs, groups } = layoutGantt(runs, now)
  const runGroups = groups.map((group) => (
    <RunGroup key={group.actionId} group={group} grouped={grouped} />
  ))
  if (groups.every((group) => group.rows.length === 0)) {
    return <View className="gap-2">{runGroups}</View>
  }
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={SCROLL_CONTENT}
    >
      <View className="min-w-0 flex-1 gap-2">
        <Axis axisMs={axisMs} />
        {runGroups}
      </View>
    </ScrollView>
  )
}

/** The live gantt, and the pane's one reader of the clock. A covered hub's stands still. */
export function PhaseGantt({ runs, grouped }: GanttProps): ReactElement {
  const routeFocused = useIsRouteFocused()
  const inFlight = runs.some((run) => run.endedAt === undefined)
  const now = useNow(inFlight && routeFocused)
  return <PhaseGanttView runs={runs} grouped={grouped} now={now} />
}
