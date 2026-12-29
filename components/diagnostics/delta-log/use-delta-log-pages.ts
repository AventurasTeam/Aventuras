import { useEffect, useMemo, useRef } from 'react'

import {
  usePagedRows,
  type PagedReads,
  type PagedStatus,
} from '@/components/history/use-paged-rows'
import type { Delta } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  cursorOf,
  DELTA_LOG_PAGE_SIZE,
  matchDeltaLogText,
  type DeltaLogCursor,
  type DeltaLogFilters,
  type DeltaLogPage,
  type DeltaLogScope,
} from '@/lib/history'
import { t } from '@/lib/i18n'
import { deltaTimeFloor, type DeltaLogSlot, type DeltaTimeRange } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import { branchIdsOf } from './delta-log-scope'
import { deltaLogReads } from './reads'
import type { DeltaNameMaps } from './use-delta-name-maps'

/** Memoize: a fresh one resets the rows. */
export type DeltaLogRequest = {
  readonly scope: DeltaLogScope
  readonly sources: DeltaLogSlot['sources']
  readonly tables: DeltaLogSlot['tables']
  readonly timeRange: DeltaTimeRange
  readonly actionId: string | null
  /** Settled; blank for none. */
  readonly search: string
}

export type DeltaLogPages = {
  readonly rows: readonly Delta[]
  readonly status: PagedStatus
  readonly hasMore: boolean
  readonly loadMore: () => void
  readonly retry: () => void
}

type LoadedRows = Pick<DeltaLogPages, 'rows'> & { readonly next: DeltaLogCursor | null }

const NO_ROWS: readonly Delta[] = []

const MAX_READS_TO_ROW = 3

/** Resolved as each read starts: a time range moves with the clock. */
async function filtersFor(
  request: DeltaLogRequest,
  mapsFor: DeltaNameMaps,
): Promise<DeltaLogFilters> {
  const { scope, sources, tables, timeRange, actionId, search } = request
  // No map loads without a text, or a live run's refreshes would each read one per branch.
  const text =
    search.trim() === '' ? null : matchDeltaLogText(search, await mapsFor(branchIdsOf(scope)))
  return { sources, tables, since: deltaTimeFloor(timeRange, Date.now()), actionId, text }
}

async function readPage(
  request: DeltaLogRequest,
  mapsFor: DeltaNameMaps,
  cursor: DeltaLogCursor | null,
): Promise<DeltaLogPage> {
  const filters = await filtersFor(request, mapsFor)
  const { scope } = request
  return deltaLogReads.page({ scope, filters, cursor, limit: DELTA_LOG_PAGE_SIZE })
}

/**
 * From the top down to `through` and `past` rows more, a page at least. Once `through` is gone, as
 * many rows as `kept` at least; while writes push it past every read, `kept` itself, if any.
 */
async function readDownTo(
  request: DeltaLogRequest,
  mapsFor: DeltaNameMaps,
  through: DeltaLogCursor,
  { past = 0, kept = null }: { past?: number; kept?: LoadedRows | null },
): Promise<LoadedRows> {
  const { scope } = request
  const filters = await filtersFor(request, mapsFor)
  const count = () => deltaLogReads.countThrough({ scope, filters, through })
  const read = (rows: number) =>
    deltaLogReads.page({ scope, filters, cursor: null, limit: Math.max(DELTA_LOG_PAGE_SIZE, rows) })
  // A read that got to the log's end has shown that the row is gone, so it misses nothing.
  const missesRow = ({ rows, next }: DeltaLogPage) =>
    next !== null && !rows.some((row) => row.id === through.id && row.branchId === through.branchId)

  let depth = await count()
  let page = await read(depth + past)
  for (let reads = 1; missesRow(page); reads++) {
    // Writes since the count push the row down. A count that holds means the row itself is gone.
    const moved = await count()
    if (moved === depth) {
      const loaded = kept?.rows.length ?? 0
      return page.rows.length < loaded ? read(loaded) : page
    }
    // A run's write, a reversal or a redo brings another refresh, which finds the row from `kept`.
    // An arrival has none, and shows the page it got.
    if (reads === MAX_READS_TO_ROW) return kept ?? page
    depth = moved
    page = await read(depth + past)
  }
  return page
}

/** Down to the last row of `kept`: read by their number, each write would push one out. */
function readAgain(
  request: DeltaLogRequest,
  mapsFor: DeltaNameMaps,
  kept: LoadedRows,
): Promise<LoadedRows> {
  const last = kept.rows.at(-1)
  return last === undefined
    ? readPage(request, mapsFor, null)
    : readDownTo(request, mapsFor, cursorOf(last), { kept })
}

function logFailure(
  kind: 'app.delta_log_load_failed' | 'app.delta_log_load_more_failed',
  { scope }: DeltaLogRequest,
  error: unknown,
): void {
  logger.error(kind, {
    scope: scope.kind,
    branchIds: branchIdsOf(scope),
    error: messageOf(error),
  })
}

/** The delta log's rows, paged by `usePagedRows`. A new `mapsFor` refreshes them in place. */
export function useDeltaLogPages({
  request,
  mapsFor,
  through,
}: {
  request: DeltaLogRequest | null
  mapsFor: DeltaNameMaps
  /** The first read of a request goes down to this row. */
  through: DeltaLogCursor | null
}): DeltaLogPages {
  // Taken as a first read starts: the list clears its focus later, and that must read nothing.
  const throughRef = useRef(through)
  useEffect(() => {
    throughRef.current = through
  }, [through])
  const reads = useMemo<PagedReads<DeltaLogRequest, LoadedRows, DeltaLogCursor>>(
    () => ({
      first: (from) =>
        throughRef.current === null
          ? readPage(from, mapsFor, null)
          : readDownTo(from, mapsFor, throughRef.current, { past: DELTA_LOG_PAGE_SIZE }),
      again: (from, held) => readAgain(from, mapsFor, held),
      more: (from, cursor) => readPage(from, mapsFor, cursor),
      append: (held, { rows, next }) => ({ rows: [...held.rows, ...rows], next }),
      onFailed: (read, from, error) => {
        const more = read === 'more'
        const kind = more ? 'app.delta_log_load_more_failed' : 'app.delta_log_load_failed'
        logFailure(kind, from, error)
        if (more) toast.error(t('diagnostics:deltas.loadOlderFailed'))
      },
    }),
    [mapsFor],
  )
  const { loaded, ...paging } = usePagedRows(request, reads)
  return { rows: loaded?.rows ?? NO_ROWS, ...paging }
}
