import { describe, expect, it } from 'vitest'

import { commitMany, commitOne, splitIncoming } from './tag-input-logic'

describe('commitOne', () => {
  it('refuses a spacing twin of a chip, whichever side holds the run of spaces', () => {
    const clean = ['former soldier']
    expect(commitOne(clean, 'former   soldier', undefined, undefined)).toBeNull()
    const legacy = ['former  soldier']
    expect(commitOne(legacy, 'Former Soldier', undefined, undefined)).toBeNull()
  })

  it('refuses an NFD twin of a chip, whichever side is decomposed', () => {
    const composed = ['caf\u00e9']
    expect(commitOne(composed, 'cafe\u0301', undefined, undefined)).toBeNull()
    const decomposed = ['cafe\u0301']
    expect(commitOne(decomposed, 'Caf\u00e9', undefined, undefined)).toBeNull()
  })

  it('refuses a case twin, whichever side holds the capitals', () => {
    const lower = ['sci-fi']
    expect(commitOne(lower, 'Sci-Fi', undefined, undefined)).toBeNull()
    const capitalized = ['Sci-Fi']
    expect(commitOne(capitalized, 'sci-fi', undefined, undefined)).toBeNull()
  })

  it('commits a new term cleaned: whitespace runs collapsed, trimmed, NFC', () => {
    expect(commitOne(['brave'], '  sworn \t to\nthe   tide ', undefined, undefined)).toEqual([
      'brave',
      'sworn to the tide',
    ])
    expect(commitOne([], 'cafe\u0301 regular', undefined, undefined)).toEqual(['caf\u00e9 regular'])
  })

  it('keeps the capitals of a new term', () => {
    expect(commitOne([], 'Sworn to the Tide', undefined, undefined)).toEqual(['Sworn to the Tide'])
  })

  it('commits nothing for a blank candidate', () => {
    const existing = ['brave']
    expect(commitOne(existing, ' \t\n ', undefined, undefined)).toBeNull()
  })

  it('cuts the cleaned text at maxTagLength', () => {
    expect(commitOne([], '  long   tag   name ', undefined, 8)).toEqual(['long tag'])
  })

  it('never ends a cut chip on a space', () => {
    expect(commitOne([], 'long   tag', undefined, 5)).toEqual(['long'])
  })

  it('refuses a candidate whose cut text matches a chip', () => {
    const whole = ['long tag']
    expect(commitOne(whole, 'long   tag   name', undefined, 8)).toBeNull()
    const short = ['long']
    expect(commitOne(short, 'long tag', undefined, 5)).toBeNull()
  })

  it('commits nothing once the chips reach maxCount', () => {
    const existing = ['brave', 'scarred']
    expect(commitOne(existing, 'wary', 2, undefined)).toBeNull()
  })
})

describe('commitMany', () => {
  it('commits each pasted piece cleaned, in order', () => {
    const pasted = splitIncoming('former   soldier,\ncafe\u0301 regular,, scarred\n')
    expect(commitMany(['brave'], pasted, undefined, undefined)).toEqual([
      'brave',
      'former soldier',
      'caf\u00e9 regular',
      'scarred',
    ])
  })

  it('commits one chip for a paste holding two twins of each other', () => {
    const pasted = splitIncoming('former  soldier, Former Soldier')
    expect(commitMany([], pasted, undefined, undefined)).toEqual(['former soldier'])
  })

  it('commits nothing when every piece is refused', () => {
    const existing = ['former soldier']
    expect(commitMany(existing, ['former   soldier', ' '], undefined, undefined)).toBeNull()
  })

  it.each([
    ['first', ['wary', 'former   soldier']],
    ['last', ['former   soldier', 'wary']],
  ])('keeps the piece it accepts %s beside a refused one', (_place, pieces) => {
    expect(commitMany(['former soldier'], pieces, undefined, undefined)).toEqual([
      'former soldier',
      'wary',
    ])
  })

  it('cuts each cleaned piece to maxTagLength', () => {
    expect(commitMany([], ['long   tag   name', 'wary'], undefined, 8)).toEqual([
      'long tag',
      'wary',
    ])
  })

  it('stops at maxCount partway through a paste', () => {
    expect(commitMany(['brave'], ['wary', 'scarred'], 2, undefined)).toEqual(['brave', 'wary'])
  })
})

describe('splitIncoming', () => {
  it('splits on commas and newlines, trims each piece and drops the empty ones', () => {
    expect(splitIncoming(' a ,b\n\n, ,c\nd')).toEqual(['a', 'b', 'c', 'd'])
  })
})
