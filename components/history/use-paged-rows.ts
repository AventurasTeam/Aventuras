import { useCallback, useEffect, useMemo, useState } from 'react'

export type PagedStatus = 'loading' | 'ready' | 'loading-more' | 'failed'

type LoadedRows<Cursor> = { readonly rows: readonly unknown[]; readonly next: Cursor | null }

export type PagedReads<Request, Loaded extends LoadedRows<Cursor>, Cursor> = {
  readonly first: (request: Request) => Promise<Loaded>
  /** From the top down to the last row of `held`. */
  readonly again: (request: Request, held: Loaded) => Promise<Loaded>
  readonly more: (request: Request, cursor: Cursor) => Promise<Loaded>
  readonly append: (held: Loaded, page: Loaded) => Loaded
  readonly onFailed: (read: 'rows' | 'more', request: Request, error: unknown) => void
}

/** One reading of a request: a retry, or the request coming back after null, is another. */
type Run<Request> = { readonly request: Request; readonly attempt: number }

/** Rows carry the run they were read for, and show only under it. */
type Applied<Request, Loaded> = { readonly for: Run<Request> } & (
  | { readonly status: 'ready' | 'loading-more'; readonly loaded: Loaded }
  | { readonly status: 'failed'; readonly loaded: null }
)

type Live<Request, Loaded extends LoadedRows<Cursor>, Cursor> = {
  readonly run: Run<Request>
  reads: PagedReads<Request, Loaded, Cursor>
  /** One read at a time: dropped for a newer one, a read slower than the writes never lands. */
  reading: boolean
  owesRows: boolean
  owesMore: boolean
}

function createPager<Request, Loaded extends LoadedRows<Cursor>, Cursor>(
  show: (applied: Applied<Request, Loaded>) => void,
) {
  // Whatever lands for another `live` than the one it was read under is dropped.
  let live: Live<Request, Loaded, Cursor> | null = null
  // Not the rendered rows: a press or a refresh can come after a read lands and before they render.
  let applied: Applied<Request, Loaded> | null = null

  function apply({ run, owesMore }: Live<Request, Loaded, Cursor>, loaded: Loaded | null): void {
    applied =
      loaded === null
        ? { for: run, status: 'failed', loaded }
        : { for: run, status: owesMore ? 'loading-more' : 'ready', loaded }
    show(applied)
  }

  function readNext(mine: Live<Request, Loaded, Cursor>): void {
    if (mine.reading) return
    const { run, reads } = mine
    const held = applied?.for === run ? applied.loaded : null

    const settle = (loaded: Loaded | null): void => {
      mine.reading = false
      if (loaded === null || loaded.next === null) mine.owesMore = false
      apply(mine, loaded)
      readNext(mine)
    }
    const start = (
      kind: 'rows' | 'more',
      read: Promise<Loaded>,
      land: (page: Loaded) => Loaded,
    ): void => {
      mine.reading = true
      read.then(
        (page) => {
          if (live === mine) settle(land(page))
        },
        (error: unknown) => {
          if (live !== mine) return
          reads.onFailed(kind, run.request, error)
          settle(held)
        },
      )
    }

    // The press first: a long run owes a refresh after every read, which would hold it back for good.
    if (mine.owesMore && held !== null && held.next !== null) {
      mine.owesMore = false
      start('more', reads.more(run.request, held.next), (page) => reads.append(held, page))
    } else if (mine.owesRows) {
      mine.owesRows = false
      const read = held === null ? reads.first(run.request) : reads.again(run.request, held)
      start('rows', read, (page) => page)
    }
  }

  return {
    read(run: Run<Request> | null, reads: PagedReads<Request, Loaded, Cursor>): void {
      if (run === null) {
        live = null
        return
      }
      if (live?.run === run) live.reads = reads
      else live = { run, reads, reading: false, owesRows: false, owesMore: false }
      live.owesRows = true
      readNext(live)
    },
    loadMore(): void {
      if (live === null || applied?.for !== live.run) return
      if (applied.status !== 'ready' || applied.loaded.next === null) return
      live.owesMore = true
      apply(live, applied.loaded)
      readNext(live)
    },
    stop(): void {
      live = null
    },
  }
}

export type PagedRows<Loaded> = {
  /** Null until a first read lands. */
  readonly loaded: Loaded | null
  readonly status: PagedStatus
  readonly hasMore: boolean
  readonly loadMore: () => void
  readonly retry: () => void
}

/**
 * patterns/lists.md → Load-older. New `request`: from the top. New `reads`: down to the last loaded
 * row again, once the read in flight has landed. Memoize both. Null: loading.
 */
export function usePagedRows<Request, Loaded extends LoadedRows<Cursor>, Cursor>(
  request: Request | null,
  reads: PagedReads<Request, Loaded, Cursor>,
): PagedRows<Loaded> {
  const [applied, setApplied] = useState<Applied<Request, Loaded> | null>(null)
  const [pager] = useState(() => createPager<Request, Loaded, Cursor>(setApplied))
  const [attempt, setAttempt] = useState(0)
  const run = useMemo<Run<Request> | null>(
    () => (request === null ? null : { request, attempt }),
    [request, attempt],
  )
  useEffect(() => pager.read(run, reads), [pager, run, reads])
  useEffect(() => () => pager.stop(), [pager])
  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  const shown = run !== null && applied?.for === run ? applied : null
  const loaded = shown?.loaded ?? null
  return {
    loaded,
    status: shown?.status ?? 'loading',
    hasMore: loaded !== null && loaded.next !== null,
    loadMore: pager.loadMore,
    retry,
  }
}
