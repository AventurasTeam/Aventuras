import type { ReactElement } from 'react'

import { Select, type SelectOption } from '@/components/ui/select'
import { DENSITY_VALUES, type DensitySetting } from '@/lib/density'
import { t } from '@/lib/i18n'

const DENSITY_SETTINGS = ['default', ...DENSITY_VALUES] as const satisfies readonly DensitySetting[]

export type DensityPickerProps = {
  value: DensitySetting
  onChange: (density: DensitySetting) => void
  disabled?: boolean
}

export function DensityPicker({ value, onChange, disabled }: DensityPickerProps): ReactElement {
  const options: SelectOption[] = DENSITY_SETTINGS.map((density) => ({
    value: density,
    label: t(`settings:appearance.density.${density}`),
    description:
      density === 'default' ? t('settings:appearance.density.defaultDescription') : undefined,
  }))
  return (
    <Select
      label={t('settings:appearance.density.label')}
      options={options}
      value={value}
      disabled={disabled}
      onValueChange={(picked) => {
        const density = DENSITY_SETTINGS.find((setting) => setting === picked)
        if (density !== undefined) onChange(density)
      }}
    />
  )
}
