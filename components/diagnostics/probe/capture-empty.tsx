import type { ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'
import type { StoryCaptureTotals } from '@/lib/probe'

import type { ProbeSwitch } from './use-story-probe-switch'
import { FilterEmptyState } from '../filter-empty-state'

export type CaptureEmptyKind = 'none-probe-on' | 'none-probe-off' | 'none-on-branch' | 'no-match'

type CaptureEmptyInput = {
  /** Null until the totals land; read only for a branch with no rows. */
  totals: StoryCaptureTotals | null
  branchId: string
  probe: ProbeSwitch
  /** The branch's rows before the filter. */
  branchRows: number
  /** Cards the filter leaves. */
  shown: number
}

/**
 * Whether the story's other branches hold any. Totals land apart from the list, so for a branch
 * whose list is empty their count of that branch, and so of the story, can be out of date.
 */
export function capturesElsewhere(
  { count, byBranch }: StoryCaptureTotals,
  branchId: string,
): boolean {
  return count > (byBranch.get(branchId)?.count ?? 0)
}

/** Null while there are cards to show, or no totals yet to tell the first three apart. */
export function captureEmptyKind({
  totals,
  branchId,
  probe,
  branchRows,
  shown,
}: CaptureEmptyInput): CaptureEmptyKind | null {
  if (branchRows > 0) return shown === 0 ? 'no-match' : null
  if (totals === null) return null
  if (capturesElsewhere(totals, branchId)) return 'none-on-branch'
  return probe === 'on' ? 'none-probe-on' : 'none-probe-off'
}

/** Not with no captures at all; on phone the row's branch picker is the way off an empty branch. */
export function showsFilterRow(kind: CaptureEmptyKind | null): boolean {
  return kind !== 'none-probe-on' && kind !== 'none-probe-off'
}

// Stands where the link goes, so a translator gets the sentence whole and places it freely.
const PLACE_SLOT = '<place>'

/** `EmptyState`'s title takes a string, and this one holds a link. */
function ProbeOffState({ onOpenStorySettings }: { onOpenStorySettings: () => void }): ReactElement {
  const [before, after] = t('diagnostics:probe.list.empty.probeOff', { place: PLACE_SLOT }).split(
    PLACE_SLOT,
  )
  return (
    <View className="items-center px-6 py-6">
      <Text className="text-center font-medium text-fg-primary">
        {before}
        <Text
          accessibilityRole="link"
          onPress={onOpenStorySettings}
          {...webEnterProps(onOpenStorySettings)}
          className="font-medium text-fg-primary underline"
        >
          {t('diagnostics:probe.list.status.storySettings')}
        </Text>
        {`${after ?? ''}${LABEL_SLACK}`}
      </Text>
    </View>
  )
}

export function CaptureEmpty({
  kind,
  onOpenStorySettings,
}: {
  kind: CaptureEmptyKind
  onOpenStorySettings: () => void
}): ReactElement {
  switch (kind) {
    case 'none-probe-on':
      return (
        <FilterEmptyState title={`${t('diagnostics:probe.list.empty.probeOn')}${LABEL_SLACK}`} />
      )
    case 'none-probe-off':
      return <ProbeOffState onOpenStorySettings={onOpenStorySettings} />
    case 'none-on-branch':
      return (
        <FilterEmptyState title={`${t('diagnostics:probe.list.empty.onBranch')}${LABEL_SLACK}`} />
      )
    case 'no-match':
      return (
        <FilterEmptyState title={`${t('diagnostics:probe.list.empty.noMatch')}${LABEL_SLACK}`} />
      )
  }
}
