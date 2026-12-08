import { View } from 'react-native'

import { Select, type SelectOption } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import type { ExecutionProviderName } from '@/lib/embedder'
import { t } from '@/lib/i18n'

export type ExecutionProviderSelectProps = {
  value: ExecutionProviderName
  options: readonly ExecutionProviderName[]
  onChange: (ep: ExecutionProviderName) => void
  disabled?: boolean
  /** An embedder error to show under the select (a refused change). */
  error?: string | null
  testID?: string
}

export function ExecutionProviderSelect({
  value,
  options,
  onChange,
  disabled = false,
  error = null,
  testID,
}: ExecutionProviderSelectProps) {
  const label = t('embedder:executionProvider.label')
  const selectOptions: SelectOption[] = options.map((ep) => ({
    value: ep,
    label: t(`embedder:executionProvider.option.${ep}` as const),
  }))
  return (
    <View className="gap-1.5" testID={testID}>
      <Text size="sm" variant="muted">
        {label}
      </Text>
      <Select
        mode="dropdown"
        label={label}
        options={selectOptions}
        value={value}
        disabled={disabled}
        onValueChange={(picked) => {
          const ep = options.find((option) => option === picked)
          if (ep !== undefined) onChange(ep)
        }}
      />
      <Text size="xs" variant="muted">
        {t('embedder:executionProvider.warning')}
      </Text>
      {error != null ? (
        <View className="gap-0.5">
          <Text size="sm" className="text-danger">
            {t('embedder:executionProvider.changeFailed')}
          </Text>
          <Text size="xs" className="font-mono">
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  )
}
