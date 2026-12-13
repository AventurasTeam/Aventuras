import { type ReactElement } from 'react'

import { AppearanceSettingsPanel } from '@/components/compounds/appearance-settings-panel'
import {
  AppSettingsStaleStoreError,
  type DbCtx,
  setAccentOverride,
  setAppearanceDensity,
  setAppearanceThemeId,
  setReaderFontScale,
  setShowJumpToBottom,
} from '@/lib/actions'
import { db, runInTransaction, type Appearance } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { useTheme } from '@/lib/themes'
import { attempt, messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

const ctx = { db, runInTransaction }

type AppearanceWrites = Omit<Appearance, 'readerRailCollapsed' | 'accentOverride'> & {
  accentOverride: string | null
}
type AppearanceKey = keyof AppearanceWrites

const writers: {
  [K in AppearanceKey]: (value: AppearanceWrites[K], context: DbCtx) => Promise<void>
} = {
  themeId: setAppearanceThemeId,
  density: setAppearanceDensity,
  readerFontScale: setReaderFontScale,
  accentOverride: setAccentOverride,
  showJumpToBottom: setShowJumpToBottom,
}

// Controls read the store, so a failed or stale write leaves each on its stored value; the toast
// says which. A stale write landed (C2): told it failed, the user would pick again for nothing.
async function persist<K extends AppearanceKey>(key: K, value: AppearanceWrites[K]): Promise<void> {
  const write = writers[key]
  const outcome = await attempt(() => write(value, ctx))
  if (outcome.ok) return
  if (outcome.error instanceof AppSettingsStaleStoreError) {
    logger.warn('action_layer.appearance_write_stale', { key, value })
    toast.warning(t('settings:save.stale'))
    return
  }
  logger.error('action_layer.appearance_write_failed', {
    key,
    value,
    error: messageOf(outcome.error),
  })
  toast.error(t('settings:appearance.writeFailed'))
}

export function AppearanceTabPanel(): ReactElement {
  const appearance = appSettingsStore.useAppSettings((s) => s.appearance)
  const { theme } = useTheme()
  return (
    <AppearanceSettingsPanel
      themeId={appearance.themeId}
      activeThemeId={theme.id}
      density={appearance.density}
      readerFontScale={appearance.readerFontScale}
      accentOverride={appearance.accentOverride ?? null}
      showJumpToBottom={appearance.showJumpToBottom}
      onThemeChange={(themeId) => void persist('themeId', themeId)}
      onDensityChange={(density) => void persist('density', density)}
      onReaderFontScaleChange={(scale) => void persist('readerFontScale', scale)}
      onAccentChange={(hex) => void persist('accentOverride', hex)}
      onShowJumpToBottomChange={(show) => void persist('showJumpToBottom', show)}
    />
  )
}
