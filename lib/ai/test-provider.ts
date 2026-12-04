import { boundedSignal } from '@/lib/abort'
import { registerProviderSecrets } from '@/lib/diagnostics'

import { CATALOG_FETCH_TIMEOUT_MS, fetchModelCatalog } from './catalog'
import { CatalogFetchError, type CatalogFailure } from './catalog-error'
import type { CatalogEntry } from './catalog-rows'
import {
  buildProviderRequest,
  PROVIDER_WIRE,
  requireCatalogType,
  resolveProviderBase,
  type ProviderType,
} from './provider-wire'
import { createFetchWithCapture } from './transport/fetch'
import type { ProviderInstanceWithStub } from './types'

/** Each NIM key-check try's own wait; a try that gets no answer moves on to the next model. */
export const NIM_KEY_CHECK_TRY_MS = 5_000

type TestFailure = CatalogFailure | { kind: 'empty' }

/** `auth` and `http` carry the status; `timeout`, `network` and `empty` none. */
export type TestProviderResult = { ok: true } | ({ ok: false } & TestFailure)

type KeyCheckRun = {
  type: ProviderType
  apiKey: string
  base: string
  send: typeof fetch
  bounded: ReturnType<typeof boundedSignal>
}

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
  const type = requireCatalogType(provider)
  const base = resolveProviderBase(provider)
  const bounded = boundedSignal(opts?.signal, CATALOG_FETCH_TIMEOUT_MS)
  try {
    let entries: CatalogEntry[]
    try {
      entries = await fetchModelCatalog(provider, {
        ...(opts?.fetchImpl !== undefined ? { fetchImpl: opts.fetchImpl } : {}),
        signal: bounded.signal,
      })
    } catch (error) {
      if (error instanceof CatalogFetchError) return failed(error.failure)
      if (bounded.expired()) return failed({ kind: 'timeout' })
      throw error
    }
    const run: KeyCheckRun = {
      type,
      apiKey: provider.apiKey,
      base,
      send: createFetchWithCapture({
        source: `provider:${provider.id}`,
        ...(opts?.fetchImpl !== undefined ? { fetchImpl: opts.fetchImpl } : {}),
      }),
      bounded,
    }
    const refused = await checkKey(run, entries)
    if (refused !== undefined) return refused
    return entries.length === 0 ? failed({ kind: 'empty' }) : { ok: true }
  } finally {
    bounded.dispose()
  }
}

// OpenRouter's, NanoGPT's and NIM's catalogs answer a bad key or none, so each checks it elsewhere.
async function checkKey(
  run: KeyCheckRun,
  entries: readonly CatalogEntry[],
): Promise<TestProviderResult | undefined> {
  const { keyCheck } = PROVIDER_WIRE[run.type]
  switch (keyCheck) {
    case 'catalog':
      return undefined
    case 'openrouter-key':
      return checkKeyRoute(run, run.base, '/key')
    case 'nanogpt-personalized':
      return checkKeyRoute(run, run.base.replace(/\/v1$/, ''), '/personalized/v1/models')
    case 'nim-chat':
      return checkNimChat(run, entries)
    default: {
      const unreachable: never = keyCheck
      return unreachable
    }
  }
}

async function checkKeyRoute(
  run: KeyCheckRun,
  base: string,
  path: string,
): Promise<TestProviderResult | undefined> {
  const { url, headers } = buildProviderRequest(
    { type: run.type, apiKey: run.apiKey },
    base,
    path,
    { sendKey: true },
  )
  let response: Response
  try {
    response = await run.send(url, { method: 'GET', headers, signal: run.bounded.signal })
  } catch {
    return rejected(run)
  }
  // Android's expo/fetch resolves a cancelled request's body read truncated, not rejected.
  if (run.bounded.signal.aborted) return rejected(run)
  const { status } = response
  if (status === 401 || status === 403) return failed({ kind: 'auth', status })
  return response.ok ? undefined : failed({ kind: 'http', status })
}

// NIM checks the key before the model: a listed model named with no messages gets 401/403 for a
// bad key and another status for a good one. A model can stay silent, so each try has its own wait.
async function checkNimChat(
  run: KeyCheckRun,
  entries: readonly CatalogEntry[],
): Promise<TestProviderResult | undefined> {
  if (entries.length === 0) return failed({ kind: 'empty' })
  const { url, headers } = buildProviderRequest(
    { type: run.type, apiKey: run.apiKey },
    run.base,
    '/chat/completions',
    { sendKey: true },
  )
  for (const { id } of entries) {
    const attempt = boundedSignal(run.bounded.signal, NIM_KEY_CHECK_TRY_MS)
    let response: Response
    try {
      response = await run.send(url, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ model: id }),
        signal: attempt.signal,
      })
    } catch {
      if (!attempt.expired() || run.bounded.expired()) return rejected(run)
      continue
    } finally {
      attempt.dispose()
    }
    // A status whose body read the try's own wait cut short still answered; the run's stop doesn't.
    if (run.bounded.signal.aborted) return rejected(run)
    const { status } = response
    return status === 401 || status === 403 ? failed({ kind: 'auth', status }) : undefined
  }
  return failed({ kind: 'timeout' })
}

// A caller's abort throws its reason, relayed by the bound: the transport's error can name the URL.
function rejected(run: KeyCheckRun): TestProviderResult {
  if (run.bounded.expired()) return failed({ kind: 'timeout' })
  run.bounded.signal.throwIfAborted()
  return failed({ kind: 'network' })
}

function failed(failure: TestFailure): TestProviderResult {
  return { ok: false, ...failure }
}
