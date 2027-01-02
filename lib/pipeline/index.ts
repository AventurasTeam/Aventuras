export { pipelineErrorDetail, toPipelineError } from './call-error'
export { definePhase, definePipeline } from './authoring/define'
export {
  EMPTY_REPLY,
  ensurePerTurnPipelineRegistered,
  PER_TURN_KIND,
  type PerTurnPhaseName,
} from './definitions/per-turn'
export { CHAPTER_CLOSE_KIND, CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
export {
  fallbackClassifierSchema,
  fallbackClassifierWithSuggestionsSchema,
} from './definitions/per-turn-piggyback'
export {
  __resetClassifierEmbedder,
  configureClassifierEmbedder,
} from './definitions/description-embedder'
export {
  __resetRunTimeEmbeddingProbe,
  configureRunTimeEmbeddingProbe,
  __runTimeEmbeddingProbeConfigured,
  type RunTimeEmbeddingProbe,
} from './definitions/run-time-embedding-probe'
export {
  estimateNarrativeBaseline,
  narrativeBaselinePrompt,
  readBranchRowCosts,
  type BaselineReadCtx,
  type NarrativeBaseline,
  type NarrativeBaselineInput,
} from './definitions/narrative-baseline'
export { readSceneSource } from './definitions/entry-reads'
export { ensurePeriodicClassifierPipelineRegistered } from './definitions/periodic-classifier'
export {
  CHAPTER_CLOSE_RESOLVES,
  ensureChapterClosePipelineRegistered,
} from './definitions/chapter-close'
export {
  chapterSummaryRegenInputs,
  ensureChapterSummaryRegenPipelineRegistered,
} from './definitions/chapter-summary-regen'
export { closingChapterId } from './definitions/closing-chapter'
export { CLOSE_PHASE, CLOSE_TARGET } from './definitions/intermediates'
export {
  CLASSIFIER_HELD,
  closeOwed,
  isClassifierHeld,
  owedWorkAtSend,
  owedWorkOn,
  passLiveIn,
  readClassifierPanel,
  readClassifierStatus,
  unprocessedEntryCount,
  unprocessedThroughChapter,
  type ClassifierPanelRead,
  type OwedWork,
  type OwedWorkRead,
  type OwedWorkSettings,
} from './definitions/memory-chain'
export { runClassifierPass } from './definitions/classifier-pass'
export {
  ensureSuggestionRefreshPipelineRegistered,
  SUGGESTION_EMISSION_PHASE,
  SUGGESTION_REFRESH_KIND,
  SUGGESTION_TRANSLATION_PHASE,
  suggestionRefreshSchema,
  SUGGESTIONS_UNUSABLE,
  type SuggestionRefreshInput,
} from './definitions/suggestion-refresh'
export {
  chapterMetadataSchema,
  chapterPartSummarySchema,
  type ChapterMetadata,
} from './definitions/chapter-metadata-schema'
export {
  chapterBoundarySchema,
  refineBoundaryReply,
  type ChapterBoundaryReply,
} from './definitions/chapter-boundary-schema'
export { __resetRegistry, getPipeline, registerPipeline } from './authoring/registry'
export { __resetBus, pipelineEventBus } from './runtime/event-bus'
export { emitDeltaGroup } from './runtime/emit-group'
export {
  __resetDeltaActionPort,
  configureDeltaActionPort,
  type DeltaActionPort,
} from './runtime/action-port'
// awaitRunTerminal is deliberately absent: it lives in lib/stores/generation, beside
// interruptMemoryRuns, so callers can await a terminal without importing the orchestrator.
export {
  runPipeline,
  startChain,
  startPipeline,
  type ChainEnd,
  type PipelineStart,
  type RunCtx,
  type RunCtxFor,
} from './runtime/orchestrator'
export { recoverInFlightRuns } from './runtime/recovery'
export { preflightSnapshot, runPreflight } from './runtime/preflight'
export type {
  BootRecoveryReport,
  RecoveredRun,
  RecoveryFailure,
  RecoveryReport,
} from './runtime/recovery'
export type {
  BlockedBy,
  BlockingKind,
  ConcurrencyPolicy,
  ConfigFailureKind,
  ConfigResolverError,
  PhaseContext,
  PhaseEmittedEvent,
  PhaseFn,
  PhaseNode,
  PhaseResult,
  Pipeline,
  PipelineError,
  PipelineEvent,
  PipelineKind,
  PreflightFailedStart,
  PreflightSnapshot,
  RejectedStart,
  ResolverInput,
  TxResult,
} from './types'
