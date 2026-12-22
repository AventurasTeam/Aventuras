import { useCallback } from 'react'

import {
  engineFailureNotice,
  type EngineFailureSubject,
} from '@/components/embedder/engine-failure-copy'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  cancelStorySwap,
  refreshEmbeddingStatus,
  resumeStorySwap,
  SwapConfigError,
  type StoryEmbedderActionRejection,
} from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

const ctx = { db, runInTransaction }

export type EngineOp =
  | 'reindex_now'
  | 'swap_start'
  | 'resume'
  | 'relabel'
  | 'decline_upgrade'
  | 'cancel_swap'

// Only start/resume (the switch's target) and re-index (the current model) throw SwapConfigError;
// relabel's one config refusal is its target's removed provider.
const SUBJECT_OF_OP: Record<EngineOp, EngineFailureSubject> = {
  reindex_now: 'current',
  swap_start: 'target',
  resume: 'target',
  relabel: 'target',
  decline_upgrade: 'current',
  cancel_swap: 'current',
}

/** What a user-started engine action resolves to; `rejected` touched nothing. */
export type EngineActionResult = 'completed' | 'cancelled' | void | StoryEmbedderActionRejection

/** A turn began between the click and the call, so the engine refused: say why, as memory.busy does. */
export function reportRejection(result: EngineActionResult): void {
  if (typeof result === 'object') toast.info(t('generationGate.inFlight'))
}

export type SwapResumeActions = {
  /** Exposed for the engine calls each surface keeps local. */
  report: (op: EngineOp, error: unknown) => void
  resume: () => void
  cancelSwap: () => void
}

/**
 * Resume/cancel for a pending swap, shared by the Memory panel and the
 * story-open resume prompt. Both reach the same two engine entry points and owe
 * the same reporting contract; each surface keeps its own pre-step (closing a
 * dialog, navigating) at the call site rather than parameterizing it here.
 *
 * Fire-and-forget by design: nothing awaits the outcome, and progress reaches
 * the user through the status store rather than the returned promise.
 */
export function useSwapResumeActions(storyId: string | null): SwapResumeActions {
  const report = useCallback(
    (op: EngineOp, error: unknown) => {
      const notice = engineFailureNotice(error, SUBJECT_OF_OP[op])
      if (notice.level === 'info') {
        toast.info(notice.message)
        return
      }
      logger.error(`embedder.${op}_failed`, {
        storyId,
        error: messageOf(error),
        ...(error instanceof SwapConfigError ? { failure: error.failure } : {}),
      })
      toast.error(notice.message)
    },
    [storyId],
  )

  const resume = useCallback(() => {
    if (storyId == null) return
    void resumeStorySwap(storyId, ctx)
      .then(reportRejection)
      .catch((error: unknown) => report('resume', error))
      .finally(() => void refreshEmbeddingStatus(storyId))
  }, [storyId, report])

  const cancelSwap = useCallback(() => {
    if (storyId == null) return
    void cancelStorySwap(storyId, ctx)
      .then((outcome) => {
        // A swap can cross the finish line between the click and the loop's last
        // cancel poll, in which case the model changed — saying nothing would let
        // the user believe they stopped it.
        if (outcome === 'already-completed') toast.info(t('storySettings:memory.cancelTooLate'))
      })
      .catch((error: unknown) => report('cancel_swap', error))
      .finally(() => void refreshEmbeddingStatus(storyId))
  }, [storyId, report])

  return { report, resume, cancelSwap }
}
