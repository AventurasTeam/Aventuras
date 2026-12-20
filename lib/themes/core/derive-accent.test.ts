import { describe, expect, expectTypeOf, it } from 'vitest'

import { normalizeHexColor, type HexColor } from '@/lib/hex-color'

import { CURATED_ACCENT_PALETTE, NEUTRAL_ACCENT } from './accent-palette'
import { contrastRatio } from './contrast'
import {
  accentSurfaceOf as surfaceOf,
  deriveAccent,
  resolveThemeWithAccent,
  type DeriveAccentSurface,
  type DerivedAccent,
} from './derive-accent'
import {
  deriveLandedTintShare,
  LANDED_TINT_FLOOR,
  oklab,
  oklabDistance,
  srgbChannels,
  srgbComposite,
} from './oklab'
import { themes } from './registry'
import type { Theme } from '../types'

const SWATCHES: [name: string, hex: string][] = [
  ...Object.entries(CURATED_ACCENT_PALETTE),
  ['neutral', NEUTRAL_ACCENT],
]

const OVERRIDABLE = themes.filter((t) => t.accentOverridable)

function hexColor(value: string): HexColor {
  const normalized = normalizeHexColor(value)
  if (normalized === null) throw new Error(`${value} is not a hex colour`)
  return normalized
}

function themeById<M extends Theme['mode']>(id: string, mode: M): Extract<Theme, { mode: M }> {
  const theme = themes.find((t): t is Extract<Theme, { mode: M }> => t.id === id && t.mode === mode)
  if (theme === undefined) throw new Error(`${id} is not a ${mode} theme in the registry`)
  return theme
}

// HSL lightness, 0–100.
function hslLightness(hex: string): number {
  const channels = srgbChannels(hex)
  return ((Math.max(...channels) + Math.min(...channels)) / 2) * 100
}

// The landed card's tint as painted: full strength on light, the theme's share on dark.
function landedTint(theme: Theme, card: '--bg-raised' | '--bg-sunken'): number {
  const share = theme.mode === 'dark' ? theme.landedTintShare : 1
  return oklabDistance(
    oklab(srgbComposite(theme.colors['--selection-bg'], theme.colors[card], share)),
    oklab(srgbChannels(theme.colors[card])),
  )
}

describe('deriveAccent', () => {
  const light = surfaceOf(themeById('default-light', 'light'))
  const dark = surfaceOf(themeById('default-dark', 'dark'))

  it('takes only a hex normalizeHexColor minted', () => {
    expectTypeOf(deriveAccent).parameter(0).toEqualTypeOf<HexColor>()
    // @ts-expect-error a raw string skips the normalization the hex parsing relies on
    expectTypeOf(deriveAccent).toBeCallableWith(' #aa33ee', light)
  })

  it('puts white text on a dark accent and near-black text on a light one', () => {
    expect(deriveAccent(hexColor('#2563eb'), light).accentFg).toBe('#ffffff')
    expect(deriveAccent(hexColor('#fbbf24'), light).accentFg).toBe('#0a0a0a')
  })

  it('moves the hover 10 HSL lightness points away from the text', () => {
    const darkened = deriveAccent(hexColor('#2563eb'), light).accentHover
    const lightened = deriveAccent(hexColor('#fbbf24'), light).accentHover
    expect(hslLightness(darkened) - hslLightness('#2563eb')).toBeCloseTo(-10, 0)
    expect(hslLightness(lightened) - hslLightness('#fbbf24')).toBeCloseTo(10, 0)
  })

  it('clamps the hover at black and at white', () => {
    expect(deriveAccent(hexColor('#000000'), dark).accentHover).toBe('#000000')
    expect(deriveAccent(hexColor('#ffffff'), light).accentHover).toBe('#ffffff')
  })

  it('passes the accent through as the focus ring', () => {
    expect(deriveAccent(hexColor('#16a34a'), light).focusRing).toBe('#16a34a')
  })

  it('mixes the selection toward the canvas, a 20% accent share on light and 30% on dark', () => {
    expect(deriveAccent(hexColor('#2563eb'), light).selectionBg).toBe('#d2def9')
    expect(deriveAccent(hexColor('#2563eb'), dark).selectionBg).toBe('#152852')
  })

  it('types the landed share by the surface mode: always on dark, never on light', () => {
    const accent = hexColor('#16a34a')
    expectTypeOf(deriveAccent(accent, dark).landedTintShare).toEqualTypeOf<number>()
    expectTypeOf(deriveAccent(accent, light)).not.toHaveProperty('landedTintShare')
    const either: DeriveAccentSurface = dark
    expectTypeOf(deriveAccent(accent, either)).toEqualTypeOf<DerivedAccent>()
  })

  it('derives a landed share on dark only, from the rounded selection', () => {
    expect(deriveAccent(hexColor('#16a34a'), light)).not.toHaveProperty('landedTintShare')
    const derived = deriveAccent(hexColor('#16a34a'), dark)
    expect(derived.landedTintShare).toBe(
      deriveLandedTintShare(derived.selectionBg, dark.bgRaised, dark.bgSunken),
    )
  })

  it('on Default Dark, #000000 clamps the share to 1 and #ffffff derives one under 0.22', () => {
    expect(deriveAccent(hexColor('#000000'), dark).landedTintShare).toBe(1)
    expect(deriveAccent(hexColor('#ffffff'), dark).landedTintShare).toBeLessThan(0.22)
  })

  it('takes the share from whichever card is fainter, here the sunken one', () => {
    const sunkenLimits: DeriveAccentSurface<'dark'> = {
      mode: 'dark',
      bgBase: '#0e0f10',
      bgRaised: '#08090a',
      bgSunken: '#18191b',
    }
    expect(deriveAccent(hexColor('#16a34a'), sunkenLimits).landedTintShare).toBe(0.38)
  })
})

describe('resolveThemeWithAccent', () => {
  const light = themeById('default-light', 'light')
  const dark = themeById('default-dark', 'dark')

  it('writes the five accent colors on a light theme and copies every other field', () => {
    const resolved = resolveThemeWithAccent(light, '#16a34a')
    const derived = deriveAccent(hexColor('#16a34a'), surfaceOf(light))
    expect(resolved).not.toBe(light)
    expect(resolved).toEqual({
      ...light,
      colors: {
        ...light.colors,
        '--accent': '#16a34a',
        '--accent-hover': derived.accentHover,
        '--accent-fg': derived.accentFg,
        '--focus-ring': derived.focusRing,
        '--selection-bg': derived.selectionBg,
      },
    })
    expect(resolved).not.toHaveProperty('landedTintShare')
  })

  it('writes the five accent colors and the derived landed share on a dark theme', () => {
    const resolved = resolveThemeWithAccent(dark, '#16a34a')
    const derived = deriveAccent(hexColor('#16a34a'), surfaceOf(dark))
    expect(resolved).toEqual({
      ...dark,
      colors: {
        ...dark.colors,
        '--accent': '#16a34a',
        '--accent-hover': derived.accentHover,
        '--accent-fg': derived.accentFg,
        '--focus-ring': derived.focusRing,
        '--selection-bg': derived.selectionBg,
      },
      landedTintShare: derived.landedTintShare,
    })
  })

  it('clamps the landed share to 1 on Default Dark for #000000', () => {
    expect(resolveThemeWithAccent(dark, '#000000')).toHaveProperty('landedTintShare', 1)
  })

  it('takes the dark landed share from the fainter card, here the sunken one', () => {
    const sunkenLimits: Theme = {
      ...dark,
      colors: {
        ...dark.colors,
        '--bg-base': '#0e0f10',
        '--bg-raised': '#08090a',
        '--bg-sunken': '#18191b',
      },
    }
    expect(resolveThemeWithAccent(sunkenLimits, '#16a34a')).toHaveProperty('landedTintShare', 0.38)
  })

  it('leaves the registry entry as authored', () => {
    resolveThemeWithAccent(light, '#16a34a')
    expect(light.colors['--accent']).toBe('#2563eb')
    expect(light.colors['--selection-bg']).toBe('#dbeafe')
  })

  it('expands #RGB to lowercase #rrggbb', () => {
    const resolved = resolveThemeWithAccent(light, '#ABC')
    expect(resolved.colors['--accent']).toBe('#aabbcc')
    expect(resolved).toEqual(resolveThemeWithAccent(light, '#aabbcc'))
  })

  it.each([
    ['an absent', undefined],
    ['a null', null],
    ['a color-name', 'red'],
    ['a four-digit', '#abcd'],
    ['an empty', ''],
  ])('returns the same theme object for %s override', (_label, override) => {
    expect(resolveThemeWithAccent(light, override)).toBe(light)
    expect(resolveThemeWithAccent(dark, override)).toBe(dark)
  })

  it('returns the same theme object for any override on a theme that is not overridable', () => {
    const locked = themes.filter((t) => !t.accentOverridable)
    expect(locked.map((t) => t.id)).toContain('parchment')
    for (const theme of locked) {
      expect(resolveThemeWithAccent(theme, '#16a34a'), theme.id).toBe(theme)
    }
  })
})

describe('the curated palette and the neutral accent', () => {
  it('sweeps at least one overridable theme', () => {
    expect(OVERRIDABLE.length).toBeGreaterThan(0)
  })

  describe.each(OVERRIDABLE.map((theme): [string, Theme] => [theme.id, theme]))(
    'on %s',
    (_id, theme) => {
      it.each(SWATCHES)(
        '%s reads at 4.5:1 on its button, its hover and its selection',
        (_name, hex) => {
          const colors = resolveThemeWithAccent(theme, hex).colors
          expect(contrastRatio(colors['--accent-fg'], colors['--accent'])).toBeGreaterThanOrEqual(
            4.5,
          )
          expect(
            contrastRatio(colors['--accent-fg'], colors['--accent-hover']),
          ).toBeGreaterThanOrEqual(4.5)
          expect(
            contrastRatio(colors['--fg-primary'], colors['--selection-bg']),
          ).toBeGreaterThanOrEqual(4.5)
        },
      )

      it.each(SWATCHES)('%s lands a tint at the floor on both card kinds', (_name, hex) => {
        const resolved = resolveThemeWithAccent(theme, hex)
        for (const card of ['--bg-raised', '--bg-sunken'] as const) {
          expect(landedTint(resolved, card), card).toBeGreaterThanOrEqual(LANDED_TINT_FLOOR)
        }
      })
    },
  )
})

// color.md → Selection criteria 2 holds on every theme, locked ones included: a story's accent
// shows whatever the theme. Criteria 1 and 3 are swept above, on the overridable themes canon names.
describe('the curated palette on every canvas', () => {
  describe.each(themes.map((theme): [string, Theme] => [theme.id, theme]))(
    'on %s',
    (_id, theme) => {
      it.each(Object.entries(CURATED_ACCENT_PALETTE))(
        '%s stands out from the canvas at 3:1',
        (_slot, hex) => {
          expect(contrastRatio(hex, theme.colors['--bg-base'])).toBeGreaterThanOrEqual(3)
        },
      )
    },
  )
})
