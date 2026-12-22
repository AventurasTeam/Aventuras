import { hexBytes, normalizeHexColor, type HexColor } from '@/lib/hex-color'

import { contrastRatio } from './contrast'
import { deriveLandedTintShare, srgbChannels } from './oklab'
import type { Theme, ThemeColorSlots } from '../types'

type ThemeMode = Theme['mode']

export type DeriveAccentSurface<M extends ThemeMode = ThemeMode> = {
  mode: M
  bgBase: string
  bgRaised: string
  bgSunken: string
}

type AccentColors = {
  accentHover: string
  accentFg: string
  focusRing: string
  selectionBg: string
}

export type DerivedAccent<M extends ThemeMode = ThemeMode> = M extends 'dark'
  ? AccentColors & {
      /** The landed tint's share of `--selection-bg`, a fraction in (0, 1]. */
      landedTintShare: number
    }
  : AccentColors

// The one list of slots an override replaces: web writes exactly these inline over the theme.
export const ACCENT_OVERRIDE_SLOTS = [
  '--accent',
  '--accent-hover',
  '--accent-fg',
  '--focus-ring',
  '--selection-bg',
] as const satisfies readonly (keyof ThemeColorSlots)[]

type AccentOverrideSlot = (typeof ACCENT_OVERRIDE_SLOTS)[number]

const WHITE = '#ffffff'
const NEAR_BLACK = '#0a0a0a'
const HOVER_LIGHTNESS_DELTA = 10
const SELECTION_ACCENT_SHARE = { light: 0.2, dark: 0.3 } as const

/** `h` in degrees 0–360; `s` and `l` in percent 0–100. */
type Hsl = { h: number; s: number; l: number }

function hexToHsl(hex: string): Hsl {
  const [r, g, b] = srgbChannels(hex)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const chroma = max - min
  if (chroma === 0) return { h: 0, s: 0, l: l * 100 }
  const s = chroma / (1 - Math.abs(2 * l - 1))
  const sector =
    max === r
      ? (g - b) / chroma + (g < b ? 6 : 0)
      : max === g
        ? (b - r) / chroma + 2
        : (r - g) / chroma + 4
  return { h: sector * 60, s: s * 100, l: l * 100 }
}

function bytesToHex(bytes: readonly number[]): string {
  const pairs = bytes.map((c) =>
    Math.min(255, Math.max(0, Math.round(c)))
      .toString(16)
      .padStart(2, '0'),
  )
  return `#${pairs.join('')}`
}

function hslToHex({ h, s, l }: Hsl): string {
  const light = l / 100
  const a = (s / 100) * Math.min(light, 1 - light)
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    return light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return bytesToHex([channel(0), channel(8), channel(4)].map((c) => c * 255))
}

function deriveColors(accent: HexColor, surface: DeriveAccentSurface): AccentColors {
  const accentFg =
    contrastRatio(WHITE, accent) >= contrastRatio(NEAR_BLACK, accent) ? WHITE : NEAR_BLACK
  // Away from the text, so a hover never lowers the button text's contrast.
  const delta = accentFg === WHITE ? -HOVER_LIGHTNESS_DELTA : HOVER_LIGHTNESS_DELTA
  const hsl = hexToHsl(accent)
  const accentHover = hslToHex({ ...hsl, l: Math.min(100, Math.max(0, hsl.l + delta)) })
  const share = SELECTION_ACCENT_SHARE[surface.mode]
  // Whole 0–255 channels, so the mix rounds as color-mix(in srgb) does, free of float noise at .5.
  const base = hexBytes(surface.bgBase)
  const top = hexBytes(accent)
  const selectionBg = bytesToHex(base.map((c, i) => c + (top[i] - c) * share))
  return { accentHover, accentFg, focusRing: accent, selectionBg }
}

/** The surface a theme gives `deriveAccent`: its mode and the three backgrounds a tint lands on. */
export function accentSurfaceOf<T extends Theme>(theme: T): DeriveAccentSurface<T['mode']> {
  return {
    mode: theme.mode,
    bgBase: theme.colors['--bg-base'],
    bgRaised: theme.colors['--bg-raised'],
    bgSunken: theme.colors['--bg-sunken'],
  }
}

function landedShareOn(selectionBg: string, surface: DeriveAccentSurface): number {
  return deriveLandedTintShare(selectionBg, surface.bgRaised, surface.bgSunken)
}

/** The accent group one normalized accent derives on a theme's surface (color.md). */
export function deriveAccent(
  accent: HexColor,
  surface: DeriveAccentSurface<'light'>,
): DerivedAccent<'light'>
export function deriveAccent(
  accent: HexColor,
  surface: DeriveAccentSurface<'dark'>,
): DerivedAccent<'dark'>
export function deriveAccent(accent: HexColor, surface: DeriveAccentSurface): DerivedAccent
export function deriveAccent(accent: HexColor, surface: DeriveAccentSurface): DerivedAccent {
  const colors = deriveColors(accent, surface)
  if (surface.mode === 'light') return colors
  return {
    ...colors,
    landedTintShare: landedShareOn(colors.selectionBg, surface),
  }
}

/**
 * The theme with the override's accent group applied. The same object when the theme isn't
 * accent-overridable or the override is absent or not a hex colour.
 */
export function resolveThemeWithAccent(
  theme: Theme,
  accentOverride: string | null | undefined,
): Theme {
  if (!theme.accentOverridable) return theme
  const accent = normalizeHexColor(accentOverride)
  if (accent === null) return theme
  const authored = theme.colors
  const surface = accentSurfaceOf(theme)
  const derived = deriveColors(accent, surface)
  const override: Record<AccentOverrideSlot, string> = {
    '--accent': accent,
    '--accent-hover': derived.accentHover,
    '--accent-fg': derived.accentFg,
    '--focus-ring': derived.focusRing,
    '--selection-bg': derived.selectionBg,
  }
  const colors: ThemeColorSlots = { ...authored, ...override }
  if (theme.mode === 'light') return { ...theme, colors }
  return {
    ...theme,
    colors,
    landedTintShare: landedShareOn(derived.selectionBg, surface),
  }
}
