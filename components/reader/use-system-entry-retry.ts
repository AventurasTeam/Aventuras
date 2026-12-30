import { useCallback } from 'react'

import type { SystemFailureMeta } from '@/lib/db'
import { t } from '@/lib/i18n'
import { runAction } from '@/lib/utils'

import { retryStartsTurn } from './retry-starts-turn'

type Submission = { content: string; composerMode: string }

/**
 * A system entry's Retry, by what failed. It keeps its identity while its inputs keep theirs: every
 * reader row takes it, and a new one per stream chunk would re-render them all.
 */
export function useSystemEntryRetry({
  systemFailure,
  lastSubmission,
  runSubmit,
  retryPass,
  retryClose,
}: {
  systemFailure: SystemFailureMeta | undefined
  /** This session's last send, preferred to the copy the entry keeps. */
  lastSubmission: Submission | null
  runSubmit: (content: string, composerMode: string) => Promise<void>
  retryPass: () => Promise<void>
  retryClose: () => Promise<void>
}): () => void {
  return useCallback(() => {
    if (retryStartsTurn(systemFailure)) {
      const submission = lastSubmission ?? systemFailure?.submission
      if (submission) void runSubmit(submission.content, submission.composerMode)
      return
    }
    // A pass-failure entry's Retry runs the pass alone (classifier.md → Failure policy).
    if (systemFailure?.pass === 'failed')
      runAction(retryPass(), {
        event: 'reader.pass_retry_failed',
        toastMessage: t('reader:passRetryFinishFailed'),
      })
    else
      runAction(retryClose(), {
        event: 'reader.close_retry_failed',
        toastMessage: t('reader:closeRetryFinishFailed'),
      })
  }, [systemFailure, lastSubmission, runSubmit, retryPass, retryClose])
}
