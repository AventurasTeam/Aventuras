import { themes } from './registry'

/** Gamma-encoded sRGB channels, each 0–1. */
export type Rgb = readonly [number, number, number]

export type Oklab = readonly [number, number, number]

/** `#rrggbb` → gamma-encoded channels, 0–1. */
export function srgbChannels(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255) as [number, number, number]
}

/** `top` laid at `share` over an opaque `under`, unrounded: CSS `color-mix(in srgb)` over a card. */
export function srgbComposite(top: string, under: string, share: number): Rgb {
  const a = srgbChannels(top)
  const b = srgbChannels(under)
  return a.map((c, i) => share * c + (1 - share) * b[i]) as [number, number, number]
}

// Björn Ottosson's OKLab, in floating point. IEC 61966-2-1's 0.04045 threshold, not contrast.ts's
// WCAG 0.03928: the authored landed shares were tuned against this one.
export function oklab(rgb: Rgb): Oklab {
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

/** Euclidean OKLab distance, ×100. */
export function oklabDistance(a: Oklab, b: Oklab): number {
  return 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function landedTintFloor(): number {
  const light = themes.find((t) => t.id === 'default-light')
  if (light === undefined) throw new Error('default-light is not in the registry')
  return oklabDistance(
    oklab(srgbChannels(light.colors['--selection-bg'])),
    oklab(srgbChannels(light.colors['--bg-sunken'])),
  )
}

/** How far default-light's tint stands out from its `--bg-sunken`: the bar every landed tint clears. */
export const LANDED_TINT_FLOOR = landedTintFloor()

/**
 * The smallest whole-percent share of `selectionBg` over each card that reaches
 * `LANDED_TINT_FLOOR` on both, as a fraction; `1` when even full strength falls short.
 */
export function deriveLandedTintShare(
  selectionBg: string,
  bgRaised: string,
  bgSunken: string,
): number {
  const cards = [bgRaised, bgSunken].map((card) => ({ card, plain: oklab(srgbChannels(card)) }))
  for (let pct = 1; pct <= 100; pct++) {
    const fainter = Math.min(
      ...cards.map(({ card, plain }) =>
        oklabDistance(oklab(srgbComposite(selectionBg, card, pct / 100)), plain),
      ),
    )
    if (fainter >= LANDED_TINT_FLOOR) return pct / 100
  }
  return 1
}
