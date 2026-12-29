import { useMemo, useState, type ReactElement } from 'react'
import { View } from 'react-native'

import { useTier } from '@/hooks/use-tier'
import type { ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import { DEEP_CAPTURE_OFFERED, type StoredCapture } from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'
import {
  diagnosticsHubStore,
  withSimulation,
  type ProbeOpenCapture,
  type ProbeSimulation,
  type ProbeView,
} from '@/lib/stores'

import { DiffLine, type DiffLineProps } from './diff-line'
import { ALL_EXACT, exactnessOf } from './exactness'
import type { SimulationOutcome } from './outcome'
import { diffCounts, inexactTypes } from './row-change'
import { draftProblems, withBudgetsFilled, withLeafRestored, withLeafSet } from './simulate-edit'
import type { ShownSimulation } from './use-simulation'
import { ValuesPanel } from './values-panel'
import { ValuesSheet } from './values-sheet'
import { ProbeNotice } from '../probe-notice'
import { CaptureSections } from '../sections'
import { typeLabel } from '../sections/type-label'
import { UnreadableCapture } from '../unreadable-capture'
import { useStorySettings } from '../use-story-settings'

type RefusedField = Extract<SimulationOutcome, { kind: 'refused' }>['field']

const BUDGET_PATH = 'retrievalBudgets.'
const isBudget = (leaf: string): leaf is RefusedField => leaf.startsWith(BUDGET_PATH)
const typeOfBudget = (field: RefusedField): RetrievalType =>
  field.slice(BUDGET_PATH.length) as RetrievalType

/**
 * The refusal notice's budget: the first unusable as captured and still unmended. Else null where
 * another bad value holds the result back, and undefined to leave the named one standing.
 */
function budgetToMend(
  payload: ProbeCapturePayload,
  { draft }: ProbeSimulation,
  badValue: boolean,
): RefusedField | null | undefined {
  const problems = draftProblems(payload, draft)
  const captured = draftProblems(payload, {})
  const unmended = Object.keys(problems)
    .filter(isBudget)
    .find((leaf) => captured[leaf] !== undefined)
  if (unmended !== undefined) return unmended
  return badValue && Object.keys(problems).length > 0 ? null : undefined
}

const NOTHING_COMPARED: Pick<DiffLineProps, 'counts' | 'approximate' | 'refused'> = {
  counts: { seated: 0, dropped: 0, changed: 0 },
  approximate: [],
  refused: [],
}

/** What a result says beyond its rows; null where there is no result. */
function readingOf(payload: ProbeCapturePayload, outcome: SimulationOutcome | null) {
  if (outcome?.kind !== 'result') return null
  return {
    outcome,
    exactness: exactnessOf(outcome),
    counts: diffCounts(payload, outcome),
    ...inexactTypes(outcome),
  }
}

/** The panel over the slot's step. Stores alone, no context: on phone it is in a Sheet's portal. */
function StepValues({
  captureId,
  payload,
  step,
}: {
  captureId: string
  payload: ProbeCapturePayload
  /** Drawn once the slot's step has gone. */
  step: ProbeSimulation
}): ReactElement {
  // The slot's own first: a prop crosses the Sheet's portal a commit late, and an older key's value
  // would be written over what has been typed since.
  const standing = diagnosticsHubStore.useHub(({ slots: { probe } }) =>
    probe.open?.kind === 'capture' && probe.open.captureId === captureId
      ? probe.open.simulate
      : null,
  )
  const { draft } = standing ?? step
  const storyId = diagnosticsHubStore.useHub(({ selection }) =>
    selection.status === 'ready' ? selection.storyId : null,
  )
  const story = useStorySettings(storyId ?? '')
  const settings = story.status === 'ready' ? story.settings : null
  const captured = payload.params.retrievalBudgets
  const current = settings?.retrievalBudgets ?? null
  const currentBudgets =
    current !== null && RETRIEVAL_TYPES.some((type) => current[type] !== captured[type])
      ? current
      : null
  const change = (update: (step: ProbeSimulation) => ProbeSimulation) =>
    diagnosticsHubStore.setSlot('probe', (slot) => withSimulation(slot, captureId, update))
  return (
    <ValuesPanel
      mode={payload.capture_mode}
      params={payload.params}
      draft={draft}
      problems={draftProblems(payload, draft)}
      currentBudgets={currentBudgets}
      // The reader shows the box under both switches, so with either off it can't be ticked.
      deepOffered={DEEP_CAPTURE_OFFERED && settings !== null && settings.probe_mode_active}
      onSet={(leaf, value) => change((step) => withLeafSet(step, payload, leaf, value))}
      onRestore={(leaf) => change((step) => withLeafRestored(step, payload, leaf))}
      onUseCurrentBudgets={() => {
        if (currentBudgets === null) return
        change((step) => withBudgetsFilled(step, payload, currentBudgets))
      }}
    />
  )
}

/**
 * A decoded capture's body, inspect and step alike: one component, so the sections never remount
 * between them. `outcome` is `useSimulation`'s, null in inspect and on a covered hub.
 */
export function SimulatedCapture({
  open,
  step,
  outcome,
  badValue,
  capture,
  view,
  onViewChange,
  valuesOpen,
  onValuesOpenChange,
}: {
  open: ProbeOpenCapture
  /** Null in inspect: the sections draw with no `simulation`. */
  step: ProbeSimulation | null
  capture: StoredCapture
  view: ProbeView
  onViewChange: (view: ProbeView) => void
  valuesOpen: boolean
  onValuesOpenChange: (open: boolean) => void
} & ShownSimulation): ReactElement {
  const { payload } = capture
  const phone = useTier() === 'phone'
  const shown = step === null ? null : outcome
  // Once a result: the counts walk every row of all five types.
  const reading = useMemo(() => readingOf(payload, shown), [payload, shown])
  // The edit the outcome ran under: the step's is ahead of it by the pause, and "no differences"
  // would stand over rows still marked.
  const applied = step?.applied ?? null
  const [ran, setRan] = useState({ outcome: shown, applied })
  if (ran.outcome !== shown) setRan({ outcome: shown, applied })
  const edited = ran.applied !== null && Object.keys(ran.applied).length > 0

  const refused = shown?.kind === 'refused' ? shown.field : null
  const toMend =
    step === null || refused === null ? undefined : budgetToMend(payload, step, badValue)
  // Kept while a result is on its way: the notice would go or come back for the pause alone.
  const [named, setNamed] = useState<RefusedField | null>(refused)
  if (toMend !== undefined && toMend !== named) setNamed(toMend)

  if (shown?.kind === 'damaged') {
    return <UnreadableCapture sentence={t('diagnostics:probe.capture.unreadable.damaged')} />
  }
  // With no result, drawn only for a refusal that names no budget, in that notice's place.
  const lined = reading ?? (refused !== null && named === null ? NOTHING_COMPARED : null)
  const diff =
    lined === null
      ? null
      : {
          edited,
          badValue,
          counts: lined.counts,
          approximate: lined.approximate,
          refused: lined.refused,
        }
  const panel =
    step === null || shown === null ? null : (
      <StepValues captureId={open.captureId} payload={payload} step={step} />
    )
  return (
    // Each child keeps its slot, null where it draws nothing: one that came or went ahead of the
    // sections would remount them, and lose their scroll.
    <>
      {diff === null ? null : <DiffLine {...diff} />}
      {refused !== null && named !== null ? (
        // The inset the line in its place has of its own.
        <View className="px-3 pt-2">
          <ProbeNotice tone="warning">
            {t('diagnostics:probe.simulate.badBudget', {
              type: typeLabel(typeOfBudget(named)),
            })}
          </ProbeNotice>
        </View>
      ) : null}
      <CaptureSections
        capture={capture}
        view={view}
        onViewChange={onViewChange}
        simulation={
          shown === null
            ? undefined
            : {
                outcome: reading?.outcome ?? null,
                exactness: reading?.exactness ?? ALL_EXACT,
                edited,
                badValue,
                panel: phone ? undefined : panel,
              }
        }
      />
      {phone && panel !== null ? (
        <ValuesSheet open={valuesOpen} onOpenChange={onValuesOpenChange} diff={diff}>
          {panel}
        </ValuesSheet>
      ) : null}
    </>
  )
}
