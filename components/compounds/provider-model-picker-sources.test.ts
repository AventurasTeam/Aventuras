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

// C2's merge: an own override key wins over detection, `false` included; a missing key inherits it.
describe('providerSources → capabilities through the merge', () => {
  it('drops a detected flag an override turns off and keeps the rest', () => {
    const provider: ProviderInstance = {
      ...BARE,
      cachedModels: [{ id: 'm-both', capabilities: { reasoning: true, structuredOutput: true } }],
      capabilityOverrides: { 'm-both': { structuredOutput: false } },
    }
    expect(providerSources([provider])[0]?.models).toEqual([
      { id: 'm-both', capabilities: { reasoning: true, structured: false } },
    ])
  })

  it('gives a custom id with no cached entry the flags the user set on it', () => {
    const provider: ProviderInstance = {
      ...BARE,
      customModelIds: ['m-custom'],
      capabilityOverrides: { 'm-custom': { reasoning: true } },
    }
    expect(providerSources([provider])[0]?.models).toEqual([
      { id: 'm-custom', capabilities: { reasoning: true } },
    ])
  })

  it('adds a flag the user set where detection published none', () => {
    const provider: ProviderInstance = {
      ...BARE,
      cachedModels: [{ id: 'm-plain' }],
      capabilityOverrides: { 'm-plain': { structuredOutput: true } },
    }
    expect(providerSources([provider])[0]?.models).toEqual([
      { id: 'm-plain', capabilities: { structured: true } },
    ])
  })

  it('reads no override for a model id that names an Object.prototype member', () => {
    const provider: ProviderInstance = {
      ...BARE,
      customModelIds: ['constructor'],
      capabilityOverrides: {},
    }
    expect(providerSources([provider])[0]?.models).toEqual([
      { id: 'constructor', capabilities: undefined },
    ])
  })
})

// R26: every host fills a generation slot, so an embedding-resolved model is offered nowhere.
describe('providerSources → embedding models are not offered', () => {
  it('marks a detected embedding model not offered and leaves a text model offered', () => {
    const provider: ProviderInstance = {
      ...BARE,
      cachedModels: [{ id: 'm-embed', capabilities: { embedding: true } }, { id: 'm-text' }],
    }
    const models = providerSources([provider])[0]?.models
    expect(models).toEqual([
      { id: 'm-embed', capabilities: {}, offered: false },
      { id: 'm-text', capabilities: undefined },
    ])
    expect(models?.[1]).not.toHaveProperty('offered')
  })

  it('offers a detected embedding model back under an override of embedding: false', () => {
    const provider: ProviderInstance = {
      ...BARE,
      cachedModels: [{ id: 'm-embed', capabilities: { embedding: true } }],
      capabilityOverrides: { 'm-embed': { embedding: false } },
    }
    const models = providerSources([provider])[0]?.models
    expect(models).toEqual([{ id: 'm-embed', capabilities: {} }])
    expect(models?.[0]).not.toHaveProperty('offered')
  })

  it('marks a custom id the user flagged as embedding not offered', () => {
    const provider: ProviderInstance = {
      ...BARE,
      customModelIds: ['m-custom-embed'],
      capabilityOverrides: { 'm-custom-embed': { embedding: true } },
    }
    expect(providerSources([provider])[0]?.models).toEqual([
      { id: 'm-custom-embed', capabilities: {}, offered: false },
    ])
  })
})

describe('providerSources → a favourite the catalog no longer lists', () => {
  const REFRESHED: ProviderInstance = {
    ...BARE,
    cachedAt: FETCHED_AT,
    cachedModels: [{ id: 'm-text', listed: true }],
    favoriteModelIds: ['m-gone-embed', 'm-gone-text'],
    capabilityOverrides: {
      'm-gone-embed': { embedding: true },
      'm-gone-text': { reasoning: true },
    },
  }

  it('names an embedding favourite as not offered without adding a catalog entry', () => {
    const source = providerSources([REFRESHED])[0]
    expect(source?.models).toEqual([{ id: 'm-text', capabilities: undefined }])
    expect(source?.notOfferedIds).toEqual(['m-gone-embed'])
  })

  it('leaves a favourite with no embedding flag out, so it still reads broken', () => {
    const source = providerSources([{ ...REFRESHED, favoriteModelIds: ['m-gone-text'] }])[0]
    expect(source).not.toHaveProperty('notOfferedIds')
  })
})

describe('providerListsModel', () => {
  const LISTED: ProviderInstance = {
    ...BARE,
    cachedAt: FETCHED_AT,
    cachedModels: [{ id: 'm-listed', listed: true }, { id: 'm-left-over' }],
    customModelIds: ['m-custom'],
  }

  it('finds an id the fetched list holds', () => {
    expect(providerListsModel(LISTED, 'm-listed')).toBe(true)
  })

  it('finds a custom id, with or without a fetched list', () => {
    expect(providerListsModel(LISTED, 'm-custom')).toBe(true)
    expect(providerListsModel(PROVIDER, 'm-custom')).toBe(true)
  })

  it('misses an id the provider does not list', () => {
    expect(providerListsModel(PROVIDER, 'm-new')).toBe(false)
  })

  it('tolerates a provider with no catalog and no custom ids', () => {
    expect(providerListsModel(BARE, 'm-narr')).toBe(false)
  })

  it('lets a custom add through for an unflagged entry once a list is stored', () => {
    expect(providerListsModel(LISTED, 'm-left-over')).toBe(false)
  })

  // C10: without a fetched list nothing is listed, so a probed or kept cache entry isn't either.
  it('counts no cached entry as listed without a fetched list', () => {
    expect(providerListsModel(PROVIDER, 'm-narr')).toBe(false)
    expect(providerListsModel({ ...LISTED, cachedAt: undefined }, 'm-left-over')).toBe(false)
    expect(providerListsModel({ ...LISTED, cachedAt: undefined }, 'm-listed')).toBe(false)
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
