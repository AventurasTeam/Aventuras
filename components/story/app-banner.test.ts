import { describe, expect, it } from 'vitest'

import type { ModelProfile, ProviderInstance } from '@/lib/db'
import type { EmbedderGateResult } from '@/lib/embedder'
import { installedModel } from '@/lib/embedder/__tests__/installed-fixtures'
import type { InstalledModelsState } from '@/lib/stores'

import {
  bannerEmbedderGate,
  bannerProblems,
  resolveAppBanner,
  type AppBanner,
  type BannerApp,
  type BannerEmbedderGate,
} from './app-banner'

const LOCAL_ID = 'Xenova/all-MiniLM-L6-v2'
const READY: InstalledModelsState = { status: 'ready', models: [installedModel(LOCAL_ID)] }
const NONE_INSTALLED: InstalledModelsState = { status: 'ready', models: [] }
const PENDING: InstalledModelsState = { status: 'loading' }
const FAILED: InstalledModelsState = { status: 'error', message: 'listing failed' }

const OPENROUTER: ProviderInstance = {
  id: 'prov_or',
  type: 'openrouter',
  displayName: 'OpenRouter',
  apiKey: 'sk-or-test',
  favoriteModelIds: [],
  cachedModels: [{ id: 'm-chat', listed: true }],
  cachedAt: 1_700_000_000_000,
}

const KEYLESS_NIM: ProviderInstance = {
  id: 'prov_nim',
  type: 'nvidia-nim',
  displayName: 'NVIDIA NIM',
  apiKey: '',
  favoriteModelIds: [],
}

const LOCAL_SERVER: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  endpoint: 'http://localhost:11434/v1',
  favoriteModelIds: [],
}

const ON_OPENROUTER = { providerId: 'prov_or', modelId: 'm-chat' }
const NARRATIVE: ModelProfile = {
  id: 'prof_narr',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: ON_OPENROUTER,
}
const FAST: ModelProfile = {
  id: 'prof_fast',
  kind: 'agent',
  name: 'Fast tasks',
  modelRef: ON_OPENROUTER,
}
const HEAVY: ModelProfile = {
  id: 'prof_heavy',
  kind: 'agent',
  name: 'Heavy reasoning',
  modelRef: ON_OPENROUTER,
}
const ALL_ASSIGNED: Record<string, string> = {
  classifier: 'prof_fast',
  suggestion: 'prof_fast',
  'lore-mgmt': 'prof_heavy',
  'wizard-assist': 'prof_fast',
}

/** Every banner condition clear: a provider, a local default, sound profiles and live slots. */
function healthyApp(over: Partial<BannerApp> = {}): BannerApp {
  return {
    providers: [OPENROUTER],
    profiles: [NARRATIVE, FAST, HEAVY],
    assignments: ALL_ASSIGNED,
    embeddingModelId: LOCAL_ID,
    embeddingProviderId: null,
    defaultStorySettings: { embeddingBackend: 'local' },
    ...over,
  }
}

function unset(profile: ModelProfile): ModelProfile {
  return { ...profile, modelRef: undefined }
}

/** The gate once a listing holding the ready fixture model has landed. */
function readyGate(app: BannerApp): BannerEmbedderGate {
  return bannerEmbedderGate(app, READY)
}

describe('resolveAppBanner — priority', () => {
  type Row = {
    providers: boolean
    embedderRefused: boolean
    profileErrors: boolean
    banner: AppBanner['kind'] | null
  }

  const MATRIX: Row[] = [
    { providers: true, embedderRefused: false, profileErrors: false, banner: null },
    { providers: true, embedderRefused: false, profileErrors: true, banner: 'profile-errors' },
    { providers: true, embedderRefused: true, profileErrors: false, banner: 'no-embedder' },
    { providers: true, embedderRefused: true, profileErrors: true, banner: 'no-embedder' },
    { providers: false, embedderRefused: false, profileErrors: true, banner: 'no-providers' },
    { providers: false, embedderRefused: true, profileErrors: true, banner: 'no-providers' },
  ]

  function matrixApp(row: Row): BannerApp {
    return healthyApp({
      providers: row.providers ? [OPENROUTER] : [],
      embeddingModelId: row.embedderRefused ? null : LOCAL_ID,
      profiles: row.profileErrors ? [unset(NARRATIVE), FAST, HEAVY] : [NARRATIVE, FAST, HEAVY],
    })
  }

  it.each(MATRIX)(
    'providers $providers, embedder refused $embedderRefused, profile errors $profileErrors: $banner',
    (row) => {
      const app = matrixApp(row)
      // The row holds the conditions it names, so the priority read below is the one under test.
      expect(bannerProblems(app).length > 0).toBe(row.profileErrors)
      expect(readyGate(app)).toMatchObject({
        status: 'answered',
        gate: { usable: !row.embedderRefused },
      })
      expect(resolveAppBanner(app, readyGate(app))?.kind ?? null).toBe(row.banner)
    },
  )

  it('has no app with no provider and no profile error: every stored profile is then broken', () => {
    expect(bannerProblems(healthyApp({ providers: [] }))).toEqual([
      { kind: 'profile', profileId: 'prof_narr' },
      { kind: 'profile', profileId: 'prof_fast' },
      { kind: 'profile', profileId: 'prof_heavy' },
    ])
  })
})

describe('bannerEmbedderGate', () => {
  it('has no answer for a local default while the listing is pending or failed', () => {
    expect(bannerEmbedderGate(healthyApp(), PENDING)).toEqual({ status: 'pending' })
    expect(bannerEmbedderGate(healthyApp(), FAILED)).toEqual({ status: 'failed' })
  })

  it('reads an unset backend as local', () => {
    expect(bannerEmbedderGate(healthyApp({ defaultStorySettings: {} }), PENDING)).toEqual({
      status: 'pending',
    })
  })

  it('reads a local default against the listing once it lands', () => {
    expect(bannerEmbedderGate(healthyApp(), NONE_INSTALLED)).toEqual({
      status: 'answered',
      gate: {
        usable: false,
        backend: 'local',
        reason: 'model-not-installed',
        modelId: LOCAL_ID,
      },
    })
    expect(bannerEmbedderGate(healthyApp(), READY)).toMatchObject({
      status: 'answered',
      gate: { usable: true },
    })
  })

  it('answers a provider default without waiting for the listing', () => {
    const app = healthyApp({
      embeddingModelId: 'text-embedding-3-small',
      embeddingProviderId: 'prov_or',
      defaultStorySettings: { embeddingBackend: 'provider' },
    })
    const refused = {
      status: 'answered',
      gate: { usable: false, backend: 'provider', reason: 'provider-cannot-embed' },
    }
    expect(bannerEmbedderGate(app, PENDING)).toEqual(refused)
    expect(bannerEmbedderGate(app, FAILED)).toEqual(refused)
  })
})

describe('resolveAppBanner — no-embedder', () => {
  it('stays silent on a local default while the listing is pending or failed', () => {
    const app = healthyApp({ embeddingModelId: 'acme/never-installed' })
    expect(resolveAppBanner(app, bannerEmbedderGate(app, PENDING))).toBeNull()
    expect(resolveAppBanner(app, bannerEmbedderGate(app, FAILED))).toBeNull()
  })

  it('fires on a provider default that story creation would refuse, with no listing', () => {
    const app = healthyApp({
      embeddingModelId: 'text-embedding-3-small',
      embeddingProviderId: 'prov_or',
      defaultStorySettings: { embeddingBackend: 'provider' },
    })
    expect(resolveAppBanner(app, bannerEmbedderGate(app, PENDING))).toEqual({
      kind: 'no-embedder',
      href: '/settings?tab=memory&highlight=embedder',
    })
  })

  it('passes a provider default story creation accepts, with no listing', () => {
    const app = healthyApp({
      providers: [OPENROUTER, LOCAL_SERVER],
      embeddingModelId: 'nomic-embed-text',
      embeddingProviderId: 'prov_local',
      defaultStorySettings: { embeddingBackend: 'provider' },
    })
    expect(resolveAppBanner(app, bannerEmbedderGate(app, PENDING))).toBeNull()
  })
})

describe('resolveAppBanner — a local default before its listing lands', () => {
  const withProblem = healthyApp({ profiles: [unset(NARRATIVE), FAST, HEAVY] })

  it('renders no banner while the listing is pending: no-embedder could still outrank', () => {
    expect(resolveAppBanner(withProblem, bannerEmbedderGate(withProblem, PENDING))).toBeNull()
  })

  it('falls through to profile errors once the listing has failed', () => {
    expect(resolveAppBanner(withProblem, bannerEmbedderGate(withProblem, FAILED))).toEqual({
      kind: 'profile-errors',
      count: 1,
      href: '/settings?tab=profiles&profileId=prof_narr',
    })
  })

  it('names no-embedder once the listing lands without the model', () => {
    expect(resolveAppBanner(withProblem, bannerEmbedderGate(withProblem, NONE_INSTALLED))).toEqual({
      kind: 'no-embedder',
      href: '/settings?tab=embedding-models',
    })
  })

  it('still names a missing provider while the listing is pending', () => {
    const app = healthyApp({ providers: [] })
    expect(resolveAppBanner(app, bannerEmbedderGate(app, PENDING))).toEqual({
      kind: 'no-providers',
      href: '/settings?tab=providers',
    })
  })

  it('never holds a provider default on the listing', () => {
    const app = healthyApp({
      providers: [OPENROUTER, LOCAL_SERVER],
      profiles: [unset(NARRATIVE), FAST, HEAVY],
      embeddingModelId: 'nomic-embed-text',
      embeddingProviderId: 'prov_local',
      defaultStorySettings: { embeddingBackend: 'provider' },
    })
    expect(resolveAppBanner(app, bannerEmbedderGate(app, PENDING))).toEqual({
      kind: 'profile-errors',
      count: 1,
      href: '/settings?tab=profiles&profileId=prof_narr',
    })
  })
})

describe('bannerProblems — what counts', () => {
  it('counts only the live slots, never translation or retrieval', () => {
    expect(bannerProblems(healthyApp())).toEqual([])
    expect(
      bannerProblems(
        healthyApp({
          assignments: { ...ALL_ASSIGNED, translation: 'prof_gone', retrieval: 'prof_gone' },
        }),
      ),
    ).toEqual([])
  })

  it('never counts a provider no profile references, even one with no key', () => {
    expect(bannerProblems(healthyApp({ providers: [OPENROUTER, KEYLESS_NIM] }))).toEqual([])
  })

  it('counts a profile whose provider lacks the key its type needs, linking the profile', () => {
    const onNim: ModelProfile = {
      ...HEAVY,
      modelRef: { providerId: 'prov_nim', modelId: 'meta/llama' },
    }
    const app = healthyApp({
      providers: [OPENROUTER, KEYLESS_NIM],
      profiles: [NARRATIVE, FAST, onNim],
    })
    expect(bannerProblems(app)).toEqual([{ kind: 'profile', profileId: 'prof_heavy' }])
    expect(resolveAppBanner(app, readyGate(app))).toEqual({
      kind: 'profile-errors',
      count: 1,
      href: '/settings?tab=profiles&profileId=prof_heavy',
    })
  })

  it('counts a profile with no model selected', () => {
    expect(bannerProblems(healthyApp({ profiles: [NARRATIVE, unset(FAST), HEAVY] }))).toEqual([
      { kind: 'profile', profileId: 'prof_fast' },
    ])
  })

  it("doesn't count a model its provider has no fetched list for (R25), and does once it has one", () => {
    const stale: ModelProfile = {
      ...NARRATIVE,
      modelRef: { providerId: 'prov_or', modelId: 'm-gone' },
    }
    const unfetched: ProviderInstance = {
      ...OPENROUTER,
      cachedModels: undefined,
      cachedAt: undefined,
    }
    expect(
      bannerProblems(healthyApp({ providers: [unfetched], profiles: [stale, FAST, HEAVY] })),
    ).toEqual([])
    expect(bannerProblems(healthyApp({ profiles: [stale, FAST, HEAVY] }))).toEqual([
      { kind: 'profile', profileId: 'prof_narr' },
    ])
  })

  it('counts an unset slot and a slot naming a deleted profile', () => {
    expect(
      bannerProblems(
        healthyApp({
          assignments: {
            classifier: 'prof_fast',
            suggestion: 'prof_gone',
            'lore-mgmt': 'prof_heavy',
          },
        }),
      ),
    ).toEqual([
      { kind: 'slot', slot: 'suggestion' },
      { kind: 'slot', slot: 'wizard-assist' },
    ])
  })
})

describe('resolveAppBanner — CTAs', () => {
  it('links no-providers to Providers', () => {
    expect(resolveAppBanner(healthyApp({ providers: [] }), { status: 'pending' })).toEqual({
      kind: 'no-providers',
      href: '/settings?tab=providers',
    })
  })

  const REFUSALS: { label: string; gate: EmbedderGateResult; href: string }[] = [
    {
      label: 'a model not installed',
      gate: { usable: false, backend: 'local', reason: 'model-not-installed', modelId: LOCAL_ID },
      href: '/settings?tab=embedding-models',
    },
    {
      label: 'a damaged install',
      gate: {
        usable: false,
        backend: 'local',
        reason: 'model-files-missing',
        modelId: LOCAL_ID,
        corruptMeta: true,
        missingFiles: [],
      },
      href: '/settings?tab=embedding-models',
    },
    {
      label: 'a provider with no endpoint',
      gate: { usable: false, backend: 'provider', reason: 'provider-missing-endpoint' },
      href: '/settings?tab=providers',
    },
    {
      label: 'a local default with nothing picked',
      gate: { usable: false, backend: 'local', reason: 'no-model' },
      href: '/settings?tab=memory&highlight=embedder',
    },
    {
      label: 'a provider default with no model named',
      gate: { usable: false, backend: 'provider', reason: 'no-model' },
      href: '/settings?tab=memory&highlight=embedder',
    },
    {
      label: 'a curated model with no integration row',
      gate: { usable: false, backend: 'local', reason: 'missing-local-integration' },
      href: '/settings?tab=memory&highlight=embedder',
    },
    {
      label: 'a deleted provider',
      gate: { usable: false, backend: 'provider', reason: 'no-provider' },
      href: '/settings?tab=memory&highlight=embedder',
    },
    {
      label: 'a provider type that cannot embed',
      gate: { usable: false, backend: 'provider', reason: 'provider-cannot-embed' },
      href: '/settings?tab=memory&highlight=embedder',
    },
  ]

  it.each(REFUSALS)('links no-embedder for $label to $href', ({ gate, href }) => {
    expect(resolveAppBanner(healthyApp(), { status: 'answered', gate })).toEqual({
      kind: 'no-embedder',
      href,
    })
  })

  it("takes an agent profile's problem before a slot's", () => {
    const app = healthyApp({
      profiles: [NARRATIVE, unset(FAST), HEAVY],
      assignments: {
        suggestion: 'prof_fast',
        'lore-mgmt': 'prof_heavy',
        'wizard-assist': 'prof_fast',
      },
    })
    expect(bannerProblems(app)).toEqual([
      { kind: 'profile', profileId: 'prof_fast' },
      { kind: 'slot', slot: 'classifier' },
    ])
    expect(resolveAppBanner(app, readyGate(app))).toEqual({
      kind: 'profile-errors',
      count: 2,
      href: '/settings?tab=profiles&profileId=prof_fast',
    })
  })

  it("takes the narrative profile's problem before an agent's stored ahead of it", () => {
    const app = healthyApp({ profiles: [unset(HEAVY), unset(NARRATIVE), FAST] })
    expect(resolveAppBanner(app, readyGate(app))).toEqual({
      kind: 'profile-errors',
      count: 2,
      href: '/settings?tab=profiles&profileId=prof_narr',
    })
  })

  it('takes agent profiles in stored order, not by name', () => {
    const app = healthyApp({ profiles: [NARRATIVE, unset(HEAVY), unset(FAST)] })
    expect(bannerProblems(app)).toEqual([
      { kind: 'profile', profileId: 'prof_heavy' },
      { kind: 'profile', profileId: 'prof_fast' },
    ])
    expect(resolveAppBanner(app, readyGate(app))).toEqual({
      kind: 'profile-errors',
      count: 2,
      href: '/settings?tab=profiles&profileId=prof_heavy',
    })
  })

  it('takes slots in LIVE_AGENT_IDS order, linking the first by its slot', () => {
    const app = healthyApp({
      assignments: { classifier: 'prof_fast', 'wizard-assist': 'prof_gone' },
    })
    expect(bannerProblems(app)).toEqual([
      { kind: 'slot', slot: 'suggestion' },
      { kind: 'slot', slot: 'lore-mgmt' },
      { kind: 'slot', slot: 'wizard-assist' },
    ])
    expect(resolveAppBanner(app, readyGate(app))).toEqual({
      kind: 'profile-errors',
      count: 3,
      href: '/settings?tab=profiles&slot=suggestion',
    })
  })
})
