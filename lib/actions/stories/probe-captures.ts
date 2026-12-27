import { capturesChanged, clearCapturesForStoryOp, deleteCaptureOp } from '@/lib/probe'

import type { DbCtx } from '../types'

/** Unlogged and ungated. Throws a failed write; raises the capture signal once it commits. */
export async function deleteProbeCapture(
  input: { branchId: string; captureId: string },
  ctx: DbCtx,
): Promise<void> {
  await ctx.runInTransaction([deleteCaptureOp(input.branchId, input.captureId)])
  capturesChanged()
}

/** Every capture of every branch of the story. Same contract. */
export async function clearProbeCaptures(input: { storyId: string }, ctx: DbCtx): Promise<void> {
  await ctx.runInTransaction([clearCapturesForStoryOp(input.storyId)])
  capturesChanged()
}
