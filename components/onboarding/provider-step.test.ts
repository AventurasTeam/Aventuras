import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CatalogFetchError,
  fetchModelCatalog,
  testProvider,
  type CatalogEntry,
  type TestProviderResult,
} from '@/lib/ai'
import {
  __resetDiagnosticsGate,
  __resetHttpCallKnownSecrets,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  registerProviderSecrets,
  type HttpCall,
} from '@/lib/diagnostics'

import {
  checkProvider,
  providerFieldFaults,
  testTypedProvider,
  typedProviderValue,
  type ProviderCheckResult,
} from './provider-step'

// Wrapped, not replaced: the capture cases run the real calls, and an outcome case scripts one.
vi.mock('@/lib/ai', async (importOriginal) => {
  const actual = await importOriginal<{
    fetchModelCatalog: typeof fetchModelCatalog
    testProvider: typeof testProvider
  }>()
  return {
    ...actual,
    fetchModelCatalog: vi.fn(actual.fetchModelCatalog),
    testProvider: vi.fn(actual.testProvider),
  }
})

const fetchSpy = vi.mocked(fetchModelCatalog)
const testSpy = vi.mocked(testProvider)

const OPENROUTER_KEY = 'sk-or-onboarding-probe-0001'
const COMPATIBLE_KEY = 'sk-local-onboarding-probe-0002'
const NANOGPT_KEY = 'nano-onboarding-probe-key-0003'
const ENDPOINT = 'http://localhost:1234/v1'
const ENTRY: CatalogEntry = { id: 'qwen/qwen3-32b' }
const NOW = 1_765_432_100_000

// Unsaved, as Step 3 holds them: the redaction set starts empty, so only registration hides a key.
const OPENROUTER = typedProviderValue('prov_or', 'openrouter', {
  apiKey: OPENROUTER_KEY,
  endpoint: '',
})
const COMPATIBLE = typedProviderValue('prov_local', 'openai-compatible', {
  apiKey: COMPATIBLE_KEY,
  endpoint: ENDPOINT,
})

const AUTH: ProviderCheckResult = { ok: false, failure: { kind: 'auth' } }
const UNREACHABLE: ProviderCheckResult = { ok: false, failure: { kind: 'unreachable' } }
const LISTED: ProviderCheckResult = { ok: true, entries: [ENTRY], at: NOW }
const CHECK_OK: TestProviderResult = { ok: true }

type Sent = { method: string; url: string; headers: Record<string, string> }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function serve(answer: (sent: Sent) => Response): { fetchImpl: typeof fetch; sent: Sent[] } {
  const sent: Sent[] = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init)
    const entry: Sent = {
      method: request.method,
      url: request.url,
      headers: Object.fromEntries(request.headers.entries()),
    }
    sent.push(entry)
    return answer(entry)
  }
  return { fetchImpl, sent }
}

function openRouterAnswer(sent: Sent): Response {
  return sent.url.endsWith('/key')
    ? json({ data: { label: 'probe' } })
    : json({ data: [{ id: ENTRY.id }] })
}

function capturedCalls(): readonly HttpCall[] {
  return getDiagnosticsSnapshot().httpCalls
}

function logsOf(kind: string): Record<string, unknown>[] {
  return getDiagnosticsSnapshot()
    .logEntries.filter((entry) => entry.kind === kind)
    .map((entry) => entry.fields)
}

function serializedLogs(): string {
  return JSON.stringify(getDiagnosticsSnapshot().logEntries)
}

function liveSignal(): AbortSignal {
  return new AbortController().signal
}

// Never answers; rejects as a fetch does once its signal aborts.
function hang(signal: AbortSignal | undefined): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

beforeEach(() => {
  clearBuffers()
  __resetHttpCallKnownSecrets()
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
})

afterEach(() => {
  fetchSpy.mockReset()
  testSpy.mockReset()
  __resetDiagnosticsGate()
  __resetHttpCallKnownSecrets()
  clearBuffers()
})

describe('typedProviderValue', () => {
  it('holds the key as typed and no endpoint for a native type', () => {
    expect(
      typedProviderValue('prov_1', 'nanogpt', {
        apiKey: ' nano-key ',
        endpoint: 'http://ignored.test/v1',
      }),
    ).toStrictEqual({
      id: 'prov_1',
      type: 'nanogpt',
      displayName: '',
      apiKey: ' nano-key ',
      favoriteModelIds: [],
    })
  })

  it('holds the trimmed endpoint for OpenAI-compatible', () => {
    expect(
      typedProviderValue('prov_2', 'openai-compatible', {
        apiKey: '',
        endpoint: '  http://localhost:11434/v1  ',
      }),
    ).toStrictEqual({
      id: 'prov_2',
      type: 'openai-compatible',
      displayName: '',
      apiKey: '',
      favoriteModelIds: [],
      endpoint: 'http://localhost:11434/v1',
    })
  })
})

describe('providerFieldFaults', () => {
  it('refuses a pasted key with a trailing newline', () => {
    expect(
      providerFieldFaults('openrouter', { apiKey: `${OPENROUTER_KEY}\n`, endpoint: '' }),
    ).toStrictEqual({ apiKey: 'unsendableKey' })
  })

  it('refuses a key holding a non-ASCII character', () => {
    expect(providerFieldFaults('nanogpt', { apiKey: 'nano-kéy', endpoint: '' })).toStrictEqual({
      apiKey: 'unsendableKey',
    })
  })

  it.each(['', '   '])('needs an OpenAI-compatible endpoint: %j', (endpoint) => {
    expect(providerFieldFaults('openai-compatible', { apiKey: '', endpoint })).toStrictEqual({
      endpoint: 'endpointRequired',
    })
  })

  it.each(['localhost:11434/v1', 'ftp://host/v1', 'http://host/v1?x=1'])(
    'refuses an endpoint that is no http(s) URL: %s',
    (endpoint) => {
      expect(providerFieldFaults('openai-compatible', { apiKey: '', endpoint })).toStrictEqual({
        endpoint: 'endpointNotUrl',
      })
    },
  )

  it('reports a key fault and an endpoint fault together', () => {
    expect(
      providerFieldFaults('openai-compatible', { apiKey: 'key\n', endpoint: '' }),
    ).toStrictEqual({ apiKey: 'unsendableKey', endpoint: 'endpointRequired' })
  })

  it('passes an http endpoint with no key, the key being optional', () => {
    expect(
      providerFieldFaults('openai-compatible', {
        apiKey: '',
        endpoint: ' http://localhost:11434/v1 ',
      }),
    ).toStrictEqual({})
  })

  it('ignores the endpoint field on a native type', () => {
    expect(
      providerFieldFaults('nvidia-nim', { apiKey: 'nvapi-key', endpoint: 'not a url' }),
    ).toStrictEqual({})
  })
})

describe('the capture never holds the typed key (Definition of done: No key in the call log)', () => {
  it("finds OpenRouter's key sent on its /key check, then only redacted in the capture", async () => {
    const { fetchImpl, sent } = serve(openRouterAnswer)

    const result = await checkProvider(OPENROUTER, {
      signal: liveSignal(),
      fetchImpl,
      now: () => NOW,
    })

    expect(result).toMatchObject({ ok: true, at: NOW })
    expect(result.ok && result.entries.map((entry) => entry.id)).toEqual([ENTRY.id])
    const keyRequest = sent.find((request) => request.url.endsWith('/key'))
    expect(keyRequest?.headers.authorization).toBe(`Bearer ${OPENROUTER_KEY}`)
    expect(capturedCalls()).toHaveLength(sent.length)
    const keyCall = capturedCalls().find((call) => call.url.endsWith('/key'))
    expect(keyCall?.source).toBe('provider:prov_or')
    expect(keyCall?.requestHeaders.authorization).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(OPENROUTER_KEY)
    expect(serializedLogs()).not.toContain(OPENROUTER_KEY)
  })

  it('finds the OpenAI-compatible key sent on the catalog request, then only redacted', async () => {
    const { fetchImpl, sent } = serve(() => json({ data: [{ id: 'local-chat' }] }))

    const result = await checkProvider(COMPATIBLE, {
      signal: liveSignal(),
      fetchImpl,
      now: () => NOW,
    })

    expect(result).toMatchObject({ ok: true, at: NOW })
    expect(sent).toHaveLength(1)
    expect(sent[0]?.url).toBe(`${ENDPOINT}/models`)
    expect(sent[0]?.headers.authorization).toBe(`Bearer ${COMPATIBLE_KEY}`)
    expect(capturedCalls()).toHaveLength(1)
    expect(capturedCalls()[0]?.requestHeaders.authorization).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(COMPATIBLE_KEY)
  })

  it("redacts Test's key check the same way", async () => {
    const { fetchImpl, sent } = serve(openRouterAnswer)

    expect(await testTypedProvider(OPENROUTER, { signal: liveSignal(), fetchImpl })).toStrictEqual({
      ok: true,
    })

    expect(sent.find((request) => request.url.endsWith('/key'))?.headers.authorization).toBe(
      `Bearer ${OPENROUTER_KEY}`,
    )
    expect(capturedCalls()).toHaveLength(sent.length)
    expect(
      capturedCalls().find((call) => call.url.endsWith('/key'))?.requestHeaders.authorization,
    ).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(OPENROUTER_KEY)
  })

  it('logs a failed fetch by type and kind, never the key', async () => {
    const { fetchImpl } = serve(() => json({ error: 'boom' }, 500))

    expect(await checkProvider(COMPATIBLE, { signal: liveSignal(), fetchImpl })).toStrictEqual(
      UNREACHABLE,
    )

    expect(logsOf('provider.onboarding_catalog_fetch_failed')).toStrictEqual([
      { type: 'openai-compatible', kind: 'http', status: 500 },
    ])
    expect(serializedLogs()).not.toContain(COMPATIBLE_KEY)
  })

  it('logs a rejected key by type and kind, never the key', async () => {
    const { fetchImpl } = serve((sent) =>
      sent.url.endsWith('/key') ? json({ error: 'no' }, 401) : json({ data: [{ id: ENTRY.id }] }),
    )

    expect(await checkProvider(OPENROUTER, { signal: liveSignal(), fetchImpl })).toStrictEqual(AUTH)

    expect(logsOf('provider.onboarding_key_check_failed')).toStrictEqual([
      { type: 'openrouter', kind: 'auth', status: 401 },
    ])
    expect(logsOf('provider.onboarding_catalog_fetch_failed')).toStrictEqual([])
    expect(serializedLogs()).not.toContain(OPENROUTER_KEY)
  })
})

describe('checkProvider, native', () => {
  it("starts the fetch and the key check together, both on the caller's signal", async () => {
    let release: ((entries: CatalogEntry[]) => void) | undefined
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise<CatalogEntry[]>((resolve) => {
          release = resolve
        }),
    )
    testSpy.mockResolvedValueOnce(CHECK_OK)
    const controller = new AbortController()
    const { fetchImpl } = serve(() => json({}))

    const pending = checkProvider(OPENROUTER, {
      signal: controller.signal,
      fetchImpl,
      now: () => NOW,
    })

    // The key check started before the fetch answered.
    expect(testSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy.mock.calls[0]?.[1]?.signal).toBe(controller.signal)
    expect(testSpy.mock.calls[0]?.[1]?.signal).toBe(controller.signal)
    expect(fetchSpy.mock.calls[0]?.[1]?.fetchImpl).toBe(fetchImpl)
    expect(testSpy.mock.calls[0]?.[1]?.fetchImpl).toBe(fetchImpl)
    release?.([ENTRY])
    expect(await pending).toStrictEqual(LISTED)
  })

  type NativeCase = [
    name: string,
    fetched: () => Promise<CatalogEntry[]>,
    checked: TestProviderResult,
    expected: ProviderCheckResult,
  ]

  const listed = () => Promise.resolve([ENTRY])

  it.each<NativeCase>([
    ['a listed model and an ok key check', listed, CHECK_OK, LISTED],
    ['an empty list', () => Promise.resolve([]), CHECK_OK, UNREACHABLE],
    [
      'a fetch network error',
      () => Promise.reject(new CatalogFetchError('network')),
      CHECK_OK,
      UNREACHABLE,
    ],
    [
      'a fetch timeout',
      () => Promise.reject(new CatalogFetchError('timeout')),
      CHECK_OK,
      UNREACHABLE,
    ],
    [
      'a fetch http error',
      () => Promise.reject(new CatalogFetchError('http', 502)),
      CHECK_OK,
      UNREACHABLE,
    ],
    ['a key check network failure', listed, { ok: false, kind: 'network' }, UNREACHABLE],
    ['a key check timeout', listed, { ok: false, kind: 'timeout' }, UNREACHABLE],
    ['a key check http failure', listed, { ok: false, kind: 'http', status: 500 }, UNREACHABLE],
    ['a key check empty list', listed, { ok: false, kind: 'empty' }, UNREACHABLE],
    ['a rejected key', listed, { ok: false, kind: 'auth', status: 401 }, AUTH],
    [
      'a rejected key beside a failed fetch',
      () => Promise.reject(new CatalogFetchError('http', 500)),
      { ok: false, kind: 'auth', status: 403 },
      AUTH,
    ],
    [
      'a fetch that throws something else',
      () => Promise.reject(new Error('no catalog')),
      CHECK_OK,
      UNREACHABLE,
    ],
  ])('%s', async (_name, fetched, checked, expected) => {
    fetchSpy.mockImplementationOnce(fetched)
    testSpy.mockResolvedValueOnce(checked)

    expect(await checkProvider(OPENROUTER, { signal: liveSignal(), now: () => NOW })).toStrictEqual(
      expected,
    )
  })

  it('logs a failed fetch and a failed key check apart, each by type and kind', async () => {
    fetchSpy.mockRejectedValueOnce(new CatalogFetchError('http', 500))
    testSpy.mockResolvedValueOnce({ ok: false, kind: 'auth', status: 401 })

    await checkProvider(OPENROUTER, { signal: liveSignal() })

    expect(logsOf('provider.onboarding_catalog_fetch_failed')).toStrictEqual([
      { type: 'openrouter', kind: 'http', status: 500 },
    ])
    expect(logsOf('provider.onboarding_key_check_failed')).toStrictEqual([
      { type: 'openrouter', kind: 'auth', status: 401 },
    ])
  })

  it('logs an empty native list as the fetch failing empty', async () => {
    fetchSpy.mockResolvedValueOnce([])
    testSpy.mockResolvedValueOnce(CHECK_OK)

    await checkProvider(OPENROUTER, { signal: liveSignal() })

    expect(logsOf('provider.onboarding_catalog_fetch_failed')).toStrictEqual([
      { type: 'openrouter', kind: 'empty' },
    ])
  })

  it('logs a throw that is no fetch failure as unexpected, with its message', async () => {
    fetchSpy.mockRejectedValueOnce(new Error('no catalog'))
    testSpy.mockResolvedValueOnce(CHECK_OK)

    await checkProvider(OPENROUTER, { signal: liveSignal() })

    expect(logsOf('provider.onboarding_catalog_fetch_failed')).toStrictEqual([
      { type: 'openrouter', kind: 'unexpected', error: 'no catalog' },
    ])
  })

  it("logs a key check's unexpected throw with the registered key redacted from its message", async () => {
    // The real calls register the key before anything can throw; the scripted ones don't.
    registerProviderSecrets(OPENROUTER)
    fetchSpy.mockResolvedValueOnce([ENTRY])
    testSpy.mockRejectedValueOnce(new Error(`refused Bearer ${OPENROUTER_KEY}`))

    await checkProvider(OPENROUTER, { signal: liveSignal() })

    expect(logsOf('provider.onboarding_key_check_failed')).toStrictEqual([
      { type: 'openrouter', kind: 'unexpected', error: 'refused Bearer ***' },
    ])
  })

  it("rejects with the caller's abort while both calls run, logging nothing", async () => {
    fetchSpy.mockImplementationOnce((_provider, opts) => hang(opts?.signal))
    testSpy.mockImplementationOnce((_provider, opts) => hang(opts?.signal))
    const controller = new AbortController()
    const reason = new DOMException('stopped', 'AbortError')

    const pending = checkProvider(OPENROUTER, { signal: controller.signal })
    controller.abort(reason)

    await expect(pending).rejects.toBe(reason)
    expect(getDiagnosticsSnapshot().logEntries).toStrictEqual([])
  })

  it("rejects with the caller's abort once the fetch answered and the key check is running", async () => {
    fetchSpy.mockResolvedValueOnce([ENTRY])
    testSpy.mockImplementationOnce((_provider, opts) => hang(opts?.signal))
    const controller = new AbortController()
    const reason = new DOMException('stopped', 'AbortError')

    const pending = checkProvider(OPENROUTER, { signal: controller.signal })
    const settled = expect(pending).rejects.toBe(reason)
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort(reason)

    await settled
    expect(getDiagnosticsSnapshot().logEntries).toStrictEqual([])
  })

  it("rejects with the caller's abort once the key check answered and the fetch is running", async () => {
    fetchSpy.mockImplementationOnce((_provider, opts) => hang(opts?.signal))
    testSpy.mockResolvedValueOnce(CHECK_OK)
    const controller = new AbortController()
    const reason = new DOMException('stopped', 'AbortError')

    const pending = checkProvider(OPENROUTER, { signal: controller.signal })
    const settled = expect(pending).rejects.toBe(reason)
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort(reason)

    await settled
    expect(getDiagnosticsSnapshot().logEntries).toStrictEqual([])
  })
})

describe('checkProvider, OpenAI-compatible', () => {
  it.each<[string, CatalogEntry[]]>([
    ['a list', [ENTRY]],
    ['an empty list', []],
  ])('advances on %s, with no key check', async (_name, entries) => {
    fetchSpy.mockResolvedValueOnce(entries)

    expect(await checkProvider(COMPATIBLE, { signal: liveSignal(), now: () => NOW })).toStrictEqual(
      { ok: true, entries, at: NOW },
    )
    expect(testSpy).not.toHaveBeenCalled()
    expect(getDiagnosticsSnapshot().logEntries).toStrictEqual([])
  })

  it('returns unreachable for a failed fetch, with no key check', async () => {
    fetchSpy.mockRejectedValueOnce(new CatalogFetchError('network'))

    expect(await checkProvider(COMPATIBLE, { signal: liveSignal() })).toStrictEqual(UNREACHABLE)
    expect(testSpy).not.toHaveBeenCalled()
    expect(logsOf('provider.onboarding_catalog_fetch_failed')).toStrictEqual([
      { type: 'openai-compatible', kind: 'network' },
    ])
  })

  it("rejects with the caller's abort", async () => {
    fetchSpy.mockImplementationOnce((_provider, opts) => hang(opts?.signal))
    const controller = new AbortController()
    const reason = new DOMException('stopped', 'AbortError')

    const pending = checkProvider(COMPATIBLE, { signal: controller.signal })
    controller.abort(reason)

    await expect(pending).rejects.toBe(reason)
  })
})

describe('testTypedProvider', () => {
  const NANOGPT = typedProviderValue('prov_nano', 'nanogpt', { apiKey: NANOGPT_KEY, endpoint: '' })

  it("returns the check on the caller's signal and logs a failure by type and kind", async () => {
    testSpy.mockResolvedValueOnce({ ok: false, kind: 'auth', status: 401 })
    const controller = new AbortController()

    expect(await testTypedProvider(NANOGPT, { signal: controller.signal })).toStrictEqual({
      ok: false,
      kind: 'auth',
      status: 401,
    })

    expect(testSpy.mock.calls[0]?.[1]?.signal).toBe(controller.signal)
    expect(logsOf('provider.onboarding_test_failed')).toStrictEqual([
      { type: 'nanogpt', kind: 'auth', status: 401 },
    ])
    expect(serializedLogs()).not.toContain(NANOGPT_KEY)
  })

  it('logs nothing for an ok check', async () => {
    testSpy.mockResolvedValueOnce(CHECK_OK)

    expect(await testTypedProvider(NANOGPT, { signal: liveSignal() })).toStrictEqual(CHECK_OK)
    expect(getDiagnosticsSnapshot().logEntries).toStrictEqual([])
  })

  it("rejects with the caller's abort", async () => {
    testSpy.mockImplementationOnce((_provider, opts) => hang(opts?.signal))
    const controller = new AbortController()
    const reason = new DOMException('stopped', 'AbortError')

    const pending = testTypedProvider(NANOGPT, { signal: controller.signal })
    controller.abort(reason)

    await expect(pending).rejects.toBe(reason)
  })
})
