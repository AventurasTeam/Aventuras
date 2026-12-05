/**
 * Style Review Schemas
 *
 * Zod schemas for style analysis output from the LLM.
 */

import * as z from 'zod'
import type { StyleReview } from '#lib/types/index.ts'

export const phraseAnalysisSchema = z.object({
  phrase: z.string().describe('The repeated phrase or pattern'),
  frequency: z.number().describe('How many times it appears, as a number (5, not "5 of 7")'),
  alternatives: z
    .array(z.string())
    .describe('A few short suggested alternatives; an empty list when none fits'),
})

// A phrase without alternatives is still guidance; the model is asked for the key all the same.
const salvagedPhraseSchema = phraseAnalysisSchema.extend({
  alternatives: z.array(z.string()).default([]),
})

export type Severity = 'low' | 'medium' | 'high'

/** The built-in template's severity levels, which follow from the count alone. */
export function severityOf(frequency: number): Severity {
  if (frequency >= 6) return 'high'
  return frequency >= 4 ? 'medium' : 'low'
}

export const styleReviewResultSchema = z.object({
  phrases: z.array(phraseAnalysisSchema),
  overallAssessment: z
    .string()
    .describe(
      'Brief overall style assessment; an empty string when there is nothing beyond the phrases',
    ),
})

export type PhraseAnalysis = z.infer<typeof phraseAnalysisSchema>
export type StyleReviewResult = z.infer<typeof styleReviewResultSchema>

export const ANALYSIS_FAILED = 'Analysis failed.'

/**
 * The valid phrases of an untrusted list. Null when it is not a list or none of a non-empty one
 * survive: a list that lost every phrase is a failed review, not clean prose.
 */
export function validPhrases(raw: unknown): PhraseAnalysis[] | null {
  if (!Array.isArray(raw)) return null
  const kept = raw.flatMap((item) => {
    const parsed = salvagedPhraseSchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
  return kept.length > 0 || raw.length === 0 ? kept : null
}

/** A stored review: clean with its phrases, or failed without any. */
export function toStyleReview(
  fields: Omit<StyleReview, 'phrases' | 'failure'>,
  phrases: PhraseAnalysis[] | null,
  failure: string | null | undefined,
): StyleReview {
  return phrases
    ? { ...fields, phrases, failure: null }
    : { ...fields, phrases: null, failure: failure || ANALYSIS_FAILED }
}

/** The service's result for a review that produced nothing. */
export function failedStyleReviewResult(failure: string, reviewedEntryCount: number) {
  return {
    phrases: [],
    overallAssessment: ANALYSIS_FAILED,
    reviewedEntryCount,
    timestamp: Date.now(),
    failure: failure || ANALYSIS_FAILED,
  }
}

/** Keeps the valid phrases of a reply the schema rejected. Null when the reply has none. */
export function salvageStyleReview(raw: unknown): StyleReviewResult | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const { phrases, overallAssessment } = raw as { phrases?: unknown; overallAssessment?: unknown }
  const kept = validPhrases(phrases)
  if (!kept?.length) return null

  return {
    phrases: kept,
    overallAssessment: typeof overallAssessment === 'string' ? overallAssessment : '',
  }
}
