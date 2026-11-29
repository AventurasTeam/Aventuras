<script lang="ts">
  import { tick } from 'svelte'
  import { ui, type RetrievalCacheKey } from '#lib/stores/ui.svelte.ts'
  import { activity } from '#lib/stores/activity.svelte.ts'
  import { chapterCards } from '#lib/stores/chapterCards.svelte.ts'
  import {
    describeActivityError,
    trackStep,
    turnOutcome,
    type TurnEnding,
  } from '#lib/services/activity/index.ts'
  import { toRetrievalSnapshot } from '#lib/services/ai/retrieval/index.ts'
  import { buildTimelineFillBlock } from '#lib/services/ai/generation/index.ts'
  import { joinPromptBlocks } from '#lib/utils/promptBlocks.ts'
  import { countTokens } from '#lib/services/tokenizer.ts'
  import { story } from '#lib/stores/story.svelte.ts'
  import { characterStatsLookup, cryptoRng } from '#lib/services/rules/index.ts'
  import type { CheckHint, RollMode } from '#lib/services/generation/index.ts'
  import type { ReplayOptions } from '#lib/stores/ui.svelte.ts'
  import type { ActionChoice } from '#lib/services/ai/index.ts'
  import type { RevertKeep } from '#lib/services/stateTracking/index.ts'
  import { settings } from '#lib/stores/settings.svelte.ts'
  import type { EntryMetadata, Story } from '#lib/types/index.ts'
  import { aiService } from '#lib/services/ai/index.ts'
  import { database } from '#lib/services/database.ts'
  import { SimpleActivationTracker } from '#lib/services/ai/retrieval/EntryRetrievalService.ts'
  import { TranslationService } from '#lib/services/ai/utils/TranslationService.ts'
  import {
    Send,
    Wand2,
    MessageSquare,
    Brain,
    Sparkles,
    PenLine,
    Square,
    Dices,
    Ban,
  } from '@lucide/svelte'
  import Suggestions from './Suggestions.svelte'
  import GrammarCheck from './GrammarCheck.svelte'
  import {
    emitUserInput,
    emitNarrativeResponse,
    emitSuggestionsReady,
    emitTTSQueued,
    eventBus,
    type ResponseStreamingEvent,
    type ClassificationCompleteEvent,
  } from '#lib/services/events.ts'
  import { isSendKey, sendKeyHint as hintFor, sendKeyPlatform } from '#lib/utils/sendKey.ts'
  import { isIos } from '#lib/utils/platform.ts'
  import {
    afterBackgroundKeepAlive,
    holdBackgroundKeepAlive,
    retainBackgroundKeepAlive,
    setKeepAliveStage,
    supportsBackgroundGeneration,
  } from '#lib/utils/backgroundKeepAlive.ts'
  import {
    findPrecedingUserAction,
    GENERATION_ERROR_SOURCE,
    trailingAction,
  } from '#lib/utils/storyEntries.ts'
  import { errMessage } from '#lib/utils/error.ts'
  import { cn } from '#lib/utils/cn.ts'
  import {
    GenerationPipeline,
    retryService,
    BackgroundTaskCoordinator,
    WorldStateTranslationService,
    handleEvent,
    SuggestionsRefreshService,
    buildLoreManagementCallbacks,
    buildLoreManagementUICallbacks,
    type PipelineDependencies,
    type PipelineConfig,
    type GenerationContext,
    type RetrievalResult,
    type BackgroundTaskDependencies,
    type WrittenCharacter,
    type BackgroundTaskInput,
    type PipelineUICallbacks,
    type PipelineEventState,
  } from '#lib/services/generation/index.ts'
  import { InlineImageTracker } from '#lib/services/ai/image/index.ts'
  import { sameBranchScope, type BranchScope } from '#lib/utils/branchScope.ts'
  import type { GenerationLease } from '#lib/utils/generationLease.ts'
  import { storyImageMode } from '#lib/utils/image.ts'

  function log(...args: any[]) {
    console.log('[ActionInput]', ...args)
  }

  // ============================================================================
  // Translation Helper
  // ============================================================================

  /** What the input translation cost, for the turn record. See `InputTranslationTiming`. */
  type InputTranslationTiming = { startedAt: number; durationMs: number; error?: string }

  async function translateUserInput(
    content: string,
    translationSettings: typeof settings.translationSettings,
  ): Promise<{
    promptContent: string
    originalInput: string | undefined
    timing?: InputTranslationTiming
  }> {
    if (!TranslationService.shouldTranslateInput(translationSettings)) {
      return { promptContent: content, originalInput: undefined }
    }

    // Measured here because this runs before the generation path opens the turn record, and
    // it is a model call on the same critical path as everything the record does cover.
    const startedAt = Date.now()
    const timing = (error?: string): InputTranslationTiming => ({
      startedAt,
      durationMs: Date.now() - startedAt,
      error,
    })

    try {
      log('Translating user input', {
        sourceLanguage: translationSettings.sourceLanguage,
      })
      const result = await aiService.translateInput(
        content,
        translationSettings.sourceLanguage,
        story.currentStory?.id,
      )
      log('Input translated', {
        originalLength: content.length,
        translatedLength: result.translatedContent.length,
      })
      return {
        promptContent: result.translatedContent,
        originalInput: content,
        timing: timing(result.failure),
      }
    } catch (error) {
      log('Input translation failed (non-fatal), using original', error)
      return {
        promptContent: content,
        originalInput: undefined,
        timing: timing(describeActivityError(error)),
      }
    }
  }

  // ============================================================================
  // UI State
  // ============================================================================

  let inputValue = $state('')
  let actionType = $state<'do' | 'say' | 'think' | 'story' | 'free'>('do')
  let isRawActionChoice = $state(false)
  // The choice the input came from; its check applies only while the text is still the choice's.
  let chosenAction = $state<ActionChoice | null>(null)
  let rollMode = $state<RollMode>('auto')
  const NEXT_ROLL_MODE = { auto: 'roll', roll: 'skip', skip: 'auto' } as const satisfies Record<
    RollMode,
    RollMode
  >
  const ROLL_MODE_TITLES = {
    auto: 'Dice: the referee decides whether this needs a roll',
    roll: 'Dice: roll for this action',
    skip: 'Dice: no roll for this action',
  } as const satisfies Record<RollMode, string>
  let stopRequested = false
  let activeAbortController: AbortController | null = null
  // Set once the narration is complete: what follows does not honour the abort, and a Stop
  // past this point would leave a saved narration without its world update.
  let stopUnavailable = $state(false)
  let textareaRef: HTMLTextAreaElement | null = $state(null)

  // ============================================================================
  // Derived State
  // ============================================================================

  const isCreativeMode = $derived(story.storyMode === 'creative-writing')

  const sendKeyHint = hintFor(sendKeyPlatform())

  // Block generation when any service is missing a model or has an invalid profile
  const blockGeneration = $derived(settings.hasGenerationConfigIssues)

  // A second action would bury the first: nothing answers an action once another follows it.
  const awaitingAnswer = $derived(!!trailingAction(story.entries))
  const SEND_WAITS =
    'Generate a response to the action above, or delete it, before sending another.'

  // ============================================================================
  // Action Type Configuration
  // ============================================================================

  type ActionType = 'do' | 'say' | 'think' | 'story' | 'free'

  const actionIcons = {
    do: Wand2,
    say: MessageSquare,
    think: Brain,
    story: Sparkles,
    free: PenLine,
  }
  const actionLabels: Record<ActionType, string> = {
    do: 'Do',
    say: 'Say',
    think: 'Think',
    story: 'Story',
    free: 'Free',
  }
  const actionBorderColors: Record<ActionType, string> = {
    do: 'border-l-emerald-500',
    say: 'border-l-blue-500',
    think: 'border-l-purple-500',
    story: 'border-l-amber-500',
    free: 'border-l-surface-600',
  }
  const actionActiveStyles: Record<ActionType, string> = {
    do: 'bg-emerald-500/15 text-emerald-400',
    say: 'bg-blue-500/15 text-blue-400',
    think: 'bg-purple-500/15 text-purple-400',
    story: 'bg-amber-500/15 text-amber-400',
    free: 'bg-surface-600/30 text-surface-300',
  }
  const actionButtonStyles: Record<ActionType, string> = {
    do: 'text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10',
    say: 'text-blue-400 hover:text-blue-300 hover:bg-blue-500/10',
    think: 'text-purple-400 hover:text-purple-300 hover:bg-purple-500/10',
    story: 'text-amber-400 hover:text-amber-300 hover:bg-amber-500/10',
    free: 'text-surface-400 hover:text-surface-200 hover:bg-surface-500/10',
  }
  const actionTypes: ActionType[] = ['do', 'say', 'think', 'story', 'free']

  // POV-based prefixes/suffixes
  const protagonistName = $derived.by(
    () => story.characters.find((c) => c.relationship === 'self')?.name ?? 'The protagonist',
  )
  const pov = $derived(story.pov)

  const actionPrefixes = $derived.by(() => {
    switch (pov) {
      case 'third':
        return {
          do: `${protagonistName} `,
          say: `${protagonistName} says, "`,
          think: `${protagonistName} thinks, "`,
          story: '',
          free: '',
        }
      default:
        return {
          do: 'I ',
          say: 'I say, "',
          think: 'I think to myself, "',
          story: '',
          free: '',
        }
    }
  })
  const actionSuffixes = { do: '', say: '"', think: '"', story: '', free: '' }

  // ============================================================================
  // Effects
  // ============================================================================

  $effect(() => {
    ui.setRetryCallback(handleRetry)
    return () => ui.setRetryCallback(null)
  })

  $effect(() => {
    ui.setRetryLastMessageCallback(handleRetryLastMessage)
    return () => ui.setRetryLastMessageCallback(null)
  })

  $effect(() => {
    ui.setRegenerateNarrationCallback(handleRegenerateNarration)
    return () => ui.setRegenerateNarrationCallback(null)
  })

  $effect(() => {
    ui.setGenerateFromActionCallback(handleGenerateFromAction)
    return () => ui.setGenerateFromActionCallback(null)
  })

  $effect(() => {
    const pendingAction = ui.pendingActionChoice
    if (pendingAction && !ui.isGenerating) {
      inputValue = pendingAction.text
      isRawActionChoice = true
      chosenAction = pendingAction
      ui.clearPendingActionChoice()
    }
  })

  // Auto-regenerate suggestions/actions after time-travel delete when no saved actions found
  $effect(() => {
    if (ui.suggestionsRegenerationNeeded && !ui.isGenerating && story.entries.length > 0) {
      ui.suggestionsRegenerationNeeded = false
      regenerateActionsAfterDelete()
    }
  })

  // ============================================================================
  // Builder Functions
  // ============================================================================

  /**
   * `scope` is the turn's, captured by the caller, not `story.currentStory` read live:
   * these run across the whole generation, and a story switch mid-turn would otherwise
   * point the rest of it at another story's pack.
   */
  function buildPipelineDependencies(scope: BranchScope): PipelineDependencies {
    return {
      activity,
      shouldUseAgenticRetrieval: () =>
        aiService.shouldUseAgenticRetrieval(settings.systemServicesSettings.timelineFill),
      runAgenticRetrieval: (options) =>
        aiService.runAgenticRetrieval({
          ...options,
          storyId: scope.storyId,
          getChapterEntries: story.getChapterEntries.bind(story),
          getUnchapterizedEntries: story.getUnchapterizedEntries.bind(story),
        }),
      // The chapter-read budget is derived from this story's own chapterization threshold, so
      // it is bound here with the rest of the store rather than read from settings: a chapter
      // is about `tokenThreshold` tokens by construction. See `story.chapterReadBudget`.
      runTimelineFill: (visibleEntries, chapters, alreadyInContext, activityParentId) =>
        aiService.runTimelineFill(
          scope.storyId,
          visibleEntries,
          chapters,
          story.getChapterEntries.bind(story),
          alreadyInContext,
          story.chapterReadBudget,
          activityParentId,
        ),
      answerChapterQuestion: (chapterNumber, question, chapters) =>
        aiService.answerChapterQuestion(
          scope.storyId,
          chapterNumber,
          question,
          chapters,
          story.getChapterEntries.bind(story),
          story.chapterReadBudget,
        ),
      buildWorldStateContext: (worldState, userInput, recentEntries, options) =>
        aiService.buildWorldStateContext(worldState, userInput, recentEntries, undefined, {
          ...options,
          characterStats: characterStatsLookup(story.ruleset, worldState.characters),
        }),
      getRelevantLorebookEntries: aiService.getRelevantLorebookEntries.bind(aiService),
      streamNarrative: aiService.streamNarrative.bind(aiService),
      classifyResponse: aiService.classifyResponse.bind(aiService),
      translateNarration: aiService.translateNarration.bind(aiService),
      generateImagesForNarrative: (ctx) =>
        aiService.generateImagesForNarrative({
          ...ctx,
          branchId: scope.branchId,
          getCharacters: () => story.characters,
          imageSettings: settings.systemServicesSettings.imageGeneration,
          getImageProfile: (id) => settings.getImageProfile(id),
          onPortraitGenerated: (character, portrait) =>
            story.saveGeneratedPortrait(scope, character, portrait),
        }),
      isImageGenerationEnabled: (storySettings, type) =>
        aiService.isImageGenerationEnabled(storySettings, type),
      generateSuggestions: aiService.generateSuggestions.bind(aiService),
      translateSuggestions: aiService.translateSuggestions.bind(aiService),
      generateActionChoices: aiService.generateActionChoices.bind(aiService),
      adjudicateAction: aiService.adjudicateAction.bind(aiService),
      saveActionCheck: (entryId, check, declined) => story.setActionCheck(entryId, check, declined),
      translateActionChoices: aiService.translateActionChoices.bind(aiService),
      analyzeBackgroundChangeAndGenerateImage: (storyId, visibleEntries, activityParentId) =>
        aiService.analyzeBackgroundChangeAndGenerateImage(
          storyId,
          visibleEntries,
          story.updateCurrentBackgroundImage.bind(story),
          activityParentId,
        ),
    }
  }

  function buildBackgroundTaskDependencies(storyId: string): BackgroundTaskDependencies {
    return {
      chapterService: {
        analyzeForChapter: aiService.analyzeForChapter.bind(aiService),
        summarizeChapter: aiService.summarizeChapter.bind(aiService),
        addChapter: story.addChapter.bind(story),
      },
      loreManagement: {
        runLoreManagement: aiService.runLoreManagement.bind(aiService),
      },
      styleReview: {
        analyzeStyle: (entries, mode, pov, tense, recentEntriesCount, activityParentId) =>
          aiService.analyzeStyle(
            storyId,
            entries,
            mode,
            pov,
            tense,
            recentEntriesCount,
            activityParentId,
          ),
      },
    }
  }

  function buildBackgroundTaskInput(
    currentStory: Story,
    countStyleReview: boolean,
    styleReviewSource: string,
  ): BackgroundTaskInput {
    const storyId = currentStory.id
    const branchId = currentStory.currentBranchId ?? null
    const mode = currentStory.mode ?? 'adventure'

    return {
      styleReview: {
        storyId,
        entries: story.entries,
        mode,
        pov: story.pov,
        tense: story.tense,
        enabled: settings.systemServicesSettings.styleReviewer.enabled,
        triggerInterval: settings.systemServicesSettings.styleReviewer.triggerInterval,
        recentEntriesCount: settings.systemServicesSettings.styleReviewer.recentEntriesCount,
        currentCounter: ui.messagesSinceLastStyleReview,
        shouldIncrement: countStyleReview,
        source: styleReviewSource,
      },
      styleReviewCallbacks: {
        incrementCounter: ui.incrementStyleReviewCounter.bind(ui),
        setLoading: ui.setStyleReviewLoading.bind(ui),
        setResult: ui.setStyleReview.bind(ui),
      },
      chapterCheck: {
        storyId,
        currentBranchId: branchId,
        entries: story.entries,
        lastChapterEndIndex: story.lastChapterEndIndex,
        tokensSinceLastChapter: story.tokensSinceLastChapter,
        tokensOutsideBuffer: story.tokensOutsideBuffer,
        messagesSinceLastChapter: story.messagesSinceLastChapter,
        memoryConfig: story.memoryConfig,
        currentBranchChapters: story.currentBranchChapters,
        mode,
        pov: story.pov,
        tense: story.tense,
      },
      // A thunk: read when the session starts, after the classifier and the chapter check
      // have run. See BackgroundTaskInput.loreSession. The scope is the turn's, matching the
      // callbacks below, so a story switch refuses the session instead of misdirecting it.
      loreSession: () => {
        const open = story.currentScope
        if (!open || !sameBranchScope(open, { storyId, branchId })) {
          throw new Error('The story or branch this chapter belongs to is no longer open')
        }
        return {
          storyId,
          currentBranchId: branchId,
          lorebookEntries: story.lorebookEntries,
          chapters: story.currentBranchChapters,
          recentEntries: story.getUnchapterizedEntries(),
          mode,
          pov: story.pov,
          tense: story.tense,
          tokenThreshold: story.memoryConfig.tokenThreshold,
          chapterBuffer: story.memoryConfig.chapterBuffer,
        }
      },
      // Built once the narration is in, so the session's changes attach to this turn.
      loreCallbacks: buildLoreManagementCallbacks(
        { storyId, branchId },
        // The chapter is cut after this is built; its lore lands on the chapter's last entry.
        () => ({ origin: 'chapter', entryId: story.latestChapterEndEntryId() }),
      ),
      loreUICallbacks: buildLoreManagementUICallbacks(),
    }
  }

  // ============================================================================
  // Core Generation
  // ============================================================================

  /**
   * Send an OS notification when generation completes/fails while the app is backgrounded.
   * Only called on Android when the generationNotifications experimental feature is enabled.
   * Both body and largeBody are set so Android BigTextStyle keeps preview text
   * visible in collapsed, expanded, and grouped notification states.
   */
  async function sendGenerationNotification(responseText: string, success: boolean) {
    try {
      const { sendNotification, isPermissionGranted } =
        await import('@tauri-apps/plugin-notification')
      const permitted = await isPermissionGranted()
      if (!permitted) return

      if (success) {
        const previewText =
          settings.experimentalFeatures.notificationPreview && responseText.length > 0
            ? responseText.slice(0, 120).replace(/[<>]/g, '') +
              (responseText.length > 120 ? '…' : '')
            : 'Tap to return to your story.'
        sendNotification({
          title: 'Story generation complete',
          body: previewText,
          largeBody: previewText,
        })
      } else {
        sendNotification({
          title: 'Story generation failed',
          body: 'Tap to return and retry.',
          largeBody: 'Tap to return and retry.',
        })
      }
    } catch (e) {
      console.warn('[ActionInput] Failed to send notification:', e)
    }
  }

  /** Run once the app is in front, so a toast raised in the background is seen. */
  function whenVisible(run: () => void) {
    if (!document.hidden) return run()
    const onChange = () => {
      if (document.hidden) return
      document.removeEventListener('visibilitychange', onChange)
      run()
    }
    document.addEventListener('visibilitychange', onChange)
  }

  /** Send a failure notification if the user was backgrounded during this generation. */
  async function notifyFailureIfBackgrounded(keepAliveEnded = false) {
    // After the OS ended the keep-alive, the native side has already posted its own notice.
    if (
      !keepAliveEnded &&
      ui.wasBackgroundedDuringGeneration &&
      ui.isAppBackgrounded &&
      settings.experimentalFeatures.generationNotifications
    ) {
      await sendGenerationNotification('', false)
    }
  }

  /**
   * The key a retrieval result would be stored under right now.
   *
   * Call it once the entries are in the state generation will run from, which always means
   * *after* the user action row exists: the write site captures `story.entries.length`
   * inside `generateResponse`, by which point `addEntry` (fresh turn) or the restore
   * (retry, regenerate) has already put it there. Called any earlier it computes a position
   * one lower than the stored key and can never match.
   */
  /** Only right once the story is where retrieval ran: the key carries the position. */
  function cachedRetrievalFor(actionContent: string): RetrievalResult | null {
    const key = retrievalKeyFor(actionContent)
    return key ? ui.retrievalResultFor(key) : null
  }

  function retrievalKeyFor(actionContent: string): RetrievalCacheKey | null {
    const current = story.currentStory
    if (!current) return null
    return {
      storyId: current.id,
      branchId: current.currentBranchId ?? null,
      position: story.entries.length,
      actionContent,
    }
  }

  /**
   * Run a generation under its own lease.
   *
   * Acquiring is the first thing a handler does, before it touches anything: a refusal then
   * has nothing to undo, and every side effect written above the acquire would otherwise
   * inherit an obligation to reverse itself that nothing enforces.
   *
   * `generateResponse` takes the lease as a required parameter, so a handler cannot skip
   * acquiring one. This is the other half — releasing — which a handler copied from another
   * can lose without the compiler noticing.
   */
  async function withGenerationLease(run: (lease: GenerationLease) => Promise<void>) {
    let lease: GenerationLease
    try {
      lease = story.acquireGenerationLease()
    } catch (error) {
      ui.showToast(errMessage(error), 'error')
      return
    }
    try {
      await run(lease)
    } finally {
      lease.finish()
    }
  }

  async function generateResponse(
    lease: GenerationLease,
    userActionEntryId: string,
    userActionContent: string,
    options?: {
      countStyleReview?: boolean
      styleReviewSource?: string
      cachedRetrievalResult?: RetrievalResult | null
      inputTranslation?: InputTranslationTiming
      /** The player's say over a fresh action's roll; replays reuse what is stored. */
      rollMode?: RollMode
      checkHint?: CheckHint | null
    },
  ) {
    const countStyleReview = options?.countStyleReview ?? true
    const styleReviewSource =
      options?.styleReviewSource ?? (countStyleReview ? 'new' : 'regenerate')

    if (!story.currentStory) return

    stopRequested = false
    stopUnavailable = false
    activeAbortController = new AbortController()

    const visualProseMode = story.currentStory.settings?.visualProseMode ?? false
    const imageMode = storyImageMode(story.currentStory.settings)
    const inlineImageMode = imageMode === 'inline'
    const streamingEntryId = crypto.randomUUID()
    const narrationEntryId = crypto.randomUUID()

    // Snapshot the narrative generation config so we can record which model/profile/effort
    // produced this response. Captured at start to reflect the settings used for the request.
    const narrativeProfile = settings.getMainNarrativeProfile()
    const generationStartedAt = Date.now()
    const generationMeta: EntryMetadata = {
      model: settings.apiSettings.defaultModel,
      profileId: narrativeProfile?.id,
      profileName: narrativeProfile?.name,
      reasoningEffort: settings.apiSettings.reasoningEffort ?? 'none',
      temperature: settings.apiSettings.temperature,
    }

    ui.setGenerating(true)
    ui.clearGenerationError()
    ui.clearActionChoices(story.currentStory.id)
    ui.startStreaming(visualProseMode, streamingEntryId)
    ui.setStreamingNarrationEntry(narrationEntryId)
    // Show where the narration appears, whatever the auto-scroll setting.
    ui.resetScrollBreak()
    ui.requestStoryEndScroll()

    const currentStoryRef = story.currentStory
    // The branch this generation is bound to. Read from the lease, not the live store: the
    // store's value is what the lease exists to stop moving.
    const leasedBranchId = lease.branchId

    let inlineImageTracker: InlineImageTracker | null = null
    if (inlineImageMode) {
      inlineImageTracker = new InlineImageTracker(
        currentStoryRef.id,
        narrationEntryId,
        () => story.characters,
      )
    }

    // Keeps the process alive when backgrounded: a foreground service on Android, a continued
    // processing task on iOS. The OS may end the iOS allowance early; see the expiry callback below.
    const useBackgroundService =
      supportsBackgroundGeneration() && settings.experimentalFeatures.backgroundGeneration
    // Set when the OS ends the keep-alive (the Dynamic Island's Stop, or a system cutoff). The
    // native side has already posted the "interrupted" notice, so no completion notice follows.
    let keepAliveEnded = false
    // A cutoff after the narration keeps it; this says whether its world update ran.
    let worldUpdated = false
    // Before the hold's await, which an app switch can land in.
    ui.resetBackgroundedFlag()
    // What the turn ran into, for the outcome its record closes with.
    const ending: Omit<TurnEnding, 'stopRequested'> = {}
    const releaseKeepAlive = useBackgroundService
      ? await holdBackgroundKeepAlive(() => {
          keepAliveEnded = true
          // Before the narration is complete, end the turn like the in-app Stop; from then on,
          // its save included, only the later phases are cut short.
          activeAbortController?.abort()
          if (!stopUnavailable) handleStopGeneration()
        }, settings.experimentalFeatures.generationNotifications)
      : () => {}
    let turnRecordId = ''
    // Set once the background work is handed off: the record then ends when that work does.
    let turnEndsLater = false

    try {
      // Inside the try: only its `finally` closes the turn, and a throw before that point
      // would leave a record nothing can close.
      const inputTranslation = options?.inputTranslation
      turnRecordId = activity.startTurn(narrationEntryId, inputTranslation?.startedAt)
      if (inputTranslation) {
        activity.recordStep('Translating input', {
          isLLM: true,
          startedAt: inputTranslation.startedAt,
          durationMs: inputTranslation.durationMs,
          status: inputTranslation.error ? 'failed' : 'done',
          error: inputTranslation.error,
        })
      }

      const worldState = story.worldStateSnapshot

      const storyPosition = story.entries.length
      const activationTracker = ui.getActivationTracker(storyPosition) as SimpleActivationTracker
      const protagonist = story.characters.find((c) => c.relationship === 'self')

      const ctx: GenerationContext = {
        story: currentStoryRef,
        visibleEntries: story.visibleEntries,
        allEntries: story.entries,
        worldState,
        userAction: {
          entryId: userActionEntryId,
          content: userActionContent,
          rawInput: userActionContent,
        },
        narrationEntryId,
        abortSignal: activeAbortController.signal,
      }

      const cfg: PipelineConfig = {
        rawInput: userActionContent,
        actionType,
        wasRawActionChoice: false,
        memoryRetrievalEnabled: settings.systemServicesSettings.timelineFill?.enabled ?? true,
        storyMode: currentStoryRef.mode ?? 'adventure',
        pov: story.pov,
        tense: story.tense,
        // Gated on the setting, not just on the scheduler: `lastStyleReview` is persisted
        // and restored on load, so a review produced before the feature was switched off
        // would otherwise keep reaching the narrator prompt forever.
        styleReview: settings.systemServicesSettings.styleReviewer.enabled
          ? ui.lastStyleReview
          : null,
        activationTracker,
        translationSettings: settings.translationSettings,
        imageSettings: {
          imageGenerationMode: imageMode,
          backgroundImagesEnabled: currentStoryRef.settings?.backgroundImagesEnabled ?? false,
          referenceMode: currentStoryRef.settings?.referenceMode ?? false,
        },
        promptContext: {
          mode: story.storyMode,
          pov: story.pov,
          tense: story.tense,
          protagonistName: protagonist?.name || 'the protagonist',
          genre: currentStoryRef.genre ?? undefined,
          settingDescription: currentStoryRef.description ?? undefined,
          tone: currentStoryRef.settings?.tone ?? undefined,
          themes: currentStoryRef.settings?.themes ?? undefined,
          rulesActive: !!story.ruleset,
        },
        disableSuggestions: settings.uiSettings.disableSuggestions,
        activeThreads: story.pendingQuests,
        cachedRetrievalResult: options?.cachedRetrievalResult ?? null,
        adjudication: {
          ruleset: story.ruleset,
          mode: options?.rollMode ?? 'auto',
          hint: options?.checkHint ?? null,
          rng: cryptoRng,
        },
      }

      const deps = buildPipelineDependencies(lease)
      const pipeline = new GenerationPipeline(deps)

      let fullResponse = ''
      let fullReasoning = ''
      let narrationEntry: Awaited<ReturnType<typeof story.addEntry>> | null = null

      const eventState: PipelineEventState = {
        fullResponse: () => fullResponse,
        fullReasoning: () => fullReasoning,
        streamingEntryId,
        visualProseMode,
        isCreativeMode,
        storyId: currentStoryRef.id,
        activeParallelPhases: new Set(),
      }

      const persistSuggestedActions = (actions: unknown[], type: 'suggestions' | 'choices') => {
        if (narrationEntry && actions.length > 0) {
          database
            .updateStoryEntry(narrationEntry.id, {
              suggestedActions: JSON.stringify(actions),
            })
            .catch((err) =>
              console.warn(`[ActionInput] Failed to save suggested ${type} to entry:`, err),
            )
        }
      }

      const eventCallbacks: PipelineUICallbacks = {
        startStreaming: ui.startStreaming.bind(ui),
        appendStreamContent: ui.appendStreamContent.bind(ui),
        appendReasoningContent: ui.appendReasoningContent.bind(ui),
        setGenerationStatus: ui.setGenerationStatus.bind(ui),
        setSuggestionsLoading: ui.setSuggestionsLoading.bind(ui),
        setActionChoicesLoading: ui.setActionChoicesLoading.bind(ui),
        setSuggestions: (suggestions, storyId) => {
          ui.setSuggestions(suggestions, storyId)
          persistSuggestedActions(suggestions, 'suggestions')
        },
        setActionChoices: (choices, storyId) => {
          ui.setActionChoices(choices, storyId)
          persistSuggestedActions(choices, 'choices')
        },
        emitResponseStreaming: (chunk, accumulated) => {
          eventBus.emit<ResponseStreamingEvent>({
            type: 'ResponseStreaming',
            chunk,
            accumulated,
          })
        },
        emitSuggestionsReady: (suggestions) => {
          emitSuggestionsReady(suggestions)
        },
      }

      for await (const event of pipeline.execute(ctx, cfg)) {
        if (stopRequested) break

        if (event.type === 'phase_start' && event.phase === 'narrative')
          setKeepAliveStage('writing')
        handleEvent(event, eventState, eventCallbacks)

        if (event.type === 'phase_complete' && event.phase === 'retrieval') {
          const retrievalResult = event.result as RetrievalResult | undefined
          ui.setLastLorebookRetrieval(
            retrievalResult?.lorebookRetrievalResult ?? null,
            retrievalResult?.worldStateRetrievalResult ?? null,
            // Whichever memory mode ran: agentic fills `chapterContext`, static the Q&A.
            joinPromptBlocks(
              retrievalResult?.chapterContext ?? null,
              buildTimelineFillBlock(retrievalResult?.timelineFillResult),
            ) || null,
          )
          // Kept for the narration entry below: the in-memory copy dies with the session.
          generationMeta.retrievalSnapshot =
            toRetrievalSnapshot(
              retrievalResult?.lorebookRetrievalResult,
              retrievalResult?.worldStateRetrievalResult,
              countTokens,
            ) ?? undefined
          ui.setLastRetrievalResult(retrievalResult ?? null, {
            storyId: currentStoryRef.id,
            branchId: leasedBranchId,
            position: storyPosition,
            actionContent: userActionContent,
          })
        }

        if (event.type === 'narrative_chunk') {
          fullResponse += event.content
          if (event.reasoning) fullReasoning += event.reasoning
          if (inlineImageTracker)
            inlineImageTracker.processChunk(
              fullResponse,
              currentStoryRef.settings?.referenceMode ?? false,
            )
        }

        if (event.type === 'phase_complete' && event.phase === 'narrative' && fullResponse.trim()) {
          generationMeta.generationTime = Date.now() - generationStartedAt
          // Before the await: a Stop during the save would end the turn short of its world update.
          stopUnavailable = true
          narrationEntry = await story.addEntry(
            'narration',
            fullResponse,
            lease,
            generationMeta,
            fullReasoning || undefined,
            narrationEntryId,
          )
          ui.endStreaming()
          ending.narrationSaved = true
          setKeepAliveStage('world')
          emitNarrativeResponse(narrationEntry.id, fullResponse)
          if (inlineImageTracker?.hasPendingImages) await inlineImageTracker.flushToDatabase()
        }

        if (event.type === 'classification_complete' && narrationEntry) {
          worldUpdated = true
          eventBus.emit<ClassificationCompleteEvent>({
            type: 'ClassificationComplete',
            messageId: narrationEntry.id,
            result: event.result,
          })
          // A world update that failed used to be indistinguishable from a turn that
          // changed nothing: same empty result, no error, no toast. Say it happened —
          // the alternative is the player noticing a missing location three turns later.
          if (event.result._error) {
            console.error('[ActionInput] World update failed:', event.result._error)
            ui.showToast(
              'The world update failed for this response. Some or all changes were not ' +
                'applied — you can regenerate the response to try again.',
              'warning',
            )
          }
          const entryId = narrationEntry.id
          const { _error, _salvaged } = event.result
          let written: WrittenCharacter[] = []
          // A failed result still runs the entry's bookkeeping: its end time, and with state
          // tracking its header and maybe a snapshot.
          await trackStep(
            activity,
            'Updating world',
            {
              parentId: event.activityParentId,
              detail: !_error
                ? undefined
                : _salvaged
                  ? 'partly applied'
                  : 'fallback bookkeeping only',
            },
            async () => {
              written = await story.applyClassificationResult(event.result, entryId)
              await story.updateEntryTimeEnd(entryId)
            },
          )

          const translationSettings = settings.translationSettings
          if (TranslationService.shouldTranslateWorldState(translationSettings)) {
            const translationService = new WorldStateTranslationService({
              translateUIElements: aiService.translateUIElements.bind(aiService),
            })
            const releaseTranslation = retainBackgroundKeepAlive()
            translationService
              .translateEntities(
                {
                  storyId: currentStoryRef.id,
                  classificationResult: {
                    newLocations: event.result.entryUpdates.newLocations,
                    newItems: event.result.entryUpdates.newItems,
                    newStoryBeats: event.result.entryUpdates.newStoryBeats,
                  },
                  worldState: {
                    characters: story.characters,
                    locations: story.locations,
                    items: story.items,
                    storyBeats: story.storyBeats,
                  },
                  targetLanguage: translationSettings.targetLanguage,
                  characters: written,
                },
                {
                  updateCharacter: (id, data) => database.updateCharacter(id, data),
                  getCharacter: (id) => story.characters.find((c) => c.id === id),
                  updateLocation: (id, data) => database.updateLocation(id, data as any),
                  updateItem: (id, data) => database.updateItem(id, data as any),
                  updateStoryBeat: (id, data) => database.updateStoryBeat(id, data as any),
                  refreshWorldState: story.refreshWorldState.bind(story),
                },
              )
              .catch((err) => log('World state translation failed (non-fatal)', err))
              .finally(releaseTranslation)
          }
        }

        if (event.type === 'phase_complete' && event.phase === 'translation' && narrationEntry) {
          const translationResult = event.result as
            | {
                translated: boolean
                translatedContent: string | null
                targetLanguage: string | null
              }
            | undefined
          if (translationResult?.translated && translationResult.translatedContent) {
            const entryId = narrationEntry.id
            const { translatedContent, targetLanguage } = translationResult
            await trackStep(
              activity,
              'Saving translation',
              { parentId: event.activityParentId },
              async () => {
                await database.updateStoryEntry(entryId, {
                  translatedContent,
                  translationLanguage: targetLanguage,
                })
                await story.refreshEntry(entryId)
              },
            )
          }
        }

        if (event.type === 'error' && event.fatal) {
          console.error('[ActionInput] Fatal pipeline error:', event.error)
          ending.fatalError = describeActivityError(event.error)
          break
        }
      }

      // Before the activations are kept: an abandoned turn leaves nothing sticky.
      if (stopRequested) return
      ui.updateActivationData(activationTracker, currentStoryRef.id)

      if (!fullResponse.trim()) {
        // The reason when the pipeline gave one: with reporting off, nothing else shows it.
        const errorMessage = ending.fatalError
          ? `The narration could not be generated: ${ending.fatalError}`
          : 'The narration could not be generated. Please try again.'
        ending.emptyResponse = errorMessage
        const errorEntry = await story.addEntry('system', errorMessage, lease, {
          source: GENERATION_ERROR_SOURCE,
        })
        activity.rebindTurn(narrationEntryId, errorEntry.id)
        ui.setGenerationError({
          message: errorMessage,
          errorEntryId: errorEntry.id,
          userActionEntryId,
          timestamp: Date.now(),
        })

        await notifyFailureIfBackgrounded(keepAliveEnded)
        return
      }

      // The user stopped it from the Island: the story is saved, and no speech or other work is started.
      if (keepAliveEnded) {
        if (ending.narrationSaved && !worldUpdated) {
          whenVisible(() =>
            ui.showToast(
              'Background time ran out before the world update for the last response. ' +
                'Regenerate it to apply its changes.',
              'warning',
            ),
          )
        }
        return
      }

      if (
        narrationEntry &&
        settings.systemServicesSettings.tts.enabled &&
        settings.systemServicesSettings.tts.autoPlay
      ) {
        emitTTSQueued(narrationEntry.id, fullResponse)
      }

      const coordinator = new BackgroundTaskCoordinator(
        buildBackgroundTaskDependencies(currentStoryRef.id),
      )
      const input = buildBackgroundTaskInput(currentStoryRef, countStyleReview, styleReviewSource)
      const bgStoryId = currentStoryRef.id
      const bgBranchId = leasedBranchId
      // Another chapter still being created, or another lore run holding the branch, would
      // have this turn cut a second chapter whose own lore management is then refused.
      if (!story.memoryConfig.autoSummarize || chapterCards.busy(bgStoryId, bgBranchId)) {
        input.chapterCheck.tokensOutsideBuffer = 0
      }
      const afterTurnId = activity.startStep('After the turn', { recordId: turnRecordId })
      input.activity = activity
      input.activityParentId = afterTurnId
      input.onTurnWorkEnded = (recordedAnything) => {
        if (recordedAnything) activity.endStep(afterTurnId)
        else activity.discardStep(afterTurnId)
        activity.endRecord(turnRecordId)
      }
      input.onChapterCheck = (active) => ui.setChapterCheckActive(bgStoryId, bgBranchId, active)
      input.chapterCard = {
        cards: chapterCards.cards,
        anchorEntryId: narrationEntryId,
        openRecord: (key) => activity.startRecord(key, 'chapter'),
        reopenRecord: (key) => activity.reopenRecord(key),
        closeRecord: (id) => activity.endRecord(id),
        cutState: (cut) => {
          const open = story.currentScope
          if (!open || !sameBranchScope(open, { storyId: bgStoryId, branchId: bgBranchId })) {
            return 'closed'
          }
          if (chapterCards.busy(bgStoryId, bgBranchId)) return 'busy'
          const start = story.lastChapterEndIndex
          // The same text too, not only the same entries: an edit would leave the summary stale.
          const unchanged = cut.entries.every((entry, i) => {
            const live = story.entries[start + i]
            return live?.id === entry.id && live.content === entry.content
          })
          return unchanged ? 'open' : 'closed'
        },
      }
      turnEndsLater = true
      // Deliberately not awaited — but the flag has to outlive the call, or the Memory
      // view will offer to create a chapter while this one is being created.
      ui.setBackgroundTasksActive(bgStoryId, bgBranchId, true)
      const releaseBackgroundTasks = retainBackgroundKeepAlive()
      setKeepAliveStage('finishing')
      coordinator
        .runBackgroundTasks(input)
        .catch((err) => log('Background tasks failed (non-fatal)', err))
        .finally(() => {
          ui.setBackgroundTasksActive(bgStoryId, bgBranchId, false)
          releaseBackgroundTasks()
        })

      // Notify the user that generation completed while the app is still backgrounded. On iOS it
      // waits for the keep-alive to go idle, so it lands with the Dynamic Island's "complete" and
      // the task is not torn down first; Android has no such display and notifies at once.
      const notifyCompletion = async () => {
        if (
          !keepAliveEnded &&
          ui.wasBackgroundedDuringGeneration &&
          ui.isAppBackgrounded &&
          settings.experimentalFeatures.generationNotifications
        ) {
          await sendGenerationNotification(fullResponse, true)
        }
      }
      if (useBackgroundService && isIos()) afterBackgroundKeepAlive(notifyCompletion)
      else await notifyCompletion()
    } catch (error) {
      // Only suppress handling when the user explicitly requested a stop.
      // An AbortError that arrives with stopRequested=false means the request
      // was cancelled externally (e.g. connection loss), so we still want to
      // record the error entry and send a failure notification.
      if (stopRequested) return
      console.error('[ActionInput] Generation error:', error)
      const baseMessage =
        error instanceof Error ? error.message : 'Failed to generate response. Please try again.'
      const errorMessage = ui.wasBackgroundedDuringGeneration
        ? `Generation may have been interrupted while the app was in the background. ${baseMessage}`
        : baseMessage
      ending.caughtError = errorMessage
      // The fallback must not be able to trip the same wire that brought us here. If the
      // story or branch moved under the generation, `addEntry` refuses — and throwing again
      // from the handler would lose the error entirely, leaving an unhandled rejection and
      // no Retry affordance.
      try {
        const errorEntry = await story.addEntry(
          'system',
          `Generation failed: ${errorMessage}`,
          lease,
          { source: GENERATION_ERROR_SOURCE },
        )
        // A narration already saved keeps its record; the failed step tells what went wrong.
        if (!ending.narrationSaved) activity.rebindTurn(narrationEntryId, errorEntry.id)
        ui.setGenerationError({
          message: errorMessage,
          errorEntryId: errorEntry.id,
          userActionEntryId,
          timestamp: Date.now(),
        })
      } catch (recordError) {
        console.error('[ActionInput] Could not record the failure entry:', recordError)
        ui.showToast(errorMessage, 'error')
      }

      await notifyFailureIfBackgrounded(keepAliveEnded)
    } finally {
      inlineImageTracker?.abandon()
      ui.endStreaming()
      ui.setGenerating(false)
      ui.setGenerationStatus('')
      // Closes the turn even when a step was left running, so the record is bounded.
      if (!turnEndsLater) {
        const { outcome, error } = turnOutcome({ ...ending, stopRequested })
        activity.endRecord(turnRecordId, outcome, error)
      }
      activeAbortController = null
      stopUnavailable = false

      releaseKeepAlive(
        ending.fatalError || ending.caughtError || ending.emptyResponse
          ? 'failed'
          : stopRequested
            ? 'stopped'
            : 'done',
      )
    }
  }

  // ============================================================================
  // Event Handlers
  // ============================================================================

  /**
   * Regenerate suggestions or action choices after a time-travel delete
   * when no previously saved actions were found on the restored entry.
   */
  async function regenerateActionsAfterDelete() {
    if (!story.currentStory || story.entries.length === 0) return

    const storyMode = story.storyMode

    if (storyMode === 'creative-writing') {
      // For creative-writing mode, use the existing refresh mechanism
      await refreshSuggestions()
    } else if (storyMode === 'adventure') {
      // For adventure mode, generate new action choices
      if (settings.uiSettings.disableSuggestions) return

      ui.setActionChoicesLoading(true)
      try {
        const lastNarration = [...story.entries].reverse().find((e) => e.type === 'narration')
        if (!lastNarration) {
          ui.setActionChoicesLoading(false)
          return
        }

        const protagonist = story.characters.find((c) => c.relationship === 'self')
        const promptContext: import('#lib/services/generation/phases/PostGenerationPhase.ts').PromptContext =
          {
            mode: 'adventure',
            pov: story.pov,
            tense: story.tense,
            protagonistName: protagonist?.name || 'the protagonist',
            genre: story.currentStory.genre ?? undefined,
            settingDescription: story.currentStory.description ?? undefined,
            tone: story.currentStory.settings?.tone ?? undefined,
            themes: story.currentStory.settings?.themes ?? undefined,
            rulesActive: !!story.ruleset,
          }

        const worldState = {
          characters: story.characters,
          locations: story.locations,
          items: story.items,
          storyBeats: story.storyBeats,
        }

        const lorebookEntries = story.lorebookEntries
        const result = await aiService.generateActionChoices(
          story.entries,
          worldState,
          lastNarration.content,
          lorebookEntries,
          promptContext,
          story.pov,
          story.currentStory?.id,
        )

        if (result.choices.length > 0) {
          ui.setActionChoices(result.choices, story.currentStory!.id)
          // Also save to the last narration entry for future time-travel
          database
            .updateStoryEntry(lastNarration.id, {
              suggestedActions: JSON.stringify(result.choices),
            })
            .catch((err) =>
              console.warn('[ActionInput] Failed to save regenerated action choices:', err),
            )
        }
      } catch (error) {
        console.warn('[ActionInput] Failed to regenerate action choices after delete:', error)
      } finally {
        ui.setActionChoicesLoading(false)
      }
    }
  }

  async function refreshSuggestions() {
    if (!story.currentStory) return

    if (story.storyMode !== 'creative-writing' || story.entries.length === 0) {
      ui.clearSuggestions(story.currentStory.id)
      return
    }

    ui.setSuggestionsLoading(true)
    try {
      const service = new SuggestionsRefreshService({
        generateSuggestions: aiService.generateSuggestions.bind(aiService),
        translateSuggestions: aiService.translateSuggestions.bind(aiService),
      })
      const result = await service.refresh({
        storyId: story.currentStory.id,
        entries: story.entries,
        pendingQuests: story.pendingQuests,
        storyMode: story.storyMode,
        lastLorebookRetrieval: ui.lastLorebookRetrieval?.all ?? null,
        translationSettings: settings.translationSettings,
      })
      ui.setSuggestions(result.suggestions, story.currentStory.id)
      emitSuggestionsReady(result.suggestions.map((s) => ({ text: s.text, type: s.type })))
      // Persist refreshed suggestions to the latest narration entry for time-travel restore
      const lastNarration = [...story.entries].reverse().find((e) => e.type === 'narration')
      if (lastNarration && result.suggestions.length > 0) {
        database
          .updateStoryEntry(lastNarration.id, {
            suggestedActions: JSON.stringify(result.suggestions),
          })
          .catch((err) =>
            console.warn('[ActionInput] Failed to save refreshed suggestions to entry:', err),
          )
      }
    } catch (error) {
      log('Failed to generate suggestions:', error)
      ui.clearSuggestions(story.currentStory.id)
    } finally {
      ui.setSuggestionsLoading(false)
    }
  }

  function handleSuggestionSelect(text: string) {
    inputValue = text
    document.querySelector('textarea')?.focus()
  }

  async function handleSubmit() {
    if (!inputValue.trim() || ui.isGenerating || ui.regeneratePending || !story.currentStory) return
    if (awaitingAnswer) {
      ui.showToast(SEND_WAITS, 'info')
      return
    }
    const currentStory = story.currentStory

    await withGenerationLease(async (lease) => {
      ui.clearGenerationError()
      ui.resetScrollBreak()
      ui.clearSuggestions(currentStory.id)

      const rawInput = inputValue.trim()
      const wasRawActionChoice = isRawActionChoice
      const checkHint =
        chosenAction?.check && chosenAction.text.trim() === rawInput ? chosenAction.check : null
      const submittedRollMode = rollMode
      chosenAction = null
      rollMode = 'auto'
      const forceFreeMode = settings.uiSettings.disableActionPrefixes

      let content: string
      if (isCreativeMode || wasRawActionChoice || forceFreeMode) content = rawInput
      else content = actionPrefixes[actionType] + rawInput + actionSuffixes[actionType]

      isRawActionChoice = false
      inputValue = ''
      if (textareaRef) textareaRef.scrollTop = 0

      await story.ensureStartCheckpoint(lease)

      const embeddedImageIds = await database.getEmbeddedImageIdsForStory(currentStory.id)
      ui.createRetryBackup(
        currentStory.id,
        lease.branchId,
        story.entries,
        story.characters,
        story.locations,
        story.items,
        story.storyBeats,
        embeddedImageIds,
        content,
        rawInput,
        actionType,
        wasRawActionChoice,
        currentStory.timeTracker,
        settings.experimentalFeatures.stateTracking,
      )

      const {
        promptContent,
        originalInput,
        timing: inputTranslation,
      } = await translateUserInput(content, settings.translationSettings)

      const userActionEntry = await story.addEntry('user_action', promptContent, lease)

      if (originalInput) {
        await database.updateStoryEntry(userActionEntry.id, { originalInput })
        await story.refreshEntry(userActionEntry.id)
      }

      emitUserInput(content, isCreativeMode ? 'direction' : forceFreeMode ? 'free' : actionType)
      await tick()

      // `promptContent`, not the raw `content`: with translation on the two differ, and the
      // entry the narrator reads holds `promptContent`. Passing the raw text here left
      // retrieval and classification working from a different wording than the narration —
      // and the retry path already passes `promptContent`, so the two disagreed.
      await generateResponse(lease, userActionEntry.id, promptContent, {
        inputTranslation,
        rollMode: submittedRollMode,
        checkHint: submittedRollMode === 'skip' ? null : checkHint,
      })
    })
  }

  const stopBlockedBy = $derived(
    stopUnavailable
      ? 'Stop is not available at the moment: the turn is finishing steps that cannot be interrupted.'
      : null,
  )

  // Abandons the request and leaves the action in place, for the reader to generate from or edit.
  function handleStopGeneration() {
    if (stopRequested || stopBlockedBy) return

    stopRequested = true
    activeAbortController?.abort()
    ui.endStreaming()
    ui.setGenerating(false)
    // The stopped turn kept none of its activations, so the next one runs retrieval again.
    ui.setLastRetrievalResult(null)
    ui.setLastLorebookRetrieval(null)
  }

  /** Drops an action's stored roll, so the replay that follows rolls again. */
  async function forgetCheck(actionEntryId: string) {
    const metadata = story.entries.find((e) => e.id === actionEntryId)?.metadata
    if (!metadata?.check && !metadata?.checkDeclined) return
    if (metadata.checkApplied && !settings.experimentalFeatures.stateTracking) {
      ui.showToast(
        'Rolling again: the earlier roll’s effects could not be undone, because State Tracking ' +
          'is off. Correct the sheet by hand if they should not stand.',
        'warning',
      )
    }
    await story.setActionCheck(actionEntryId, null)
  }

  async function handleRetry() {
    const error = ui.lastGenerationError
    if (!error || ui.isGenerating) return

    await withGenerationLease(async (lease) => {
      const userActionEntry = story.entries.find((e) => e.id === error.userActionEntryId)
      if (!userActionEntry) {
        ui.clearGenerationError()
        return
      }

      try {
        // The lease is this generation's own, so the guard lets it through: clearing the
        // failed entry before regenerating is the holder tidying up after itself.
        await story.deleteEntry(error.errorEntryId, lease)
      } catch (err) {
        // Regenerating over an entry that could not be removed would leave the failed one
        // above the new narration, so the retry stops here.
        ui.showToast(errMessage(err), 'error')
        return
      }
      ui.clearGenerationError()

      await generateResponse(lease, userActionEntry.id, userActionEntry.content, {
        countStyleReview: false,
        styleReviewSource: 'retry-error',
      })
    })
  }

  /**
   * Regenerate a narration that has no matching retry backup. That is not the rare case
   * the name suggests: `ui.retryBackup` lives in an in-memory SvelteMap, so it is gone
   * after any app restart or story switch, and this is then the only regenerate available
   * for the last narration.
   *
   * Unlike `handleRetryLastMessage`, there is no pre-generation snapshot to restore from,
   * so the world state has to be unwound from what the entry itself recorded --
   * `undoNarrationForRegenerate`. Skipping that step let the discarded narration's
   * classification stay applied while the replacement's was added on top: story time
   * advanced twice for one user action, and entities it invented outlived it.
   */
  async function handleRegenerateNarration(
    entryId: string,
    keep?: RevertKeep,
    options?: ReplayOptions,
  ) {
    if (ui.isGenerating) return

    const userActionEntry = findPrecedingUserAction(story.entries, entryId)
    if (!userActionEntry) return

    // Claimed before the undo, which is itself an asynchronous write on this generation's
    // behalf.
    await withGenerationLease(async (lease) => {
      let undo: { entitiesUndone: boolean; timeUndone: boolean }
      try {
        undo = await story.undoNarrationForRegenerate(entryId, lease, keep)
      } catch (error) {
        ui.showToast(errMessage(error), 'error')
        return
      }

      // Entity changes are only reversible when State Tracking recorded the entry's changes.
      // Say so rather than leaving the user to notice a stray character later.
      if (!undo.entitiesUndone) {
        ui.showToast(
          'Regenerating: story time was restored, but characters, locations or items the ' +
            'previous response added could not be undone. Enable State Tracking in ' +
            'Experimental Features to make these reversible.',
          'warning',
        )
      }

      // After the undo: a regenerated imported reply is the story's first turn, and a checkpoint
      // on that reply would go with it.
      await story.ensureStartCheckpoint(lease)
      if (options?.reroll) await forgetCheck(userActionEntry.id)

      // The rewind above put the story back exactly where the previous turn's retrieval was
      // computed, so that result is still the right one — same branch, same position, same
      // action. Read after the undo, since the key is position-sensitive.
      await generateResponse(lease, userActionEntry.id, userActionEntry.content, {
        countStyleReview: false,
        styleReviewSource: 'regenerate',
        cachedRetrievalResult: cachedRetrievalFor(userActionEntry.content),
      })
    })
  }

  /** Answer an action that ends the story: nothing to undo, so the turn starts from there. */
  async function handleGenerateFromAction(entryId: string) {
    if (ui.isGenerating || story.isGenerationLeaseHeld || !story.currentStory) return

    const userActionEntry = trailingAction(story.entries)
    if (userActionEntry?.id !== entryId) return
    const storyId = story.currentStory.id

    await withGenerationLease(async (lease) => {
      ui.clearSuggestions(storyId)
      await story.ensureStartCheckpoint(lease)
      await generateResponse(lease, userActionEntry.id, userActionEntry.content, {
        styleReviewSource: 'generate-from-action',
        cachedRetrievalResult: cachedRetrievalFor(userActionEntry.content),
      })
    })
  }

  async function handleRetryLastMessage(keep: RevertKeep, options?: ReplayOptions) {
    const backup = ui.retryBackup
    console.log('[handleRetryLastMessage] called', {
      hasBackup: !!backup,
      isGenerating: ui.isGenerating,
    })
    if (!backup || ui.isGenerating || !story.currentStory) return
    if (backup.storyId !== story.currentStory.id) {
      ui.clearRetryBackup(false)
      return
    }

    const storyId = story.currentStory.id
    // The rewind deletes the action entry and re-adds it, so its roll is carried across by hand.
    const replayed = story.entries.find(
      (e) => e.type === 'user_action' && e.position === backup.entryCountBeforeAction,
    )
    const carried = options?.reroll
      ? null
      : {
          check: replayed?.metadata?.check ?? null,
          declined: !!replayed?.metadata?.checkDeclined,
        }

    // Claimed before the rewind, which deletes entries and entities on this generation's
    // behalf before the model is ever called.
    await withGenerationLease(async (lease) => {
      const result = await retryService.handleRetryLastMessage(
        backup,
        {
          restoreFromRetryBackup: story.restoreFromRetryBackup.bind(story),
          deleteEntriesFromPosition: story.deleteEntriesFromPosition.bind(story),
          deleteEntitiesCreatedAfterBackup: story.deleteEntitiesCreatedAfterBackup.bind(story),
          restoreCharacterSnapshots: story.restoreCharacterSnapshots.bind(story),
          restoreTimeTrackerSnapshot: story.restoreTimeTrackerSnapshot.bind(story),
          assertEntriesRemovable: story.assertEntriesRemovable.bind(story),
          rewindThroughRecords: (position) => story.rewindForRetry(position, keep),
          lockRetryInProgress: story.lockRetryInProgress.bind(story),
          unlockRetryInProgress: story.unlockRetryInProgress.bind(story),
          restoreActivationData: ui.restoreActivationData.bind(ui),
          clearActivationData: () => ui.clearActivationData(),
          setLastLorebookRetrieval: ui.setLastLorebookRetrieval.bind(ui),
        },
        {
          clearGenerationError: () => ui.clearGenerationError(),
          clearSuggestions: () => ui.clearSuggestions(storyId),
          clearActionChoices: () => ui.clearActionChoices(storyId),
        },
        lease,
      )

      if (!result.success) {
        ui.showToast(result.error ?? 'Could not restore the story', 'error')
        return
      }

      await tick()

      const {
        promptContent,
        originalInput,
        timing: inputTranslation,
      } = await translateUserInput(backup.userActionContent, settings.translationSettings)
      const userActionEntry = await story.addEntry('user_action', promptContent, lease)

      if (originalInput) {
        await database.updateStoryEntry(userActionEntry.id, { originalInput })
        await story.refreshEntry(userActionEntry.id)
      }

      if (carried && (carried.check || carried.declined)) {
        await story.setActionCheck(userActionEntry.id, carried.check, carried.declined)
      }

      emitUserInput(backup.userActionContent, isCreativeMode ? 'direction' : backup.actionType)
      await tick()

      // Read here rather than before the rewind: the key carries the position, so it only
      // matches once the restore has put the story back where retrieval ran.

      await generateResponse(lease, userActionEntry.id, promptContent, {
        countStyleReview: false,
        styleReviewSource: 'retry-last-message',
        cachedRetrievalResult: cachedRetrievalFor(promptContent),
        inputTranslation,
      })
    })
  }

  function handleKeydown(event: KeyboardEvent) {
    if (isSendKey(event, sendKeyPlatform())) {
      event.preventDefault()
      handleSubmit()
    }
  }

  function autoResize(node: HTMLTextAreaElement, _value?: string) {
    function resize() {
      node.style.height = 'auto'
      node.style.height = `${node.scrollHeight}px`
    }
    resize()
    node.addEventListener('input', resize)
    return {
      update(_newValue?: string) {
        resize()
      },
      destroy() {
        node.removeEventListener('input', resize)
      },
    }
  }
</script>

<div class="ml-1 space-y-3">
  <GrammarCheck text={inputValue} onApplySuggestion={(newText) => (inputValue = newText)} />

  {#if isCreativeMode}
    <div
      class="sm:border-border rounded-lg border-l-0 sm:border sm:border-l-4 sm:shadow-sm {ui.isGenerating
        ? 'sm:border-l-surface-600 bg-surface-400/5'
        : 'border-l-accent-500 bg-card'} relative transition-colors duration-200"
    >
      {#if settings.uiSettings.showWordCount}<div
          class="absolute -top-[2.05rem] -right-3 sm:hidden"
        >
          <div
            class="bg-surface-800 border-surface-500/30 text-surface-400 rounded-tl-md border border-b-0 px-2 py-0.5 text-sm"
          >
            {story.wordCount} words
          </div>
        </div>{/if}
      {#if !settings.uiSettings.disableSuggestions}<div class="border-surface-700/30 sm:border-b">
          <Suggestions
            suggestions={ui.suggestions}
            loading={ui.suggestionsLoading}
            onSelect={handleSuggestionSelect}
            onRefresh={refreshSuggestions}
          />
        </div>{/if}
      <div class="mb-3 flex items-center gap-1 sm:mb-0 sm:items-end sm:p-1">
        <div class="relative min-w-0 flex-1">
          <textarea
            bind:value={inputValue}
            bind:this={textareaRef}
            use:autoResize={inputValue}
            onkeydown={handleKeydown}
            placeholder="Describe what happens next in the story..."
            class="text-surface-200 placeholder-surface-500 max-h-40 min-h-6 w-full resize-none border-none bg-transparent px-2 text-base leading-relaxed focus:ring-0 focus:outline-none sm:min-h-6"
            rows="1"></textarea>
        </div>
        {#if ui.isGenerating}
          {#if !stopBlockedBy}<button
              onclick={handleStopGeneration}
              class="flex h-11 w-11 flex-shrink-0 -translate-y-0.5 animate-pulse items-center justify-center rounded-lg p-0 text-red-400 transition-all hover:text-red-300 active:scale-95 sm:translate-y-0"
              title="Stop generation"><Square class="h-6 w-6" /></button
            >
          {:else}<button
              aria-disabled="true"
              onclick={() => ui.showToast(stopBlockedBy!, 'info')}
              class="flex h-11 w-11 flex-shrink-0 cursor-not-allowed items-center justify-center rounded-lg p-0 text-red-400 opacity-50"
              title={stopBlockedBy}><Square class="h-6 w-6" /></button
            >{/if}
        {:else}<button
            onclick={handleSubmit}
            disabled={!inputValue.trim() || blockGeneration}
            aria-disabled={awaitingAnswer}
            class={cn(
              'text-accent-400 hover:text-accent-300 hover:bg-accent-500/10 flex size-11 shrink-0 -translate-y-0.5 items-center justify-center rounded-lg p-0 transition-all active:scale-95 disabled:opacity-50 sm:translate-y-0',
              awaitingAnswer && 'cursor-not-allowed opacity-50',
            )}
            title={blockGeneration
              ? 'AI configuration incomplete — check Settings'
              : awaitingAnswer
                ? SEND_WAITS
                : `Send direction (${sendKeyHint})`}><Send class="h-6 w-6" /></button
          >{/if}
      </div>
    </div>
  {:else}
    <div
      class="sm:border-border rounded-lg border-l-0 sm:border sm:border-l-4 sm:shadow-sm {ui.isGenerating
        ? 'sm:border-l-surface-60'
        : `${actionBorderColors[actionType]}`} bg-card relative transition-colors duration-200"
    >
      {#if settings.uiSettings.showWordCount}<div
          class="absolute -top-[2.05rem] -right-3 sm:hidden"
        >
          <div
            class="bg-surface-800 border-surface-500/30 text-surface-400 rounded-tl-md border border-b-0 px-2 py-0.5 text-sm"
          >
            {story.wordCount} words
          </div>
        </div>{/if}
      {#if !settings.uiSettings.disableActionPrefixes}
        <div
          class="border-surface-700/30 flex items-center gap-1 px-1 pt-0 pb-0 sm:border-b sm:px-2 sm:py-1"
        >
          {#each actionTypes as type, i (i)}{@const Icon = actionIcons[type]}<button
              class="flex flex-1 items-center justify-center gap-1.5 rounded-md py-1 text-[10px] font-medium transition-all duration-150 sm:flex-none sm:px-3 sm:py-1 sm:text-xs {actionType ===
              type
                ? actionActiveStyles[type]
                : `text-surface-500 hover:${actionButtonStyles[type]}`}"
              onclick={() => (actionType = type)}
              ><Icon class="h-3 w-3 sm:h-3.5 sm:w-3.5" /><span>{actionLabels[type]}</span></button
            >{/each}
        </div>
      {/if}
      <div class="mb-3 flex items-center gap-1 sm:mb-0 sm:items-end sm:p-1">
        {#if story.ruleset && !isCreativeMode}
          <button
            type="button"
            class={cn(
              'flex size-8 shrink-0 items-center justify-center self-center rounded-md transition-colors',
              rollMode === 'auto' && 'text-muted-foreground hover:text-foreground',
              rollMode === 'roll' && 'bg-primary/15 text-primary',
              rollMode === 'skip' && 'bg-muted text-muted-foreground',
            )}
            title={ROLL_MODE_TITLES[rollMode]}
            aria-label={ROLL_MODE_TITLES[rollMode]}
            onclick={() => (rollMode = NEXT_ROLL_MODE[rollMode])}
          >
            {#if rollMode === 'skip'}<Ban class="size-4" />{:else}<Dices class="size-4" />{/if}
          </button>
        {/if}
        <div class="relative min-w-0 flex-1 self-center">
          <textarea
            bind:value={inputValue}
            bind:this={textareaRef}
            use:autoResize={inputValue}
            onkeydown={handleKeydown}
            placeholder={actionType === 'story'
              ? 'Describe what happens...'
              : actionType === 'say'
                ? 'What do you say?'
                : actionType === 'think'
                  ? 'What are you thinking?'
                  : actionType === 'free'
                    ? 'Write anything...'
                    : 'What do you do?'}
            class="text-surface-200 placeholder-surface-500 max-h-[160px] min-h-[24px] w-full resize-none border-none bg-transparent px-2 text-base leading-relaxed focus:ring-0 focus:outline-none sm:min-h-[24px]"
            rows="1"></textarea>
        </div>
        {#if ui.isGenerating}
          {#if !stopBlockedBy}<button
              onclick={handleStopGeneration}
              class="flex h-11 w-11 shrink-0 -translate-y-0.5 animate-pulse items-center justify-center rounded-lg p-0 text-red-400 transition-all hover:text-red-300 active:scale-95 sm:translate-y-0"
              title="Stop generation"><Square class="h-6 w-6" /></button
            >
          {:else}<button
              aria-disabled="true"
              onclick={() => ui.showToast(stopBlockedBy!, 'info')}
              class="flex h-11 w-11 shrink-0 cursor-not-allowed items-center justify-center rounded-lg p-0 text-red-400 opacity-50"
              title={stopBlockedBy}><Square class="h-6 w-6" /></button
            >{/if}
        {:else}<button
            onclick={handleSubmit}
            disabled={!inputValue.trim() || blockGeneration}
            aria-disabled={awaitingAnswer}
            class={cn(
              'flex size-11 shrink-0 -translate-y-0.5 items-center justify-center rounded-lg p-0 transition-all active:scale-95 disabled:opacity-50 sm:translate-y-0',
              actionButtonStyles[actionType],
              awaitingAnswer && 'cursor-not-allowed opacity-50',
            )}
            title={blockGeneration
              ? 'AI configuration incomplete — check Settings'
              : awaitingAnswer
                ? SEND_WAITS
                : `Send (${sendKeyHint})`}><Send class="h-6 w-6" /></button
          >{/if}
      </div>
    </div>
  {/if}
</div>
