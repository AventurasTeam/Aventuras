import type { ReactElement } from 'react'
import { View } from 'react-native'

import { TextLink } from '@/components/compounds/text-link'
import { Select, type SelectOption } from '@/components/ui/select'
import { ONBOARDING_PROVIDER_TYPES, type OnboardingProviderType } from '@/lib/actions'
import { BUILT_PROVIDER_TYPES } from '@/lib/ai'
import { t } from '@/lib/i18n'

import { StepHeading } from './step-heading'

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
  const title = t('onboarding:providerType.title')
  const offered = ONBOARDING_PROVIDER_TYPES.filter((type) => BUILT_PROVIDER_TYPES.includes(type))
  const options = offered.map((type) => typeOption(type))
  const exit = disabled ? undefined : onOtherProviders

  return (
    <View className="gap-4">
      <StepHeading title={title} />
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
      <TextLink
        label={t('onboarding:providerType.otherProviders')}
        onPress={exit}
        disabled={disabled}
        className="self-center px-3 py-1.5"
        textClassName="text-center"
      />
    </View>
  )
}
