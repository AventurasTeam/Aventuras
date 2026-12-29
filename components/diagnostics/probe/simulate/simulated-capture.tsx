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

import { DiffLine } from './diff-line'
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

/** The simulator names the first bad budget alone, and keeps naming it once it is mended. */
function budgetToMend(
  payload: ProbeCapturePayload,
  draft: ProbeSimulation['draft'],
  refused: RefusedField,
): RefusedField {
  return Object.keys(draftProblems(payload, draft)).find(isBudget) ?? refused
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
  step: { draft },
}: {
  captureId: string
  payload: ProbeCapturePayload
  step: ProbeSimulation
}): ReactElement {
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
 * A decoded capture's body, in inspect and under a step: one component for both, so the sections
 * never remount between them. `OpenedCapture` runs `useSimulation` for it, whose outcome is null in
 * inspect and on a covered hub.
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

  if (shown?.kind === 'damaged') {
    return <UnreadableCapture sentence={t('diagnostics:probe.capture.unreadable.damaged')} />
  }
  const diff =
    reading === null
      ? null
      : {
          edited,
          badValue,
          counts: reading.counts,
          approximate: reading.approximate,
          refused: reading.refused,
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
      {step !== null && shown?.kind === 'refused' ? (
        // The inset the line in its place has of its own.
        <View className="px-3 pt-2">
          <ProbeNotice tone="warning">
            {t('diagnostics:probe.simulate.badBudget', {
              type: typeLabel(typeOfBudget(budgetToMend(payload, step.draft, shown.field))),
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
