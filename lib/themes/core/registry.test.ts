import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import {
  deriveLandedTintShare,
  LANDED_TINT_FLOOR,
  oklab,
  oklabDistance,
  srgbChannels,
  srgbComposite,
} from './oklab'
import { themes } from './registry'
import { COLOR_SLOT_KEYS } from '../types'

describe('theme registry', () => {
  it('contains 10 themes', () => {
    expect(themes).toHaveLength(10)
  })

  it('has unique theme ids', () => {
    const ids = themes.map((t) => t.id)
    expect(new Set(ids).size).toBe(themes.length)
  })

  it('every theme defines every color slot', () => {
    for (const theme of themes) {
      for (const key of COLOR_SLOT_KEYS) {
        expect(theme.colors[key], `${theme.id} missing ${key}`).toBeDefined()
      }
    }
  })

  // global.css is hand-kept beside this file, and the web build reads only global.css.
  it('global.css carries every slot of every theme', () => {
    const css = readFileSync(join(process.cwd(), 'global.css'), 'utf8')
    for (const theme of themes) {
      const start = css.indexOf(`[data-theme='${theme.id}'] {`)
      expect(start, `${theme.id} has no block`).toBeGreaterThan(-1)
      const block = css.slice(start, css.indexOf('}', start))
      // Web builds the tints with color-mix, the registry's rgba being for native.
      for (const key of COLOR_SLOT_KEYS.filter((slot) => !slot.startsWith('--tint-'))) {
        expect(block, `${theme.id} ${key}`).toContain(`${key}: ${theme.colors[key]};`)
      }
      if (theme.mode === 'dark') {
        expect(block, `${theme.id} landed share`).toContain(
          `--landed-tint-share: ${Math.round(theme.landedTintShare * 100)}%;`,
        )
      } else {
        expect(block, `${theme.id} has no landed share`).not.toContain('--landed-tint-share')
      }
    }
  })

  // The floor is how far default-light's tint stands out from its --bg-sunken; each dark theme's
  // landedTintShare is the smallest whole percent that lifts its fainter card kind to it.
  it("every dark theme landedTintShare is the smallest share that reaches default-light's floor", () => {
    const light = themes.find((t) => t.id === 'default-light')
    if (light === undefined) throw new Error('default-light is not in the registry')
    const floor = oklabDistance(
      oklab(srgbChannels(light.colors['--selection-bg'])),
      oklab(srgbChannels(light.colors['--bg-sunken'])),
    )
    for (const theme of themes) {
      if (theme.mode !== 'dark') continue
      const fainterAt = (share: number) =>
        Math.min(
          ...(['--bg-raised', '--bg-sunken'] as const).map((card) =>
            oklabDistance(
              oklab(srgbComposite(theme.colors['--selection-bg'], theme.colors[card], share)),
              oklab(srgbChannels(theme.colors[card])),
            ),
          ),
        )
      const percent = Math.round(theme.landedTintShare * 100)
      expect(fainterAt(percent / 100), `${theme.id} at ${percent}%`).toBeGreaterThanOrEqual(floor)
      expect(fainterAt((percent - 1) / 100), `${theme.id} at ${percent - 1}%`).toBeLessThan(floor)
    }
  })

  // A light theme paints its tint at full strength, so its --selection-bg alone must reach the floor.
  it("every light theme's tint reaches default-light's floor on both card kinds", () => {
    const light = themes.find((t) => t.id === 'default-light')
    if (light === undefined) throw new Error('default-light is not in the registry')
    const tint = (theme: (typeof themes)[number], card: '--bg-raised' | '--bg-sunken') =>
      oklabDistance(
        oklab(srgbChannels(theme.colors['--selection-bg'])),
        oklab(srgbChannels(theme.colors[card])),
      )
    const floor = tint(light, '--bg-sunken')
    for (const theme of themes) {
      if (theme.mode !== 'light') continue
      for (const card of ['--bg-raised', '--bg-sunken'] as const) {
        expect(tint(theme, card), `${theme.id} on ${card}`).toBeGreaterThanOrEqual(floor)
      }
    }
  })

  it('a semantic text slot differs from its fill only where the fill fails as text', () => {
    const moved = themes.flatMap((theme) =>
      (['success', 'warning', 'danger', 'info'] as const)
        .filter((slot) => theme.colors[`--${slot}-text`] !== theme.colors[`--${slot}`])
        .map((slot) => `${theme.id} ${slot}`),
    )
    expect(moved).toEqual([
      'default-light warning',
      'default-light danger',
      'catppuccin-latte success',
      'catppuccin-latte warning',
      'catppuccin-latte danger',
      'catppuccin-latte info',
      'catppuccin-mocha danger',
      'fallen-down danger',
      'aventuras danger',
    ])
  })

  it('every theme has a valid mode', () => {
    for (const theme of themes) {
      expect(['light', 'dark']).toContain(theme.mode)
    }
  })

  it('only default-light and default-dark are accent-overridable', () => {
    const overridable = themes.filter((t) => t.accentOverridable).map((t) => t.id)
    expect(overridable).toEqual(['default-light', 'default-dark'])
  })

  it('parchment and fallen-down are the only themes with font overrides', () => {
    const withFonts = themes.filter((t) => t.fonts).map((t) => t.id)
    expect(withFonts).toEqual(['parchment', 'fallen-down'])
  })
})

describe('oklab.ts', () => {
  it("LANDED_TINT_FLOOR is default-light's tint distance from its --bg-sunken, about 4.68", () => {
    const light = themes.find((t) => t.id === 'default-light')
    if (light === undefined) throw new Error('default-light is not in the registry')
    expect(LANDED_TINT_FLOOR).toBe(
      oklabDistance(
        oklab(srgbChannels(light.colors['--selection-bg'])),
        oklab(srgbChannels(light.colors['--bg-sunken'])),
      ),
    )
    expect(LANDED_TINT_FLOOR).toBeCloseTo(4.68, 1)
  })

  it('deriveLandedTintShare returns each dark theme its authored landedTintShare', () => {
    for (const theme of themes) {
      if (theme.mode !== 'dark') continue
      expect(
        deriveLandedTintShare(
          theme.colors['--selection-bg'],
          theme.colors['--bg-raised'],
          theme.colors['--bg-sunken'],
        ),
        theme.id,
      ).toBe(theme.landedTintShare)
      expect(
        deriveLandedTintShare(
          theme.colors['--selection-bg'],
          theme.colors['--bg-sunken'],
          theme.colors['--bg-raised'],
        ),
        `${theme.id} with cards swapped`,
      ).toBe(theme.landedTintShare)
    }
  })

  it('deriveLandedTintShare clamps to 1 when no share reaches the floor', () => {
    expect(deriveLandedTintShare('#18191b', '#18191b', '#18191b')).toBe(1)
  })

  it('a tint that clears --bg-raised but not --bg-sunken clamps to 1', () => {
    const dark = themes.find((t) => t.id === 'default-dark')
    if (dark === undefined) throw new Error('default-dark is not in the registry')
    const selection = '#0a0b0b'
    const raised = dark.colors['--bg-raised']
    const sunken = dark.colors['--bg-sunken']
    const distanceAtFull = (card: string) =>
      oklabDistance(oklab(srgbComposite(selection, card, 1)), oklab(srgbChannels(card)))
    expect(distanceAtFull(raised)).toBeGreaterThanOrEqual(LANDED_TINT_FLOOR)
    expect(distanceAtFull(sunken)).toBeLessThan(LANDED_TINT_FLOOR)
    expect(deriveLandedTintShare(selection, raised, sunken)).toBe(1)
  })

  it('refuses to load when default-light leaves the registry', async () => {
    vi.resetModules()
    vi.doMock('./registry', () => ({ themes: themes.filter((t) => t.id !== 'default-light') }))
    try {
      await expect(import('./oklab')).rejects.toThrow('default-light is not in the registry')
    } finally {
      vi.doUnmock('./registry')
      vi.resetModules()
    }
  })
})
