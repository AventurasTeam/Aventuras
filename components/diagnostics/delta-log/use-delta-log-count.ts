import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'

import { logger } from '@/lib/diagnostics'
import type { DeltaLogScope } from '@/lib/history'
import { attempt, messageOf } from '@/lib/thrown'

import { branchIdsOf } from './delta-log-scope'
import { deltaLogReads } from './reads'
import { useDeltaLogRefresh } from './use-delta-log-refresh'
import { readSince, stamped } from '../read-since'

function countKey(scope: DeltaLogScope | null): readonly string[] {
  return ['delta-log-count', ...(scope === null ? [] : branchIdsOf(scope))]
}

// Logged in the shared fetch, not per reader. Aborted once its last reader has gone.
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
    queryFn: scope === null ? skipToken : stamped((signal) => readCount(scope, signal)),
    // A cached count heard no refresh while another scope showed, or while the hub was closed.
    staleTime: 0,
  })
  useDeltaLogRefresh((since) => {
    if (scope !== null) void readSince(client, countKey(scope), since)
  })
  return data ?? null
}
