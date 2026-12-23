import type { ProbeCapturePayload } from '@/lib/db'
import { QUERY_SLOT_OF_SOURCE, REDUNDANCY_K } from '@/lib/retrieval'

/** Inclusive: a ratio at the threshold warns. */
export const REDUNDANCY_WARN_THRESHOLD = 0.6
/** Below this realised cut the ratio describes the corpus, not the query, so it never warns. */
export const REDUNDANCY_WARN_MIN_K = 5
// The ratio is stored as matched / k, so ratio * k comes back an integer give or take float noise.
const COUNT_TOLERANCE = 1e-6

export type RedundancyInvalidReason =
  | 'incomplete_pair'
  | 'ratio_and_k_out_of_range'
  | 'ratio_out_of_range'
  | 'k_out_of_range'
  | 'count_mismatch'
  | 'fixed_slot_metric'

type Measured = { ratio: number; k: number; matched: number }

export type QueryRedundancyClass =
  | { kind: 'absent'; reason: 'fixed_slot' | 'unmeasured' }
  | ({ kind: 'ok' } & Measured)
  | ({ kind: 'small_corpus'; wouldWarn: boolean } & Measured)
  | ({ kind: 'warn' } & Measured)
  | {
      kind: 'invalid'
      reason: RedundancyInvalidReason
      redundancy: number | null
      redundancyK: number | null
    }

/** Every check is written positively so a NaN fails it; `invalid` keeps the raw values. */
export function classifyQueryRedundancy(
  query: Pick<ProbeCapturePayload['queries'][number], 'source' | 'redundancy' | 'redundancy_k'>,
): QueryRedundancyClass {
  const { redundancy, redundancy_k: k } = query
  const invalid = (reason: RedundancyInvalidReason): QueryRedundancyClass => ({
    kind: 'invalid',
    reason,
    redundancy,
    redundancyK: k,
  })

  if (QUERY_SLOT_OF_SOURCE[query.source] !== 'direct')
    return redundancy === null && k === null
      ? { kind: 'absent', reason: 'fixed_slot' }
      : invalid('fixed_slot_metric')
  if (redundancy === null && k === null) return { kind: 'absent', reason: 'unmeasured' }
  if (redundancy === null || k === null) return invalid('incomplete_pair')

  const ratioValid = redundancy >= 0 && redundancy <= 1
  const kValid = Number.isInteger(k) && k >= 1 && k <= REDUNDANCY_K
  if (!ratioValid && !kValid) return invalid('ratio_and_k_out_of_range')
  if (!ratioValid) return invalid('ratio_out_of_range')
  if (!kValid) return invalid('k_out_of_range')

  const implied = redundancy * k
  const matched = Math.round(implied)
  const countValid = Math.abs(implied - matched) <= COUNT_TOLERANCE
  if (!countValid) return invalid('count_mismatch')

  const measured: Measured = { ratio: redundancy, k, matched }
  const wouldWarn = redundancy >= REDUNDANCY_WARN_THRESHOLD
  if (k < REDUNDANCY_WARN_MIN_K) return { kind: 'small_corpus', wouldWarn, ...measured }
  return wouldWarn ? { kind: 'warn', ...measured } : { kind: 'ok', ...measured }
}
