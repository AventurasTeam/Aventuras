import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'

import { logger } from '@/lib/diagnostics'
import type { DeltaLogScope } from '@/lib/history'
import { attempt, messageOf } from '@/lib/thrown'

import { branchIdsOf } from './delta-log-scope'
import { deltaLogReads } from './reads'
import { useDeltaLogRefresh } from './use-delta-log-refresh'

function countKey(scope: DeltaLogScope | null): readonly string[] {
  return ['delta-log-count', ...(scope === null ? [] : branchIdsOf(scope))]
}

// Logged in the shared fetch, not per reader. Every reader refreshes it, and a read the next
// refresh supersedes stays quiet.
async function readCount(scope: DeltaLogScope, signal: AbortSignal): Promise<number> {
  const read = await attempt(() => deltaLogReads.count(scope))
  if (read.ok) return read.value
  if (!signal.aborted) {
    logger.error('app.delta_log_count_failed', {
      branchIds: branchIdsOf(scope),
      error: messageOf(read.error),
    })
  }
  throw read.error
}

/** The scope's delta count, whatever the filters; null for no scope and until a read lands. */
export function useDeltaLogCount(scope: DeltaLogScope | null): number | null {
  const client = useQueryClient()
  const { data } = useQuery({
    queryKey: countKey(scope),
    queryFn: scope === null ? skipToken : ({ signal }) => readCount(scope, signal),
    // A cached count heard no refresh while another scope showed, or while the hub was closed.
    staleTime: 0,
  })
  useDeltaLogRefresh(() => {
    if (scope === null) return
    const own = { queryKey: countKey(scope), exact: true }
    // Cancel first: with no data yet, a refetch alone joins a read that may predate the write.
    void client.cancelQueries(own).then(() => client.invalidateQueries(own))
  })
  return data ?? null
}
