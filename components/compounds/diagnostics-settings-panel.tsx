import { type ReactElement } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { SwitchRow } from '@/components/compounds/switch-row'
import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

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

function ProbeStoryLink({ title, onOpen }: ProbeStory): ReactElement {
  const isPhone = useTier() === 'phone'
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onOpen}
      {...webEnterProps(onOpen)}
      className={cn(
        'self-start py-2 active:opacity-70',
        isPhone && 'min-h-touch justify-center',
        Platform.select({
          web: 'cursor-pointer outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-focus-ring',
        }),
      )}
    >
      <Text size="sm" className="text-accent underline">
        {`${t('settings:diagnostics.probeLink', { title })}${LABEL_SLACK}`}
      </Text>
    </Pressable>
  )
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
          <ProbeStoryLink title={probeStory.title} onOpen={probeStory.onOpen} />
        )}
      </View>
    </View>
  )
}

export type { DiagnosticsSettingsPanelProps }
