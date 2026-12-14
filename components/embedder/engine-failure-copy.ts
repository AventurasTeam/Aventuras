import {
  EmbedderInitError,
  storyEmbedderReasonText,
  type EmbedderConfigFailure,
  type StoryEmbedderHealth,
} from '@/lib/embedder'
import { SwapBusyError, SwapConfigError } from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'

export type EngineFailureNotice = { level: 'info' | 'error'; message: string }

/** Whose config a `SwapConfigError` resolved: the story's current model, or a switch's target. */
export type EngineFailureSubject = 'current' | 'target'

function brokenHealth(failure: EmbedderConfigFailure): StoryEmbedderHealth {
  return failure.reason === 'model-files-missing'
    ? {
        kind: 'broken',
        reason: 'model-files-missing',
        missingFiles: failure.missingFiles,
        corruptMeta: failure.corruptMeta,
      }
    : { kind: 'broken', reason: failure.reason }
}

/** An engine rejection's toast: a config or init failure names the embedder's problem. */
export function engineFailureNotice(
  error: unknown,
  subject: EngineFailureSubject,
): EngineFailureNotice {
  if (error instanceof SwapBusyError) {
    return { level: 'info', message: t('storySettings:memory.busy') }
  }
  if (error instanceof SwapConfigError) {
    // The story's reason lines all say "the current model"; a switch's target isn't that.
    if (subject === 'target') {
      return { level: 'error', message: t('storySettings:memory.switchTargetUnavailable') }
    }
    const line = storyEmbedderReasonText(brokenHealth(error.failure), { switchPending: false })
    return { level: 'error', message: line ?? t('storySettings:memory.actionFailed') }
  }
  if (error instanceof EmbedderInitError) {
    return { level: 'error', message: t('storySettings:memory.embedderInitFailed') }
  }
  return { level: 'error', message: t('storySettings:memory.actionFailed') }
}
