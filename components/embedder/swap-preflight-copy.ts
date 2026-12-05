import type { SwapPreflightState } from '@/hooks/use-swap-preflight'
import type { SwapPreflight } from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'

type Unresolvable = Extract<SwapPreflight, { status: 'unresolvable' }>

const REASON_KEY = {
  'model-not-installed': 'storySettings:swap.preflight.reason.model-not-installed',
  'missing-local-integration': 'storySettings:swap.preflight.reason.missing-local-integration',
  'no-model': 'storySettings:swap.preflight.reason.no-model',
  'no-provider': 'storySettings:swap.preflight.reason.no-provider',
  'provider-cannot-embed': 'storySettings:swap.preflight.reason.provider-cannot-embed',
  'provider-missing-endpoint': 'storySettings:swap.preflight.reason.provider-missing-endpoint',
} as const satisfies Record<Exclude<Unresolvable['reason'], 'model-files-missing'>, string>

/** The callout's reason: missing files by name, a corrupt manifest as a damaged install. */
export function swapPreflightReasonText(preflight: Unresolvable): string {
  if (preflight.reason === 'model-files-missing') {
    return preflight.corruptMeta === true
      ? t('storySettings:swap.preflight.reason.model-damaged')
      : t('storySettings:swap.preflight.reason.model-files-missing', {
          files: (preflight.missingFiles ?? []).join(', '),
        })
  }
  return t(REASON_KEY[preflight.reason])
}

/** Why `Resume` is disabled, or undefined while it may run. */
export function swapResumeDisabledReason(preflight: SwapPreflightState): string | undefined {
  if (preflight.status === 'checking') return t('storySettings:swap.preflight.checking')
  if (preflight.status === 'unresolvable') return swapPreflightReasonText(preflight)
  return undefined
}
