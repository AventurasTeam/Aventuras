import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { logger } from '@/lib/diagnostics'
import type { CaptureColumns } from '@/lib/probe'
import { attempt, messageOf } from '@/lib/thrown'

import { probeReads } from './reads'
import { useCaptureChanges } from './use-capture-changes'

export type CaptureListRead = {
  /** The branch's captures, newest first; null until a read lands. */
  rows: readonly CaptureColumns[] | null
  /** When a read last landed, one that brought the same rows included; null until one does. */
  landedAt: number | null
  /** A read failed and none has landed. */
  failed: boolean
  retry: () => void
}

function listKey(branchId: string | null): readonly (string | null)[] {
  return ['probe-captures', branchId]
}

// Logged in the shared fetch, not per reader; a read the next refresh supersedes stays quiet.
async function readList(branchId: string, signal: AbortSignal): Promise<CaptureColumns[]> {
  const read = await attempt(() => probeReads.list(branchId))
  if (read.ok) return read.value
  if (!signal.aborted) {
    logger.error('app.probe_list_failed', { branchId, error: messageOf(read.error) })
  }
  throw read.error
}

/** The branch's captures, kept current while the hub shows; a failed refresh keeps the last ones. */
export function useCaptureList(branchId: string | null): CaptureListRead {
  const client = useQueryClient()
  const { data, dataUpdatedAt, errorUpdateCount } = useQuery({
    queryKey: listKey(branchId),
    queryFn: branchId === null ? skipToken : ({ signal }) => readList(branchId, signal),
    // A cached list heard no change while another branch showed, or while the hub was closed.
    staleTime: 0,
  })
  const refresh = useCallback(() => {
    if (branchId === null) return
    const own = { queryKey: listKey(branchId), exact: true }
    // Cancel first: with no data yet, a refetch alone joins a read that may predate the change.
    // Nothing older is in flight by then, so another reader's new read is joined, not restarted.
    void client
      .cancelQueries(own)
      .then(() => client.invalidateQueries(own, { cancelRefetch: false }))
  }, [client, branchId])
  useCaptureChanges(refresh, { resting: true })
  return {
    rows: data ?? null,
    landedAt: data === undefined ? null : dataUpdatedAt,
    // Not `status`: a retry with no data yet puts it back to pending.
    failed: data === undefined && errorUpdateCount > 0,
    retry: refresh,
  }
}
