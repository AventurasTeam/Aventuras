import { AppSettingsStaleStoreError, AppSettingsStaleViewError } from '@/lib/actions'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { attempt, messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

/** How a default write that didn't simply land reads; `stale` landed (C2: never a failure). */
export type SaveNoticeKind = 'stale' | 'refused' | 'failed'

export async function saveNotice(
  write: () => Promise<void>,
  logKind: Parameters<typeof logger.error>[0],
  fields: Record<string, unknown>,
): Promise<SaveNoticeKind | null> {
  const outcome = await attempt(write)
  if (outcome.ok) return null
  if (outcome.error instanceof AppSettingsStaleStoreError) return 'stale'
  // Refused for a default the row no longer holds: nothing written, the stale copy's case.
  if (outcome.error instanceof AppSettingsStaleViewError) {
    logger.warn('embedder.default_write_refused', { ...fields, error: messageOf(outcome.error) })
    return 'refused'
  }
  logger.error(logKind, { ...fields, error: messageOf(outcome.error) })
  return 'failed'
}

export function saveNoticeText(notice: SaveNoticeKind): string {
  switch (notice) {
    case 'stale':
      return t('settings:save.stale')
    case 'refused':
      return t('settings:embedderDefault.effectiveDimStale')
    case 'failed':
      return t('settings:save.failed')
  }
}

/** For a write that settles after the surface that started it may have gone. */
export function toastSaveNotice(notice: SaveNoticeKind): void {
  if (notice === 'failed') toast.error(saveNoticeText(notice))
  else toast.warning(saveNoticeText(notice))
}
