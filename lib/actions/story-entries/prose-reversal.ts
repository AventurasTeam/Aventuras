import { and, eq } from 'drizzle-orm'

import { canEndInOpenRegion } from '@/lib/chapters'
import { storyEntries, type SqlOp } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { generationStore, interruptMemoryRuns, isBranchHeld } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { settleUserWrites } from '../delta/apply-delta-action'
import { holdBranchWriteExclusive, releaseBranchWriteExclusive } from '../delta/branch-write-lock'
import type { DbCtx } from '../types'

// One id serves every bracket: the barrier flag already admits one at a time.
const PROSE_REVERSAL_LOCK_ID = 'prose-reversal'

/**
 * generation-pipeline.md -> Prose reversals and the interrupt. Not re-entrant: a nested `finally`
 * drops the barrier mid-sweep. After the body settles (thrown or not), a close pick whose end entry
 * it removed or closed into a chapter is dropped. `held` is the action's refusal for a branch held
 * past the interrupt, which can end a re-run whose reversal doesn't commit; by default it throws.
 */
export async function bracketProseReversal<T>(
  branchId: string,
  ctx: Pick<DbCtx, 'db'>,
  body: () => Promise<T>,
  held: () => T = () => {
    throw new Error(`bracketProseReversal: branch ${branchId} is held until restart`)
  },
): Promise<T> {
  if (generationStore.getTxState().reversalInProgress)
    throw new Error('bracketProseReversal is not re-entrant')
  generationStore.setReversalInProgress(true)
  try {
    await interruptMemoryRuns(branchId)
    if (isBranchHeld(generationStore.getTxState(), branchId)) return held()
    await settleUserWrites()
    // Exclusive, so the reversal can't commit between a rollback preview's closure reads.
    await holdBranchWriteExclusive(branchId, PROSE_REVERSAL_LOCK_ID)
    try {
      return await body()
    } finally {
      releaseBranchWriteExclusive(branchId, PROSE_REVERSAL_LOCK_ID)
      // Under the barrier, so no Send or manual start acts on the pick between the sweep and this.
      await dropRemovedPick(branchId, ctx)
    }
  } finally {
    generationStore.setReversalInProgress(false)
  }
}

async function dropRemovedPick(branchId: string, ctx: Pick<DbCtx, 'db'>): Promise<void> {
  const pick = generationStore.getTxState().pendingClose.get(branchId)
  if (pick == null) return
  try {
    const [row] = await ctx.db
      .select({ chapterId: storyEntries.chapterId, kind: storyEntries.kind })
      .from(storyEntries)
      .where(and(eq(storyEntries.branchId, branchId), eq(storyEntries.id, pick.endEntryId)))
    // Boundary's own test: a redo that stamps the entry again restores the chapter the user picked.
    const endable = row != null && canEndInOpenRegion(row)
    // Only the pick checked: a different one standing after the await is not this reversal's.
    if (!endable && generationStore.getTxState().pendingClose.get(branchId) === pick)
      generationStore.clearPendingClose(branchId)
  } catch (e) {
    // Kept: boundary refuses a pick off the open region and drops it there.
    logger.warn('action_layer.pending_close_check_failed', {
      branchId,
      endEntryId: pick.endEntryId,
      error: messageOf(e),
    })
  }
}

/**
 * `processedThrough <- min(processedThrough, position(B) - 1)` for `B` the
 * earliest entry the reversal removes (classifier.md -> Persistence). Returned as
 * ops so the caller splices them into the sweep's own transaction: the clamp must
 * not land without the reversal, or the pass would skip re-processing changed turns.
 *
 * Key-scoped `json_set`, as cadence.md -> Concurrency requires of this column: the pass writes
 * its other keys, and a whole-blob write would clobber them.
 */
export function classifierWatermarkClampOps(
  branchId: string,
  earliestRemovedPosition: number,
): SqlOp[] {
  const clamped = earliestRemovedPosition - 1
  return [
    {
      sql: `UPDATE branches SET classifier_status = json_set(classifier_status, '$.processedThrough', ?) WHERE id = ? AND json_extract(classifier_status, '$.processedThrough') > ?`,
      params: [clamped, branchId, clamped],
    },
  ]
}
