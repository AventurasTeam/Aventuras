import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'

import { useDeltaLogRefresh } from '../delta-log/use-delta-log-refresh'
import {
  boundariesKey,
  boundariesQuery,
  changesBoundaries,
  type BoundariesRead,
} from '../turn-boundaries-query'

export type { BoundariesRead }

/** The branch's last good read; null for no branch and until one lands. */
export function useTurnBoundaries(branchId: string | null): BoundariesRead | null {
  const { data } = useQuery(boundariesQuery(branchId))
  return data ?? null
}

/**
 * True while the first read has failed and none has landed, through any retry.
 * Watches the read `useTurnBoundaries` made and never makes one.
 */
export function useBoundariesFailed(branchId: string): boolean {
  const { data, errorUpdateCount } = useQuery({ ...boundariesQuery(branchId), enabled: false })
  // Not `status`: a refetch with no data yet puts it back to pending.
  return data === undefined && errorUpdateCount > 0
}

/**
 * Keeps the branch's boundaries current; for the tab body alone. Re-reads for any `named` entry
 * (`knownAt`: when it surely existed) that the held read lacks and may predate.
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
  // With no read landed any write asks again: after a failed one, nothing else would for a while.
  useDeltaLogRefresh(refresh, { wants: read === null ? undefined : changesBoundaries })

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
