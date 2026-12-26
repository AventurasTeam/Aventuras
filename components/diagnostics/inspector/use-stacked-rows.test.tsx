// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useStackedRows } from './use-stacked-rows'

const size = vi.hoisted(() => ({ width: 0 }))
vi.mock('react-native', () => ({
  useWindowDimensions: () => ({ width: size.width, height: 800, scale: 1, fontScale: 1 }),
}))

afterEach(cleanup)

describe('useStackedRows', () => {
  it.each([
    ['a phone', 320, true],
    ['the widest phone', 639, true],
    ['the narrowest tablet, a 300 px pane', 640, true],
    ['a 494 px pane', 834, true],
    ['a 579 px pane', 919, true],
    ['a 580 px pane', 920, false],
    ['a desktop', 1200, false],
  ])('on %s (%i px) reads %s from its first render', (_, width, stacked) => {
    size.width = width
    const seen: boolean[] = []
    renderHook(() => {
      seen.push(useStackedRows())
    })
    expect(seen).toEqual([stacked])
  })
})
