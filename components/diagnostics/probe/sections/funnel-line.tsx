import type { ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

import { figureLine } from './figure'
import { FigureText } from './figure-text'
import type { FunnelFigures } from './funnel'

/** One type's funnel (memory-probe.md → Per-type tabs), its figures drawn as handed, never clamped. */
export function FunnelLine({ figures }: { figures: FunnelFigures }): ReactElement {
  const { pool, kept, aboveThreshold, seated, byKeyword, tokensUsed, budget, skipped, stale } =
    figures
  const counts = { pool, kept, above: aboveThreshold, seated }
  const stages =
    byKeyword === 0
      ? t('diagnostics:probe.sections.funnel.stages', counts)
      : t('diagnostics:probe.sections.funnel.stagesByKeyword', { ...counts, byKeyword })
  const after = [
    ...(skipped === 0 ? [] : [t('diagnostics:probe.sections.funnel.skipped', { n: skipped })]),
    ...(stale === 0 ? [] : [t('diagnostics:probe.sections.funnel.stale', { n: stale })]),
  ]
  const spent = figureLine({ used: tokensUsed, budget }, (worded) =>
    [t('diagnostics:probe.sections.funnel.tokens', worded), ...after].join(' · '),
  )
  return (
    <View className="flex-row flex-wrap gap-x-4 gap-y-1">
      <Text size="xs">{`${stages}${LABEL_SLACK}`}</Text>
      <FigureText size="xs" variant="secondary" line={spent} />
    </View>
  )
}
