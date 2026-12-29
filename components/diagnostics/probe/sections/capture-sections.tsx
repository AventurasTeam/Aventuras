import { useId, useMemo, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { Platform, View, type ViewStyle } from 'react-native'

import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import type { ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { StoredCapture } from '@/lib/probe'
import type { RetrievalType } from '@/lib/retrieval'
import type { ProbeView } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { CappedNotice } from './capped-notice'
import { FailedNotice } from './failed-notice'
import { QueriesSection } from './queries-section'
import { rankedTypes } from './ranked'
import { sectionTabElementId, SectionStrip } from './section-strip'
import type { SeatsOf } from './selected-model'
import { SelectedSection } from './selected-section'
import { TypeSection } from './type-section'
import { ProbeNotice } from '../probe-notice'
import { sectionMarks, type Exactness, type TypeExactness } from '../simulate/exactness'
import type { SimulatedOutcome } from '../simulate/outcome'
import { rowChanges } from '../simulate/row-change'
import { simulateRowFilters, type EmptyChanges } from '../simulate/row-filters'

export const PANEL_WIDTH = 288

export type SectionsSimulation = {
  /** Null: no result to compare. Every section draws the captured rows, unmarked. */
  outcome: SimulatedOutcome | null
  /** `ALL_EXACT` while `outcome` is null. */
  exactness: Exactness
  /** False until an edit has been applied: picks the empty table's wording, with `badValue`. */
  edited: boolean
  /** The draft holds a value that can't be used, so `outcome` isn't its result. */
  badValue: boolean
  /** The values panel, on desktop and tablet. Absent on phone. */
  panel?: ReactNode
}

type CaptureSectionsProps = {
  capture: StoredCapture
  view: ProbeView
  onViewChange: (view: ProbeView) => void
  simulation?: SectionsSimulation
}

const PANEL_COLUMN: ViewStyle = { width: PANEL_WIDTH }

type TypeProps = ComponentProps<typeof TypeSection>
type Compared = Pick<TypeProps, 'data'> & { compare: NonNullable<TypeProps['compare']> }

// No row is marked, and the table keeps simulate's heights and widths, so a first result moves
// nothing.
const UNCOMPARED: Compared = { compare: { change: () => null } }

function comparedWith(
  payload: ProbeCapturePayload,
  type: RetrievalType,
  outcome: SimulatedOutcome | null,
): Compared {
  if (outcome === null) return UNCOMPARED
  const under = outcome.result.types[type]
  if (under.status === 'refused') return UNCOMPARED
  const { ranker } = outcome
  const change = rowChanges(under.rows, {
    captured: payload.params.ranker.minScoreThreshold,
    simulated: ranker.minScoreThreshold,
  })
  return { data: { rows: under.rows, funnel: under.funnel, ranker }, compare: { change } }
}

function emptyChanges(
  type: RetrievalType,
  outcome: SimulatedOutcome | null,
  { edited, badValue }: Pick<SectionsSimulation, 'edited' | 'badValue'>,
): EmptyChanges {
  if (outcome === null || !edited) return { kind: badValue ? 'bad-value' : 'no-edit' }
  const under = outcome.result.types[type]
  return under.status === 'simulated' && !under.faithful
    ? { kind: 'approximate', reason: under.reason }
    : { kind: 'no-change' }
}

function seatsOf({ result }: SimulatedOutcome, type: RetrievalType): SeatsOf {
  const under = result.types[type]
  return under.status === 'refused' ? 'refused' : under
}

// Every type by name: one left out would show its captured seats as the result.
const seatsUnder = (outcome: SimulatedOutcome): Record<RetrievalType, SeatsOf> => ({
  entities: seatsOf(outcome, 'entities'),
  lore: seatsOf(outcome, 'lore'),
  happenings: seatsOf(outcome, 'happenings'),
  threads: seatsOf(outcome, 'threads'),
  chapters: seatsOf(outcome, 'chapters'),
})

function InexactNotice({
  exact: { kind, sentence },
}: {
  exact: Exclude<TypeExactness, { kind: 'exact' }>
}): ReactElement {
  return (
    <ProbeNotice tone={kind === 'refused' ? 'danger' : 'warning'}>
      <Text>
        <Text className="font-semibold">{t(`diagnostics:probe.simulate.lead.${kind}`)}</Text>{' '}
        {sentence}
      </Text>
    </ProbeNotice>
  )
}

/** A failed capture never simulates, so the two notices never meet. */
function noticeOver(
  payload: ProbeCapturePayload,
  type: RetrievalType,
  exact: TypeExactness | undefined,
): ReactElement | undefined {
  if (payload.failure_reason !== null) {
    return <FailedNotice payload={payload} capped={rankedTypes(payload).has(type)} />
  }
  if (exact?.kind !== 'approximate') return undefined
  return (
    <CappedNotice>
      <InexactNotice exact={exact} />
    </CappedNotice>
  )
}

function OpenType({
  type,
  capture,
  view,
  onViewChange,
  simulation,
}: CaptureSectionsProps & { type: RetrievalType }): ReactElement {
  const { payload } = capture
  const simulating = simulation !== undefined
  const outcome = simulation?.outcome ?? null
  const edited = simulation?.edited ?? false
  const badValue = simulation?.badValue ?? false
  // On the outcome alone: the panel is a new node at each keystroke, and a new `compare` redraws
  // every row.
  const compared = useMemo(
    () => (simulating ? comparedWith(payload, type, outcome) : undefined),
    [simulating, payload, type, outcome],
  )
  const filterOptions = useMemo(
    () =>
      compared === undefined
        ? undefined
        : simulateRowFilters(
            compared.compare.change,
            emptyChanges(type, outcome, { edited, badValue }),
          ),
    [compared, type, outcome, edited, badValue],
  )
  const exact = simulation?.exactness[type]
  return (
    <TypeSection
      capture={capture}
      type={type}
      view={view}
      onViewChange={onViewChange}
      filterOptions={filterOptions}
      data={compared?.data}
      compare={compared?.compare}
      refused={exact?.kind === 'refused' ? <InexactNotice exact={exact} /> : undefined}
      notice={noticeOver(payload, type, exact)}
    />
  )
}

function OpenSection({
  capture,
  view,
  onViewChange,
  simulation,
}: CaptureSectionsProps): ReactElement {
  const { payload } = capture
  const { section } = view
  // None at all for a good capture: a section may leave room around a notice that draws nothing.
  const failed = payload.failure_reason !== null
  if (section === 'selected') {
    const outcome = simulation?.outcome ?? null
    return (
      <SelectedSection
        payload={payload}
        view={view}
        onViewChange={onViewChange}
        seats={outcome === null ? undefined : seatsUnder(outcome)}
        edited={simulation?.edited}
        notice={failed ? <FailedNotice payload={payload} /> : undefined}
      />
    )
  }
  if (section === 'queries') {
    return (
      <QueriesSection
        payload={payload}
        view={view}
        onViewChange={onViewChange}
        notice={failed ? <FailedNotice payload={payload} /> : undefined}
      />
    )
  }
  return (
    <OpenType
      type={section}
      capture={capture}
      view={view}
      onViewChange={onViewChange}
      simulation={simulation}
    />
  )
}

/**
 * An open capture's seven sections, in the box of bounded height the host gives them (C9). The box
 * never scrolls: a table scrolls its rows, `Selected` and `Queries` scroll whole. Controlled: each
 * change is a whole new view, and `expanded` keeps the keys no section knows. Under `simulation`
 * they draw its result, with its panel beside whichever section is open.
 */
export function CaptureSections({
  capture,
  view,
  onViewChange,
  simulation,
}: CaptureSectionsProps): ReactElement {
  const tier = useTier()
  // Per mount: two hubs can be on the stack.
  const panelId = useId()
  // Not `TabsContent`, whose `Tabs` root would have to come and go with the tier, remounting the
  // body.
  const tabPanel =
    Platform.OS === 'web' && tier === 'desktop'
      ? ({
          role: 'tabpanel',
          id: panelId,
          'aria-labelledby': sectionTabElementId(panelId, view.section),
        } as const)
      : undefined
  return (
    <View className="min-h-0 flex-1">
      {/* The Select form is a bordered box: a gap keeps it off the line above. */}
      <View className={cn('px-3', tier !== 'desktop' && 'py-2')}>
        <SectionStrip
          value={view.section}
          onValueChange={(section) => onViewChange({ ...view, section })}
          marks={simulation === undefined ? undefined : sectionMarks(simulation.exactness)}
          panelId={panelId}
        />
      </View>
      {/* There in inspect too: added with the panel, it would remount the section. */}
      <View className="min-h-0 flex-1 flex-row">
        <View
          testID="capture-section-body"
          className="min-w-0 flex-1 overflow-hidden"
          {...tabPanel}
        >
          {/* Keyed, so another type's table starts at its own origin. */}
          <OpenSection
            key={view.section}
            capture={capture}
            view={view}
            onViewChange={onViewChange}
            simulation={simulation}
          />
        </View>
        {simulation?.panel === undefined ? null : (
          // A bounded box, not a scroller: the panel brings its own, as on phone it must.
          <View
            testID="capture-values-column"
            className="min-h-0 shrink-0 overflow-hidden border-l border-border"
            style={PANEL_COLUMN}
          >
            {simulation.panel}
          </View>
        )}
      </View>
    </View>
  )
}
