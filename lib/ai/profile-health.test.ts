import { describe, expect, it } from 'vitest'

import { profileProblemsOf as problemsFromBarrel } from '@/lib/ai'

import type { ProviderInstance } from '../db'
import { profileProblemsOf, type ProfileProblem } from './profile-health'

function provider(
  patch: Partial<ProviderInstance> & Pick<ProviderInstance, 'id' | 'type'>,
): ProviderInstance {
  return { displayName: patch.id, apiKey: 'sk-test', favoriteModelIds: [], ...patch }
}

const ref = (providerId: string, modelId: string) => ({ modelRef: { providerId, modelId } })

// A catalog fetch stored a list: cachedAt set and an entry flagged listed.
const FETCHED = {
  cachedAt: 1_700_000_000_000,
  cachedModels: [{ id: 'listed-model', listed: true as const }],
}

// app-settings.md → Per-profile error states.
describe('profileProblemsOf', () => {
  it('reports no-model for a profile without a modelRef', () => {
    expect(profileProblemsOf({}, [provider({ id: 'prov-a', type: 'anthropic' })])).toEqual({
      kind: 'no-model',
    })
  })

  it("reports provider-missing when the profile's provider isn't stored, whatever another lacks", () => {
    const keylessOther = provider({ id: 'prov-other', type: 'anthropic', apiKey: '' })

    expect(profileProblemsOf(ref('prov-gone', 'claude-x'), [keylessOther])).toEqual({
      kind: 'provider-missing',
      providerId: 'prov-gone',
    })
  })

  it.each<[ProviderInstance['type'], ProfileProblem | null]>([
    ['anthropic', { kind: 'key-missing', providerId: 'prov-a' }],
    ['openai', { kind: 'key-missing', providerId: 'prov-a' }],
    ['google', { kind: 'key-missing', providerId: 'prov-a' }],
    ['openrouter', { kind: 'key-missing', providerId: 'prov-a' }],
    ['nanogpt', { kind: 'key-missing', providerId: 'prov-a' }],
    ['nvidia-nim', { kind: 'key-missing', providerId: 'prov-a' }],
    ['openai-compatible', null],
  ])('reports, for %s with an empty key, %j', (type, problem) => {
    const keyless = provider({ id: 'prov-a', type, apiKey: '' })

    expect(profileProblemsOf(ref('prov-a', 'some-model'), [keyless])).toEqual(problem)
  })

  it('reads a key of only spaces as missing', () => {
    const anthropic = provider({ id: 'prov-a', type: 'anthropic', apiKey: '   ' })

    expect(profileProblemsOf(ref('prov-a', 'claude-x'), [anthropic])).toEqual({
      kind: 'key-missing',
      providerId: 'prov-a',
    })
  })

  it("reports model-not-in-catalog for an id a fetched list doesn't hold", () => {
    const fetched = provider({ id: 'prov-a', type: 'anthropic', ...FETCHED })

    expect(profileProblemsOf(ref('prov-a', 'gone-model'), [fetched])).toEqual({
      kind: 'model-not-in-catalog',
      providerId: 'prov-a',
      modelId: 'gone-model',
    })
  })

  it('reports nothing for an id the fetched list holds', () => {
    const fetched = provider({ id: 'prov-a', type: 'anthropic', ...FETCHED })

    expect(profileProblemsOf(ref('prov-a', 'listed-model'), [fetched])).toBeNull()
  })

  it('reports key-missing before model-not-in-catalog when both apply', () => {
    const both = provider({ id: 'prov-a', type: 'anthropic', apiKey: '', ...FETCHED })

    expect(profileProblemsOf(ref('prov-a', 'gone-model'), [both])).toEqual({
      kind: 'key-missing',
      providerId: 'prov-a',
    })
  })

  it('reports nothing for a model listed only as a custom id beside a fetched list', () => {
    const withCustom = provider({
      id: 'prov-a',
      type: 'openrouter',
      ...FETCHED,
      customModelIds: ['acme/custom'],
    })

    expect(profileProblemsOf(ref('prov-a', 'acme/custom'), [withCustom])).toBeNull()
  })

  // R25: with no fetched list, nothing reads as missing from it.
  it.each([
    ['an empty cache', { cachedAt: 1, cachedModels: [] }],
    ['an empty cache and custom ids', { cachedAt: 1, cachedModels: [], customModelIds: ['other'] }],
    ['no cache at all', {}],
    ['only a probed entry and no cachedAt', { cachedModels: [{ id: 'probed-embedder' }] }],
  ])('reports nothing for an unlisted id on a provider with %s', (_label, cache) => {
    const unfetched = provider({ id: 'prov-a', type: 'openrouter', ...cache })

    expect(profileProblemsOf(ref('prov-a', 'not-there'), [unfetched])).toBeNull()
  })

  it('reports model-not-in-catalog for a cached entry no fetch flagged listed', () => {
    const withKept = provider({
      id: 'prov-a',
      type: 'openrouter',
      cachedAt: 1,
      cachedModels: [{ id: 'listed-model', listed: true }, { id: 'kept-entry' }],
    })

    expect(profileProblemsOf(ref('prov-a', 'kept-entry'), [withKept])).toEqual({
      kind: 'model-not-in-catalog',
      providerId: 'prov-a',
      modelId: 'kept-entry',
    })
  })

  it('is exported from the lib/ai barrel', () => {
    expect(problemsFromBarrel).toBe(profileProblemsOf)
  })
})
