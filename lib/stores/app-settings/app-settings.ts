import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import {
  APP_SETTINGS_DEFAULTS,
  type AppSettingsConfig,
  type AppSettingsDiagnostics,
  appSettingsConfigSchema,
  appSettingsDiagnosticsSchema,
} from '@/lib/db'
import { type LogKind, logger, registerProviderSecrets } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

// getAppSettings/useAppSettings hand out the LIVE state object's collections;
// readonly at array/record level makes in-place mutation (push, index-assign)
// a compile error at the call site instead of a silent store write that fires
// no subscriber notification.
type ReadonlyConfig = Omit<
  AppSettingsConfig,
  'providers' | 'profiles' | 'assignments' | 'defaultSuggestionCategories'
> & {
  providers: readonly AppSettingsConfig['providers'][number][]
  profiles: readonly AppSettingsConfig['profiles'][number][]
  assignments: Readonly<AppSettingsConfig['assignments']>
  defaultSuggestionCategories: {
    readonly [K in keyof AppSettingsConfig['defaultSuggestionCategories']]: readonly AppSettingsConfig['defaultSuggestionCategories'][K][number][]
  }
}

type AppSettingsSnapshot = ReadonlyConfig & { diagnostics: AppSettingsDiagnostics }

type AppSettingsState = AppSettingsSnapshot & {
  apply: (snapshot: AppSettingsSnapshot) => void
  /** Flags known to be on disk, after a write whose re-read failed. */
  applyDiagnostics: (saved: Partial<AppSettingsDiagnostics>) => void
  __reset: () => void
}

const DEFAULT_SNAPSHOT: AppSettingsSnapshot = {
  providers: APP_SETTINGS_DEFAULTS.providers,
  profiles: APP_SETTINGS_DEFAULTS.profiles,
  assignments: APP_SETTINGS_DEFAULTS.assignments,
  defaultProviderId: APP_SETTINGS_DEFAULTS.defaultProviderId,
  embeddingModelId: APP_SETTINGS_DEFAULTS.embeddingModelId,
  embeddingProviderId: APP_SETTINGS_DEFAULTS.embeddingProviderId,
  classifierWindowMaxEntries: APP_SETTINGS_DEFAULTS.classifierWindowMaxEntries,
  defaultStorySettings: APP_SETTINGS_DEFAULTS.defaultStorySettings,
  defaultCalendarId: APP_SETTINGS_DEFAULTS.defaultCalendarId,
  defaultSuggestionCategories: APP_SETTINGS_DEFAULTS.defaultSuggestionCategories,
  closeLoreCreateCap: APP_SETTINGS_DEFAULTS.closeLoreCreateCap,
  appearance: APP_SETTINGS_DEFAULTS.appearance,
  uiLanguage: APP_SETTINGS_DEFAULTS.uiLanguage,
  onboardingCompletedAt: APP_SETTINGS_DEFAULTS.onboardingCompletedAt,
  diagnostics: APP_SETTINGS_DEFAULTS.diagnostics,
}

const store = createStore<AppSettingsState>()((set) => ({
  ...DEFAULT_SNAPSHOT,
  apply: (snapshot) => set(snapshot),
  applyDiagnostics: (saved) => set((s) => ({ diagnostics: { ...s.diagnostics, ...saved } })),
  __reset: () => set(DEFAULT_SNAPSHOT),
}))

function useAppSettings<T>(selector: (s: AppSettingsSnapshot) => T): T {
  return useStore(store, selector as (s: AppSettingsState) => T)
}

function getAppSettings(): AppSettingsSnapshot {
  const s = store.getState()
  return {
    providers: s.providers,
    profiles: s.profiles,
    assignments: s.assignments,
    defaultProviderId: s.defaultProviderId,
    embeddingModelId: s.embeddingModelId,
    embeddingProviderId: s.embeddingProviderId,
    classifierWindowMaxEntries: s.classifierWindowMaxEntries,
    defaultStorySettings: s.defaultStorySettings,
    defaultCalendarId: s.defaultCalendarId,
    defaultSuggestionCategories: s.defaultSuggestionCategories,
    closeLoreCreateCap: s.closeLoreCreateCap,
    appearance: s.appearance,
    uiLanguage: s.uiLanguage,
    onboardingCompletedAt: s.onboardingCompletedAt,
    diagnostics: s.diagnostics,
  }
}

export type BootHydrateResult = { status: 'ok' } | { status: 'config-corrupt'; error: string }

/** A settings writer's re-read: `no-row` means its `UPDATE` matched nothing, so nothing saved. */
export type WriteRereadResult =
  | { status: 'ok' }
  | { status: 'no-row' }
  | { status: 'unreadable'; error: string }

type Read = () => Promise<unknown>

// A read that threw is logged under `failedKind`.
async function readRow(
  read: Read,
  failedKind: LogKind,
): Promise<{ raw: unknown } | { error: string }> {
  try {
    return { raw: await read() }
  } catch (err) {
    const message = messageOf(err)
    logger.error(failedKind, { error: message })
    return { error: message }
  }
}

function applyRow(raw: unknown, failedKind: LogKind): BootHydrateResult {
  let config: AppSettingsConfig
  try {
    config = appSettingsConfigSchema.parse(raw)
  } catch (err) {
    const message = messageOf(err)
    logger.error(failedKind, { error: message })
    return { status: 'config-corrupt', error: message }
  }

  const diag = appSettingsDiagnosticsSchema.safeParse(
    (raw as { diagnostics?: unknown }).diagnostics,
  )
  if (!diag.success) {
    logger.error(failedKind, { error: `diagnostics: ${diag.error.message}` })
  }
  const diagnostics = diag.success ? diag.data : APP_SETTINGS_DEFAULTS.diagnostics

  store.getState().apply({ ...config, diagnostics })
  for (const provider of config.providers) registerProviderSecrets(provider)
  return { status: 'ok' }
}

const HYDRATE_FAILED = 'bootstrap.app_settings_hydrate_failed'
const REREAD_FAILED = 'action_layer.app_settings_reread_failed'

/** Boot's load: a missing row, left by a failed boot insert, loads the defaults. */
export async function hydrateAppSettings(read: Read): Promise<BootHydrateResult> {
  const row = await readRow(read, HYDRATE_FAILED)
  if ('error' in row) return { status: 'config-corrupt', error: row.error }
  if (row.raw === undefined) {
    store.getState().apply(DEFAULT_SNAPSHOT)
    return { status: 'ok' }
  }
  return applyRow(row.raw, HYDRATE_FAILED)
}

/** A settings writer's re-read; any failure keeps the store as it was. */
export async function rereadAppSettings(read: Read): Promise<WriteRereadResult> {
  const row = await readRow(read, REREAD_FAILED)
  if ('error' in row) return { status: 'unreadable', error: row.error }
  if (row.raw === undefined) {
    logger.error(REREAD_FAILED, { error: 'no app_settings row' })
    return { status: 'no-row' }
  }
  const applied = applyRow(row.raw, REREAD_FAILED)
  return applied.status === 'ok' ? applied : { status: 'unreadable', error: applied.error }
}

export const appSettingsStore = {
  useAppSettings,
  getAppSettings,
  applyDiagnostics: store.getState().applyDiagnostics,
  __reset: store.getState().__reset,
}

export type { AppSettingsSnapshot, AppSettingsState }
