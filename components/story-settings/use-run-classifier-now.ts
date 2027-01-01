import { useRef, useState } from 'react'

import { retryRefusalText } from '@/components/reader/system-entry-actions'
import { runClassifierNow } from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { CLASSIFIER_HELD, type BlockedBy } from '@/lib/pipeline'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import { useStorySettingsSaveSession } from './save-session'

const ctx = { db, runInTransaction }

// A hold's remedy is a restart. A press reaches one only when the panel's own read failed.
function refusalCopy(blockedBy: BlockedBy): string {
  return blockedBy === CLASSIFIER_HELD
    ? t('storySettings:memory.classifier.runNow.held')
    : retryRefusalText(blockedBy, 'reader:systemEntry.passRetryBlocked')
}

/** Runs a pass to its end, speaking for a refusal and a throw; the app root toasts a failed pass. */
async function runPass(branchId: string): Promise<void> {
  try {
    const result = await runClassifierNow(branchId, ctx)
    if (result.outcome !== 'rejected') return
    const { blockedBy } = result
    logger.warn('app.run_classifier_now_refused', { branchId, blockedBy })
    toast.warning(refusalCopy(blockedBy))
  } catch (error) {
    logger.error('app.run_classifier_now_threw', { branchId, error: messageOf(error) })
    toast.error(t('storySettings:memory.classifier.runNow.startFailed'))
  }
}

/** classifier.md → Manual override. */
export function useRunClassifierNow(branchId: string): {
  /** The start is out: from its call to the pass's end. */
  starting: boolean
  /** Starts a pass alone, once the tab's unsaved changes are saved or discarded. */
  press: () => void
} {
  const { requestLeave } = useStorySettingsSaveSession()
  const [starting, setStarting] = useState(false)
  // Two presses can land before a render, and two behind one prompt start in the same tick.
  const out = useRef(false)

  // From the start, not the press: the session tells nobody that a prompt was cancelled.
  const start = () => {
    if (out.current) return
    out.current = true
    setStarting(true)
    void runPass(branchId).finally(() => {
      out.current = false
      setStarting(false)
    })
  }

  // The pass reads the stored settings, and no later one reads its turns again: unsaved, `Create
  // mentioned places` would miss their places for good.
  return { starting, press: () => requestLeave(start) }
}
