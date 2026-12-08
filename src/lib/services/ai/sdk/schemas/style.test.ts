import { describe, it, expect } from 'vitest'
import { zodSchema } from '@ai-sdk/provider-utils'
import {
  replyFailure,
  salvageStyleReview,
  severityOf,
  styleReviewResultSchema,
  validPhrases,
} from './style'

const phrase = (overrides: Record<string, unknown> = {}) => ({
  phrase: 'eyes widening',
  frequency: 5,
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
})

describe('the reply the SDK accepts', () => {
  const accepts = (value: unknown) => styleReviewResultSchema.safeParse(value)

  it('reads null or missing alternatives and assessment as empty', () => {
    const result = accepts({ phrases: [{ phrase: 'a', frequency: 5, alternatives: null }] })
    expect(result.success && result.data).toEqual({
      phrases: [{ phrase: 'a', frequency: 5, alternatives: [] }],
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
    expect(sent.properties.phrases.items.required).toEqual(['phrase', 'frequency', 'alternatives'])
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
