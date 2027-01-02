export {
  setAccentOverride,
  setAppearanceDensity,
  setAppearanceThemeId,
  setReaderFontScale,
  setReaderRailCollapsed,
  setShowJumpToBottom,
} from './appearance'
export {
  refreshCatalogsAtLaunch,
  refreshProviderCatalog,
  type CatalogRefreshResult,
} from './catalog-refresh'
export { commitAppSettingsOps, type AppSettingsOp } from './commit-ops'
export {
  clearModelCache,
  storeModelCatalog,
  type FetchedCatalog,
  type GuardedWriteResult,
} from './catalog-store'
export { setDebugLevelEnabled, setDiagnosticsEnabled } from './diagnostics'
export {
  commitProviderEmbedderDefault,
  EMBEDDING_PROBE_TIMEOUT_MS,
  ensureProviderEmbeddingDim,
  probeEmbeddingDimAtRunTime,
  probeEmbeddingDimForProvider,
  probeProviderEmbeddingDim,
  setDefaultEffectiveDim,
  setEmbedderDefaults,
  setEmbedderDefaultsOps,
  type EmbedderDefaultsInput,
  type ProviderEmbedderCommitResult,
  type ProviderEmbeddingDimInput,
  type ProviderEmbeddingDimResult,
  type RunEmbedderProbe,
} from './embedder'
export type { ProfilePatch, ProviderPatch } from './element-patch'
export {
  AppSettingsNotSavedError,
  AppSettingsStaleReferenceError,
  AppSettingsStaleStoreError,
  AppSettingsStaleViewError,
  ProfileNameTakenError,
} from './errors'
export { setUiLanguage } from './language'
export {
  addCustomModelId,
  addFavoriteModel,
  removeCustomModelId,
  removeFavoriteModel,
} from './model-lists'
export {
  clearDetectedContextWindow,
  setCapabilityOverride,
  setContextWindowOverride,
  type CapabilityOverrideChange,
} from './model-overrides'
export {
  addProvider,
  addProviderOps,
  recordProviderEmbeddingDim,
  setDefaultProvider,
  updateProvider,
} from './providers'
export {
  deleteProvider,
  inspectProviderDeletion,
  type DeleteProviderResult,
  type ProviderDeletionBlockers,
  type ProviderDeletionImpact,
  type ProviderDeletionInspection,
  type ProviderDeletionStory,
} from './provider-deletion'
export {
  createProfile,
  deleteProfile,
  duplicateProfile,
  type CreateProfileInput,
  type DeleteProfileResult,
} from './profiles'
export { normalizeAppSettingsRow, type NormalizeAppSettingsResult } from './normalize'
export {
  completeOnboarding,
  writeOnboardingBasics,
  type OnboardingBasics,
  type OnboardingEmbedderPick,
  type OnboardingExit,
  type OnboardingExitResult,
} from './onboarding'
export {
  ONBOARDING_PROVIDER_TYPES,
  onboardingNarrativeModel,
  type OnboardingProviderInput,
  type OnboardingProviderType,
} from './onboarding-values'
export { buildProfileSeedOps, resetProfiles, type ResetProfilesResult } from './provider-defaults'
export { resetAppSettings } from './reset'
export {
  DEFAULT_STORY_SETTINGS_KEYS,
  type DefaultStorySettingsKey,
  type DefaultStorySettingsPatch,
} from './story-defaults'
