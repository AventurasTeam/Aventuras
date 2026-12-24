import { and, eq, getTableColumns, inArray, sql, type SQL, type SQLWrapper } from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'

import { deltas, type DbCtx } from '@/lib/db'

import {
  NAMING_COLUMNS,
  targetKey,
  targetNamer,
  TRANSLATION_TABLES,
  type NamingRow,
  type NamingRows,
} from './delta-target-names'
import { DIFF_TABLE_ROWS } from './diff-walk'
import type { DiffTable } from './field-labels'
import { HELD_BY, inJsonList, type HeldTable } from './link-ends'
import { DIFF_TABLES, isDiffTable } from './prose-fields'

export type DeltaTargetRef = { readonly table: DiffTable; readonly id: string }

/** Every target on the branch with the display name its rows show. */
export type DeltaNameMap = readonly (DeltaTargetRef & { readonly name: string })[]

type Db = DbCtx['db']
type Found = DeltaTargetRef & { readonly row: NamingRow; readonly live: boolean }
type Deleted = DeltaTargetRef & { readonly row: NamingRow; readonly logPosition: number }
type Selected = Readonly<Record<string, unknown>>

const HELD_TABLES = Object.keys(HELD_BY) as HeldTable[]

const keyOf = ({ table, id }: DeltaTargetRef): string => targetKey(table, id)

function idsByTable(refs: readonly DeltaTargetRef[]): ReadonlyMap<DiffTable, readonly string[]> {
  const ids = new Map<DiffTable, string[]>()
  for (const { table, id } of refs) {
    const listed = ids.get(table)
    if (listed === undefined) ids.set(table, [id])
    else listed.push(id)
  }
  return ids
}

function namingRow(table: DiffTable, selected: Selected): NamingRow {
  return Object.fromEntries(NAMING_COLUMNS[table].map((column) => [column, selected[column]]))
}

// `source` is a row as JSON: a delete's payload, or one element of an array it holds.
function extracted(source: SQLWrapper, columns: readonly string[]): Record<string, SQL<unknown>> {
  return Object.fromEntries(
    columns.map((column) => [column, sql<unknown>`json_extract(${source}, ${`$.${column}`})`]),
  )
}

// In each read below, null ids mean the whole branch.
async function liveRows(
  db: Db,
  branchId: string,
  table: DiffTable,
  ids: readonly string[] | null,
): Promise<Found[]> {
  const { table: source, idCol, branchCol } = DIFF_TABLE_ROWS[table]
  const columns = getTableColumns(source)
  const naming: Record<string, SQLiteColumn> = Object.fromEntries(
    NAMING_COLUMNS[table].map((column) => [column, columns[column]]),
  )
  const rows: Selected[] = await db
    .select({ id: idCol, ...naming })
    .from(source)
    .where(and(eq(branchCol, branchId), ids === null ? undefined : inJsonList(idCol, ids)))
  return rows.map((row) => ({
    table,
    id: row.id as string,
    row: namingRow(table, row),
    live: true,
  }))
}

async function ownDeletes(
  db: Db,
  branchId: string,
  ids: ReadonlyMap<DiffTable, readonly string[]> | null,
): Promise<Deleted[]> {
  const tables = ids === null ? DIFF_TABLES : [...ids.keys()]
  const columns = [...new Set(tables.flatMap((table) => NAMING_COLUMNS[table]))]
  const rows = await db
    .select({
      table: deltas.targetTable,
      id: deltas.targetId,
      logPosition: deltas.logPosition,
      ...extracted(deltas.undoPayload, columns),
    })
    .from(deltas)
    .where(
      and(
        eq(deltas.branchId, branchId),
        eq(deltas.op, 'delete'),
        inArray(deltas.targetTable, tables),
        ids === null ? undefined : inJsonList(deltas.targetId, [...ids.values()].flat()),
      ),
    )
  return rows.flatMap((row) =>
    isDiffTable(row.table)
      ? [
          {
            table: row.table,
            id: row.id,
            row: namingRow(row.table, row),
            logPosition: row.logPosition,
          },
        ]
      : [],
  )
}

async function heldCopies(
  db: Db,
  branchId: string,
  table: HeldTable,
  ids: readonly string[] | null,
): Promise<Deleted[]> {
  const { key, holders } = HELD_BY[table]
  const heldId = sql<string>`json_extract(held.value, '$.id')`
  const rows = await db
    .select({
      id: heldId,
      logPosition: deltas.logPosition,
      ...extracted(sql`held.value`, NAMING_COLUMNS[table]),
    })
    .from(deltas)
    .crossJoin(sql`json_each(${deltas.undoPayload}, ${`$.${key}`}) AS held`)
    .where(
      and(
        eq(deltas.branchId, branchId),
        eq(deltas.op, 'delete'),
        inArray(deltas.targetTable, holders),
        ids === null ? undefined : inJsonList(heldId, ids),
      ),
    )
  return rows.map((row) => ({
    table,
    id: row.id,
    row: namingRow(table, row),
    logPosition: row.logPosition,
  }))
}

// Newest first. Sorted here, not in SQL: latestDeletedValues (link-ends.ts) says why.
async function deletedRows(
  db: Db,
  branchId: string,
  targets: readonly DeltaTargetRef[] | null,
): Promise<Deleted[]> {
  if (targets?.length === 0) return []
  const ids = targets === null ? null : idsByTable(targets)
  const held = HELD_TABLES.filter((table) => ids === null || ids.has(table))
  const reads = await Promise.all([
    ownDeletes(db, branchId, ids),
    ...held.map((table) => heldCopies(db, branchId, table, ids?.get(table) ?? null)),
  ])
  return reads.flat().sort((x, y) => y.logPosition - x.logPosition)
}

/** Each target's live row, else the latest copy a delete holds; null targets, the whole branch. */
async function findRows(
  db: Db,
  branchId: string,
  targets: readonly DeltaTargetRef[] | null,
): Promise<Found[]> {
  const ids = targets === null ? null : idsByTable(targets)
  const tables = ids === null ? DIFF_TABLES : [...ids.keys()]
  const live = await Promise.all(
    tables.map((table) => liveRows(db, branchId, table, ids?.get(table) ?? null)),
  )
  const found = new Map(live.flat().map((row) => [keyOf(row), row]))
  const missing = targets?.filter((ref) => !found.has(keyOf(ref))) ?? null
  for (const { table, id, row } of await deletedRows(db, branchId, missing)) {
    const key = targetKey(table, id)
    if (!found.has(key)) found.set(key, { table, id, row, live: false })
  }
  return [...found.values()]
}

/** The rows a row's name reads: a link's two ends, a translation's target, an asset's entry. */
function refsOf({ table, row }: Found): DeltaTargetRef[] {
  const ref = (to: DiffTable, id: unknown): DeltaTargetRef[] =>
    typeof id === 'string' ? [{ table: to, id }] : []
  switch (table) {
    case 'character_relationships':
      return [...ref('entities', row.aId), ...ref('entities', row.bId)]
    case 'happening_involvements':
      return [...ref('entities', row.entityId), ...ref('happenings', row.happeningId)]
    case 'happening_awareness':
      return [...ref('entities', row.characterId), ...ref('happenings', row.happeningId)]
    case 'translations': {
      const tables: Readonly<Record<string, DiffTable | undefined>> = TRANSLATION_TABLES
      const target = typeof row.targetKind === 'string' ? tables[row.targetKind] : undefined
      return target === undefined ? [] : ref(target, row.targetId)
    }
    case 'entry_assets':
      return ref('story_entries', row.entryId)
    default:
      return []
  }
}

const namingRows = (found: readonly Found[]): NamingRows =>
  new Map(found.map(({ table, id, row, live }) => [targetKey(table, id), { row, live }]))

/**
 * The asked targets' naming columns and those of every row their names read; null asks for the
 * whole branch. A target found neither live nor in a delete's payload is absent.
 */
export async function readNamingRows(
  db: Db,
  branchId: string,
  targets: readonly DeltaTargetRef[] | null,
): Promise<NamingRows> {
  if (targets === null) return namingRows(await findRows(db, branchId, null))
  const asked = new Set<string>()
  const found: Found[] = []
  let next = targets
  while (next.length > 0) {
    const fresh = new Map(next.map((ref) => [keyOf(ref), ref]))
    for (const key of asked) fresh.delete(key)
    for (const key of fresh.keys()) asked.add(key)
    const rows = await findRows(db, branchId, [...fresh.values()])
    found.push(...rows)
    next = rows.flatMap(refsOf)
  }
  return namingRows(found)
}

/** The branch's name map, which the free text is matched against. */
export async function loadDeltaNameMap(db: Db, branchId: string): Promise<DeltaNameMap> {
  const found = await findRows(db, branchId, null)
  const nameOf = targetNamer(namingRows(found))
  return found.map(({ table, id }) => ({ table, id, name: nameOf(table, id) }))
}
