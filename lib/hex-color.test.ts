import { describe, expect, expectTypeOf, it } from 'vitest'

import { HEX_COLOR, normalizeHexColor, type HexColor } from './hex-color'

describe('HEX_COLOR', () => {
  it.each(['#abc', '#aabbcc', '#ABC', '#A1b2C3'])('accepts %s', (value) => {
    expect(HEX_COLOR.test(value)).toBe(true)
  })

  it.each(['abc', 'aabbcc', '#ab', '#abcd', '#aabbccdd', '#ggg', ' #abc', 'red'])(
    'rejects %j',
    (value) => {
      expect(HEX_COLOR.test(value)).toBe(false)
    },
  )
})

describe('normalizeHexColor', () => {
  it.each([
    ['#ABC', '#aabbcc'],
    [' #16A34A ', '#16a34a'],
    ['#16a34a', '#16a34a'],
    ['#A1b2C3', '#a1b2c3'],
  ])('normalizes %j to %s', (input, expected) => {
    expect(normalizeHexColor(input)).toBe(expected)
  })

  it.each(['red', '#abcd', '', '#ggg', 'aabbcc', '#aabbccdd', null, undefined])(
    'returns null for %j',
    (input) => {
      expect(normalizeHexColor(input)).toBeNull()
    },
  )

  it('returns a HexColor, which a plain string is not', () => {
    expectTypeOf(normalizeHexColor).returns.toEqualTypeOf<HexColor | null>()
    expectTypeOf<string>().not.toExtend<HexColor>()
  })
})
