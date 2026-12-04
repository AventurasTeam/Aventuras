import { boundedSignal } from '@/lib/abort'
import { registerProviderSecrets } from '@/lib/diagnostics'

import type { ProviderInstance } from '../db'
import { CatalogFetchError } from './catalog-error'
import {
  dedupeCatalogEntries,
  parseCatalogPage,
  type CatalogEntry,
  type CatalogPage,
} from './catalog-rows'
import {
  buildProviderRequest,
  PROVIDER_WIRE,
  requireCatalogType,
  resolveProviderBase,
  type ProviderType,
} from './provider-wire'
import { createFetchWithCapture } from './transport/fetch'
import type { ProviderInstanceWithStub } from './types'

export { readContextWindow, readToolCalling, type CatalogEntry } from './catalog-rows'

type CachedModel = NonNullable<ProviderInstance['cachedModels']>[number]
type ProviderCapabilities = NonNullable<CachedModel['capabilities']>

/** The one bound over a catalog fetch, every page included. */
export const CATALOG_FETCH_TIMEOUT_MS = 30_000

// The catalogs that page, and the query parameter each takes the next page's cursor in.
const CURSOR_PARAMS: Partial<Record<ProviderType, string>> = {
  anthropic: 'after_id',
  google: 'pageToken',
}

/**
 * Later wins: the entry's `embedding` (the id pattern), the cached entry, then the published
 * window and flags; an absent one keeps the stored value (architecture.md → Detection). A stored
 * flag, even `false`, beats the id pattern, so turn a flag off by storing `false`: a deleted key
 * is re-detected on the next refresh.
 */
export function normalizeModelCatalog(
  entries: readonly CatalogEntry[],
  existing?: readonly CachedModel[],
): CachedModel[] {
  const existingById = new Map((existing ?? []).map((model) => [model.id, model]))
  return entries.map(
    ({ id, contextWindow, toolCalling, reasoning, structuredOutput, embedding }) => {
      const capabilities: ProviderCapabilities = {
        ...(embedding ? { embedding: true } : {}),
        ...existingById.get(id)?.capabilities,
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(toolCalling !== undefined ? { toolCalling } : {}),
        ...(reasoning !== undefined ? { reasoning } : {}),
        ...(structuredOutput !== undefined ? { structuredOutput } : {}),
      }
      return Object.keys(capabilities).length > 0 ? { id, capabilities } : { id }
    },
  )
}

type PageRequest = {
  type: ProviderType
  apiKey: string
  base: string
  send: typeof fetch
  bounded: ReturnType<typeof boundedSignal>
  callerSignal: AbortSignal | undefined
}

/**
 * Every page of the value's catalog under one bound, deduped; reads nothing from the store.
 * Rejects with a CatalogFetchError, with a caller's abort as it came, or with a plain Error for a
 * value that has no catalog to fetch (`stub`, OpenAI-compatible without an endpoint).
 */
export async function fetchModelCatalog(
  provider: ProviderInstanceWithStub,
  opts?: { fetchImpl?: typeof fetch; signal?: AbortSignal },
): Promise<CatalogEntry[]> {
  registerProviderSecrets(provider)
  const type = requireCatalogType(provider)
  const base = resolveProviderBase(provider)
  const send = createFetchWithCapture({
    source: `provider:${provider.id}`,
    ...(opts?.fetchImpl !== undefined ? { fetchImpl: opts.fetchImpl } : {}),
  })
  const bounded = boundedSignal(opts?.signal, CATALOG_FETCH_TIMEOUT_MS)
  try {
    const request: PageRequest = {
      type,
      apiKey: provider.apiKey,
      base,
      send,
      bounded,
      callerSignal: opts?.signal,
    }
    const entries: CatalogEntry[] = []
    const cursorsSent = new Set<string>()
    let cursor: string | undefined
    do {
      const page = await fetchPage(request, cursor)
      entries.push(...page.entries)
      cursor = page.next !== undefined && !cursorsSent.has(page.next) ? page.next : undefined
      if (cursor !== undefined) cursorsSent.add(cursor)
    } while (cursor !== undefined)
    return dedupeCatalogEntries(entries)
  } finally {
    bounded.dispose()
  }
}

async function fetchPage(request: PageRequest, cursor: string | undefined): Promise<CatalogPage> {
  const { type, bounded } = request
  const wire = PROVIDER_WIRE[type]
  const cursorParam = CURSOR_PARAMS[type]
  const { url, headers } = buildProviderRequest(
    { type, apiKey: request.apiKey },
    request.base,
    '/models',
    {
      query: {
        ...wire.catalogQuery,
        ...(cursor !== undefined && cursorParam !== undefined ? { [cursorParam]: cursor } : {}),
      },
      sendKey: wire.catalogSendsKey,
    },
  )
  const response = await settle(request, () =>
    request.send(url, { method: 'GET', headers, signal: bounded.signal }),
  )
  const { status } = response
  if (status === 401 || status === 403) throw new CatalogFetchError('auth', status)
  if (type === 'google' && status === 400) {
    // Google answers a bad key with 400, naming the reason in the body.
    const text = await settle(request, () => response.text())
    throw new CatalogFetchError(text.includes('API_KEY_INVALID') ? 'auth' : 'http', status)
  }
  if (!response.ok) throw new CatalogFetchError('http', status)
  const text = await settle(request, () => response.text())
  const page = parseCatalogPage(type, parseJson(text))
  if (page === null) throw new CatalogFetchError('http', status)
  return page
}

// The bound expiring is a timeout and a caller's abort passes through as it came; any other
// rejection is the network's. No cause is kept: its text can hold the URL, and Google's the key.
async function settle<T>(request: PageRequest, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (request.bounded.expired()) throw new CatalogFetchError('timeout')
    if (request.callerSignal?.aborted) throw error
    throw new CatalogFetchError('network')
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
