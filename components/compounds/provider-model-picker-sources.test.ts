import { describe, expect, it } from 'vitest'

import type { ProviderInstance } from '@/lib/db'

import {
  providerFavorites,
  providerListsModel,
  providerSources,
} from './provider-model-picker-sources'

const PROVIDER: ProviderInstance = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  favoriteModelIds: ['m-fav'],
  cachedModels: [{ id: 'm-narr', capabilities: { structuredOutput: true } }, { id: 'm-fav' }],
  customModelIds: ['m-custom'],
}
const BARE: ProviderInstance = {
  id: 'prov-2',
  type: 'openai',
  displayName: 'Bare',
  apiKey: '',
  favoriteModelIds: [],
}
const FETCHED_AT = 1_765_000_000_000

describe('providerSources', () => {
  it('lists cached and custom ids per provider with capability flags mapped', () => {
    expect(providerSources([PROVIDER])).toEqual([
      {
        id: 'prov-1',
        name: 'Local',
        models: [
          { id: 'm-narr', capabilities: { structured: true } },
          { id: 'm-fav', capabilities: undefined },
          { id: 'm-custom', capabilities: undefined },
        ],
        hasFetchedList: false,
      },
    ])
  })

  it('lists a model once when a refreshed catalog also carries a custom id', () => {
    const refreshed: ProviderInstance = {
      ...PROVIDER,
      cachedModels: [{ id: 'm-narr', capabilities: { reasoning: true } }],
      customModelIds: ['m-narr', 'm-custom', 'm-custom'],
    }
    expect(providerSources([refreshed])[0]?.models).toEqual([
      { id: 'm-narr', capabilities: { reasoning: true } },
      { id: 'm-custom', capabilities: undefined },
    ])
  })

  it('tolerates a provider with no catalog and no custom ids', () => {
    expect(providerSources([BARE])).toEqual([
      { id: 'prov-2', name: 'Bare', models: [], hasFetchedList: false },
    ])
  })

  it('collects favorites as refs', () => {
    expect(providerFavorites([PROVIDER])).toEqual([{ providerId: 'prov-1', modelId: 'm-fav' }])
  })
})

// R25: only a stored catalog fetch lets the picker mark a model as missing from it.
describe('providerSources → hasFetchedList', () => {
  const fetchedListOf = (provider: ProviderInstance) =>
    providerSources([provider])[0]?.hasFetchedList

  it('is true for cachedAt set and one entry flagged listed', () => {
    expect(
      fetchedListOf({
        ...BARE,
        cachedAt: FETCHED_AT,
        cachedModels: [{ id: 'm-listed', listed: true }, { id: 'm-probed' }],
      }),
    ).toBe(true)
  })

  it('is false with no cached entries', () => {
    expect(fetchedListOf({ ...BARE, cachedAt: FETCHED_AT, cachedModels: [] })).toBe(false)
  })

  it('is false when no cached entry is flagged listed', () => {
    expect(
      fetchedListOf({
        ...BARE,
        cachedAt: FETCHED_AT,
        cachedModels: [{ id: 'm-kept' }, { id: 'm-probed' }],
      }),
    ).toBe(false)
  })

  it('is false with custom ids only', () => {
    expect(fetchedListOf({ ...BARE, customModelIds: ['m-custom'] })).toBe(false)
  })

  it('is false for a cache holding only a probed entry and no cachedAt', () => {
    expect(
      fetchedListOf({
        ...BARE,
        cachedModels: [{ id: 'm-probed', capabilities: { embedding: true } }],
      }),
    ).toBe(false)
  })
})

describe('providerListsModel', () => {
  it('finds an id in the catalog', () => {
    expect(providerListsModel(PROVIDER, 'm-narr')).toBe(true)
  })

  it('finds an id among the custom ids', () => {
    expect(providerListsModel(PROVIDER, 'm-custom')).toBe(true)
  })

  it('misses an id the provider does not list', () => {
    expect(providerListsModel(PROVIDER, 'm-new')).toBe(false)
  })

  it('tolerates a provider with no catalog and no custom ids', () => {
    expect(providerListsModel(BARE, 'm-narr')).toBe(false)
  })

  it('lets a custom add through for an unflagged entry once a list is stored', () => {
    const provider: ProviderInstance = {
      ...BARE,
      cachedAt: FETCHED_AT,
      cachedModels: [{ id: 'm-listed', listed: true }, { id: 'm-left-over' }],
    }
    expect(providerListsModel(provider, 'm-listed')).toBe(true)
    expect(providerListsModel(provider, 'm-left-over')).toBe(false)
    expect(providerListsModel({ ...provider, cachedAt: undefined }, 'm-left-over')).toBe(true)
  })
})

// With a fetched list the picker offers what the card checks (checkableModelIds): flagged entries
// and custom ids, so a card and its trigger never disagree.
describe('providerSources → the listed ids', () => {
  it("drops a cached entry no fetch flagged once a list is stored, keeping a custom id's flags", () => {
    const provider: ProviderInstance = {
      ...BARE,
      cachedAt: FETCHED_AT,
      cachedModels: [
        { id: 'm-listed', listed: true, capabilities: { reasoning: true } },
        { id: 'm-left-over' },
        { id: 'm-custom', capabilities: { reasoning: false, structuredOutput: true } },
      ],
      customModelIds: ['m-custom'],
    }
    expect(providerSources([provider])[0]?.models).toEqual([
      { id: 'm-listed', capabilities: { reasoning: true } },
      { id: 'm-custom', capabilities: { reasoning: false, structured: true } },
    ])
  })

  it('keeps every cached entry while no list is stored', () => {
    const provider: ProviderInstance = {
      ...BARE,
      cachedModels: [{ id: 'm-probed' }],
      customModelIds: ['m-custom'],
    }
    expect(providerSources([provider])[0]?.models).toEqual([
      { id: 'm-probed', capabilities: undefined },
      { id: 'm-custom', capabilities: undefined },
    ])
  })
})
