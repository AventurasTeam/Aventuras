import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'

import type { Delta } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { attempt, messageOf } from '@/lib/thrown'

import { runsOf, type TurnsScope } from './group-turns'
import { rowsOfTurn, turnSpans } from './turn-spans'
import { useBoundariesFailed, type BoundariesRead } from './use-turn-boundaries'
import { deltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import { useDeltaLogRefresh } from '../delta-log/use-delta-log-refresh'
import { readSince, stamped } from '../read-since'

/** `rows` newest first, each once. */
export type TurnDeltasRead =
  | { status: 'ready'; rows: readonly Delta[] }
  | { status: 'loading' | 'failed'; rows: readonly [] }

type TurnDeltasQuery = Parameters<DeltaLogReads['turnDeltas']>[0]
type TurnDeltasKey = readonly ['turn-deltas', TurnsScope['kind'], TurnDeltasQuery | null]

const NO_ROWS: readonly [] = []

/** Null while the turn's edits can't be told: its span comes from the boundaries. */
function queryOf(scope: TurnsScope, read: BoundariesRead | null): TurnDeltasQuery | null {
  const { branchId, anchorEntryId } = scope.turn
  const actionIds = runsOf(scope).map((run) => run.actionId)
  if (scope.kind === 'run' || anchorEntryId === null)
    return { branchId, actionIds, userEdits: null }
  if (read === null) return null
  return { branchId, actionIds, userEdits: turnSpans(read.rows).get(anchorEntryId) ?? null }
}

function shownRows(
  rows: readonly Delta[],
  query: TurnDeltasQuery | null,
  read: BoundariesRead | null,
): readonly Delta[] {
  if (query === null || query.userEdits === null || read === null) return rows
  return rowsOfTurn(rows, { span: query.userEdits, actionIds: query.actionIds }, read.byId)
}

// By a shared run, not the turn's key: a run in flight changes that key as its reply lands.
function ofSameTurn([, heldKind, held]: TurnDeltasKey, [, kind, next]: TurnDeltasKey): boolean {
  if (heldKind !== kind || held === null || next === null) return false
  return held.branchId === next.branchId && next.actionIds.some((id) => held.actionIds.includes(id))
}

async function readDeltas(query: TurnDeltasQuery, signal: AbortSignal): Promise<readonly Delta[]> {
  const read = await attempt(() => deltaLogReads.turnDeltas(query))
  if (read.ok) return read.value
  if (!signal.aborted) {
    logger.error('app.turn_deltas_failed', {
      branchId: query.branchId,
      error: messageOf(read.error),
    })
  }
  throw read.error
}

/**
 * What the scope's runs wrote, and at a turn's scope the user edits in its span too. `rows` keeps
 * its identity while the same rows come back.
 */
export function useTurnDeltas(scope: TurnsScope, read: BoundariesRead | null): TurnDeltasRead {
  const client = useQueryClient()
  const query = queryOf(scope, read)
  const boundariesFailed = useBoundariesFailed(scope.turn.branchId)
  const queryKey: TurnDeltasKey = ['turn-deltas', scope.kind, query]
  const { data, isPlaceholderData, errorUpdateCount } = useQuery({
    queryKey,
    // Typed here: `select` alone doesn't tell what `stamped` gives.
    queryFn:
      query === null
        ? skipToken
        : stamped<readonly Delta[], TurnDeltasKey>((signal) => readDeltas(query, signal)),
    // A cached read heard no write while another tab showed.
    staleTime: 0,
    // A run that joins the turn, or a span that ends, moves the key under the same rows.
    placeholderData: (rows, previous) =>
      previous !== undefined && ofSameTurn(previous.queryKey, queryKey) ? rows : undefined,
    // Here, not on `data`: the result keeps its identity, and the rows held above go through it too.
    select: (rows) => shownRows(rows, query, read),
  })
  useDeltaLogRefresh((since) => {
    if (query !== null) void readSince(client, queryKey, since)
  })
  // Not `status`: a refetch with no data yet puts it back to pending, with the older rows again.
  const readFailed = errorUpdateCount > 0 && (data === undefined || isPlaceholderData)
  if (data !== undefined && !readFailed) return { status: 'ready', rows: data }
  // With no query there is only the boundaries' read to wait for, which may have failed.
  const failed = query === null ? boundariesFailed : readFailed
  return { status: failed ? 'failed' : 'loading', rows: NO_ROWS }
}
