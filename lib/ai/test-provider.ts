import { boundedSignal } from '@/lib/abort'
import { registerProviderSecrets } from '@/lib/diagnostics'

import { fetchCatalogPages, openProviderCall, type ProviderCall } from './catalog'
import { CatalogFetchError, isAuthStatus, type CatalogFailure } from './catalog-error'
import type { CatalogEntry } from './catalog-rows'
import { buildProviderRequest, PROVIDER_WIRE } from './provider-wire'
import type { ProviderInstanceWithStub } from './types'

/** Each NIM key-check try's own wait; a try that gets no answer moves on to the next model. */
export const NIM_KEY_CHECK_TRY_MS = 5_000

// NanoGPT's subscription-only and paid-only bases share the default base's personalized route.
const NANOGPT_BASE_SUFFIX = /\/(?:subscription\/|paid\/)?v1$/

type TestFailure = CatalogFailure | { kind: 'empty' }

/** `auth` and `http` carry the status; `timeout`, `network` and `empty` none. */
export type TestProviderResult = { ok: true } | ({ ok: false } & TestFailure)

/**
 * The value's catalog, then its type's key check where the catalog can't check the key, both
 * under one 30 s bound; writes nothing. Rejects with a caller's abort, and with a plain Error for
 * a value that has no catalog to fetch.
 */
export async function testProvider(
  provider: ProviderInstanceWithStub,
  opts?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<TestProviderResult> {
  registerProviderSecrets(provider)
  const call = openProviderCall(provider, opts)
  try {
    let entries: CatalogEntry[]
    try {
      entries = await fetchCatalogPages(call)
    } catch (error) {
      if (error instanceof CatalogFetchError) return failed(error.failure)
      throw error
    }
    const refused = await checkKey(call, entries)
    if (refused !== undefined) return refused
    return entries.length === 0 ? failed({ kind: 'empty' }) : { ok: true }
  } finally {
    call.bounded.dispose()
  }
}

// OpenRouter's, NanoGPT's and NIM's catalogs answer a bad key or none, so each checks it elsewhere.
async function checkKey(
  call: ProviderCall,
  entries: readonly CatalogEntry[],
): Promise<TestProviderResult | undefined> {
  const { keyCheck } = PROVIDER_WIRE[call.type]
  switch (keyCheck) {
    case 'catalog':
      return undefined
    case 'openrouter-key':
      return checkKeyRoute(call, call.base, '/key')
    case 'nanogpt-personalized':
      return checkKeyRoute(
        call,
        call.base.replace(NANOGPT_BASE_SUFFIX, ''),
        '/personalized/v1/models',
      )
    case 'nim-chat':
      return checkNimChat(call, entries)
    default: {
      const unreachable: never = keyCheck
      return unreachable
    }
  }
}

async function checkKeyRoute(
  call: ProviderCall,
  base: string,
  path: string,
): Promise<TestProviderResult | undefined> {
  const { url, headers } = buildProviderRequest(call, base, path, { sendKey: true })
  let response: Response
  try {
    response = await call.send(url, { method: 'GET', headers, signal: call.bounded.signal })
  } catch {
    return rejected(call)
  }
  // Android's expo/fetch resolves a cancelled request's body read truncated, not rejected.
  if (call.bounded.signal.aborted) return rejected(call)
  const { status } = response
  if (isAuthStatus(status)) return failed({ kind: 'auth', status })
  return response.ok ? undefined : failed({ kind: 'http', status })
}

// NIM checks the key before the model: a listed model named with no messages gets 401/403 for a
// bad key and another status for a good one. A model can stay silent, so each try has its own wait.
async function checkNimChat(
  call: ProviderCall,
  entries: readonly CatalogEntry[],
): Promise<TestProviderResult | undefined> {
  if (entries.length === 0) return failed({ kind: 'empty' })
  const { url, headers } = buildProviderRequest(call, call.base, '/chat/completions', {
    sendKey: true,
    headers: { 'content-type': 'application/json' },
  })
  for (const { id } of entries) {
    const attempt = boundedSignal(call.bounded.signal, NIM_KEY_CHECK_TRY_MS)
    let response: Response
    try {
      response = await call.send(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: id }),
        signal: attempt.signal,
      })
    } catch {
      if (!attempt.expired() || call.bounded.signal.aborted) return rejected(call)
      continue
    } finally {
      attempt.dispose()
    }
    // A status whose body read the try's own wait cut short still answered; the call's stop doesn't.
    if (call.bounded.signal.aborted) return rejected(call)
    const { status } = response
    return isAuthStatus(status) ? failed({ kind: 'auth', status }) : undefined
  }
  return failed({ kind: 'timeout' })
}

// A caller's abort throws its reason, relayed by the bound: the transport's error can name the URL.
function rejected(call: ProviderCall): TestProviderResult {
  if (call.bounded.expired()) return failed({ kind: 'timeout' })
  call.bounded.signal.throwIfAborted()
  return failed({ kind: 'network' })
}

function failed(failure: TestFailure): TestProviderResult {
  return { ok: false, ...failure }
}
