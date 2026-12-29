import { View } from 'react-native'

import { SwitchRow } from '@/components/compounds/switch-row'
import { TextLink } from '@/components/compounds/text-link'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

type ProbeStory = { title: string; onOpen: () => void }

type DiagnosticsSettingsPanelProps = {
  /** The stored flag. */
  enabled: boolean
  debugEnabled: boolean
  /** A dev build forces capture on: the master reads checked and locked. */
  forcedOn?: boolean
  onToggleEnabled: (next: boolean) => void
  onToggleDebug: (next: boolean) => void
  /** The story the Probe copy links to; absent draws no link. */
  probeStory?: ProbeStory
}

export function DiagnosticsSettingsPanel({
  enabled,
  debugEnabled,
  forcedOn = false,
  onToggleEnabled,
  onToggleDebug,
  probeStory,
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
        {probeStory == null ? null : (
          <TextLink
            label={t('settings:diagnostics.probeLink', { title: probeStory.title })}
            onPress={probeStory.onOpen}
            className="self-start py-2"
          />
        )}
      </View>
    </View>
  )
}

export type { DiagnosticsSettingsPanelProps }
