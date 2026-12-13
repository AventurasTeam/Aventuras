import type { ReactElement } from 'react'

import { Select, type SelectOption } from '@/components/ui/select'
import { t } from '@/lib/i18n'
import { themeDisplayName, themes } from '@/lib/themes'

const SYSTEM = 'system'

export type ThemePickerProps = {
  /** The stored themeId: 'system' or a registry id. An id the registry lacks shows System. */
  value: string
  onChange: (themeId: string) => void
  disabled?: boolean
}

export function ThemePicker({ value, onChange, disabled }: ThemePickerProps): ReactElement {
  const options: SelectOption[] = [SYSTEM, ...themes.map((theme) => theme.id)].map((id) => ({
    value: id,
    label: themeDisplayName(id),
  }))
  const selected = options.some((option) => option.value === value) ? value : SYSTEM
  return (
    <Select
      mode="dropdown"
      label={t('settings:appearance.theme.label')}
      options={options}
      value={selected}
      disabled={disabled}
      onValueChange={onChange}
    />
  )
}
