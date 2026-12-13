import { describe, expect, it } from 'vitest'

import {
  BUILT_PROVIDER_TYPES,
  browserAccessHeaders,
  buildProviderRequest,
  PROVIDER_WIRE,
  requireCatalogType,
  resolveProviderBase,
  type ProviderType,
  type ProviderWire,
} from './provider-wire'
import { createProviderModel } from './providers'
import type { ProviderInstanceWithStub } from './types'

const SCHEMA_TYPES: readonly ProviderType[] = [
  'anthropic',
  'openai',
  'google',
  'openrouter',
  'nanogpt',
  'nvidia-nim',
  'openai-compatible',
]

const BASES: readonly [ProviderType, string | null][] = [
  ['anthropic', 'https://api.anthropic.com/v1'],
  ['openai', 'https://api.openai.com/v1'],
  ['google', 'https://generativelanguage.googleapis.com/v1beta'],
  ['openrouter', 'https://openrouter.ai/api/v1'],
  ['nanogpt', 'https://nano-gpt.com/api/v1'],
  ['nvidia-nim', 'https://integrate.api.nvidia.com/v1'],
  ['openai-compatible', null],
]

const NATIVE_BASES = BASES.filter((row): row is [ProviderType, string] => row[1] !== null)

const ROWS: readonly [ProviderType, Omit<ProviderWire, 'baseUrl' | 'browserAccess'>][] = [
  [
    'anthropic',
    {
      keyPlacement: 'x-api-key',
      catalogQuery: { limit: '1000' },
      catalogKey: 'required',
      keyCheck: 'catalog',
    },
  ],
  [
    'openai',
    {
      keyPlacement: 'bearer',
      catalogQuery: {},
      catalogKey: 'required',
      keyCheck: 'catalog',
    },
  ],
  [
    'google',
    {
      keyPlacement: 'query-key',
      catalogQuery: { pageSize: '1000' },
      catalogKey: 'required',
      keyCheck: 'catalog',
    },
  ],
  [
    'openrouter',
    {
      keyPlacement: 'bearer',
      catalogQuery: {},
      catalogKey: 'withheld',
      keyCheck: 'openrouter-key',
    },
  ],
  [
    'nanogpt',
    {
      keyPlacement: 'bearer',
      catalogQuery: { detailed: 'true' },
      catalogKey: 'optional',
      keyCheck: 'nanogpt-personalized',
    },
  ],
  [
    'nvidia-nim',
    {
      keyPlacement: 'bearer',
      catalogQuery: {},
      catalogKey: 'optional',
      keyCheck: 'nim-chat',
    },
  ],
  [
    'openai-compatible',
    {
      keyPlacement: 'bearer',
      catalogQuery: {},
      catalogKey: 'optional',
      keyCheck: 'catalog',
    },
  ],
]

const ANTHROPIC = 'https://api.anthropic.com/v1'
const GOOGLE = 'https://generativelanguage.googleapis.com/v1beta'

function providerOf(
  type: ProviderInstanceWithStub['type'],
  patch: Partial<ProviderInstanceWithStub> = {},
): ProviderInstanceWithStub {
  return {
    id: `prov-${type}`,
    type,
    displayName: type,
    apiKey: 'sk-test',
    favoriteModelIds: [],
    ...patch,
  }
}

describe('PROVIDER_WIRE', () => {
  it('has one row per schema type and no other', () => {
    expect(Object.keys(PROVIDER_WIRE).sort()).toEqual([...SCHEMA_TYPES].sort())
  })

  it('types the table so a missing row is a compile error', () => {
    // @ts-expect-error six rows are missing
    const partial: typeof PROVIDER_WIRE = { anthropic: PROVIDER_WIRE.anthropic }
    expect(Object.keys(partial)).toEqual(['anthropic'])
  })

  it('types the rows readonly so a caller cannot rewrite the shared table', () => {
    const rewrite = () => {
      // @ts-expect-error a row's field is readonly
      PROVIDER_WIRE.openai.baseUrl = 'https://x.test/v1'
      // @ts-expect-error a row's nested host is readonly
      PROVIDER_WIRE.anthropic.browserAccess!.host = 'x.test'
    }
    expect(typeof rewrite).toBe('function')
  })

  it("types a native row's base as a string and OpenAI-compatible's as null", () => {
    const typeOnly = (type: ProviderType): (string | null)[] => {
      const native: string = PROVIDER_WIRE.google.baseUrl
      const anyRow: string | null = PROVIDER_WIRE[type].baseUrl
      // @ts-expect-error OpenAI-compatible has no default base
      const compatible: string = PROVIDER_WIRE['openai-compatible'].baseUrl
      // @ts-expect-error a row read through a type variable may have none
      const unknownRow: string = PROVIDER_WIRE[type].baseUrl
      return [native, anyRow, compatible, unknownRow]
    }
    expect(typeof typeOnly).toBe('function')
  })

  it.each(BASES)('%s defaults to the base %s', (type, base) => {
    expect(PROVIDER_WIRE[type].baseUrl).toBe(base)
  })

  it.each(ROWS)('%s carries its key placement, catalog query and key check', (type, expected) => {
    const { baseUrl, browserAccess, ...rest } = PROVIDER_WIRE[type]
    expect(rest).toEqual(expected)
  })

  it("carries Anthropic's browser-access header, and no other row carries one", () => {
    expect(PROVIDER_WIRE.anthropic.browserAccess).toEqual({
      host: 'api.anthropic.com',
      headers: { 'anthropic-dangerous-direct-browser-access': 'true' },
    })
    for (const type of SCHEMA_TYPES.filter((t) => t !== 'anthropic')) {
      expect(PROVIDER_WIRE[type].browserAccess).toBeUndefined()
    }
  })
})

describe('BUILT_PROVIDER_TYPES', () => {
  it('lists every schema type, in canon order', () => {
    expect(BUILT_PROVIDER_TYPES).toEqual(SCHEMA_TYPES)
  })

  it.each(BUILT_PROVIDER_TYPES)('createProviderModel builds a model of type %s', (type) => {
    const provider = providerOf(type, { endpoint: 'http://localhost:1234/v1' })
    expect(() => createProviderModel(provider, 'model-x', { settings: {} })).not.toThrow()
  })
})

describe('requireCatalogType', () => {
  it.each(SCHEMA_TYPES)('returns %s', (type) => {
    expect(requireCatalogType(providerOf(type))).toBe(type)
  })

  it('refuses a stub', () => {
    expect(() => requireCatalogType(providerOf('stub'))).toThrow(
      'Provider type "stub" has no model catalog',
    )
  })
})

describe('resolveProviderBase', () => {
  it.each(NATIVE_BASES)('%s with no endpoint fetches from %s', (type, base) => {
    expect(resolveProviderBase(providerOf(type))).toBe(base)
  })

  it('an endpoint replaces the base, trimmed of whitespace and trailing slashes', () => {
    expect(resolveProviderBase(providerOf('openai', { endpoint: '  https://x.test/v1/// ' }))).toBe(
      'https://x.test/v1',
    )
    expect(
      resolveProviderBase(providerOf('anthropic', { endpoint: 'https://proxy.example.test/v1' })),
    ).toBe('https://proxy.example.test/v1')
    expect(
      resolveProviderBase(
        providerOf('openai-compatible', { endpoint: ' http://localhost:1234/v1/ ' }),
      ),
    ).toBe('http://localhost:1234/v1')
  })

  it("a whitespace-only endpoint on a native type falls back to the table's base", () => {
    expect(resolveProviderBase(providerOf('openai', { endpoint: '   ' }))).toBe(
      'https://api.openai.com/v1',
    )
  })

  it.each([undefined, '', '   '])('OpenAI-compatible with the endpoint %j throws', (endpoint) => {
    expect(() => resolveProviderBase(providerOf('openai-compatible', { endpoint }))).toThrow(
      'Provider "prov-openai-compatible" requires an endpoint to fetch a model catalog',
    )
  })

  it('refuses a stub, with an endpoint or without', () => {
    expect(() => resolveProviderBase(providerOf('stub'))).toThrow(
      'Provider type "stub" has no model catalog',
    )
    expect(() => resolveProviderBase(providerOf('stub', { endpoint: 'http://x.test/v1' }))).toThrow(
      'Provider type "stub" has no model catalog',
    )
  })
})

describe('buildProviderRequest', () => {
  it('sends Anthropic its key, its version and the browser-access header at api.anthropic.com', () => {
    expect(
      buildProviderRequest(
        { type: 'anthropic', apiKey: 'sk-ant', customHeaders: {} },
        ANTHROPIC,
        '/models',
        { query: { limit: '1000' }, sendKey: true },
      ),
    ).toEqual({
      url: 'https://api.anthropic.com/v1/models?limit=1000',
      headers: {
        'x-api-key': 'sk-ant',
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    })
  })

  it('sends the browser-access header to api.anthropic.com named with its default port', () => {
    expect(
      buildProviderRequest(
        { type: 'anthropic', apiKey: 'sk-ant', customHeaders: {} },
        'https://api.anthropic.com:443/v1',
        '/models',
        { sendKey: true },
      ).headers,
    ).toEqual({
      'x-api-key': 'sk-ant',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    })
  })

  it.each(['https://proxy.example.test/v1', 'https://api.anthropic.com:8443/v1', 'not a url'])(
    'leaves the browser-access header off for the base %s',
    (base) => {
      expect(
        buildProviderRequest(
          { type: 'anthropic', apiKey: 'sk-ant', customHeaders: {} },
          base,
          '/models',
          { sendKey: true },
        ),
      ).toEqual({
        url: `${base}/models`,
        headers: { 'x-api-key': 'sk-ant', 'anthropic-version': '2023-06-01' },
      })
    },
  )

  it('sends Anthropic no key when told not to, or when it has none', () => {
    const keyless = {
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    }
    expect(
      buildProviderRequest(
        { type: 'anthropic', apiKey: 'sk-ant', customHeaders: {} },
        ANTHROPIC,
        '/models',
        { sendKey: false },
      ).headers,
    ).toEqual(keyless)
    expect(
      buildProviderRequest(
        { type: 'anthropic', apiKey: '', customHeaders: {} },
        ANTHROPIC,
        '/models',
        { sendKey: true },
      ).headers,
    ).toEqual(keyless)
  })

  it("puts Google's key in the query, after the fixed query, and sends no key header", () => {
    expect(
      buildProviderRequest(
        { type: 'google', apiKey: 'g-key', customHeaders: {} },
        GOOGLE,
        '/models',
        { query: { pageSize: '1000' }, sendKey: true },
      ),
    ).toEqual({
      url: `${GOOGLE}/models?pageSize=1000&key=g-key`,
      headers: {},
    })
  })

  it('encodes the query values it is handed', () => {
    expect(
      buildProviderRequest(
        { type: 'google', apiKey: 'g-key', customHeaders: {} },
        GOOGLE,
        '/models',
        { query: { pageSize: '1000', pageToken: 'a+b/c=' }, sendKey: true },
      ).url,
    ).toBe(`${GOOGLE}/models?pageSize=1000&pageToken=a%2Bb%2Fc%3D&key=g-key`)
  })

  it('sends Google no key parameter when told not to, or when it has none', () => {
    const expected = `${GOOGLE}/models?pageSize=1000`
    expect(
      buildProviderRequest(
        { type: 'google', apiKey: 'g-key', customHeaders: {} },
        GOOGLE,
        '/models',
        { query: { pageSize: '1000' }, sendKey: false },
      ).url,
    ).toBe(expected)
    expect(
      buildProviderRequest({ type: 'google', apiKey: '', customHeaders: {} }, GOOGLE, '/models', {
        query: { pageSize: '1000' },
        sendKey: true,
      }).url,
    ).toBe(expected)
  })

  it.each(['openai', 'openrouter', 'nanogpt', 'nvidia-nim', 'openai-compatible'] as const)(
    'sends %s its key as a Bearer token',
    (type) => {
      expect(
        buildProviderRequest(
          { type, apiKey: 'sk-b', customHeaders: {} },
          'https://api.example.test/v1',
          '/models',
          { sendKey: true },
        ),
      ).toEqual({
        url: 'https://api.example.test/v1/models',
        headers: { authorization: 'Bearer sk-b' },
      })
    },
  )

  it('sends nothing for a keyless provider, or for a request told not to send the key', () => {
    expect(
      buildProviderRequest(
        { type: 'openai-compatible', apiKey: '', customHeaders: {} },
        'http://localhost:1234/v1',
        '/models',
        { sendKey: true },
      ),
    ).toEqual({ url: 'http://localhost:1234/v1/models', headers: {} })
    expect(
      buildProviderRequest(
        { type: 'openrouter', apiKey: 'sk-or', customHeaders: {} },
        'https://openrouter.ai/api/v1',
        '/models',
        { query: {}, sendKey: false },
      ),
    ).toEqual({ url: 'https://openrouter.ai/api/v1/models', headers: {} })
  })

  it('appends a fixed query to the path', () => {
    expect(
      buildProviderRequest(
        { type: 'nanogpt', apiKey: 'sk-n', customHeaders: {} },
        'https://nano-gpt.com/api/v1',
        '/models',
        { query: { detailed: 'true' }, sendKey: true },
      ),
    ).toEqual({
      url: 'https://nano-gpt.com/api/v1/models?detailed=true',
      headers: { authorization: 'Bearer sk-n' },
    })
  })
})

describe('buildProviderRequest: header layers', () => {
  const BASE = 'https://api.example.test/v1'

  it("sets a call's own headers after the type's", () => {
    expect(
      buildProviderRequest(
        { type: 'nvidia-nim', apiKey: 'sk-b', customHeaders: {} },
        BASE,
        '/chat/completions',
        { sendKey: true, headers: { 'content-type': 'application/json' } },
      ).headers,
    ).toStrictEqual({ authorization: 'Bearer sk-b', 'content-type': 'application/json' })
  })

  it("adds a custom header beside the type's and the call's, under the user's name", () => {
    expect(
      buildProviderRequest(
        { type: 'nvidia-nim', apiKey: 'sk-b', customHeaders: { 'X-Proxy-Auth': 'tok' } },
        BASE,
        '/chat/completions',
        { sendKey: true, headers: { 'content-type': 'application/json' } },
      ).headers,
    ).toStrictEqual({
      authorization: 'Bearer sk-b',
      'content-type': 'application/json',
      'X-Proxy-Auth': 'tok',
    })
  })

  it.each(['Authorization', 'AUTHORIZATION', 'authorization'])(
    'a custom %s replaces the Bearer key',
    (name) => {
      expect(
        buildProviderRequest(
          { type: 'openai', apiKey: 'sk-b', customHeaders: { [name]: 'Bearer proxy-key' } },
          BASE,
          '/models',
          { sendKey: true },
        ).headers,
      ).toStrictEqual({ [name]: 'Bearer proxy-key' })
    },
  )

  it.each(['X-Api-Key', 'X-API-KEY'])(
    "a custom %s replaces Anthropic's key, its version and browser header kept",
    (name) => {
      expect(
        buildProviderRequest(
          { type: 'anthropic', apiKey: 'sk-ant', customHeaders: { [name]: 'proxy-ant' } },
          ANTHROPIC,
          '/models',
          { sendKey: true },
        ).headers,
      ).toStrictEqual({
        [name]: 'proxy-ant',
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      })
    },
  )

  it("sets a custom header after the call's own, so a custom Content-Type wins", () => {
    expect(
      buildProviderRequest(
        {
          type: 'nvidia-nim',
          apiKey: 'sk-b',
          customHeaders: { 'Content-Type': 'application/vnd.proxy+json' },
        },
        BASE,
        '/chat/completions',
        { sendKey: true, headers: { 'content-type': 'application/json' } },
      ).headers,
    ).toStrictEqual({ authorization: 'Bearer sk-b', 'Content-Type': 'application/vnd.proxy+json' })
  })

  it('sends custom headers on a request that withholds the key', () => {
    expect(
      buildProviderRequest(
        { type: 'openrouter', apiKey: 'sk-or', customHeaders: { 'X-Proxy-Auth': 'tok' } },
        'https://openrouter.ai/api/v1',
        '/models',
        { sendKey: false },
      ),
    ).toStrictEqual({
      url: 'https://openrouter.ai/api/v1/models',
      headers: { 'X-Proxy-Auth': 'tok' },
    })
  })
})

// One rule for the catalog, Test and generation: the header goes to Anthropic's own host only.
describe('browserAccessHeaders', () => {
  it.each([ANTHROPIC, 'https://api.anthropic.com:443/v1'])(
    "gives Anthropic's header at %s",
    (base) => {
      expect(browserAccessHeaders('anthropic', base)).toEqual({
        'anthropic-dangerous-direct-browser-access': 'true',
      })
    },
  )

  it.each(['https://proxy.example.test/v1', 'https://api.anthropic.com:8443/v1', 'not a url'])(
    'gives Anthropic none at %s',
    (base) => {
      expect(browserAccessHeaders('anthropic', base)).toEqual({})
    },
  )

  it.each(SCHEMA_TYPES.filter((type) => type !== 'anthropic'))(
    "gives %s none, even at Anthropic's host",
    (type) => {
      expect(browserAccessHeaders(type, ANTHROPIC)).toEqual({})
    },
  )
})
