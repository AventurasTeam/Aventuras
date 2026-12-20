import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'

import { EffectiveDimPicker } from '@/components/embedder/effective-dim-picker'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import type { ProviderCapabilities, StorySettings } from '@/lib/db'
import {
  PROJECTED_CHAPTERS,
  clampEffectiveDim,
  dimLadder,
  disclosureVisible,
  preselectedDim,
  suggestedDim,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { wizardStore } from '@/lib/stores'
import { cn } from '@/lib/utils'

export type MemoryCostDisclosureProps = {
  embeddingBackend: StorySettings['embeddingBackend']
  capabilities: ProviderCapabilities | undefined
  /** The app default embedder the capabilities are for. */
  modelKey: string
  /** `default_story_settings.effectiveDim`; pre-selected when `1 ≤ d < nativeDim`. */
  defaultEffectiveDim: number | undefined
}

export function MemoryCostDisclosure({
  embeddingBackend,
  capabilities,
  modelKey,
  defaultEffectiveDim,
}: MemoryCostDisclosureProps) {
  const visible = disclosureVisible({ embeddingBackend }, capabilities)
  const platform = useTier() === 'phone' ? 'mobile' : 'desktop'
  const effectiveDim = wizardStore.useWizard((s) => s.state.effectiveDim)
  const touched = wizardStore.useWizard((s) => s.state.effectiveDimTouched)

  const suggestion = suggestedDim(dimLadder(capabilities), platform)
  // wizard.md → Pre-selection hierarchy: a valid app default, else the platform suggestion.
  const nativeDim = capabilities?.embeddingDim
  const preselection = preselectedDim(defaultEffectiveDim, nativeDim, suggestion)

  const [expanded, setExpanded] = useState(false)

  // Once per wizard session: persisted `touched` survives step-nav remounts (keeps a Native pick);
  // the ref stops a re-fire within one mount (a null desktop suggestion also marks touched).
  const preselectedRef = useRef(false)
  useEffect(() => {
    if (!visible || touched || preselectedRef.current) return
    preselectedRef.current = true
    wizardStore.setEffectiveDim(preselection)
  }, [visible, touched, preselection])

  if (!visible) return null

  // What Finish stores: a dim at or above native (the model changed under the pick) is native.
  const shownDim = clampEffectiveDim(effectiveDim, nativeDim)
  const headerSelection =
    shownDim != null
      ? t('wizard:memoryCost.headerDim', { dim: shownDim })
      : t('wizard:memoryCost.headerNative')

  return (
    <View testID="memory-cost-disclosure" className="rounded-md border border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        // RN-Web drops accessibilityState from the DOM; aria-expanded is what web reads.
        aria-expanded={expanded}
        onPress={() => setExpanded((prev) => !prev)}
        className="flex-row items-center gap-2 px-3 py-row-y-md"
      >
        <Icon as={expanded ? ChevronDown : ChevronRight} size="sm" className="text-fg-muted" />
        <Text className="flex-1 text-sm font-medium text-fg-primary">
          {t('wizard:memoryCost.header')} {'—'} {headerSelection}
        </Text>
      </Pressable>

      {/* Hidden, not unmounted, while collapsed: a Custom… draft and the Finish block it raises
          outlive a collapse (wizard.md → Validation gate on Finish). */}
      <View className={cn('gap-3 border-t border-border px-3 py-row-y-md', !expanded && 'hidden')}>
        <Text size="sm" variant="muted">
          {t('wizard:memoryCost.body')}
        </Text>

        <Text className="text-sm font-medium text-fg-primary">
          {t('wizard:memoryCost.effectiveDimLabel')}
        </Text>

        <EffectiveDimPicker
          capabilities={capabilities}
          modelKey={modelKey}
          value={shownDim}
          suggestion={suggestion}
          commitCustomOn="change"
          onChange={wizardStore.setEffectiveDim}
          onCustomInvalidChange={wizardStore.setCustomDimInvalid}
        />

        <Text size="xs" variant="muted">
          {t('wizard:memoryCost.footer', { chapters: PROJECTED_CHAPTERS })}
        </Text>
      </View>
    </View>
  )
}
