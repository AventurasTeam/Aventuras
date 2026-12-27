import { useRouter } from 'expo-router'
import { useEffect, type ReactElement } from 'react'

import { DiagnosticsSettingsPanel } from '@/components/compounds/diagnostics-settings-panel'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useDiagnosticsGate } from '@/hooks/use-diagnostics-gate'
import { useSurfaceNavigate } from '@/hooks/use-surface-navigate'
import {
  AppSettingsStaleStoreError,
  setDebugLevelEnabled,
  setDiagnosticsEnabled,
} from '@/lib/actions'
import { db, runInTransaction, type AppSettingsDiagnostics } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { appSettingsStore, currentStoryStore, rehydrateStories, storiesStore } from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import { activationStory } from '../activation-story'
import { storySettingsTabHref } from '../settings-links'
import type { AppSettingsPanelData } from '../tab-panels'

const ctx = { db, runInTransaction }

const writers = {
  enabled: setDiagnosticsEnabled,
  debug_level_enabled: setDebugLevelEnabled,
} satisfies Record<keyof AppSettingsDiagnostics, unknown>

// As the Appearance tab's: a stale write landed (C2), so it warns; any other failure toasts.
async function persist(key: keyof AppSettingsDiagnostics, value: boolean): Promise<void> {
  const outcome = await attempt(() => writers[key](value, ctx))
  if (outcome.ok) return
  if (outcome.error instanceof AppSettingsStaleStoreError) {
    logger.warn('action_layer.diagnostics_write_stale', { key, value })
    toast.warning(t('settings:save.stale'))
    return
  }
  logger.error('action_layer.diagnostics_write_failed', {
    key,
    value,
    error: messageOf(outcome.error),
  })
  toast.error(t('settings:diagnostics.writeFailed'))
}

export function DiagnosticsTabPanel({
  activeTab,
}: Pick<AppSettingsPanelData, 'activeTab'>): ReactElement {
  const router = useRouter()
  const navigate = useSurfaceNavigate()
  const { storedEnabled, forcedOn } = useDiagnosticsGate()
  const debugEnabled = appSettingsStore.useAppSettings((s) => s.diagnostics.debug_level_enabled)

  // Every panel mounts with App Settings, so a read at mount would run whichever tab opened it.
  const shown = activeTab === 'diagnostics'
  useEffect(() => {
    if (shown) void rehydrateStories(db)
  }, [shown])
  const rows = storiesStore.useStories((s) => s.rows)
  const openStoryId = currentStoryStore.useCurrentStory((open) => open?.storyId ?? null)
  const story = activationStory(rows, openStoryId)

  return (
    <>
      <DiagnosticsSettingsPanel
        enabled={storedEnabled}
        forcedOn={forcedOn}
        debugEnabled={debugEnabled}
        onToggleEnabled={(next) => void persist('enabled', next)}
        onToggleDebug={(next) => void persist('debug_level_enabled', next)}
        probeStory={
          story == null
            ? undefined
            : {
                title:
                  story.title.trim() === '' ? t('settings:embedding.remove.untitled') : story.title,
                onOpen: () => navigate(storySettingsTabHref(story.id, 'memory')),
              }
        }
      />
      {__DEV__ ? (
        <Button variant="secondary" onPress={() => router.push('/dev')}>
          <Text>{t('settings:diagnostics.devRoutes')}</Text>
        </Button>
      ) : null}
    </>
  )
}
