import type { ProbeCapturePayload } from '@/lib/db'
import {
  mergeRankerParams,
  simulateCapture,
  SimulationRefusedError,
  type SimulationEdit,
  type SimulationRefusal,
  type SimulationResult,
} from '@/lib/probe'
import type { RankerParams, RetrievalType } from '@/lib/retrieval'

type BudgetField = `retrievalBudgets.${RetrievalType}`

export type SimulatedOutcome = {
  kind: 'result'
  result: SimulationResult
  /** The values the result ran under. One object per outcome. */
  ranker: RankerParams
}

export type SimulationOutcome =
  | SimulatedOutcome
  /** A captured budget the engine can't take, on a field nobody edited. */
  | { kind: 'refused'; field: BudgetField }
  | { kind: 'damaged' }

type RefusedField = Extract<SimulationRefusal, { reason: 'out-of-range' }>['field']

const isBudget = (field: RefusedField): field is BudgetField =>
  field.startsWith('retrievalBudgets.')

export function outcomeOf(
  payload: ProbeCapturePayload,
  applied: SimulationEdit,
): SimulationOutcome {
  try {
    const result = simulateCapture(payload, applied)
    const ranker = mergeRankerParams(payload.params.ranker, applied.ranker)
    return { kind: 'result', result, ranker }
  } catch (error) {
    // Unlogged: this runs as a component renders.
    if (error instanceof SimulationRefusedError) {
      const { refusal } = error
      if (refusal.reason === 'out-of-range' && isBudget(refusal.field)) {
        return { kind: 'refused', field: refusal.field }
      }
    }
    // A corrupt row, or a refusal no edit the panel offers can cause.
    return { kind: 'damaged' }
  }
}
