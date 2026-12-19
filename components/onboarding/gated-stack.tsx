import { Stack } from 'expo-router'
import type { ReactElement } from 'react'

import { appSettingsStore } from '@/lib/stores'

import { GATED_ROOT_ROUTES } from './gated-routes'
import { useOnboardingExited } from './onboarding-session'

/**
 * The root stack. Until onboarding is stamped, or an exit this session committed behind a stale
 * store, the wizard is its only screen; after, every other root route and never the wizard.
 */
export function GatedStack(): ReactElement {
  const stamped = appSettingsStore.useAppSettings((s) => s.onboardingCompletedAt !== null)
  const exited = useOnboardingExited()
  const onboarded = stamped || exited
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!onboarded}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={onboarded}>
        {GATED_ROOT_ROUTES.map((name) => (
          <Stack.Screen key={name} name={name} />
        ))}
      </Stack.Protected>
    </Stack>
  )
}
