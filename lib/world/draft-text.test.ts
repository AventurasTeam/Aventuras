import { describe, expect, it } from 'vitest'

import { dedupeTerms } from '@/lib/keyword-terms'

import { cleanList, editedList } from './draft-text'

const editedTags = (draft: readonly string[], stored: readonly string[]) =>
  editedList(draft, stored, dedupeTerms)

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

describe('editedList', () => {
  it('writes one tag per term whatever its case, the first spelling, cleaned', () => {
    expect(editedTags(['Brave', 'brave', ' tall  oak ', 'BRAVE'], ['tall oak'])).toEqual([
      'Brave',
      'tall oak',
    ])
  })

  it('writes a tag respelled in case alone', () => {
    expect(editedTags(['Brave'], ['brave'])).toEqual(['Brave'])
  })

  it('writes nothing for a list left as stored, legacy spellings and case twins included', () => {
    const stored = ['iron  pact', 'Brave', 'brave', 'Ame\u0301lie']
    expect(editedTags(stored, stored)).toBeNull()
  })

  it('writes a stored term respelled in spacing or Unicode form alone', () => {
    expect(editedTags(['iron pact'], ['iron  pact'])).toEqual(['iron pact'])
    expect(editedTags(['Am\u00e9lie'], ['Ame\u0301lie'])).toEqual(['Am\u00e9lie'])
  })

  it('writes nothing for padding or a repeat added over a clean list', () => {
    expect(editedTags([' tall ', 'tall'], ['tall'])).toBeNull()
  })

  it('writes the list once a stored case twin is dropped, whichever of the two', () => {
    const stored = ['Brave', 'brave', 'tall']
    expect(editedTags(['Brave', 'tall'], stored)).toEqual(['Brave', 'tall'])
    expect(editedTags(['brave', 'tall'], stored)).toEqual(['brave', 'tall'])
  })

  it('folds stored case twins into the list an edit writes', () => {
    expect(editedTags(['Brave', 'brave', 'tall'], ['Brave', 'brave'])).toEqual(['Brave', 'tall'])
  })

  it("writes nothing for a case twin of the row's one tag", () => {
    expect(editedTags(['Brave', 'brave'], ['Brave'])).toBeNull()
  })

  it('writes the list once a stored spacing twin or exact repeat is dropped', () => {
    expect(editedTags(['iron pact'], ['iron pact', 'iron  pact'])).toEqual(['iron pact'])
    expect(editedTags(['iron  pact'], ['iron pact', 'iron  pact'])).toEqual(['iron pact'])
    expect(editedList(['brave'], ['brave', 'brave'], cleanList)).toEqual(['brave'])
  })

  it('writes nothing for a blank added to an empty list', () => {
    expect(editedList([''], [], cleanList)).toBeNull()
  })
})
