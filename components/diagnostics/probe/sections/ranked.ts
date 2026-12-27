import type { ProbeCapturePayload } from '@/lib/db'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

/**
 * The types the pass ranked. A failed capture leaves every funnel number of a type it never reached
 * at 0, while an empty pool that was ranked still has its budget there.
 */
export function rankedTypes(payload: ProbeCapturePayload): ReadonlySet<RetrievalType> {
  if (payload.failure_reason === null) return new Set(RETRIEVAL_TYPES)
  return new Set(
    RETRIEVAL_TYPES.filter((type) => {
      const { pool_size, type_budget } = payload.funnels[type]
      return pool_size !== 0 || type_budget !== 0
    }),
  )
}
