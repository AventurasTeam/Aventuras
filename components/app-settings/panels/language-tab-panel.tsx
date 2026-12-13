import { type ReactElement } from 'react'

import { LanguageSettingsPanel } from '@/components/compounds/language-settings-panel'
import { AppSettingsStaleStoreError, setUiLanguage } from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { appliedUiLanguage, resolveStoredUiLanguage, t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

const ctx = { db, runInTransaction }

// The picker reads the store, so a failed write leaves it on the stored code. A stale write landed
// (C2): told it failed, the user would pick again for nothing.
async function persist(code: string): Promise<void> {
  const outcome = await attempt(() => setUiLanguage(code, ctx))
  if (outcome.ok) return
  if (outcome.error instanceof AppSettingsStaleStoreError) {
    logger.warn('action_layer.ui_language_write_stale', { code })
    toast.warning(t('settings:save.stale'))
    return
  }
  logger.error('action_layer.ui_language_write_failed', { code, error: messageOf(outcome.error) })
  toast.error(t('settings:language.writeFailed'))
}

// Never applies the pick: rebuilding over an open story would reset navigation under it (R22).
export function LanguageTabPanel(): ReactElement {
  const uiLanguage = appSettingsStore.useAppSettings((s) => s.uiLanguage)
  return (
    <LanguageSettingsPanel
      value={resolveStoredUiLanguage(uiLanguage)}
      appliedLanguage={appliedUiLanguage()}
      onChange={(code) => void persist(code)}
    />
  )
}
