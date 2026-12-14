import type { ReactElement } from 'react'
import { View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { LanguagePicker } from '@/components/compounds/language-picker'
import { Text } from '@/components/ui/text'
import { t, type UiLanguage } from '@/lib/i18n'

export type LanguageSettingsPanelProps = {
  /** The stored code's resolution. */
  value: UiLanguage
  /** appliedUiLanguage(): the language on screen. */
  appliedLanguage: UiLanguage
  onChange: (code: string) => void
}

export function LanguageSettingsPanel({
  value,
  appliedLanguage,
  onChange,
}: LanguageSettingsPanelProps): ReactElement {
  return (
    <View className="gap-4">
      <FormRow label={t('common:languagePicker.label')}>
        <View className="gap-1">
          <LanguagePicker value={value} onChange={onChange} />
          {value !== appliedLanguage ? (
            <Text size="xs" variant="muted">
              {t('settings:language.restartNotice')}
            </Text>
          ) : null}
        </View>
      </FormRow>
      <Text size="sm" variant="muted">
        {t('settings:language.note')}
      </Text>
    </View>
  )
}
