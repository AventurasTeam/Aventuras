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
  it('keys a row by its source, provider and model', () => {
    expect(pickerRowId('provider', { providerId: 'openai', modelId: 'gpt-5' })).toBe(
      'provider-openai-gpt-5',
    )
    expect(pickerRowId('favorite', { providerId: 'openai', modelId: 'gpt-5' })).toBe(
      'favorite-openai-gpt-5',
    )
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
      'provider-openai-gpt-5-mini',
    )
  })

  it("anchors a model missing from a non-first provider's catalog on its first offered row", () => {
    expect(initialScrollRowIdOf({ providerId: 'router', modelId: 'chat-removed' }, PROVIDERS)).toBe(
      'provider-router-chat-1',
    )
  })

  it('anchors a value the list does not offer on its provider’s first offered row', () => {
    expect(initialScrollRowIdOf({ providerId: 'router', modelId: 'embed-1' }, PROVIDERS)).toBe(
      'provider-router-chat-1',
    )
  })

  it('anchors a value on a provider with no fetched list on that provider’s first row', () => {
    expect(initialScrollRowIdOf({ providerId: 'local', modelId: 'probed-gone' }, PROVIDERS)).toBe(
      'provider-local-probed-1',
    )
  })

  it('anchors a value matching a later row of an unfetched provider on its first row', () => {
    expect(initialScrollRowIdOf({ providerId: 'local-two', modelId: 'probed-b' }, PROVIDERS)).toBe(
      'provider-local-two-probed-a',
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
