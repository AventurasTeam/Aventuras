/**
 * Generation Pipeline Module
 *
 * Orchestrates the narrative generation pipeline including:
 * - Pre-generation setup (retry state, time tracking)
 * - Retrieval (memory, lorebook)
 * - Narrative streaming
 * - Classification (world state extraction)
 * - Translation (optional)
 * - Image generation (optional)
 * - Post-generation (suggestions, action choices)
 */

// Types
export type {
  GenerationPhase,
  WorldState,
  GenerationContext,
  RetrievalResult,
  PhaseStartEvent,
  PhaseCompleteEvent,
  NarrativeChunkEvent,
  NarrativeCompleteEvent,
  ClassificationCompleteEvent,
  ErrorEvent,
  AbortedEvent,
  GenerationEvent,
} from './types'

// Pipeline orchestrator
export { GenerationPipeline } from './GenerationPipeline'
export type { PipelineDependencies, PipelineConfig, PipelineResult } from './GenerationPipeline'

// Phase services
export {
  PreGenerationPhase,
  RetrievalPhase,
  NarrativePhase,
  ClassificationPhase,
  TranslationPhase,
  ImagePhase,
  PostGenerationPhase,
} from './phases'
export type {
  RetryBackupData as PhaseRetryBackupData,
  PreGenerationResult,
  PreGenerationInput,
  CheckHint,
  RollMode,
} from './phases'

// Retry service
export { RetryService, retryService } from './RetryService'
export type { RetryBackupData, RetryStoreCallbacks, RestoreResult } from './RetryService'

// Chapter service
export { ChapterService } from './ChapterService'
export type {
  ChapterServiceDependencies,
  ChapterCheckInput,
  ChapterCut,
  ChapterAnalysisResult,
  ChapterSummaryData,
} from './ChapterService'

// Chapter batch planner + service (deterministic backfill chapterization)
export { planChapterBoundaries } from './ChapterBatchPlanner'
export type { ChapterBoundary } from './ChapterBatchPlanner'
export { ChapterBatchService } from './ChapterBatchService'
export type {
  ChapterBatchServiceDependencies,
  ChapterBatchInput,
  ChapterBatchCallbacks,
  ChapterBatchResult,
} from './ChapterBatchService'

// Lore management coordinator
export { runManualLoreManagement } from './manualLoreManagement'
export {
  buildLoreManagementCallbacks,
  buildLoreManagementUICallbacks,
  type LoreCallbackScope,
} from './loreCallbacks'

// Duplicate consolidation (the worklist behind the Active Context window)
export {
  findAllDuplicates,
  buildMergePlan,
  mergeGroup,
  keepSeparate,
  forgetKeptSeparate,
  type ScopedDuplicateGroup,
  type DuplicateScope,
} from './entityConsolidation'
export {
  applyMergePlan,
  hasConflicts,
  APPEND,
  type MergePlan,
  type MergeField,
  type FieldOrigin,
} from './mergeEntities'
export {
  LoreManagementCoordinator,
  isLoreManagementRunning,
  LORE_SESSION_BUSY,
} from './LoreManagementCoordinator'
export type {
  LoreManagementCallbacks,
  LoreSessionWrites,
  LoreSessionActivity,
  LoreManagementUICallbacks,
  LoreSessionInput,
  LoreManagementDependencies,
  LoreRunOptions,
  LoreSessionResult,
} from './LoreManagementCoordinator'

// Style review scheduler
export { StyleReviewScheduler } from './StyleReviewScheduler'
export type {
  StyleReviewDependencies,
  StyleReviewUICallbacks,
  StyleReviewCheckInput,
  StyleReviewCheckResult,
} from './StyleReviewScheduler'

// Background task coordinator
export { BackgroundTaskCoordinator } from './BackgroundTaskCoordinator'
export type {
  BackgroundTaskDependencies,
  BackgroundTaskInput,
  BackgroundTaskResult,
  ChapterCardReporting,
} from './BackgroundTaskCoordinator'

// World state translation service
export {
  WorldStateTranslationService,
  CHARACTER_TEXT_FIELDS,
  mergeWritten,
  translationsToRestore,
} from './WorldStateTranslationService'
export type {
  CharacterTextField,
  CharacterTranslations,
  ClassificationNewEntities,
  WorldStateEntities,
  WorldStateTranslationCallbacks,
  WorldStateTranslationDependencies,
  WorldStateTranslationInput,
  WorldStateTranslationResult,
  WrittenCharacter,
} from './WorldStateTranslationService'

// Suggestions refresh service
export { SuggestionsRefreshService } from './SuggestionsRefreshService'
export type {
  SuggestionsRefreshDependencies,
  SuggestionsRefreshInput,
  SuggestionsRefreshResult,
} from './SuggestionsRefreshService'

// Character presence
export { resolveCharacterPresence } from './characterPresence'
export type { PresenceInput, PresenceChange } from './characterPresence'

// Pipeline event handler
export { handleEvent } from './PipelineEventHandler'
export type { PipelineUICallbacks, PipelineEventState } from './PipelineEventHandler'
export type { RetrievalDependencies, RetrievalInput } from './phases'
export type { NarrativeDependencies, NarrativeInput, NarrativeResult } from './phases'
export type {
  ClassificationDependencies,
  ClassificationInput,
  ClassificationPhaseResult,
} from './phases'
export type { TranslationDependencies, TranslationInput, TranslationResult2 } from './phases'
export type { ImageDependencies, ImageSettings, ImageInput, ImageResult } from './phases'
export type {
  PromptContext,
  PostWorldState,
  PostGenerationDependencies,
  PostGenerationInput,
  PostGenerationResult,
} from './phases'
