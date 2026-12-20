import type { Theme, ThemeFontOverrides } from '../types'

export type FontSlot = keyof ThemeFontOverrides

/** Families a theme bundles (typography.md → Bundled fonts); none ships yet. */
export const BUNDLED_FONT_FAMILIES: readonly string[] = []

// The generic families React Native honors as `fontFamily` on Android; CSS generics like
// `system-ui` and `ui-monospace` are not.
const RN_GENERIC_FAMILIES: ReadonlySet<string> = new Set(['serif', 'sans-serif', 'monospace'])

const TERMINAL_FALLBACK: Record<FontSlot, string> = {
  '--font-reading': 'serif',
  '--font-ui': 'sans-serif',
  '--font-mono': 'monospace',
}

const FONT_SLOTS = Object.keys(TERMINAL_FALLBACK) as FontSlot[]

/**
 * The one family native takes for a slot (typography.md → Native resolver): the stack's first
 * bundled family or RN generic, else the slot's terminal fallback. An absent stack is global.css's
 * default, a system stack ending in the slot's own generic, so it takes the fallback.
 */
export function resolveNativeFontFamily(
  slot: FontSlot,
  stack: string | undefined,
  bundled: readonly string[] = BUNDLED_FONT_FAMILIES,
): string {
  for (const entry of stack?.split(',') ?? []) {
    const family = entry.trim().replace(/^(['"])(.*)\1$/, '$2')
    if (bundled.includes(family) || RN_GENERIC_FAMILIES.has(family)) return family
  }
  return TERMINAL_FALLBACK[slot]
}

/** Every font slot of a theme as its native family, for NativeWind's `vars()` on the root. */
export function nativeFontVars(theme: Theme): Record<FontSlot, string> {
  const vars = {} as Record<FontSlot, string>
  for (const slot of FONT_SLOTS) vars[slot] = resolveNativeFontFamily(slot, theme.fonts?.[slot])
  return vars
}
