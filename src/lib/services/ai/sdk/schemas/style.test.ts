import { describe, it, expect } from 'vitest'
import { salvageStyleReview, styleReviewResultSchema } from './style'

const phrase = (overrides: Record<string, unknown> = {}) => ({
  phrase: 'eyes widening',
  frequency: 5,
  severity: 'medium',
  alternatives: ['a glance'],
  ...overrides,
})

describe('salvageStyleReview', () => {
  it('keeps the valid phrases when one is malformed', () => {
    const result = salvageStyleReview({
      phrases: [phrase(), phrase({ severity: 'Medium' }), phrase({ phrase: 'heart pounding' })],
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
