import { and, eq } from 'drizzle-orm'

import type { SqlOp } from '@/lib/db'
import { deltas } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { generateId } from '@/lib/ids'
import { generationStore, undoRedoStore } from '@/lib/stores'

import type { PipelineActionMap } from '../action-map'
import {
  isUserOriginatedSource,
  type ActionOutcome,
  type DbCtx,
  type GroupOutcome,
  type MutationResult,
  type PipelineAction,
} from '../types'
import { withBranchWriteShared } from './branch-write-lock'
import { capturedPatches } from './delete-cascade'
import { deltaRowOp } from './delta-row'
import { withKeyLocks } from './key-lock'
import { rowRefs } from './live-refs'
import { createdKey, resolveByActionKind, resolveByTable, type HandlerOutcome } from './registry'
import { entityCascadeKeys, rowLock, type RowLockKey } from './row-locks'
import { DeltaWriteError, type PreparedTarget } from './write-error'

/** The runner's own refusals; a handler's code passes through beside them. */
export const DELTA_REJECTION = {
  reversalInProgress: 'reversal-in-progress',
  groupConflict: 'group-conflict',
} as const

type Args = { action: PipelineAction; actionId: string; branchId: string; entryId?: string | null }
type OkOutcome = Extract<HandlerOutcome, { status: 'ok' }>

type ProductionKind = keyof PipelineActionMap
type LockKey<K extends ProductionKind> =
  | ((payload: PipelineActionMap[K]['payload']) => RowLockKey | readonly RowLockKey[])
  | null

const entityRow = rowLock('entities')
const relationships = rowLock('character_relationships')
// Involvements, awareness and happenings share one per-branch key (row-locks.ts).
const happeningLinks = rowLock('happening_involvements')
const threadRow = rowLock('threads')
// C3: an entity delete cascades both link families, so it holds their writers off too.
const entityDelete = (p: { branchId: string; id: string }) => [
  entityRow(p),
  ...entityCascadeKeys(p),
]

// Handlers read before they commit, so a racing classifier/user write to one row must
// serialize. Keys come from rowLock, which reversals of the same tables lock by too.
const LOCK_KEY: { [K in ProductionKind]: LockKey<K> } = {
  createStoryEntry: null,
  updateStoryEntryMetadata: null,
  deleteStoryEntry: null,
  stampEntryChapter: null,
  createEntity: null,
  updateEntity: entityRow,
  deleteEntity: entityDelete,
  updateEntityVisualState: entityRow,
  updateEntityInventory: entityRow,
  updateEntityStackables: entityRow,
  updateItemPosition: entityRow,
  updateEntityCondition: entityRow,
  updateEntityLocationTracking: entityRow,
  promoteStagedEntity: entityRow,
  appendEntityKeywords: entityRow,
  setEntityKeywords: entityRow,
  retireEntity: entityRow,
  setCharacterFaction: entityRow,
  renameEntity: entityRow,
  raiseCollisionFlag: entityRow,
  setFactionStanding: entityRow,
  returnFromRetirement: entityRow,
  placeLocation: entityRow,
  upsertCharacterRelationship: relationships,
  deleteCharacterRelationship: relationships,
  createLore: null,
  updateLore: null,
  setLoreKeywords: null,
  deleteLore: null,
  createThread: null,
  updateThread: threadRow,
  deleteThread: threadRow,
  setThreadStatus: threadRow,
  createHappening: null,
  updateHappening: null,
  deleteHappening: happeningLinks,
  createHappeningInvolvement: (p) => happeningLinks(p.entry),
  updateHappeningInvolvement: happeningLinks,
  deleteHappeningInvolvement: happeningLinks,
  upsertHappeningAwareness: happeningLinks,
  carryAwarenessPin: happeningLinks,
  deleteHappeningAwareness: happeningLinks,
  bumpAwarenessRetrieval: happeningLinks,
  resetAwarenessRetrieval: happeningLinks,
  createChapter: null,
  updateChapter: null,
  createBranchEraFlip: null,
  updateBranchEraFlip: null,
  deleteBranchEraFlip: null,
  createEntryAsset: null,
  updateEntryAsset: null,
  deleteEntryAsset: null,
  createTranslation: null,
  updateTranslation: null,
  deleteTranslation: null,
}

function isProductionAction(
  a: PipelineAction,
): a is Extract<PipelineAction, { kind: ProductionKind }> {
  // False only for a TestPipelineActionMap kind.
  return Object.hasOwn(LOCK_KEY, a.kind)
}

function lockKeysOf<K extends ProductionKind>(
  kind: K,
  payload: PipelineActionMap[K]['payload'],
): readonly RowLockKey[] {
  const key: LockKey<K> = LOCK_KEY[kind]
  if (key === null) return []
  const keys = key(payload)
  return typeof keys === 'string' ? [keys] : keys
}

// The single and group paths both derive keys here, so they serialize against each other.
export function lockKeysFor(action: PipelineAction): readonly RowLockKey[] {
  return isProductionAction(action) ? lockKeysOf(action.kind, action.payload) : []
}

/** The rows a delete's cascade removed, read off its payload so they match what undo restores. */
function cascadedRows(outcome: OkOutcome) {
  if (outcome.op !== 'delete') return []
  return capturedPatches(resolveByTable(outcome.targetTable)?.cascade, outcome.undoPayload)
}

function emitOutcomePatches(branchId: string, outcome: OkOutcome): void {
  if (outcome.patch) resolveByTable(outcome.targetTable)?.patcher?.(branchId, outcome.patch)
  for (const child of cascadedRows(outcome))
    resolveByTable(child.table)?.patcher?.(branchId, child.patch)
}

// Never the deltas log row: it logs the action rather than being one of its targets.
function preparedTargets(outcomes: readonly OkOutcome[]): PreparedTarget[] {
  return outcomes.flatMap((outcome) => [
    { table: outcome.targetTable, id: outcome.targetId },
    ...cascadedRows(outcome).map((child) => ({ table: child.table, id: child.patch.id })),
  ])
}

// SQLite's message names no row, and the prepared outcomes are locals no caller sees.
async function runWriteTransaction(
  ctx: DbCtx,
  ops: SqlOp[],
  outcomes: readonly OkOutcome[],
): Promise<void> {
  try {
    await ctx.runInTransaction(ops)
  } catch (e) {
    throw new DeltaWriteError(e, preparedTargets(outcomes))
  }
}

// A user write can pass the reversal barrier just before it rises; the reversal settles these
// before it reads the log, or it would restore over the write once its lock frees.
const userWrites = new Set<Promise<unknown>>()

/** Registers a user write a run's start must settle; call it in the tick of the write's gate check. */
export function trackUserWrite<T>(write: Promise<T>): Promise<T> {
  userWrites.add(write)
  write.then(
    () => userWrites.delete(write),
    () => userWrites.delete(write),
  )
  return write
}

/** Resolves once every user write dispatched so far has committed or been refused. */
export async function settleUserWrites(): Promise<void> {
  await Promise.allSettled([...userWrites])
}

export async function applyDeltaAction(args: Args, ctx: DbCtx): Promise<MutationResult> {
  const run = () => applyDeltaActionUnlocked(args, ctx)
  // The branch lock sits outside the row keys: a write queued behind a reversal's exclusive hold
  // holds no key that reversal needs (generation-pipeline.md → Branch write lock).
  const write = withBranchWriteShared(args.branchId, args.actionId, () =>
    withKeyLocks(lockKeysFor(args.action), run),
  )
  return isUserOriginatedSource(args.action.source) ? trackUserWrite(write) : write
}

async function applyDeltaActionUnlocked(args: Args, ctx: DbCtx): Promise<MutationResult> {
  const { action, actionId, branchId } = args
  const entryId = args.entryId ?? null
  // The bracket (prose-reversal.ts) raises reversalInProgress before it interrupts a pass; a pass
  // write already dispatched must land so its abort reverses it — refused, it would fail the run.
  if (isUserOriginatedSource(action.source) && generationStore.getTxState().reversalInProgress)
    return {
      status: 'rejected',
      code: DELTA_REJECTION.reversalInProgress,
      reason: 'prose reversal in progress',
    }

  const resolved = resolveByActionKind(action.kind)
  if (!resolved) return { status: 'rejected', reason: `no handler registered for ${action.kind}` }

  const outcome = await resolved.handler(action, branchId, { ...ctx, actionId })
  if (outcome.status === 'rejected') {
    // MutationResult carries no mark: only a group reports one (C11).
    const { mark, ...refusal } = outcome
    return refusal
  }

  const deltaId = generateId('delta')
  const ops: SqlOp[] = [
    deltaRowOp(ctx, {
      deltaId,
      branchId,
      entryId,
      actionId,
      source: action.source,
      target: outcome,
    }),
    ...outcome.ops,
  ]

  await runWriteTransaction(ctx, ops, [outcome])

  // A delta-logged write invalidates its branch's redo (data-model.md → Entry mutability &
  // rollback), cleared here so forward writers can't forget. Redo's re-insert bypasses it.
  undoRedoStore.clear(branchId)

  // Action layer owns the store mirror; the patcher branch-guards internally.
  emitOutcomePatches(branchId, outcome)

  // Read back by this delta's own id: a multi-delta action shares one actionId,
  // so an actionId lookup would return an arbitrary row's position.
  const [row] = await ctx.db
    .select({ lp: deltas.logPosition })
    .from(deltas)
    .where(and(eq(deltas.branchId, branchId), eq(deltas.id, deltaId)))
  // The transaction has committed and the store is patched, so the write stands
  // whatever the readback says. Reporting a failure here would tell the user a
  // durable edit was lost, and they would redo it into a second delta.
  if (!row) {
    logger.error('action_layer.delta_readback_miss', { deltaId, branchId, kind: action.kind })
    return { status: 'ok', logPosition: null }
  }
  return { status: 'ok', logPosition: row.lp }
}

export type DeltaGroupResult =
  | { status: 'ok' }
  | { status: 'rejected'; reason: string; code?: string }

type GroupArgs = { actionId: string; branchId: string; entryId?: string | null }

type NoopOutcome = Extract<ActionOutcome, { status: 'noop' }>

const LANDED: ActionOutcome = Object.freeze({ status: 'landed' })

function noopOutcome({ reason, mark }: Pick<NoopOutcome, 'reason' | 'mark'>): NoopOutcome {
  return mark === undefined ? { status: 'noop', reason } : { status: 'noop', reason, mark }
}

/**
 * Handlers read pre-group state. A second delete of a row, or a write to a cascaded one, logs it
 * twice (undo hits a unique constraint forever); a write to a deleted row leaves an undo refused as
 * held; a link, translation, place parent or faction naming a deleted or cascaded row dangles.
 */
function groupConflict(outcomes: readonly OkOutcome[]): string | null {
  const cascaded = new Set<string>()
  const deleted = new Set<string>()
  for (const outcome of outcomes) {
    if (outcome.op === 'delete') {
      const key = createdKey(outcome.targetTable, outcome.targetId)
      if (deleted.has(key)) return `the group deletes ${key} twice`
      deleted.add(key)
    }
    for (const child of cascadedRows(outcome)) {
      const key = createdKey(child.table, child.patch.id)
      if (cascaded.has(key)) return `two deletes in the group cascade ${key}`
      cascaded.add(key)
    }
  }
  for (const outcome of outcomes) {
    const target = createdKey(outcome.targetTable, outcome.targetId)
    if (cascaded.has(target)) return `the group writes ${target}, which a delete in it cascades`
    if (outcome.op !== 'delete' && deleted.has(target))
      return `the group writes ${target}, which it deletes`
    const { patch } = outcome
    const written =
      patch?.op === 'create' ? patch.row : patch?.op === 'update' ? patch.columns : undefined
    for (const ref of written ? rowRefs(outcome.targetTable, written) : []) {
      const named = createdKey(ref.table, ref.id)
      // A link's ends are never cascaded, but a translation's target (a relationship) can be.
      if (deleted.has(named) || cascaded.has(named))
        return `the group links ${target} to ${named}, which it deletes or cascades`
    }
  }
  return null
}

/**
 * One actionId, one transaction: a rejection anywhere leaves nothing behind. Handlers read
 * pre-group state, so a group-created row shows only in `GroupScope`, a same-column double-write
 * on one row is rejected, and so is every `groupConflict` case (code `group-conflict`). `ok` holds
 * each action's outcome at its index in `actions` (C11); a noop writes nothing for its own action.
 */
export async function applyDeltaActionGroupWithOutcomes(
  actions: readonly PipelineAction[],
  args: GroupArgs,
  ctx: DbCtx,
): Promise<GroupOutcome> {
  const keys = actions.flatMap(lockKeysFor)
  const write = withBranchWriteShared(args.branchId, args.actionId, () =>
    withKeyLocks(keys, () => applyDeltaActionGroupUnlocked(actions, args, ctx)),
  )
  return actions.some((a) => isUserOriginatedSource(a.source)) ? trackUserWrite(write) : write
}

/** The group for a caller that reads only whether the group was refused. */
export async function applyDeltaActionGroup(
  actions: readonly PipelineAction[],
  args: GroupArgs,
  ctx: DbCtx,
): Promise<DeltaGroupResult> {
  const result = await applyDeltaActionGroupWithOutcomes(actions, args, ctx)
  return result.status === 'ok' ? { status: 'ok' } : result
}

async function applyDeltaActionGroupUnlocked(
  actions: readonly PipelineAction[],
  args: GroupArgs,
  ctx: DbCtx,
): Promise<GroupOutcome> {
  const { actionId, branchId } = args
  const entryId = args.entryId ?? null

  type Prepared = { deltaId: string; source: PipelineAction['source']; outcome: OkOutcome }
  type Refusal = Extract<GroupOutcome, { status: 'rejected' }>
  const prepared: Prepared[] = []
  const pendingColumns = new Map<string, Set<string>>()
  const created = new Map<string, Readonly<Record<string, unknown>> | null>()

  const prepare = async (action: PipelineAction): Promise<Refusal | NoopOutcome | null> => {
    if (isUserOriginatedSource(action.source) && generationStore.getTxState().reversalInProgress)
      return {
        status: 'rejected',
        code: DELTA_REJECTION.reversalInProgress,
        reason: 'prose reversal in progress',
      }

    const resolved = resolveByActionKind(action.kind)
    if (!resolved) return { status: 'rejected', reason: `no handler registered for ${action.kind}` }

    const outcome = await resolved.handler(action, branchId, { ...ctx, actionId }, { created })
    if (outcome.status === 'rejected')
      return outcome.code === 'noop'
        ? noopOutcome(outcome)
        : { status: 'rejected', reason: outcome.reason, code: outcome.code }

    const rowKey = createdKey(outcome.targetTable, outcome.targetId)
    const columns = outcome.patch?.op === 'update' ? Object.keys(outcome.patch.columns) : []
    const claimed = pendingColumns.get(rowKey) ?? new Set<string>()
    if (columns.some((column) => claimed.has(column)))
      return {
        status: 'rejected',
        reason: `group writes ${rowKey} twice on one column; every handler read pre-group state`,
      }
    for (const column of columns) claimed.add(column)
    pendingColumns.set(rowKey, claimed)

    prepared.push({ deltaId: generateId('delta'), source: action.source, outcome })
    if (outcome.op === 'create')
      created.set(rowKey, outcome.patch?.op === 'create' ? outcome.patch.row : null)
    return null
  }

  const outcomes: ActionOutcome[] = []
  const skipped: { index: number; createdThen: number }[] = []
  for (const [index, action] of actions.entries()) {
    const result = await prepare(action)
    if (result?.status === 'rejected') return result
    outcomes.push(result ?? LANDED)
    if (result !== null) skipped.push({ index, createdThen: created.size })
  }
  // A link naming a later-created row no-ops on pass one: rerun it after all creates, its outcome
  // the rerun's. One rerun settles it: createOutcome mints relationship ids a group can't name.
  for (const { index, createdThen } of skipped) {
    if (created.size === createdThen) continue
    const result = await prepare(actions[index])
    if (result?.status === 'rejected') return result
    outcomes[index] = result ?? LANDED
  }

  if (prepared.length === 0) return { status: 'ok', outcomes }
  const conflict = groupConflict(prepared.map(({ outcome }) => outcome))
  if (conflict !== null)
    return { status: 'rejected', reason: conflict, code: DELTA_REJECTION.groupConflict }

  const ops: SqlOp[] = prepared.flatMap(({ deltaId, source, outcome }) => [
    deltaRowOp(ctx, { deltaId, branchId, entryId, actionId, source, target: outcome }),
    ...outcome.ops,
  ])

  await runWriteTransaction(
    ctx,
    ops,
    prepared.map(({ outcome }) => outcome),
  )
  undoRedoStore.clear(branchId)
  for (const { outcome } of prepared) emitOutcomePatches(branchId, outcome)
  return { status: 'ok', outcomes }
}
