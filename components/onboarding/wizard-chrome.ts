import type { InstalledModelInfo } from '@/lib/embedder'
import { t } from '@/lib/i18n'

import type { OnboardingState } from './onboarding-machine'
import { providerFieldFaults } from './provider-step'

/** `useInstalledModels`' reading, which a curated pick on Step 4 waits on. */
export type InstalledListing = {
  installed: readonly InstalledModelInfo[] | null
  listingFailed: boolean
}

/** What the shell's footer and error line show for the wizard's state. */
export type WizardChrome = {
  primaryDisabled: boolean
  pending: boolean
  error: string | null
  exitsDisabled: boolean
}

function hasFieldFault(state: OnboardingState): boolean {
  if (state.provider === null) return false
  const faults = providerFieldFaults(state.provider.type, state.fields)
  return faults.apiKey !== undefined || faults.endpoint !== undefined
}

function errorCopy(state: OnboardingState): string | null {
  if (state.exit.status === 'failed') return t('onboarding:errors.exitFailed')
  if (state.step === 1 && state.basicsWrite === 'failed') return t('onboarding:errors.basicsWrite')
  return null
}

export function wizardChrome(state: OnboardingState, listing: InstalledListing): WizardChrome {
  const curatedWaiting =
    state.embedder.group === 'curated' && listing.installed === null && !listing.listingFailed
  return {
    primaryDisabled:
      (state.step === 2 && state.provider === null) ||
      (state.step === 3 && hasFieldFault(state)) ||
      (state.step === 4 && curatedWaiting),
    pending:
      (state.step === 1 && state.basicsWrite === 'pending') ||
      (state.step === 3 && state.check.status === 'running') ||
      (state.step === 4 && state.probe.status === 'running') ||
      (state.exit.status === 'pending' && state.exit.kind === 'finish'),
    error: errorCopy(state),
    exitsDisabled: state.exit.status === 'pending' || state.basicsWrite === 'pending',
  }
}
