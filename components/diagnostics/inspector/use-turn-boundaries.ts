import { queryOptions, skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { logger } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { attempt, messageOf } from '@/lib/thrown'

import { deltaLogReads } from '../delta-log/reads'
import { useDeltaLogRefresh } from '../delta-log/use-delta-log-refresh'

export type BoundariesRead = {
  /** When the read was sent: an entry it lacks may have been written since. */
  issuedAt: number
  rows: readonly TurnBoundary[]
  byId: ReadonlyMap<string, TurnBoundary>
}

function boundariesKey(branchId: string | null): readonly (string | null)[] {
  return ['turn-boundaries', branchId]
}

// Logged in the shared fetch, not per reader; a read the next refresh supersedes stays quiet.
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

function boundariesQuery(branchId: string | null) {
  return queryOptions({
    queryKey: boundariesKey(branchId),
    queryFn: branchId === null ? skipToken : ({ signal }) => readBoundaries(branchId, signal),
    // A cached read heard no refresh while another tab or branch showed, or the hub was closed.
    staleTime: 0,
    // Each read has its own time, so sharing would walk every entry and never find two equal.
    structuralSharing: false,
  })
}

/** The branch's last good read; null for no branch and until one lands. */
export function useTurnBoundaries(branchId: string | null): BoundariesRead | null {
  const { data } = useQuery(boundariesQuery(branchId))
  return data ?? null
}

/**
 * True once a read of the branch's boundaries has failed, through any retry, until one lands.
 * Watches the read `useTurnBoundaries` made and never makes one.
 */
export function useBoundariesFailed(branchId: string): boolean {
  const { data, errorUpdateCount } = useQuery({ ...boundariesQuery(branchId), enabled: false })
  // Not `status`: a refetch with no data yet puts it back to pending.
  return data === undefined && errorUpdateCount > 0
}

/**
 * Keeps the branch's boundaries current; for the tab body alone. `named` lists each entry a turn or
 * run names, with the time it is known to have existed: one the held read lacks, and may predate,
 * is read for again.
 */
export function useBoundariesRefresh(
  branchId: string | null,
  named: readonly { entryId: string; knownAt: number | null }[],
): void {
  const client = useQueryClient()
  const read = useTurnBoundaries(branchId)
  const refresh = useCallback(() => {
    if (branchId === null) return
    const own = { queryKey: boundariesKey(branchId), exact: true }
    // Cancel first: with no data yet, a refetch alone joins a read that may predate the write.
    void client.cancelQueries(own).then(() => client.invalidateQueries(own))
  }, [client, branchId])
  useDeltaLogRefresh(refresh)

  const covered = !useIsRouteFocused()
  // As text, so an entry the next read lacks too leaves it unchanged and asks for no third.
  const unsettled =
    read === null
      ? ''
      : named
          .filter(
            ({ entryId, knownAt }) =>
              knownAt !== null && read.issuedAt <= knownAt && !read.byId.has(entryId),
          )
          .map(({ entryId }) => entryId)
          .join(' ')
  useEffect(() => {
    if (!covered && unsettled !== '') refresh()
  }, [covered, unsettled, refresh])
}
