import { and, eq } from 'drizzle-orm'

import type { Delta, Entity, LocationState, SqlOp } from '@/lib/db'
import { deltas, isEmbeddedSourceTable } from '@/lib/db'
import { placementOf, withPlacement, type PlacePlacement } from '@/lib/world'

import type { DbCtx } from '../types'
import { cascadePatches } from './delete-cascade'
import { heldKey, type HeldKey } from './held-rows'
import { withKeyLocks } from './key-lock'
import { absentRefs, pathRefIds, type LiveRef, type RefPath } from './live-refs'
import { logRewritten } from './post-commit-hook'
import { resolveByTable, whereForDelta } from './registry'
import {
  DeltaReplayError,
  ReversalIntegrityError,
  reverseAndPruneDeltaRows,
  stateWithRefCleared,
} from './reverse-replay'
import type { ReversePlan } from './reverse-replay'
import type { RefClear, ReversalSet, RowRef } from './row-closure'
import { deltaLockKeys } from './row-locks'

export type RedoSnapshot = {
  delta: Delta
  // Full row captured BEFORE the undo runs: the forward state redo restores, less refs to rows
  // gone at redo; deltas store only the backward (undo_payload) diff.
  rowBeforeUndo: Record<string, unknown> | null
}

/** A ref the undo cleared, with the id it held before the undo. */
export type RefRestore = {
  readonly branchId: string
  readonly row: RowRef
  readonly ref: RefPath
  readonly idBeforeUndo: string | null
  /** A place's placement before the undo, for a parent ref; null for any other ref. */
  readonly placementBeforeUndo: PlacePlacement | null
}

/** A surviving delta's payload from before the undo rewrote it, for redo to write back. */
export type SurvivorPayload = {
  readonly id: string
  /** The branch the undo wrote; redo writes the payload back there. */
  readonly branchId: string
  readonly undoPayload: Record<string, unknown> | null
}

/**
 * A CTRL-Z's redo snapshot, minted only by prepareUndo, as ReversalSet is by selectReversalSet:
 * its held-row refusal and its taken-before-the-reversal timing hold for no other producer.
 */
class RedoGroup {
  // A private field makes the type nominal: no literal or spread of a group satisfies it.
  readonly #minted = true
  /** The action the CTRL-Z undid: what redo names, and the id a caller pins it to. */
  readonly actionId: string
  /** The branch the undo reversed: the group restores there and sits on that branch's stack. */
  readonly branchId: string
  readonly snapshots: readonly RedoSnapshot[]
  /** The clears of refs to a row the snapshot re-creates; redo writes each back, logging nothing. */
  readonly refRestores: readonly RefRestore[]
  /**
   * The survivors the undo rewrote on a row the snapshot restores, filled by `reverse` once its
   * plan is built and before it commits; a sweep-only row keeps its rewrite, as it keeps its row.
   */
  readonly survivorPayloads: readonly SurvivorPayload[]

  constructor(
    actionId: string,
    branchId: string,
    snapshots: readonly RedoSnapshot[],
    refRestores: readonly RefRestore[],
    survivorPayloads: readonly SurvivorPayload[] = [],
  ) {
    this.actionId = actionId
    this.branchId = branchId
    this.snapshots = snapshots
    this.refRestores = refRestores
    this.survivorPayloads = survivorPayloads
  }
}

export type { RedoGroup }

// Test-only: a group no undo took, for a test that needs one on a branch's redo stack.
export function __redoGroupForTest(
  branchId: string,
  snapshots: readonly RedoSnapshot[] = [],
  actionId = snapshots[0]?.delta.actionId ?? 'act_test',
): RedoGroup {
  return new RedoGroup(actionId, branchId, snapshots, [])
}

/** A redoable CTRL-Z of a set: the redo group, taken before `reverse` runs the reversal. */
export type PreparedUndo = {
  readonly group: RedoGroup
  /** Reverses and prunes the set, refusing a prune the snapshot could not restore. */
  readonly reverse: (extraOps?: readonly SqlOp[]) => Promise<number>
}

// One call takes the snapshot and fixes keepRedoExact, so the two cannot disagree.
export async function prepareUndo(
  set: ReversalSet,
  ctx: DbCtx,
  // The closure reaches only rows written after its target, so the oldest is the target's.
  actionId: string = set.redoRows.at(-1)?.actionId ?? '',
): Promise<PreparedUndo> {
  const survivors: SurvivorPayload[] = []
  const group = await snapshotForRedo(set, actionId, ctx, survivors)
  const restored = new Set(set.redoRows.map((d) => heldKey(d.targetTable, d.targetId)))
  const takeSurvivors = ({ survivorRewrites }: ReversePlan) => {
    survivors.length = 0
    for (const { delta } of survivorRewrites)
      if (restored.has(heldKey(delta.targetTable, delta.targetId)))
        survivors.push({ id: delta.id, branchId: set.branchId, undoPayload: delta.undoPayload })
  }
  return {
    group,
    reverse: (extraOps = []) =>
      reverseAndPruneDeltaRows(set, ctx, { keepRedoExact: true }, extraOps, takeSurvivors),
  }
}

function heldInRedo(set: ReversalSet, row: RowRef, actionId: string): ReversalIntegrityError {
  const key = heldKey(row.table, row.id)
  return new ReversalIntegrityError(
    'held-in-redo',
    `${key} held by ${set.held.byRow.get(key)?.holder.id}`,
    actionId,
  )
}

/** A row as it stands, whole, or null when absent. */
export async function readCurrentRow(
  ctx: DbCtx,
  table: string,
  row: Pick<Delta, 'branchId' | 'targetId'>,
): Promise<Record<string, unknown> | null> {
  const entry = resolveByTable(table)
  if (!entry) throw new Error(`readCurrentRow: unknown target_table ${table}`)
  const found = (await ctx.db
    .select()
    .from(entry.descriptor.table)
    .where(whereForDelta(entry.descriptor, row))) as Record<string, unknown>[]
  return found[0] ?? null
}

// A clear through a row only a sweep removes stays: redo leaves that row to re-derive. A row a
// snapshot restores whole gets its ref back with it.
function clearsRedoRestores(set: ReversalSet): RefClear[] {
  const recreated = new Set(
    set.redoRows.filter((d) => d.op === 'create').map((d) => heldKey(d.targetTable, d.targetId)),
  )
  const snapshotted = new Set(set.redoRows.map((d) => heldKey(d.targetTable, d.targetId)))
  return set.refClears.filter(
    (c) =>
      recreated.has(heldKey(c.ref.refTable, c.removedId)) &&
      !snapshotted.has(heldKey(c.row.table, c.row.id)),
  )
}

async function snapshotForRedo(
  set: ReversalSet,
  actionId: string,
  ctx: DbCtx,
  survivors: readonly SurvivorPayload[],
): Promise<RedoGroup> {
  // Redo restores rows to their tables; it cannot put one back into a delete's payload
  // (generation-pipeline.md → Reverse-replay).
  const heldWrite = set.redoRows.find(
    (d) => d.op !== 'delete' && set.held.byRow.has(heldKey(d.targetTable, d.targetId)),
  )
  if (heldWrite)
    throw heldInRedo(
      set,
      { table: heldWrite.targetTable, id: heldWrite.targetId },
      heldWrite.actionId,
    )
  const restored = clearsRedoRestores(set)
  const heldClear = restored.find(({ row }) => set.held.byRow.has(heldKey(row.table, row.id)))
  if (heldClear) throw heldInRedo(set, heldClear.row, set.redoRows[0]?.actionId ?? 'redo')
  const snapshots: RedoSnapshot[] = []
  for (const delta of set.redoRows) {
    snapshots.push({ delta, rowBeforeUndo: await readCurrentRow(ctx, delta.targetTable, delta) })
  }
  const refRestores: RefRestore[] = []
  for (const { row, ref } of restored) {
    const before = await readCurrentRow(ctx, row.table, {
      branchId: set.branchId,
      targetId: row.id,
    })
    // Neither live nor held: the planner clears nothing there, so nothing goes back.
    if (before) {
      const id = pathRefIds(row.table, before).find((p) => p.ref.path === ref.path)?.id ?? null
      const placementBeforeUndo =
        ref.path === 'parent_location_id' ? placementOf(before as Pick<Entity, 'state'>) : null
      refRestores.push({ branchId: set.branchId, row, ref, idBeforeUndo: id, placementBeforeUndo })
    }
  }
  return new RedoGroup(actionId, set.branchId, snapshots, refRestores, survivors)
}

// A whole-row snapshot carries no diff, so redo errs dirty on membership alone; the
// live-row compare would cost a query per delta. Copies — the snapshots outlive this call.
function redoRow(
  delta: Delta,
  rowBeforeUndo: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!rowBeforeUndo || !isEmbeddedSourceTable(delta.targetTable)) return rowBeforeUndo
  return { ...rowBeforeUndo, embeddingStale: 1 }
}

/**
 * Re-inserts the original delta rows so a subsequent CTRL-Z can undo the redo again.
 * `extraOps` settle in the same transaction; the caller decides what a restored row
 * invalidates.
 */
export function applyRedo(
  group: RedoGroup,
  ctx: DbCtx,
  extraOps: readonly SqlOp[] = [],
): Promise<void> {
  const { snapshots, refRestores, survivorPayloads } = group
  const keys = deltaLockKeys([
    ...snapshots.map((s) => s.delta),
    ...refRestores.map(({ branchId, row }) => ({
      branchId,
      targetTable: row.table,
      targetId: row.id,
    })),
  ])
  return withKeyLocks(keys, () =>
    applyRedoLocked(group.branchId, snapshots, refRestores, survivorPayloads, ctx, extraOps),
  )
}

// generation-pipeline.md → Reverse-replay: a redo never leaves a ref naming a row that doesn't
// exist. A ref restore is checked too: the id it held before the undo can be one a sweep set.
async function deadAfterRedo(
  ctx: DbCtx,
  snapshots: readonly RedoSnapshot[],
  refRestores: readonly RefRestore[],
): Promise<Set<HeldKey>> {
  const recreated = new Set<HeldKey>()
  const dead = new Set<HeldKey>()
  for (const { delta, rowBeforeUndo } of snapshots) {
    const key = heldKey(delta.targetTable, delta.targetId)
    if (delta.op === 'create' && rowBeforeUndo) recreated.add(key)
    if (delta.op === 'delete') dead.add(key)
  }
  const named = new Map<string, LiveRef[]>()
  const name = (branchId: string, ref: RefPath, id: string | null) => {
    if (id === null || recreated.has(heldKey(ref.refTable, id))) return
    const refs = named.get(branchId) ?? []
    refs.push({ table: ref.refTable, id })
    named.set(branchId, refs)
  }
  for (const { delta, rowBeforeUndo } of snapshots) {
    if (!rowBeforeUndo || delta.op === 'delete') continue
    for (const { ref, id } of pathRefIds(delta.targetTable, rowBeforeUndo))
      name(delta.branchId, ref, id)
  }
  for (const { branchId, ref, idBeforeUndo } of refRestores) name(branchId, ref, idBeforeUndo)
  for (const [branchId, refs] of named)
    for (const { table, id } of await absentRefs(ctx, branchId, refs)) dead.add(heldKey(table, id))
  return dead
}

// A place's parent goes back with its placement: top-level stays top, a dead parent unplaces.
function restoredState(
  state: unknown,
  { ref, idBeforeUndo, placementBeforeUndo }: RefRestore,
  dead: ReadonlySet<HeldKey>,
): Record<string, unknown> {
  if (idBeforeUndo !== null && dead.has(heldKey(ref.refTable, idBeforeUndo)))
    return stateWithRefCleared(state, ref)
  if (placementBeforeUndo === null) return { ...(state as object), [ref.path]: idBeforeUndo }
  return withPlacement((state ?? {}) as LocationState, placementBeforeUndo)
}

function withoutDeadRefs(
  table: string,
  row: Record<string, unknown> | null,
  dead: ReadonlySet<HeldKey>,
): Record<string, unknown> | null {
  if (!row) return row
  let out = row
  for (const { ref, id } of pathRefIds(table, row)) {
    if (id === null || !dead.has(heldKey(ref.refTable, id))) continue
    out = { ...out, [ref.column]: stateWithRefCleared(out[ref.column], ref) }
  }
  return out
}

async function applyRedoLocked(
  groupBranch: string,
  snapshots: readonly RedoSnapshot[],
  refRestores: readonly RefRestore[],
  survivorPayloads: readonly SurvivorPayload[],
  ctx: DbCtx,
  extraOps: readonly SqlOp[],
): Promise<void> {
  const ops = []
  const restoredDeltas: Delta[] = []
  const cascadeInfo: Map<string, Record<string, Record<string, unknown>[]>> = new Map()
  const dead = await deadAfterRedo(ctx, snapshots, refRestores)
  // Deletes first: a create here can hold the unique key of a row one of them takes out.
  const replayed = [
    ...snapshots.filter(({ delta }) => delta.op === 'delete'),
    ...snapshots.filter(({ delta }) => delta.op !== 'delete'),
  ]
  const restoredRows = replayed.map(({ delta, rowBeforeUndo }) => ({
    delta,
    row: withoutDeadRefs(delta.targetTable, redoRow(delta, rowBeforeUndo), dead),
  }))

  for (const { delta, row } of restoredRows) {
    const entry = resolveByTable(delta.targetTable)
    if (!entry) throw new Error(`redo apply: unknown target_table ${delta.targetTable}`)
    const where = whereForDelta(entry.descriptor, delta)

    // A delete needs no row; create and update restore one, and a snapshot that
    // carries none can restore nothing.
    let restored = false
    if (delta.op === 'create') {
      if (row) {
        ops.push(ctx.db.insert(entry.descriptor.table).values(row).toSQL())
        restored = true
      }
    } else if (delta.op === 'delete') {
      if (entry.cascade) {
        const { ops: childOps, children } = await entry.cascade.run(
          delta.branchId,
          delta.targetId,
          ctx,
        )
        ops.push(...childOps)
        cascadeInfo.set(delta.targetId, children)
      }
      ops.push(ctx.db.delete(entry.descriptor.table).where(where).toSQL())
      restored = true
    } else if (row) {
      // Re-logged on the snapshot, not a live-row read: the row is live at redo, or a create
      // in this snapshot re-inserts it whole, and an undo that left it absent was refused.
      ops.push(ctx.db.update(entry.descriptor.table).set(row).where(where).toSQL())
      restored = true
    }
    // Inside the guards, not after: a snapshot that wrote nothing would log a restore
    // that never happened, leaving a later CTRL-Z to reverse a row redo never touched.
    if (restored) restoredDeltas.push(delta)
  }
  // At its own position: every delta-logged write clears its branch's redo stack, so nothing
  // logged into the freed slot and log order stays write order (data-model.md → Entry mutability).
  const deltaOps = restoredDeltas.map((delta) => ctx.db.insert(deltas).values(delta).toSQL())
  // The survivors sit on snapshot rows, so the row locks above cover them.
  for (const { id, branchId, undoPayload } of survivorPayloads)
    deltaOps.push(
      ctx.db
        .update(deltas)
        .set({ undoPayload })
        .where(and(eq(deltas.branchId, branchId), eq(deltas.id, id)))
        .toSQL(),
    )
  // Read under the key locks: only the ref goes back, over the column as the undo left it.
  const refPatches: { row: RowRef; branchId: string; columns: Record<string, unknown> }[] = []
  for (const restore of refRestores) {
    const { branchId, row, ref } = restore
    const entry = resolveByTable(row.table)
    if (!entry) throw new Error(`redo apply: unknown target_table ${row.table}`)
    const current = await readCurrentRow(ctx, row.table, { branchId, targetId: row.id })
    if (!current) continue
    const columns = { [ref.column]: restoredState(current[ref.column], restore, dead) }
    ops.push(
      ctx.db
        .update(entry.descriptor.table)
        .set(columns)
        .where(whereForDelta(entry.descriptor, { branchId, targetId: row.id }))
        .toSQL(),
    )
    refPatches.push({ row, branchId, columns })
  }
  const committed = [...ops, ...deltaOps, ...extraOps]
  await ctx.runInTransaction(committed)
  if (committed.length > 0) logRewritten(groupBranch)
  // Past this point the redo is committed, so a patcher throw is a store-sync failure:
  // redoLastAction still pops the (now-applied) snapshot instead of leaving it for a doomed retry.
  try {
    for (const { delta, row } of restoredRows) {
      const entry = resolveByTable(delta.targetTable)
      if (delta.op === 'delete') {
        entry?.patcher?.(delta.branchId, { op: 'delete', id: delta.targetId })
        const children = cascadeInfo.get(delta.targetId)
        if (children) {
          for (const { table, patch } of cascadePatches(children)) {
            resolveByTable(table)?.patcher?.(delta.branchId, patch)
          }
        }
      } else if (row) {
        entry?.patcher?.(
          delta.branchId,
          delta.op === 'create'
            ? { op: 'create', id: delta.targetId, row }
            : { op: 'update', id: delta.targetId, columns: row },
        )
      }
      // create/update with no rowBeforeUndo wrote nothing to the DB above; skip
      // the patcher too so the store never gains a phantom row.
    }
    for (const { row, branchId, columns } of refPatches)
      resolveByTable(row.table)?.patcher?.(branchId, { op: 'update', id: row.id, columns })
  } catch (e) {
    throw new DeltaReplayError('Post-commit redo patch sync failed', {
      cause: e,
      actionId: snapshots[0]?.delta.actionId ?? 'redo',
      stage: 'store-sync',
    })
  }
}
