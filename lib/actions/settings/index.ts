export { setAppearanceThemeId, setReaderRailCollapsed } from './appearance'
export {
  refreshCatalogsAtLaunch,
  refreshProviderCatalog,
  type CatalogRefreshResult,
} from './catalog-refresh'
export { setDebugLevelEnabled, setDiagnosticsEnabled } from './diagnostics'
export {
  ensureProviderEmbeddingDim,
  probeProviderEmbeddingDim,
  setEmbedderDefaults,
  type ProviderEmbeddingDimInput,
  type ProviderEmbeddingDimResult,
  type RunEmbedderProbe,
} from './embedder'
export { AppSettingsStaleReferenceError, AppSettingsStaleStoreError } from './errors'
export {
  addProvider,
  quickWireModel,
  recordProviderEmbeddingDim,
  setAssignments,
  setDefaultProvider,
  updateProvider,
  upsertProfile,
} from './providers'
export { normalizeAppSettingsRow, type NormalizeAppSettingsResult } from './normalize'
export { resetAppSettings } from './reset'
