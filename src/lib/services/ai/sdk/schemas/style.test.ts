import { describe, it, expect } from 'vitest'
import { zodSchema } from 'ai'
import {
  replyFailure,
  salvageStyleReview,
  severityOf,
  styleReviewResultSchema,
  styleReviewVariables,
  validPhrases,
} from './style'
import type { StyleGuidance } from '#lib/types/index.ts'

const phrase = (overrides: Record<string, unknown> = {}) => ({
  phrase: 'eyes widening',
  frequency: 5,
  issue: 'Every surprise is shown the same way.',
  fix: 'Show surprise through what the character does next.',
  alternatives: ['a glance'],
  ...overrides,
})

describe('salvageStyleReview', () => {
  it('keeps the valid phrases when one is malformed', () => {
    const result = salvageStyleReview({
      phrases: [phrase(), phrase({ frequency: '5 of 7' }), phrase({ phrase: 'heart pounding' })],
      overallAssessment: 'Repetitive openers.',
    })

    expect(result?.phrases.map((p) => p.phrase)).toEqual(['eyes widening', 'heart pounding'])
    expect(result?.overallAssessment).toBe('Repetitive openers.')
  })

  it('fails when no phrase survives', () => {
    expect(
      salvageStyleReview({ phrases: [phrase({ frequency: '5 of 7' })], overallAssessment: 'x' }),
    ).toBeNull()
  })

  it('keeps the phrases without an assessment', () => {
    expect(salvageStyleReview({ phrases: [phrase()] })).toEqual({
      phrases: [phrase()],
      overallAssessment: '',
    })
  })

  it('fails on a reply that is not a review', () => {
    expect(salvageStyleReview(['Here is my analysis:', {}])).toBeNull()
    expect(salvageStyleReview({ overallAssessment: 'fine' })).toBeNull()
  })
})

describe('styleReviewResultSchema', () => {
  it('accepts a valid reply with no phrases', () => {
    expect(
      styleReviewResultSchema.safeParse({ phrases: [], overallAssessment: 'Clean.' }).success,
    ).toBe(true)
  })
})

describe('severityOf', () => {
  it('follows the count: 2-3 low, 4-5 medium, 6 or more high', () => {
    expect([1, 3, 4, 5, 6, 25].map(severityOf)).toEqual([
      'low',
      'low',
      'medium',
      'medium',
      'high',
      'high',
    ])
  })
})

describe('styleReviewVariables', () => {
  const review = (overrides: Partial<StyleGuidance> = {}): StyleGuidance => ({
    id: 'r1',
    storyId: 's1',
    entryId: 'e1',
    reviewedEntryCount: 24,
    createdAt: 0,
    overallAssessment: 'Leans on silence.',
    phrases: [
      { phrase: 'a beat passed', frequency: 6, issue: 'i', fix: 'f', alternatives: ['she waited'] },
      { phrase: 'the room holds', frequency: 4, issue: '', fix: '', alternatives: [] },
      { phrase: 'eyes widening', frequency: 3, issue: '', fix: '', alternatives: [] },
    ],
    failure: null,
    ...overrides,
  })

  it('passes the count, each phrase with its severity, and the assessment', () => {
    expect(styleReviewVariables(review())).toEqual({
      styleReviewEntries: 24,
      stylePatterns: [
        {
          phrase: 'a beat passed',
          frequency: 6,
          issue: 'i',
          fix: 'f',
          alternatives: ['she waited'],
          severity: 'high',
        },
        {
          phrase: 'the room holds',
          frequency: 4,
          issue: '',
          fix: '',
          alternatives: [],
          severity: 'medium',
        },
        {
          phrase: 'eyes widening',
          frequency: 3,
          issue: '',
          fix: '',
          alternatives: [],
          severity: 'low',
        },
      ],
      styleAssessment: 'Leans on silence.',
    })
  })

  it('puts the most repeated phrases first, keeping the order of ties', () => {
    const phrases = [
      { phrase: 'eyes widening', frequency: 3 },
      { phrase: 'a beat passed', frequency: 6 },
      { phrase: 'the room holds', frequency: 3 },
      { phrase: 'a long breath', frequency: 5 },
    ].map((p) => ({ ...p, issue: '', fix: '', alternatives: [] }))
    expect(styleReviewVariables(review({ phrases })).stylePatterns.map((p) => p.phrase)).toEqual([
      'a beat passed',
      'a long breath',
      'eyes widening',
      'the room holds',
    ])
  })

  it('keeps the count and assessment of a review with no phrases', () => {
    expect(styleReviewVariables(review({ phrases: [] }))).toEqual({
      styleReviewEntries: 24,
      stylePatterns: [],
      styleAssessment: 'Leans on silence.',
    })
  })

  it('passes nothing without a review', () => {
    expect(styleReviewVariables(null)).toEqual({
      styleReviewEntries: 0,
      stylePatterns: [],
      styleAssessment: '',
    })
  })
})

describe('validPhrases', () => {
  it('drops the severity an older review or file carries', () => {
    expect(validPhrases([{ ...phrase(), severity: 'high' }])).toEqual([phrase()])
  })

  it('keeps a phrase whose alternatives are null, with none', () => {
    expect(validPhrases([{ ...phrase(), alternatives: null }])).toEqual([
      { ...phrase(), alternatives: [] },
    ])
  })

  it('keeps a phrase that left out its alternatives, with none', () => {
    const { alternatives: _omitted, ...bare } = phrase()
    expect(validPhrases([bare])).toEqual([{ ...bare, alternatives: [] }])
  })

  it('drops blank alternatives and trims the rest', () => {
    expect(validPhrases([phrase({ alternatives: ['', '  her gaze steady ', ' '] })])).toEqual([
      phrase({ alternatives: ['her gaze steady'] }),
    ])
  })

  it('reads a phrase stored before issue and fix as having neither', () => {
    const stored = { phrase: 'eyes widening', frequency: 5, alternatives: ['a glance'] }
    expect(validPhrases([stored])).toEqual([{ ...stored, issue: '', fix: '' }])
  })
})

describe('the reply the SDK accepts', () => {
  const accepts = (value: unknown) => styleReviewResultSchema.safeParse(value)

  it('keeps the issue and fix a reply gives', () => {
    const result = accepts({ phrases: [phrase()], overallAssessment: '' })
    expect(result.success && result.data.phrases[0]).toMatchObject({
      issue: 'Every surprise is shown the same way.',
      fix: 'Show surprise through what the character does next.',
    })
  })

  it('drops blank alternatives from a reply', () => {
    const result = accepts({ phrases: [phrase({ alternatives: ['', 'a glance', ' '] })] })
    expect(result.success && result.data.phrases[0].alternatives).toEqual(['a glance'])
  })

  it('reads null or missing alternatives and assessment as empty', () => {
    const result = accepts({ phrases: [{ phrase: 'a', frequency: 5, alternatives: null }] })
    expect(result.success && result.data).toEqual({
      phrases: [{ phrase: 'a', frequency: 5, issue: '', fix: '', alternatives: [] }],
      overallAssessment: '',
    })
  })

  it('reads a count in quotes, but not a description, decimal or negative', () => {
    const phrase = { phrase: 'a', alternatives: [] }
    const quoted = accepts({ phrases: [{ ...phrase, frequency: '7' }], overallAssessment: '' })
    expect(quoted.success && quoted.data.phrases[0].frequency).toBe(7)
    for (const frequency of ['5 of 7', '7.5', '-2']) {
      expect(accepts({ phrases: [{ ...phrase, frequency }], overallAssessment: '' }).success).toBe(
        false,
      )
    }
  })

  it('makes a fractional or non-positive count a whole count of at least 1', () => {
    const phrase = { phrase: 'a', alternatives: [] }
    const read = (frequency: number) => {
      const result = accepts({ phrases: [{ ...phrase, frequency }], overallAssessment: '' })
      return result.success && result.data.phrases[0].frequency
    }
    expect(read(7.5)).toBe(8)
    expect(read(-2)).toBe(1)
    expect(read(0)).toBe(1)
    expect(read(6)).toBe(6)
  })

  it('still rejects a missing phrase or phrase list', () => {
    expect(
      accepts({ phrases: [{ frequency: 5, alternatives: [] }], overallAssessment: '' }).success,
    ).toBe(false)
    expect(accepts({ overallAssessment: '' }).success).toBe(false)
  })

  it('asks the provider for every key, strictly', async () => {
    const sent = (await zodSchema(styleReviewResultSchema).jsonSchema) as {
      required: string[]
      properties: { phrases: { items: { required: string[] } } }
    }
    expect(sent.required).toEqual(['phrases', 'overallAssessment'])
    expect(sent.properties.phrases.items.required).toEqual([
      'phrase',
      'frequency',
      'issue',
      'fix',
      'alternatives',
    ])
  })
})

describe('replyFailure', () => {
  it('names an empty reply', () => {
    expect(replyFailure('')).toBe('Reply was empty')
    expect(replyFailure(undefined)).toBe('Reply was empty')
  })

  it('names a reply that cannot be read as JSON', () => {
    expect(replyFailure('I could not review this.')).toBe('Reply could not be read as JSON')
  })

  it('names the first field a JSON reply gets wrong', () => {
    const text = JSON.stringify({
      phrases: [{ phrase: 'a', frequency: '5 of 7', alternatives: [] }],
      overallAssessment: '',
    })
    expect(replyFailure(text)).toContain(
      'Reply does not match the review format (phrases.0.frequency: ',
    )
  })

  it('names a reply of the wrong shape at the top level', () => {
    expect(replyFailure('["Here is my analysis:", {}]')).toContain('(the top level: ')
  })
})
