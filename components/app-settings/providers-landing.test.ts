import { describe, expect, it } from 'vitest'

import type { ProviderInstance } from '@/lib/db'

import { resolveProvidersLanding } from './providers-landing'
import { readSettingsLink, type SettingsLinkParams } from './settings-links'

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'qwen2.5:32b', listed: true },
    { id: 'llama3.1:8b', listed: true },
    { id: 'nomic-embed-text', listed: true, capabilities: { embedding: true } },
  ],
  cachedAt: 1,
  customModelIds: ['my-finetune'],
}

const NATIVE: ProviderInstance = {
  id: 'prov_anthropic',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-0001',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'claude-sonnet-4-7', listed: true },
    { id: 'voyage-3', listed: true, capabilities: { embedding: true } },
  ],
  cachedAt: 1,
}

/** `count` listed Text models, `vendor/model-00`…, with the given favourites. */
function catalog(count: number, favoriteModelIds: string[] = []): ProviderInstance {
  return {
    id: 'prov_catalog',
    type: 'openrouter',
    displayName: 'OpenRouter',
    apiKey: 'sk-or-0001',
    favoriteModelIds,
    cachedModels: Array.from({ length: count }, (_, index) => ({
      id: `vendor/model-${String(index).padStart(2, '0')}`,
      listed: true as const,
    })),
    cachedAt: 1,
  }
}

const editWindow = (providerId: string, modelId: string) =>
  ({ kind: 'edit-window', providerId, modelId }) as const

describe('resolveProvidersLanding — edit=window', () => {
  it('opens the editor on a listed Text id', () => {
    expect(resolveProvidersLanding(editWindow('prov_local', 'llama3.1:8b'), [LOCAL])).toEqual({
      kind: 'open-editor',
      providerId: 'prov_local',
      modelId: 'llama3.1:8b',
      viaViewAll: false,
    })
  })

  it('opens the editor on a custom Text id', () => {
    expect(resolveProvidersLanding(editWindow('prov_local', 'my-finetune'), [LOCAL])).toEqual({
      kind: 'open-editor',
      providerId: 'prov_local',
      modelId: 'my-finetune',
      viaViewAll: false,
    })
  })

  it('opens a favourite in a section of 11 without View all', () => {
    const provider = catalog(11, ['vendor/model-05'])
    expect(
      resolveProvidersLanding(editWindow('prov_catalog', 'vendor/model-05'), [provider]),
    ).toEqual({
      kind: 'open-editor',
      providerId: 'prov_catalog',
      modelId: 'vendor/model-05',
      viaViewAll: false,
    })
  })

  it('opens a non-favourite in a section of 11 through View all', () => {
    const provider = catalog(11, ['vendor/model-05'])
    expect(
      resolveProvidersLanding(editWindow('prov_catalog', 'vendor/model-06'), [provider]),
    ).toEqual({
      kind: 'open-editor',
      providerId: 'prov_catalog',
      modelId: 'vendor/model-06',
      viaViewAll: true,
    })
  })

  it('opens a non-favourite in a section of exactly 10 without View all', () => {
    expect(
      resolveProvidersLanding(editWindow('prov_catalog', 'vendor/model-09'), [catalog(10)]),
    ).toEqual({
      kind: 'open-editor',
      providerId: 'prov_catalog',
      modelId: 'vendor/model-09',
      viaViewAll: false,
    })
  })

  it.each([
    ['an embedding-classified id', 'nomic-embed-text'],
    ['an id neither listed nor custom', 'mistral-small'],
    ['an Object.prototype key', 'constructor'],
  ])('names the model and the provider for %s', (_label, modelId) => {
    expect(resolveProvidersLanding(editWindow('prov_local', modelId), [LOCAL])).toEqual({
      kind: 'model-not-in-text',
      providerId: 'prov_local',
      providerName: 'Local llama.cpp',
      modelId,
    })
  })

  it('names the model and the provider for a custom id filed under Embedding', () => {
    const withEmbed: ProviderInstance = {
      ...LOCAL,
      customModelIds: ['my-finetune', 'my-embed'],
      capabilityOverrides: { 'my-embed': { embedding: true } },
    }
    expect(resolveProvidersLanding(editWindow('prov_local', 'my-embed'), [withEmbed])).toEqual({
      kind: 'model-not-in-text',
      providerId: 'prov_local',
      providerName: 'Local llama.cpp',
      modelId: 'my-embed',
    })
  })

  it('opens an id an override of embedding false moved into Text', () => {
    const moved: ProviderInstance = {
      ...LOCAL,
      capabilityOverrides: { 'nomic-embed-text': { embedding: false } },
    }
    expect(
      resolveProvidersLanding(editWindow('prov_local', 'nomic-embed-text'), [moved]),
    ).toMatchObject({ kind: 'open-editor', modelId: 'nomic-embed-text' })
  })

  it('names the model a native card hides from both sections', () => {
    expect(resolveProvidersLanding(editWindow('prov_anthropic', 'voyage-3'), [NATIVE])).toEqual({
      kind: 'model-not-in-text',
      providerId: 'prov_anthropic',
      providerName: 'Anthropic',
      modelId: 'voyage-3',
    })
  })

  it('reads a provider no longer stored as gone', () => {
    expect(resolveProvidersLanding(editWindow('prov_gone', 'llama3.1:8b'), [LOCAL])).toEqual({
      kind: 'provider-gone',
    })
  })
})

describe('resolveProvidersLanding — highlight=custom-id', () => {
  it('highlights the add control on a stored provider', () => {
    expect(
      resolveProvidersLanding({ kind: 'highlight-custom-id', providerId: 'prov_local' }, [LOCAL]),
    ).toEqual({ kind: 'highlight-custom-id', providerId: 'prov_local' })
  })

  it('reads a provider no longer stored as gone', () => {
    expect(
      resolveProvidersLanding({ kind: 'highlight-custom-id', providerId: 'prov_gone' }, [LOCAL]),
    ).toEqual({ kind: 'provider-gone' })
  })
})

describe('links that land nowhere', () => {
  it.each([
    ['edit=window without modelId', { tab: 'providers', providerId: 'prov_local', edit: 'window' }],
    [
      'an edit this slice doesn’t know',
      { tab: 'providers', providerId: 'prov_local', modelId: 'llama3.1:8b', edit: 'profile' },
    ],
    [
      'a highlight this slice doesn’t know',
      { tab: 'providers', providerId: 'prov_local', highlight: 'favorites' },
    ],
  ] as [string, SettingsLinkParams][])(
    'read %s as no landing, so nothing resolves',
    (_label, params) => {
      expect(readSettingsLink(params).request).toBeNull()
    },
  )
})
