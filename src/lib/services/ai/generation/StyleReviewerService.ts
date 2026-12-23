/**
 * Style Reviewer Service
 *
 * Analyzes text for repetitive phrases and style issues.
 * Uses the Vercel AI SDK for structured output with Zod schema validation.
 */

import type { StoryEntry, StoryMode, POV, Tense } from '#lib/types/index.ts'
import type { ServiceId } from '#lib/stores/settings.svelte.ts'
import { BaseAIService } from '../BaseAIService'
import { ContextBuilder } from '#lib/services/context/index.ts'
import { createLogger } from '#lib/log.ts'
import {
  failedStyleReviewResult,
  replyFailure,
  salvageStyleReview,
  styleReviewResultSchema,
  type PhraseAnalysis,
} from '../sdk/schemas/style'
import { NoObjectGeneratedError } from 'ai'
import { CLEAN_FOR_REVIEW, CLEAN_NONE } from '#lib/utils/narrationClean.ts'
import { buildReviewPassages } from './styleReviewPassages'
import { describeActivityError } from '#lib/services/activity/index.ts'

const log = createLogger('StyleReviewer')

// Re-export PhraseAnalysis for consumers
export type { PhraseAnalysis }

// Full result type including metadata added by the service
// This extends the LLM output with reviewedEntryCount and timestamp
export interface StyleReviewResult {
  phrases: PhraseAnalysis[]
  overallAssessment: string
  reviewedEntryCount: number
  timestamp: number
  /** Why the review failed, when `overallAssessment` says it did. */
  failure?: string
}

/**
 * Service that analyzes text for style issues.
 */
export class StyleReviewerService extends BaseAIService {
  private readonly cleanInput: boolean

  constructor(serviceId: ServiceId, cleanInput: boolean) {
    super(serviceId)
    this.cleanInput = cleanInput
  }

  /**
   * Analyze narration entries for repetitive phrases and style issues.
   *
   * @param entries - Story entries to analyze (filters to narration only)
   * @param mode - Story mode for prompt context
   * @param pov - Point of view for prompt context
   * @param tense - Tense for prompt context
   * @param recentEntriesCount - Max number of most recent narration entries to analyze
   */
  async analyzeStyle(
    storyId: string | undefined,
    entries: StoryEntry[],
    mode: StoryMode = 'adventure',
    pov: POV = 'second',
    tense: Tense = 'present',
    recentEntriesCount: number,
    activityParentId?: string,
  ): Promise<StyleReviewResult> {
    log('analyzeStyle', { entriesCount: entries.length })

    const { passages, count } = buildReviewPassages(
      entries,
      recentEntriesCount,
      this.cleanInput ? CLEAN_FOR_REVIEW : CLEAN_NONE,
    )
    // Failed, not clean: a review that read nothing must not replace the guidance in use.
    if (count === 0) return failedStyleReviewResult('No narration to review', 0)

    const ctx = await ContextBuilder.forPack(storyId)
    ctx.add({
      mode,
      pov,
      tense,
      passageCount: count.toString(),
      passages,
    })
    const { system, user: prompt } = await ctx.render('style-reviewer')

    try {
      const result = await this.generate(
        styleReviewResultSchema,
        system,
        prompt,
        'style-reviewer',
        activityParentId,
        undefined,
        { rejectCutOff: true },
      )

      log('analyzeStyle complete', { phrasesFound: result.phrases.length })

      return {
        ...result,
        reviewedEntryCount: count,
        timestamp: Date.now(),
      }
    } catch (error) {
      const salvaged = salvage(error)
      if (salvaged) {
        log('analyzeStyle salvaged a partial reply', { phrasesKept: salvaged.phrases.length })
        return { ...salvaged, reviewedEntryCount: count, timestamp: Date.now() }
      }
      log('analyzeStyle failed', error)
      const failure = NoObjectGeneratedError.isInstance(error)
        ? replyFailure(error.text)
        : describeActivityError(error)
      return failedStyleReviewResult(failure, count)
    }
  }
}

// The text has already been through the JSON extract middleware; only parsing remains.
function salvage(error: unknown) {
  if (!NoObjectGeneratedError.isInstance(error) || !error.text) return null
  try {
    return salvageStyleReview(JSON.parse(error.text))
  } catch {
    return null
  }
}
