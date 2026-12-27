import type { ProbeCapturePayload } from '@/lib/db'
import type { RetrievalType } from '@/lib/retrieval'

import { matchesOfType } from './funnel'

export type KeywordMatchLine = {
  key: string
  name: string
  seated: boolean
  tokens: number
  priority: number
  terms: readonly string[]
}

/**
 * A type's keyword matches in stored order, which is the order they were offered the budget in. Not
 * priority order: a cascade starts it over at each depth, and the capture doesn't hold the depth.
 */
export function keywordMatchLines(
  payload: ProbeCapturePayload,
  type: RetrievalType,
): KeywordMatchLine[] {
  return matchesOfType(payload, type).map(
    ({ target_id, display_name, seated, tokens_estimated, priority, terms }, index) => ({
      // A damaged capture can repeat an id, and the list never moves.
      key: `${index}:${target_id}`,
      name: display_name,
      seated,
      tokens: tokens_estimated,
      priority,
      terms,
    }),
  )
}
