import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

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
  readonly status: 'loading' | 'ready' | 'loading-more' | 'failed'
  readonly hasMore: boolean
  readonly loadMore: () => void
  readonly retry: () => void
}

/** One reading of a request: a retry, or the request coming back after null, is another. */
type Run = { readonly request: DeltaLogRequest; readonly attempt: number }

type LoadedRows = Pick<DeltaLogPages, 'rows'> & { readonly next: DeltaLogCursor | null }

type PagesState = LoadedRows & Pick<DeltaLogPages, 'status'>

type Applied = PagesState & { readonly for: Run }

const LOADING: PagesState = { rows: [], status: 'loading', next: null }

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

/**
 * patterns/lists.md → Load-older, over the delta log. New `request`: reads from the top. New
 * `version`: re-reads down to the last loaded row, so the rows grow with the writes above it, swaps
 * them in, then runs a queued `loadMore`. Null: loading.
 */
export function useDeltaLogPages({
  request,
  version,
  mapsFor,
  through,
}: {
  request: DeltaLogRequest | null
  version: number
  mapsFor: DeltaNameMaps
  /** The first read of a request goes down to this row. */
  through: DeltaLogCursor | null
}): DeltaLogPages {
  const [applied, setApplied] = useState<Applied | null>(null)
  const [attempt, setAttempt] = useState(0)
  const generation = useRef(0)
  // A refresh replaces the rows, so a loadMore meanwhile would append to stale ones: it waits.
  const refreshing = useRef(false)
  const queuedMore = useRef(false)
  const run = useMemo<Run | null>(
    () => (request === null ? null : { request, attempt }),
    [request, attempt],
  )
  // A superseded read can still land between the new run's commit and the effect cleanup that
  // orphans it, so rows carry the run they were read for and show only under it.
  const state: PagesState = run !== null && applied?.for === run ? applied : LOADING
  // Written with the state, not from an effect: a read can land between a refresh's commit and its
  // effects, and the refresh must see those rows as loaded.
  const latest = useRef<Applied | null>(null)
  const apply = useCallback((step: (current: Applied | null) => Applied | null) => {
    latest.current = step(latest.current)
    setApplied(latest.current)
  }, [])
  // Taken as a first read starts: the list clears its focus later, and that must read nothing.
  const throughRef = useRef(through)
  useEffect(() => {
    throughRef.current = through
  }, [through])

  const more = useCallback(
    (from: Run, cursor: DeltaLogCursor, maps: DeltaNameMaps) => {
      const mine = generation.current
      apply((current) => current && { ...current, status: 'loading-more' })
      readPage(from.request, maps, cursor).then(
        (page) => {
          if (generation.current !== mine) return
          apply(
            (current) =>
              current && {
                ...current,
                rows: [...current.rows, ...page.rows],
                next: page.next,
                status: 'ready',
              },
          )
        },
        (error: unknown) => {
          if (generation.current !== mine) return
          logFailure('app.delta_log_load_more_failed', from.request, error)
          apply((current) => current && { ...current, status: 'ready' })
          toast.error(t('diagnostics:deltas.loadOlderFailed'))
        },
      )
    },
    [apply],
  )

  useEffect(() => {
    if (run === null) return
    const mine = ++generation.current
    // The same run, so only `version` moved: the rows stay up until the new ones replace them.
    const kept = latest.current?.for === run ? latest.current : null
    const refresh = kept !== null && kept.status !== 'failed'
    // The cleanup orphaned any loadMore in flight; under a refresh it runs again once it lands.
    queuedMore.current = refresh && kept.status === 'loading-more'
    refreshing.current = refresh
    const settle = (next: DeltaLogCursor | null) => {
      refreshing.current = false
      const queued = queuedMore.current
      queuedMore.current = false
      if (queued && next !== null) more(run, next, mapsFor)
    }
    const target = throughRef.current
    const first = refresh
      ? readAgain(run.request, mapsFor, kept)
      : target === null
        ? readPage(run.request, mapsFor, null)
        : readDownTo(run.request, mapsFor, target, { past: DELTA_LOG_PAGE_SIZE })
    first.then(
      (page) => {
        if (generation.current !== mine) return
        apply(() => ({ for: run, rows: page.rows, next: page.next, status: 'ready' }))
        settle(page.next)
      },
      (error: unknown) => {
        if (generation.current !== mine) return
        logFailure('app.delta_log_load_failed', run.request, error)
        apply(() =>
          refresh
            ? { ...kept, status: 'ready' }
            : { for: run, rows: [], next: null, status: 'failed' },
        )
        settle(refresh ? kept.next : null)
      },
    )
    // Unmount and every new read orphan whatever is still in flight.
    return () => {
      generation.current += 1
    }
  }, [run, version, mapsFor, more, apply])

  const loadMore = useCallback(() => {
    // Not the rendered state: a press can come after a read lands and before its rows render.
    const now = latest.current
    if (run === null || now?.for !== run || now.next === null) return
    if (refreshing.current) {
      queuedMore.current = true
      apply((current) => current && { ...current, status: 'loading-more' })
      return
    }
    if (now.status !== 'ready') return
    more(run, now.next, mapsFor)
  }, [run, mapsFor, more, apply])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  return {
    rows: state.rows,
    status: state.status,
    hasMore: state.next !== null,
    loadMore,
    retry,
  }
}
