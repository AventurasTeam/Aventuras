import { boundedSignal } from '@/lib/abort'
import { registerProviderSecrets } from '@/lib/diagnostics'

import type { ProviderInstance } from '../db'
import { CatalogFetchError, isAuthStatus } from './catalog-error'
import {
  dedupeCatalogEntries,
  parseCatalogPage,
  type CatalogCursor,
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

type Bound = ReturnType<typeof boundedSignal>

/** A value's requests: each sent through the capture as `provider:<id>`, all under one bound. */
export type ProviderCall = {
  type: ProviderType
  apiKey: string
  base: string
  send: typeof fetch
  bounded: Bound
}

/**
 * Starts the call's bound, which the caller disposes; throws a plain Error before it starts for a
 * value that has no catalog to fetch.
 */
export function openProviderCall(
  provider: ProviderInstanceWithStub,
  opts?: { fetchImpl?: typeof fetch; signal?: AbortSignal },
): ProviderCall {
  const type = requireCatalogType(provider)
  const base = resolveProviderBase(provider)
  const send = createFetchWithCapture({
    source: `provider:${provider.id}`,
    ...(opts?.fetchImpl !== undefined ? { fetchImpl: opts.fetchImpl } : {}),
  })
  const bounded = boundedSignal(opts?.signal, CATALOG_FETCH_TIMEOUT_MS)
  return { type, apiKey: provider.apiKey, base, send, bounded }
}

/**
 * Every page of the value's catalog under one bound, deduped; reads no stored provider.
 * Rejects with a CatalogFetchError, with a caller's abort as it came, or with a plain Error for a
 * value that has no catalog to fetch (`stub`, OpenAI-compatible without an endpoint).
 */
export async function fetchModelCatalog(
  provider: ProviderInstanceWithStub,
  opts?: { fetchImpl?: typeof fetch; signal?: AbortSignal },
): Promise<CatalogEntry[]> {
  registerProviderSecrets(provider)
  const call = openProviderCall(provider, opts)
  try {
    return await fetchCatalogPages(call)
  } finally {
    call.bounded.dispose()
  }
}

/** Every page of the call's catalog, deduped; rejects as `fetchModelCatalog` does. */
export async function fetchCatalogPages(call: ProviderCall): Promise<CatalogEntry[]> {
  const entries: CatalogEntry[] = []
  const cursorsSent = new Set<string>()
  let cursor: CatalogCursor | undefined
  do {
    const page = await fetchPage(call, cursor)
    // Not push(...entries): spread as arguments, a page of ~130k rows overflows the stack.
    for (const entry of page.entries) entries.push(entry)
    cursor = page.next !== undefined && !cursorsSent.has(page.next.value) ? page.next : undefined
    if (cursor !== undefined) cursorsSent.add(cursor.value)
  } while (cursor !== undefined)
  return dedupeCatalogEntries(entries)
}

async function fetchPage(
  call: ProviderCall,
  cursor: CatalogCursor | undefined,
): Promise<CatalogPage> {
  const { type, bounded } = call
  const wire = PROVIDER_WIRE[type]
  const { url, headers } = buildProviderRequest(
    { type, apiKey: call.apiKey },
    call.base,
    '/models',
    {
      query: {
        ...wire.catalogQuery,
        ...(cursor !== undefined ? { [cursor.param]: cursor.value } : {}),
      },
      sendKey: wire.catalogKey !== 'withheld',
    },
  )
  const response = await settle(bounded, () =>
    call.send(url, { method: 'GET', headers, signal: bounded.signal }),
  )
  const { status } = response
  if (isAuthStatus(status)) throw new CatalogFetchError('auth', status)
  if (type === 'google' && status === 400) {
    // Google answers a bad key with 400, naming the reason in the body.
    const text = await settle(bounded, () => response.text())
    throw new CatalogFetchError(text.includes('API_KEY_INVALID') ? 'auth' : 'http', status)
  }
  if (!response.ok) throw new CatalogFetchError('http', status)
  const text = await settle(bounded, () => response.text())
  const page = parseCatalogPage(type, parseJson(text))
  if (page === null) throw new CatalogFetchError('http', status)
  return page
}

// Keeps nothing it caught: a rejection's text can hold the URL, and Google's URL holds the key.
async function settle<T>(bounded: Bound, run: () => Promise<T>): Promise<T> {
  let result: T
  try {
    result = await run()
  } catch {
    throwIfStopped(bounded)
    throw new CatalogFetchError('network')
  }
  // Android's expo/fetch resolves text() truncated, not rejected, once the request is cancelled.
  throwIfStopped(bounded)
  return result
}

// Throws the caller's abort reason, relayed by the bound (an AbortError on React Native).
function throwIfStopped(bounded: Bound): void {
  if (bounded.expired()) throw new CatalogFetchError('timeout')
  bounded.signal.throwIfAborted()
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
