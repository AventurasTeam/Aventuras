// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import type { LayoutChangeEvent } from 'react-native'
import { describe, expect, it } from 'vitest'

import { tableMinimum, useLaidOut, type Above, type LaidOut } from './table-minimum'

// The header row and two 44 px rows.
const WANTED = 116
const ALONE: Above = { noticed: false, matches: 'none' }
const CLOSED: Above = { noticed: false, matches: 'closed' }
const OPEN: Above = { noticed: false, matches: 'open' }
const NOTICED: Above = { noticed: true, matches: 'none' }
const NOTICED_CLOSED: Above = { noticed: true, matches: 'closed' }
const NOTICED_OPEN: Above = { noticed: true, matches: 'open' }

/** A 360 px phone's parts: with a keyword match the funnel takes a third line. */
const phone = (section: number, matches: boolean): LaidOut => ({
  section,
  funnel: matches ? 52 : 36,
  filters: 36,
  matches: matches ? 46 : undefined,
})

describe('tableMinimum', () => {
  it.each<[string, number, Above]>([
    ['nothing else', 239, ALONE],
    ['the closed block', 311, CLOSED],
    ['the open block', 331, OPEN],
    ['the notice', 239, NOTICED],
    ['the notice and the closed block', 311, NOTICED_CLOSED],
    ['the notice and the open block', 331, NOTICED_OPEN],
  ])('keeps two rows beside %s where a section of %i px holds them', (_what, section, above) => {
    expect(tableMinimum(phone(section, above.matches !== 'none'), above, WANTED)).toBe(116)
  })

  it.each<[string, number, Above, number]>([
    ['the closed block', 283, CLOSED, 101],
    ['the closed block', 259, CLOSED, 77],
    ['the open block', 283, OPEN, 81],
    ['the open block', 259, OPEN, 57],
    ['the notice and the closed block', 259, NOTICED_CLOSED, 65],
    ['the notice and the open block', 259, NOTICED_OPEN, 45],
  ])('leaves %s its least in a section of %i px', (_what, section, above, least) => {
    expect(tableMinimum(phone(section, true), above, WANTED)).toBe(least)
  })

  it('is nothing, and never less, where what stands above fills the section', () => {
    expect(tableMinimum(phone(120, true), NOTICED_OPEN, WANTED)).toBe(0)
  })

  it.each(['section', 'funnel', 'filters', 'matches'] as const)(
    'is what the table wants until the %s has a height',
    (part) => {
      const laidOut = { ...phone(259, true), [part]: undefined }
      expect(tableMinimum(laidOut, CLOSED, WANTED)).toBe(116)
    },
  )

  it('needs no height for a block that is open or not there', () => {
    const unread = { ...phone(259, true), matches: undefined }
    expect(tableMinimum(unread, OPEN, WANTED)).toBe(57)
  })
})

describe('useLaidOut', () => {
  const laidOutAt = (height: number) =>
    ({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } }) as LayoutChangeEvent

  it('keeps each part at the last height it had on screen, which a cover takes to 0', () => {
    const { result } = renderHook(() => useLaidOut())
    act(() => {
      result.current.measure('section')(laidOutAt(283))
      result.current.measure('funnel')(laidOutAt(36))
    })
    act(() => result.current.measure('section')(laidOutAt(259)))
    act(() => {
      result.current.measure('section')(laidOutAt(0))
      result.current.measure('funnel')(laidOutAt(0))
    })
    expect(result.current.laidOut).toEqual({ section: 259, funnel: 36 })
  })

  it.each([
    ['keeps the height of a part grown by 1, which rounding can do', 37, 36],
    ['takes the height of a part grown by more, which it cannot', 37.1, 37.1],
  ])('%s', (_what, grown, kept) => {
    const { result } = renderHook(() => useLaidOut())
    act(() => result.current.measure('funnel')(laidOutAt(36)))
    act(() => result.current.measure('funnel')(laidOutAt(grown)))
    expect(result.current.laidOut).toEqual({ funnel: kept })
  })

  // A 360 x 640 phone at 2.625 px a dp, two frames running: a pixel taken by the notice moves the
  // parts under it, and Yoga rounds their edges anew.
  it('settles on one minimum over heights that differ by where the parts stand', () => {
    const { result } = renderHook(() => useLaidOut())
    const frame = (funnel: number, filters: number) => {
      act(() => {
        result.current.measure('section')(laidOutAt(239.238))
        result.current.measure('funnel')(laidOutAt(funnel))
        result.current.measure('matches')(laidOutAt(46.095))
        result.current.measure('filters')(laidOutAt(filters))
      })
      return tableMinimum(result.current.laidOut, NOTICED_CLOSED, WANTED)
    }
    expect(frame(32, 36.19)).toBeCloseTo(64.953, 3)
    // The lower ones stand, which leave the notice nothing and not a sliver.
    expect(frame(31.619, 35.81)).toBeCloseTo(65.714, 3)
    expect(frame(32, 36.19)).toBeCloseTo(65.714, 3)
    // A line more in the funnel is no rounding.
    expect(frame(48, 36.19)).toBeCloseTo(49.333, 3)
  })
})
