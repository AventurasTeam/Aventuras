import type { ReaderFontScale } from '@/lib/db'

/** typography.md → Steps: the reader prose multiplier for each stored step. */
export const READER_FONT_SCALE_MULTIPLIERS: Readonly<Record<ReaderFontScale, number>> = {
  sm: 0.85,
  md: 1,
  lg: 1.2,
  xl: 1.4,
}
