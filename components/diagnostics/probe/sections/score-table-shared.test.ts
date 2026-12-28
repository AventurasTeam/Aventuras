import { describe, expect, it } from 'vitest'

import { NARROW_TABLE_BELOW, nameWidth, rowHeightOf } from './score-table-shared'

// Result, score, and one that scrolls away.
const COLUMNS = [{ width: 152 }, { width: 46 }, { width: 90 }]

describe('nameWidth', () => {
  it.each([
    [320, 122],
    [345, 147],
    [360, 162],
    [1200, 280],
  ])('leaves the name what result and score leave of %i px', (container, width) => {
    expect(nameWidth(container, COLUMNS, 2)).toBe(width)
  })

  it.each([
    [320, 96],
    [345, 96],
    [360, 102.6],
    [1200, 280],
  ])(
    'takes the font scale into the columns, not the floor or the cap, at %i',
    (container, width) => {
      expect(nameWidth(container, COLUMNS, 2, 1.3)).toBeCloseTo(width, 5)
    },
  )

  it('stops at the floor and at the cap', () => {
    expect(nameWidth(294, COLUMNS, 2)).toBe(96)
    expect(nameWidth(293, COLUMNS, 2)).toBe(96)
    expect(nameWidth(478, COLUMNS, 2)).toBe(280)
    expect(nameWidth(479, COLUMNS, 2)).toBe(280)
  })

  it('counts only the leading columns', () => {
    expect(nameWidth(360, COLUMNS, 1)).toBe(208)
    expect(nameWidth(400, COLUMNS, 3)).toBe(112)
  })

  it.each([0, -1])('gives nothing to a container %i wide', (container) => {
    expect(nameWidth(container, COLUMNS, 2)).toBe(0)
  })
})

describe('rowHeightOf', () => {
  it('is the tap floor under 640 and one line from there', () => {
    expect(rowHeightOf(639 < NARROW_TABLE_BELOW)).toBe(44)
    expect(rowHeightOf(640 < NARROW_TABLE_BELOW)).toBe(28)
  })

  it('grows with the font scale', () => {
    expect(rowHeightOf(true, 1.3)).toBeCloseTo(57.2, 5)
    expect(rowHeightOf(false, 1.3)).toBeCloseTo(36.4, 5)
  })

  it('keeps the tap floor under a small font, which the one-line row follows', () => {
    expect(rowHeightOf(true, 0.85)).toBe(44)
    expect(rowHeightOf(false, 0.85)).toBeCloseTo(23.8, 5)
  })
})
