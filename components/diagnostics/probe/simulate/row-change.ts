import type { ProbeCapturePayload } from '@/lib/db'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import type { SimulatedOutcome } from './outcome'
import { formatScore } from '../../format'
import { revivedSet, type ScoreRow } from '../sections/score-rows'

export type RowChange = 'seated' | 'dropped' | 'changed'

/** Shown on the rank cell, never counted: one row that falls shifts every row it passes. */
export function rankMoved(row: ScoreRow): boolean {
  return 'simulated' in row && row.captured.mmr_rank !== row.simulated.mmr_rank
}

/** The two scores differ as `formatScore` writes them. */
export function shownScoreMoved(row: ScoreRow): boolean {
  return (
    'simulated' in row &&
    formatScore(row.captured.final_score) !== formatScore(row.simulated.final_score)
  )
}

/**
 * One per type and result: hand it the type's whole list, and ask it about those same row objects.
 * Null: no change, or the row has no simulated half.
 */
export function rowChanges(
  rows: readonly ScoreRow[],
  minimum: { captured: number; simulated: number },
): (row: ScoreRow) => RowChange | null {
  // `revivedSet` prefers a row's simulated half, so the capture's set needs rows without one.
  const before = revivedSet(
    rows.map(({ captured }) => ({ captured })),
    minimum.captured,
  )
  const capturedRevived = new Set(Array.from(before, (row) => row.captured))
  const simulatedRevived = revivedSet(rows, minimum.simulated)
  return (row) => {
    if (!('simulated' in row)) return null
    if (row.selectionFlip !== null) return row.selectionFlip
    const remarked = capturedRevived.has(row.captured) !== simulatedRevived.has(row)
    return row.dropReasonChanged || shownScoreMoved(row) || remarked ? 'changed' : null
  }
}

/** The revival minimum each side of a comparison ran under, as `rowChanges` takes them. */
export function minimumsOf(payload: ProbeCapturePayload, ranker: SimulatedOutcome['ranker']) {
  return {
    captured: payload.params.ranker.minScoreThreshold,
    simulated: ranker.minScoreThreshold,
  }
}

export type DiffCounts = { seated: number; dropped: number; changed: number }

export function diffCounts(
  payload: ProbeCapturePayload,
  { result, ranker }: SimulatedOutcome,
): DiffCounts {
  const counts: DiffCounts = { seated: 0, dropped: 0, changed: 0 }
  const minimum = minimumsOf(payload, ranker)
  for (const type of RETRIEVAL_TYPES) {
    const simulation = result.types[type]
    if (simulation.status === 'refused') continue
    const changeOf = rowChanges(simulation.rows, minimum)
    for (const row of simulation.rows) {
      const change = changeOf(row)
      if (change !== null) counts[change] += 1
    }
  }
  return counts
}

/** Each in `RETRIEVAL_TYPES` order. */
export function inexactTypes({ result }: SimulatedOutcome): {
  approximate: readonly RetrievalType[]
  refused: readonly RetrievalType[]
} {
  return {
    approximate: RETRIEVAL_TYPES.filter((type) => {
      const simulation = result.types[type]
      return simulation.status === 'simulated' && !simulation.faithful
    }),
    refused: RETRIEVAL_TYPES.filter((type) => result.types[type].status === 'refused'),
  }
}
