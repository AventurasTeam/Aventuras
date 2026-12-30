import { queryOptions, skipToken } from '@tanstack/react-query'

import type { PipelineAction } from '@/lib/actions'
import { logger } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { attempt, messageOf } from '@/lib/thrown'

import { deltaLogReads } from './delta-log/reads'
import { stamped } from './read-since'

export type BoundariesRead = {
  /** When the read was sent: an entry it lacks may have been written since. */
  issuedAt: number
  rows: readonly TurnBoundary[]
  byId: ReadonlyMap<string, TurnBoundary>
}

export function boundariesKey(branchId: string | null): readonly (string | null)[] {
  return ['turn-boundaries', branchId]
}

/** Whether a run's write can change a boundary: the reply it creates alone does. */
export function changesBoundaries({ kind }: PipelineAction): boolean {
  return kind === 'createStoryEntry'
}

// Logged in the shared fetch, not per reader. Aborted once its last reader has gone.
async function readBoundaries(branchId: string, signal: AbortSignal): Promise<BoundariesRead> {
  const issuedAt = Date.now()
  const read = await attempt(() => deltaLogReads.turnBoundaries(branchId))
  if (read.ok) {
    const rows = read.value
    return { issuedAt, rows, byId: new Map(rows.map((row) => [row.entryId, row])) }
  }
  if (!signal.aborted) {
    logger.error('app.turn_boundaries_failed', { branchId, error: messageOf(read.error) })
  }
  throw read.error
}

/** One branch's turn boundaries. */
export function boundariesQuery(branchId: string | null) {
  return queryOptions({
    queryKey: boundariesKey(branchId),
    queryFn: branchId === null ? skipToken : stamped((signal) => readBoundaries(branchId, signal)),
    // A cached read heard no refresh while another tab or branch showed, or the hub was closed.
    staleTime: 0,
    // Each read has its own time, so sharing would walk every entry and never find two equal.
    structuralSharing: false,
  })
}
