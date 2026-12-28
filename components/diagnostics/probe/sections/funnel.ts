import type { ProbeCapturePayload } from '@/lib/db'
import { skippedForBudgetOf } from '@/lib/probe'
import { TYPE_OF_KIND, type RetrievalType } from '@/lib/retrieval'

import { storedFigure } from './figure'
import { shown, type ScoreRow } from './score-rows'

export type FunnelFigures = {
  pool: number
  kept: number
  /** Ranked rows alone: a keyword match is seated without a rank, so `seated` can be larger. */
  aboveThreshold: number
  /** Keyword matches included, as in `tokensUsed`. */
  seated: number
  byKeyword: number
  /** Can be null, as `budget` can, where the capture was written under a bad budget. */
  tokensUsed: number | null
  budget: number | null
  skipped: number
  /** Rows left out of the pool for having no fresh embedding. */
  stale: number
}

/** A type's keyword matches in stored order; only entities and lore can have any. */
export function matchesOfType(
  payload: ProbeCapturePayload,
  type: RetrievalType,
): ProbeCapturePayload['keyword_injections'] {
  return payload.keyword_injections.filter(({ target_kind }) => TYPE_OF_KIND[target_kind] === type)
}

export function funnelOf({
  payload,
  type,
  rows,
  funnel,
}: {
  /** For the type's keyword matches and stale count, which no edit changes. */
  payload: ProbeCapturePayload
  type: RetrievalType
  /** The type's whole pool, never a filtered list. */
  rows: readonly ScoreRow[]
  funnel: ProbeCapturePayload['funnels'][RetrievalType]
}): FunnelFigures {
  const matches = matchesOfType(payload, type)
  const results = rows.map((row) => {
    const { mmr_rank, drop_reason } = shown(row)
    return { target_id: row.captured.target_id, mmr_rank, drop_reason }
  })
  return {
    pool: funnel.pool_size,
    kept: funnel.pre_filtered_size,
    aboveThreshold: results.filter(
      ({ mmr_rank, drop_reason }) => mmr_rank !== null && drop_reason !== 'below_threshold',
    ).length,
    seated: funnel.selected_count,
    byKeyword: matches.filter(({ seated }) => seated).length,
    tokensUsed: storedFigure(funnel.tokens_used),
    budget: storedFigure(funnel.type_budget),
    skipped: skippedForBudgetOf(results, matches),
    stale: payload.stale_counts[type],
  }
}
