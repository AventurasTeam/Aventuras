import { describe, expect, expectTypeOf, it } from 'vitest'

import {
  providerCapabilitiesSchema,
  type CapabilityOverride,
  type ProviderCapabilities,
  type ProviderInstance,
} from '../db'
import { resolveModelCapabilities, type ModelCapabilities } from './model-capabilities'

describe('ModelCapabilities', () => {
  it('is the cached shape with the override keys over it', () => {
    expectTypeOf<ModelCapabilities>().toEqualTypeOf<ProviderCapabilities & CapabilityOverride>()
  })

  it('leaves maxInputTokens to the override: the cache schema has no such key', () => {
    expectTypeOf<ProviderCapabilities>().not.toHaveProperty('maxInputTokens')
    expect(providerCapabilitiesSchema.parse({ maxInputTokens: 512, contextWindow: 8192 })).toEqual({
      contextWindow: 8192,
    })
  })
})

describe('resolveModelCapabilities', () => {
  const mockProviders: ProviderInstance[] = [
    {
      id: 'prov-1',
      type: 'anthropic',
      displayName: 'Anthropic',
      apiKey: 'key-1',
      favoriteModelIds: [],
      cachedModels: [
        {
          id: 'claude-3-5-sonnet',
          capabilities: {
            reasoning: true,
            structuredOutput: true,
          },
        },
        {
          id: 'claude-3-haiku',
          capabilities: {
            toolCalling: false,
          },
        },
        {
          id: 'claude-no-caps',
        },
      ],
    },
    {
      id: 'prov-2',
      type: 'openai',
      displayName: 'OpenAI',
      apiKey: 'key-2',
      favoriteModelIds: [],
    },
  ]

  it('returns capabilities when provider and model match and capabilities exist', () => {
    const caps = resolveModelCapabilities('prov-1', 'claude-3-5-sonnet', mockProviders)
    expect(caps).toEqual({
      reasoning: true,
      structuredOutput: true,
    })
  })

  it('returns capabilities holding an explicit false', () => {
    const caps = resolveModelCapabilities('prov-1', 'claude-3-haiku', mockProviders)
    expect(caps).toEqual({
      toolCalling: false,
    })
  })

  it('returns undefined when model has no capabilities', () => {
    const caps = resolveModelCapabilities('prov-1', 'claude-no-caps', mockProviders)
    expect(caps).toBeUndefined()
  })

  it('returns undefined when modelId is not found in provider cachedModels', () => {
    const caps = resolveModelCapabilities('prov-1', 'unknown-model', mockProviders)
    expect(caps).toBeUndefined()
  })

  it('returns undefined when providerId is not found', () => {
    const caps = resolveModelCapabilities('unknown-prov', 'claude-3-5-sonnet', mockProviders)
    expect(caps).toBeUndefined()
  })

  it('returns undefined when provider has no cachedModels', () => {
    const caps = resolveModelCapabilities('prov-2', 'gpt-4o', mockProviders)
    expect(caps).toBeUndefined()
  })
})

describe('resolveModelCapabilities — the override merge', () => {
  function provider(fields: Partial<ProviderInstance>): ProviderInstance {
    return {
      id: 'prov-1',
      type: 'openai-compatible',
      displayName: 'Local',
      apiKey: 'k',
      favoriteModelIds: [],
      ...fields,
    }
  }

  it("lets an override's explicit false beat a detected true", () => {
    const providers = [
      provider({
        cachedModels: [{ id: 'm', capabilities: { toolCalling: true, reasoning: true } }],
        capabilityOverrides: { m: { toolCalling: false } },
      }),
    ]
    expect(resolveModelCapabilities('prov-1', 'm', providers)).toEqual({
      toolCalling: false,
      reasoning: true,
    })
  })

  it('inherits detection for every key the override lacks', () => {
    const providers = [
      provider({
        cachedModels: [
          {
            id: 'm',
            capabilities: { structuredOutput: true, contextWindow: 8192, embeddingDim: 768 },
          },
        ],
        capabilityOverrides: { m: { reasoning: true } },
      }),
    ]
    expect(resolveModelCapabilities('prov-1', 'm', providers)).toEqual({
      structuredOutput: true,
      contextWindow: 8192,
      embeddingDim: 768,
      reasoning: true,
    })
  })

  it('resolves a custom id with only an override to the override', () => {
    const providers = [
      provider({
        cachedModels: [{ id: 'listed', capabilities: { embedding: false } }],
        customModelIds: ['my-embed'],
        capabilityOverrides: { 'my-embed': { embedding: true, maxInputTokens: 512 } },
      }),
    ]
    expect(resolveModelCapabilities('prov-1', 'my-embed', providers)).toEqual({
      embedding: true,
      maxInputTokens: 512,
    })
  })

  it('applies an override to a cached entry that has no capabilities object', () => {
    const providers = [
      provider({ cachedModels: [{ id: 'm' }], capabilityOverrides: { m: { toolCalling: true } } }),
    ]
    expect(resolveModelCapabilities('prov-1', 'm', providers)).toEqual({ toolCalling: true })
  })

  it('resolves an unknown provider to undefined, whatever another provider overrides', () => {
    const providers = [provider({ capabilityOverrides: { m: { toolCalling: false } } })]
    expect(resolveModelCapabilities('prov-gone', 'm', providers)).toBeUndefined()
  })

  it('resolves a model with neither a cached entry nor an override to undefined', () => {
    const providers = [
      provider({
        cachedModels: [{ id: 'other', capabilities: { reasoning: true } }],
        capabilityOverrides: { other: { toolCalling: true } },
      }),
    ]
    expect(resolveModelCapabilities('prov-1', 'm', providers)).toBeUndefined()
  })

  it("never reads an inherited key as a model's override", () => {
    const providers = [provider({ capabilityOverrides: { m: { reasoning: true } } })]
    expect(resolveModelCapabilities('prov-1', 'constructor', providers)).toBeUndefined()
    expect(resolveModelCapabilities('prov-1', 'toString', providers)).toBeUndefined()
  })
})
