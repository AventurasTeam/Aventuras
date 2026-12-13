import type { ProviderInstance } from '../db'
import { normalizeEndpoint } from './endpoint'
import type { ProviderInstanceWithStub } from './types'

export type ProviderType = ProviderInstance['type']
export type KeyPlacement = 'x-api-key' | 'bearer' | 'query-key'
export type KeyCheck = 'catalog' | 'openrouter-key' | 'nanogpt-personalized' | 'nim-chat'
/**
 * The key on a catalog request: `required`, refused without one (the launch refresh skips a keyless
 * provider); `optional`, sent when set; `withheld`, never sent (OpenRouter's).
 */
export type CatalogKey = 'required' | 'optional' | 'withheld'

export type ProviderWire = {
  /** Default base; `null` when the provider's endpoint is required. */
  readonly baseUrl: string | null
  readonly keyPlacement: KeyPlacement
  /** Fixed query the catalog request carries. */
  readonly catalogQuery: Readonly<Record<string, string>>
  readonly catalogKey: CatalogKey
  readonly keyCheck: KeyCheck
  /** Headers a browser origin needs, sent only when the base's host is `host` (Anthropic's row). */
  readonly browserAccess?: {
    readonly host: string
    readonly headers: Readonly<Record<string, string>>
  }
}

// A native row's base reads as a string; only OpenAI-compatible's is null.
export const PROVIDER_WIRE: {
  readonly [T in ProviderType]: ProviderWire & {
    readonly baseUrl: T extends 'openai-compatible' ? null : string
  }
} = {
  anthropic: {
    baseUrl: 'https://api.anthropic.com/v1',
    keyPlacement: 'x-api-key',
    catalogQuery: { limit: '1000' },
    catalogKey: 'required',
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
    catalogKey: 'required',
    keyCheck: 'catalog',
  },
  google: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyPlacement: 'query-key',
    catalogQuery: { pageSize: '1000' },
    catalogKey: 'required',
    keyCheck: 'catalog',
  },
  // These three catalogs answer 200 to a bad key or none, so `Test` checks the key elsewhere.
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    keyPlacement: 'bearer',
    catalogQuery: {},
    catalogKey: 'withheld',
    keyCheck: 'openrouter-key',
  },
  nanogpt: {
    baseUrl: 'https://nano-gpt.com/api/v1',
    keyPlacement: 'bearer',
    catalogQuery: { detailed: 'true' },
    catalogKey: 'optional',
    keyCheck: 'nanogpt-personalized',
  },
  'nvidia-nim': {
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    keyPlacement: 'bearer',
    catalogQuery: {},
    catalogKey: 'optional',
    keyCheck: 'nim-chat',
  },
  'openai-compatible': {
    baseUrl: null,
    keyPlacement: 'bearer',
    catalogQuery: {},
    catalogKey: 'optional',
    keyCheck: 'catalog',
  },
}

/** The types `createProviderModel` builds. */
export const BUILT_PROVIDER_TYPES: readonly ProviderType[] = [
  'anthropic',
  'openai',
  'google',
  'openrouter',
  'nanogpt',
  'nvidia-nim',
  'openai-compatible',
]

export const ANTHROPIC_VERSION = '2023-06-01'

/** The value's type; throws a plain Error for `stub`, which has no catalog. */
export function requireCatalogType(provider: ProviderInstanceWithStub): ProviderType {
  const { type } = provider
  if (type === 'stub') throw new Error('Provider type "stub" has no model catalog')
  return type
}

/** The endpoint less spaces and trailing slashes, else the type's default; null with neither. */
export function providerBase(type: ProviderType, endpoint: string | undefined): string | null {
  const normalized = normalizeEndpoint(endpoint)
  return normalized.length > 0 ? normalized : PROVIDER_WIRE[type].baseUrl
}

/** Throws a plain Error for `stub`, and for OpenAI-compatible with no endpoint. */
export function resolveProviderBase(provider: ProviderInstanceWithStub): string {
  const base = providerBase(requireCatalogType(provider), provider.endpoint)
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

/** The table's browser-access headers for `type` when `base`'s host is the row's host; else {}. */
export function browserAccessHeaders(
  type: ProviderType,
  base: string,
): Readonly<Record<string, string>> {
  const access = PROVIDER_WIRE[type].browserAccess
  return access !== undefined && hostOf(base) === access.host ? access.headers : {}
}

// fetch joins two same-named headers into one comma-separated value, so a later layer's header
// replaces an earlier one in any casing, as Headers.set does, and goes out under the later name.
function layerHeaders(
  layers: readonly (Readonly<Record<string, string>> | undefined)[],
): Record<string, string> {
  const byFoldedName = new Map<string, readonly [string, string]>()
  for (const layer of layers) {
    for (const [name, value] of Object.entries(layer ?? {})) {
      byFoldedName.set(name.toLowerCase(), [name, value])
    }
  }
  return Object.fromEntries(byFoldedName.values())
}

/** The type's own headers, then `opts.headers`, then the provider's custom headers, which win. */
export function buildProviderRequest(
  provider: {
    type: ProviderType
    apiKey: string
    customHeaders: Readonly<Record<string, string>>
  },
  base: string,
  path: string,
  opts: {
    query?: Readonly<Record<string, string>>
    sendKey: boolean
    headers?: Readonly<Record<string, string>>
  },
): { url: string; headers: Record<string, string> } {
  const wire = PROVIDER_WIRE[provider.type]
  const key = opts.sendKey ? provider.apiKey : ''
  const params = new URLSearchParams({ ...opts.query })
  const own: Record<string, string> = {}
  if (key.length > 0) {
    if (wire.keyPlacement === 'query-key') params.set('key', key)
    else if (wire.keyPlacement === 'x-api-key') own['x-api-key'] = key
    else own.authorization = `Bearer ${key}`
  }
  if (provider.type === 'anthropic') own['anthropic-version'] = ANTHROPIC_VERSION
  Object.assign(own, browserAccessHeaders(provider.type, base))
  const headers = layerHeaders([own, opts.headers, provider.customHeaders])
  const search = params.toString()
  // Joined, not parsed: scheme-less `localhost:1234/v1` rejects, but `192.168.1.5:8080/v1` resolves
  // on the app's own origin: packaged, it answers 200 with index.html and receives the Bearer key.
  return { url: search.length > 0 ? `${base}${path}?${search}` : `${base}${path}`, headers }
}
