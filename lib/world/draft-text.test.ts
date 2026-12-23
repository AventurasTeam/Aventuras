import { describe, expect, it } from 'vitest'

import { cleanList } from './draft-text'

describe('cleanList', () => {
  it('cleans each value: whitespace runs collapsed, trimmed, NFC', () => {
    expect(cleanList(['  former \t soldier ', 'Cafe\u0301\nregular'])).toEqual([
      'former soldier',
      'Caf\u00e9 regular',
    ])
  })

  it('drops blank values', () => {
    expect(cleanList(['brave', '', '  ', '\n\t'])).toEqual(['brave'])
  })

  it('reads an absent list as empty', () => {
    expect(cleanList(undefined)).toEqual([])
  })

  it('keeps the first of values that clean to one string: a spacing twin and an NFD twin', () => {
    expect(
      cleanList(['former soldier', 'former  soldier', 'scarred', ' former soldier\n']),
    ).toEqual(['former soldier', 'scarred'])
    expect(cleanList(['former  soldier', 'former soldier'])).toEqual(['former soldier'])
    expect(cleanList(['Caf\u00e9 regular', 'Cafe\u0301 regular'])).toEqual(['Caf\u00e9 regular'])
  })

  it('keeps values that differ in case: an exact list holds Brave beside brave', () => {
    expect(cleanList(['Brave', 'brave'])).toEqual(['Brave', 'brave'])
  })

  it('keeps the order of first occurrence', () => {
    expect(cleanList(['b', 'a', 'b ', 'c', ' a'])).toEqual(['b', 'a', 'c'])
  })
})
