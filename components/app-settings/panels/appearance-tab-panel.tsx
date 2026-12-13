import { type ReactElement } from 'react'

import { AppearanceSettingsPanel } from '@/components/compounds/appearance-settings-panel'
import {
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

type AppearanceKey = Exclude<keyof Appearance, 'readerRailCollapsed'>

// The controls read the store, so a failed write leaves each on its stored value; the toast says why.
async function persist(key: AppearanceKey, write: () => Promise<void>): Promise<void> {
  const outcome = await attempt(write)
  if (outcome.ok) return
  logger.error('action_layer.appearance_write_failed', { key, error: messageOf(outcome.error) })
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
      onThemeChange={(themeId) => void persist('themeId', () => setAppearanceThemeId(themeId, ctx))}
      onDensityChange={(density) =>
        void persist('density', () => setAppearanceDensity(density, ctx))
      }
      onReaderFontScaleChange={(scale) =>
        void persist('readerFontScale', () => setReaderFontScale(scale, ctx))
      }
      onAccentChange={(hex) => void persist('accentOverride', () => setAccentOverride(hex, ctx))}
      onShowJumpToBottomChange={(show) =>
        void persist('showJumpToBottom', () => setShowJumpToBottom(show, ctx))
      }
    />
  )
}
