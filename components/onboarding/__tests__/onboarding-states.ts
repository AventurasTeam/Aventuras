import type { OnboardingBasics, OnboardingProviderType } from '@/lib/actions'
import { resolveStoredUiLanguage } from '@/lib/i18n'

import {
  initialOnboardingState,
  onboardingReducer,
  type FetchOutcome,
  type OnboardingAction,
  type OnboardingState,
} from '../onboarding-machine'

/** The basics as stored before the wizard opens. */
export const STORED: OnboardingBasics = {
  themeId: 'system',
  density: 'default',
  uiLanguage: resolveStoredUiLanguage('en'),
}

export function run(state: OnboardingState, ...actions: OnboardingAction[]): OnboardingState {
  return actions.reduce(onboardingReducer, state)
}

/** Step 1, with nothing handed over. */
export function onStep1(): OnboardingState {
  return initialOnboardingState(STORED, null)
}

export function onStep2(): OnboardingState {
  return run(onStep1(), { type: 'basics-write-started' }, { type: 'basics-written' })
}

/** Still on Step 2, with a type picked. */
export function onStep2Picked(
  providerType: OnboardingProviderType = 'openrouter',
): OnboardingState {
  return run(onStep2(), { type: 'type-picked', providerType, providerId: 'prov_1' })
}

/** Step 3 with no field typed. */
export function onStep3(providerType: OnboardingProviderType = 'openrouter'): OnboardingState {
  return run(onStep2Picked(providerType), { type: 'next' })
}

/** Step 4, after a check whose model fetch came back as `fetched`. */
export function onStep4(
  providerType: OnboardingProviderType = 'openrouter',
  fetched: FetchOutcome = { kind: 'failed' },
): OnboardingState {
  return run(
    onStep3(providerType),
    { type: 'check-started', token: 1 },
    { type: 'check-succeeded', token: 1, fetched },
  )
}
