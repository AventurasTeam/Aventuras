import { type ReactElement } from 'react'
import { View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { Heading } from '@/components/ui/heading'
import { Stepper } from '@/components/ui/stepper'
import { Text } from '@/components/ui/text'
import { CLOSE_LORE_CREATE_CAP_MAX, CLOSE_LORE_CREATE_CAP_MIN } from '@/lib/db'
import { t } from '@/lib/i18n'

/** App-wide limits: the one Memory setting no story copies; a close reads it as it starts. */
export function LoreCreateCapRow({
  value,
  onChange,
}: {
  value: number
  onChange: (next: number) => void
}): ReactElement {
  const label = t('settings:storyDefaults.limits.loreCreates')
  return (
    <View testID="app-wide-limits" className="gap-3">
      <View className="gap-1">
        <Heading level={3}>{t('settings:storyDefaults.limits.heading')}</Heading>
        <Text size="sm" variant="muted">
          {t('settings:storyDefaults.limits.hint')}
        </Text>
      </View>
      <FormRow label={label} hint={t('settings:storyDefaults.limits.loreCreatesCaption')}>
        <Stepper
          testID="lore-create-cap"
          value={value}
          min={CLOSE_LORE_CREATE_CAP_MIN}
          max={CLOSE_LORE_CREATE_CAP_MAX}
          onChange={onChange}
          label={label}
          decrementLabel={t('settings:storyDefaults.limits.decrement')}
          incrementLabel={t('settings:storyDefaults.limits.increment')}
        />
      </FormRow>
    </View>
  )
}
