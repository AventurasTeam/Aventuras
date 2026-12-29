import { useMemo } from 'react'

import { logger } from '@/lib/diagnostics'
import {
  memoizedLinkEndScan,
  type HistoryQuery,
  type HistoryRow,
  type ScanLinkEnds,
} from '@/lib/history'
import { t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import { useHistoryLoader, type HistoryLoader } from './history-loader'
import { usePagedRows, type PagedReads, type PagedStatus } from './use-paged-rows'

type Names = Readonly<Record<string, string>>

type Loaded = {
  readonly rows: readonly HistoryRow[]
  readonly next: number | null
  readonly names: Names
}

type TabQuery = Omit<HistoryQuery, 'cursor' | 'limit' | 'through'>

type Request = { readonly load: HistoryLoader; readonly query: TabQuery }

const NO_ROWS: readonly HistoryRow[] = []
const NO_NAMES: Names = {}

export type HistoryChunks = {
  rows: readonly HistoryRow[]
  /** Every loaded chunk's `names`, merged. */
  names: Names
  status: PagedStatus
  hasMore: boolean
  loadMore: () => void
  retry: () => void
}

async function readChunk(
  { load, query }: Request,
  bounds: Pick<HistoryQuery, 'cursor' | 'through'>,
  scan: ScanLinkEnds,
): Promise<Loaded> {
  const { rows, nextCursor, names } = await load({ ...query, ...bounds }, scan)
  return { rows, next: nextCursor, names }
}

// `_version` only makes a refresh a new set, whose loads share one link-end scan.
function readsAt(_version: unknown): PagedReads<Request, Loaded, number> {
  const scan = memoizedLinkEndScan()
  return {
    first: (request) => readChunk(request, { cursor: null }, scan),
    again: (request, { rows }) =>
      readChunk(request, { cursor: null, through: rows.at(-1)?.delta.logPosition }, scan),
    more: (request, cursor) => readChunk(request, { cursor }, scan),
    append: (held, { rows, next, names }) => ({
      rows: [...held.rows, ...rows],
      next,
      names: { ...held.names, ...names },
    }),
    onFailed: (read, { query: { targetTable, targetId } }, error) => {
      const more = read === 'more'
      logger.error(more ? 'app.history_load_more_failed' : 'app.history_load_failed', {
        targetTable,
        targetId,
        error: messageOf(error),
      })
      if (more) toast.error(t('history:tab.failed'))
    },
  }
}

/**
 * A row's history, paged by `usePagedRows`: a query change reads from the top, a `version` change
 * refreshes in place. Memoize `version`: a fresh one per render never settles.
 */
export function useHistoryChunks(query: TabQuery, version: unknown): HistoryChunks {
  const load = useHistoryLoader()
  const { branchId, targetTable, targetId, op, search, sort } = query
  const request = useMemo<Request>(
    () => ({ load, query: { branchId, targetTable, targetId, op, search, sort } }),
    [load, branchId, targetTable, targetId, op, search, sort],
  )
  const reads = useMemo(() => readsAt(version), [version])
  const { loaded, ...paging } = usePagedRows(request, reads)
  return { rows: loaded?.rows ?? NO_ROWS, names: loaded?.names ?? NO_NAMES, ...paging }
}
