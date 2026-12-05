import { describe, expect, it } from 'vitest'

import { providerEmbeddingBlock } from './provider-support'

describe('providerEmbeddingBlock', () => {
  it('names an absent provider no-provider', () => {
    expect(providerEmbeddingBlock(undefined)).toBe('no-provider')
  })

  it.each(['anthropic', 'openai', 'google'])(
    'names a %s provider, which has no embedding route in v1, provider-cannot-embed',
    (type) => {
      expect(providerEmbeddingBlock({ type, endpoint: 'http://localhost:1234/v1' })).toBe(
        'provider-cannot-embed',
      )
    },
  )

  it.each([undefined, '', '   '])(
    'names an OpenAI-compatible provider with endpoint %s provider-missing-endpoint',
    (endpoint) => {
      expect(
        providerEmbeddingBlock({
          type: 'openai-compatible',
          ...(endpoint === undefined ? {} : { endpoint }),
        }),
      ).toBe('provider-missing-endpoint')
    },
  )

  it('checks the type before the endpoint', () => {
    expect(providerEmbeddingBlock({ type: 'anthropic' })).toBe('provider-cannot-embed')
  })

  it('passes a usable OpenAI-compatible provider', () => {
    expect(
      providerEmbeddingBlock({ type: 'openai-compatible', endpoint: 'http://localhost:1234/v1' }),
    ).toBeNull()
  })
})
