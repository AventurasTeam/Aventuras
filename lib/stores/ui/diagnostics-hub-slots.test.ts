import { describe, expect, it } from 'vitest'

import {
  DELTA_TIME_RANGES,
  deltaTimeFloor,
  withAllCapturesShown,
  withCaptureClosed,
  withListShown,
  withNoCapture,
  withoutPendingFocus,
  type DeltaTimeRange,
  type ProbeSlot,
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

/** Every field off its default. */
const CAPTURE_OPEN: ProbeSlot = {
  filter: 'failed',
  sort: 'tokens',
  open: {
    kind: 'capture',
    branchId: 'br_main',
    captureId: 'pc_1',
    entryNumber: 46,
    simulate: null,
  },
  view: { section: 'lore', rowFilter: 'dropped', expanded: ['entities'] },
}

const MISSING: ProbeSlot = {
  ...CAPTURE_OPEN,
  open: {
    kind: 'missing',
    branchId: 'br_main',
    entryId: 'entry_47',
    entryNumber: 47,
    unanswered: false,
  },
}

describe('a turn with no capture, in the slot', () => {
  it('takes the place of an open capture, keeping the view, the filter and the sort', () => {
    const pressed = {
      branchId: 'br_main',
      entryId: 'entry_47',
      entryNumber: 47,
      unanswered: false,
    }

    expect(withNoCapture(CAPTURE_OPEN, pressed)).toStrictEqual(MISSING)
  })

  it('keeps that the pressed action is still unanswered', () => {
    const pressed = { branchId: 'br_main', entryId: 'entry_47', entryNumber: 47, unanswered: true }

    expect(withNoCapture(CAPTURE_OPEN, pressed).open).toStrictEqual({ kind: 'missing', ...pressed })
  })

  it('is cleared by withListShown, which changes nothing else', () => {
    expect(withListShown(MISSING)).toStrictEqual({ ...MISSING, open: null })
  })

  // It names no capture, so no late answer about one can close it.
  it.each(['pc_1', 'entry_47'])('is left as it was by withCaptureClosed for %s', (id) => {
    expect(withCaptureClosed(MISSING, id)).toBe(MISSING)
  })
})

describe('withAllCapturesShown', () => {
  it.each<[string, ProbeSlot]>([
    ['a turn with no capture', MISSING],
    ['an open capture', CAPTURE_OPEN],
    ['the failed ones alone', { ...CAPTURE_OPEN, open: null }],
  ])('shows every capture from %s, keeping the sort and the view', (_, slot) => {
    expect(withAllCapturesShown(slot)).toStrictEqual({
      filter: 'all',
      sort: 'tokens',
      open: null,
      view: { section: 'lore', rowFilter: 'dropped', expanded: ['entities'] },
    })
  })

  it('returns the very slot it was given when every capture is already listed', () => {
    const listed: ProbeSlot = { ...CAPTURE_OPEN, filter: 'all', open: null }

    expect(withAllCapturesShown(listed)).toBe(listed)
  })
})
