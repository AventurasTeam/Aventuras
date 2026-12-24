import { and, asc, desc, eq, gt, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm'

import { deltas, type DbCtx, type Delta } from '@/lib/db'

import type { DiffTable } from './field-labels'
import { inJsonList } from './link-ends'
import { pathPresent } from './query'

export const DELTA_LOG_PAGE_SIZE = 50

export type DeltaLogScope =
  | { kind: 'branch'; branchId: string }
  | { kind: 'story'; branchIds: readonly string[] }

export type DeltaLogTarget = { branchId: string; table: DiffTable; id: string }

/** What a typed text matches, from `matchDeltaLogText`: a row passes on any of the three. */
export type DeltaLogTextMatch = {
  /** Tables whose own word holds the text: every row of theirs. */
  readonly tables: readonly DiffTable[]
  readonly targets: readonly DeltaLogTarget[]
  /** Field paths per table, tested on update rows only. */
  readonly paths: Readonly<Partial<Record<DiffTable, readonly string[]>>>
}

export type DeltaLogFilters = {
  /** Null for every source. */
  sources: readonly Delta['source'][] | null
  /** Null for every table, one outside the twelve included. */
  tables: readonly DiffTable[] | null
  /** The `created_at` lower bound in ms, inclusive. */
  since: number | null
  actionId: string | null
  text: DeltaLogTextMatch | null
}

/** A row's four ordering columns. */
export type DeltaLogCursor = {
  createdAt: number
  logPosition: number
  branchId: string
  id: string
}

export type DeltaLogQuery = {
  scope: DeltaLogScope
  filters: DeltaLogFilters
  /** The previous page's `next`; null for the first page. */
  cursor: DeltaLogCursor | null
  limit?: number
}

export type DeltaLogPage = { rows: Delta[]; next: DeltaLogCursor | null }

const ORDER: Readonly<Record<DeltaLogScope['kind'], SQL[]>> = {
  branch: [desc(deltas.logPosition)],
  story: [desc(deltas.createdAt), desc(deltas.logPosition), asc(deltas.branchId), asc(deltas.id)],
}

export function cursorOf({ createdAt, logPosition, branchId, id }: Delta): DeltaLogCursor {
  return { createdAt, logPosition, branchId, id }
}

// Null when no row can pass, so the caller reads nothing.
function scopeCondition(scope: DeltaLogScope): SQL | null {
  if (scope.kind === 'branch') return eq(deltas.branchId, scope.branchId)
  return scope.branchIds.length === 0 ? null : inArray(deltas.branchId, [...scope.branchIds])
}

// The rows after `cursor` in the scope's order. The four columns don't sort one way, so one
// row-value comparison would skip or repeat a fork's copies.
function after(scope: DeltaLogScope, cursor: DeltaLogCursor): SQL {
  const { createdAt, logPosition, branchId, id } = cursor
  if (scope.kind === 'branch') return lt(deltas.logPosition, logPosition)
  const sameTime = eq(deltas.createdAt, createdAt)
  const samePosition = eq(deltas.logPosition, logPosition)
  return or(
    lt(deltas.createdAt, createdAt),
    and(sameTime, lt(deltas.logPosition, logPosition)),
    and(sameTime, samePosition, gt(deltas.branchId, branchId)),
    and(sameTime, samePosition, eq(deltas.branchId, branchId), gt(deltas.id, id)),
  ) as SQL
}

// No space in a branch id or a table name, so the join is unambiguous.
const TARGET_KEY = sql`(${deltas.branchId} || ' ' || ${deltas.targetTable} || ' ' || ${deltas.targetId})`

function targetCondition(targets: readonly DeltaLogTarget[]): SQL {
  return inJsonList(
    TARGET_KEY,
    targets.map(({ branchId, table, id }) => `${branchId} ${table} ${id}`),
  )
}

// Updates alone: a delete's payload is the full row, so every path would match it.
function pathCondition(paths: DeltaLogTextMatch['paths']): SQL | undefined {
  const perTable = Object.entries(paths).flatMap(([table, known]) =>
    known == null || known.length === 0
      ? []
      : [and(eq(deltas.targetTable, table), or(...known.map(pathPresent)))],
  )
  return perTable.length === 0 ? undefined : and(eq(deltas.op, 'update'), or(...perTable))
}

// Null when the text matches nothing.
function textCondition({ tables, targets, paths }: DeltaLogTextMatch): SQL | null {
  const matched = or(
    tables.length === 0 ? undefined : inArray(deltas.targetTable, [...tables]),
    targets.length === 0 ? undefined : targetCondition(targets),
    pathCondition(paths),
  )
  return matched ?? null
}

// Null when no row can pass, so the caller reads nothing. Unlike World's History, retrieval bumps
// stay in: the hub lists every delta.
function matching(scope: DeltaLogScope, filters: DeltaLogFilters): SQL[] | null {
  const { sources, tables, since, actionId, text } = filters
  const inScope = scopeCondition(scope)
  if (inScope == null || sources?.length === 0 || tables?.length === 0) return null
  const where = [inScope]
  if (sources != null) where.push(inArray(deltas.source, [...sources]))
  if (tables != null) where.push(inArray(deltas.targetTable, [...tables]))
  if (since != null) where.push(gte(deltas.createdAt, since))
  if (actionId != null) where.push(eq(deltas.actionId, actionId))
  if (text != null) {
    const matched = textCondition(text)
    if (matched == null) return null
    where.push(matched)
  }
  return where
}

/** One page of the scope's deltas that pass the filters, newest first. */
export async function loadDeltaLogPage(
  db: DbCtx['db'],
  { scope, filters, cursor, limit = DELTA_LOG_PAGE_SIZE }: DeltaLogQuery,
): Promise<DeltaLogPage> {
  const where = matching(scope, filters)
  if (where == null) return { rows: [], next: null }
  if (cursor != null) where.push(after(scope, cursor))
  const rows = await db
    .select()
    .from(deltas)
    .where(and(...where))
    .orderBy(...ORDER[scope.kind])
    .limit(limit + 1)
  const page = rows.slice(0, limit)
  const last = page.at(-1)
  return { rows: page, next: rows.length > limit && last != null ? cursorOf(last) : null }
}
