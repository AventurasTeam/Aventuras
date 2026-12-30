import { and, eq, getTableColumns, inArray, ne, sql } from 'drizzle-orm'

import { chunked, deltas, rowsPerInsert, type Delta } from '@/lib/db'

import { isUserOriginatedSource, type DbCtx } from '../types'
import { isPayloadMetaKey } from './delta-encoding'
import {
  EMPTY_HELD_ROWS,
  heldKey,
  loadHeldRows,
  type HeldKey,
  type HeldRowIndex,
} from './held-rows'
import {
  absentRefs,
  columnRefs,
  isPathRef,
  isRefTable,
  pathRefIds,
  pathRefsOf,
  referrersOf,
  type LiveRef,
  type RefColumn,
  type RefPath,
} from './live-refs'
import { resolveByTable } from './registry'
import { ReversalIntegrityError } from './replay-errors'
import { deltaLockKeys, type RowLockKey } from './row-locks'
import { writesOutliving, wroteColumn, wroteField } from './user-precedence'

type ReversalSetFields = Pick<
  ReversalSet,
  'branchId' | 'rows' | 'redoRows' | 'held' | 'refClears' | 'newerHolders'
>

/**
 * A JSON-path ref of a row the reversal keeps that, once the set's undos run, names a row the
 * reversal removes, or one already gone when the undos write that value.
 */
export type RefClear = {
  readonly row: RowRef
  readonly ref: RefPath
  /** The id of the removed or gone `ref.refTable` row it names. */
  readonly removedId: string
}

/** A closed reversal set, built only by selectReversalSet so no path reverses an unclosed one. */
class ReversalSet {
  // A private field makes the type nominal: no literal or spread of a set satisfies it.
  readonly #closed = true
  readonly branchId: string
  /** Every delta the reversal replays then prunes (or re-owns for a kept create), newest-first. */
  readonly rows: readonly Delta[]
  /** The target and what the closure reaches from it, newest-first: what CTRL-Z's redo restores. */
  readonly redoRows: readonly Delta[]
  /** The rows the branch's deletes held when the set was selected. */
  readonly held: HeldRowIndex
  /** The refs the planner nulls, in a live row or a held copy, writing no delta. */
  readonly refClears: readonly RefClear[]
  /** The rows taken for holding the unique key of one the set restores, live or held by a delete. */
  readonly newerHolders: readonly RowRef[]

  constructor(fields: ReversalSetFields) {
    this.branchId = fields.branchId
    this.rows = fields.rows
    this.redoRows = fields.redoRows
    this.held = fields.held
    this.refClears = fields.refClears
    this.newerHolders = fields.newerHolders
  }
}

// Type-only: a value export would let another module construct an unclosed set.
export type { ReversalSet }

declare const countedOnly: unique symbol

/**
 * A set selected with `reversedFirst`. Its ref clears assume deltas still live are gone, so
 * reversing it would null refs CTRL-Z can't restore: only the counting readers take it.
 */
export type CountedReversalSet = ReversalSetFields & { readonly [countedOnly]: true }

/** What the counting readers take: a set to reverse, or one selected only to count. */
export type CountableSet = ReversalSet | CountedReversalSet

export type ReversalSeed = {
  readonly branchId: string
  /** The action being undone, or a path's whole selection. */
  readonly target: readonly Delta[]
  /** Rows reversed because prose moved; redo leaves them and what only they reach to re-derive. */
  readonly sweep?: readonly Delta[]
  /**
   * Deltas another reversal takes back first: ref clears read as after them, the closure doesn't.
   * Types the set as a `CountedReversalSet`, which no reversal takes.
   */
  readonly reversedFirst?: readonly Delta[]
}

export type RowRef = { readonly table: string; readonly id: string }

function idsByTable(rows: readonly RowRef[]): Map<string, string[]> {
  const byTable = new Map<string, string[]>()
  for (const { table, id } of rows) {
    const ids = byTable.get(table)
    if (ids) ids.push(id)
    else byTable.set(table, [id])
  }
  return byTable
}

/** Every create and update of the rows, whatever its source; a delete of one never joins. */
export async function writesTo(
  ctx: DbCtx,
  branchId: string,
  rows: readonly RowRef[],
): Promise<Delta[]> {
  const found: Delta[] = []
  for (const [targetTable, ids] of idsByTable(rows)) {
    for (const chunk of chunked(ids)) {
      const hits = (await ctx.db
        .select()
        .from(deltas)
        .where(
          and(
            eq(deltas.branchId, branchId),
            eq(deltas.targetTable, targetTable),
            inArray(deltas.targetId, chunk),
            ne(deltas.op, 'delete'),
          ),
        )) as Delta[]
      found.push(...hits)
    }
  }
  return found
}

type Referrer = RowRef & { readonly ref: RefColumn; readonly named: string }

/** Live rows on the branch naming any of `rows` through the REF_COLUMNS refs `picks` keeps. */
async function liveReferrers(
  ctx: DbCtx,
  branchId: string,
  rows: readonly RowRef[],
  picks: (ref: RefColumn) => boolean,
): Promise<Referrer[]> {
  const found: Referrer[] = []
  for (const [refTable, ids] of idsByTable(rows)) {
    if (!isRefTable(refTable)) continue
    for (const { table: name, ref } of referrersOf(refTable)) {
      if (!picks(ref)) continue
      // Boot registers every referring table; a test registering a subset skips the rest.
      const entry = resolveByTable(name)
      if (!entry) continue
      const { table, idCol, branchCol } = entry.descriptor
      const columns = getTableColumns(table)
      const column = columns[ref.column]
      const value =
        ref.path === undefined ? sql`${column}` : sql`json_extract(${column}, ${`$.${ref.path}`})`
      for (const chunk of chunked(ids)) {
        const hits = await ctx.db
          .select({ id: idCol, named: value })
          .from(table)
          .where(
            and(
              branchCol ? eq(branchCol, branchId) : undefined,
              inArray(value, chunk),
              ref.when ? eq(columns[ref.when.column], ref.when.value) : undefined,
            ),
          )
        for (const { id, named } of hits)
          if (typeof id === 'string' && typeof named === 'string')
            found.push({ table: name, id, ref, named })
      }
    }
  }
  return found
}

/**
 * A JSON-path ref's id once the set's undos have run, from the oldest set update that changed it
 * and no surviving later write overrode.
 */
type RestoredRef = {
  readonly row: RowRef
  readonly ref: RefPath
  readonly id: string | null
  readonly logPosition: number
}

const restoredKey = (row: RowRef, ref: RefPath) =>
  `${heldKey(row.table, row.id)}:${ref.column}.${ref.path}`

/** The JSON-path refs an update changed, each with the id it replaced. */
function pathUndos(d: Delta): { ref: RefPath; id: string | null }[] {
  if (d.op !== 'update') return []
  return pathRefsOf(d.targetTable).flatMap((ref) => {
    const column = d.undoPayload?.[ref.column]
    if (typeof column !== 'object' || column === null || !Object.hasOwn(column, ref.path)) return []
    const id = (column as Record<string, unknown>)[ref.path]
    return [{ ref, id: typeof id === 'string' ? id : null }]
  })
}

// The newest-first walk applies the oldest update's undo last, unless a surviving later write
// changed that field (generation-pipeline.md → Reverse-replay).
function restoredRefs(
  set: Iterable<Delta>,
  laterEdits: ReadonlyMap<string, readonly Delta[]>,
): Map<string, RestoredRef> {
  const restored = new Map<string, RestoredRef>()
  for (const d of set) {
    const edits = laterEdits.get(d.id) ?? []
    for (const { ref, id } of pathUndos(d)) {
      if (wroteField(edits, d.targetTable, ref.column, [ref.path])) continue
      const row = { table: d.targetTable, id: d.targetId }
      const key = restoredKey(row, ref)
      const seen = restored.get(key)
      if (!seen || d.logPosition < seen.logPosition)
        restored.set(key, { row, ref, id, logPosition: d.logPosition })
    }
  }
  return restored
}

/**
 * Seeded rows a later outside `user_edit` kept by writing a keeping column, each with the keeping
 * columns no such write set, which the planner nulls. Judged from `writes`: a separate read lets a
 * user Save landing between the two join the set and be reversed.
 */
function userKeptRows(
  seedCreates: ReadonlyMap<HeldKey, readonly Delta[]>,
  writes: readonly Delta[],
  seedIds: ReadonlySet<string>,
): Map<HeldKey, readonly string[]> {
  const userWrites = new Map<HeldKey, Delta[]>()
  for (const d of writes) {
    if (d.source !== 'user_edit' || seedIds.has(d.id)) continue
    const key = heldKey(d.targetTable, d.targetId)
    const found = userWrites.get(key)
    if (found) found.push(d)
    else userWrites.set(key, [d])
  }
  const kept = new Map<HeldKey, readonly string[]>()
  for (const [key, creates] of seedCreates) {
    const edits = userWrites.get(key) ?? []
    const keeping = resolveByTable(creates[0].targetTable)?.rowKeepingColumns ?? []
    const keptAll = creates.every((create) => {
      if (isUserOriginatedSource(create.source)) return false
      const later = edits.filter((e) => e.logPosition > create.logPosition)
      return keeping.some((col) => wroteColumn(later, col))
    })
    if (!keptAll) continue
    const first = Math.min(...creates.map((c) => c.logPosition))
    const later = edits.filter((e) => e.logPosition > first)
    kept.set(
      key,
      keeping.filter((col) => !wroteColumn(later, col)),
    )
  }
  return kept
}

// A machine update that wrote only views a kept row's create had its view nulled in: it built on
// the swept fact, so it goes with it, as a removed row's later writes do. Left in the log, its
// undo would write the swept value back.
function onlyNulledViews(delta: Delta, nulled: readonly string[]): boolean {
  if (delta.op !== 'update' || isUserOriginatedSource(delta.source)) return false
  const columns = Object.keys(delta.undoPayload ?? {}).filter((key) => !isPayloadMetaKey(key))
  return columns.length > 0 && columns.every((col) => nulled.includes(col))
}

/** Each row the deltas both create and delete, by its create: absent before their undo and after. */
export function transientRows(rows: readonly Delta[]): ReadonlyMap<HeldKey, Delta> {
  const keyOf = (d: Delta) => heldKey(d.targetTable, d.targetId)
  const deleted = new Set(rows.filter((d) => d.op === 'delete').map(keyOf))
  return new Map(
    rows.filter((d) => d.op === 'create' && deleted.has(keyOf(d))).map((d) => [keyOf(d), d]),
  )
}

const keyText = (columns: readonly string[], row: Readonly<Record<string, unknown>>) =>
  JSON.stringify(columns.map((column) => row[column]))

/**
 * Rows created after a delete in the seed that hold the unique key its undo gives back, live or in
 * a later delete: the restored row can't stand beside one. The key's earlier holders stay.
 */
async function newerKeyHolders(
  ctx: DbCtx,
  branchId: string,
  seed: readonly Delta[],
  held: HeldRowIndex,
): Promise<RowRef[]> {
  const transient = transientRows(seed)
  const restoring = new Map<string, Delta[]>()
  for (const d of seed) {
    if (d.op !== 'delete' || resolveByTable(d.targetTable)?.naturalKey === undefined) continue
    // The planner puts one back for a user view outside the set, but every window with both has it.
    if (transient.has(heldKey(d.targetTable, d.targetId))) continue
    const deletes = restoring.get(d.targetTable)
    if (deletes) deletes.push(d)
    else restoring.set(d.targetTable, [d])
  }
  const found: RowRef[] = []
  for (const [name, deletes] of restoring) {
    const { naturalKey, descriptor } = resolveByTable(name) ?? {}
    if (naturalKey === undefined || descriptor === undefined) continue
    // Each key's oldest delete: the row it restores is the one left at the end.
    const oldest = new Map<string, Delta>()
    for (const d of deletes) {
      const key = keyText(naturalKey, d.undoPayload ?? {})
      const seen = oldest.get(key)
      if (!seen || d.logPosition < seen.logPosition) oldest.set(key, d)
    }
    const { table, branchCol } = descriptor
    const columns = getTableColumns(table)
    const rows: Readonly<Record<string, unknown>>[] = [...held.byRow.values()]
      .filter((h) => h.table === name)
      .map((h) => h.row)
    // Column by column, so a chunk can match a row of no key in it: `oldest` decides.
    for (const chunk of chunked([...oldest.values()], rowsPerInsert(naturalKey.length + 1))) {
      const valuesOf = (column: string) => [...new Set(chunk.map((d) => d.undoPayload?.[column]))]
      rows.push(
        ...(await ctx.db
          .select()
          .from(table)
          .where(
            and(
              branchCol ? eq(branchCol, branchId) : undefined,
              ...naturalKey.map((column) => inArray(columns[column], valuesOf(column))),
            ),
          )),
      )
    }
    const deleteOf = new Map<string, Delta>()
    for (const row of rows) {
      const restoringDelete = oldest.get(keyText(naturalKey, row))
      if (restoringDelete && row.id !== restoringDelete.targetId)
        deleteOf.set(row.id as string, restoringDelete)
    }
    const refs = [...deleteOf.keys()].map((id) => ({ table: name, id }))
    for (const d of await writesTo(ctx, branchId, refs))
      if (d.op === 'create' && d.logPosition > (deleteOf.get(d.targetId)?.logPosition ?? Infinity))
        found.push({ table: name, id: d.targetId })
  }
  return found
}

type Closure = {
  /** Newest-first. */
  readonly rows: readonly Delta[]
  readonly removed: ReadonlyMap<HeldKey, RowRef>
  readonly newerHolders: readonly RowRef[]
}

const NOTHING_CLOSED: Closure = { rows: [], removed: new Map(), newerHolders: [] }

// Fixed point of generation-pipeline.md → Reverse-replay: removed rows, then every row naming one.
async function closeOver(
  ctx: DbCtx,
  branchId: string,
  seed: readonly Delta[],
  held: HeldRowIndex,
  actionId: string,
): Promise<Closure> {
  const set = new Map(seed.map((d) => [d.id, d]))
  const removed = new Map<HeldKey, RowRef>()
  const byReference = new Set<HeldKey>()
  let frontier: RowRef[] = []
  const remove = (row: RowRef, viaReference: boolean) => {
    const key = heldKey(row.table, row.id)
    if (removed.has(key)) return
    const ref = { table: row.table, id: row.id }
    removed.set(key, ref)
    if (viaReference) byReference.add(key)
    frontier.push(ref)
  }
  const isRemoved = (ref: LiveRef) => removed.has(heldKey(ref.table, ref.id))

  const newerHolders = await newerKeyHolders(ctx, branchId, seed, held)
  for (const holder of newerHolders) remove(holder, true)

  const seedIds = new Set(seed.map((d) => d.id))
  let seedCreates = new Map<HeldKey, Delta[]>()
  for (const d of seed) {
    if (d.op !== 'create') continue
    const key = heldKey(d.targetTable, d.targetId)
    // No user view keeps a row whose key the set gives back to an older one.
    if (byReference.has(key)) continue
    const creates = seedCreates.get(key)
    if (creates) creates.push(d)
    else seedCreates.set(key, [d])
    remove({ table: d.targetTable, id: d.targetId }, false)
  }

  while (frontier.length > 0) {
    let round = frontier
    frontier = []
    let writes = await writesTo(ctx, branchId, round)
    // Only the seed's own creates can be kept; a row reached by reference later goes regardless.
    const kept = userKeptRows(seedCreates, writes, seedIds)
    seedCreates = new Map()
    if (kept.size > 0) {
      for (const key of kept.keys()) removed.delete(key)
      round = round.filter(({ table, id }) => !kept.has(heldKey(table, id)))
      writes = writes.filter((d) => {
        const nulled = kept.get(heldKey(d.targetTable, d.targetId))
        return nulled === undefined || onlyNulledViews(d, nulled)
      })
    }
    for (const d of writes) if (!set.has(d.id)) set.set(d.id, d)
    const created = new Set(
      writes.filter((d) => d.op === 'create').map((d) => heldKey(d.targetTable, d.targetId)),
    )
    for (const { table, id } of round) {
      const key = heldKey(table, id)
      if (byReference.has(key) && !created.has(key))
        throw new ReversalIntegrityError('no-create', key, actionId)
    }
    // A JSON-path ref takes nothing: the planner clears it (refClearsOf).
    for (const hit of await liveReferrers(ctx, branchId, round, (ref) => !isPathRef(ref)))
      remove(hit, true)
    for (const { table, id } of round) {
      if (!isRefTable(table)) continue
      for (const named of held.naming(table, id))
        if (columnRefs(named.table, named.row).some(isRemoved)) remove(named, true)
    }
  }
  return {
    rows: [...set.values()].sort((a, b) => b.logPosition - a.logPosition),
    removed,
    newerHolders,
  }
}

type PathRefValue = { readonly row: RowRef; readonly ref: RefPath; readonly id: string | null }

/** The rows and path refs as they stand once the `reversedFirst` deltas are taken back. */
type FirstReversal = {
  readonly ids: ReadonlySet<string>
  /** Rows its creates made, absent after it. */
  readonly created: ReadonlySet<HeldKey>
  /** Rows its deletes removed, present after it. */
  readonly deleted: ReadonlySet<HeldKey>
  /** Each ref its updates moved, at the value it restores. */
  readonly refs: ReadonlyMap<string, RestoredRef>
}

const NO_FIRST_REVERSAL: FirstReversal = {
  ids: new Set(),
  created: new Set(),
  deleted: new Set(),
  refs: new Map(),
}

async function firstReversalOf(ctx: DbCtx, first: readonly Delta[]): Promise<FirstReversal> {
  if (first.length === 0) return NO_FIRST_REVERSAL
  const keysOf = (op: Delta['op']) =>
    new Set(first.filter((d) => d.op === op).map((d) => heldKey(d.targetTable, d.targetId)))
  return {
    ids: new Set(first.map((d) => d.id)),
    created: keysOf('create'),
    deleted: keysOf('delete'),
    refs: restoredRefs(first, await writesOutliving(ctx, first, (d) => pathUndos(d).length > 0)),
  }
}

// generation-pipeline.md → Reverse-replay: a written ref never names a missing row, so a row
// deleted outside the set counts as removed; a row a delete in the set puts back counts present.
async function goneRows(
  ctx: DbCtx,
  branchId: string,
  written: readonly PathRefValue[],
  rows: readonly Delta[],
  removed: ReadonlyMap<HeldKey, RowRef>,
  first: FirstReversal,
): Promise<ReadonlySet<HeldKey>> {
  const reinserted = new Set([
    ...rows.filter((d) => d.op === 'delete').map((d) => heldKey(d.targetTable, d.targetId)),
    ...first.deleted,
  ])
  const gone = new Set<HeldKey>()
  const candidates = written.flatMap(({ ref, id }) => {
    if (id === null) return []
    const key = heldKey(ref.refTable, id)
    if (removed.has(key) || reinserted.has(key)) return []
    if (first.created.has(key)) {
      gone.add(key)
      return []
    }
    return [{ table: ref.refTable, id }]
  })
  for (const { table, id } of await absentRefs(ctx, branchId, candidates))
    gone.add(heldKey(table, id))
  return gone
}

// Later writes the first reversal takes back don't outlive the set's own.
function outlivingFirst(
  laterEdits: ReadonlyMap<string, readonly Delta[]>,
  first: FirstReversal,
): ReadonlyMap<string, readonly Delta[]> {
  if (first.ids.size === 0) return laterEdits
  return new Map(
    [...laterEdits].map(([id, edits]) => [id, edits.filter((e) => !first.ids.has(e.id))]),
  )
}

// Entities go only through their own create, so the fixed point never waits on a clear. Later
// writes are read as the walk reads them, so a clear never undoes a move the walk keeps.
async function refClearsOf(
  ctx: DbCtx,
  branchId: string,
  { rows, removed }: Closure,
  held: HeldRowIndex,
  first: FirstReversal,
): Promise<RefClear[]> {
  const laterEdits = outlivingFirst(
    await writesOutliving(ctx, rows, (d) => pathUndos(d).length > 0),
    first,
  )
  const restored = restoredRefs(rows, laterEdits)
  const unmoved = (row: RowRef, ref: RefPath) => !restored.has(restoredKey(row, ref))
  // What the set's undos write: each moved ref's restored value, and each re-inserted row's refs.
  const written: PathRefValue[] = [
    ...restored.values(),
    ...rows
      .filter((d) => d.op === 'delete')
      .flatMap((d) => {
        const row = { table: d.targetTable, id: d.targetId }
        return pathRefIds(d.targetTable, d.undoPayload ?? {})
          .filter(({ ref }) => unmoved(row, ref))
          .map(({ ref, id }) => ({ row, ref, id }))
      }),
  ]
  const gone = await goneRows(ctx, branchId, written, rows, removed, first)
  const clears = new Map<string, RefClear>()
  const judge = (row: RowRef, ref: RefPath, id: string | null) => {
    if (id === null || removed.has(heldKey(row.table, row.id))) return
    const named = heldKey(ref.refTable, id)
    if (removed.has(named) || gone.has(named))
      clears.set(restoredKey(row, ref), {
        row: { table: row.table, id: row.id },
        ref,
        removedId: id,
      })
  }
  // A row the set moved is judged by where its undos leave it, the rest by the value they hold.
  for (const { row, ref, id } of written) judge(row, ref, id)
  const named = [...removed.values()].filter((row): row is LiveRef => isRefTable(row.table))
  // A live row reads as the first reversal leaves it: gone if it made the row, else at the value
  // it restores where it moved the ref.
  for (const hit of await liveReferrers(ctx, branchId, named, isPathRef)) {
    if (!isPathRef(hit.ref) || !unmoved(hit, hit.ref)) continue
    if (first.created.has(heldKey(hit.table, hit.id))) continue
    if (!first.refs.has(restoredKey(hit, hit.ref))) judge(hit, hit.ref, hit.named)
  }
  for (const { row, ref, id } of first.refs.values())
    if (unmoved(row, ref) && !first.created.has(heldKey(row.table, row.id))) judge(row, ref, id)
  for (const { table, id } of named) {
    for (const copy of held.naming(table, id))
      for (const { ref, id: names } of pathRefIds(copy.table, copy.row))
        if (unmoved(copy, ref)) judge(copy, ref, names)
  }
  return [...clears.values()]
}

// Intersected with ReversalSeed: alone, an all-optional type is weak and rejects a seed without it.
type ReversibleSeed = ReversalSeed & { readonly reversedFirst?: undefined }
type SelectedSet<S extends ReversalSeed> = S extends ReversibleSeed
  ? ReversalSet
  : CountedReversalSet

export function selectReversalSet<S extends ReversalSeed>(
  ctx: DbCtx,
  seed: S,
): Promise<SelectedSet<S>>
export async function selectReversalSet(ctx: DbCtx, seed: ReversalSeed): Promise<CountableSet> {
  const { branchId, target } = seed
  const sweep = seed.sweep ?? []
  const all = [...target, ...sweep]
  const stray = all.find((d) => d.branchId !== branchId)
  if (stray)
    throw new Error(
      `selectReversalSet: delta ${stray.id} is on ${stray.branchId}, not the seed branch ${branchId}`,
    )
  if (all.length === 0)
    return new ReversalSet({
      branchId,
      rows: [],
      redoRows: [],
      held: EMPTY_HELD_ROWS,
      refClears: [],
      newerHolders: [],
    })

  const held = await loadHeldRows(ctx, branchId)
  const { actionId } = all[0]
  const redo =
    target.length > 0 ? await closeOver(ctx, branchId, target, held, actionId) : NOTHING_CLOSED
  const closure =
    sweep.length > 0
      ? await closeOver(ctx, branchId, [...redo.rows, ...sweep], held, actionId)
      : redo
  const refClears = await refClearsOf(
    ctx,
    branchId,
    closure,
    held,
    await firstReversalOf(ctx, seed.reversedFirst ?? []),
  )
  return new ReversalSet({
    branchId,
    rows: closure.rows,
    redoRows: redo.rows,
    held,
    refClears,
    newerHolders: closure.newerHolders,
  })
}

// A row the set restores may name one a delete outside it holds: the planner moves it there.
function deadEndHolders({ rows, held }: ReversalSet): Delta[] {
  const inSet = new Set(rows.map((d) => d.id))
  return [...held.byRow.values()]
    .filter((h) => inSet.has(h.holder.id))
    .flatMap((h) => columnRefs(h.table, h.row))
    .flatMap((ref) => held.byRow.get(heldKey(ref.table, ref.id))?.holder ?? [])
}

/**
 * Row keys for the rows the set writes or clears a ref in, for every delete holding one, and for
 * every delete holding a row one it restores names.
 */
export function reversalLockKeys(set: ReversalSet): RowLockKey[] {
  const written = [
    ...set.rows,
    ...set.refClears.map(({ row }) => ({
      branchId: set.branchId,
      targetTable: row.table,
      targetId: row.id,
    })),
  ]
  const holders = written.flatMap((d) => {
    const held = set.held.byRow.get(heldKey(d.targetTable, d.targetId))
    return held ? [held.holder] : []
  })
  return deltaLockKeys([...written, ...holders, ...deadEndHolders(set)])
}
