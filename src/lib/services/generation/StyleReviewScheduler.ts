/**
 * StyleReviewScheduler - Handles style review scheduling logic extracted from ActionInput.svelte.
 * Runs a review after a new turn once enough narrations follow the newest review on the path.
 */

import type { StoryEntry, StoryMode, POV, Tense, StyleReview } from '#lib/types/index.ts'
import type { StyleReviewResult } from '#lib/services/ai/generation/StyleReviewerService.ts'
import { createLogger } from '#lib/log.ts'
import {
  narrationsSinceReview,
  newestNarration,
} from '#lib/services/ai/generation/styleReviewSelection.ts'
import { failedStyleReviewResult } from '#lib/services/ai/sdk/schemas/index.ts'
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
  /** Every review of the story; only those on the path count. */
  reviews: readonly StyleReview[]
  /** Only a new turn may start a review; regenerating and retrying never do. */
  newTurn: boolean
  source: string
  /** Why no review could reach the narrator, when the story's prompts do not word it. */
  unusedReason?: string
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
  /** The story's prompts do not word a review, so none was considered. */
  skipped?: boolean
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
      reviews,
      newTurn,
      source,
      unusedReason,
    } = input

    if (!enabled || !storyId || !newTurn) return { triggered: false }

    // An empty parent would put the step at the root of the newest turn.
    const activity = reporting?.parentId ? reporting.activity : NO_ACTIVITY

    // Checked every turn, not only when due, and skipped rather than failed: the pack belongs to
    // the story and the switch is global, so a story may keep a pack without the block on purpose.
    // Nothing is stored, so the interval keeps counting and a fixed pack gets a review straight away.
    if (unusedReason) {
      const stepId = activity.startStep('Style review', { parentId: reporting?.parentId })
      activity.endStep(stepId, 'skipped', unusedReason)
      return { triggered: false, skipped: true }
    }

    const since = narrationsSinceReview(entries, reviews)
    log('Style review counter', { source, storyId, narrationsSinceReview: since, triggerInterval })

    const entryId = newestNarration(entries)
    if (since < triggerInterval || !entryId) return { triggered: false }
    if (reviewing.has(storyId)) {
      log('Style review already running for this story')
      return { triggered: false }
    }

    log('Triggering style review...')
    uiCallbacks?.setLoading(true, storyId)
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
        failedStyleReviewResult(describeActivityError(error), 0),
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
