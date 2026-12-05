import { describe, expect, it } from 'vitest'

import type { ProviderInstance } from '../db'
import { hasFetchedModelList, PROVIDER_DEFAULTS } from './provider-defaults'

type ListState = Pick<ProviderInstance, 'cachedAt' | 'cachedModels' | 'customModelIds'>

describe('hasFetchedModelList', () => {
  it.each<[string, ListState, boolean]>([
    ['false with cachedAt unset', { cachedModels: [{ id: 'm-1' }] }, false],
    ['false with cachedAt set and no cached models', { cachedAt: 1 }, false],
    ['false with cachedAt set and an empty cache', { cachedAt: 1, cachedModels: [] }, false],
    [
      'false with cachedAt set and the only cached entry a custom id',
      { cachedAt: 1, cachedModels: [{ id: 'c-1' }], customModelIds: ['c-1'] },
      false,
    ],
    [
      'false with the only entry a listed id that is also a custom id',
      {
        cachedAt: 1,
        cachedModels: [{ id: 'm-1', capabilities: { contextWindow: 8192 } }],
        customModelIds: ['m-1'],
      },
      false,
    ],
    [
      'true with cachedAt set and one cached id that is not a custom id',
      { cachedAt: 1, cachedModels: [{ id: 'c-1' }, { id: 'm-1' }], customModelIds: ['c-1'] },
      true,
    ],
    [
      'true with cachedAt 0, a stored timestamp',
      { cachedAt: 0, cachedModels: [{ id: 'm-1' }] },
      true,
    ],
  ])('%s', (_label, provider, expected) => {
    expect(hasFetchedModelList(provider)).toBe(expected)
  })
})

describe('PROVIDER_DEFAULTS', () => {
  it('ships with no entry', () => {
    expect(PROVIDER_DEFAULTS).toEqual({})
  })
})
