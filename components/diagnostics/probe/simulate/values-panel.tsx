import { Undo2 } from 'lucide-react-native'
import { useRef, type ReactElement } from 'react'
import { Platform, View, type TextInput, type ViewStyle } from 'react-native'

import { NumberInput } from '@/components/compounds/number-input'
import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { IconAction } from '@/components/ui/icon-action'
import { ContextScrollView } from '@/components/ui/scroll-component'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { useTier } from '@/hooks/use-tier'
import type { ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { RetrievalType } from '@/lib/retrieval'
import type { ProbeSimulation } from '@/lib/stores'
import { cn } from '@/lib/utils'

import {
  capturedValue,
  leavesFor,
  shownValue,
  type LeafGroup,
  type LeafProblem,
  type LeafSpec,
  type PanelLeaf,
} from './simulate-edit'
import { typeLabel } from '../sections/type-label'

export type ValuesPanelProps = {
  mode: ProbeCapturePayload['capture_mode']
  /** The captured values. */
  params: ProbeCapturePayload['params']
  draft: ProbeSimulation['draft']
  problems: Partial<Record<PanelLeaf, LeafProblem>>
  /** The story's five, when they differ from the captured ones and can be read; else null. */
  currentBudgets: Readonly<Record<RetrievalType, number>> | null
  /** Whether the light capture's line names `Deep`. */
  deepOffered: boolean
  onSet: (leaf: PanelLeaf, value: number | null) => void
  onRestore: (leaf: PanelLeaf) => void
  onUseCurrentBudgets: () => void
}

// A style, not a class: NativeWind never registered gorhom's scroll view, the Sheet's.
const FILL: ViewStyle = { flex: 1 }

const BUDGET = 'retrievalBudgets.'
const isBudget = (leaf: PanelLeaf): leaf is Extract<PanelLeaf, `retrievalBudgets.${string}`> =>
  leaf.startsWith(BUDGET)

function leafLabel(leaf: PanelLeaf): string {
  if (isBudget(leaf)) return typeLabel(leaf.slice(BUDGET.length) as RetrievalType)
  return t(`diagnostics:probe.simulate.panel.labels.${leaf}`)
}

const groupLabel = (group: LeafGroup): string =>
  t(`diagnostics:probe.simulate.panel.groups.${group}`)

/** With the budgets' unit, which their inputs' names leave out. */
const groupHeading = (group: LeafGroup): string =>
  group === 'budgets' ? t('diagnostics:probe.simulate.panel.budgetsHeading') : groupLabel(group)

function rangeOf({ integer, min, max }: LeafSpec): string {
  if (integer) return t('diagnostics:probe.simulate.bounds.wholeNumber')
  // The smallest step above 0: its digits would say nothing.
  if (min === Number.EPSILON) return t('diagnostics:probe.simulate.bounds.aboveZero', { max })
  return t('diagnostics:probe.simulate.bounds.between', { min, max })
}

/** The mode's leaves by group, both in panel order. */
function groupsOf(mode: ValuesPanelProps['mode']): [LeafGroup, LeafSpec[]][] {
  const groups = new Map<LeafGroup, LeafSpec[]>()
  for (const spec of leavesFor(mode)) {
    groups.set(spec.group, [...(groups.get(spec.group) ?? []), spec])
  }
  return [...groups]
}

function ProblemLine({ children }: { children: string }): ReactElement {
  return (
    <Text size="xs" className="text-danger">
      {children}
    </Text>
  )
}

type ValueRowProps = {
  spec: LeafSpec
  value: number | null
  captured: number | null
  edited: boolean
  problem: LeafProblem | undefined
} & Pick<ValuesPanelProps, 'onSet' | 'onRestore'>

/** Not `FormRow`, which stacks the label over the input at this width. */
function ValueRow({
  spec,
  value,
  captured,
  edited,
  problem,
  onSet,
  onRestore,
}: ValueRowProps): ReactElement {
  const { leaf, group, integer } = spec
  const phone = useTier() === 'phone'
  const field = useRef<TextInput>(null)
  const label = leafLabel(leaf)
  const name = t('diagnostics:probe.simulate.panel.inputName', { group: groupLabel(group), label })
  const restore = () => {
    // The button goes with its press, and on web its focus would fall to the page. On native a
    // focused field raises the keyboard.
    if (Platform.OS === 'web') field.current?.focus()
    onRestore(leaf)
  }
  return (
    <View className="gap-1">
      <View className="relative -mx-2 flex-row items-center py-1 pl-2">
        {edited ? (
          <View
            aria-hidden
            style={POINTER_EVENTS_NONE}
            className="absolute inset-0 rounded-sm bg-warning opacity-[.12]"
          />
        ) : null}
        <Text size="sm" className="min-w-0 flex-1">
          {label}
        </Text>
        <NumberInput
          ref={field}
          testID={`probe-value-${leaf}`}
          label={name}
          value={value}
          integer={integer}
          invalid={problem !== undefined}
          onChange={(next) => onSet(leaf, next)}
          // touch.md → Touch-target floor: a compact field is 40 px.
          className={cn('ml-2 w-20 shrink-0', phone && 'min-h-touch')}
        />
        {/* Always there, so the input stays put as `↶` comes. The row's height: Android cuts a hit
            slop off at its parent's edge. */}
        <View className="w-9 shrink-0 items-center justify-center self-stretch">
          {edited ? (
            <IconAction
              icon={Undo2}
              label={
                captured === null
                  ? t('diagnostics:probe.simulate.panel.restoreMissing', { name })
                  : t('diagnostics:probe.simulate.panel.restore', { value: String(captured), name })
              }
              onPress={restore}
            />
          ) : null}
        </View>
      </View>
      {/* Outside the tint, on which danger text falls under 4.5:1. */}
      {problem !== undefined && problem !== 'zero-weights' ? (
        <ProblemLine>{rangeOf(spec)}</ProblemLine>
      ) : null}
    </View>
  )
}

/**
 * What a simulation runs under, each value on the captured one until it is edited. It scrolls
 * itself, and takes all it shows as props: on phone it is in a Sheet's portal, past the
 * navigation context.
 */
export function ValuesPanel({
  mode,
  params,
  draft,
  problems,
  currentBudgets,
  deepOffered,
  onSet,
  onRestore,
  onUseCurrentBudgets,
}: ValuesPanelProps): ReactElement {
  const phone = useTier() === 'phone'
  const needsDeep = t('diagnostics:probe.simulate.panel.needsDeep')
  return (
    <ContextScrollView keyboardShouldPersistTaps="handled" style={FILL}>
      <View className="gap-4 px-3 py-3">
        <Text size="sm" variant="secondary">
          {t('diagnostics:probe.simulate.panel.advice')}
        </Text>
        {currentBudgets === null ? null : (
          <Button
            variant="secondary"
            size="sm"
            onPress={onUseCurrentBudgets}
            className={cn('self-start', phone && 'min-h-touch')}
          >
            <Text>
              {`${t('diagnostics:probe.simulate.panel.useCurrentBudgets')}${LABEL_SLACK}`}
            </Text>
          </Button>
        )}
        {groupsOf(mode).map(([group, specs]) => (
          <View key={group} className="gap-1">
            <Heading level={3} size="xs" variant="muted" className="uppercase tracking-wide">
              {groupHeading(group)}
            </Heading>
            {specs.map((spec) => (
              <ValueRow
                key={spec.leaf}
                spec={spec}
                value={shownValue(params, draft, spec.leaf)}
                captured={capturedValue(params, spec.leaf)}
                edited={spec.leaf in draft}
                problem={problems[spec.leaf]}
                onSet={onSet}
                onRestore={onRestore}
              />
            ))}
            {/* One fault of several inputs, said once. */}
            {specs.some(({ leaf }) => problems[leaf] === 'zero-weights') ? (
              <ProblemLine>{t('diagnostics:probe.simulate.bounds.zeroWeights')}</ProblemLine>
            ) : null}
          </View>
        ))}
        {mode === 'light' ? (
          <Text size="sm" variant="secondary">
            {deepOffered
              ? `${needsDeep} ${t('diagnostics:probe.simulate.panel.tickDeep')}`
              : needsDeep}
          </Text>
        ) : null}
      </View>
    </ContextScrollView>
  )
}
