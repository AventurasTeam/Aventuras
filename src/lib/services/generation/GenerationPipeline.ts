/**
 * GenerationPipeline - Orchestrates narrative generation phases
 * Order: pre → (retrieval ‖ adjudication) → narrative → [(classification ‖ translation → image) ‖ background ‖ post]
 */

import { createLogger } from '#lib/log.ts'

const log = createLogger('GenerationPipeline')

import type { GenerationEvent, GenerationContext, ErrorEvent, RetrievalResult } from './types'
import type {
  ActionInputType,
  StoryEntry,
  TranslationSettings,
  Character,
  StoryBeat,
} from '#lib/types/index.ts'
import type { StoryMode, POV, Tense } from '#lib/types/index.ts'
import type { StyleReviewResult } from '#lib/services/ai/generation/StyleReviewerService.ts'
import type { ActivationTracker } from '#lib/services/ai/retrieval/EntryRetrievalService.ts'
import {
  PreGenerationPhase,
  RetrievalPhase,
  AdjudicationPhase,
  NarrativePhase,
  ClassificationPhase,
  TranslationPhase,
  ImagePhase,
  PostGenerationPhase,
  type RetrievalDependencies,
  type AdjudicationDependencies,
  type AdjudicationResult,
  type CheckHint,
  type RollMode,
  type NarrativeDependencies,
  type ClassificationDependencies,
  type TranslationDependencies,
  type ImageDependencies,
  type PostGenerationDependencies,
  type PreGenerationResult,
  type NarrativeResult,
  type ClassificationPhaseResult,
  type TranslationResult2,
  type ImageResult,
  type PostGenerationResult,
  type PromptContext,
  type ImageSettings,
} from './phases'
import {
  BackgroundImagePhase,
  type BackgroundImageDependencies,
  type BackgroundImageResult,
  type BackgroundImageSettings,
} from './phases/BackgroundImagePhase'
import { mergeGenerators } from '#lib/utils/async.ts'
import { NO_ACTIVITY, trackPhase, type ActivityReporter } from '#lib/services/activity/index.ts'
import { planCharacterResponse } from '#lib/services/ai/index.ts'
import type { CheckRecord, Rng, Ruleset } from '#lib/services/rules/index.ts'

export interface PipelineDependencies
  extends
    RetrievalDependencies,
    AdjudicationDependencies,
    NarrativeDependencies,
    BackgroundImageDependencies,
    ClassificationDependencies,
    TranslationDependencies,
    ImageDependencies,
    PostGenerationDependencies {}

export interface PipelineConfig {
  rawInput: string
  actionType: ActionInputType
  wasRawActionChoice: boolean
  memoryRetrievalEnabled: boolean
  storyMode: StoryMode
  pov: POV
  tense: Tense
  styleReview: StyleReviewResult | null
  activationTracker?: ActivationTracker
  translationSettings: TranslationSettings
  imageSettings: ImageSettings & BackgroundImageSettings
  promptContext: PromptContext
  disableSuggestions: boolean
  activeThreads: StoryBeat[]
  cachedRetrievalResult?: RetrievalResult | null
  /** Absent, or with a null ruleset, for a story that plays by no rules. */
  adjudication?: {
    ruleset: Ruleset | null
    mode: RollMode
    hint?: CheckHint | null
    rng: Rng
  }
}

export interface PipelineResult {
  preGeneration: PreGenerationResult | null
  adjudication: AdjudicationResult | null
  narrative: NarrativeResult | null
  background: BackgroundImageResult | null
  classification: ClassificationPhaseResult | null
  translation: TranslationResult2 | null
  image: ImageResult | null
  postGeneration: PostGenerationResult | null
  aborted: boolean
  fatalError: Error | null
}

/** How a phase that is switched on but cannot run for want of a profile is noted. */
const notConfigured = (profile: string) => (result: { skippedReason?: string }) =>
  result.skippedReason === 'not_configured' ? `no ${profile} profile` : null

/**
 * A phase switched off in settings, by its own account, is not reported at all. Inline images are
 * made as the narration streams, so the image phases count Inline Mode as off.
 */
const switchedOff = (result: unknown) => {
  const reason = (result as { skippedReason?: string } | null)?.skippedReason
  return reason === 'disabled' || reason === 'inline_mode'
}

async function* noAdjudication(): AsyncGenerator<GenerationEvent, AdjudicationResult | null> {
  return null
}

/** The narrator reads the action's check off its entry; this is the copy it is given this turn. */
function withCheck(
  entries: StoryEntry[],
  actionEntryId: string,
  check: CheckRecord | null | undefined,
): StoryEntry[] {
  if (!check) return entries
  return entries.map((e) =>
    e.id === actionEntryId ? { ...e, metadata: { ...e.metadata, check } } : e,
  )
}

export class GenerationPipeline {
  private prePhase = new PreGenerationPhase()
  private retrievalPhase = new RetrievalPhase()
  private adjudicationPhase: AdjudicationPhase
  private narrativePhase: NarrativePhase
  private backgroundPhase: BackgroundImagePhase
  private classificationPhase: ClassificationPhase
  private translationPhase: TranslationPhase
  private imagePhase: ImagePhase
  private postPhase: PostGenerationPhase

  /** Absent wherever reporting is not wired; see NO_ACTIVITY. */
  private get activity(): ActivityReporter {
    return this.deps.activity ?? NO_ACTIVITY
  }

  /**
   * Open the phase's step, then let the phase report inside it. The container is never marked
   * as an LLM step: most of these can skip without calling a model at all, so the marker
   * belongs on what the phase actually did.
   */
  private tracked<R>(
    label: string,
    build: (parentId: string) => AsyncGenerator<GenerationEvent, R>,
    offBy?: (result: R) => string | null,
  ): AsyncGenerator<GenerationEvent, R> {
    const id = this.activity.startStep(label)
    return trackPhase(this.activity, id, build(id), { offBy, hiddenBy: switchedOff })
  }

  constructor(private deps: PipelineDependencies) {
    this.adjudicationPhase = new AdjudicationPhase(deps)
    this.narrativePhase = new NarrativePhase(deps)
    this.backgroundPhase = new BackgroundImagePhase(deps)
    this.classificationPhase = new ClassificationPhase(deps)
    this.translationPhase = new TranslationPhase(deps)
    this.imagePhase = new ImagePhase(deps)
    this.postPhase = new PostGenerationPhase(deps)
  }

  private adjudicate(
    ctx: GenerationContext,
    cfg: PipelineConfig,
  ): AsyncGenerator<GenerationEvent, AdjudicationResult | null> {
    const rules = cfg.adjudication
    const actionEntry = ctx.allEntries.find((e) => e.id === ctx.userAction.entryId)
    if (!rules?.ruleset || !actionEntry) return noAdjudication()
    return this.tracked(
      'Adjudication',
      (parentId) =>
        this.adjudicationPhase.execute({
          activityParentId: parentId,
          storyId: ctx.story.id,
          storyMode: cfg.storyMode,
          ruleset: rules.ruleset,
          actionEntry,
          actionType: cfg.actionType,
          characters: ctx.worldState.characters,
          recentEntries: ctx.visibleEntries,
          mode: rules.mode,
          hint: rules.hint,
          rng: rules.rng,
          abortSignal: ctx.abortSignal,
        }),
      (result) => (result.skippedReason === 'no_sheet' ? 'the protagonist has no sheet' : null),
    )
  }

  async *execute(
    ctx: GenerationContext,
    cfg: PipelineConfig,
  ): AsyncGenerator<GenerationEvent, PipelineResult> {
    const r: PipelineResult = {
      preGeneration: null,
      adjudication: null,
      narrative: null,
      background: null,
      classification: null,
      translation: null,
      image: null,
      postGeneration: null,
      aborted: false,
      fatalError: null,
    }

    try {
      r.preGeneration = yield* this.prePhase.execute({
        context: ctx,
        rawInput: cfg.rawInput,
        actionType: cfg.actionType,
        wasRawActionChoice: cfg.wasRawActionChoice,
        activity: this.activity,
      })
      if (ctx.abortSignal?.aborted) return { ...r, aborted: true }

      const adjudication = this.adjudicate(ctx, cfg)
      let retrieval: RetrievalResult
      if (cfg.cachedRetrievalResult) {
        log('Using cached retrieval result (regenerate)')
        this.activity.recordStep('Retrieval', {
          status: 'skipped',
          detail: 'reused from last turn',
        })
        yield { type: 'phase_start', phase: 'retrieval' } as GenerationEvent
        retrieval = cfg.cachedRetrievalResult
        yield { type: 'phase_complete', phase: 'retrieval', result: retrieval } as GenerationEvent
        r.adjudication = yield* adjudication
      } else {
        const both = yield* mergeGenerators({
          retrieval: this.retrievalPhase.execute({
            context: ctx,
            dependencies: this.deps,
            memoryRetrievalEnabled: cfg.memoryRetrievalEnabled,
            activationTracker: cfg.activationTracker,
          }),
          adjudication,
        })
        retrieval = both.retrieval
        r.adjudication = both.adjudication
      }
      if (ctx.abortSignal?.aborted) return { ...r, aborted: true }

      r.narrative = yield* this.narrativePhase.execute({
        visibleEntries: withCheck(
          ctx.visibleEntries,
          ctx.userAction.entryId,
          r.adjudication?.record,
        ),
        worldState: ctx.worldState,
        story: ctx.story,
        retrievalResult: retrieval,
        styleReview: cfg.styleReview,
        abortSignal: ctx.abortSignal,
      })
      if (!r.narrative || ctx.abortSignal?.aborted) return { ...r, aborted: true }

      // Read once: the phases below take it inside closures, where the narrowing above
      // no longer reaches.
      const narrativeContent = r.narrative.content

      // All post-narrative phases run in parallel. Image needs classification
      // + translation results, so it chains after them via imagePipeline.
      // Background and postGeneration are fully independent.
      const allPhases = yield* mergeGenerators({
        // [Classification ‖ Translation] → Image (sequential dependency)
        imagePipeline: this.runImagePipeline(
          ctx,
          cfg,
          narrativeContent,
          r.preGeneration?.visualProseMode ?? false,
        ),
        // Independent phases
        background: this.tracked(
          'Background image',
          (parentId) =>
            this.backgroundPhase.execute({
              activityParentId: parentId,
              storyId: ctx.story.id,
              storyEntries: ctx.visibleEntries,
              imageSettings: cfg.imageSettings,
              abortSignal: ctx.abortSignal,
            }),
          notConfigured('background image'),
        ),
        postGeneration: this.tracked(
          cfg.storyMode === 'creative-writing' ? 'Suggestions' : 'Action choices',
          (parentId) =>
            this.postPhase.execute({
              activity: this.activity,
              activityParentId: parentId,
              isCreativeMode: cfg.storyMode === 'creative-writing',
              disableSuggestions: cfg.disableSuggestions,
              storyId: ctx.story.id,
              entries: ctx.visibleEntries,
              activeThreads: cfg.activeThreads,
              lorebookEntries: ctx.worldState.lorebookEntries,
              promptContext: cfg.promptContext,
              worldState: ctx.worldState,
              narrativeResponse: narrativeContent,
              pov: cfg.pov,
              translationSettings: cfg.translationSettings,
              abortSignal: ctx.abortSignal,
            }),
        ),
      })

      r.classification = allPhases.imagePipeline.classification
      r.translation = allPhases.imagePipeline.translation
      r.image = allPhases.imagePipeline.image
      r.background = allPhases.background
      r.postGeneration = allPhases.postGeneration
      if (ctx.abortSignal?.aborted) return { ...r, aborted: true }

      return r
    } catch (error) {
      r.fatalError = error instanceof Error ? error : new Error(String(error))
      yield { type: 'error', phase: 'pre', error: r.fatalError, fatal: true } satisfies ErrorEvent
      return r
    }
  }

  /**
   * Runs classification and translation in parallel, then image once both complete.
   * This way image starts as soon as its dependencies are ready, without waiting
   * for unrelated phases like postGeneration or background.
   */
  private async *runImagePipeline(
    ctx: GenerationContext,
    cfg: PipelineConfig,
    narrativeContent: string,
    isVisualProse: boolean,
  ): AsyncGenerator<
    GenerationEvent,
    {
      classification: ClassificationPhaseResult | null
      translation: TranslationResult2
      image: ImageResult
    }
  > {
    const imageDeps = yield* mergeGenerators({
      classification: this.tracked('Classification', (parentId) =>
        this.classificationPhase.execute({
          activity: this.activity,
          activityParentId: parentId,
          narrativeContent,
          narrativeEntryId: ctx.userAction.entryId,
          userActionContent: ctx.userAction.content,
          worldState: ctx.worldState,
          story: ctx.story,
          visibleEntries: ctx.visibleEntries,
          abortSignal: ctx.abortSignal,
        }),
      ),
      translation: this.tracked('Translation', (parentId) =>
        this.translationPhase.execute({
          activity: this.activity,
          activityParentId: parentId,
          storyId: ctx.story.id,
          narrativeContent,
          narrativeEntryId: ctx.userAction.entryId,
          isVisualProse,
          translationSettings: cfg.translationSettings,
          abortSignal: ctx.abortSignal,
        }),
      ),
    })

    if (ctx.abortSignal?.aborted) {
      return {
        classification: imageDeps.classification,
        translation: imageDeps.translation,
        image: { started: false, skippedReason: 'aborted' },
      }
    }

    const imageInput = this.buildImageInput(
      ctx,
      cfg,
      narrativeContent,
      imageDeps.classification,
      imageDeps.translation,
    )
    const image = yield* this.tracked(
      'Images',
      (parentId) =>
        this.imagePhase.execute({
          ...imageInput,
          activity: this.activity,
          activityParentId: parentId,
        }),
      notConfigured('image'),
    )

    return {
      classification: imageDeps.classification,
      translation: imageDeps.translation,
      image,
    }
  }

  private buildImageInput(
    ctx: GenerationContext,
    cfg: PipelineConfig,
    narrativeContent: string,
    classification: ClassificationPhaseResult | null,
    translation: TranslationResult2,
  ) {
    const presentCharacters = presentInScene(
      ctx.worldState.characters,
      classification?.classificationResult,
    )
    return {
      storyId: ctx.story.id,
      entryId: ctx.narrationEntryId || ctx.userAction.entryId,
      narrativeContent,
      userAction: ctx.userAction.content,
      presentCharacters,
      currentLocation: ctx.worldState.currentLocation?.name,
      translatedNarrative: translation?.translatedContent ?? undefined,
      translationLanguage: translation?.targetLanguage ?? undefined,
      imageSettings: cfg.imageSettings,
      abortSignal: ctx.abortSignal,
    }
  }
}

/**
 * The characters the classification placed in the scene, as it leaves them, out of the cast from
 * before it was applied. Resolved by the same plan the store applies, so a character renamed
 * this turn is found under either name and comes back under its new one.
 *
 * The protagonist is added rather than looked for. They are in every scene by definition, so
 * whether the classifier remembered to name them says nothing — and leaving them out costs the
 * image prompt its `isProtagonist` reference.
 */
export function presentInScene(
  characters: readonly Character[],
  result: ClassificationPhaseResult['classificationResult'] | undefined,
): Character[] {
  const plan = planCharacterResponse(
    characters,
    {
      updates: result?.entryUpdates?.characterUpdates ?? [],
      newCharacters: result?.entryUpdates?.newCharacters ?? [],
      presentNames: result?.scene?.presentCharacterNames ?? [],
    },
    result?._shownCharacters,
  )
  const changes = new Map(plan.updates.map((u) => [u.character.id, u.changes]))
  return characters
    .filter((c) => c.relationship === 'self' || plan.presentIds.includes(c.id))
    .map((c) => ({ ...c, ...changes.get(c.id) }))
}
