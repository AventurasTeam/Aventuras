import { describe, expect, it } from 'vitest'

import type { CachedModel, ProviderInstance } from '@/lib/db'

import {
  nonBlankId,
  parseProviderModelOptionValue,
  providerEmbeddingOptions,
  providerModelOptionValue,
} from './embedder-default-options'

const HOME: ProviderInstance = {
  id: 'prov_home',
  type: 'openai-compatible',
  displayName: 'Home llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}

const OFFICE: ProviderInstance = {
  ...HOME,
  id: 'prov_office',
  displayName: 'Office vLLM',
  endpoint: 'http://10.0.0.5:8000/v1',
}

const ANTHROPIC: ProviderInstance = {
  id: 'prov_anthropic',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-0001',
  favoriteModelIds: [],
  cachedModels: [{ id: 'claude-embed-preview', capabilities: { embedding: true } }],
}

function embedder(id: string): CachedModel {
  return { id, capabilities: { embedding: true } }
}

function home(fields: Partial<ProviderInstance>): ProviderInstance {
  return { ...HOME, ...fields }
}

const labelsOf = (providers: readonly ProviderInstance[]) =>
  providerEmbeddingOptions(providers).map((option) => option.label)

describe('providerEmbeddingOptions', () => {
  it('lists each embedding model under its provider, cached ids before custom ids', () => {
    const provider = home({
      cachedModels: [
        embedder('nomic-embed'),
        { id: 'qwen-chat', capabilities: { reasoning: true } },
      ],
      customModelIds: ['acme/custom-embed'],
      capabilityOverrides: { 'acme/custom-embed': { embedding: true } },
    })
    expect(providerEmbeddingOptions([provider])).toEqual([
      { value: '["prov_home","nomic-embed"]', label: 'nomic-embed', group: 'Home llama.cpp' },
      {
        value: '["prov_home","acme/custom-embed"]',
        label: 'acme/custom-embed',
        group: 'Home llama.cpp',
      },
    ])
  })

  it('offers no row for a blank model id, listed or custom', () => {
    const provider = home({
      cachedModels: [embedder(''), embedder('  '), embedder('nomic-embed')],
      customModelIds: ['', '\t', 'acme/custom-embed'],
      capabilityOverrides: {
        '': { embedding: true },
        '\t': { embedding: true },
        'acme/custom-embed': { embedding: true },
      },
    })
    expect(labelsOf([provider])).toEqual(['nomic-embed', 'acme/custom-embed'])
  })

  it('offers nothing under a blank provider id', () => {
    expect(labelsOf([home({ id: ' ', cachedModels: [embedder('nomic-embed')] })])).toEqual([])
  })

  it('keeps a nonblank id verbatim, inner and outer spaces included', () => {
    const options = providerEmbeddingOptions([
      home({ cachedModels: [embedder('llama3:8b'), embedder('my model'), embedder(' padded ')] }),
    ])
    expect(options.map((option) => option.label)).toEqual(['llama3:8b', 'my model', ' padded '])
    expect(parseProviderModelOptionValue(options[2]!.value)).toEqual({
      providerId: 'prov_home',
      modelId: ' padded ',
    })
  })

  it('offers no group for a provider type that cannot embed', () => {
    const options = providerEmbeddingOptions([
      home({ cachedModels: [embedder('nomic-embed')] }),
      ANTHROPIC,
    ])
    expect(options.map((option) => option.group)).toEqual(['Home llama.cpp'])
  })

  it('offers nothing for an OpenAI-compatible provider with no endpoint', () => {
    expect(labelsOf([home({ endpoint: '', cachedModels: [embedder('nomic-embed')] })])).toEqual([])
  })

  it('hides a detected embedding model the user turned off', () => {
    const provider = home({
      cachedModels: [embedder('retired-embed'), embedder('nomic-embed')],
      capabilityOverrides: { 'retired-embed': { embedding: false } },
    })
    expect(labelsOf([provider])).toEqual(['nomic-embed'])
  })

  it('shows a custom id only with its embedding override', () => {
    const provider = home({
      customModelIds: ['plain-custom', 'embed-custom'],
      capabilityOverrides: { 'embed-custom': { embedding: true } },
    })
    expect(labelsOf([provider])).toEqual(['embed-custom'])
  })

  it('lists an id once per provider when it is both cached and custom', () => {
    const provider = home({
      cachedModels: [embedder('nomic-embed')],
      customModelIds: ['nomic-embed'],
    })
    expect(labelsOf([provider])).toEqual(['nomic-embed'])
  })

  it('lists an id two providers share in both groups, each naming its own provider', () => {
    const options = providerEmbeddingOptions([
      home({ cachedModels: [embedder('nomic-embed')] }),
      { ...OFFICE, cachedModels: [embedder('nomic-embed')] },
    ])
    expect(options).toEqual([
      { value: '["prov_home","nomic-embed"]', label: 'nomic-embed', group: 'Home llama.cpp' },
      { value: '["prov_office","nomic-embed"]', label: 'nomic-embed', group: 'Office vLLM' },
    ])
  })
})

describe('the option value codec', () => {
  it('encodes the pair as a JSON tuple', () => {
    expect(providerModelOptionValue({ providerId: 'prov_home', modelId: 'llama3:8b' })).toBe(
      '["prov_home","llama3:8b"]',
    )
    expect(providerModelOptionValue({ providerId: 'p', modelId: 'a"b' })).toBe('["p","a\\"b"]')
  })

  it.each(['llama3:8b', 'a"b', 'with space'])('round-trips the model id %s', (modelId) => {
    const value = providerModelOptionValue({ providerId: 'prov_home', modelId })
    expect(parseProviderModelOptionValue(value)).toEqual({ providerId: 'prov_home', modelId })
  })

  it('keeps two pairs apart whose ids hold a colon', () => {
    expect(providerModelOptionValue({ providerId: 'p', modelId: 'a:b' })).not.toBe(
      providerModelOptionValue({ providerId: 'p:a', modelId: 'b' }),
    )
  })

  it.each([
    '',
    'llama3:8b',
    'null',
    '["prov_home"]',
    '["prov_home","m","x"]',
    '[1,"m"]',
    '{"providerId":"p","modelId":"m"}',
    '["","m"]',
    '["p",""]',
    '["p"," "]',
    '["p","\\t\\n"]',
    '[" ","m"]',
  ])('reads %s as no pick', (value) => {
    expect(parseProviderModelOptionValue(value)).toBeNull()
  })
})

describe('nonBlankId', () => {
  it.each(['a', 'llama3:8b', 'with space', ' padded '])('accepts %j', (id) => {
    expect(nonBlankId(id)).toBe(true)
  })

  it.each(['', ' ', '\t\n', null, undefined])('refuses %j', (id) => {
    expect(nonBlankId(id)).toBe(false)
  })
})
