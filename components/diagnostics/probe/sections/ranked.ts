import { CAPTURE_FAILURE_STAGES, type ProbeCapturePayload } from '@/lib/db'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

/**
 * The types the pass ranked. A failed one had ranked its chapters if it got past that stage, and
 * the other four are stored together, so one figure of theirs proves them all. Four empty pools on
 * budgets of 0 can't be told from four that a failure at `rank_all` never reached: they count as
 * never ranked.
 */
export function rankedTypes(payload: ProbeCapturePayload): ReadonlySet<RetrievalType> {
  if (payload.failure_reason === null) return new Set(RETRIEVAL_TYPES)
  const storedTheFour = RETRIEVAL_TYPES.some((type) => {
    const { pool_size, type_budget } = payload.funnels[type]
    return type !== 'chapters' && (pool_size !== 0 || type_budget !== 0)
  })
  if (storedTheFour) return new Set(RETRIEVAL_TYPES)
  const pastChapters =
    CAPTURE_FAILURE_STAGES.indexOf(payload.failure_stage) >
    CAPTURE_FAILURE_STAGES.indexOf('rank_chapters')
  return new Set(pastChapters ? ['chapters'] : [])
}
