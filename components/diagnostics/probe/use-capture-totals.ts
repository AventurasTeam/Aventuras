import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { logger } from '@/lib/diagnostics'
import type { StoryCaptureTotals } from '@/lib/probe'
import { attempt, messageOf } from '@/lib/thrown'

import { probeReads } from './reads'
import { useCaptureChanges } from './use-capture-changes'

export type CaptureTotalsRead = {
  /** The story's, across its branches; null until a read lands. */
  totals: StoryCaptureTotals | null
  /** The last read to settle failed; `totals` stays what the last good one brought. */
  failed: boolean
  retry: () => void
}

function totalsKey(storyId: string | null): readonly (string | null)[] {
  return ['probe-totals', storyId]
}

// Logged in the shared fetch, not per reader; a read the next refresh supersedes stays quiet.
async function readTotals(storyId: string, signal: AbortSignal): Promise<StoryCaptureTotals> {
  const read = await attempt(() => probeReads.totals(storyId))
  if (read.ok) return read.value
  if (!signal.aborted) {
    logger.error('app.probe_totals_failed', { storyId, error: messageOf(read.error) })
  }
  throw read.error
}

/**
 * The story's capture totals, kept current; a failed refresh keeps the last ones. `resting` is
 * `useCaptureChanges`'s. Not `enabled`, it reads and refreshes nothing.
 */
export function useCaptureTotals(
  storyId: string | null,
  { resting, enabled = true }: { resting: boolean; enabled?: boolean },
): CaptureTotalsRead {
  const client = useQueryClient()
  const { data, errorUpdateCount, status } = useQuery({
    queryKey: totalsKey(storyId),
    queryFn: storyId === null ? skipToken : ({ signal }) => readTotals(storyId, signal),
    // Cached totals heard no change while another story showed, or while nothing read them.
    staleTime: 0,
    enabled,
  })
  const refresh = useCallback(() => {
    // `enabled` too: another reader can hold the same query on, and would be made to read.
    if (storyId === null || !enabled) return
    const own = { queryKey: totalsKey(storyId), exact: true }
    // Cancel first: with no data yet, a refetch alone joins a read that may predate the change.
    // One signal calls every reader in one task, so nothing older is in flight by then, and another
    // reader's new read is joined, not restarted. Readers on timers of their own need `readSince`.
    void client
      .cancelQueries(own)
      .then(() => client.invalidateQueries(own, { cancelRefetch: false }))
  }, [client, storyId, enabled])
  useCaptureChanges(refresh, { resting })
  return {
    totals: data ?? null,
    // A retry puts `status` back to pending with no data yet, and leaves it once some has landed.
    failed: data === undefined ? errorUpdateCount > 0 : status === 'error',
    retry: refresh,
  }
}
