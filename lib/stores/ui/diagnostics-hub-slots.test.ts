import { describe, expect, it } from 'vitest'

import {
  DELTA_TIME_RANGES,
  deltaTimeFloor,
  withoutPendingFocus,
  type DeltaTimeRange,
} from './diagnostics-hub-slots'

describe('withoutPendingFocus', () => {
  it('drops a pending focus with the row its arrival opened, and nothing else', () => {
    expect(withoutPendingFocus({ kind: 'knn', expandedId: 'a', focusId: 'a' })).toEqual({
      kind: 'knn',
      expandedId: null,
      focusId: null,
    })
  })

  it('keeps an open row the pending arrival did not open', () => {
    expect(withoutPendingFocus({ expandedId: 'b', focusId: 'a' })).toEqual({
      expandedId: 'b',
      focusId: null,
    })
  })

  it('keeps the open row once no focus is pending', () => {
    const landed = { expandedId: 'a', focusId: null }
    expect(withoutPendingFocus(landed)).toBe(landed)
  })
})

describe('deltaTimeFloor', () => {
  const NOW = 100_000_000

  it('offers All time first, then the five windows', () => {
    expect(DELTA_TIME_RANGES).toStrictEqual(['all', '5m', '15m', '1h', '6h', '24h'])
  })

  it('has no floor for all time', () => {
    expect(deltaTimeFloor('all', NOW)).toBeNull()
  })

  it.each<[DeltaTimeRange, number]>([
    ['5m', 99_700_000],
    ['15m', 99_100_000],
    ['1h', 96_400_000],
    ['6h', 78_400_000],
    ['24h', 13_600_000],
  ])('puts the floor of %s at %i', (range, floor) => {
    expect(deltaTimeFloor(range, NOW)).toBe(floor)
  })
})
