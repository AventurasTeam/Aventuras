import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { hexBytes } from '@/lib/hex-color'

import { contrastRatio } from './contrast'
import { themes } from './registry'
import type { Theme } from '../types'

// color.md → Hover and press. Each floor sits a hair under the lowest any theme reads today.

type Slot = keyof Theme['colors']

const SURFACES = ['--bg-base', '--bg-raised', '--bg-sunken', '--bg-overlay'] as const
const STATE_TEXT = ['--success-text', '--warning-text', '--danger-text', '--info-text'] as const
const ROLES = [
  { role: 'primary', slots: ['--fg-primary'], hover: 4.4, press: 3.9 },
  { role: 'secondary', slots: ['--fg-secondary'], hover: 3.45, press: 3.05 },
  { role: 'muted', slots: ['--fg-muted'], hover: 2.35, press: 1.95 },
  { role: 'state', slots: STATE_TEXT, hover: 3.5, press: 2.9 },
] as const

const FILLED = [
  ['--bg-base', '--fg-primary'],
  ['--accent-fg', '--accent'],
  ['--success-fg', '--success'],
  ['--warning-fg', '--warning'],
  ['--danger-fg', '--danger'],
  ['--info-fg', '--info'],
  ['--fg-primary', '--bg-sunken'],
  ['--fg-primary', '--recently-classified-bg'],
] as const

// What a tinted row draws its second line in, in place of muted.
const TINTED_SECOND_LINE = '--fg-secondary'
// Fresh, then fading.
const TINT_STRENGTHS = [1, 0.5] as const

const hex = (channels: number[]) =>
  `#${channels.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`

/** `top` at `alpha` over the opaque `under`, to the 8 bits a screen paints. */
function over(top: readonly number[], alpha: number, under: string): string {
  const below = hexBytes(under)
  return hex(below.map((c, i) => top[i] * alpha + c * (1 - alpha)))
}

function tintOf(theme: Theme, slot: '--tint-hover' | '--tint-press') {
  const match = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(theme.colors[slot])
  if (match === null) throw new Error(`${theme.id} ${slot}: ${theme.colors[slot]}`)
  const [, r, g, b, alpha] = match.map(Number)
  return { channels: [r, g, b], alpha }
}

function tintedSurface(theme: Theme, tint: '--tint-hover' | '--tint-press', surface: Slot): string {
  const { channels, alpha } = tintOf(theme, tint)
  return over(channels, alpha, theme.colors[surface])
}

const recentTint = (theme: Theme, strength: number, under: string) =>
  over(hexBytes(theme.colors['--recently-classified-bg']), strength, under)

const lowest = (ratios: { ratio: number; at: string }[]) =>
  ratios.reduce((low, next) => (next.ratio < low.ratio ? next : low))

describe.each(themes.map((theme) => [theme.id, theme] as const))('%s', (_id, theme) => {
  it.each(ROLES)('keeps $role text over its hover and press floors', ({ slots, hover, press }) => {
    for (const [tint, floor] of [
      ['--tint-hover', hover],
      ['--tint-press', press],
    ] as const) {
      const worst = lowest(
        slots.flatMap((slot) =>
          SURFACES.map((surface) => ({
            ratio: contrastRatio(theme.colors[slot], tintedSurface(theme, tint, surface)),
            at: `${slot} on ${surface} under ${tint}`,
          })),
        ),
      )
      expect(worst.ratio, worst.at).toBeGreaterThanOrEqual(floor)
    }
  })

  // A state that stays is held to the rest floor, and a tinted one takes primary text.
  it('keeps primary text at 4.5:1 on a tint that stays', () => {
    const worst = lowest(
      (['--tint-hover', '--tint-press'] as const).flatMap((tint) =>
        (['--bg-base', '--bg-raised', '--bg-overlay'] as const).map((surface) => ({
          ratio: contrastRatio(theme.colors['--fg-primary'], tintedSurface(theme, tint, surface)),
          at: `${surface} under ${tint}`,
        })),
      ),
    )
    expect(worst.ratio, worst.at).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps a filled control dimmed to 90% over its floor', () => {
    const dimmed = (slot: Slot, surface: Slot) =>
      over(hexBytes(theme.colors[slot]), 0.9, theme.colors[surface])
    const worst = lowest(
      FILLED.flatMap(([label, fill]) =>
        SURFACES.map((surface) => ({
          ratio: contrastRatio(dimmed(label, surface), dimmed(fill, surface)),
          at: `${label} on ${fill} over ${surface}`,
        })),
      ),
    )
    expect(worst.ratio, worst.at).toBeGreaterThanOrEqual(4)
  })

  it("keeps a tinted row's second line at 3:1 on the fresh tint and on the fading one", () => {
    const worst = lowest(
      SURFACES.flatMap((surface) =>
        TINT_STRENGTHS.map((strength) => ({
          ratio: contrastRatio(
            theme.colors[TINTED_SECOND_LINE],
            recentTint(theme, strength, theme.colors[surface]),
          ),
          at: `${surface} under the tint at ${strength}`,
        })),
      ),
    )
    expect(worst.ratio, worst.at).toBeGreaterThanOrEqual(3)
  })

  it("keeps a tinted row's second line over 2.9:1 under hover and press", () => {
    const text = theme.colors[TINTED_SECOND_LINE]
    const sunken = theme.colors['--bg-sunken']
    const dimmed = (fill: string, share: number, surface: string) =>
      contrastRatio(over(hexBytes(text), share, surface), over(hexBytes(fill), share, surface))
    const fresh = theme.colors['--recently-classified-bg']
    const worst = lowest([
      // A fresh row is filled, as is a selected one that is fading: both dim to 90%.
      ...SURFACES.flatMap((surface) =>
        [fresh, recentTint(theme, 0.5, sunken)].map((fill) => ({
          ratio: dimmed(fill, 0.9, theme.colors[surface]),
          at: `${fill} filled, dimmed over ${surface}`,
        })),
      ),
      // A fading row that isn't selected takes the state tint under its own.
      ...SURFACES.flatMap((surface) =>
        (['--tint-hover', '--tint-press'] as const).map((tint) => ({
          ratio: contrastRatio(text, recentTint(theme, 0.5, tintedSurface(theme, tint, surface))),
          at: `fading on ${surface} under ${tint}`,
        })),
      ),
      // The rail strip's cell, on sunken: hover lays its tint over the cell's, a press dims it to 80%.
      ...TINT_STRENGTHS.flatMap((strength) => {
        const fill = recentTint(theme, strength, sunken)
        const { channels, alpha } = tintOf(theme, '--tint-hover')
        return [
          {
            ratio: contrastRatio(text, over(channels, alpha, fill)),
            at: `strip cell at ${strength}, hovered`,
          },
          { ratio: dimmed(fill, 0.8, sunken), at: `strip cell at ${strength}, pressed` },
        ]
      }),
    ])
    expect(worst.ratio, worst.at).toBeGreaterThanOrEqual(2.9)
  })

  it("keeps a tinted strip cell's zero over 2.5:1 while a mouse presses it", () => {
    const sunken = theme.colors['--bg-sunken']
    const { channels, alpha } = tintOf(theme, '--tint-hover')
    const dimmed = (color: string) => over(hexBytes(color), 0.8, sunken)
    const worst = lowest(
      TINT_STRENGTHS.map((strength) => {
        const hovered = over(channels, alpha, recentTint(theme, strength, sunken))
        return {
          ratio: contrastRatio(dimmed(theme.colors[TINTED_SECOND_LINE]), dimmed(hovered)),
          at: `strip cell at ${strength}, hovered and pressed`,
        }
      }),
    )
    expect(worst.ratio, worst.at).toBeGreaterThanOrEqual(2.5)
  })

  it("keeps a breadcrumb segment, dimmed to 70% under a press, over muted's press floor", () => {
    const worst = lowest(
      SURFACES.map((surface) => ({
        ratio: contrastRatio(
          over(hexBytes(theme.colors['--fg-muted']), 0.7, theme.colors[surface]),
          theme.colors[surface],
        ),
        at: surface,
      })),
    )
    expect(worst.ratio, worst.at).toBeGreaterThanOrEqual(1.95)
  })

  // The web build mixes its tints in global.css; the ratios above read the registry's.
  it('draws the same tints on web', () => {
    const css = readFileSync(join(process.cwd(), 'global.css'), 'utf8')
    const start = css.indexOf(`[data-theme='${theme.id}'] {`)
    expect(start).toBeGreaterThan(-1)
    const block = css.slice(start, css.indexOf('}', start))
    for (const tint of ['--tint-hover', '--tint-press'] as const) {
      const { channels, alpha } = tintOf(theme, tint)
      expect(hex(channels)).toBe(theme.colors['--fg-primary'])
      expect(block).toContain(
        `${tint}: color-mix(in srgb, var(--fg-primary) ${Math.round(alpha * 100)}%, transparent);`,
      )
    }
  })
})
