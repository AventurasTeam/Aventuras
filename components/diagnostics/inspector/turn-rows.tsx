import { ArrowRight, ChevronDown, ChevronRight } from 'lucide-react-native'
import type { ReactElement, ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Icon } from '@/components/ui/icon'
import { IconAction } from '@/components/ui/icon-action'
import { Text, TextClassContext } from '@/components/ui/text'
import { POINTER_EVENTS_BOX_NONE } from '@/constants/styles'
import { useTier } from '@/hooks/use-tier'
import type { TurnCapture } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { formatClock, shortActionId } from '../format'
import { TIME_CLASS } from '../row-disclosure'
import { RowText } from '../row-text'
import type { Turn } from './group-turns'
import { OutcomeDot } from './outcome-dot'
import { pressTurns } from './press-turns'
import { runDuration, runKindLabel, runSummary, turnLabel, type RunText } from './run-labels'
import { pushRun, pushTurn, selectRun, selectTurn, setTurnExpanded } from './turns-slot'
import type { BoundariesRead } from './use-turn-boundaries'

const TURN_ROW_TEST_ID = 'diagnostics-turn-row'
const RUN_ROW_TEST_ID = 'diagnostics-run-row'

// An inset ring: the list a row sits in clips an outside one.
const PRESS_CLASS = cn(
  'min-w-0 flex-1 flex-row items-center py-row-y-sm active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
  }),
)
// In px: a rem is 14 on native, where the chevron's icon action keeps its px.
const CHEVRON_INSET_CLASS = 'left-[8px]'
const PAST_CHEVRON_CLASS = 'pl-[40px]'
const RUN_INDENT_CLASS = 'pl-[24px]'
// One width each, so the summaries start in line; the kind holds `chapter close` on one line.
const KIND_CLASS = 'w-[88px] shrink-0'
const DURATION_CLASS = 'min-w-[44px] shrink-0 text-right font-mono font-normal'
const SUMMARY_CLASS = 'min-w-0 flex-1'
// Four dots to a line at least: a long label is cut before they stack.
const DOTS_CLASS = 'min-w-[44px] flex-1 flex-row flex-wrap justify-end gap-1'

function TreeRow({
  testID,
  selected,
  children,
}: {
  testID: string
  selected: boolean
  children: ReactNode
}): ReactElement {
  return (
    <View
      testID={testID}
      className={cn('flex-row border-b border-border', selected && 'bg-bg-sunken')}
    >
      {/* color.md → Contrast targets: secondary isn't a text colour on the sunken surface. */}
      <TextClassContext.Provider value={selected ? 'text-fg-primary' : undefined}>
        {children}
      </TextClassContext.Provider>
    </View>
  )
}

function RowPress({
  selected,
  expanded,
  onPress,
  className,
  children,
}: {
  selected: boolean
  /** Only where the press itself opens and shuts the turn. */
  expanded?: boolean
  onPress: () => void
  className: string
  children: ReactNode
}): ReactElement {
  const phone = useTier() === 'phone'
  return (
    <Pressable
      role="button"
      accessibilityRole="button"
      aria-expanded={expanded}
      onPress={onPress}
      className={cn(PRESS_CLASS, phone && 'min-h-touch', className)}
    >
      {selected ? (
        // Says so in the press's name: a button takes no `aria-selected`, so web wouldn't read one.
        <View
          collapsable={false}
          role="img"
          accessibilityLabel={t('diagnostics:turns.tree.selected')}
          className="absolute bottom-0 left-0 top-0 w-[3px] bg-accent"
        />
      ) : null}
      {children}
    </Pressable>
  )
}

/** A turn: who it is, and its runs' outcomes in order. It has no outcome of its own. */
export function TurnRow({
  turn,
  expanded,
  selected,
  read,
}: {
  turn: Turn
  expanded: boolean
  selected: boolean
  read: BoundariesRead | null
}): ReactElement {
  const phone = useTier() === 'phone'
  const label = turnLabel(turn, read)
  const runCount = t('diagnostics:turns.labels.runCount', { count: turn.runs.length })
  const caret = expanded ? ChevronDown : ChevronRight
  const toggle = () => pressTurns((slot) => setTurnExpanded(slot, turn, !expanded))
  const select = () => pressTurns((slot) => selectTurn(slot, turn.key))
  return (
    <TreeRow testID={TURN_ROW_TEST_ID} selected={selected}>
      <RowPress
        // Keyed by form: Android would announce the select one as expanded or collapsed still
        // (lessons-learned/android-keeps-a-dropped-label.md).
        key={phone ? 'toggle' : 'select'}
        selected={selected}
        expanded={phone ? expanded : undefined}
        onPress={phone ? toggle : select}
        className={cn('gap-2 pr-row-x-sm', phone ? 'pl-row-x-sm' : PAST_CHEVRON_CLASS)}
      >
        {phone ? (
          <Icon as={caret} size="sm" className={cn('shrink-0', !selected && 'text-fg-muted')} />
        ) : null}
        <Text
          size="sm"
          variant={label.state === 'entry' ? 'default' : 'muted'}
          numberOfLines={1}
          // Cut at its start where it can't fit: the number is what names the turn.
          ellipsizeMode="head"
          className="shrink font-medium"
        >
          {`${label.text}${LABEL_SLACK}`}
        </Text>
        <RowText aria-hidden variant="muted">
          ·
        </RowText>
        <RowText variant="muted" className={TIME_CLASS}>
          {formatClock(turn.runs[0].startedAt)}
        </RowText>
        <View className={DOTS_CLASS}>
          {turn.runs.map((run) => (
            <OutcomeDot key={run.actionId} run={run} />
          ))}
        </View>
        <RowText variant="muted" className="shrink-0">
          {`${runCount}${LABEL_SLACK}`}
        </RowText>
      </RowPress>
      {phone ? (
        <View className="shrink-0 justify-center pr-row-x-sm">
          <IconAction
            icon={ArrowRight}
            size="sm"
            label={t('diagnostics:turns.tree.openTurn')}
            onPress={() => pressTurns((slot) => pushTurn(slot, turn.key))}
          />
        </View>
      ) : (
        // Over the press as its sibling: a button inside a button can't be reached.
        <View
          className={cn('absolute bottom-0 top-0 justify-center', CHEVRON_INSET_CLASS)}
          style={POINTER_EVENTS_BOX_NONE}
        >
          <IconAction
            icon={caret}
            size="sm"
            label={t(
              expanded ? 'diagnostics:turns.tree.collapse' : 'diagnostics:turns.tree.expand',
            )}
            onPress={toggle}
          />
        </View>
      )}
    </TreeRow>
  )
}

function RunSummary({ summary }: { summary: RunText }): ReactElement {
  switch (summary.kind) {
    case 'none':
      return <View className={SUMMARY_CLASS} />
    case 'text':
      return (
        <RowText variant="secondary" numberOfLines={1} className={SUMMARY_CLASS}>
          {summary.text}
        </RowText>
      )
    case 'entry':
      return (
        <RowText
          variant={summary.label.state === 'entry' ? 'secondary' : 'muted'}
          numberOfLines={1}
          accessibilityLabel={summary.label.text}
          className={SUMMARY_CLASS}
        >
          {`→ ${summary.label.text}`}
        </RowText>
      )
    case 'reason':
      return (
        <RowText variant="muted" numberOfLines={1} className={cn(SUMMARY_CLASS, 'italic')}>
          {summary.text}
        </RowText>
      )
  }
}

/** One run under its turn's header. */
export function RunRow({
  run,
  selected,
  read,
}: {
  run: TurnCapture
  selected: boolean
  read: BoundariesRead | null
}): ReactElement {
  const phone = useTier() === 'phone'
  const select = phone ? pushRun : selectRun
  const summary = runSummary(run, read)
  return (
    <TreeRow testID={RUN_ROW_TEST_ID} selected={selected}>
      <RowPress
        selected={selected}
        onPress={() => pressTurns((slot) => select(slot, run.actionId))}
        className={cn('gap-1.5 pr-row-x-sm', RUN_INDENT_CLASS)}
      >
        <OutcomeDot run={run} />
        <Text size="xs" className={KIND_CLASS}>
          {runKindLabel(run.kind)}
        </Text>
        <RowText
          variant="secondary"
          // The placeholder of a run in flight, whose dot already says so.
          aria-hidden={run.endedAt === undefined ? true : undefined}
          className={DURATION_CLASS}
        >
          {runDuration(run)}
        </RowText>
        {/* Keyed: Android would go on speaking the last kind's label
            (lessons-learned/android-keeps-a-dropped-label.md). */}
        <RunSummary key={summary.kind} summary={summary} />
        <RowText
          variant="muted"
          accessibilityLabel={run.actionId}
          className="shrink-0 font-mono font-normal"
        >
          {`${shortActionId(run.actionId)}${LABEL_SLACK}`}
        </RowText>
      </RowPress>
    </TreeRow>
  )
}
