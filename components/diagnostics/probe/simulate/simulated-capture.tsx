import { useMemo, useState, type ReactElement } from 'react'

import { useTier } from '@/hooks/use-tier'
import type { ProbeCapturePayload } from '@/lib/db'
import { DEEP_CAPTURE_OFFERED, type StoredCapture } from '@/lib/probe'
import { RETRIEVAL_TYPES } from '@/lib/retrieval'
import {
  diagnosticsHubStore,
  withSimulation,
  type ProbeOpenCapture,
  type ProbeSimulation,
  type ProbeView,
} from '@/lib/stores'

import type { DiffLineProps } from './diff-line'
import type { SimulationOutcome } from './outcome'
import { diffCounts, inexactTypes } from './row-change'
import {
  draftProblems,
  isBudgetLeaf,
  withBudgetsFilled,
  withLeafRestored,
  withLeafSet,
  type BudgetLeaf,
} from './simulate-edit'
import { SimulateStatus, type SimulateSays } from './simulate-status'
import type { ShownSimulation } from './use-simulation'
import { ValuesPanel } from './values-panel'
import { ValuesSheet } from './values-sheet'
import { CaptureSections } from '../sections'
import { useStorySettings } from '../use-story-settings'

/**
 * The refusal notice's budget: the first unusable as captured and still unmended. Else null where
 * another bad value holds the result back, and undefined to leave the named one standing.
 */
function budgetToMend(
  payload: ProbeCapturePayload,
  { draft }: ProbeSimulation,
  badValue: boolean,
): BudgetLeaf | null | undefined {
  const problems = draftProblems(payload, draft)
  const captured = draftProblems(payload, {})
  const unmended = Object.keys(problems)
    .filter(isBudgetLeaf)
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
    counts: diffCounts(payload, outcome),
    ...inexactTypes(outcome),
  }
}

/** `named`: the budget the notice names, which outlives its refusal. */
function saysOf(
  shown: SimulationOutcome | null,
  diff: DiffLineProps | null,
  named: BudgetLeaf | null,
): SimulateSays | null {
  if (shown?.kind === 'damaged') return { kind: 'damaged' }
  if (diff !== null) return { kind: 'diff', diff }
  return shown?.kind === 'refused' && named !== null ? { kind: 'bad-budget', leaf: named } : null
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
  // The slot's own first: a prop crosses the Sheet's portal a commit late, and `NumberInput` would
  // respell its text by an older key's value (`1,25` as `1.25`).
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
      // The reader shows the box under both switches, so with either off it can't be ticked.
      deepOffered={DEEP_CAPTURE_OFFERED && settings !== null && settings.probe_mode_active}
      onSet={(leaf, value) => change((step) => withLeafSet(step, payload, leaf, value))}
      onRestore={(leaf) => change((step) => withLeafRestored(step, payload, leaf))}
      onUseCurrentBudgets={
        currentBudgets === null
          ? null
          : () => change((step) => withBudgetsFilled(step, payload, currentBudgets))
      }
    />
  )
}

/**
 * A decoded capture's body, inspect and step alike: one component, so the sections never remount
 * between them. `outcome` is `useSimulation`'s: null in inspect, and for a step or capture new under a
 * cover until the hub shows.
 */
export function SimulatedCapture({
  open,
  outcome,
  badValue,
  edited,
  capture,
  view,
  onViewChange,
  valuesOpen,
  onValuesOpenChange,
}: {
  open: ProbeOpenCapture
  capture: StoredCapture
  view: ProbeView
  onViewChange: (view: ProbeView) => void
  valuesOpen: boolean
  onValuesOpenChange: (open: boolean) => void
} & ShownSimulation): ReactElement {
  const { payload } = capture
  // Null in inspect: the sections draw with no `simulation`.
  const step = open.simulate
  const phone = useTier() === 'phone'
  const shown = step === null ? null : outcome
  // Once a result: the counts walk every row of all five types.
  const reading = useMemo(() => readingOf(payload, shown), [payload, shown])

  const refused = shown?.kind === 'refused' ? shown.field : null
  const toMend =
    step === null || refused === null ? undefined : budgetToMend(payload, step, badValue)
  // Kept while a result is on its way: the notice would go or come back for the pause alone.
  const [named, setNamed] = useState<BudgetLeaf | null>(refused)
  if (toMend !== undefined && toMend !== named) setNamed(toMend)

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
  const damaged = shown?.kind === 'damaged'
  const panel =
    step === null || shown === null || damaged ? null : (
      <StepValues captureId={open.captureId} payload={payload} step={step} />
    )
  return (
    <>
      <SimulateStatus says={saysOf(shown, diff, named)} />
      {damaged ? null : (
        <CaptureSections
          capture={capture}
          view={view}
          onViewChange={onViewChange}
          simulation={
            shown === null
              ? undefined
              : {
                  outcome: reading?.outcome ?? null,
                  edited,
                  badValue,
                  panel: phone ? undefined : panel,
                }
          }
        />
      )}
      {phone && panel !== null ? (
        <ValuesSheet open={valuesOpen} onOpenChange={onValuesOpenChange} diff={diff}>
          {panel}
        </ValuesSheet>
      ) : null}
    </>
  )
}
