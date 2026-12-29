import type { ReactElement } from 'react'

import { InlineLink } from '@/components/ui/inline-link'
import { Text } from '@/components/ui/text'
import { byteSizeLabel, t } from '@/lib/i18n'
import { CAPTURE_CAP, type StoryCaptureTotals } from '@/lib/probe'

import type { ProbeSwitch } from './use-story-probe-switch'

type StatusLineProps = {
  probe: ProbeSwitch | null
  totals: StoryCaptureTotals | null
  branchId: string
  onOpenStorySettings: () => void
}

const SEPARATOR = ' · '

function countParts(
  probe: ProbeSwitch | null,
  totals: StoryCaptureTotals,
  branchId: string,
): string[] {
  const { count, storedBytes, byBranch } = totals
  if (count === 0 && probe === 'off') return []
  const ofCap = t('diagnostics:probe.list.status.ofCap', { n: count, cap: CAPTURE_CAP })
  if (count === 0) return [ofCap]
  const parts = [
    probe === 'off' ? t('diagnostics:probe.list.status.kept', { count }) : ofCap,
    t('diagnostics:probe.list.status.onBranch', { n: byBranch.get(branchId)?.count ?? 0 }),
    byteSizeLabel(storedBytes),
  ]
  return probe === 'on' && count >= CAPTURE_CAP
    ? [...parts, t('diagnostics:probe.list.status.atCap')]
    : parts
}

/** The story's switch and what its captures take; the half that isn't known yet is left out. */
export function StatusLine({
  probe,
  totals,
  branchId,
  onOpenStorySettings,
}: StatusLineProps): ReactElement | null {
  if (probe === null && totals === null) return null
  const words = [
    ...(probe === null ? [] : [t(`diagnostics:probe.list.status.${probe}`)]),
    ...(totals === null ? [] : countParts(probe, totals, branchId)),
  ].join(SEPARATOR)
  return (
    <Text size="xs" variant="secondary">
      {words}
      {probe === 'off' ? (
        <>
          {SEPARATOR}
          <InlineLink size="xs" onPress={onOpenStorySettings}>
            {t('diagnostics:probe.list.status.storySettings')}
          </InlineLink>
        </>
      ) : null}
    </Text>
  )
}
