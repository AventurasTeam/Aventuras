import { describe, expect, it } from 'vitest'
import { ZodError } from 'zod'

import {
  AGENT_IDS,
  hasFetchedModelList,
  type CatalogEntry,
  type ProviderDefaultsTable,
} from '@/lib/ai'

import {
  buildOnboardingProvider,
  onboardingNarrativeModel,
  onboardingSeedTable,
  singleChatModelId,
  singleModelDefaults,
  type OnboardingProviderInput,
} from './onboarding-values'

const FETCHED_AT = Date.UTC(2026, 11, 18, 9)
const CHAT: CatalogEntry = { id: 'chat-a', contextWindow: 131_072, toolCalling: true }
const CHAT_B: CatalogEntry = { id: 'chat-b' }
const EMBED: CatalogEntry = { id: 'text-embed-1', embedding: true }

// Ids the shipped table lacks, so a model named from it came from this table.
const FIXTURE_TABLE: ProviderDefaultsTable = {
  openrouter: { narrative: { modelId: 'fx/narrative' }, agentProfiles: [], defaultAssignments: {} },
}

const listed = (...entries: CatalogEntry[]) => ({ entries, at: FETCHED_AT })

function compatible(
  fetched: OnboardingProviderInput['fetched'],
  overrides: Partial<OnboardingProviderInput> = {},
): OnboardingProviderInput {
  return {
    id: 'prov-onb',
    type: 'openai-compatible',
    apiKey: 'sk-onboarding',
    endpoint: 'http://localhost:11434/v1',
    fetched,
    ...overrides,
  }
}

function native(entries: readonly CatalogEntry[] | null): OnboardingProviderInput {
  return {
    id: 'prov-onb',
    type: 'openrouter',
    apiKey: 'sk-or-onboarding',
    fetched: entries === null ? null : { entries, at: FETCHED_AT },
  }
}

describe('buildOnboardingProvider', () => {
  it('builds the typed value with the fetched list as its cache, every entry listed, at the fetch time', () => {
    const provider = buildOnboardingProvider(
      compatible(listed(CHAT, EMBED)),
      'OpenAI-compatible',
      null,
    )

    expect(provider).toStrictEqual({
      id: 'prov-onb',
      type: 'openai-compatible',
      displayName: 'OpenAI-compatible',
      apiKey: 'sk-onboarding',
      endpoint: 'http://localhost:11434/v1',
      favoriteModelIds: [],
      cachedModels: [
        { id: 'chat-a', capabilities: { contextWindow: 131_072, toolCalling: true }, listed: true },
        { id: 'text-embed-1', capabilities: { embedding: true }, listed: true },
      ],
      cachedAt: FETCHED_AT,
    })
    expect(hasFetchedModelList(provider)).toBe(true)
  })

  it('trims the OpenAI-compatible endpoint', () => {
    const provider = buildOnboardingProvider(
      compatible(listed(CHAT), { endpoint: '  http://localhost:11434/v1  ' }),
      'Local',
      null,
    )

    expect(provider.endpoint).toBe('http://localhost:11434/v1')
  })

  it('stores no endpoint for a native type', () => {
    const provider = buildOnboardingProvider(
      { ...native([CHAT]), endpoint: 'http://ignored.test/v1' },
      'OpenRouter',
      null,
    )

    expect(provider.type).toBe('openrouter')
    expect(Object.hasOwn(provider, 'endpoint')).toBe(false)
  })

  it('stores neither a list nor cachedAt after a failed fetch', () => {
    const provider = buildOnboardingProvider(compatible(null), 'Local', null)

    expect(provider).toStrictEqual({
      id: 'prov-onb',
      type: 'openai-compatible',
      displayName: 'Local',
      apiKey: 'sk-onboarding',
      endpoint: 'http://localhost:11434/v1',
      favoriteModelIds: [],
    })
    expect(hasFetchedModelList(provider)).toBe(false)
  })

  it("puts a probed dimension on the listed model's entry, which stays listed", () => {
    const provider = buildOnboardingProvider(compatible(listed(CHAT, EMBED)), 'Local', {
      modelId: 'text-embed-1',
      dim: 768,
    })

    expect(provider.cachedModels).toStrictEqual([
      { id: 'chat-a', capabilities: { contextWindow: 131_072, toolCalling: true }, listed: true },
      { id: 'text-embed-1', capabilities: { embedding: true, embeddingDim: 768 }, listed: true },
    ])
  })

  it("keeps the probed model's other detected capabilities beside the dimension", () => {
    const provider = buildOnboardingProvider(
      compatible(listed(CHAT, { id: 'text-embed-1', embedding: true, contextWindow: 8192 })),
      'Local',
      { modelId: 'text-embed-1', dim: 768 },
    )

    expect(provider.cachedModels).toStrictEqual([
      { id: 'chat-a', capabilities: { contextWindow: 131_072, toolCalling: true }, listed: true },
      {
        id: 'text-embed-1',
        capabilities: { embedding: true, contextWindow: 8192, embeddingDim: 768 },
        listed: true,
      },
    ])
  })

  it('appends a probed model the list lacks, unlisted', () => {
    const provider = buildOnboardingProvider(compatible(listed(CHAT, EMBED)), 'Local', {
      modelId: 'other-embed',
      dim: 1024,
    })

    expect(provider.cachedModels).toStrictEqual([
      { id: 'chat-a', capabilities: { contextWindow: 131_072, toolCalling: true }, listed: true },
      { id: 'text-embed-1', capabilities: { embedding: true }, listed: true },
      { id: 'other-embed', capabilities: { embedding: true, embeddingDim: 1024 } },
    ])
    expect(provider.cachedAt).toBe(FETCHED_AT)
  })

  it('keeps a probed dimension after a failed fetch, alone and with no cachedAt', () => {
    const provider = buildOnboardingProvider(compatible(null), 'Local', {
      modelId: 'text-embed-1',
      dim: 768,
    })

    expect(provider.cachedModels).toStrictEqual([
      { id: 'text-embed-1', capabilities: { embedding: true, embeddingDim: 768 } },
    ])
    expect(Object.hasOwn(provider, 'cachedAt')).toBe(false)
    expect(hasFetchedModelList(provider)).toBe(false)
  })

  it('throws a ZodError for a key that cannot go on the wire', () => {
    expect(() =>
      buildOnboardingProvider(
        compatible(listed(CHAT), { apiKey: 'sk-onboarding\n' }),
        'Local',
        null,
      ),
    ).toThrow(ZodError)
  })

  it('throws a ZodError for a dimension the schema refuses', () => {
    expect(() =>
      buildOnboardingProvider(compatible(listed(EMBED)), 'Local', {
        modelId: 'text-embed-1',
        dim: 0,
      }),
    ).toThrow(ZodError)
  })
})

describe('singleChatModelId', () => {
  it.each<[string, readonly CatalogEntry[], string | null]>([
    ['one chat model', [CHAT], 'chat-a'],
    ['one chat model beside one embedding model', [EMBED, CHAT], 'chat-a'],
    ['two chat models', [CHAT, CHAT_B], null],
    ['only embedding models', [EMBED], null],
    ['no models', [], null],
  ])('%s', (_label, entries, expected) => {
    expect(singleChatModelId(entries)).toBe(expected)
  })
})

describe('singleModelDefaults', () => {
  it('puts the narrative and Default on the model, and every registry agent on Default', () => {
    expect(singleModelDefaults('openai-compatible', 'chat-a')).toStrictEqual({
      'openai-compatible': {
        narrative: { modelId: 'chat-a' },
        agentProfiles: [
          {
            name: 'Default',
            description: 'One model for every task',
            defaults: { modelId: 'chat-a' },
          },
        ],
        defaultAssignments: Object.fromEntries(AGENT_IDS.map((agent) => [agent, 'Default'])),
      },
    })
  })
})

describe('onboardingSeedTable', () => {
  it('takes the one-model table for an OpenAI-compatible list with one chat model', () => {
    expect(onboardingSeedTable(compatible(listed(CHAT, EMBED)), FIXTURE_TABLE)).toStrictEqual(
      singleModelDefaults('openai-compatible', 'chat-a'),
    )
  })

  it.each<[string, OnboardingProviderInput]>([
    ['an OpenAI-compatible list of two chat models', compatible(listed(CHAT, CHAT_B))],
    ['an OpenAI-compatible list of embedding models only', compatible(listed(EMBED))],
    ['an empty OpenAI-compatible list', compatible(listed())],
    ['a failed OpenAI-compatible fetch', compatible(null)],
    ['a native type whose list holds one chat model', native([CHAT])],
  ])('passes the table through for %s', (_label, input) => {
    expect(onboardingSeedTable(input, FIXTURE_TABLE)).toBe(FIXTURE_TABLE)
  })
})

describe('onboardingNarrativeModel', () => {
  it.each<[string, OnboardingProviderInput, string | null]>([
    ['a native default the list holds', native([{ id: 'fx/narrative' }, CHAT]), 'fx/narrative'],
    ['a native default the list lacks', native([CHAT]), null],
    ['a native type with no fetched list (R25)', native(null), 'fx/narrative'],
    ['a native type whose list came back empty (R25)', native([]), 'fx/narrative'],
    ['a type with no entry', { ...native([CHAT]), type: 'nvidia-nim' }, null],
    ['an OpenAI-compatible list of one chat model', compatible(listed(CHAT, EMBED)), 'chat-a'],
    ['an OpenAI-compatible list of two chat models', compatible(listed(CHAT, CHAT_B)), null],
  ])('%s', (_label, input, expected) => {
    expect(onboardingNarrativeModel(input, FIXTURE_TABLE)).toBe(expected)
  })
})
