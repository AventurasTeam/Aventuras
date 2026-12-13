import type { ReactElement } from 'react'

import { Select, type SelectOption } from '@/components/ui/select'
import { bundledUiLanguages, t } from '@/lib/i18n'

export type LanguagePickerProps = {
  /** A bundled code. */
  value: string
  onChange: (code: string) => void
  disabled?: boolean
}

export function LanguagePicker({ value, onChange, disabled }: LanguagePickerProps): ReactElement {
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
    />
  )
}
