import { AlertCircle, AlertTriangle, type LucideIcon } from 'lucide-react-native'
import { useEffect, type ReactElement } from 'react'
import { View } from 'react-native'

import { Icon } from '@/components/ui/icon'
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

// The two fills are near equal in luminance, so the shape tells them apart.
const TONE_GLYPH: Readonly<
  Record<Exclude<HubBadgeTone, 'neutral'>, { icon: LucideIcon; className: string }>
> = {
  warning: { icon: AlertTriangle, className: 'text-warning-fg' },
  danger: { icon: AlertCircle, className: 'text-danger-fg' },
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
  const glyph = tone === 'neutral' ? null : TONE_GLYPH[tone]
  useEffect(() => diagnosticsHubStore.reportBadgeLabel(tab, label), [tab, label])
  return (
    // Not flattened by Fabric, and no focus stop of its own: the tab's name reads the label.
    <View collapsable={false} role="img" aria-label={label}>
      {/* A tab trigger's text class (its weight, its hover recolour) must not reach the pill. */}
      <TextClassContext.Provider value={undefined}>
        <Tag
          tone={TAG_TONE[tone]}
          leading={
            glyph !== null ? (
              <Icon as={glyph.icon} aria-hidden size="sm" className={glyph.className} />
            ) : undefined
          }
        >
          {String(count)}
        </Tag>
      </TextClassContext.Provider>
    </View>
  )
}
