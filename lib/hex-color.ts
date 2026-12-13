/**
 * A `#rgb` or `#rrggbb` colour, either case — the one shape stored accents and custom
 * swatches take. React-free so `lib/db` can share it with `lib/themes` and components.
 */
export const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

/** Lowercase `#rrggbb` for a `#rgb` or `#rrggbb` colour in either case, after a trim; null otherwise. */
export function normalizeHexColor(value: string | null | undefined): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  if (!HEX_COLOR.test(trimmed)) return null
  const digits = trimmed.slice(1).toLowerCase()
  return digits.length === 3 ? `#${[...digits].map((d) => d + d).join('')}` : `#${digits}`
}
