import type { Insets } from 'react-native'

import { useDensity, type DensityValue } from '@/lib/density'

import type { IconActionSize } from './icon-action'

export type HitSlop = Readonly<Required<Insets>>

// Visible height plus vertical slop reaches the 44px phone floor at every density. Side slop stays
// bounded so neighbours' slop never overlaps: a chip's 4 is inside half of a gap-2 chip row.
export const CHIP_HIT_SLOPS: Readonly<Record<DensityValue, HitSlop>> = {
  compact: { top: 6, bottom: 6, left: 4, right: 4 },
  regular: { top: 4, bottom: 4, left: 4, right: 4 },
  comfortable: { top: 4, bottom: 4, left: 4, right: 4 },
}

export const ICON_ACTION_HIT_SLOPS: Readonly<
  Record<DensityValue, Readonly<Record<IconActionSize, HitSlop>>>
> = {
  compact: {
    sm: { top: 11, bottom: 11, left: 10, right: 10 },
    md: { top: 10, bottom: 10, left: 8, right: 8 },
    lg: { top: 8, bottom: 8, left: 6, right: 6 },
  },
  regular: {
    sm: { top: 10, bottom: 10, left: 10, right: 10 },
    md: { top: 8, bottom: 8, left: 8, right: 8 },
    lg: { top: 6, bottom: 6, left: 6, right: 6 },
  },
  comfortable: {
    sm: { top: 10, bottom: 10, left: 10, right: 10 },
    md: { top: 8, bottom: 8, left: 8, right: 8 },
    lg: { top: 6, bottom: 6, left: 6, right: 6 },
  },
}

export function useChipHitSlop(): HitSlop {
  return CHIP_HIT_SLOPS[useDensity().resolved]
}

export function useIconActionHitSlop(size: IconActionSize): HitSlop {
  return ICON_ACTION_HIT_SLOPS[useDensity().resolved][size]
}
