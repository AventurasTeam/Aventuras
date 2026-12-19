// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  DEFAULT_NARRATIVE_PROFILE_ID,
  type ModelProfile,
  type ProviderInstance,
} from '@/lib/db'
import { installedModel } from '@/lib/embedder/__tests__/installed-fixtures'
import { hydrateAppSettings, resetAllStores, type InstalledModelsState } from '@/lib/stores'

import { useAppBanner } from './use-app-banner'

// expo-router's focus effect over a plain effect; `refocus` runs the latest one again, as a return
// to the story list does.
const focus = vi.hoisted(() => ({ refocus: () => {} }))
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react')
  return {
    useFocusEffect: (effect: () => void) => {
      focus.refocus = effect
      useEffect(effect, [effect])
    },
  }
})

const listing = vi.hoisted(() => ({
  state: { status: 'loading' } as InstalledModelsState,
  refresh: vi.fn<() => void>(),
}))
vi.mock('@/hooks/use-installed-models', () => ({
  useInstalledModels: () => ({ state: listing.state, refresh: listing.refresh }),
}))

const MINILM = 'Xenova/all-MiniLM-L6-v2'
const READY: InstalledModelsState = { status: 'ready', models: [installedModel(MINILM)] }

const OPENROUTER: ProviderInstance = {
  id: 'prov_or',
  type: 'openrouter',
  displayName: 'OpenRouter',
  apiKey: 'sk-or-test',
  favoriteModelIds: [],
}
const ON_OPENROUTER = { providerId: 'prov_or', modelId: 'm-chat' }
const NARRATIVE: ModelProfile = {
  id: DEFAULT_NARRATIVE_PROFILE_ID,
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
const ASSIGNED: Record<string, string> = {
  classifier: 'prof_fast',
  suggestion: 'prof_fast',
  'lore-mgmt': 'prof_fast',
  'wizard-assist': 'prof_fast',
}

/** A provider, sound profiles and slots, and a local default: only the embedder is left to decide. */
const CONFIGURED: Partial<typeof APP_SETTINGS_DEFAULTS> = {
  providers: [OPENROUTER],
  profiles: [NARRATIVE, FAST],
  assignments: ASSIGNED,
  embeddingModelId: MINILM,
  defaultStorySettings: {
    ...APP_SETTINGS_DEFAULTS.defaultStorySettings,
    embeddingBackend: 'local',
  },
}

async function seed(over: Partial<typeof APP_SETTINGS_DEFAULTS> = {}): Promise<void> {
  const result = await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, ...over }))
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

beforeEach(async () => {
  resetAllStores()
  listing.state = { status: 'loading' }
  listing.refresh.mockClear()
  await seed()
})

afterEach(cleanup)

describe('useAppBanner', () => {
  it('names a missing provider first, linking Providers', () => {
    const { result } = renderHook(() => useAppBanner())
    expect(result.current).toEqual({
      message: 'AI generation not configured.',
      ctaLabel: 'Set up a provider →',
      href: '/settings?tab=providers',
    })
  })

  it('rescans the installed models on every focus', () => {
    renderHook(() => useAppBanner())
    expect(listing.refresh).toHaveBeenCalledTimes(1)
    act(() => focus.refocus())
    expect(listing.refresh).toHaveBeenCalledTimes(2)
  })

  it('waits on the listing for a local default, and clears once a return finds it installed', async () => {
    await seed(CONFIGURED)
    const { result, rerender } = renderHook(() => useAppBanner())
    expect(result.current).toBeNull()

    listing.state = { status: 'ready', models: [] }
    rerender()
    expect(result.current).toEqual({
      message: 'Memory not configured — set up an embedder to create stories.',
      ctaLabel: 'Open settings →',
      href: '/settings?tab=embedding-models',
    })

    listing.state = READY
    act(() => focus.refocus())
    rerender()
    expect(listing.refresh).toHaveBeenCalledTimes(2)
    expect(result.current).toBeNull()
  })

  it('holds every banner while the first listing runs, and shows profile errors once it fails', async () => {
    await seed({ ...CONFIGURED, profiles: [{ ...NARRATIVE, modelRef: undefined }, FAST] })
    const { result, rerender } = renderHook(() => useAppBanner())
    expect(result.current).toBeNull()

    listing.state = { status: 'error', message: 'listing failed' }
    rerender()
    expect(result.current?.message).toBe('1 problem in Profiles needs attention.')
  })

  it('reads a provider default without waiting for the listing', async () => {
    const noEndpoint: ProviderInstance = {
      id: 'prov_oc',
      type: 'openai-compatible',
      displayName: 'Local',
      apiKey: '',
      favoriteModelIds: [],
    }
    await seed({
      ...CONFIGURED,
      providers: [OPENROUTER, noEndpoint],
      embeddingModelId: 'text-embedding-3-small',
      embeddingProviderId: 'prov_oc',
      defaultStorySettings: {
        ...APP_SETTINGS_DEFAULTS.defaultStorySettings,
        embeddingBackend: 'provider',
      },
    })
    const { result } = renderHook(() => useAppBanner())
    expect(result.current?.href).toBe('/settings?tab=providers')
  })

  it('counts profile errors through the plurals and follows a settings write', async () => {
    listing.state = READY
    await seed({ ...CONFIGURED, profiles: [{ ...NARRATIVE, modelRef: undefined }, FAST] })
    const { result } = renderHook(() => useAppBanner())
    expect(result.current).toEqual({
      message: '1 problem in Profiles needs attention.',
      ctaLabel: 'Open settings →',
      href: `/settings?tab=profiles&profileId=${DEFAULT_NARRATIVE_PROFILE_ID}`,
    })

    await act(async () => {
      await seed({
        ...CONFIGURED,
        profiles: [{ ...NARRATIVE, modelRef: undefined }, FAST],
        assignments: {
          suggestion: 'prof_fast',
          'lore-mgmt': 'prof_fast',
          'wizard-assist': 'prof_fast',
        },
      })
    })
    expect(result.current?.message).toBe('2 problems in Profiles need attention.')
  })
})
