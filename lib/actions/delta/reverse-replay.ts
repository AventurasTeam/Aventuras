import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm'
import type { ZodType } from 'zod'

import type { Delta, LocationState, ReversalJournalRow, SqlOp } from '@/lib/db'
import {
  chunked,
  deltas,
  embeddedFieldsForTable,
  isEmbeddedSourceTable,
  reversalJournals,
  rowsPerInsert,
} from '@/lib/db'
import { deepEqual } from '@/lib/deep-equal'
import { logger } from '@/lib/diagnostics'
import { isJsonObject } from '@/lib/json-object'
import { messageOf } from '@/lib/thrown'
import { withPlacement } from '@/lib/world'

import type { DbCtx } from '../types'
import { capturedChildren, capturesTable, vecSweepIdsOps, vecTableLister } from './delete-cascade'
import { applyUndoPayload } from './delta-encoding'
import { deletedRow, heldKey, type HeldKey, type HeldRow } from './held-rows'
import { journalsToDrop, type JournalHead } from './journal-drop'
import { withKeyLocks } from './key-lock'
import { liveLinkFilter, type LiveLinkFilter } from './live-link-filter'
import type { LiveRef, RefPath } from './live-refs'
import {
  editPayloadAt,
  loadChains,
  planOwnWrite,
  undoneList,
  undonePlacement,
  valueAt,
  writesRow,
  type OwnWriteUndo,
  type ReversalChains,
  type SurvivorEdit,
} from './own-write'
import { logRewritten } from './post-commit-hook'
import {
  branchKeyOf,
  resolveByTable,
  whereForDelta,
  type StorePatch,
  type TableEntry,
} from './registry'
import {
  DeltaReplayError,
  ReversalIntegrityError,
  type DescribedReplayError,
} from './replay-errors'
import {
  reversalLockKeys,
  selectReversalSet,
  transientRows,
  writesTo,
  type CountableSet,
  type RefClear,
  type ReversalSet,
  type RowRef,
} from './row-closure'
import { PLACEMENT_PATHS, wroteColumn } from './user-precedence'

export {
  DeltaReplayError,
  ReversalIntegrityError,
  type IntegrityRefusal,
  type ReplayFailureStage,
} from './replay-errors'

/** What the pipeline port needs from a replay failure; `undefined` hands any other error back. */
export function describeDeltaReplayError(e: unknown): DescribedReplayError | undefined {
  if (!(e instanceof DeltaReplayError)) return undefined
  const refusal = e instanceof ReversalIntegrityError ? e.refusal : null
  const rerun = e.rerun === undefined ? {} : { rerun: e.rerun }
  return { detail: messageOf(e.cause), committed: e.committed, refusal, ...rerun }
}

export type PatchEmission = { table: string; branchId: string; patch: StorePatch }

/** Required, so a reversal that must keep redo exact cannot get the prune by omission. */
export type ReversalOptions = {
  /**
   * CTRL-Z and redo: refuse a reversal that would prune a row-keeping row's writes left outside
   * the set, which redo cannot restore.
   */
  keepRedoExact: boolean
}

/** Where a plan writes; only a fork names a branch other than its set's. */
export type PlanTarget = { readonly writeBranchId: string }

export type ReversePlan = {
  /**
   * The undos' row writes, one `undo_payload` write per held delete they change, and the vector
   * sweeps of the rows they delete.
   */
  ops: SqlOp[]
  /**
   * One log write per delta in the set (its prune, or the re-own of a create whose row stays),
   * the prune of each delete outside it whose own row the reversal removes, and the prune of
   * every other write to a row-keeping row the reversal leaves absent.
   */
  pruneOps: SqlOp[]
  patches: PatchEmission[]
  /**
   * Each surviving later delta whose prior value the reversal rewrites, as logged before it, with
   * the payload it writes (generation-pipeline.md → Reverse-replay).
   */
  survivorRewrites: SurvivorRewrite[]
  /** Every delta the prunes remove, whole, as logged before the reversal. */
  prunedDeltas: readonly Delta[]
  /** Creates the reversal re-owns rather than prunes, as logged before. */
  reownedDeltas: readonly Delta[]
  /** Held-delete holders whose undo_payload the ops rewrite, as logged before. */
  rewrittenHolders: readonly Delta[]
  /** reversal_journals rows the planner drops (generation-pipeline.md → Reverse-replay), whole. */
  droppedJournals: readonly ReversalJournalRow[]
  /** Their deletes, apart from pruneOps: a fork's copy omits them. */
  journalOps: readonly SqlOp[]
  /** The plan's writes but the vector sweeps, in `ops`' order. */
  writeOps: readonly SqlOp[]
  /** The vector sweeps of the rows the reversal deletes; `ops` ends with them. */
  sweepOps: readonly SqlOp[]
  /** The re-own of each kept create, apart from the prune deletes `pruneOps` interleaves. */
  reownOps: readonly SqlOp[]
}

export type SurvivorRewrite = { readonly delta: Delta; readonly payload: Record<string, unknown> }

// JSON paths only: the planner never parses a journal's before-images.
async function journalHeadsOf(set: ReversalSet, ctx: DbCtx): Promise<JournalHead[]> {
  return ctx.db
    .select({
      actionId: reversalJournals.actionId,
      chapterId: sql<string>`json_extract(${reversalJournals.journal}, '$.chapterId')`,
      floor: sql<number>`json_extract(${reversalJournals.journal}, '$.floor')`,
    })
    .from(reversalJournals)
    .where(eq(reversalJournals.branchId, set.branchId))
}

// generation-pipeline.md → Reverse-replay: a reversal that would leave a re-run's write-back
// inexact drops its journal, in the planner every reversal shares.
async function journalDropsOf(
  set: ReversalSet,
  ctx: DbCtx,
  heads: readonly JournalHead[],
  touched: { removed: readonly Delta[]; rewritten: readonly Delta[] },
  writeBranchId: string,
): Promise<Pick<ReversePlan, 'droppedJournals' | 'journalOps'>> {
  if (heads.length === 0) return { droppedJournals: [], journalOps: [] }
  // Only a set that removes a delta of a group can empty it; the read has no action_id index.
  const emptiable = heads
    .filter((head) => touched.removed.some((d) => d.actionId === head.actionId))
    .map((head) => head.actionId)
  const groupRows =
    emptiable.length === 0
      ? []
      : ((await ctx.db
          .select()
          .from(deltas)
          .where(
            and(eq(deltas.branchId, set.branchId), inArray(deltas.actionId, emptiable)),
          )) as Delta[])
  const groups = new Map<string, Delta[]>()
  for (const d of groupRows) {
    const group = groups.get(d.actionId)
    if (group) group.push(d)
    else groups.set(d.actionId, [d])
  }
  const dropped = journalsToDrop({ heads, groups, ...touched }).map((head) => head.actionId)
  if (dropped.length === 0) return { droppedJournals: [], journalOps: [] }
  const droppedOn = (branchId: string) =>
    and(eq(reversalJournals.branchId, branchId), inArray(reversalJournals.actionId, dropped))
  return {
    droppedJournals: (await ctx.db
      .select()
      .from(reversalJournals)
      .where(droppedOn(set.branchId))) as ReversalJournalRow[],
    journalOps: [ctx.db.delete(reversalJournals).where(droppedOn(writeBranchId)).toSQL()],
  }
}

/**
 * The reversal of a closed set, unexecuted, for a caller committing it inside its own transaction.
 * Ops and prunes stay separate: their order against the caller's ops is the caller's call. The
 * prunes leave gaps in log_position (data-model.md → Entry mutability & rollback). It reads the
 * set's branch and writes `target`'s, the set's own when none is named.
 */
export async function buildReverseAndPrunePlan(
  set: ReversalSet,
  ctx: DbCtx,
  options: ReversalOptions,
  target?: PlanTarget,
): Promise<ReversePlan> {
  const writeBranchId = target?.writeBranchId ?? set.branchId
  const heads = await journalHeadsOf(set, ctx)
  const built = await buildUndoOps(set, ctx, options, writeBranchId)
  const loggedRow = (id: string) => and(eq(deltas.branchId, writeBranchId), eq(deltas.id, id))
  const reownOrPrune = (r: Delta): SqlOp => {
    const keptBy = built.reowned.get(r.id)
    return keptBy === undefined
      ? ctx.db.delete(deltas).where(loggedRow(r.id)).toSQL()
      : ctx.db
          .update(deltas)
          .set({ source: 'user_edit', entryId: null, actionId: keptBy })
          .where(loggedRow(r.id))
          .toSQL()
  }
  const logged = [...set.rows, ...built.prunedHolders, ...built.strandedWrites]
  const prunedDeltas = logged.filter((d) => !built.reowned.has(d.id))
  const reownedDeltas = logged.filter((d) => built.reowned.has(d.id))
  const journals = await journalDropsOf(
    set,
    ctx,
    heads,
    {
      removed: [...prunedDeltas, ...reownedDeltas],
      rewritten: [...built.rewrittenHolders, ...built.survivorRewrites.map(({ delta }) => delta)],
    },
    writeBranchId,
  )
  return {
    ops: [...built.writeOps, ...built.sweepOps],
    pruneOps: logged.map(reownOrPrune),
    patches: built.patches,
    survivorRewrites: built.survivorRewrites,
    prunedDeltas,
    reownedDeltas,
    rewrittenHolders: built.rewrittenHolders,
    droppedJournals: journals.droppedJournals,
    journalOps: journals.journalOps,
    writeOps: built.writeOps,
    sweepOps: built.sweepOps,
    reownOps: reownedDeltas.map(reownOrPrune),
  }
}

export function emitPatches(patches: readonly PatchEmission[]): void {
  for (const p of patches) resolveByTable(p.table)?.patcher?.(p.branchId, p.patch)
}

// Only once committed: a drop rolled back drops nothing.
function logCommittedDrops(plan: ReversePlan, branchId: string, actionId: string): void {
  if (plan.droppedJournals.length === 0) return
  logger.debug(
    'action_layer.rerun_journal_dropped',
    { branchId, journals: plan.droppedJournals.map((j) => j.actionId) },
    { actionId },
  )
}

function emitCommittedPatches(patches: readonly PatchEmission[], actionId: string): void {
  try {
    emitPatches(patches)
  } catch (e) {
    throw new DeltaReplayError('Post-commit patch sync failed', {
      cause: e,
      actionId,
      stage: 'store-sync',
    })
  }
}

// Membership only, never a value compare: an undo restores a prior value by
// construction, and a degenerate value-equal undo costs one revalidation hash.
function undoDirtiesVector(targetTable: string, payloadKeys: readonly string[]): boolean {
  const fields = embeddedFieldsForTable(targetTable)
  return fields !== undefined && payloadKeys.some((key) => fields.includes(key))
}

type HeldCopy = {
  readonly held: HeldRow
  /** The held row with the undos applied so far; written back into the holder's payload. */
  readonly row: Record<string, unknown>
  /** Stripped from the payload (captured), or pruning the holder (target). */
  removed: boolean
  /** Removed by its create's undo, so an older undo in the set cannot bring it back. */
  removedByCreate: boolean
  /** A link this walk left out, which the holder's logged payload lacks. */
  readonly adopted: boolean
}

/**
 * A row as the newest-first walk has left it. `missing`: absent when first read, or left out by its
 * delete's undo, its far end gone. `deleted`: a create's undo here removed it. `tombstoned`: an undo
 * here left it keeping nothing, so it is deleted but its row kept, for an older undo giving back a
 * row-keeping column to re-insert.
 */
type RowState = {
  readonly ref: RowRef
  /** Same-row undos (even disjoint JSON sub-keys) compose on this copy, not via a stale base. */
  row: Record<string, unknown>
  presence: 'live' | 'missing' | 'deleted' | 'tombstoned'
}

// A tombstone isn't absent: an older undo in the walk may still re-insert it.
function isAbsent(state: RowState): boolean {
  return state.presence === 'missing' || state.presence === 'deleted'
}

// A row-keeping row this reversal deletes; a later re-insert in the walk takes it back.
function endsAbsent(state: RowState): boolean {
  return (
    (state.presence === 'deleted' || state.presence === 'tombstoned') &&
    resolveByTable(state.ref.table)?.rowKeepingColumns !== undefined
  )
}

type BuiltUndo = {
  /** Every op but the vector sweeps, in the walk's order. */
  writeOps: SqlOp[]
  sweepOps: SqlOp[]
  patches: PatchEmission[]
  /** Kept create's delta id → the action of the oldest user write that kept its row. */
  reowned: Map<string, string>
  prunedHolders: Delta[]
  /** Writes outside the set to a row-keeping row the reversal leaves absent. */
  strandedWrites: Delta[]
  survivorRewrites: SurvivorRewrite[]
  /** The holders whose payload the walk's held copies rewrite, as logged before. */
  rewrittenHolders: Delta[]
}

// A null partial on a schema-backed column means the column itself was null pre-change — no
// field-wise overlay can express that, so it takes the whole-value restore a scalar column takes.
function undoneValue(schema: ZodType | undefined, partial: unknown, current: unknown): unknown {
  return schema && partial !== null
    ? applyUndoPayload(
        schema,
        (current as Record<string, unknown>) ?? {},
        partial as Record<string, unknown>,
      )
    : partial
}

// A place's parent and unplaced mark restore as one field: the clear logs nothing, so a
// parent-only partial can land on a place it unplaced.
export function undoneColumn(
  entry: TableEntry,
  col: string,
  partial: unknown,
  current: unknown,
): unknown {
  const undone = undoneValue(entry.columnSchemas[col], partial, current)
  if (entry.table !== 'entities' || col !== 'state') return undone
  if (!isJsonObject(partial) || !isJsonObject(undone)) return undone
  if (!PLACEMENT_PATHS.some((key) => Object.hasOwn(partial, key))) return undone
  return withPlacement(undone as LocationState, undonePlacement(partial))
}

function rebuiltPayload(holder: Delta, copies: readonly HeldCopy[]): Record<string, unknown> {
  const original = holder.undoPayload ?? {}
  const target = copies.find((c) => c.held.place === 'target')
  const payload: Record<string, unknown> = { ...original, ...target?.row }
  const byRow = new Map(copies.map((c) => [heldKey(c.held.table, c.held.id), c]))
  const { children, cascadeKeys } = capturedChildren(
    resolveByTable(holder.targetTable)?.cascade,
    original,
  )
  children.forEach(({ table, rows }, i) => {
    const key = cascadeKeys[i]
    // A payload predating a cascade table stays without it.
    if (!Object.hasOwn(original, key)) return
    const held = rows.flatMap((row) => {
      const copy = byRow.get(heldKey(table, row.id as string))
      if (copy === undefined) return [row]
      return copy.removed ? [] : [copy.row]
    })
    const adopted = copies.filter((c) => c.adopted && !c.removed && c.held.table === table)
    payload[key] = [...held, ...adopted.map((c) => c.row)]
  })
  return payload
}

// A delete whose own row is removed is pruned, not rewritten; any strip or patch on it goes too.
function settleHeldCopies(
  copies: ReadonlyMap<string, HeldCopy>,
  ctx: DbCtx,
  writeBranchId: string,
): {
  payloadOps: SqlOp[]
  pruned: Delta[]
  rewritten: Map<string, Record<string, unknown>>
  rewrittenHolders: Delta[]
} {
  const byHolder = new Map<string, HeldCopy[]>()
  for (const copy of copies.values()) {
    const group = byHolder.get(copy.held.holder.id)
    if (group) group.push(copy)
    else byHolder.set(copy.held.holder.id, [copy])
  }
  const payloadOps: SqlOp[] = []
  const pruned: Delta[] = []
  const rewritten = new Map<string, Record<string, unknown>>()
  const rewrittenHolders: Delta[] = []
  for (const group of byHolder.values()) {
    const { holder } = group[0].held
    if (group.some((c) => c.held.place === 'target' && c.removed)) {
      pruned.push(holder)
      continue
    }
    const payload = rebuiltPayload(holder, group)
    rewritten.set(holder.id, payload)
    rewrittenHolders.push(holder)
    payloadOps.push(
      ctx.db
        .update(deltas)
        .set({ undoPayload: payload })
        .where(and(eq(deltas.branchId, writeBranchId), eq(deltas.id, holder.id)))
        .toSQL(),
    )
  }
  return { payloadOps, pruned, rewritten, rewrittenHolders }
}

// A write left targeting a gone row would CTRL-Z to nothing. Redo restores none of them, so CTRL-Z
// and redo refuse rather than prune (generation-pipeline.md → Reverse-replay).
async function strandedWritesOf(
  ctx: DbCtx,
  set: ReversalSet,
  { rowStates, heldCopies, skipped }: Pick<UndoWalk, 'rowStates' | 'heldCopies' | 'skipped'>,
): Promise<Delta[]> {
  const removedRows = [
    ...skipped,
    ...[...rowStates.values()].filter(endsAbsent).map((state) => state.ref),
    ...[...heldCopies.values()]
      .filter((c) => c.removed && resolveByTable(c.held.table)?.rowKeepingColumns)
      .map((c) => ({ table: c.held.table, id: c.held.id })),
  ]
  if (removedRows.length === 0) return []
  const inSet = new Set(set.rows.map((d) => d.id))
  return (await writesTo(ctx, set.branchId, removedRows)).filter((d) => !inSet.has(d.id))
}

function namesId(value: unknown, id: string): boolean {
  if (value === id) return true
  if (Array.isArray(value)) return value.some((item) => namesId(item, id))
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).some((item) => namesId(item, id))
  )
}

// edge-cases.md → Schema: an entity's collision partner is a plain id outside the reference
// registry, so a gone partner is dormant, never a reason to refuse.
function referencingPayload(d: Delta, rewritten: ReadonlyMap<string, Record<string, unknown>>) {
  const payload = rewritten.get(d.id) ?? d.undoPayload
  if (d.targetTable !== 'entities' || payload == null) return payload
  const { nameCollisionPartnerId: _partner, ...rest } = payload
  return rest
}

// generation-pipeline.md → Reverse-replay: a later CTRL-Z of the pruned delete's group would
// restore a dead id. A group-mate this plan rewrites is read as rewritten.
async function refuseWriteBack(
  ctx: DbCtx,
  set: ReversalSet,
  pruned: readonly Delta[],
  rewritten: ReadonlyMap<string, Record<string, unknown>>,
  stranded: readonly Delta[],
): Promise<void> {
  if (pruned.length === 0) return
  const settled = new Set([...set.rows, ...pruned, ...stranded].map((d) => d.id))
  const actionIds = [...new Set(pruned.map((d) => d.actionId))]
  for (const chunk of chunked(actionIds)) {
    const group = (await ctx.db
      .select()
      .from(deltas)
      .where(and(eq(deltas.branchId, set.branchId), inArray(deltas.actionId, chunk)))) as Delta[]
    for (const holder of pruned) {
      const hit = group.find(
        (d) =>
          d.actionId === holder.actionId &&
          !settled.has(d.id) &&
          namesId(referencingPayload(d, rewritten), holder.targetId),
      )
      if (hit)
        throw new ReversalIntegrityError(
          'write-back',
          `${holder.targetTable}:${holder.targetId} is named by delta ${hit.id}`,
          set.rows[0]?.actionId ?? 'reversal',
        )
    }
  }
}

function keepsNothing(entry: TableEntry, row: Record<string, unknown>): boolean {
  const keeping = entry.rowKeepingColumns
  return keeping !== undefined && keeping.every((col) => row[col] == null)
}

/** The reversal planned so far, which every undo arm reads and extends. */
type UndoWalk = {
  readonly ctx: DbCtx
  readonly set: ReversalSet
  /** The set's branch, where `rowTargetOf` reads each row; the other reads take `set.branchId`. */
  readonly readBranchId: string
  /** Every op's branch: the set's own, or a fork's new branch (C1). */
  readonly writeBranchId: string
  readonly inSet: ReadonlySet<string>
  readonly rowStates: Map<string, RowState>
  /** Links the live-link filter left out: absent once the plan has run. */
  readonly leftOut: Set<HeldKey>
  /** The left-out links no delete took in, so their other writes are pruned. */
  readonly skipped: RowRef[]
  // A row a delete outside the set holds takes its undo on that delete's payload copy; a
  // holder inside the set is newer, so its undo has already put the row back.
  readonly heldCopies: Map<string, HeldCopy>
  readonly ops: SqlOp[]
  readonly patches: PatchEmission[]
  // The create goes to the oldest user write that kept its row (the last a newest-first CTRL-Z
  // reaches); pruned, the row's next reversal by reference would find no create and refuse.
  readonly reowned: Map<string, string>
  // Vectors carry no deltas, so the closure can't reach them (retrieval.md → Compute lifecycle).
  readonly swept: Map<string, { table: string; branchId: string; ids: string[] }>
  readonly chains: ReversalChains
  /** Survivors' payloads as the walk's rewrites leave them, by delta id. */
  readonly survivors: Map<string, SurvivorRewrite>
}

/** A row the plan writes on the write branch, read as the read branch holds it. */
type RowTarget = {
  readonly ref: RowRef
  /** The write branch, which the key, ops and patches name. */
  readonly branchId: string
  readonly entry: TableEntry
  readonly where: ReturnType<typeof whereForDelta>
  /** The row on the read branch; only `rowStateOf` reads it. */
  readonly readWhere: ReturnType<typeof whereForDelta>
  /** The key `UndoWalk.rowStates` holds the row under. */
  readonly key: string
}

type UndoTarget = RowTarget & { readonly delta: Delta }

function rowKey(table: string, branchId: string, id: string): string {
  return `${table}:${branchId}:${id}`
}

function tableEntryOf(table: string): TableEntry {
  const entry = resolveByTable(table)
  if (!entry) throw new Error(`reverse-replay: unknown target_table ${table}`)
  return entry
}

function rowTargetOf(
  walk: Pick<UndoWalk, 'readBranchId' | 'writeBranchId'>,
  table: string,
  id: string,
): RowTarget {
  const entry = tableEntryOf(table)
  const { readBranchId, writeBranchId } = walk
  // With no branch column the where is the id alone, so the write would land on the read branch.
  if (writeBranchId !== readBranchId && entry.descriptor.branchCol === undefined)
    throw new Error(`reverse-replay: ${table} has no branch column to write ${writeBranchId} by`)
  return {
    ref: { table, id },
    branchId: writeBranchId,
    entry,
    where: whereForDelta(entry.descriptor, { branchId: writeBranchId, targetId: id }),
    readWhere: whereForDelta(entry.descriptor, { branchId: readBranchId, targetId: id }),
    key: rowKey(table, writeBranchId, id),
  }
}

// From the walk, never the delta's branch: a fork reads the parent and writes the child.
function undoTargetOf(
  walk: Pick<UndoWalk, 'readBranchId' | 'writeBranchId'>,
  delta: Delta,
): UndoTarget {
  return { ...rowTargetOf(walk, delta.targetTable, delta.targetId), delta }
}

async function rowStateOf(walk: UndoWalk, target: RowTarget): Promise<RowState> {
  const known = walk.rowStates.get(target.key)
  if (known) return known
  const [current] = (await walk.ctx.db
    .select()
    .from(target.entry.descriptor.table)
    .where(target.readWhere)) as Record<string, unknown>[]
  const state: RowState = {
    ref: target.ref,
    row: { ...(current ?? {}) },
    presence: current ? 'live' : 'missing',
  }
  walk.rowStates.set(target.key, state)
  return state
}

async function heldCopyOf(walk: UndoWalk, target: RowTarget): Promise<HeldCopy | undefined> {
  const heldId = heldKey(target.ref.table, target.ref.id)
  const known = walk.heldCopies.get(heldId)
  if (known) return known
  const held = walk.set.held.byRow.get(heldId)
  if (!held || walk.inSet.has(held.holder.id)) return undefined
  if (!isAbsent(await rowStateOf(walk, target))) return undefined
  return holdCopy(walk, held, false)
}

function holdCopy(walk: UndoWalk, held: HeldRow, adopted: boolean): HeldCopy {
  const copy = { held, row: { ...held.row }, removed: false, removedByCreate: false, adopted }
  walk.heldCopies.set(heldKey(held.table, held.id), copy)
  return copy
}

function emitUpdate(
  walk: UndoWalk,
  { ref, branchId, entry, where }: RowTarget,
  restored: Record<string, unknown>,
  row: Record<string, unknown>,
): void {
  // Revalidation (app-deps.ts) only clears this flag — setting it dirty here self-corrects.
  if (undoDirtiesVector(ref.table, Object.keys(restored))) {
    restored.embeddingStale = 1
    row.embeddingStale = 1
  }
  walk.ops.push(walk.ctx.db.update(entry.descriptor.table).set(restored).where(where).toSQL())
  walk.patches.push({
    table: ref.table,
    branchId,
    patch: { op: 'update', id: ref.id, columns: restored },
  })
}

function emitDelete(walk: UndoWalk, { ref, branchId, entry, where }: RowTarget): void {
  walk.ops.push(walk.ctx.db.delete(entry.descriptor.table).where(where).toSQL())
  walk.patches.push({ table: ref.table, branchId, patch: { op: 'delete', id: ref.id } })
}

function emitInsert(
  walk: UndoWalk,
  { ref, branchId, entry }: RowTarget,
  row: Record<string, unknown>,
): void {
  // A copied payload names the branch that wrote it; drizzle drops a `branch_id` key, so the
  // table's own branch key carries the branch the plan writes.
  const branchKey = branchKeyOf(entry.descriptor)
  if (branchKey !== undefined) row[branchKey] = branchId
  // A deleted row's flag was accurate when it went, but an embedder swap since then re-embeds
  // only LIVE rows, so the vector can be gone while it reads clean.
  if (isEmbeddedSourceTable(ref.table)) row.embeddingStale = 1
  walk.ops.push(walk.ctx.db.insert(entry.descriptor.table).values(row).toSQL())
  walk.patches.push({
    table: ref.table,
    branchId,
    patch: { op: 'create', id: ref.id, row: { ...row } },
  })
}

// No child-row cascade: a child goes only through its own create, which the closure
// (row-closure.ts) puts in the set.
async function undoCreate(
  walk: UndoWalk,
  target: UndoTarget,
  userEdits: readonly Delta[],
): Promise<void> {
  const { delta, entry } = target
  const copy = await heldCopyOf(walk, target)
  if (copy) {
    undoHeldCreate(walk, target, copy, userEdits)
    return
  }
  const keeping = entry.rowKeepingColumns ?? []
  const userKept = keeping.filter((col) => wroteColumn(userEdits, col))
  if (userKept.length > 0) {
    const { row } = await rowStateOf(walk, target)
    const restored: Record<string, unknown> = {}
    for (const col of keeping) {
      if (!userKept.includes(col) && row[col] != null) restored[col] = null
    }
    if (userKept.some((col) => row[col] != null)) {
      Object.assign(row, restored)
      if (Object.keys(restored).length > 0) emitUpdate(walk, target, restored, row)
      walk.reowned.set(delta.id, oldestKeepingWrite(userEdits, userKept).actionId)
      return
    }
  }
  walk.rowStates.set(target.key, { ref: target.ref, row: {}, presence: 'deleted' })
  emitDelete(walk, target)
  if (isEmbeddedSourceTable(delta.targetTable)) {
    const sweepKey = `${delta.targetTable}:${target.branchId}`
    const sweep = walk.swept.get(sweepKey) ?? {
      table: delta.targetTable,
      branchId: target.branchId,
      ids: [],
    }
    sweep.ids.push(delta.targetId)
    walk.swept.set(sweepKey, sweep)
  }
}

// The live arm's row-keeping exemption, on the payload copy.
function undoHeldCreate(
  walk: UndoWalk,
  { delta, entry }: UndoTarget,
  copy: HeldCopy,
  userEdits: readonly Delta[],
): void {
  const keeping = entry.rowKeepingColumns ?? []
  const userKept = keeping.filter((col) => wroteColumn(userEdits, col))
  copy.removed = !userKept.some((col) => copy.row[col] != null)
  copy.removedByCreate = copy.removed
  if (copy.removed) return
  for (const col of keeping) if (!userKept.includes(col)) copy.row[col] = null
  walk.reowned.set(delta.id, oldestKeepingWrite(userEdits, userKept).actionId)
}

// The delete outside the set that holds the row, or that this walk has moved it to.
function holderOutsideSet(walk: UndoWalk, key: HeldKey): Delta | undefined {
  const holder = (walk.heldCopies.get(key)?.held ?? walk.set.held.byRow.get(key))?.holder
  return holder && !walk.inSet.has(holder.id) ? holder : undefined
}

// The oldest delete holding a dead end, as its cascade would have captured the link: from a newer
// one, that one's CTRL-Z would have to move it on. None if some end is in no delete.
function adopterOf(walk: UndoWalk, table: string, deadEnds: readonly LiveRef[]): Delta | undefined {
  const holders = deadEnds.map((ref) => holderOutsideSet(walk, heldKey(ref.table, ref.id)))
  const [oldest] = holders
    .filter((holder) => holder !== undefined)
    .sort((a, b) => a.logPosition - b.logPosition)
  if (oldest === undefined || holders.includes(undefined)) return undefined
  const cascade = resolveByTable(oldest.targetTable)?.cascade
  return capturesTable(cascade, oldest.undoPayload ?? {}, table) ? oldest : undefined
}

function leaveOut(
  walk: UndoWalk,
  table: string,
  row: Record<string, unknown>,
  deadEnds: readonly LiveRef[],
): void {
  const id = row.id as string
  walk.leftOut.add(heldKey(table, id))
  const holder = adopterOf(walk, table, deadEnds)
  if (holder === undefined) walk.skipped.push({ table, id })
  else holdCopy(walk, { table, id, holder, place: 'captured', row }, true)
}

function undoDelete(walk: UndoWalk, target: UndoTarget, liveLinks: LiveLinkFilter): void {
  const { delta, entry } = target
  const full = (delta.undoPayload ?? {}) as Record<string, unknown>
  const { children: captured, cascadeKeys } = capturedChildren(entry.cascade, full)

  const rowData = deletedRow(full, cascadeKeys)
  const deadEnds = liveLinks.deadEnds(delta.branchId, delta.targetTable, rowData)
  const keepsRow = deadEnds.length === 0
  // First, so the rows it captured find where it went.
  if (!keepsRow) {
    walk.rowStates.set(target.key, { ref: target.ref, row: {}, presence: 'missing' })
    leaveOut(walk, delta.targetTable, rowData, deadEnds)
  }
  const children = keepsRow ? liveLinks.keptChildren(delta.branchId, captured) : []
  const kept = new Set(children.flatMap((child) => child.rows))
  for (const { table, rows } of captured)
    for (const row of rows)
      if (!kept.has(row)) leaveOut(walk, table, row, liveLinks.deadEnds(delta.branchId, table, row))
  if (!keepsRow) return
  emitInsert(walk, target, rowData)
  walk.rowStates.set(target.key, { ref: target.ref, row: { ...rowData }, presence: 'live' })

  for (const { table: childTableName, rows: childRows } of children) {
    // drizzle's values() throws on an empty array, so an empty child set must
    // never reach it — a domain declaring one is saying "nothing to restore".
    if (childRows.length === 0) continue
    const childEntry = resolveByTable(childTableName)
    if (!childEntry) throw new Error(`reverse-replay: unknown child table ${childTableName}`)
    const { table: childTable } = childEntry.descriptor
    const childKey = branchKeyOf(childEntry.descriptor)
    const embedded = isEmbeddedSourceTable(childTableName)
    // Copies: payload row objects are shared with the set's deltas, redo snapshots and journals.
    const restoredChildren: Record<string, unknown>[] = childRows.map((childRow) => ({
      ...childRow,
      ...(childKey === undefined ? {} : { [childKey]: target.branchId }),
      ...(embedded ? { embeddingStale: 1 } : {}),
    }))
    // A wide child table × large row count can overrun SQLite's per-statement bind cap —
    // chunk by the table's full column count, an upper bound on drizzle's binds per row.
    const chunkSize = rowsPerInsert(Object.keys(getTableColumns(childTable)).length)
    for (let i = 0; i < restoredChildren.length; i += chunkSize) {
      walk.ops.push(
        walk.ctx.db
          .insert(childTable)
          .values(restoredChildren.slice(i, i + chunkSize))
          .toSQL(),
      )
    }
    for (const childRow of restoredChildren) {
      const id = childRow.id as string
      // Seeded so an older undo on the child composes onto the restored row.
      walk.rowStates.set(rowKey(childTableName, target.branchId, id), {
        ref: { table: childTableName, id },
        row: { ...childRow },
        presence: 'live',
      })
      walk.patches.push({
        table: childTableName,
        branchId: target.branchId,
        patch: { op: 'create', id, row: childRow },
      })
    }
  }
}

// The undone lists and count land on the row as it stands, the scalar partial through its schema.
function restoredColumns(
  entry: TableEntry,
  undo: OwnWriteUndo,
  row: Record<string, unknown>,
): Record<string, unknown> {
  const partials: Record<string, unknown> = { ...undo.restorable }
  const restored: Record<string, unknown> = {}
  for (const listUndo of undo.lists) {
    const { column, path = [] } = listUndo.list
    const value = undoneList(valueAt(row, column, path), listUndo)
    if (path.length === 0) {
      restored[column] = value
      continue
    }
    // A column restored whole to null takes its lists with it, and a null one holds none to undo.
    if (partials[column] === null || !isJsonObject(row[column])) continue
    const partial = isJsonObject(partials[column]) ? { ...partials[column] } : {}
    if (editPayloadAt({ [column]: partial }, column, path, () => value)) partials[column] = partial
  }
  for (const [col, partial] of Object.entries(partials))
    restored[col] = undoneColumn(entry, col, partial, row[col])
  if (undo.count) {
    const current = row[undo.count.column]
    if (typeof current === 'number')
      restored[undo.count.column] = Math.max(0, current + undo.count.shift)
  }
  return restored
}

function recordEdits(walk: UndoWalk, edits: readonly SurvivorEdit[]): void {
  for (const { survivor, column, path, edit } of edits) {
    const known = walk.survivors.get(survivor.id)
    const rewrite = known ?? {
      delta: survivor,
      payload: JSON.parse(JSON.stringify(survivor.undoPayload ?? {})) as Record<string, unknown>,
    }
    if (editPayloadAt(rewrite.payload, column, path, edit) && !known)
      walk.survivors.set(survivor.id, rewrite)
  }
}

async function undoUpdate(walk: UndoWalk, target: UndoTarget): Promise<void> {
  const { delta, entry } = target
  const undo = await planOwnWrite(walk.chains, entry, delta)
  recordEdits(walk, undo.edits)
  if (!writesRow(undo)) return
  const copy = await heldCopyOf(walk, target)
  if (copy) {
    undoHeldUpdate(entry, copy, undo)
    return
  }
  const state = await rowStateOf(walk, target)
  const { row } = state
  const restored = restoredColumns(entry, undo, row)
  // A list or count a broken chain left nothing to undo on writes nothing, not an empty SET.
  if (Object.keys(restored).length === 0) return
  Object.assign(row, restored) // thread into the working copy for later-in-DESC undos
  const keepsNone = keepsNothing(entry, row)
  if (state.presence === 'tombstoned') {
    if (keepsNone) return
    state.presence = 'live'
    emitInsert(walk, target, row)
  } else if (keepsNone && !isAbsent(state)) {
    state.presence = 'tombstoned'
    emitDelete(walk, target)
  } else emitUpdate(walk, target, restored, row)
}

function undoHeldUpdate(entry: TableEntry, copy: HeldCopy, undo: OwnWriteUndo): void {
  if (copy.removedByCreate) return
  Object.assign(copy.row, restoredColumns(entry, undo, copy.row))
  copy.removed = keepsNothing(entry, copy.row)
}

/** An entity's `state` with a JSON-path ref nulled; a place cleared of its parent is unplaced. */
export function stateWithRefCleared(state: unknown, ref: RefPath): Record<string, unknown> {
  const current = (state ?? {}) as Record<string, unknown>
  if (ref.path !== 'parent_location_id') return { ...current, [ref.path]: null }
  return withPlacement(current as LocationState, { kind: 'unplaced' })
}

// As World's delete of the named row leaves the row: kept, a place unplaced, a member factionless.
async function clearRef(walk: UndoWalk, { row, ref }: RefClear): Promise<void> {
  const target = rowTargetOf(walk, row.table, row.id)
  const cleared = (column: unknown) => stateWithRefCleared(column, ref)
  const state = await rowStateOf(walk, target)
  if (state.presence === 'live') {
    const restored = { [ref.column]: cleared(state.row[ref.column]) }
    Object.assign(state.row, restored)
    emitUpdate(walk, target, restored, state.row)
    return
  }
  const copy = await heldCopyOf(walk, target)
  if (copy && !copy.removed) copy.row[ref.column] = cleared(copy.row[ref.column])
}

// Every undo yields to a surviving later write and rewrites what survives it; a machine create
// keeps its row only for the user's (generation-pipeline.md → Reverse-replay).
async function buildUndoOps(
  set: ReversalSet,
  ctx: DbCtx,
  options: ReversalOptions,
  writeBranchId: string,
): Promise<BuiltUndo> {
  const walk: UndoWalk = {
    ctx,
    set,
    readBranchId: set.branchId,
    writeBranchId,
    inSet: new Set(set.rows.map((r) => r.id)),
    rowStates: new Map(),
    leftOut: new Set(),
    skipped: [],
    heldCopies: new Map(),
    ops: [],
    patches: [],
    reowned: new Map(),
    swept: new Map(),
    chains: await loadChains(set, ctx),
    survivors: new Map(),
  }
  const listVecTables = vecTableLister(ctx)
  const liveLinks = await liveLinkFilter(set.rows, ctx, ({ table, id }) => {
    if (walk.leftOut.has(heldKey(table, id))) return 'left-out'
    const state = walk.rowStates.get(rowKey(table, writeBranchId, id))
    return state?.presence === 'live' ? 'restored' : undefined
  })

  const transient = transientRows(set.rows)
  for (const delta of set.rows) {
    const target = undoTargetOf(walk, delta)
    // Put back by its delete's undo, it could meet a surviving row that holds its unique key.
    const create =
      target.entry.naturalKey && transient.get(heldKey(delta.targetTable, delta.targetId))
    if (create && laterUserEdits(walk, create).length === 0) continue
    if (delta.op === 'create') await undoCreate(walk, target, laterUserEdits(walk, delta))
    else if (delta.op === 'delete') undoDelete(walk, target, liveLinks)
    else await undoUpdate(walk, target)
  }
  // After the walk, so a clear lands on the row as every undo of it leaves it.
  for (const clear of set.refClears) await clearRef(walk, clear)

  // Stores hold no deleted rows, so a payload edit emits no patch.
  const { payloadOps, pruned, rewritten, rewrittenHolders } = settleHeldCopies(
    walk.heldCopies,
    ctx,
    writeBranchId,
  )
  const strandedWrites = await strandedWritesOf(ctx, set, walk)
  const [stranded] = strandedWrites
  if (options.keepRedoExact && stranded)
    throw new ReversalIntegrityError(
      'pruned-outside-redo',
      `${stranded.targetTable}:${stranded.targetId} ends absent; pruning ${stranded.id} would leave redo inexact`,
      set.rows[0]?.actionId ?? 'reversal',
    )
  // Redo puts the delete back with the link in its payload and leaves the holder's as rewritten.
  const adopted = [...walk.heldCopies.values()].find((copy) => copy.adopted)
  if (options.keepRedoExact && adopted)
    throw new ReversalIntegrityError(
      'held-in-redo',
      `${adopted.held.table}:${adopted.held.id} moves into ${adopted.held.holder.id}, which redo would not take it out of`,
      set.rows[0]?.actionId ?? 'reversal',
    )
  const survivorRewrites = settledSurvivors(walk, strandedWrites)
  for (const { delta, payload } of survivorRewrites) rewritten.set(delta.id, payload)
  await refuseWriteBack(ctx, set, pruned, rewritten, strandedWrites)
  walk.ops.push(...payloadOps)
  for (const { delta, payload } of survivorRewrites)
    walk.ops.push(
      ctx.db
        .update(deltas)
        .set({ undoPayload: payload })
        .where(and(eq(deltas.branchId, writeBranchId), eq(deltas.id, delta.id)))
        .toSQL(),
    )

  // One vec0 scan per family table, not per row: each statement scans the whole table.
  const sweepOps: SqlOp[] = []
  for (const { table, branchId, ids } of walk.swept.values())
    sweepOps.push(...(await vecSweepIdsOps(table, branchId, ids, listVecTables)))

  return {
    writeOps: walk.ops,
    sweepOps,
    patches: walk.patches,
    reowned: walk.reowned,
    prunedHolders: pruned,
    strandedWrites,
    survivorRewrites,
    rewrittenHolders,
  }
}

// The closure takes every other write to a reversed create's row; these are the ones that kept it.
function laterUserEdits(walk: UndoWalk, create: Delta): Delta[] {
  return walk.chains.survivors(create).filter((d) => d.source === 'user_edit')
}

// A survivor this reversal prunes takes no rewrite; one left as logged writes nothing.
function settledSurvivors(walk: UndoWalk, stranded: readonly Delta[]): SurvivorRewrite[] {
  const pruned = new Set(stranded.map((d) => d.id))
  return [...walk.survivors.values()].filter(
    ({ delta, payload }) => !pruned.has(delta.id) && !deepEqual(payload, delta.undoPayload ?? {}),
  )
}

/**
 * The ids of the set's `update` deltas whose undo restores some field, list term or count, read as
 * the walk reads them; one a later write replaced in every part restores nothing. `reversedFirst`
 * are later deltas another reversal takes back before this one, so none of them replaces a part.
 */
export async function restoringUpdates(
  set: CountableSet,
  ctx: DbCtx,
  reversedFirst: readonly Delta[] = [],
): Promise<ReadonlySet<string>> {
  const chains = await loadChains(
    { branchId: set.branchId, held: set.held, rows: [...set.rows, ...reversedFirst] },
    ctx,
  )
  const restoring = new Set<string>()
  for (const delta of set.rows) {
    if (delta.op !== 'update') continue
    if (writesRow(await planOwnWrite(chains, tableEntryOf(delta.targetTable), delta)))
      restoring.add(delta.id)
  }
  return restoring
}

function oldestKeepingWrite(edits: readonly Delta[], columns: readonly string[]): Delta {
  const keeping = edits.filter((e) => columns.some((col) => wroteColumn([e], col)))
  return keeping.reduce((oldest, e) => (e.logPosition < oldest.logPosition ? e : oldest))
}

/** What a caller adds to a reversal's own transaction; undefined adds nothing. */
export type ReverseCommitHooks = {
  /** Read inside the key locks after planning; its ops lead the transaction. */
  opsFromPlan?: (plan: ReversePlan) => Promise<readonly SqlOp[]>
  /**
   * Emitted after the plan's patches, same store-sync stage. Marks a journal write-back, which may
   * restore deltas, so `logRewritten` fires even on an empty set (at worst one spare re-walk).
   */
  patchesAfter?: readonly PatchEmission[]
}

export async function reverseAndPruneDeltaRows(
  set: ReversalSet,
  ctx: DbCtx,
  options: ReversalOptions,
  extraOps: readonly SqlOp[] = [],
  /** Hears the plan before its transaction runs, as a redo snapshot reads its rewrites. */
  onPlan: (plan: ReversePlan) => void = () => {},
  hooks: ReverseCommitHooks = {},
): Promise<number> {
  const { opsFromPlan, patchesAfter } = hooks
  // A hook still commits on an empty set: a re-run that reversed nothing journals all the same.
  if (
    set.rows.length === 0 &&
    extraOps.length === 0 &&
    opsFromPlan === undefined &&
    patchesAfter === undefined
  )
    return 0
  const actionId = set.rows[0]?.actionId ?? 'rollback'
  return withKeyLocks(reversalLockKeys(set), async () => {
    let plan: ReversePlan
    let patches: PatchEmission[]
    try {
      plan = await buildReverseAndPrunePlan(set, ctx, options)
      patches = [...plan.patches, ...(patchesAfter ?? [])]
      onPlan(plan)
      // Canon writes a journal before the plan's ops; a write-back's extraOps re-insert deltas at
      // positions the prunes free, so they stay last.
      const leading = opsFromPlan ? await opsFromPlan(plan) : []
      await ctx.runInTransaction([
        ...leading,
        ...plan.ops,
        ...plan.pruneOps,
        ...plan.journalOps,
        ...extraOps,
      ])
      // Only a reversal or a journal write-back changes an earlier delta, never a forward write.
      if (set.rows.length > 0 || patchesAfter !== undefined) logRewritten(set.branchId)
    } catch (e) {
      if (e instanceof ReversalIntegrityError) throw e
      throw new DeltaReplayError('Reverse-and-prune failed', {
        cause: e,
        actionId,
        stage: 'transaction',
      })
    }
    logCommittedDrops(plan, set.branchId, actionId)
    emitCommittedPatches(patches, actionId)
    return set.rows.length
  })
}

// A refusal already names what it refused and committed nothing; wrapping would hide it.
export function replayFailure(e: unknown, actionId: string): DeltaReplayError {
  return e instanceof ReversalIntegrityError
    ? e
    : new DeltaReplayError('Reverse-replay failed', { cause: e, actionId, stage: 'transaction' })
}

/**
 * Reverses and prunes in one transaction, as CTRL-Z does: unpruned rows would read as the undo head
 * (data-model.md → Entry mutability & rollback). `settleOps(deltaCount)` ops join it, even at 0.
 * Callers hold the branch exclusive, or run where nothing else writes: the set's ref clears are
 * planned from a read taken before the key locks.
 */
export async function reverseReplayDeltas(
  actionId: string,
  ctx: DbCtx,
  settleOps: (deltaCount: number) => readonly SqlOp[] = () => [],
): Promise<number> {
  let group: Delta[]
  try {
    group = (await ctx.db
      .select()
      .from(deltas)
      .where(eq(deltas.actionId, actionId))
      .orderBy(desc(deltas.logPosition))) as Delta[]
  } catch (e) {
    throw replayFailure(e, actionId)
  }
  return reverseReplayGroup(actionId, group, ctx, settleOps)
}

/** `reverseReplayDeltas` over the action's group as the caller read it, newest first. */
export async function reverseReplayGroup(
  actionId: string,
  group: readonly Delta[],
  ctx: DbCtx,
  settleOps: (deltaCount: number) => readonly SqlOp[] = () => [],
): Promise<number> {
  let set: ReversalSet
  try {
    // An empty seed runs no query, so its branch is never read.
    set = await selectReversalSet(ctx, { branchId: group[0]?.branchId ?? '', target: group })
  } catch (e) {
    throw replayFailure(e, actionId)
  }
  return withKeyLocks(reversalLockKeys(set), async () => {
    let plan: ReversePlan
    try {
      const settle = settleOps(set.rows.length)
      if (set.rows.length === 0 && settle.length === 0) return 0

      plan = await buildReverseAndPrunePlan(set, ctx, { keepRedoExact: false })
      await ctx.runInTransaction([...plan.ops, ...plan.pruneOps, ...plan.journalOps, ...settle])
      // A settle-only commit rewrites no log, and an empty group has no branch.
      if (set.rows.length > 0) logRewritten(set.branchId)
    } catch (e) {
      throw replayFailure(e, actionId)
    }
    logCommittedDrops(plan, set.branchId, actionId)
    // Action layer owns the patch: invert in the held-branch store after the tx.
    emitCommittedPatches(plan.patches, actionId)
    return set.rows.length
  })
}
