import { describe, expect, it } from 'vitest'

import {
  addedNameKeyword,
  mergeBaselineTerms,
  mergedTerms,
  type MergeTermChoices,
} from './merge-terms'

const NONE: MergeTermChoices = { deselectedTags: [], deselectedKeywords: [], nameFromOther: false }

describe('mergedTerms', () => {
  it("keeps the canonical's terms in stored order, then the other row's additions sorted", () => {
    expect(
      mergedTerms(
        {
          canonical: {
            name: 'Kael',
            tags: ['watch', 'guard'],
            keywords: ['the sergeant', 'Brannoc'],
          },
          other: {
            name: 'Kael',
            tags: ['smuggler', 'guard', 'Alpha'],
            keywords: ['the river gate', 'Amber'],
          },
        },
        NONE,
      ),
    ).toStrictEqual({
      tags: ['watch', 'guard', 'Alpha', 'smuggler'],
      keywords: ['the sergeant', 'Brannoc', 'Amber', 'the river gate'],
    })
  })

  it("keeps a shared keyword once, in the canonical's first spelling", () => {
    expect(
      mergedTerms(
        {
          canonical: { name: 'Kael', tags: [], keywords: [' The Courier ', 'the courier'] },
          other: { name: 'Kael', tags: [], keywords: ['THE COURIER', 'grey wolf'] },
        },
        NONE,
      ).keywords,
    ).toStrictEqual(['The Courier', 'grey wolf'])
  })

  it('drops deselected tags by their cleaned text and keywords by their normalized key', () => {
    expect(
      mergedTerms(
        {
          canonical: {
            name: 'Kael',
            tags: ['guard', 'watch'],
            keywords: ['the guard', 'Sergeant'],
          },
          other: {
            name: 'Kael',
            tags: ['captain', 'Guard'],
            keywords: ['Captain Brannoc', 'the gate'],
          },
        },
        {
          deselectedTags: [' watch', 'Guard'],
          deselectedKeywords: ['sergeant', 'THE GATE'],
          nameFromOther: false,
        },
      ),
    ).toStrictEqual({ tags: ['guard', 'captain'], keywords: ['the guard', 'Captain Brannoc'] })
  })

  it('cleans blank, padded and repeated terms on either row', () => {
    expect(
      mergedTerms(
        {
          canonical: {
            name: 'Kael',
            tags: [' guard', '', 'guard'],
            keywords: ['  ', 'the guard '],
          },
          other: { name: 'Kael', tags: ['captain ', 'captain', ' '], keywords: ['', ' Captain'] },
        },
        NONE,
      ),
    ).toStrictEqual({ tags: ['guard', 'captain'], keywords: ['the guard', 'Captain'] })
  })

  it("keeps two of the other row's tags that differ only in case", () => {
    expect(
      mergedTerms(
        {
          canonical: { name: 'Kael', tags: ['guard'], keywords: [] },
          other: { name: 'Kael', tags: ['Watch', 'watch'], keywords: [] },
        },
        NONE,
      ).tags,
    ).toStrictEqual(['guard', 'Watch', 'watch'])
  })
})

describe('mergedTerms — the name the merge does not keep', () => {
  const canonical = { name: 'Kael', tags: [], keywords: ['the courier'] }
  const stormborn = { name: 'Kael Stormborn', tags: [], keywords: ['Amber', 'the river gate'] }
  const keywordsOf = (
    rows: Parameters<typeof mergedTerms>[0],
    choices: Partial<MergeTermChoices> = {},
  ) => mergedTerms(rows, { ...NONE, ...choices }).keywords

  it.each(['Kael', ' KAEL '])('adds nothing when the other row is named %j', (name) => {
    const rows = { canonical, other: { ...stormborn, name } }
    expect(keywordsOf(rows)).toStrictEqual(['the courier', 'Amber', 'the river gate'])
    expect(keywordsOf(rows, { nameFromOther: true })).toStrictEqual([
      'the courier',
      'Amber',
      'the river gate',
    ])
    expect(addedNameKeyword(rows, false)).toBeNull()
    expect(addedNameKeyword(rows, true)).toBeNull()
  })

  it('adds nothing for a blank name it does not keep', () => {
    expect(addedNameKeyword({ canonical, other: { ...stormborn, name: '  ' } }, false)).toBeNull()
    expect(
      addedNameKeyword({ canonical: { ...canonical, name: '  ' }, other: stormborn }, true),
    ).toBeNull()
  })

  it("adds the other row's name, trimmed, among its additions when the canonical's is kept", () => {
    const rows = { canonical, other: { ...stormborn, name: ' Kael Stormborn ' } }
    expect(keywordsOf(rows)).toStrictEqual([
      'the courier',
      'Amber',
      'Kael Stormborn',
      'the river gate',
    ])
    expect(addedNameKeyword(rows, false)).toBe('Kael Stormborn')
  })

  it("adds the canonical's name among the other row's additions when the other's is kept", () => {
    const rows = { canonical, other: stormborn }
    expect(keywordsOf(rows, { nameFromOther: true })).toStrictEqual([
      'the courier',
      'Amber',
      'Kael',
      'the river gate',
    ])
    expect(addedNameKeyword(rows, true)).toBe('Kael')
  })

  it('adds nothing when either row already has the name as a keyword', () => {
    const onCanonical = {
      canonical: { ...canonical, keywords: ['kael stormborn'] },
      other: stormborn,
    }
    expect(addedNameKeyword(onCanonical, false)).toBeNull()
    expect(keywordsOf(onCanonical)).toStrictEqual(['kael stormborn', 'Amber', 'the river gate'])

    const onOther = { canonical, other: { ...stormborn, keywords: [' KAEL STORMBORN '] } }
    expect(addedNameKeyword(onOther, false)).toBeNull()
    expect(keywordsOf(onOther)).toStrictEqual(['the courier', 'KAEL STORMBORN'])
  })

  it('drops the added name when its key is deselected', () => {
    expect(
      keywordsOf({ canonical, other: stormborn }, { deselectedKeywords: ['KAEL STORMBORN'] }),
    ).toStrictEqual(['the courier', 'Amber', 'the river gate'])
  })
})

describe('mergedTerms — legacy spellings', () => {
  it('drops a deselected tag whatever spelling the row stored it in', () => {
    expect(
      mergedTerms(
        {
          canonical: { name: 'Kael', tags: ['iron  pact', 'watch'], keywords: [] },
          other: { name: 'Kael', tags: ['Ame\u0301lie', 'guard'], keywords: [] },
        },
        {
          deselectedTags: ['iron  pact', 'Ame\u0301lie'],
          deselectedKeywords: [],
          nameFromOther: false,
        },
      ).tags,
    ).toStrictEqual(['watch', 'guard'])
  })

  it('adds the unkept name single-spaced and composed, however it was typed', () => {
    const rows = {
      canonical: { name: 'Kael', tags: [], keywords: ['the courier'] },
      other: { name: ' Ame\u0301lie \t Vane ', tags: [], keywords: [] },
    }
    expect(addedNameKeyword(rows, false)).toBe('Am\u00e9lie Vane')
    expect(mergedTerms(rows, NONE).keywords).toStrictEqual(['the courier', 'Am\u00e9lie Vane'])
  })

  it("adds the canonical's name single-spaced and composed when the other's is kept", () => {
    const rows = {
      canonical: { name: ' Ame\u0301lie \t Vane ', tags: [], keywords: ['the courier'] },
      other: { name: 'Kael', tags: [], keywords: [] },
    }
    expect(addedNameKeyword(rows, true)).toBe('Am\u00e9lie Vane')
    expect(mergedTerms(rows, { ...NONE, nameFromOther: true }).keywords).toStrictEqual([
      'the courier',
      'Am\u00e9lie Vane',
    ])
  })

  it.each([
    ['case', ['am\u00e9lie vane'], [], ['am\u00e9lie vane']],
    ['a run of spaces', [], ['Am\u00e9lie  Vane'], ['Am\u00e9lie Vane']],
    ['decomposed accents', [], ['Ame\u0301lie Vane'], ['Am\u00e9lie Vane']],
  ])(
    'leaves the unkept name out when a keyword differs from the cleaned name only by %s',
    (_difference, own, theirs, keywords) => {
      const rows = {
        canonical: { name: 'Kael', tags: [], keywords: own },
        other: { name: 'Ame\u0301lie  Vane', tags: [], keywords: theirs },
      }
      expect(addedNameKeyword(rows, false)).toBeNull()
      expect(mergedTerms(rows, NONE).keywords).toStrictEqual(keywords)
    },
  )
})

describe('mergeBaselineTerms', () => {
  it("reads the canonical's lists as the union builds them: cleaned, repeated tags once, case variants of a keyword once", () => {
    expect(
      mergeBaselineTerms({
        tags: [' iron  pact', 'iron pact', '', 'Ame\u0301lie'],
        keywords: ['the  courier', 'The Courier', 'Ame\u0301lie  Vane'],
      }),
    ).toStrictEqual({
      tags: ['iron pact', 'Am\u00e9lie'],
      keywords: ['the courier', 'Am\u00e9lie Vane'],
    })
  })

  it('keeps two tags that differ only in case', () => {
    expect(mergeBaselineTerms({ tags: ['Guard', 'guard'], keywords: [] }).tags).toStrictEqual([
      'Guard',
      'guard',
    ])
  })

  it('equals the merged lists of a merge that adds and drops no term', () => {
    const canonical = {
      name: 'Kael',
      tags: ['iron  pact', 'iron pact'],
      keywords: ['the  courier', 'The Courier'],
    }
    const other = { name: 'Kael', tags: ['iron pact'], keywords: ['THE COURIER'] }
    const unchanged = { tags: ['iron pact'], keywords: ['the courier'] }
    expect(mergeBaselineTerms(canonical)).toStrictEqual(unchanged)
    expect(mergedTerms({ canonical, other }, NONE)).toStrictEqual(unchanged)
  })
})
