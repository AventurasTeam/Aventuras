import type { CachedModel, ProviderCapabilities, ProviderInstance } from '@/lib/db'

const FIXTURE_PROVIDER: ProviderInstance = {
  id: 'prov_fixture',
  type: 'openai-compatible',
  displayName: 'Fixture server',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}

function fixtureCapabilities(index: number): ProviderCapabilities | undefined {
  const capabilities: ProviderCapabilities = {}
  if (index % 10 === 0) capabilities.reasoning = true
  if (index % 7 === 0) capabilities.embedding = true
  return Object.keys(capabilities).length > 0 ? capabilities : undefined
}

function fixtureModel(index: number): CachedModel {
  const id = `fixture/model-${String(index).padStart(3, '0')}`
  const capabilities = fixtureCapabilities(index)
  return capabilities === undefined ? { id, listed: true } : { id, capabilities, listed: true }
}

/**
 * A fetched OpenAI-compatible provider with `count` listed models, ids `fixture/model-000`…:
 * every tenth detects reasoning, every seventh is embedding-classified. `overrides` replace whole
 * fields.
 */
export function providerWithModels(
  count: number,
  overrides: Partial<ProviderInstance> = {},
): ProviderInstance {
  return {
    ...FIXTURE_PROVIDER,
    cachedModels: Array.from({ length: count }, (_, index) => fixtureModel(index)),
    cachedAt: Date.now(),
    ...overrides,
  }
}

/** The longest id the 360 px play truncates; not among `providerWithModels`' ids. */
export const LONGEST_FIXTURE_ID =
  'fixture/meta-llama-3.1-405b-instruct-turbo-128k-context-q4_K_M-gguf-experimental-preview'
