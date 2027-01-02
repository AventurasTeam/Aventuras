export {
  AGENT_IDS,
  isStoryOverrideTarget,
  isStoryOverrideTargetValue,
  STORY_OVERRIDE_TARGETS,
  type AgentId,
  type ResolveTarget,
  type StoryOverrideTarget,
} from './agents'
export { ATTEMPT_TIMEOUT_DEFAULT_MS } from './call-timeout'
export { fetchModelCatalog, normalizeModelCatalog, type CatalogEntry } from './catalog'
export {
  ContextWindowError,
  countWithStoredProse,
  describeContextWindow,
  displayEstimate,
  generationWindow,
  generationWindowOf,
  primePromptCount,
  windowFigures,
  type ContextWindowFailure,
  type GenerationWindow,
  type WindowFigures,
} from './context-window'
export { promptEstimateOf, type PromptSectionsInput } from './prompt-sections'
export { tokenFiguresOf, type TokenFigures } from './usage-figures'
export { embedViaProvider } from './embedding'
export type { ProviderInstanceWithStub } from './types'
export {
  describeCallRetryError,
  generateStructured,
  parseStructured,
  profileTimeoutMs,
  streamText,
  type GenerateStructuredResult,
  type PromptHalves,
  type StreamTextOptions,
  type StreamTextResult,
  type StructuredCallOptions,
} from './generate'
export { issuesText } from './reply-fault'
// getModel and callWithRetry are public for cross-module tests (pipeline fault injection);
// CallRetryError and the error helpers below serve lib/pipeline's mapping of a failed call.
export { getModel } from './model'
export { callWithRetry, type CallRetryError } from './transport/call-with-retry'
export {
  describeProviderError,
  providerTimeoutDetail,
  ProviderTimeoutError,
  streamErrorReason,
  type CapabilityHint,
  type ProviderReason,
} from './transport/classify-provider-error'
export {
  clearTruncationNotices,
  configureTruncationNotice,
  type TruncationNotice,
} from './truncation-check'
export {
  modelConfigOf,
  resolveModel,
  type AppChainFailureKind,
  type ModelChain,
  type ResolveModelConfig,
  type ResolveModelResult,
  type ResolveFailureKind,
} from './resolve-model'
export {
  mergeModelCapabilities,
  resolveModelCapabilities,
  type ModelCapabilities,
} from './model-capabilities'
export { modelSettingsOf, overrideFieldsOf, overrideSettingsOf } from './model-settings'
export {
  describeReplyCutOff,
  isCutOff,
  replyCutOff,
  replyStopOf,
  type CutOffCause,
  type ReplyCutOffFailure,
} from './reply-cut-off'
export { schemaToTypeScriptBlock, type JsonSchema } from './prompt-schema'
export {
  generateToolStep,
  TOOL_STEP_MAX_OUTPUT_DEFAULT,
  type ToolStep,
  type ToolStepCall,
  type ToolStepInvalidCall,
  type ToolStepRequest,
  type ToolStepResult,
  type ToolStepTool,
} from './tool-step'
export {
  BUILT_PROVIDER_TYPES,
  PROVIDER_WIRE,
  providerBase,
  resolveProviderBase,
  type ProviderType,
  type ProviderWire,
} from './provider-wire'
export { defaultProviderDisplayName } from './provider-display-name'
export { normalizeEndpoint } from './endpoint'
export { CATALOG_FETCH_TIMEOUT_MS } from './catalog'
export { CatalogFetchError, type CatalogFailure, type CatalogFailureKind } from './catalog-error'
export { NIM_KEY_CHECK_TRY_MS, testProvider, type TestProviderResult } from './test-provider'
export {
  checkableModelIds,
  hasFetchedModelList,
  PROVIDER_DEFAULTS,
  seedKeepsModel,
  type ProviderDefaultsTable,
  type ProviderTypeDefaults,
  type RoleDefaults,
} from './provider-defaults'
export {
  isReasoningOn,
  REASONING_LEVELS,
  reasoningCapabilityOf,
  reasoningIsEnforced,
  sentReasoningOf,
  type ReasoningCapability,
  type ReasoningLevel,
} from './reasoning'
export { nativeJsonSchema } from './native-schema'
export { droppedCustomJsonPaths, RESERVED_CUSTOM_JSON_PATHS } from './custom-json'
export { LIVE_AGENT_IDS, type LiveAgentId } from './agents'
export { ownerFieldsOf, type ModelSettingsOwner } from './model-settings'
export { profileProblemsOf, type ProfileProblem } from './profile-health'
export { sameProfileName } from './profile-names'
export { temperatureMaxOf, temperatureSendOf, type TemperatureSend } from './temperature'
