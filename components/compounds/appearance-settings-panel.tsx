import { type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'

import { DensityPicker } from '@/components/compounds/density-picker'
import { FormRow } from '@/components/compounds/form-row'
import { SwitchRow } from '@/components/compounds/switch-row'
import { ThemePicker } from '@/components/compounds/theme-picker'
import { ColorPicker } from '@/components/ui/color-picker'
import { Select } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import { READER_FONT_SCALES, type ReaderFontScale } from '@/lib/db'
import type { DensitySetting } from '@/lib/density'
import { normalizeHexColor } from '@/lib/hex-color'
import { t } from '@/lib/i18n'
import {
  contrastRatio,
  CURATED_ACCENT_PALETTE,
  CURATED_ACCENT_SLOTS,
  deriveAccent,
  themes,
  type Theme,
} from '@/lib/themes'

export type AppearanceSettingsPanelProps = {
  /** The stored id, unresolved: 'system', a registry id, or one the registry lacks. */
  themeId: string
  /** The registry id in effect, which 'system' resolved to. */
  activeThemeId: string
  density: DensitySetting
  readerFontScale: ReaderFontScale
  accentOverride: string | null
  showJumpToBottom: boolean
  onThemeChange: (themeId: string) => void
  onDensityChange: (density: DensitySetting) => void
  onReaderFontScaleChange: (scale: ReaderFontScale) => void
  /** null asks for the theme's own accent. */
  onAccentChange: (hex: string | null) => void
  onShowJumpToBottomChange: (show: boolean) => void
}

const ACCENT_SWATCHES = CURATED_ACCENT_SLOTS.map((slot) => CURATED_ACCENT_PALETTE[slot])

const MIN_ACCENT_FG_CONTRAST = 4.5

function toReaderFontScale(value: string): ReaderFontScale | undefined {
  return READER_FONT_SCALES.find((scale) => scale === value)
}

function lowContrastWarning(hex: string, theme: Theme): ReactNode {
  const accent = normalizeHexColor(hex)
  if (accent == null) return null
  const { accentFg } = deriveAccent(accent, {
    mode: theme.mode,
    bgBase: theme.colors['--bg-base'],
    bgRaised: theme.colors['--bg-raised'],
    bgSunken: theme.colors['--bg-sunken'],
  })
  const ratio = contrastRatio(accentFg, accent)
  if (ratio >= MIN_ACCENT_FG_CONTRAST) return null
  // Floored, not rounded: a failing 4.48 must not read as 4.5:1.
  const shown = (Math.floor(ratio * 10) / 10).toFixed(1)
  return (
    <Text size="xs" className="text-warning">
      {t('settings:appearance.accent.lowContrast', { ratio: shown })}
    </Text>
  )
}

export function AppearanceSettingsPanel({
  themeId,
  activeThemeId,
  density,
  readerFontScale,
  accentOverride,
  showJumpToBottom,
  onThemeChange,
  onDensityChange,
  onReaderFontScaleChange,
  onAccentChange,
  onShowJumpToBottomChange,
}: AppearanceSettingsPanelProps): ReactElement {
  const activeTheme = themes.find((theme) => theme.id === activeThemeId)
  const fontScaleOptions = READER_FONT_SCALES.map((scale) => ({
    value: scale,
    label: t(`settings:appearance.fontSize.${scale}`),
  }))
  return (
    <View className="gap-4">
      <FormRow label={t('settings:appearance.theme.label')}>
        <ThemePicker value={themeId} onChange={onThemeChange} />
      </FormRow>
      <FormRow label={t('settings:appearance.density.label')}>
        <DensityPicker value={density} onChange={onDensityChange} />
      </FormRow>
      <FormRow label={t('settings:appearance.fontSize.label')}>
        <Select
          mode="segment"
          label={t('settings:appearance.fontSize.label')}
          options={fontScaleOptions}
          value={readerFontScale}
          onValueChange={(value) => {
            const scale = toReaderFontScale(value)
            if (scale !== undefined) onReaderFontScaleChange(scale)
          }}
        />
      </FormRow>
      {activeTheme?.accentOverridable ? (
        <FormRow label={t('settings:appearance.accent.label')}>
          <ColorPicker
            swatches={ACCENT_SWATCHES}
            value={normalizeHexColor(accentOverride)}
            onChange={onAccentChange}
            fallbackColor={activeTheme.colors['--accent']}
            fallbackLabel={t('settings:appearance.accent.useThemeAccent')}
            allowCustom
            customWarning={(hex) => lowContrastWarning(hex, activeTheme)}
          />
        </FormRow>
      ) : null}
      <SwitchRow
        label={t('settings:appearance.jumpToBottom.label')}
        hint={t('settings:appearance.jumpToBottom.hint')}
        checked={showJumpToBottom}
        onCheckedChange={onShowJumpToBottomChange}
      />
    </View>
  )
}
