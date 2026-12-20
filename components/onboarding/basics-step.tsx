import { useEffect, useRef, type ReactElement, type ReactNode } from 'react'
import { Platform, View } from 'react-native'

import { DensityPicker } from '@/components/compounds/density-picker'
import { LanguagePicker } from '@/components/compounds/language-picker'
import { ThemePicker } from '@/components/compounds/theme-picker'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import type { OnboardingBasics } from '@/lib/actions'
import type { DensitySetting } from '@/lib/density'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export type BasicsStepProps = {
  basics: OnboardingBasics
  onLanguageChange: (code: string) => void
  onThemeChange: (themeId: string) => void
  onDensityChange: (density: DensitySetting) => void
  /** The mount took a language hand-off: focus the language trigger (web). */
  focusLanguage?: boolean
  disabled?: boolean
}

// Canon's `[110px label] [control]` row, kept on phone too (onboarding.md → Mobile expression).
function BasicsRow({
  label,
  alignTop = false,
  children,
}: {
  label: string
  alignTop?: boolean
  children: ReactNode
}): ReactElement {
  return (
    <View className={cn('flex-row gap-4', alignTop ? 'items-start' : 'items-center')}>
      <Text size="sm" className={cn('w-[110px]', alignTop && 'pt-0.5')}>
        {label}
      </Text>
      <View className="min-w-0 flex-1">{children}</View>
    </View>
  )
}

export function BasicsStep({
  basics,
  onLanguageChange,
  onThemeChange,
  onDensityChange,
  focusLanguage = false,
  disabled = false,
}: BasicsStepProps): ReactElement {
  const languageTrigger = useRef<View>(null)

  useEffect(() => {
    if (!focusLanguage || Platform.OS !== 'web') return
    // Deferred a tick so it lands after the closing dropdown's own focus return.
    const timer = setTimeout(() => {
      const node = languageTrigger.current as unknown as Partial<HTMLElement> | null
      node?.focus?.({ preventScroll: true })
    }, 0)
    return () => clearTimeout(timer)
  }, [focusLanguage])

  return (
    <View className="gap-5">
      <View className="gap-2">
        <Heading level={2} size="base">
          {t('onboarding:basics.title')}
        </Heading>
        <View className="h-px bg-border" />
        <Text size="sm" variant="muted">
          {t('onboarding:basics.intro')}
        </Text>
      </View>
      <View className="gap-3.5">
        <BasicsRow label={t('common:languagePicker.label')}>
          <LanguagePicker
            value={basics.uiLanguage}
            onChange={onLanguageChange}
            disabled={disabled}
            triggerRef={languageTrigger}
          />
        </BasicsRow>
        <BasicsRow label={t('settings:appearance.theme.label')}>
          <ThemePicker value={basics.themeId} onChange={onThemeChange} disabled={disabled} />
        </BasicsRow>
        <BasicsRow label={t('settings:appearance.density.label')} alignTop>
          <DensityPicker value={basics.density} onChange={onDensityChange} disabled={disabled} />
        </BasicsRow>
      </View>
    </View>
  )
}
