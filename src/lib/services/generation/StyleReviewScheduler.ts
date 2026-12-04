/**
 * StyleReviewScheduler - Handles style review scheduling logic extracted from ActionInput.svelte.
 * Runs a review after a new turn once enough narrations follow the newest review on the path.
 */

import type { StoryEntry, StoryMode, POV, Tense } from '#lib/types/index.ts'
import type { StyleReviewResult } from '#lib/services/ai/generation/StyleReviewerService.ts'
import { createLogger } from '#lib/log.ts'
import { newestNarration } from '#lib/services/ai/generation/styleReviewSelection.ts'
import {
  closeStep,
  describeActivityError,
  failStep,
  NO_ACTIVITY,
  type ActivityReporter,
} from '#lib/services/activity/index.ts'

const log = createLogger('StyleReviewScheduler')

// Module-level: a scheduler is built per turn, and a review can outlast the turn that started it.
const reviewing = new Set<string>()

export interface StyleReviewCheckInput {
  storyId: string
  entries: StoryEntry[]
  mode: StoryMode
  pov: POV
  tense: Tense
  enabled: boolean
  triggerInterval: number
  recentEntriesCount: number
  /** Narrations on the path since its newest review, failed or not. */
  narrationsSinceReview: number
  /** Only a new turn may start a review; regenerating and retrying never do. */
  newTurn: boolean
  source: string
}

export interface StyleReviewDependencies {
  analyzeStyle: (
    entries: StoryEntry[],
    mode: StoryMode,
    pov: POV,
    tense: Tense,
    recentEntriesCount: number,
    activityParentId?: string,
  ) => Promise<StyleReviewResult>
}

/** Where a due review records itself: a *Style review* step under `parentId`. */
export interface StyleReviewActivity {
  activity: ActivityReporter
  parentId: string
}

export interface StyleReviewUICallbacks {
  setLoading: (loading: boolean, storyId: string) => void
  /** Stores the review, failed or not, on `entryId`. */
  setResult: (result: StyleReviewResult, storyId: string, entryId: string) => Promise<void>
}

export interface StyleReviewCheckResult {
  triggered: boolean
  result?: StyleReviewResult
  /** The review was due and threw. */
  failed?: boolean
}

export class StyleReviewScheduler {
  private deps: StyleReviewDependencies

  constructor(deps: StyleReviewDependencies) {
    this.deps = deps
  }

  /**
   * Check if style review should be triggered and run it if threshold met.
   */
  async checkAndTrigger(
    input: StyleReviewCheckInput,
    uiCallbacks?: StyleReviewUICallbacks,
    reporting?: StyleReviewActivity,
  ): Promise<StyleReviewCheckResult> {
    const {
      storyId,
      entries,
      mode,
      pov,
      tense,
      enabled,
      triggerInterval,
      recentEntriesCount,
      narrationsSinceReview,
      newTurn,
      source,
    } = input

    if (!enabled || !storyId) return { triggered: false }

    log('Style review counter', {
      source,
      storyId,
      narrationsSinceReview,
      triggerInterval,
      newTurn,
    })

    const entryId = newestNarration(entries)
    if (!newTurn || narrationsSinceReview < triggerInterval || !entryId) return { triggered: false }
    if (reviewing.has(storyId)) {
      log('Style review already running for this story')
      return { triggered: false }
    }

    log('Triggering style review...')
    uiCallbacks?.setLoading(true, storyId)
    // An empty parent would put the step at the root of the newest turn.
    const activity = reporting?.parentId ? reporting.activity : NO_ACTIVITY
    const stepId = activity.startStep('Style review', {
      parentId: reporting?.parentId,
      isLLM: true,
    })

    reviewing.add(storyId)
    try {
      const result = await this.deps.analyzeStyle(
        entries,
        mode,
        pov,
        tense,
        recentEntriesCount,
        stepId || undefined,
      )
      closeStep(activity, stepId, result.failure)
      await uiCallbacks?.setResult(result, storyId, entryId)
      log('Style review complete', { phrasesFound: result.phrases.length })
      return { triggered: true, result }
    } catch (error) {
      failStep(activity, stepId, error)
      log('Style review failed (non-fatal)', error)
      await uiCallbacks?.setResult(
        {
          phrases: [],
          overallAssessment: 'Analysis failed.',
          reviewedEntryCount: 0,
          timestamp: Date.now(),
          failure: describeActivityError(error),
        },
        storyId,
        entryId,
      )
      return { triggered: false, failed: true }
    } finally {
      reviewing.delete(storyId)
      uiCallbacks?.setLoading(false, storyId)
    }
  }
}
