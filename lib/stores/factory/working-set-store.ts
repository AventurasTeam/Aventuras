import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import type { StorePatch } from '@/lib/actions'
import { guardSubscribers } from '@/lib/diagnostics'

type Selector<Row, T> = (rows: ReadonlyMap<string, Row>) => T

export type WorkingSetStore<Row extends { id: string }> = {
  /**
   * An unheld branch or `null` reads as one shared empty map; select it or a primitive, never a
   * fresh array.
   */
  useRows: <T>(branchId: string | null, selector: Selector<Row, T>) => T
  /** The branch's live rows (replaced on next write; never mutate), else the shared empty map. */
  getRows: (branchId: string | null) => ReadonlyMap<string, Row>
  getById: (branchId: string | null, id: string) => Row | undefined
  useById: (branchId: string | null, id: string) => Row | undefined
  getLoadedBranch: () => string | null
  patch: (branchId: string, patch: StorePatch) => void
  insertMany: (branchId: string, rows: readonly Row[]) => void
  hydrate: (branchId: string, rows: Row[]) => void
  hydrateIfLoaded: (branchId: string, rows: Row[]) => boolean
  /** Fires after every state change; returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void
  __reset: () => void
}

type State<Row extends { id: string }> = { rows: Map<string, Row>; loadedBranch: string | null }

// One reference for every store and call, so a selector that returns it stays stable.
const EMPTY_ROWS: ReadonlyMap<string, never> = new Map<string, never>()

function rowsOf<Row extends { id: string }>(
  state: State<Row>,
  branchId: string | null,
): ReadonlyMap<string, Row> {
  return branchId != null && state.loadedBranch === branchId ? state.rows : EMPTY_ROWS
}

export function createWorkingSetStore<Row extends { id: string }>(): WorkingSetStore<Row> {
  const store = createStore<State<Row>>()(() => ({ rows: new Map(), loadedBranch: null }))
  // A reversal patches several stores once its commit has landed: a throw out of one skips the rest.
  guardSubscribers(store)

  const patch = (branchId: string, p: StorePatch) => {
    const s = store.getState()
    // A delta can target a branch other than the loaded one (e.g. background generation on another branch); the store mirrors only the held branch.
    if (branchId !== s.loadedBranch) return
    const rows = new Map(s.rows)
    if (p.op === 'delete') rows.delete(p.id)
    // row/columns are Record<> on StorePatch (domain-agnostic); the action handler that emits the patch guarantees they match Row.
    else if (p.op === 'create') rows.set(p.id, p.row as Row)
    else {
      const existing = rows.get(p.id)
      // An update for a row absent from the working set is a no-op — never synthesize a partial row from the column delta (e.g. a stale operational write after the row was deleted or never hydrated on the held branch).
      if (existing === undefined) return
      rows.set(p.id, { ...existing, ...(p.columns as Partial<Row>) })
    }
    store.setState({ rows })
  }

  const insertMany = (branchId: string, incoming: readonly Row[]) => {
    const s = store.getState()
    if (branchId !== s.loadedBranch) return
    // The row already held wins: an edit may have landed while the caller's read was in flight.
    const fresh = incoming.filter((row) => !s.rows.has(row.id))
    if (fresh.length === 0) return
    const rows = new Map(s.rows)
    for (const row of fresh) rows.set(row.id, row)
    store.setState({ rows })
  }

  const hydrate = (branchId: string, rows: Row[]) =>
    store.setState({ loadedBranch: branchId, rows: new Map(rows.map((r) => [r.id, r])) })

  // loadedBranch and rows are read in one selector, so a hydrate for another branch re-renders.
  const useRows = <T>(branchId: string | null, selector: Selector<Row, T>): T =>
    useStore(store, (s) => selector(rowsOf(s, branchId)))

  const getRows = (branchId: string | null): ReadonlyMap<string, Row> =>
    rowsOf(store.getState(), branchId)

  const getById = (branchId: string | null, id: string): Row | undefined =>
    rowsOf(store.getState(), branchId).get(id)

  const useById = (branchId: string | null, id: string): Row | undefined =>
    useStore(store, (s) => rowsOf(s, branchId).get(id))

  return {
    useRows,
    getRows,
    getById,
    useById,
    getLoadedBranch: () => store.getState().loadedBranch,
    patch,
    insertMany,
    hydrate,
    hydrateIfLoaded: (branchId, rows) => {
      if (store.getState().loadedBranch !== branchId) return false
      hydrate(branchId, rows)
      return true
    },
    subscribe: (listener) => store.subscribe(() => listener()),
    __reset: () => store.setState({ rows: new Map(), loadedBranch: null }),
  }
}
