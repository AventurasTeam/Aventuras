export {
  CURATED_ACCENT_PALETTE,
  CURATED_ACCENT_SLOTS,
  isCuratedAccentSlot,
  NEUTRAL_ACCENT,
  resolveAccentColor,
  slotForHex,
  type AccentHex,
  type CuratedAccentSlot,
} from './core/accent-palette'
export { curatedAccentSwatches, type AccentSwatch } from './core/accent-swatches'
export { contrastRatio } from './core/contrast'
export {
  accentSurfaceOf,
  deriveAccent,
  resolveThemeWithAccent,
  type DeriveAccentSurface,
  type DerivedAccent,
} from './core/derive-accent'
export { themeDisplayName } from './core/display-name'
export { themes } from './core/registry'
export { ThemeProvider } from './react/theme-provider'
export { useReaderFontScaleRoot } from './react/use-reader-font-scale-root'
export { useTheme } from './react/use-theme'
export { COLOR_SLOT_KEYS } from './types'
export type { Theme, ThemeColorSlots, ThemeNameKey } from './types'
