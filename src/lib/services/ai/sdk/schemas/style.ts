/**
 * Style Review Schemas
 *
 * Zod schemas for style analysis output from the LLM.
 */

import * as z from 'zod'
import type { PersistentPhraseAnalysis, StyleGuidance, StyleReview } from '#lib/types/index.ts'

// Lenient on the way back only: a preprocess leaves the JSON Schema sent to the provider unchanged,
// so every key stays required there. Only fields where an empty or numeric-string value is still a
// correct answer get one.
const emptyText = (value: unknown) => value ?? ''
// Models pad the list with blank strings when they have no replacement; a non-string still fails.
const alternativesList = (value: unknown) =>
  Array.isArray(value)
    ? value.flatMap((item) =>
        typeof item !== 'string' ? [item] : item.trim() ? [item.trim()] : [],
      )
    : (value ?? [])
// The count is printed to the narrator, so a fractional or non-positive one is made a whole count
// rather than dropping the phrase.
const count = (value: unknown) => {
  const n = typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? Math.max(1, Math.round(n)) : n
}

export const phraseAnalysisSchema = z.object({
  phrase: z.string().describe('The repeated phrase or pattern'),
  frequency: z.preprocess(
    count,
    z.number().describe('How many times it appears, as a number (5, not "5 of 7")'),
  ),
  issue: z.preprocess(
    emptyText,
    z
      .string()
      .describe(
        'One sentence on what is wrong with it and where; describe the problem, do not quote the passages',
      ),
  ),
  fix: z.preprocess(emptyText, z.string().describe('One instruction for what to write instead')),
  alternatives: z.preprocess(
    alternativesList,
    z
      .array(z.string())
      .describe(
        'Short drop-in replacements for the phrase, a few words each; an empty list when none fits, as for a structural pattern',
      ),
  ),
})

export type Severity = 'low' | 'medium' | 'high'

/** Low for 2-3, medium for 4-5, high for 6 or more. Derived because models contradicted their own counts. */
export function severityOf(frequency: number): Severity {
  if (frequency >= 6) return 'high'
  return frequency >= 4 ? 'medium' : 'low'
}

/** One overused pattern as a narrator template receives it. */
export type StylePatternVar = PersistentPhraseAnalysis & { severity: Severity }

/** The review as template data; the pack's narrator template does all the wording. */
export interface StyleReviewVariables {
  styleReviewEntries: number
  stylePatterns: StylePatternVar[]
  styleAssessment: string
}

export function styleReviewVariables(review: StyleGuidance | null): StyleReviewVariables {
  if (!review) return { styleReviewEntries: 0, stylePatterns: [], styleAssessment: '' }
  return {
    styleReviewEntries: review.reviewedEntryCount,
    // Most repeated first, where the narrator is likeliest to act on them; ties keep the reviewer's order.
    stylePatterns: review.phrases
      .map((p) => ({ ...p, severity: severityOf(p.frequency) }))
      .toSorted((a, b) => b.frequency - a.frequency),
    styleAssessment: review.overallAssessment,
  }
}

export const styleReviewResultSchema = z.object({
  phrases: z.array(phraseAnalysisSchema),
  overallAssessment: z.preprocess(
    emptyText,
    z
      .string()
      .describe(
        'Brief overall style assessment; an empty string when there is nothing beyond the phrases',
      ),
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
    const parsed = phraseAnalysisSchema.safeParse(item)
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

/** What was wrong with a reply that yielded no review, stated as a status. */
export function replyFailure(text: string | undefined): string {
  if (!text?.trim()) return 'Reply was empty'
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return 'Reply could not be read as JSON'
  }
  const result = styleReviewResultSchema.safeParse(parsed)
  if (result.success) return 'Reply holds no valid phrase'
  const [issue] = result.error.issues
  const at = issue.path.length > 0 ? issue.path.join('.') : 'the top level'
  return `Reply does not match the review format (${at}: ${issue.message})`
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
