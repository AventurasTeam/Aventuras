import { useState, type ReactElement } from 'react'
import { View } from 'react-native'

import { settingsTabHref } from '@/components/app-settings/settings-links'
import { SwitchRow } from '@/components/compounds/switch-row'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { useAboveStoryNavigate } from '@/hooks/use-above-story-navigate'
import { useDiagnosticsGate } from '@/hooks/use-diagnostics-gate'
import type { StorySettings } from '@/lib/db'
import { t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'

import { useStorySettingsSaveSession, useStorySettingsSection } from './save-session'

type ProbeSectionViewProps = {
  /** Diagnostics capture is on, a dev build's forced gate included. */
  gateOn: boolean
  probeOn: boolean
  onProbeChange: (next: boolean) => void
  /** A run holds the edit gate. */
  disabled: boolean
  disabledReason?: string
  onOpenDiagnosticsSettings: () => void
}

// Stands where the link goes, so a translator gets the sentence whole and places it freely.
const PLACE_SLOT = '<place>'

// Its own line: a SwitchRow's hint is a string inside the row's one press target.
function GateOffHint({ onOpenSettings }: { onOpenSettings: () => void }): ReactElement {
  const [before, after] = t('storySettings:memory.probe.gateOff.hint', { place: PLACE_SLOT }).split(
    PLACE_SLOT,
  )
  return (
    <View className="px-row-x-md">
      <Text size="sm" variant="muted">
        {before}
        <Text
          size="sm"
          className="text-fg-primary underline"
          accessibilityRole="link"
          onPress={onOpenSettings}
          {...webEnterProps(onOpenSettings)}
        >
          {t('storySettings:memory.probe.gateOff.link')}
        </Text>
        {after}
      </Text>
    </View>
  )
}

export function ProbeSectionView({
  gateOn,
  probeOn,
  onProbeChange,
  disabled,
  disabledReason,
  onOpenDiagnosticsSettings,
}: ProbeSectionViewProps): ReactElement {
  return (
    <View className="gap-3">
      <Heading level={3}>{t('storySettings:memory.probe.heading')}</Heading>
      <SwitchRow
        label={t('storySettings:memory.probe.label')}
        hint={t('storySettings:memory.probe.hint')}
        checked={probeOn}
        onCheckedChange={onProbeChange}
        disabled={disabled || !gateOn}
        // The gate's reason first: it outlasts the run's.
        disabledReason={gateOn ? disabledReason : t('storySettings:memory.probe.gateOff.reason')}
      />
      {gateOn ? null : <GateOffHint onOpenSettings={onOpenDiagnosticsSettings} />}
    </View>
  )
}

type ProbeSectionProps = {
  storyId: string
  settings: StorySettings
  /** The Memory tab is shown: every tab's panel stays mounted. */
  active: boolean
  disabled: boolean
  disabledReason?: string
}

/** story-settings.md → Probe: the switch saves with the tab, in a section of its own. */
export function ProbeSection({
  settings,
  disabled,
  disabledReason,
}: ProbeSectionProps): ReactElement {
  const stored = settings.probe_mode_active
  const [draft, setDraft] = useState(stored)
  const { effectiveEnabled } = useDiagnosticsGate()
  const session = useStorySettingsSaveSession()
  const navigate = useAboveStoryNavigate()

  useStorySettingsSection({
    // Sorts after `memory-knobs`: the save bar lists a tab's sections by id.
    id: 'memory-probe',
    tab: 'memory',
    dirtyFields: draft === stored ? [] : [t('storySettings:memory.probe.field')],
    getPatch: () => ({ probe_mode_active: draft }),
    reset: () => setDraft(stored),
  })

  return (
    <ProbeSectionView
      gateOn={effectiveEnabled}
      probeOn={draft}
      onProbeChange={setDraft}
      disabled={disabled}
      disabledReason={disabledReason}
      onOpenDiagnosticsSettings={() =>
        session.requestLeave(() => navigate(settingsTabHref('diagnostics')))
      }
    />
  )
}

export type { ProbeSectionProps, ProbeSectionViewProps }
