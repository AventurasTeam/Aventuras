import { describe, expect, it } from 'vitest'

import { modelSettingsSchema, type ProviderInstance } from '../db'
import { AGENT_IDS } from './agents'
import {
  checkableModelIds,
  hasFetchedModelList,
  PROVIDER_DEFAULTS,
  seedKeepsModel,
  type ProviderTypeDefaults,
  type RoleDefaults,
} from './provider-defaults'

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

// The developer's picks per type: Narrative, Fast tasks, Heavy reasoning.
const SHIPPED_IDS: Record<string, [string, string, string]> = {
  anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
  google: ['gemini-pro-latest', 'gemini-flash-lite-latest', 'gemini-pro-latest'],
  nanogpt: [
    'z-ai/glm-5.3:thinking',
    'deepseek/deepseek-v4-flash-latest',
    'deepseek/deepseek-v4-flash-latest',
  ],
  openai: ['gpt-6.2-sol', 'gpt-6-luna', 'gpt-6.2-sol'],
  openrouter: [
    'z-ai/glm-5.3',
    '~deepseek/deepseek-flash-latest',
    '~deepseek/deepseek-flash-latest',
  ],
}
const SHIPPED_TYPES = Object.keys(SHIPPED_IDS)
const MATRIX = {
  classifier: 'Fast tasks',
  translation: 'Fast tasks',
  suggestion: 'Fast tasks',
  'lore-mgmt': 'Heavy reasoning',
  retrieval: 'Fast tasks',
  'wizard-assist': 'Fast tasks',
}

function entryOf(type: string): ProviderTypeDefaults {
  const entry = PROVIDER_DEFAULTS[type as ProviderInstance['type']]
  if (entry === undefined) throw new Error(`PROVIDER_DEFAULTS holds no ${type} entry`)
  return entry
}

function rolesOf(entry: ProviderTypeDefaults): RoleDefaults[] {
  return [entry.narrative, ...entry.agentProfiles.map((profile) => profile.defaults)]
}

/** A role's call settings: its defaults less the model id. */
function settingsOf(defaults: RoleDefaults): Record<string, unknown> {
  return Object.fromEntries(Object.entries(defaults).filter(([key]) => key !== 'modelId'))
}

describe('seedKeepsModel', () => {
  it.each<[string, string, readonly string[], boolean]>([
    ['keeps every model when there are no checkable ids (R25)', 'm-1', [], true],
    ['keeps a model the ids hold', 'm-1', ['m-0', 'm-1'], true],
    ['drops a model the ids lack', 'm-2', ['m-0', 'm-1'], false],
  ])('%s', (_label, modelId, checkableIds, kept) => {
    expect(seedKeepsModel(modelId, checkableIds)).toBe(kept)
  })
})

describe('PROVIDER_DEFAULTS', () => {
  it('holds an entry for five native types, and none for NVIDIA NIM or OpenAI-compatible', () => {
    expect(Object.keys(PROVIDER_DEFAULTS).sort()).toEqual([
      'anthropic',
      'google',
      'nanogpt',
      'openai',
      'openrouter',
    ])
    expect(PROVIDER_DEFAULTS).not.toHaveProperty('openai-compatible')
    expect(PROVIDER_DEFAULTS).not.toHaveProperty('nvidia-nim')
  })

  it.each(SHIPPED_TYPES)(
    'seeds %s with its ids for Narrative, Fast tasks and Heavy reasoning',
    (type) => {
      const entry = entryOf(type)
      expect(rolesOf(entry).map((role) => role.modelId)).toEqual(SHIPPED_IDS[type])
      expect(entry.agentProfiles.map((profile) => profile.name)).toEqual([
        'Fast tasks',
        'Heavy reasoning',
      ])
    },
  )

  it.each(SHIPPED_TYPES)('sets only reasoning on %s: unset, low, high', (type) => {
    expect(rolesOf(entryOf(type)).map(settingsOf)).toStrictEqual([
      {},
      { reasoning: 'low' },
      { reasoning: 'high' },
    ])
  })

  it.each(SHIPPED_TYPES)(
    'gives every %s role a model id and every agent profile a description',
    (type) => {
      const entry = entryOf(type)
      for (const role of rolesOf(entry)) expect(role.modelId.trim()).not.toBe('')
      for (const profile of entry.agentProfiles) expect(profile.description.trim()).not.toBe('')
    },
  )

  it.each(SHIPPED_TYPES)(
    'assigns every %s agent by the matrix, to a profile in its own entry',
    (type) => {
      const entry = entryOf(type)
      expect(entry.defaultAssignments).toStrictEqual(MATRIX)
      const names = entry.agentProfiles.map((profile) => profile.name)
      for (const agent of AGENT_IDS) expect(names).toContain(entry.defaultAssignments[agent])
    },
  )

  it.each(SHIPPED_TYPES)(
    'names each %s profile once, Narrative included, ignoring case and edge spaces',
    (type) => {
      const folded = ['Narrative', ...entryOf(type).agentProfiles.map((p) => p.name)].map((name) =>
        name.trim().toLowerCase(),
      )
      expect(new Set(folded).size).toBe(folded.length)
    },
  )

  it.each(SHIPPED_TYPES)('holds %s defaults the settings schema accepts as they are', (type) => {
    for (const role of rolesOf(entryOf(type))) {
      expect(modelSettingsSchema.strict().safeParse(settingsOf(role)).success).toBe(true)
    }
  })
})
