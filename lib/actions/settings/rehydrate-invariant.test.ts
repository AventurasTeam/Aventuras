import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  appSettingsConfigSchema,
  appSettingsDiagnosticsSchema,
  type DbCtx,
  type ModelProfile,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { __resetHttpCallKnownSecrets, redactHeaderValue } from '@/lib/diagnostics'
import { __addTestUiLanguage, __resetUiLanguages, resolveStoredUiLanguage } from '@/lib/i18n'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import {
  addCustomModelId,
  addFavoriteModel,
  addProvider,
  clearDetectedContextWindow,
  clearModelCache,
  commitAppSettingsOps,
  commitProviderEmbedderDefault,
  completeOnboarding,
  createProfile,
  deleteProfile,
  deleteProvider,
  duplicateProfile,
  ensureProviderEmbeddingDim,
  probeEmbeddingDimAtRunTime,
  probeProviderEmbeddingDim,
  recordProviderEmbeddingDim,
  refreshCatalogsAtLaunch,
  refreshProviderCatalog,
  removeCustomModelId,
  removeFavoriteModel,
  resetProfiles,
  setAccentOverride,
  setAppearanceDensity,
  setAppearanceThemeId,
  setCapabilityOverride,
  setContextWindowOverride,
  setDebugLevelEnabled,
  setDefaultEffectiveDim,
  setDefaultProvider,
  setDiagnosticsEnabled,
  setEmbedderDefaults,
  setReaderFontScale,
  setReaderRailCollapsed,
  setShowJumpToBottom,
  setUiLanguage,
  storeModelCatalog,
  updateProvider,
  writeOnboardingBasics,
} from './index'
import type { StoryDefaultsOp } from './story-defaults'

const SEED_KEY = 'sk-invariant-key-1'
// 24 characters: over the 20-character floor, so the value set holds it.
const HEADER_VALUE = 'proxy-token-0123456789ab'
const ENDPOINT = 'http://invariant.test/v1'

const PROVIDER: ProviderInstance = {
  id: 'prov-inv',
  type: 'openai-compatible',
  displayName: 'Invariant',
  apiKey: SEED_KEY,
  endpoint: ENDPOINT,
  customHeaders: { 'X-Proxy-Auth': HEADER_VALUE },
  favoriteModelIds: ['m-fav'],
  customModelIds: ['m-custom'],
  cachedModels: [
    { id: 'm-listed', capabilities: { contextWindow: 8192 }, listed: true },
    { id: 'embed-a', listed: true },
  ],
  cachedAt: 1,
}
const NARRATIVE: ModelProfile = {
  id: 'prof-inv-narrative',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: PROVIDER.id, modelId: 'm-listed' },
}
const AGENT: ModelProfile = {
  id: 'prof-inv-agent',
  kind: 'agent',
  name: 'Agent tasks',
  modelRef: { providerId: PROVIDER.id, modelId: 'm-listed' },
}

let t: Awaited<ReturnType<typeof createTestDb>>
const ctx = (): DbCtx => ({ db: t.db, runInTransaction: t.runInTransaction })

beforeEach(async () => {
  t = await createTestDb()
  await t.db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    providers: [PROVIDER],
    profiles: [NARRATIVE, AGENT],
    assignments: { classifier: AGENT.id, suggestion: AGENT.id },
    defaultProviderId: PROVIDER.id,
  })
  expect(await rehydrateAppSettings(t.db)).toEqual({ status: 'ok' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  resetAllStores()
  __resetHttpCallKnownSecrets()
  __resetUiLanguages()
})

// The store's whole snapshot as a fresh parse of the row gives it.
async function storedSettings() {
  const [row] = await t.db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return {
    snapshot: {
      ...appSettingsConfigSchema.parse(row),
      diagnostics: appSettingsDiagnosticsSchema.parse(row.diagnostics),
    },
    providers: row.providers,
  }
}

// Every stored key, and every header value at or over the floor the value set takes.
function storedSecrets(providers: readonly ProviderInstance[]): string[] {
  return providers.flatMap((provider) => [
    ...(provider.apiKey.trim() === '' ? [] : [provider.apiKey]),
    ...Object.values(provider.customHeaders ?? {}).filter((value) => value.trim().length >= 20),
  ])
}

function stubCatalogFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ id: 'm-fetched' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    ),
  )
}

const stubProbe = () => vi.fn(async () => ({ ok: true as const, dim: 384, ms: 1 }))

type Case = (c: DbCtx) => Promise<void>

const shownProfiles = () => ({
  profileIds: appSettingsStore.getAppSettings().profiles.map((p) => p.id),
})

// One per function the settings barrel exports that writes the row. Each makes a change the store
// must show, and none is refused.
const CASES = {
  addCustomModelId: async (c) => {
    await addCustomModelId(PROVIDER.id, 'm-new-custom', c)
  },
  addFavoriteModel: async (c) => {
    await addFavoriteModel(PROVIDER.id, 'm-listed', c)
  },
  addProvider: async (c) => {
    await addProvider(
      {
        id: 'prov-inv-2',
        type: 'openai-compatible',
        displayName: 'Second',
        apiKey: 'sk-invariant-key-2',
        endpoint: 'http://second.test/v1',
        favoriteModelIds: [],
      },
      c,
    )
  },
  clearDetectedContextWindow: async (c) => {
    await clearDetectedContextWindow(PROVIDER.id, 'm-listed', c)
  },
  clearModelCache: async (c) => {
    await clearModelCache(PROVIDER.id, c)
  },
  commitAppSettingsOps: async (c) => {
    await commitAppSettingsOps(
      [
        {
          kind: 'patch-provider',
          providerId: PROVIDER.id,
          patch: { set: { displayName: 'Committed' } },
        },
        { kind: 'set-assignment', agent: 'lore-mgmt', profileId: AGENT.id },
      ],
      c,
    )
  },
  commitProviderEmbedderDefault: async (c) => {
    // embed-a has no cached dimension, so the commit probes, records it, then moves the default.
    const probe = stubProbe()
    expect(
      await commitProviderEmbedderDefault(
        { providerId: PROVIDER.id, modelId: 'embed-a' },
        c,
        probe,
      ),
    ).toEqual({ ok: true, dim: 384, ms: 1 })
    expect(probe).toHaveBeenCalledOnce()
  },
  completeOnboarding: async (c) => {
    // One listed chat model, so the seed sets a narrative model.
    expect(
      await completeOnboarding(
        {
          kind: 'seed',
          provider: {
            id: 'prov-inv-onboarding',
            type: 'openai-compatible',
            apiKey: 'sk-invariant-key-3',
            endpoint: 'http://onboarding.test/v1',
            fetched: { entries: [{ id: 'm-onboarding' }], at: 3 },
          },
        },
        c,
      ),
    ).toEqual({ narrativeModelId: 'm-onboarding' })
  },
  createProfile: async (c) => {
    expect(await createProfile({ name: 'Fresh' }, c)).toMatch(/^prof_/)
  },
  deleteProfile: async (c) => {
    expect(await deleteProfile(AGENT.id, { liveAgents: ['classifier', 'suggestion'] }, c)).toEqual({
      status: 'deleted',
      unsetAgents: ['classifier', 'suggestion'],
    })
  },
  deleteProvider: async (c) => {
    // Two added and one removed, so the snapshot still differs from the seed's.
    for (const id of ['prov-inv-2', 'prov-inv-3']) {
      await addProvider(
        {
          id,
          type: 'openai-compatible',
          displayName: id,
          apiKey: `sk-${id}-key`,
          endpoint: `http://${id}.test/v1`,
          favoriteModelIds: [],
        },
        c,
      )
    }
    expect(await deleteProvider('prov-inv-2', c)).toEqual({ status: 'deleted' })
  },
  duplicateProfile: async (c) => {
    expect(await duplicateProfile(AGENT.id, { name: 'Agent tasks (copy)' }, c)).toMatch(/^prof_/)
  },
  ensureProviderEmbeddingDim: async (c) => {
    // embed-a has no cached dimension, so this probes and writes rather than answering from store.
    const probe = stubProbe()
    expect(
      await ensureProviderEmbeddingDim({ providerId: PROVIDER.id, modelId: 'embed-a' }, c, probe),
    ).toEqual({ ok: true, dim: 384, ms: 1 })
    expect(probe).toHaveBeenCalledOnce()
  },
  probeEmbeddingDimAtRunTime: async (c) => {
    // A run hands over the live store's provider value; embed-a has no cached dimension.
    const probe = stubProbe()
    const provider = appSettingsStore.getAppSettings().providers[0]
    expect(
      await probeEmbeddingDimAtRunTime(
        { provider, modelId: 'embed-a', signal: new AbortController().signal, actionId: 'act_inv' },
        c,
        probe,
      ),
    ).toEqual({ ok: true, dim: 384, ms: 1 })
    expect(probe).toHaveBeenCalledOnce()
  },
  probeProviderEmbeddingDim: async (c) => {
    const probe = stubProbe()
    expect(
      await probeProviderEmbeddingDim({ providerId: PROVIDER.id, modelId: 'embed-a' }, c, probe),
    ).toEqual({ ok: true, dim: 384, ms: 1 })
    expect(probe).toHaveBeenCalledOnce()
  },
  recordProviderEmbeddingDim: async (c) => {
    expect(
      await recordProviderEmbeddingDim(
        { providerId: PROVIDER.id, modelId: 'embed-a', embeddingDim: 768, endpoint: ENDPOINT },
        c,
      ),
    ).toBe('landed')
  },
  refreshCatalogsAtLaunch: async (c) => {
    stubCatalogFetch()
    await refreshCatalogsAtLaunch(c)
  },
  refreshProviderCatalog: async (c) => {
    stubCatalogFetch()
    expect(await refreshProviderCatalog(PROVIDER.id, c)).toEqual({ ok: true, count: 1 })
  },
  removeCustomModelId: async (c) => {
    await removeCustomModelId(PROVIDER.id, 'm-custom', c)
  },
  removeFavoriteModel: async (c) => {
    await removeFavoriteModel(PROVIDER.id, 'm-fav', c)
  },
  resetProfiles: async (c) => {
    // OpenAI-compatible never has an entry (C10), so reset takes the no-defaults path.
    expect(await resetProfiles(shownProfiles(), c)).toEqual({
      path: 'no-defaults',
      sourceType: 'openai-compatible',
    })
  },
  setAccentOverride: async (c) => {
    await setAccentOverride('#16a34a', c)
  },
  setAppearanceDensity: async (c) => {
    await setAppearanceDensity('compact', c)
  },
  setAppearanceThemeId: async (c) => {
    await setAppearanceThemeId('dark', c)
  },
  setCapabilityOverride: async (c) => {
    await setCapabilityOverride(PROVIDER.id, 'm-listed', { set: { toolCalling: false } }, c)
  },
  setContextWindowOverride: async (c) => {
    await setContextWindowOverride(PROVIDER.id, 'm-listed', 4096, c)
  },
  setDebugLevelEnabled: async (c) => {
    await setDebugLevelEnabled(true, c)
  },
  setDefaultEffectiveDim: async (c) => {
    await setDefaultEffectiveDim(512, { backend: 'local', modelId: null }, c)
  },
  setDefaultProvider: async (c) => {
    await setDefaultProvider(null, c)
  },
  setDiagnosticsEnabled: async (c) => {
    await setDiagnosticsEnabled(true, c)
  },
  setEmbedderDefaults: async (c) => {
    await setEmbedderDefaults(
      { backend: 'provider', modelId: 'embed-a', providerId: PROVIDER.id },
      c,
    )
  },
  setReaderFontScale: async (c) => {
    await setReaderFontScale('xl', c)
  },
  setReaderRailCollapsed: async (c) => {
    await setReaderRailCollapsed(true, c)
  },
  setShowJumpToBottom: async (c) => {
    await setShowJumpToBottom(false, c)
  },
  setUiLanguage: async (c) => {
    // The seeded row holds 'en'; only a second bundled language makes a change the store must show.
    __addTestUiLanguage('de', {})
    await setUiLanguage('de', c)
  },
  storeModelCatalog: async (c) => {
    expect(
      await storeModelCatalog(
        PROVIDER.id,
        { endpoint: ENDPOINT, models: [{ id: 'm-fetched' }], fetchedAt: 2 },
        c,
      ),
    ).toBe('landed')
  },
  updateProvider: async (c) => {
    await updateProvider(PROVIDER.id, { set: { displayName: 'Renamed' } }, c)
  },
  writeOnboardingBasics: async (c) => {
    // The seeded row holds 'en'; only a second bundled language makes the third write a change.
    __addTestUiLanguage('de', {})
    expect(
      await writeOnboardingBasics(
        { themeId: 'dark', density: 'compact', uiLanguage: resolveStoredUiLanguage('de') },
        c,
      ),
    ).toEqual({ stale: false })
  },
} satisfies Record<string, Case>

// Op kinds with no writer of their own in the barrel, so the check of its names can't hold them.
const STORY_DEFAULTS_CASES = {
  'patch-default-story-settings': async (c) => {
    await commitAppSettingsOps(
      [
        {
          kind: 'patch-default-story-settings',
          patch: { set: { classifierCadence: 7 }, remove: ['chapterTokenThreshold'] },
        },
      ],
      c,
    )
  },
  'set-default-suggestion-categories': async (c) => {
    await commitAppSettingsOps(
      [{ kind: 'set-default-suggestion-categories', mode: 'creative', categories: [] }],
      c,
    )
  },
  'set-lore-create-cap': async (c) => {
    await commitAppSettingsOps([{ kind: 'set-lore-create-cap', value: 7 }], c)
  },
} satisfies Record<StoryDefaultsOp['kind'], Case>

// Out of the table by design: boot normalize writes before the first load, the recovery reset
// returns its hydrate result; op builders, pure readers, the value probe, the deletion inspector
// and errors write nothing.
const EXCLUDED = [
  'AppSettingsNotSavedError',
  'AppSettingsStaleReferenceError',
  'AppSettingsStaleStoreError',
  'AppSettingsStaleViewError',
  'ProfileNameTakenError',
  'addProviderOps',
  'buildProfileSeedOps',
  'inspectProviderDeletion',
  'normalizeAppSettingsRow',
  'onboardingNarrativeModel',
  'probeEmbeddingDimForProvider',
  'resetAppSettings',
  'setEmbedderDefaultsOps',
]

describe('every settings writer re-reads the store', () => {
  it.each(Object.entries({ ...CASES, ...STORY_DEFAULTS_CASES }))(
    '%s leaves the store equal to a fresh parse of the row, its secrets registered',
    async (_name, write) => {
      const before = await storedSettings()
      __resetHttpCallKnownSecrets()
      expect(redactHeaderValue(SEED_KEY)).toBe(SEED_KEY)

      await write(ctx())

      const after = await storedSettings()
      // A write the store must show, so a missing re-read can't pass unseen.
      expect(after.snapshot).not.toEqual(before.snapshot)
      expect(appSettingsStore.getAppSettings()).toEqual(after.snapshot)
      expect(redactHeaderValue(SEED_KEY)).toBe('***')
      expect(redactHeaderValue(HEADER_VALUE)).toBe('***')
      for (const secret of storedSecrets(after.providers)) {
        expect(redactHeaderValue(secret)).toBe('***')
      }
    },
  )
})

describe('the table', () => {
  it('holds every function the settings barrel exports, as a case or by name as excluded', async () => {
    const exported = Object.entries(await import('./index'))
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => name)

    expect([...exported].sort()).toEqual([...Object.keys(CASES), ...EXCLUDED].sort())
  })

  it('names no function both as a case and as excluded', () => {
    expect(Object.keys(CASES).filter((name) => EXCLUDED.includes(name))).toEqual([])
  })
})
