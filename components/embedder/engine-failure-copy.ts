import { brokenHealthOf, EmbedderInitError, storyEmbedderBrokenText } from '@/lib/embedder'
import { SwapBusyError, SwapConfigError } from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'

export type EngineFailureNotice = { level: 'info' | 'error'; message: string }

/** Which config a `SwapConfigError` failed on: the story's current model, or a switch's target. */
export type EngineFailureSubject = 'current' | 'target'

/** An engine rejection's toast; only the story's own config failure toasts its reason line. */
export function engineFailureNotice(
  error: unknown,
  subject: EngineFailureSubject,
): EngineFailureNotice {
  if (error instanceof SwapBusyError) {
    return { level: 'info', message: t('storySettings:memory.busy') }
  }
  if (error instanceof SwapConfigError) {
    // The reason lines describe the story's own embedder, which a switch's target isn't.
    if (subject === 'target') {
      return { level: 'error', message: t('storySettings:memory.switchTargetUnavailable') }
    }
    return { level: 'error', message: storyEmbedderBrokenText(brokenHealthOf(error.failure)) }
  }
  if (error instanceof EmbedderInitError) {
    return { level: 'error', message: t('storySettings:memory.embedderInitFailed') }
  }
  return { level: 'error', message: t('storySettings:memory.actionFailed') }
}
