import { replaceEqualDeep, skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { isDiagnosticsEnabled, logger } from '@/lib/diagnostics'
import type { CaptureColumns } from '@/lib/probe'
import { attempt, messageOf } from '@/lib/thrown'

import { probeReads } from './reads'
import { useCaptureChanges } from './use-capture-changes'

export type CaptureListRead = {
  /** The branch's captures, newest first; null until a read lands. */
  rows: readonly CaptureColumns[] | null
  /** When a read last landed, one that brought the same rows included; null until one does. */
  landedAt: number | null
  /** No rows to keep, and the last read to settle failed: none has landed, or an empty list has. */
  failed: boolean
  retry: () => void
}

function listKey(branchId: string | null): readonly (string | null)[] {
  return ['probe-captures', branchId]
}

// The list is read again at every change, and a damaged row stays in it: once a session is enough.
const damageLogged = new Set<string>()

function logDamage(rows: readonly CaptureColumns[]): void {
  // The logger would drop the line, and the capture would count as logged.
  if (!isDiagnosticsEnabled()) return
  for (const { id, branchId, summary } of rows) {
    if (summary.state !== 'damaged' || damageLogged.has(id)) continue
    damageLogged.add(id)
    logger.error('app.probe_summary_damaged', { branchId, captureId: id, reason: summary.reason })
  }
}

// Logged in the shared fetch, not per reader; a read the next refresh supersedes stays quiet.
async function readList(branchId: string, signal: AbortSignal): Promise<CaptureColumns[]> {
  const read = await attempt(() => probeReads.list(branchId))
  if (read.ok) {
    logDamage(read.value)
    return read.value
  }
  if (!signal.aborted) {
    logger.error('app.probe_list_failed', { branchId, error: messageOf(read.error) })
  }
  throw read.error
}

/**
 * Structural sharing by capture, not by place: one written or evicted moves the others, and each
 * keeps its object, so its card has nothing to draw again.
 */
function shareById(
  held: readonly CaptureColumns[] | undefined,
  landed: readonly CaptureColumns[],
): readonly CaptureColumns[] {
  if (held === undefined) return landed
  const byId = new Map(held.map((row) => [row.id, row]))
  const rows = landed.map((row) => replaceEqualDeep(byId.get(row.id), row))
  const same = rows.length === held.length && rows.every((row, index) => row === held[index])
  return same ? held : rows
}

/** The branch's captures, kept current while the hub shows; a failed refresh keeps the last ones. */
export function useCaptureList(branchId: string | null): CaptureListRead {
  const client = useQueryClient()
  const { data, dataUpdatedAt, errorUpdateCount, status } = useQuery({
    queryKey: listKey(branchId),
    queryFn: branchId === null ? skipToken : ({ signal }) => readList(branchId, signal),
    // A cached list heard no change while another branch showed, or while the hub was closed.
    staleTime: 0,
    structuralSharing: (held, landed) =>
      shareById(held as CaptureColumns[] | undefined, landed as CaptureColumns[]),
  })
  const refresh = useCallback(() => {
    if (branchId === null) return
    const own = { queryKey: listKey(branchId), exact: true }
    // Cancel first: with no data yet, a refetch alone joins a read that may predate the change.
    // One signal calls every reader in one task, so nothing older is in flight by then, and another
    // reader's new read is joined, not restarted. Readers on timers of their own need `readSince`.
    void client
      .cancelQueries(own)
      .then(() => client.invalidateQueries(own, { cancelRefetch: false }))
  }, [client, branchId])
  useCaptureChanges(refresh, { resting: true })
  return {
    rows: data ?? null,
    landedAt: data === undefined ? null : dataUpdatedAt,
    // A retry puts `status` back to pending with no data yet, and leaves it once some has landed.
    failed: data === undefined ? errorUpdateCount > 0 : data.length === 0 && status === 'error',
    retry: refresh,
  }
}
