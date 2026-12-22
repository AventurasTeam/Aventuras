import { t } from '@/lib/i18n'

import { CURATED_ACCENT_PALETTE, CURATED_ACCENT_SLOTS, type AccentHex } from './accent-palette'

export type AccentSwatch = { color: AccentHex; label: string }

/**
 * The curated row in render order, each swatch named by its translated slot: the name is its
 * accessible name and tooltip (color.md → Recommended starting palette). Call it at render, so the
 * names follow the applied UI language.
 */
export function curatedAccentSwatches(): AccentSwatch[] {
  return CURATED_ACCENT_SLOTS.map((slot) => ({
    color: CURATED_ACCENT_PALETTE[slot],
    label: t(`colorPicker.slot.${slot}`),
  }))
}
