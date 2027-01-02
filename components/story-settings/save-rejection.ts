import type { QueryClient } from '@tanstack/react-query'

import { refreshBranchLead } from '@/hooks/use-branch-lead'
import type { StorySettingsRejection } from '@/lib/actions'
import { t } from '@/lib/i18n'
import { toast } from '@/lib/toast'

import { StorySettingsInvalidSaveError } from './save-session'
import { refreshStoryTurns } from './use-story-has-turns'

function refusedWith(copy: string): Error {
  toast.error(copy)
  return new StorySettingsInvalidSaveError(copy)
}

/**
 * What the route throws for a refused save. A missing lead and a locked mode toast here: the save
 * bar shows only a reason a section published, and one whose read is pending, failed or out of
 * date has none.
 */
export function saveRejectionError(reason: StorySettingsRejection, client: QueryClient): Error {
  if (reason === 'mode locked') {
    void refreshStoryTurns(client)
    return refusedWith(t('storySettings:generation.modeLockedSave'))
  }
  if (reason !== 'needs lead') return new Error(reason)
  void refreshBranchLead(client)
  return refusedWith(t('storySettings:generation.leadRequired'))
}
