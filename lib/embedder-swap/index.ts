// Engine primitives aren't re-exported: each assumes the caller holds the per-story admission
// lock, which only the app-deps wrappers take. Import from './engine' inside this module only.
export {
  RelabelDimMismatchError,
  RelabelProviderRemovedError,
  SwapInProgressError,
  SwapMarkerChangedError,
  SwapNotInProgressError,
  SwapProviderRemovedError,
  SwapStoryMissingError,
  type SwapDeps,
  type SwapParams,
} from './engine'

export {
  buildDrainController,
  cancelStorySwap,
  composeRetrievalEmbedDeps,
  kickStoryDrain,
  countStoryEmbeddableRows,
  embedClassifierDescriptions,
  embeddingProviderFor,
  forgetEmbeddingStatus,
  EMBEDDER_SWAP_REFUSAL,
  isStorySwapPending,
  readStorySwapPending,
  refreshEmbeddingStatus,
  reindexStoryNow,
  relabelStory,
  resolveDrainConfig,
  resolveStorySwapConfig,
  resolveStorySwapConfigLive,
  RelabelBlockedError,
  resumeStorySwap,
  setDrainKickSink,
  setDrainStatusSink,
  startStorySwap,
  storyAdmissionOwner,
  storyVectorDims,
  swapMarkerStored,
  withTurnAdmission,
  SwapBusyError,
  SwapConfigError,
  type StoryEmbedderActionRejection,
  type TurnAdmissionResult,
  type SwapCancelOutcome,
} from './app-deps'

export {
  dismissUpgradePrompt,
  latchUpgradePrompt,
  UPGRADE_PROMPT_LATCH_INITIAL,
  upgradePromptGate,
  upgradePromptShown,
  type EmbeddingUpgradePromptInput,
  type UpgradePromptLatch,
} from './upgrade-prompt'
export { swapResumePromptOpen, type SwapResumePromptInput } from './resume-prompt'

export { refreshInstalledModels } from './installed-models'

export {
  listLocalModelUsers,
  removeLocalModel,
  type BusyLocalModelUser,
  type LocalModelActivity,
  type LocalModelUser,
  type RemoveLocalModelRefusal,
  type RemoveLocalModelResult,
} from './remove-local-model'

export { checkSwapTarget, type SwapPreflight } from './swap-preflight'
