import type { QueryClient } from '@tanstack/react-query'

import { refreshBranchLead } from '@/hooks/use-branch-lead'
import type { StorySettingsRejection } from '@/lib/actions'
import { t } from '@/lib/i18n'
import { toast } from '@/lib/toast'

import { StorySettingsInvalidSaveError } from './save-session'

/**
 * What the route throws for a refused save. A missing lead toasts here: the save bar shows only a
 * reason a section published, and one whose lead read is pending, failed or out of date has none.
 */
export function saveRejectionError(reason: StorySettingsRejection, client: QueryClient): Error {
  if (reason !== 'needs lead') return new Error(reason)
  const copy = t('storySettings:generation.leadRequired')
  toast.error(copy)
  void refreshBranchLead(client)
  return new StorySettingsInvalidSaveError(copy)
}
