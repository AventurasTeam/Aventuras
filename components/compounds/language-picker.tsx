import type { ReactElement, Ref } from 'react'
import type { View } from 'react-native'

import { Select, type SelectOption } from '@/components/ui/select'
import { bundledUiLanguages, t, type UiLanguage } from '@/lib/i18n'

export type LanguagePickerProps = {
  value: UiLanguage
  onChange: (code: string) => void
  disabled?: boolean
  /** The dropdown trigger, for a caller that focuses it. */
  triggerRef?: Ref<View>
}

export function LanguagePicker({
  value,
  onChange,
  disabled,
  triggerRef,
}: LanguagePickerProps): ReactElement {
  // Each language in its own name, so a user who can't read the one on screen still finds theirs.
  const options: SelectOption[] = bundledUiLanguages().map((code) => ({
    value: code,
    label: t('common:languagePicker.option', {
      name: t('common:languageName', { lng: code }),
      code,
    }),
  }))
  return (
    <Select
      mode="dropdown"
      label={t('common:languagePicker.label')}
      options={options}
      value={value}
      disabled={disabled}
      onValueChange={onChange}
      triggerRef={triggerRef}
    />
  )
}
