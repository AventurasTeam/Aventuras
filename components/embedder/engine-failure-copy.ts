import {
  brokenHealthOf,
  EmbedderInitError,
  storyEmbedderBrokenText,
  type EmbedderConfigFailure,
} from '@/lib/embedder'
import {
  RelabelProviderRemovedError,
  SwapBusyError,
  SwapConfigError,
  SwapProviderRemovedError,
} from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'

export type EngineFailureNotice = { level: 'info' | 'error'; message: string }

/**
 * Which config a `configFailureOf` failure is about: the story's current model, or a switch's or
 * relabel's target.
 */
export type EngineFailureSubject = 'current' | 'target'

// A write refused for a removed provider reads as the config failure the next attempt resolves to.
const PROVIDER_REMOVED: EmbedderConfigFailure = { ok: false, reason: 'no-provider' }

function configFailureOf(error: unknown): EmbedderConfigFailure | null {
  if (error instanceof SwapConfigError) return error.failure
  if (error instanceof SwapProviderRemovedError || error instanceof RelabelProviderRemovedError)
    return PROVIDER_REMOVED
  return null
}

/** An engine rejection's toast; only the story's own config failure toasts its reason line. */
export function engineFailureNotice(
  error: unknown,
  subject: EngineFailureSubject,
): EngineFailureNotice {
  if (error instanceof SwapBusyError) {
    return { level: 'info', message: t('storySettings:memory.busy') }
  }
  const configFailure = configFailureOf(error)
  if (configFailure !== null) {
    // The reason lines describe the story's own embedder, which a switch's target isn't.
    if (subject === 'target') {
      return { level: 'error', message: t('storySettings:memory.switchTargetUnavailable') }
    }
    return { level: 'error', message: storyEmbedderBrokenText(brokenHealthOf(configFailure)) }
  }
  if (error instanceof EmbedderInitError) {
    return { level: 'error', message: t('storySettings:memory.embedderInitFailed') }
  }
  return { level: 'error', message: t('storySettings:memory.actionFailed') }
}
