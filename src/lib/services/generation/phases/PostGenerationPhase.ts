/**
 * PostGenerationPhase - Handles post-generation tasks
 *
 * Responsibilities:
 * - Coordinate suggestions generation (for creative-writing mode)
 * - Coordinate action choices generation (for adventure mode)
 * - Handle translation for suggestions/action choices if enabled
 *
 * NOTE: Lore management runs after chapter creation (checkAutoSummarize),
 * not as part of the standard post-generation flow.
 */

import type {
  GenerationEvent,
  PhaseStartEvent,
  PhaseCompleteEvent,
  AbortedEvent,
  ErrorEvent,
} from '../types'
import type {
  StoryEntry,
  Entry,
  TranslationSettings,
  Character,
  Location,
  Item,
  StoryBeat,
} from '#lib/types/index.ts'
import type { Suggestion, ActionChoice } from '#lib/services/ai/sdk/schemas/index.ts'
import { TranslationService } from '#lib/services/ai/utils/TranslationService.ts'

/** Prompt context for macro expansion */
export interface PromptContext {
  mode: 'adventure' | 'creative-writing'
  pov: 'first' | 'second' | 'third'
  tense: 'past' | 'present'
  protagonistName: string
  genre?: string
  settingDescription?: string
  tone?: string
  themes?: string[]
  /** The story plays by dice rules, so choices may carry the roll they would call for. */
  rulesActive?: boolean
}

/** World state for action choices */
export interface PostWorldState {
  characters: Character[]
  locations: Location[]
  items: Item[]
  storyBeats: StoryBeat[]
}

/** Dependencies for post-generation phase */
import {
  NO_ACTIVITY,
  isAbortError,
  trackStep,
  type ActivityReporter,
} from '#lib/services/activity/index.ts'

export interface PostGenerationDependencies {
  generateSuggestions: (
    entries: StoryEntry[],
    activeThreads: StoryBeat[],
    lorebookEntries: Entry[] | undefined,
    latestNarrativeResponse: string | undefined,
    storyId: string | undefined,
    activityParentId?: string,
  ) => Promise<{ suggestions: Suggestion[]; failure?: string }>
  translateSuggestions: (
    suggestions: Suggestion[],
    targetLanguage: string,
    storyId: string | undefined,
    activityParentId?: string,
  ) => Promise<{ items: Suggestion[]; failure?: string }>
  generateActionChoices: (
    entries: StoryEntry[],
    worldState: PostWorldState,
    narrativeResponse: string,
    lorebookEntries: Entry[],
    promptContext: PromptContext,
    pov: 'first' | 'second' | 'third',
    storyId: string | undefined,
    activityParentId?: string,
  ) => Promise<{ choices: ActionChoice[]; failure?: string }>
  translateActionChoices: (
    choices: ActionChoice[],
    targetLanguage: string,
    storyId: string | undefined,
    activityParentId?: string,
  ) => Promise<{ items: ActionChoice[]; failure?: string }>
}

/** Input for the post-generation phase */
export interface PostGenerationInput {
  isCreativeMode: boolean
  disableSuggestions: boolean
  /** Story whose pack supplies the suggestion and action-choice templates. */
  storyId: string
  entries: StoryEntry[]
  activeThreads: StoryBeat[]
  lorebookEntries: Entry[]
  promptContext: PromptContext
  worldState: PostWorldState
  narrativeResponse: string
  pov: 'first' | 'second' | 'third'
  translationSettings: TranslationSettings
  abortSignal?: AbortSignal
  activity?: ActivityReporter
  /** Step this phase's own reporting nests under. */
  activityParentId?: string | null
}

/** Result from post-generation phase */
export interface PostGenerationResult {
  suggestions: Suggestion[] | null
  actionChoices: ActionChoice[] | null
  /** Suggestions are off in settings. */
  skippedReason?: 'disabled'
}

/**
 * PostGenerationPhase service
 * Coordinates suggestions and action choices generation.
 * Errors are non-fatal - generation continues even if suggestions fail.
 */
export class PostGenerationPhase {
  constructor(private deps: PostGenerationDependencies) {}

  async *execute(
    input: PostGenerationInput,
  ): AsyncGenerator<GenerationEvent, PostGenerationResult> {
    yield { type: 'phase_start', phase: 'post' } satisfies PhaseStartEvent

    const { isCreativeMode, disableSuggestions, abortSignal } = input

    if (abortSignal?.aborted) {
      yield { type: 'aborted', phase: 'post' } satisfies AbortedEvent
      return { suggestions: null, actionChoices: null }
    }

    const result: PostGenerationResult = disableSuggestions
      ? { suggestions: null, actionChoices: null, skippedReason: 'disabled' }
      : { suggestions: null, actionChoices: null }

    if (!disableSuggestions) {
      if (isCreativeMode) {
        try {
          result.suggestions = await this.generateSuggestions(input)
        } catch (error) {
          if (isAbortError(error)) {
            yield { type: 'aborted', phase: 'post' } satisfies AbortedEvent
            return { suggestions: null, actionChoices: null }
          }
          yield this.errorEvent(error)
        }
      } else {
        try {
          result.actionChoices = await this.generateActionChoices(input)
        } catch (error) {
          if (isAbortError(error)) {
            yield { type: 'aborted', phase: 'post' } satisfies AbortedEvent
            return { suggestions: null, actionChoices: null }
          }
          yield this.errorEvent(error)
        }
      }
    }

    yield { type: 'phase_complete', phase: 'post', result } satisfies PhaseCompleteEvent
    return result
  }

  private async generateSuggestions(input: PostGenerationInput): Promise<Suggestion[]> {
    const {
      storyId,
      entries,
      activeThreads,
      lorebookEntries,
      narrativeResponse,
      translationSettings,
    } = input
    const llm = { parentId: input.activityParentId, isLLM: true }
    const activity = input.activity ?? NO_ACTIVITY

    const { suggestions } = await trackStep(activity, 'Generating suggestions', llm, (stepId) =>
      this.deps.generateSuggestions(
        entries,
        activeThreads,
        lorebookEntries,
        narrativeResponse,
        storyId,
        stepId,
      ),
    )

    if (TranslationService.shouldTranslate(translationSettings)) {
      try {
        const translated = await trackStep(activity, 'Translating suggestions', llm, (stepId) =>
          this.deps.translateSuggestions(
            suggestions,
            translationSettings.targetLanguage,
            storyId,
            stepId,
          ),
        )
        return translated.items
      } catch (error) {
        if (isAbortError(error)) throw error
        return suggestions
      }
    }
    return suggestions
  }

  private async generateActionChoices(input: PostGenerationInput): Promise<ActionChoice[]> {
    const {
      storyId,
      entries,
      lorebookEntries,
      promptContext,
      worldState,
      narrativeResponse,
      pov,
      translationSettings,
    } = input
    const llm = { parentId: input.activityParentId, isLLM: true }
    const activity = input.activity ?? NO_ACTIVITY

    const { choices } = await trackStep(activity, 'Generating action choices', llm, (stepId) =>
      this.deps.generateActionChoices(
        entries,
        worldState,
        narrativeResponse,
        lorebookEntries,
        promptContext,
        pov,
        storyId,
        stepId,
      ),
    )

    if (TranslationService.shouldTranslate(translationSettings)) {
      try {
        const translated = await trackStep(activity, 'Translating action choices', llm, (stepId) =>
          this.deps.translateActionChoices(
            choices,
            translationSettings.targetLanguage,
            storyId,
            stepId,
          ),
        )
        return translated.items
      } catch (error) {
        if (isAbortError(error)) throw error
        return choices
      }
    }
    return choices
  }

  private errorEvent(error: unknown): ErrorEvent {
    return {
      type: 'error',
      phase: 'post',
      error: error instanceof Error ? error : new Error(String(error)),
      fatal: false,
    }
  }
}
