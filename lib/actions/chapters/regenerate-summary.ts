import { and, eq } from 'drizzle-orm'

import { CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
import { deltas } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  ensureChapterSummaryRegenPipelineRegistered,
  getPipeline,
  preflightSnapshot,
  runPipeline,
  runPreflight,
  type PipelineError,
  type PreflightFailedStart,
  type RejectedStart,
} from '@/lib/pipeline'
import {
  currentStoryStore,
  generationStore,
  isBranchHeld,
  isStoryBusy,
  RERUN_HELD,
} from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'

import { MANUAL_CLOSE_REFUSAL, refused } from './close-chain'
import type { DbCtx } from '../types'

/** A regeneration's refusal, its pre-flight failure, or how its run ended. */
export type SummaryRegenResult =
  | RejectedStart
  | PreflightFailedStart
  /** `unchanged`: the reply repeated the stored fields, so nothing was written. */
  | { outcome: 'updated' | 'unchanged' | 'aborted' }
  | { outcome: 'failed'; error: PipelineError }

// The run's one delta is its write, so its absence is the reply that repeated the row.
async function runWrote(branchId: string, actionId: string, ctx: DbCtx): Promise<boolean> {
  const read = await attempt(() =>
    ctx.db
      .select({ id: deltas.id })
      .from(deltas)
      .where(and(eq(deltas.branchId, branchId), eq(deltas.actionId, actionId)))
      .limit(1),
  )
  if (read.ok) return read.value.length > 0
  // The run committed: a check that can't read must not turn into a start that failed.
  logger.warn(
    'action_layer.summary_regen_check_failed',
    { branchId, error: messageOf(read.error) },
    { actionId },
  )
  return true
}

/**
 * chapter-close.md → Regenerating a chapter summary. Refuses a branch that isn't open, one held
 * until a restart, and a busy story; an owed close, a pending embedder swap and a held classifier
 * refuse nothing. Rejects when the run can't begin, as `runPipeline` does.
 */
export async function startChapterSummaryRegen(
  branchId: string,
  chapterId: string,
  ctx: DbCtx,
): Promise<SummaryRegenResult> {
  // No await from here to the reserve, so no run or turn starts in between.
  const open = currentStoryStore.getCurrentStory()
  if (open?.branchId !== branchId) return refused(MANUAL_CLOSE_REFUSAL.branchNotOpen)
  const txState = generationStore.getTxState()
  if (isBranchHeld(txState, branchId)) return refused(RERUN_HELD)
  // A turn regenerate's sweep runs in its body's tail, past its mark.
  if (isStoryBusy(txState, open.storyId, branchId) || generationStore.isTurnBodyActive(branchId))
    return refused(MANUAL_CLOSE_REFUSAL.busy)
  ensureChapterSummaryRegenPipelineRegistered()
  const failure = runPreflight(
    getPipeline(CHAPTER_SUMMARY_REGEN_KIND),
    preflightSnapshot(open.settings),
  )
  if (failure) return { outcome: 'preflight-failed', error: failure }
  const result = await runPipeline(CHAPTER_SUMMARY_REGEN_KIND, {
    storyId: open.storyId,
    branchId,
    db: ctx.db,
    runInTransaction: ctx.runInTransaction,
    inputs: { chapterId },
  })
  switch (result.outcome) {
    case 'rejected':
      return result
    case 'aborted':
      return { outcome: 'aborted' }
    case 'failed':
      return { outcome: 'failed', error: result.error }
    case 'completed':
      return {
        outcome: (await runWrote(branchId, result.actionId, ctx)) ? 'updated' : 'unchanged',
      }
  }
}
