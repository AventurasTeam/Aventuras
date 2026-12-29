import type { Delta } from '@/lib/db'
import {
  cursorOf,
  DELTA_LOG_PAGE_SIZE,
  type DeltaLogCursor,
  type DeltaLogFilters,
  type DeltaLogQuery,
  type DeltaLogScope,
  type DeltaLogTextMatch,
  type DiffTable,
  type TurnBoundary,
} from '@/lib/history'

import type { DeltaLogReads } from '../delta-log/reads'

type Order = (a: DeltaLogCursor, b: DeltaLogCursor) => number

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// The real read's: the position in one branch, the four columns across a story's.
function orderOf(scope: DeltaLogScope): Order {
  if (scope.kind === 'branch') return (a, b) => b.logPosition - a.logPosition
  return (a, b) =>
    b.createdAt - a.createdAt ||
    b.logPosition - a.logPosition ||
    byText(a.branchId, b.branchId) ||
    byText(a.id, b.id)
}

function inScope(row: Delta, scope: DeltaLogScope): boolean {
  return scope.kind === 'branch'
    ? row.branchId === scope.branchId
    : scope.branchIds.includes(row.branchId)
}

// Names alone: no row here carries a field path to search.
function textHolds(text: DeltaLogTextMatch, row: Delta): boolean {
  return (
    text.tables.some((table) => table === row.targetTable) ||
    text.targets.some(
      ({ branchId, table, id }) =>
        branchId === row.branchId && table === row.targetTable && id === row.targetId,
    )
  )
}

function passes(row: Delta, { sources, tables, since, actionId, text }: DeltaLogFilters): boolean {
  return (
    (sources === null || sources.includes(row.source)) &&
    (tables === null || tables.some((table) => table === row.targetTable)) &&
    (since === null || row.createdAt >= since) &&
    (actionId === null || row.actionId === actionId) &&
    (text === null || textHolds(text, row))
  )
}

type EditSpan = Parameters<DeltaLogReads['turnDeltas']>[0]['userEdits']

function editInSpan(row: Delta, span: EditSpan): boolean {
  return (
    span !== null &&
    row.source === 'user_edit' &&
    row.logPosition >= span.from &&
    (span.to === null || row.logPosition <= span.to)
  )
}

/**
 * The delta log's reads answered from `initial`, for stories and tests, which have no database.
 * `names` holds a target's display name, or an anchor's label, by its row id. `boundaries` holds
 * each branch's turn boundaries, looked up at every read: a caller may change the record it passed.
 */
export function createDeltaLogStoryReads(
  initial: readonly Delta[],
  names: Readonly<Record<string, string>> = {},
  boundaries: Readonly<Record<string, readonly TurnBoundary[]>> = {},
) {
  let rows = initial
  let failing = false
  const pageQueries: DeltaLogQuery[] = []

  const answer = async <T>(read: () => T): Promise<T> => {
    if (failing) throw new Error('the story database is closed')
    return read()
  }
  const boundariesOf = (branchId: string) => boundaries[branchId] ?? []
  const nameOf = (table: string, id: string) => names[id] ?? `${table} · ${id}`
  const labelled = (ids: readonly string[]) => new Map(ids.map((id) => [id, names[id] ?? null]))
  const matching = (scope: DeltaLogScope, filters: DeltaLogFilters) => {
    const order = orderOf(scope)
    return rows
      .filter((row) => inScope(row, scope) && passes(row, filters))
      .sort((a, b) => order(cursorOf(a), cursorOf(b)))
  }

  const reads: DeltaLogReads = {
    page: (query) => {
      pageQueries.push(query)
      return answer(() => {
        const { scope, filters, cursor, limit = DELTA_LOG_PAGE_SIZE } = query
        const order = orderOf(scope)
        const left = matching(scope, filters).filter(
          (row) => cursor === null || order(cursor, cursorOf(row)) < 0,
        )
        const shown = left.slice(0, limit)
        const last = shown.at(-1)
        return {
          rows: shown,
          next: last !== undefined && left.length > limit ? cursorOf(last) : null,
        }
      })
    },
    countThrough: ({ scope, filters, through }) =>
      answer(() => {
        const order = orderOf(scope)
        return matching(scope, filters).filter((row) => order(cursorOf(row), through) <= 0).length
      }),
    count: (scope) => answer(() => rows.filter((row) => inScope(row, scope)).length),
    row: (branchId, id, text) =>
      answer(() => {
        const row = rows.find((delta) => delta.branchId === branchId && delta.id === id)
        if (row === undefined) return null
        return text == null || textHolds(text, row) ? row : null
      }),
    nameMap: (branchId) =>
      answer(() =>
        rows
          .filter((row) => row.branchId === branchId)
          .map((row) => ({
            table: row.targetTable as DiffTable,
            id: row.targetId,
            name: nameOf(row.targetTable, row.targetId),
          })),
      ),
    lookups: (_branchId, refs) =>
      answer(() => ({
        targetNames: new Map(
          refs.targets.map(({ table, id }) => [`${table}:${id}`, nameOf(table, id)]),
        ),
        viewers: new Map(),
        rowNames: labelled(refs.rows),
        entryLabels: labelled(refs.entries),
        chapterLabels: labelled(refs.chapters),
        clock: null,
      })),
    turnBoundaries: (branchId) => answer(() => [...boundariesOf(branchId)]),
    turnAt: (branchId, entryId) =>
      answer(() => {
        const index = boundariesOf(branchId).findIndex((row) => row.entryId === entryId)
        return index === -1 ? [] : boundariesOf(branchId).slice(index, index + 2)
      }),
    entryPosition: (branchId, entryId) =>
      answer(() => boundariesOf(branchId).find((row) => row.entryId === entryId)?.position ?? null),
    turnDeltas: ({ branchId, actionIds, userEdits }) =>
      answer(() =>
        rows
          .filter(
            (row) =>
              row.branchId === branchId &&
              (actionIds.includes(row.actionId) || editInSpan(row, userEdits)),
          )
          .sort((a, b) => b.logPosition - a.logPosition),
      ),
  }

  return {
    reads,
    /** Every page asked for, in order. */
    pageQueries: pageQueries as readonly DeltaLogQuery[],
    /** Stands for a write or a reversal; the next read sees it. */
    setRows: (next: readonly Delta[]) => {
      rows = next
    },
    /** While true every read rejects. */
    setFailing: (next: boolean) => {
      failing = next
    },
  }
}
