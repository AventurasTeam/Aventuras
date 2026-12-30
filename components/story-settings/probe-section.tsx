import { useRef, useState, type ReactElement } from 'react'
import { View } from 'react-native'

import { settingsTabHref } from '@/components/app-settings/settings-links'
import { SwitchRow } from '@/components/compounds/switch-row'
import { ClearCapturesConfirm } from '@/components/diagnostics/probe/capture-confirms'
import { FailedWritesLine } from '@/components/diagnostics/probe/failed-writes-line'
import { useCaptureTotals } from '@/components/diagnostics/probe/use-capture-totals'
import { useFailedCaptureWrites } from '@/components/diagnostics/probe/use-failed-capture-writes'
import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { useReclaimLostFocus } from '@/components/ui/focus-hand-off'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { useAboveStoryNavigate } from '@/hooks/use-above-story-navigate'
import { useDiagnosticsGate } from '@/hooks/use-diagnostics-gate'
import { useTier } from '@/hooks/use-tier'
import type { StorySettings } from '@/lib/db'
import { formatEntryRef } from '@/lib/entry-refs'
import { byteSizeLabel, t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'
import type { CapturePointer, StoryCaptureTotals } from '@/lib/probe'
import { diagnosticsHubStore, withListShown } from '@/lib/stores'

import { useStorySettingsSaveSession, useStorySettingsSection } from './save-session'

type ProbeSectionViewProps = {
  /** Diagnostics capture is on, a dev build's forced gate included. */
  gateOn: boolean
  probeOn: boolean
  onProbeChange: (next: boolean) => void
  /** A run holds the edit gate: it holds the switch alone. */
  disabled: boolean
  disabledReason?: string
  onOpenDiagnosticsSettings: () => void
  /** The story's captures, on every branch; null until a count lands. */
  totals: StoryCaptureTotals | null
  /** The last count failed; it shows only before one has landed. */
  totalsFailed: boolean
  /** Captures in a row that couldn't be saved. */
  failedWrites: number
  onOpenProbe: () => void
  onClear: () => void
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

function pointerCopy({ chapterNumber, entryNumber }: CapturePointer) {
  return { chapter: chapterNumber, entry: formatEntryRef(entryNumber) }
}

function nothingToClear(totals: StoryCaptureTotals | null): boolean {
  return totals === null || totals.count === 0
}

function statsCopy(totals: StoryCaptureTotals | null, failed: boolean): string {
  if (totals === null) {
    return failed
      ? t('storySettings:memory.probe.stats.failed')
      : t('storySettings:memory.probe.stats.loading')
  }
  const { count, storedBytes, oldest, newest } = totals
  if (count === 0) return t('storySettings:memory.probe.stats.none')
  const parts = [t('storySettings:memory.probe.stats.count', { count }), byteSizeLabel(storedBytes)]
  // Null when that capture's summary can't be read.
  if (oldest !== null) {
    parts.push(t('storySettings:memory.probe.stats.oldest', pointerCopy(oldest)))
  }
  if (newest !== null) {
    parts.push(t('storySettings:memory.probe.stats.newest', pointerCopy(newest)))
  }
  return parts.join(' · ')
}

export function ProbeSectionView({
  gateOn,
  probeOn,
  onProbeChange,
  disabled,
  disabledReason,
  onOpenDiagnosticsSettings,
  totals,
  totalsFailed,
  failedWrites,
  onOpenProbe,
  onClear,
}: ProbeSectionViewProps): ReactElement {
  // touch.md → Touch-target floor.
  const buttonClass = useTier() === 'phone' ? 'min-h-touch' : undefined
  return (
    <View className="gap-3">
      <Heading level={3}>{t('storySettings:memory.probe.heading')}</Heading>
      {/* No gap inside: the gate-off hint is about this switch, not the stats below. */}
      <View>
        <SwitchRow
          label={t('storySettings:memory.probe.label')}
          hint={t('storySettings:memory.probe.hint')}
          checked={probeOn}
          onCheckedChange={onProbeChange}
          disabled={disabled || !gateOn}
          // The gate's reason first: it outlasts the run's.
          disabledReason={gateOn ? disabledReason : t('storySettings:memory.probe.gateOff.reason')}
          // The row's own foot would still set the hint as far off as the stats.
          className={gateOn ? undefined : 'pb-1'}
        />
        {gateOn ? null : <GateOffHint onOpenSettings={onOpenDiagnosticsSettings} />}
      </View>
      <Text size="sm" variant="muted">
        {statsCopy(totals, totalsFailed)}
      </Text>
      <FailedWritesLine count={failedWrites} />
      <View className="flex-row flex-wrap items-center gap-2">
        {gateOn ? (
          <Button variant="secondary" size="sm" className={buttonClass} onPress={onOpenProbe}>
            <Text>{`${t('storySettings:memory.probe.openProbe')}${LABEL_SLACK}`}</Text>
          </Button>
        ) : null}
        <Button
          variant="secondary"
          size="sm"
          className={buttonClass}
          // Never `disabled`'s: captures aren't story state, so a run doesn't hold them.
          disabled={nothingToClear(totals)}
          onPress={onClear}
        >
          <Text className="text-danger">
            {`${t('storySettings:memory.probe.clearAll')}${LABEL_SLACK}`}
          </Text>
        </Button>
      </View>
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

/** story-settings.md → Probe: the switch saves with the tab; everything below it acts at once. */
export function ProbeSection({
  storyId,
  settings,
  active,
  disabled,
  disabledReason,
}: ProbeSectionProps): ReactElement {
  const stored = settings.probe_mode_active
  // The unsaved switch; null follows `stored`, which another screen of the story can change.
  const [edit, setEdit] = useState<boolean | null>(null)
  const draft = edit ?? stored
  const [clearing, setClearing] = useState(false)
  const { effectiveEnabled } = useDiagnosticsGate()
  const session = useStorySettingsSaveSession()
  const navigate = useAboveStoryNavigate()
  // Not resting: nothing tells this screen that it shows again.
  const { totals, failed } = useCaptureTotals(storyId, { resting: false, enabled: active })
  const failedWrites = useFailedCaptureWrites(storyId)
  // The question ends with what it asks about, or a later capture would open it again.
  if (clearing && nothingToClear(totals)) setClearing(false)
  // The confirm hands the focus back to its button, which then disables under it.
  const root = useRef<View>(null)
  useReclaimLostFocus(root, nothingToClear(totals) ? 'none' : 'some')
  // Held through a save: a flip back while the write is out is an edit once it lands.
  if (edit === stored && !session.saving) setEdit(null)

  useStorySettingsSection({
    // Sorts after `memory-knobs`: the save bar lists a tab's sections by id.
    id: 'memory-probe',
    tab: 'memory',
    dirtyFields: draft === stored ? [] : [t('storySettings:memory.probe.field')],
    getPatch: () => ({ probe_mode_active: draft }),
    reset: () => setEdit(null),
  })

  // The hub's writes wait with the navigation, so a Cancel leaves the hub as it was. On the story
  // the hub already shows, the param changes neither its tab nor what its probe tab has open.
  const openProbe = () =>
    session.requestLeave(() => {
      diagnosticsHubStore.openTab('probe')
      diagnosticsHubStore.setSlot('probe', withListShown)
      navigate(`/diagnostics?story=${encodeURIComponent(storyId)}`)
    })

  return (
    // One element: a closed dialog's root still draws a View, which the host's gap would space out.
    <View ref={root} className="web:outline-none">
      <ProbeSectionView
        gateOn={effectiveEnabled}
        probeOn={draft}
        onProbeChange={setEdit}
        disabled={disabled}
        disabledReason={disabledReason}
        onOpenDiagnosticsSettings={() =>
          session.requestLeave(() => navigate(settingsTabHref('diagnostics')))
        }
        totals={totals}
        totalsFailed={failed}
        failedWrites={failedWrites}
        onOpenProbe={openProbe}
        onClear={() => setClearing(true)}
      />
      {totals === null ? null : (
        <ClearCapturesConfirm
          open={clearing}
          onOpenChange={setClearing}
          storyId={storyId}
          totals={totals}
          probeOn={stored}
        />
      )}
    </View>
  )
}

export type { ProbeSectionProps, ProbeSectionViewProps }
