import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback } from 'react'

import { t } from '@/lib/i18n'
import { toast } from '@/lib/toast'

import { takePendingLanding } from './onboarding-session'

/**
 * The story list's half of an onboarding exit: on focus, takes the wizard's landing (once) and
 * pushes its settings link, or shows the connected toast.
 */
export function useOnboardingLanding(): void {
  const router = useRouter()
  useFocusEffect(
    useCallback(() => {
      const landing = takePendingLanding()
      if (landing?.kind === 'settings') {
        router.push(landing.href)
      } else if (landing?.kind === 'toast') {
        toast.success(
          t('onboarding:landing.connected', {
            provider: t(`settings:providers.types.${landing.providerType}`),
            model: landing.modelId,
          }),
        )
      }
    }, [router]),
  )
}
