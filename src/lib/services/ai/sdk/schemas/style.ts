/**
 * Style Review Schemas
 *
 * Zod schemas for style analysis output from the LLM.
 */

import * as z from 'zod'

export const phraseAnalysisSchema = z.object({
  phrase: z.string().describe('The repeated phrase or pattern'),
  frequency: z.number().describe('How many times it appears, as a number (5, not "5 of 7")'),
  severity: z
    .enum(['low', 'medium', 'high'])
    .describe('low: 2-3 occurrences, medium: 4-5, high: 6 or more'),
  alternatives: z.array(z.string()).describe('Suggested alternatives'),
})

export const styleReviewResultSchema = z.object({
  phrases: z.array(phraseAnalysisSchema),
  overallAssessment: z.string().describe('Brief overall style assessment'),
})

export type PhraseAnalysis = z.infer<typeof phraseAnalysisSchema>
export type StyleReviewResult = z.infer<typeof styleReviewResultSchema>

/**
 * Keeps the valid phrases of a reply the schema rejected. Null when none survive: an empty review
 * here means the reply failed, not that the prose is clean.
 */
export function salvageStyleReview(raw: unknown): StyleReviewResult | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const { phrases, overallAssessment } = raw as { phrases?: unknown; overallAssessment?: unknown }
  if (!Array.isArray(phrases)) return null

  const kept = phrases.flatMap((item) => {
    const parsed = phraseAnalysisSchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
  if (kept.length === 0) return null

  return {
    phrases: kept,
    overallAssessment: typeof overallAssessment === 'string' ? overallAssessment : '',
  }
}
