import { useRouter } from 'expo-router'
import { useCallback } from 'react'

import { settingsWindowEditHref } from '@/components/app-settings/settings-links'
import type { ModelRef } from '@/components/compounds/provider-model-picker'
import { openSetWindow } from '@/components/reader/set-window'

import { useStorySettingsSaveSession } from './save-session'

/**
 * Story Settings' one `Set window`: opens the model's window editor in App Settings, asking first
 * over unsaved changes. The story stays on the stack beneath it, so there is no story-leave prompt.
 */
export function useSetWindowPush(): (ref: ModelRef) => void {
  const router = useRouter()
  const { requestLeave } = useStorySettingsSaveSession()
  return useCallback(
    ({ providerId, modelId }: ModelRef) =>
      openSetWindow({
        href: () => settingsWindowEditHref(providerId, modelId),
        guard: requestLeave,
        open: (href) => router.push(href),
        fields: { providerId, modelId },
      }),
    [requestLeave, router],
  )
}
