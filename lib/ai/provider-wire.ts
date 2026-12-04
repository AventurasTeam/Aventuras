import type { ProviderInstance } from '../db'
import type { ProviderInstanceWithStub } from './types'

export type ProviderType = ProviderInstance['type']
export type KeyPlacement = 'x-api-key' | 'bearer' | 'query-key'
export type KeyCheck = 'catalog' | 'openrouter-key' | 'nanogpt-personalized' | 'nim-chat'

export type ProviderWire = {
  /** Default base; `null` when the provider's endpoint is required. */
  readonly baseUrl: string | null
  readonly keyPlacement: KeyPlacement
  /** Fixed query the catalog request carries. */
  readonly catalogQuery: Readonly<Record<string, string>>
  /** OpenRouter's catalog goes out without the key. */
  readonly catalogSendsKey: boolean
  /** A keyless catalog fetch is refused; the launch refresh skips such a provider. */
  readonly catalogNeedsKey: boolean
  readonly keyCheck: KeyCheck
  /** Headers a browser origin needs, sent only when the base's host is `host` (Anthropic's row). */
  readonly browserAccess?: {
    readonly host: string
    readonly headers: Readonly<Record<string, string>>
  }
}

export const PROVIDER_WIRE: { readonly [T in ProviderType]: ProviderWire } = {
  anthropic: {
    baseUrl: 'https://api.anthropic.com/v1',
    keyPlacement: 'x-api-key',
    catalogQuery: { limit: '1000' },
    catalogSendsKey: true,
    catalogNeedsKey: true,
    keyCheck: 'catalog',
    // Anthropic's preflight refuses a browser origin without it; the key is the user's own.
    browserAccess: {
      host: 'api.anthropic.com',
      headers: { 'anthropic-dangerous-direct-browser-access': 'true' },
    },
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    keyPlacement: 'bearer',
    catalogQuery: {},
    catalogSendsKey: true,
    catalogNeedsKey: true,
    keyCheck: 'catalog',
  },
  google: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyPlacement: 'query-key',
    catalogQuery: { pageSize: '1000' },
    catalogSendsKey: true,
    catalogNeedsKey: true,
    keyCheck: 'catalog',
  },
  // These three catalogs answer 200 to a bad key or none, so `Test` checks the key elsewhere.
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    keyPlacement: 'bearer',
    catalogQuery: {},
    catalogSendsKey: false,
    catalogNeedsKey: false,
    keyCheck: 'openrouter-key',
  },
  nanogpt: {
    baseUrl: 'https://nano-gpt.com/api/v1',
    keyPlacement: 'bearer',
    catalogQuery: { detailed: 'true' },
    catalogSendsKey: true,
    catalogNeedsKey: false,
    keyCheck: 'nanogpt-personalized',
  },
  'nvidia-nim': {
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    keyPlacement: 'bearer',
    catalogQuery: {},
    catalogSendsKey: true,
    catalogNeedsKey: false,
    keyCheck: 'nim-chat',
  },
  'openai-compatible': {
    baseUrl: null,
    keyPlacement: 'bearer',
    catalogQuery: {},
    catalogSendsKey: true,
    catalogNeedsKey: false,
    keyCheck: 'catalog',
  },
}

/** The types `createProviderModel` builds. */
export const BUILT_PROVIDER_TYPES: readonly ProviderType[] = ['anthropic', 'openai-compatible']

export const ANTHROPIC_VERSION = '2023-06-01'

/** The value's type; throws a plain Error for `stub`, which has no catalog. */
export function requireCatalogType(provider: ProviderInstanceWithStub): ProviderType {
  const { type } = provider
  if (type === 'stub') throw new Error('Provider type "stub" has no model catalog')
  return type
}

/** Throws a plain Error for `stub`, and for OpenAI-compatible with no endpoint. */
export function resolveProviderBase(provider: ProviderInstanceWithStub): string {
  const type = requireCatalogType(provider)
  const endpoint = (provider.endpoint ?? '').trim().replace(/\/+$/, '')
  if (endpoint.length > 0) return endpoint
  const base = PROVIDER_WIRE[type].baseUrl
  if (base === null) {
    throw new Error(`Provider "${provider.id}" requires an endpoint to fetch a model catalog`)
  }
  return base
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host
  } catch {
    return null
  }
}

export function buildProviderRequest(
  provider: { type: ProviderType; apiKey: string },
  base: string,
  path: string,
  opts: { query?: Readonly<Record<string, string>>; sendKey: boolean },
): { url: string; headers: Record<string, string> } {
  const wire = PROVIDER_WIRE[provider.type]
  const key = opts.sendKey ? provider.apiKey : ''
  const params = new URLSearchParams({ ...opts.query })
  const headers: Record<string, string> = {}
  if (key.length > 0) {
    if (wire.keyPlacement === 'query-key') params.set('key', key)
    else if (wire.keyPlacement === 'x-api-key') headers['x-api-key'] = key
    else headers.authorization = `Bearer ${key}`
  }
  if (provider.type === 'anthropic') headers['anthropic-version'] = ANTHROPIC_VERSION
  if (wire.browserAccess !== undefined && hostOf(base) === wire.browserAccess.host) {
    Object.assign(headers, wire.browserAccess.headers)
  }
  const search = params.toString()
  // Joined, not parsed: an unparseable custom base still builds a request, and not always a failing
  // one. Scheme-less `localhost:1234/v1` parses as a `localhost:` scheme and rejects, but
  // `192.168.1.5:8080/v1` is a path on the app's own origin: packaged, it answers 200 with
  // index.html and receives the Bearer key.
  return { url: search.length > 0 ? `${base}${path}?${search}` : `${base}${path}`, headers }
}
