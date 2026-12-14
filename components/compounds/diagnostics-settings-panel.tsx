import { View } from 'react-native'

import { SwitchRow } from '@/components/compounds/switch-row'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

type DiagnosticsSettingsPanelProps = {
  /** The stored flag. */
  enabled: boolean
  debugEnabled: boolean
  /** A dev build forces capture on: the master reads checked and locked. */
  forcedOn?: boolean
  onToggleEnabled: (next: boolean) => void
  onToggleDebug: (next: boolean) => void
}

export function DiagnosticsSettingsPanel({
  enabled,
  debugEnabled,
  forcedOn = false,
  onToggleEnabled,
  onToggleDebug,
}: DiagnosticsSettingsPanelProps) {
  const forcedHint = t('settings:diagnostics.forcedHint')
  const effectiveEnabled = forcedOn || enabled
  return (
    <View className="gap-1">
      <SwitchRow
        label={t('settings:diagnostics.enableLabel')}
        hint={forcedOn ? forcedHint : t('settings:diagnostics.enableHint')}
        checked={effectiveEnabled}
        onCheckedChange={onToggleEnabled}
        disabled={forcedOn}
        disabledReason={forcedHint}
      />
      <SwitchRow
        label={t('settings:diagnostics.debugLabel')}
        hint={t('settings:diagnostics.debugHint')}
        checked={debugEnabled}
        onCheckedChange={onToggleDebug}
        disabled={!effectiveEnabled}
      />
      <View className="mt-3 gap-1 px-row-x-md">
        <Heading level={2} size="sm">
          {t('settings:diagnostics.probeTitle')}
        </Heading>
        <Text variant="muted" size="sm">
          {t('settings:diagnostics.probeBody')}
        </Text>
      </View>
    </View>
  )
}

export type { DiagnosticsSettingsPanelProps }
