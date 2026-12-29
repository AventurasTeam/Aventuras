import { StorySettingsStaleStoreError } from '@/lib/actions'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { toast } from '@/lib/toast'
import { runAction } from '@/lib/utils'

/**
 * C2: a stale store means the reset landed and only the store is behind, so it warns, and closes
 * the dialog that offered it. Any other failure leaves that dialog up for another try.
 */
export function reportStorySettingsResetFailure(
  error: unknown,
  storyId: string,
  closeDialog: () => void,
): void {
  if (error instanceof StorySettingsStaleStoreError) {
    closeDialog()
    logger.warn('action_layer.story_settings_reset_stale', { storyId })
    toast.warning(t('landing:errors.resetStorySettingsStale'))
    return
  }
  runAction(Promise.reject(error), {
    event: 'action_layer.story_settings_reset_failed',
    toastMessage: t('landing:errors.resetStorySettingsFailed'),
    context: { storyId },
  })
}
