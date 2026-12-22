import { t } from '@/lib/i18n'
import { toast } from '@/lib/toast'

/** A Story Settings write that landed but can't be read back as written. */
export type LandedWriteFault = 'stale' | 'unreadable'

/** C2: a stale store is never a failure, so it warns; unreadable settings need a reset first. */
export function toastLandedWrite(fault: LandedWriteFault): void {
  if (fault === 'stale') toast.warning(t('storySettings:save.stale'))
  else toast.error(t('storySettings:save.unreadable'))
}
