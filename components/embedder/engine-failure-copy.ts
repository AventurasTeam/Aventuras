import { brokenHealthOf, EmbedderInitError, storyEmbedderBrokenText } from '@/lib/embedder'
import { SwapBusyError, SwapConfigError } from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'

export type EngineFailureNotice = { level: 'info' | 'error'; message: string }

/** Whose config a `SwapConfigError` resolved: the story's current model, or a switch's target. */
export type EngineFailureSubject = 'current' | 'target'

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
    return { level: 'error', message: storyEmbedderBrokenText(brokenHealthOf(error.failure)) }
  }
  if (error instanceof EmbedderInitError) {
    return { level: 'error', message: t('storySettings:memory.embedderInitFailed') }
  }
  return { level: 'error', message: t('storySettings:memory.actionFailed') }
}
