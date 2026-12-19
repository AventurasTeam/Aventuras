import type { ReactElement } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { Heading } from '@/components/ui/heading'
import { Select, type SelectOption } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { useTier } from '@/hooks/use-tier'
import { ONBOARDING_PROVIDER_TYPES, type OnboardingProviderType } from '@/lib/actions'
import { BUILT_PROVIDER_TYPES } from '@/lib/ai'
import { t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

export type ProviderTypeStepProps = {
  value: OnboardingProviderType | null
  onChange: (type: OnboardingProviderType) => void
  onOtherProviders: () => void
  disabled?: boolean
}

function typeOption(type: OnboardingProviderType): SelectOption {
  const description = t(`onboarding:providerType.descriptions.${type}`)
  return {
    value: type,
    label: t(`settings:providers.types.${type}`),
    // A radio card holds one description: the warning is its second line.
    description:
      type === 'openai-compatible'
        ? `${description}\n${t('onboarding:providerType.extraSetup')}`
        : description,
  }
}

function typeOf(value: string): OnboardingProviderType | undefined {
  return ONBOARDING_PROVIDER_TYPES.find((type) => type === value)
}

export function ProviderTypeStep({
  value,
  onChange,
  onOtherProviders,
  disabled = false,
}: ProviderTypeStepProps): ReactElement {
  const isPhone = useTier() === 'phone'
  const title = t('onboarding:providerType.title')
  const offered = ONBOARDING_PROVIDER_TYPES.filter((type) => BUILT_PROVIDER_TYPES.includes(type))
  const options = offered.map((type) => typeOption(type))
  const exit = disabled ? undefined : onOtherProviders

  return (
    <View className="gap-4">
      <View className="gap-2">
        <Heading level={2} size="base">
          {title}
        </Heading>
        <View className="h-px bg-border" />
      </View>
      <Select
        mode="radio"
        label={title}
        options={options}
        value={value ?? undefined}
        disabled={disabled}
        onValueChange={(picked) => {
          const type = typeOf(picked)
          if (type !== undefined) onChange(type)
        }}
      />
      <Pressable
        accessibilityRole="link"
        onPress={exit}
        {...webEnterProps(exit)}
        disabled={disabled}
        // A className-only disabled style still takes a web click; the style gates it.
        style={disabled ? POINTER_EVENTS_NONE : undefined}
        className={cn(
          'self-center rounded-sm px-3 py-1.5',
          isPhone && 'min-h-touch justify-center',
          disabled
            ? 'opacity-50'
            : cn(
                'active:opacity-70',
                Platform.select({
                  web: 'cursor-pointer outline-none hover:opacity-70 focus-visible:ring-2 focus-visible:ring-focus-ring',
                }),
              ),
        )}
      >
        <Text size="sm" variant="secondary" className="text-center underline">
          {t('onboarding:providerType.otherProviders')}
        </Text>
      </Pressable>
    </View>
  )
}
