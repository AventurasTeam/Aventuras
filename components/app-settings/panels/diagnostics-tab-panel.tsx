import { useRouter } from 'expo-router'
import { type ReactElement } from 'react'

import { DiagnosticsSettingsPanel } from '@/components/compounds/diagnostics-settings-panel'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useDiagnosticsGate } from '@/hooks/use-diagnostics-gate'
import { setDebugLevelEnabled, setDiagnosticsEnabled } from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

const ctx = { db, runInTransaction }

export function DiagnosticsTabPanel(): ReactElement {
  const router = useRouter()
  const { storedEnabled, forcedOn } = useDiagnosticsGate()
  const debugEnabled = appSettingsStore.useAppSettings((s) => s.diagnostics.debug_level_enabled)
  return (
    <>
      <DiagnosticsSettingsPanel
        enabled={storedEnabled}
        forcedOn={forcedOn}
        debugEnabled={debugEnabled}
        onToggleEnabled={(next) => void setDiagnosticsEnabled(next, ctx)}
        onToggleDebug={(next) => void setDebugLevelEnabled(next, ctx)}
      />
      {__DEV__ ? (
        <Button variant="secondary" onPress={() => router.push('/dev')}>
          <Text>{t('settings:diagnostics.devRoutes')}</Text>
        </Button>
      ) : null}
    </>
  )
}
