import type { Turn } from './group-turns'
import type { BoundariesRead } from './use-turn-boundaries'

/** Conservative: the row that raised the mark may have been a later run's. */
export function mayHaveLostRows(earliestStart: number, lastEvictedAt: number | null): boolean {
  return lastEvictedAt !== null && lastEvictedAt >= earliestStart
}

/**
 * A turn's per-turn run is its oldest, so it is the first the buffer drops, and with it the id its
 * deltas are found by. The opening's turn never had one. `read` is null until the boundaries have
 * been read.
 */
export function deltasMayBeMissing(turn: Turn, read: BoundariesRead | null): boolean {
  if (read === null || turn.anchorEntryId === null) return false
  if (turn.runs.some((run) => run.kind === 'per-turn')) return false
  return read.byId.get(turn.anchorEntryId)?.kind !== 'opening'
}
