import type { ProbeCapturePayload } from '@/lib/db'
import {
  mergeRankerParams,
  simulateCapture,
  SimulationRefusedError,
  type SimulationEdit,
  type SimulationResult,
} from '@/lib/probe'
import type { RankerParams } from '@/lib/retrieval'

import { isBudgetLeaf, type BudgetLeaf } from './simulate-edit'

export type SimulatedOutcome = {
  kind: 'result'
  result: SimulationResult
  /** The values the result ran under. One object per outcome. */
  ranker: RankerParams
}

export type SimulationOutcome =
  | SimulatedOutcome
  /** A captured budget the engine can't take, on a field nobody edited. */
  | { kind: 'refused'; field: BudgetLeaf }
  | { kind: 'damaged'; error: unknown }

export function outcomeOf(
  payload: ProbeCapturePayload,
  applied: SimulationEdit,
): SimulationOutcome {
  try {
    const result = simulateCapture(payload, applied)
    const ranker = mergeRankerParams(payload.params.ranker, applied.ranker)
    return { kind: 'result', result, ranker }
  } catch (error) {
    // Unlogged: this runs as a component renders, and its host logs a `damaged` one's error.
    if (error instanceof SimulationRefusedError) {
      const { refusal } = error
      if (refusal.reason === 'out-of-range' && isBudgetLeaf(refusal.field)) {
        return { kind: 'refused', field: refusal.field }
      }
    }
    // A corrupt row, a refusal no edit the panel offers can cause, or a fault of the engine's own.
    return { kind: 'damaged', error }
  }
}
