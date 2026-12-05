import { describe, it, expect } from 'vitest'
import { salvageStyleReview, severityOf, styleReviewResultSchema, validPhrases } from './style'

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

  it('keeps a phrase that left out its alternatives, with none', () => {
    const { alternatives: _omitted, ...bare } = phrase()
    expect(validPhrases([bare])).toEqual([{ ...bare, alternatives: [] }])
  })
})
