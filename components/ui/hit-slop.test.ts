// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DensityProvider, densityTokens } from '@/lib/density'
import { DENSITY_VALUES } from '@/lib/density/types'

import {
  CHIP_HIT_SLOPS,
  ICON_ACTION_HIT_SLOPS,
  useChipHitSlop,
  useIconActionHitSlop,
} from './hit-slop'
import type { IconActionSize } from './icon-action'

const tier = vi.hoisted(() => ({ value: 'desktop' as 'phone' | 'tablet' | 'desktop' }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => tier.value }))

const SIZES = ['sm', 'md', 'lg'] as const satisfies readonly IconActionSize[]

function px(token: string): number {
  return parseInt(token, 10)
}

// A provider with no setting holds 'default', which resolves per the mocked tier.
function underDefaultDensity({ children }: { children: ReactNode }) {
  return createElement(DensityProvider, null, children)
}

afterEach(() => {
  cleanup()
})

describe('CHIP_HIT_SLOPS', () => {
  it.each(DENSITY_VALUES)('%s: control-h-xs plus vertical slop reaches 44px', (density) => {
    const slop = CHIP_HIT_SLOPS[density]
    expect(
      px(densityTokens[density]['--control-h-xs']) + slop.top + slop.bottom,
    ).toBeGreaterThanOrEqual(44)
  })

  it.each(DENSITY_VALUES)('%s: side slop is 4 on each side', (density) => {
    expect(CHIP_HIT_SLOPS[density].left).toBe(4)
    expect(CHIP_HIT_SLOPS[density].right).toBe(4)
  })

  it.each(DENSITY_VALUES)('%s: top equals bottom', (density) => {
    expect(CHIP_HIT_SLOPS[density].top).toBe(CHIP_HIT_SLOPS[density].bottom)
  })

  it.each(['regular', 'comfortable'] as const)('%s: 4 on every side', (density) => {
    expect(CHIP_HIT_SLOPS[density]).toEqual({ top: 4, bottom: 4, left: 4, right: 4 })
  })
})

describe('ICON_ACTION_HIT_SLOPS', () => {
  it.each(DENSITY_VALUES)('%s: each size plus vertical slop reaches 44px', (density) => {
    for (const size of SIZES) {
      const key = `--icon-action-h-${size}` as const
      const slop = ICON_ACTION_HIT_SLOPS[density][size]
      expect(px(densityTokens[density][key]) + slop.top + slop.bottom, size).toBeGreaterThanOrEqual(
        44,
      )
    }
  })

  it('compact: horizontal slop is 10, 8 and 6', () => {
    expect(SIZES.map((size) => ICON_ACTION_HIT_SLOPS.compact[size].left)).toEqual([10, 8, 6])
    expect(SIZES.map((size) => ICON_ACTION_HIT_SLOPS.compact[size].right)).toEqual([10, 8, 6])
  })

  it('compact: vertical 11, 10 and 8 with horizontal 10, 8 and 6', () => {
    expect(ICON_ACTION_HIT_SLOPS.compact).toEqual({
      sm: { top: 11, bottom: 11, left: 10, right: 10 },
      md: { top: 10, bottom: 10, left: 8, right: 8 },
      lg: { top: 8, bottom: 8, left: 6, right: 6 },
    })
  })

  it.each(DENSITY_VALUES)('%s: every size is symmetric', (density) => {
    for (const size of SIZES) {
      const slop = ICON_ACTION_HIT_SLOPS[density][size]
      expect(slop.top, `${size} top/bottom`).toBe(slop.bottom)
      expect(slop.left, `${size} left/right`).toBe(slop.right)
    }
  })

  // Comfortable's taller controls clear 44 with slack, so the floor check alone can't pin them.
  it.each(['regular', 'comfortable'] as const)('%s: 10, 8 and 6 on every side', (density) => {
    expect(ICON_ACTION_HIT_SLOPS[density]).toEqual({
      sm: { top: 10, bottom: 10, left: 10, right: 10 },
      md: { top: 8, bottom: 8, left: 8, right: 8 },
      lg: { top: 6, bottom: 6, left: 6, right: 6 },
    })
  })
})

describe('the hit-slop hooks read the resolved density', () => {
  it.each([
    ['desktop', { top: 6, bottom: 6, left: 4, right: 4 }],
    ['phone', { top: 4, bottom: 4, left: 4, right: 4 }],
  ] as const)('useChipHitSlop under Default on %s', (deviceTier, expected) => {
    tier.value = deviceTier
    const { result } = renderHook(() => useChipHitSlop(), { wrapper: underDefaultDensity })
    expect(result.current).toEqual(expected)
  })

  it.each([
    ['desktop', { top: 11, bottom: 11, left: 10, right: 10 }],
    ['phone', { top: 10, bottom: 10, left: 10, right: 10 }],
  ] as const)('useIconActionHitSlop(sm) under Default on %s', (deviceTier, expected) => {
    tier.value = deviceTier
    const { result } = renderHook(() => useIconActionHitSlop('sm'), {
      wrapper: underDefaultDensity,
    })
    expect(result.current).toEqual(expected)
  })
})
