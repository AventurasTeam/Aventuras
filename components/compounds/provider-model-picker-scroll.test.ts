import { describe, expect, it } from 'vitest'

import type { ProviderSource } from './provider-model-picker'
import { initialScrollRowIdOf, pickerRowId } from './provider-model-picker-scroll'

const OPENAI: ProviderSource = {
  id: 'openai',
  name: 'OpenAI',
  models: [{ id: 'gpt-5' }, { id: 'gpt-5-mini' }],
  hasFetchedList: true,
}
const ROUTER: ProviderSource = {
  id: 'router',
  name: 'Router',
  models: [{ id: 'embed-1', offered: false }, { id: 'chat-1' }, { id: 'chat-2' }],
  hasFetchedList: true,
}
const UNFETCHED: ProviderSource = {
  id: 'local',
  name: 'Local',
  models: [{ id: 'probed-1' }],
  hasFetchedList: false,
}
const UNFETCHED_TWO: ProviderSource = {
  id: 'local-two',
  name: 'Local two',
  models: [{ id: 'probed-a' }, { id: 'probed-b' }],
  hasFetchedList: false,
}
const EMPTY: ProviderSource = { id: 'empty', name: 'Empty', models: [], hasFetchedList: true }
const EMBED_ONLY: ProviderSource = {
  id: 'embed-only',
  name: 'Embed only',
  models: [{ id: 'embed-2', offered: false }],
  hasFetchedList: true,
}
const PROVIDERS = [OPENAI, ROUTER, UNFETCHED, UNFETCHED_TWO, EMPTY, EMBED_ONLY]

describe('pickerRowId', () => {
  it('keeps a provider id ending in the separator apart from its neighbour', () => {
    expect(pickerRowId('provider', { providerId: 'a-b', modelId: 'c' })).not.toBe(
      pickerRowId('provider', { providerId: 'a', modelId: 'b-c' }),
    )
    expect(pickerRowId('favorite', { providerId: 'a-b', modelId: 'c' })).not.toBe(
      pickerRowId('favorite', { providerId: 'a', modelId: 'b-c' }),
    )
  })

  it('gives every source, provider and model a distinct id', () => {
    const providerIds = ['a', 'a-b', 'a:b', 'a%3Ab', 'a b']
    const modelIds = ['c', 'b-c', 'b:c', ':c', 'b%3Ac', 'b c']
    const ids = (['favorite', 'provider'] as const).flatMap((source) =>
      providerIds.flatMap((providerId) =>
        modelIds.map((modelId) => pickerRowId(source, { providerId, modelId })),
      ),
    )
    expect(new Set(ids).size).toBe(2 * providerIds.length * modelIds.length)
  })

  it('carries no whitespace, so the row stays a valid aria-activedescendant target', () => {
    expect(pickerRowId('provider', { providerId: 'my local', modelId: 'llama 3 8b' })).not.toMatch(
      /\s/,
    )
  })

  it('keys a model id holding a lone surrogate', () => {
    expect(pickerRowId('provider', { providerId: 'local', modelId: 'm\ud800' })).toBe(
      'provider:local:m_d800',
    )
  })

  it('keeps ids apart that differ only in a surrogate or in the escape character', () => {
    const modelIds = ['\ud800', '\udc00', '😀', '_d800', '_', '__', 'é', '_00e9']
    const ids = modelIds.map((modelId) => pickerRowId('provider', { providerId: 'p', modelId }))
    expect(new Set(ids).size).toBe(modelIds.length)
  })
})

describe('initialScrollRowIdOf', () => {
  it('opens at the top with no value', () => {
    expect(initialScrollRowIdOf(null, PROVIDERS)).toBeUndefined()
  })

  it('opens at the top when the value names a provider that is gone', () => {
    expect(
      initialScrollRowIdOf({ providerId: 'deleted', modelId: 'gpt-5' }, PROVIDERS),
    ).toBeUndefined()
  })

  it('anchors a healthy value on its own provider row, not its Favorites twin', () => {
    expect(initialScrollRowIdOf({ providerId: 'openai', modelId: 'gpt-5-mini' }, PROVIDERS)).toBe(
      pickerRowId('provider', { providerId: 'openai', modelId: 'gpt-5-mini' }),
    )
  })

  it("anchors a model missing from a non-first provider's catalog on its first offered row", () => {
    expect(initialScrollRowIdOf({ providerId: 'router', modelId: 'chat-removed' }, PROVIDERS)).toBe(
      pickerRowId('provider', { providerId: 'router', modelId: 'chat-1' }),
    )
  })

  it('anchors a value the list does not offer on its provider’s first offered row', () => {
    expect(initialScrollRowIdOf({ providerId: 'router', modelId: 'embed-1' }, PROVIDERS)).toBe(
      pickerRowId('provider', { providerId: 'router', modelId: 'chat-1' }),
    )
  })

  it('anchors a value with no row on an unfetched provider on that provider’s first row', () => {
    expect(initialScrollRowIdOf({ providerId: 'local', modelId: 'probed-gone' }, PROVIDERS)).toBe(
      pickerRowId('provider', { providerId: 'local', modelId: 'probed-1' }),
    )
  })

  it('anchors a value matching a later row of an unfetched provider on its own row', () => {
    expect(initialScrollRowIdOf({ providerId: 'local-two', modelId: 'probed-b' }, PROVIDERS)).toBe(
      pickerRowId('provider', { providerId: 'local-two', modelId: 'probed-b' }),
    )
  })

  it('opens at the top when the provider lists no row', () => {
    expect(initialScrollRowIdOf({ providerId: 'empty', modelId: 'x' }, PROVIDERS)).toBeUndefined()
  })

  it('opens at the top when the provider offers no row', () => {
    expect(
      initialScrollRowIdOf({ providerId: 'embed-only', modelId: 'embed-2' }, PROVIDERS),
    ).toBeUndefined()
  })
})
