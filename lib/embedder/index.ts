export {
  EMBEDDER_CATALOG,
  catalogModelEntrySchema,
  embedderCatalogSchema,
  getCatalogEntry,
  getDefaultCatalogEntry,
  localModelMaxInputTokens,
} from './catalog'
export type { CatalogModelEntry, EmbedderCatalog } from './catalog'

export {
  PLATFORM_EXECUTION_PROVIDERS,
  effectiveExecutionProvider,
  executionProvidersFor,
  isExecutionProviderFor,
  resolveExecutionProvider,
} from './execution-providers'
export type {
  EmbedderPlatformKey,
  ExecutionProviderName,
  ResolvedExecutionProvider,
} from './execution-providers'

export { embedderPlatformKey } from './platform-key'

export { EMBEDDER_INTEGRATIONS } from './integrations'
export type { EmbedderIntegration } from './integrations'

export { CORE_LOCAL_FILES, findInstalledModel, isInstalledModelReady } from './installed'
export type {
  InstalledModelInfo,
  LastTestOutcome,
  LocalModelMeta,
  LocalModelSource,
  ReadyInstalledModel,
  RuntimeEp,
} from './installed'

export { embedderReadDim, modelFilesMissing, resolveEmbedderConfig } from './resolve-config'
export type {
  EmbedderAppDefaults,
  EmbedderConfigFailure,
  EmbedderConfigResolution,
  EmbedderResolveOpts,
  ModelFilesMissing,
} from './resolve-config'
export { resolveEmbedderConfigLive } from './resolve-live'

export { createDrainController } from './drain'
export type { DrainDeps } from './drain'

export { countEmbedderTokens } from './count-input'
export type { EmbedderTokenCount } from './count-input'

export {
  ASSUMED_PROVIDER_MAX_INPUT_TOKENS,
  NEAR_WINDOW_FRACTION,
  embedderInputWindow,
  inputPressure,
} from './input-window'
export type { InputPressure, InputWindow, InputWindowSource } from './input-window'

export {
  PROJECTED_CHAPTERS,
  clampEffectiveDim,
  dimLadder,
  disclosureVisible,
  parseMatryoshkaRungs,
  planMatryoshkaWrite,
  preselectedDim,
  storagePreviewBytes,
  suggestedDim,
  validateCustomDim,
} from './matryoshka'
export type {
  CustomDimResult,
  DisclosureCaps,
  MatryoshkaFooterAction,
  MatryoshkaOverrideWrite,
  RungParseResult,
} from './matryoshka'

export { embedderGateBlocked, resolveEmbedderGate } from './gate'
export type { EmbedderGateBlocked, EmbedderGateResult } from './gate'

export {
  providerEmbeddingBlock,
  providerHasEmbeddingEndpoint,
  providerTypeSupportsEmbedding,
} from './provider-support'
export type { ProviderEmbeddingBlock } from './provider-support'

export {
  brokenHealthOf,
  resolveStoryEmbedderHealth,
  storyEmbedderBrokenText,
  storyEmbedderModelLabel,
  storyEmbedderReasonText,
} from './story-embedder-health'
export type {
  StoryEmbedderBrokenHealth,
  StoryEmbedderBrokenReason,
  StoryEmbedderHealth,
  StoryEmbedderReasonOpts,
  StoryEmbedderSettings,
} from './story-embedder-health'

export { EmbedderCallError, EmbedderCancelledError, EmbedderInitError } from './types'
export type {
  EmbedderBackend,
  EmbedderConfig,
  EmbedderErrorKind,
  EmbedderOutcomeKind,
} from './types'

export {
  countTokensLocal,
  embedLocal,
  listInstalledLocal,
  removeInstalledLocal,
  setLocalModelEp,
  smokeTestLocal,
} from './local/runtime'
export type { LocalEmbedResult } from './local/runtime'

export { sanitizeModelDirName } from './local/sanitize'

export {
  __resetRemovalMarksForTest,
  isLocalModelRemovalMarked,
  tryMarkLocalModelForRemoval,
  withLocalModelHold,
} from './local/removal-mark'

export {
  __resetModelCleanupsForTest,
  awaitModelCleanup,
  runModelCleanup,
} from './local/model-cleanup'

export { embedAndBuildVecOps, embedRowsToVecOps, embedTexts, testEmbedder } from './service'
export type { EmbedCallOptions, EmbedIntent } from './service'

export { testInstalledModel } from './test-installed'
export type { EmbedderTestResult } from './test-installed'

export { createEmbedderDownloadDriver } from './download/driver'
export { pickImportFiles, releaseImportPick } from './download/import-pick'
export { importSetProblem } from './download/import-set'
export type { ImportSetProblem } from './download/import-set'

export {
  CatalogDimMismatchError,
  EmbedderDownloadError,
  HashMismatchError,
  HfStatusError,
  downloadFailureCode,
  hfStatusCause,
} from './download/failure'

export {
  buildDownloadPlan,
  modelMetaFromCatalogEntry,
  requireCatalogDim,
  toDialogCatalogEntry,
} from './download/catalog-files'
export type { CatalogDownloadPlanRow, DownloadPlanRow } from './download/catalog-files'

export { fetchModelCard } from './download/model-card'
export type { ModelCardResult } from './download/model-card'

export {
  hfInstallPlan,
  isValidModelId,
  parseHfModelInput,
  resolveHfModel,
} from './download/hf-model'
export type {
  HfGraphOption,
  HfResolveFailure,
  HfResolveResult,
  ResolvedHfModel,
} from './download/hf-model'

export { findInstallCollision } from './install-collision'
export type { InstallCollision } from './install-collision'
