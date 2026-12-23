import { useEffect, type ReactElement } from 'react'
import { View } from 'react-native'

import { Tag, type TagTone } from '@/components/ui/tag'
import { TextClassContext } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, type HubTabId } from '@/lib/stores'

export type HubBadgeTone = 'neutral' | 'warning' | 'danger'

const TAG_TONE: Readonly<Record<HubBadgeTone, TagTone>> = {
  neutral: 'default',
  warning: 'warning',
  danger: 'danger',
}

/** The count, then the tone's meaning when it isn't neutral: severity is never colour alone. */
export function hubBadgeLabel(count: number, tone: HubBadgeTone): string {
  if (tone === 'warning') return t('diagnostics:badge.withWarnings', { count })
  if (tone === 'danger') return t('diagnostics:badge.withErrors', { count })
  return String(count)
}

/**
 * A tab's count pill. It reports its spoken text to the hub store, which the Select form's native
 * options read as their descriptions: the shell can't reach a badge inside the Select's portal.
 */
export function HubTabBadge({
  tab,
  count,
  tone,
}: {
  tab: HubTabId
  count: number
  tone: HubBadgeTone
}): ReactElement {
  const label = hubBadgeLabel(count, tone)
  useEffect(() => diagnosticsHubStore.reportBadgeLabel(tab, label), [tab, label])
  return (
    // Not flattened by Fabric, and no focus stop of its own: the tab's name reads the label.
    <View collapsable={false} role="img" aria-label={label}>
      {/* A tab trigger's text class (its weight, its hover recolour) must not reach the pill. */}
      <TextClassContext.Provider value={undefined}>
        <Tag tone={TAG_TONE[tone]}>{String(count)}</Tag>
      </TextClassContext.Provider>
    </View>
  )
}
