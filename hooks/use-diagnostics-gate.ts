import { isDevDiagnosticsForced } from '@/lib/diagnostics'
import { appSettingsStore } from '@/lib/stores'

export type DiagnosticsGate = {
  /** forcedOn || storedEnabled: what the sinks run on. */
  effectiveEnabled: boolean
  /** app_settings.diagnostics.enabled, live from the store. */
  storedEnabled: boolean
  /** A dev build forces capture on. */
  forcedOn: boolean
}

export function useDiagnosticsGate(): DiagnosticsGate {
  const storedEnabled = appSettingsStore.useAppSettings((s) => s.diagnostics.enabled)
  const forcedOn = isDevDiagnosticsForced()
  return { effectiveEnabled: forcedOn || storedEnabled, storedEnabled, forcedOn }
}
