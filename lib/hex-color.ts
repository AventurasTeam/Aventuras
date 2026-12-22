/**
 * A `#rgb` or `#rrggbb` colour, either case — the one shape stored accents and custom
 * swatches take. React-free so `lib/db` can share it with `lib/themes` and components.
 */
export const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

// Branded so a raw string can't reach code that parses hex digits: handed ' #aa33ee' it yields
// garbage colours with no error. Only normalizeHexColor mints it.
export type HexColor = string & { readonly __hexColor: unique symbol }

/** Lowercase `#rrggbb` for a trimmed `#rgb` or `#rrggbb` colour in either case; null otherwise. */
export function normalizeHexColor(value: string | null | undefined): HexColor | null {
  if (value == null) return null
  const trimmed = value.trim()
  if (!HEX_COLOR.test(trimmed)) return null
  const digits = trimmed.slice(1).toLowerCase()
  const expanded = digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits
  return `#${expanded}` as HexColor
}

/** The 0–255 channels of a `#rgb` or `#rrggbb` colour, either case; throws on anything else. */
export function hexBytes(hex: string): [number, number, number] {
  const normalized = normalizeHexColor(hex)
  if (normalized === null) throw new Error(`invalid hex: ${hex}`)
  const n = parseInt(normalized.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
