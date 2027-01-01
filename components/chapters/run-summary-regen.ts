import { isRunBlocker } from '@/components/reader/system-entry-actions'
import { startChapterSummaryRegen, type SummaryRegenResult } from '@/lib/actions'
import type { ResolveFailureKind } from '@/lib/ai'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { pipelineErrorDetail, type BlockedBy, type PipelineError } from '@/lib/pipeline'
import { RERUN_HELD } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import { firstLine } from './first-line'

const ctx = { db, runInTransaction }

export type SummaryRegenNotice = {
  severity: 'success' | 'info' | 'warning' | 'error'
  message: string
}

// Exhaustive: a new resolver kind is a type error, not another kind's copy.
export const SUMMARY_REGEN_RESOLVER_COPY = {
  'no-profile-assigned': 'chapters:regenerateNotice.resolver.noProfileAssigned',
  'profile-missing': 'chapters:regenerateNotice.resolver.profileMissing',
  'no-model-selected': 'chapters:regenerateNotice.resolver.noModelSelected',
  'provider-missing': 'chapters:regenerateNotice.resolver.providerMissing',
  'override-provider-missing': 'chapters:regenerateNotice.resolver.overrideProviderMissing',
} as const satisfies Record<ResolveFailureKind, string>

function failedText(error: PipelineError, number: number): string {
  // No phase of this run requires tool calling, so that failure keeps the plain line.
  if (error.kind === 'config-resolver')
    return error.failure === 'tool-calling-off'
      ? t('chapters:regenerateNotice.failed', { number })
      : t(SUMMARY_REGEN_RESOLVER_COPY[error.failure])
  const reason = firstLine(pipelineErrorDetail(error))
  return reason == null
    ? t('chapters:regenerateNotice.failed', { number })
    : t('chapters:regenerateNotice.failedWithReason', { number, reason })
}

function refusalText(blockedBy: BlockedBy): string {
  if (isRunBlocker(blockedBy)) return t('reader:actions.blockedWhileGenerating')
  if (blockedBy === RERUN_HELD) return t('generationGate.rerunHeld')
  return t('chapters:regenerateNotice.startFailed')
}

/** chapter-timeline.md → Regenerate summary, Outcomes & toasts: each result's toast. */
export function summaryRegenNotice(
  result: SummaryRegenResult,
  chapterNumber: number,
): SummaryRegenNotice {
  const number = chapterNumber
  switch (result.outcome) {
    case 'updated':
      return { severity: 'success', message: t('chapters:regenerateNotice.updated', { number }) }
    case 'unchanged':
      return { severity: 'info', message: t('chapters:regenerateNotice.unchanged', { number }) }
    case 'aborted':
      return { severity: 'info', message: t('chapters:regenerateNotice.cancelled', { number }) }
    case 'failed':
      return { severity: 'warning', message: failedText(result.error, number) }
    case 'preflight-failed':
      return { severity: 'error', message: failedText(result.error, number) }
    case 'rejected':
      return { severity: 'error', message: refusalText(result.blockedBy) }
  }
}

/** Starts the confirmed regeneration and toasts its end, on whatever screen the user is by then.
 * Never rejects: the confirm has closed, and nothing else would say so. */
export async function runSummaryRegen(args: {
  branchId: string
  chapterId: string
  chapterNumber: number
}): Promise<void> {
  const { branchId, chapterId, chapterNumber } = args
  let result: SummaryRegenResult
  try {
    result = await startChapterSummaryRegen(branchId, chapterId, ctx)
  } catch (error) {
    logger.error('app.summary_regen_start_threw', {
      branchId,
      chapterId,
      error: messageOf(error),
    })
    toast.error(t('chapters:regenerateNotice.startFailed'))
    return
  }
  if (result.outcome === 'rejected' || result.outcome === 'preflight-failed')
    logger.warn('app.summary_regen_start_refused', {
      branchId,
      chapterId,
      code: result.outcome === 'rejected' ? result.blockedBy : result.error.failure,
    })
  const { severity, message } = summaryRegenNotice(result, chapterNumber)
  toast[severity](message)
}
