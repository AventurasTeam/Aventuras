import { describe, expect, it } from 'vitest'

import type { ProviderInstance } from '../db'
import { checkableModelIds, hasFetchedModelList, PROVIDER_DEFAULTS } from './provider-defaults'

type ListState = Pick<ProviderInstance, 'cachedAt' | 'cachedModels' | 'customModelIds'>

describe('hasFetchedModelList', () => {
  it.each<[string, ListState, boolean]>([
    ['false with cachedAt unset', { cachedModels: [{ id: 'm-1', listed: true }] }, false],
    ['false with cachedAt set and no cached models', { cachedAt: 1 }, false],
    ['false with cachedAt set and an empty cache', { cachedAt: 1, cachedModels: [] }, false],
    [
      "false with cachedAt set and the only entry a custom id's, unflagged",
      { cachedAt: 1, cachedModels: [{ id: 'c-1' }], customModelIds: ['c-1'] },
      false,
    ],
    [
      "false with cachedAt set and the only entry a probe's, unflagged",
      {
        cachedAt: 1,
        cachedModels: [{ id: 'e-1', capabilities: { embedding: true, embeddingDim: 768 } }],
      },
      false,
    ],
    [
      'false with cachedAt set and only unflagged entries no custom id names',
      { cachedAt: 1, cachedModels: [{ id: 'm-1' }, { id: 'm-2' }] },
      false,
    ],
    [
      'true with the only entry a listed id that is also a custom id, flagged by the fetch',
      {
        cachedAt: 1,
        cachedModels: [{ id: 'm-1', capabilities: { contextWindow: 8192 }, listed: true }],
        customModelIds: ['m-1'],
      },
      true,
    ],
    [
      'true with cachedAt set and one flagged entry beside an unflagged custom one',
      {
        cachedAt: 1,
        cachedModels: [{ id: 'c-1' }, { id: 'm-1', listed: true }],
        customModelIds: ['c-1'],
      },
      true,
    ],
    [
      'true with cachedAt 0, a stored timestamp',
      { cachedAt: 0, cachedModels: [{ id: 'm-1', listed: true }] },
      true,
    ],
  ])('%s', (_label, provider, expected) => {
    expect(hasFetchedModelList(provider)).toBe(expected)
  })
})

describe('checkableModelIds', () => {
  it.each<[string, ListState, string[]]>([
    [
      'none without a fetched list, custom ids and unflagged entries stored',
      { cachedModels: [{ id: 'm-1', listed: true }, { id: 'c-1' }], customModelIds: ['c-1'] },
      [],
    ],
    [
      'none after a fetch that listed nothing, a custom id stored',
      { cachedAt: 1, cachedModels: [{ id: 'c-1' }], customModelIds: ['c-1'] },
      [],
    ],
    [
      'the flagged entries and the custom ids, each id once',
      {
        cachedAt: 1,
        cachedModels: [
          { id: 'm-1', listed: true },
          { id: 'm-2', listed: true },
        ],
        customModelIds: ['m-2', 'c-1'],
      },
      ['m-1', 'm-2', 'c-1'],
    ],
    [
      "not a probe's unflagged entry or a removed custom id's leftover",
      {
        cachedAt: 1,
        cachedModels: [
          { id: 'm-1', listed: true },
          { id: 'e-1', capabilities: { embedding: true, embeddingDim: 768 } },
          { id: 'c-gone' },
        ],
        customModelIds: ['c-1'],
      },
      ['m-1', 'c-1'],
    ],
  ])('%s', (_label, provider, expected) => {
    expect(checkableModelIds(provider)).toEqual(expected)
  })
})

describe('PROVIDER_DEFAULTS', () => {
  it('ships with no entry', () => {
    expect(PROVIDER_DEFAULTS).toEqual({})
  })
})
