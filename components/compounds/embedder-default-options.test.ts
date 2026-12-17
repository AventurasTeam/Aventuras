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

  describe('when two providers share a display name', () => {
    const groupsOf = (providers: readonly ProviderInstance[]) => [
      ...new Set(providerEmbeddingOptions(providers).map((option) => option.group)),
    ]
    const twin = (fields: Partial<ProviderInstance>) =>
      home({ displayName: 'llama.cpp', cachedModels: [embedder('nomic-embed')], ...fields })

    it('suffixes each colliding group with its endpoint host and port', () => {
      expect(
        groupsOf([
          twin({ id: 'a', endpoint: 'http://localhost:1234/v1' }),
          twin({ id: 'b', endpoint: 'https://gpu.example.com/v1/' }),
        ]),
      ).toEqual(['llama.cpp (localhost:1234)', 'llama.cpp (gpu.example.com)'])
    })

    it('leaves a unique name unsuffixed beside a colliding pair', () => {
      expect(
        groupsOf([
          twin({ id: 'a', endpoint: 'http://one.test/v1' }),
          twin({ id: 'b', endpoint: 'http://two.test/v1' }),
          twin({ id: 'c', displayName: 'Office vLLM', endpoint: 'http://three.test/v1' }),
        ]),
      ).toEqual(['llama.cpp (one.test)', 'llama.cpp (two.test)', 'Office vLLM'])
    })

    it('shows no credentials, path, query or fragment of the endpoint', () => {
      expect(
        groupsOf([
          twin({ id: 'a', endpoint: 'http://user:pa55@secret.test:8080/v1?key=sk-123#frag' }),
          twin({ id: 'b', endpoint: 'http://other.test/v1' }),
        ]),
      ).toEqual(['llama.cpp (secret.test:8080)', 'llama.cpp (other.test)'])
    })

    it.each([
      ['http://h.test?key=sk-1', 'llama.cpp (h.test)'],
      ['http://h.test#frag', 'llama.cpp (h.test)'],
      ['http://h.test:9?k=1', 'llama.cpp (h.test:9)'],
    ])('stops the host at a query or fragment with no path, in %s', (endpoint, group) => {
      expect(
        groupsOf([
          twin({ id: 'a', endpoint }),
          twin({ id: 'b', endpoint: 'http://other.test/v1' }),
        ])[0],
      ).toBe(group)
    })

    it('falls back to the provider type for an endpoint with no host', () => {
      expect(
        groupsOf([
          twin({ id: 'a', endpoint: 'not a url' }),
          twin({ id: 'b', endpoint: 'http://other.test/v1' }),
        ]),
      ).toEqual(['llama.cpp (openai-compatible)', 'llama.cpp (other.test)'])
    })

    it('counts only the providers the picker lists', () => {
      expect(
        groupsOf([
          twin({ id: 'a', endpoint: 'http://one.test/v1' }),
          { ...ANTHROPIC, displayName: 'llama.cpp' },
        ]),
      ).toEqual(['llama.cpp'])
    })

    it('does not suffix a name whose twin offers no embedding model', () => {
      expect(
        groupsOf([
          twin({ id: 'a', endpoint: 'http://one.test/v1' }),
          twin({
            id: 'b',
            endpoint: 'http://two.test/v1',
            cachedModels: [{ id: 'qwen-chat', capabilities: { reasoning: true } }],
          }),
        ]),
      ).toEqual(['llama.cpp'])
    })

    it('numbers groups that still share a label after the host, in provider order', () => {
      const options = providerEmbeddingOptions([
        twin({ id: 'a', endpoint: 'http://h.test/v1' }),
        twin({ id: 'b', endpoint: 'http://h.test/v1' }),
        twin({ id: 'c', endpoint: 'http://other.test/v1' }),
      ])
      expect(options.map((option) => [option.value, option.group])).toEqual([
        ['["a","nomic-embed"]', 'llama.cpp (h.test) · 1'],
        ['["b","nomic-embed"]', 'llama.cpp (h.test) · 2'],
        ['["c","nomic-embed"]', 'llama.cpp (other.test)'],
      ])
    })

    it('keeps the final labels unique when a provider is named like a numbered group', () => {
      const a = twin({ id: 'a', displayName: 'Local', endpoint: 'http://h.test/v1' })
      const b = twin({ id: 'b', displayName: 'Local', endpoint: 'http://h.test/v1' })
      const literal = twin({
        id: 'c',
        displayName: 'Local (h.test) · 1',
        endpoint: 'http://other.test/v1',
      })
      const groupById = (providers: ProviderInstance[]) =>
        Object.fromEntries(
          providerEmbeddingOptions(providers).map((option) => [
            JSON.parse(option.value)[0],
            option.group,
          ]),
        )

      expect(groupById([a, b, literal])).toEqual({
        a: 'Local (h.test) · 1',
        b: 'Local (h.test) · 2',
        c: 'Local (h.test) · 1 · 2',
      })
      expect(groupById([literal, a, b])).toEqual({
        c: 'Local (h.test) · 1',
        a: 'Local (h.test) · 1 · 2',
        b: 'Local (h.test) · 2',
      })
    })

    it('keeps every option value apart', () => {
      const values = providerEmbeddingOptions([
        twin({ id: 'a', endpoint: 'http://one.test/v1' }),
        twin({ id: 'b', endpoint: 'http://two.test/v1' }),
      ]).map((option) => option.value)
      expect(new Set(values).size).toBe(2)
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
