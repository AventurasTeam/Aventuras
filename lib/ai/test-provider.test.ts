import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS, type ProviderInstance } from '@/lib/db'
import { __resetHttpCallKnownSecrets } from '@/lib/diagnostics'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'

import type { ProviderType } from './provider-wire'
import { NIM_KEY_CHECK_TRY_MS, testProvider, type TestProviderResult } from './test-provider'
import type { ProviderInstanceWithStub } from './types'

const KEY = 'sk-typed-test-key-0001'

// Stored under the id the tested values share, with another key: Test must use the value.
const STORED: ProviderInstance = {
  id: 'prov-under-test',
  type: 'openrouter',
  displayName: 'Stored',
  apiKey: 'sk-stored-key-0002',
  favoriteModelIds: [],
}

function valueOf(
  type: ProviderType,
  overrides: Partial<ProviderInstanceWithStub> = {},
): ProviderInstanceWithStub {
  return {
    id: STORED.id,
    type,
    displayName: 'Typed',
    apiKey: KEY,
    favoriteModelIds: [],
    ...(type === 'openai-compatible' ? { endpoint: 'http://localhost:1234/v1' } : {}),
    ...overrides,
  }
}

type Sent = {
  method: string
  url: string
  headers: Record<string, string>
  body: string | null
  signal: AbortSignal
}

function serve(route: (sent: Sent, index: number) => Response | Promise<Response>): {
  fetchImpl: typeof fetch
  sent: Sent[]
} {
  const sent: Sent[] = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init)
    const entry: Sent = {
      method: request.method,
      url: request.url,
      headers: Object.fromEntries(request.headers.entries()),
      body: request.method === 'GET' ? null : await request.text(),
      signal: request.signal,
    }
    sent.push(entry)
    return route(entry, sent.length - 1)
  }
  return { fetchImpl, sent }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

// Never answers, rejecting as a fetch does once its signal aborts.
function hang(signal: AbortSignal): Promise<Response> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason)
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

// `hang`, its rejection held until `released`: a transport that reports a cancellation late.
function hangReportingLate(signal: AbortSignal, released: Promise<void>): Promise<Response> {
  return hang(signal).catch(async (error: unknown) => {
    await released
    throw error
  })
}

// expo/fetch on Android: clone() throws, and a cancelled request's text() resolves with the body
// read so far rather than rejecting.
function expoCancelledRead(signal: AbortSignal, partial: string, status: number): Response {
  const response = new Response(null, {
    status,
    headers: { 'content-type': 'application/json' },
  })
  Object.defineProperty(response, 'clone', {
    value: () => {
      throw new Error('Not implemented')
    },
  })
  Object.defineProperty(response, 'text', {
    value: () =>
      new Promise<string>((resolve) => {
        if (signal.aborted) resolve(partial)
        else signal.addEventListener('abort', () => resolve(partial), { once: true })
      }),
  })
  return response
}

function later(ms: number, response: Response): Promise<Response> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(response), ms)
  })
}

function modelOf(sent: Sent): string | undefined {
  return sent.body === null ? undefined : (JSON.parse(sent.body) as { model?: string }).model
}

function watch(promise: Promise<unknown>): { settled: () => boolean; outcome: Promise<unknown> } {
  let done = false
  const outcome = promise.then(
    (value) => {
      done = true
      return value
    },
    (error: unknown) => {
      done = true
      return error
    },
  )
  return { settled: () => done, outcome }
}

function nimPage(ids: readonly string[]): unknown {
  return {
    object: 'list',
    data: ids.map((id) => ({ id, object: 'model', owned_by: id.split('/')[0] })),
  }
}

const OPENROUTER_PAGE = {
  data: [{ id: 'qwen/qwen3-32b', context_length: 40960, supported_parameters: ['tools'] }],
}
const NANOGPT_PAGE = {
  object: 'list',
  data: [{ id: 'prism-ml/ternary-bonsai-2-27b', capabilities: { tool_calling: true } }],
}
// The first id is one NIM's filter drops; the first it keeps sent nothing for 90 s on a good key.
const NIM_PAGE = nimPage([
  'nvidia/nv-embedqa-mistral-7b-v2',
  'z-ai/glm-5.3-flash',
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'google/gemma-3-12b-it',
])
const NIM_KEPT = [
  'z-ai/glm-5.3-flash',
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'google/gemma-3-12b-it',
]
// More kept models than the 30 s bound has 5 s tries for.
const NIM_LONG_PAGE = nimPage([
  'google/gemma-3-12b-it',
  'google/gemma-3-4b-it',
  'minimaxai/minimax-m3.1-flash',
  'mistralai/mistral-large-4-1t-a52b',
  'moonshotai/kimi-k3.1-pro',
  'nvidia/cosmos-reason2-8b',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'z-ai/glm-5.3-flash',
])
const GOOGLE_KEY_INVALID = {
  error: {
    code: 400,
    message: 'API key not valid. Please pass a valid API key.',
    status: 'INVALID_ARGUMENT',
    details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }],
  },
}

describe('testProvider', () => {
  let before: ReturnType<typeof appSettingsStore.getAppSettings>

  beforeEach(async () => {
    await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, providers: [STORED] }))
    before = appSettingsStore.getAppSettings()
  })

  afterEach(() => {
    expect(appSettingsStore.getAppSettings()).toStrictEqual(before)
    appSettingsStore.__reset()
    __resetHttpCallKnownSecrets()
  })

  it("gives each of NIM's key-check tries 5 s", () => {
    expect(NIM_KEY_CHECK_TRY_MS).toBe(5_000)
  })

  it('types a status onto auth and http alone', () => {
    const typeOnly = (): TestProviderResult[] => [
      { ok: false, kind: 'http', status: 500 },
      // @ts-expect-error an auth failure carries its status
      { ok: false, kind: 'auth' },
      // @ts-expect-error an empty list carries none
      { ok: false, kind: 'empty', status: 200 },
    ]
    expect(typeof typeOnly).toBe('function')
  })

  it.each<[ProviderType, unknown]>([
    ['anthropic', { data: [{ id: 'claude-haiku-4-5-20251001' }], has_more: false }],
    ['openai', { object: 'list', data: [{ id: 'gpt-4o' }] }],
    [
      'google',
      {
        models: [
          { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
        ],
      },
    ],
    ['openai-compatible', { data: [{ id: 'local-model' }] }],
  ])('%s: ok on a listed model, its catalog the key check', async (type, page) => {
    const { fetchImpl, sent } = serve(() => json(page))
    expect(await testProvider(valueOf(type), { fetchImpl })).toStrictEqual({ ok: true })
    expect(sent).toHaveLength(1)
  })

  it('openai-compatible: ok keyless, sending no auth', async () => {
    const { fetchImpl, sent } = serve(() => json({ data: [{ id: 'local-model' }] }))
    expect(
      await testProvider(valueOf('openai-compatible', { apiKey: '' }), { fetchImpl }),
    ).toStrictEqual({ ok: true })
    expect(sent[0].headers).toStrictEqual({})
  })

  it("openrouter: ok when /key takes the value's key, not the stored one", async () => {
    const { fetchImpl, sent } = serve((_sent, index) =>
      index === 0 ? json(OPENROUTER_PAGE) : json({ data: { label: 'sk-or-…0001' } }),
    )
    expect(await testProvider(valueOf('openrouter'), { fetchImpl })).toStrictEqual({ ok: true })
    expect(sent.map((request) => `${request.method} ${request.url}`)).toStrictEqual([
      'GET https://openrouter.ai/api/v1/models',
      'GET https://openrouter.ai/api/v1/key',
    ])
    expect(sent[1].headers).toStrictEqual({ authorization: `Bearer ${KEY}` })
  })

  it.each<[string, string | undefined, string]>([
    ['the default base', undefined, 'https://nano-gpt.com/api/personalized/v1/models'],
    [
      'the subscription base',
      'https://nano-gpt.com/api/subscription/v1',
      'https://nano-gpt.com/api/personalized/v1/models',
    ],
    [
      'the paid base',
      'https://nano-gpt.com/api/paid/v1',
      'https://nano-gpt.com/api/personalized/v1/models',
    ],
    [
      'the subscription base on api.nano-gpt.com',
      'https://api.nano-gpt.com/api/subscription/v1',
      'https://api.nano-gpt.com/api/personalized/v1/models',
    ],
    [
      'the paid base on api.nano-gpt.com',
      'https://api.nano-gpt.com/api/paid/v1',
      'https://api.nano-gpt.com/api/personalized/v1/models',
    ],
    [
      'a proxy base ending /v1',
      'https://proxy.test/nano/v1',
      'https://proxy.test/nano/personalized/v1/models',
    ],
    [
      'a base without /v1',
      'https://proxy.test/nano',
      'https://proxy.test/nano/personalized/v1/models',
    ],
  ])('nanogpt: checks the key on the personalized route of %s', async (_label, endpoint, url) => {
    const { fetchImpl, sent } = serve((_sent, index) =>
      index === 0 ? json(NANOGPT_PAGE) : json({ object: 'list', data: [] }),
    )
    expect(
      await testProvider(valueOf('nanogpt', endpoint === undefined ? {} : { endpoint }), {
        fetchImpl,
      }),
    ).toStrictEqual({ ok: true })
    expect(sent[1]).toMatchObject({ method: 'GET', url })
    expect(sent[1].headers).toStrictEqual({ authorization: `Bearer ${KEY}` })
  })

  it('nvidia-nim: names the first model its filter keeps in a POST with no messages; a 400 passes', async () => {
    const { fetchImpl, sent } = serve((_sent, index) =>
      index === 0 ? json(NIM_PAGE) : json({ status: 400, title: 'Bad Request' }, 400),
    )
    expect(await testProvider(valueOf('nvidia-nim'), { fetchImpl })).toStrictEqual({ ok: true })
    expect(sent).toHaveLength(2)
    expect(sent[1]).toMatchObject({
      method: 'POST',
      url: 'https://integrate.api.nvidia.com/v1/chat/completions',
      body: JSON.stringify({ model: 'z-ai/glm-5.3-flash' }),
    })
    expect(sent[1].headers).toStrictEqual({
      authorization: `Bearer ${KEY}`,
      'content-type': 'application/json',
    })
  })

  it.each([200, 404, 422, 500])('nvidia-nim: a %s on the key check passes', async (status) => {
    const { fetchImpl } = serve((_sent, index) =>
      index === 0 ? json(NIM_PAGE) : json({ status }, status),
    )
    expect(await testProvider(valueOf('nvidia-nim'), { fetchImpl })).toStrictEqual({ ok: true })
  })

  it.each<[string, ProviderType, (index: number) => Response, number, number]>([
    [
      "openrouter's /key 401 with a listed catalog",
      'openrouter',
      (index) =>
        index === 0
          ? json(OPENROUTER_PAGE)
          : json({ error: { code: 401, message: 'No auth' } }, 401),
      401,
      2,
    ],
    [
      "nanogpt's personalized route 401",
      'nanogpt',
      (index) => (index === 0 ? json(NANOGPT_PAGE) : json({ error: 'Invalid API key' }, 401)),
      401,
      2,
    ],
    [
      "openrouter's /key 403 with a listed catalog",
      'openrouter',
      (index) =>
        index === 0
          ? json(OPENROUTER_PAGE)
          : json({ error: { code: 403, message: 'Denied' } }, 403),
      403,
      2,
    ],
    [
      "nanogpt's personalized route 403",
      'nanogpt',
      (index) => (index === 0 ? json(NANOGPT_PAGE) : json({ error: 'Forbidden' }, 403)),
      403,
      2,
    ],
    [
      "nvidia-nim's key check 403",
      'nvidia-nim',
      (index) =>
        index === 0
          ? json(NIM_PAGE)
          : json({ status: 403, title: 'Forbidden', detail: 'Authorization failed' }, 403),
      403,
      2,
    ],
    [
      "nvidia-nim's key check 401",
      'nvidia-nim',
      (index) => (index === 0 ? json(NIM_PAGE) : json({ status: 401 }, 401)),
      401,
      2,
    ],
    [
      "anthropic's catalog 401",
      'anthropic',
      () => json({ type: 'error', error: { type: 'authentication_error' } }, 401),
      401,
      1,
    ],
    [
      "openai's catalog 401",
      'openai',
      () => json({ error: { code: 'invalid_api_key' } }, 401),
      401,
      1,
    ],
    [
      "google's catalog 400 naming API_KEY_INVALID",
      'google',
      () => json(GOOGLE_KEY_INVALID, 400),
      400,
      1,
    ],
  ])('auth from %s', async (_label, type, respond, status, requests) => {
    const { fetchImpl, sent } = serve((_sent, index) => respond(index))
    expect(await testProvider(valueOf(type), { fetchImpl })).toStrictEqual({
      ok: false,
      kind: 'auth',
      status,
    })
    expect(sent).toHaveLength(requests)
  })

  it('openrouter: empty once /key passes on an empty list', async () => {
    const { fetchImpl, sent } = serve((_sent, index) =>
      index === 0 ? json({ data: [] }) : json({ data: { label: 'x' } }),
    )
    expect(await testProvider(valueOf('openrouter'), { fetchImpl })).toStrictEqual({
      ok: false,
      kind: 'empty',
    })
    expect(sent).toHaveLength(2)
  })

  it('openrouter: a refused key on an empty list is auth, not empty', async () => {
    const { fetchImpl } = serve((_sent, index) =>
      index === 0 ? json({ data: [] }) : json({ error: { code: 401 } }, 401),
    )
    expect(await testProvider(valueOf('openrouter'), { fetchImpl })).toStrictEqual({
      ok: false,
      kind: 'auth',
      status: 401,
    })
  })

  it('nvidia-nim: empty with no key check when its filter keeps nothing', async () => {
    const { fetchImpl, sent } = serve(() => json(nimPage(['nvidia/embed-qa-4', 'nvidia/nvclip'])))
    expect(await testProvider(valueOf('nvidia-nim'), { fetchImpl })).toStrictEqual({
      ok: false,
      kind: 'empty',
    })
    expect(sent).toHaveLength(1)
  })

  it('anthropic: an empty list is empty', async () => {
    const { fetchImpl } = serve(() => json({ data: [], has_more: false }))
    expect(await testProvider(valueOf('anthropic'), { fetchImpl })).toStrictEqual({
      ok: false,
      kind: 'empty',
    })
  })

  it('network when the catalog fetch rejects', async () => {
    const { fetchImpl } = serve(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(await testProvider(valueOf('openai'), { fetchImpl })).toStrictEqual({
      ok: false,
      kind: 'network',
    })
  })

  it("network when openrouter's /key rejects", async () => {
    const { fetchImpl } = serve((_sent, index) =>
      index === 0 ? json(OPENROUTER_PAGE) : Promise.reject(new TypeError('Failed to fetch')),
    )
    expect(await testProvider(valueOf('openrouter'), { fetchImpl })).toStrictEqual({
      ok: false,
      kind: 'network',
    })
  })

  it("network when NIM's key check rejects before its wait runs out", async () => {
    const { fetchImpl, sent } = serve((_sent, index) =>
      index === 0 ? json(NIM_PAGE) : Promise.reject(new TypeError('Failed to fetch')),
    )
    expect(await testProvider(valueOf('nvidia-nim'), { fetchImpl })).toStrictEqual({
      ok: false,
      kind: 'network',
    })
    expect(sent).toHaveLength(2)
  })

  it.each<[string, ProviderType, (index: number) => Response, number]>([
    ['a catalog 500', 'openai', () => new Response('upstream down', { status: 500 }), 500],
    [
      "openrouter's /key 500",
      'openrouter',
      (index) => (index === 0 ? json(OPENROUTER_PAGE) : new Response('down', { status: 500 })),
      500,
    ],
    [
      "nanogpt's personalized route 404",
      'nanogpt',
      (index) => (index === 0 ? json(NANOGPT_PAGE) : json({ error: 'Not found' }, 404)),
      404,
    ],
  ])('http with the status on %s', async (_label, type, respond, status) => {
    const { fetchImpl } = serve((_sent, index) => respond(index))
    expect(await testProvider(valueOf(type), { fetchImpl })).toStrictEqual({
      ok: false,
      kind: 'http',
      status,
    })
  })

  it('rejects a stub value with a plain error, sending nothing', async () => {
    const { fetchImpl, sent } = serve(() => json({ data: [] }))
    await expect(
      testProvider({ ...valueOf('openai'), type: 'stub' }, { fetchImpl }),
    ).rejects.toThrow(/stub/)
    expect(sent).toHaveLength(0)
  })

  it('rejects an OpenAI-compatible value with no endpoint, sending nothing', async () => {
    const { fetchImpl, sent } = serve(() => json({ data: [] }))
    await expect(
      testProvider(valueOf('openai-compatible', { endpoint: undefined }), { fetchImpl }),
    ).rejects.toThrow(/endpoint/)
    expect(sent).toHaveLength(0)
  })

  describe('timing', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('times out at 30 s when the catalog never answers', async () => {
      const { fetchImpl, sent } = serve((request) => hang(request.signal))
      const run = watch(testProvider(valueOf('openai'), { fetchImpl }))
      await vi.advanceTimersByTimeAsync(29_999)
      expect(run.settled()).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await run.outcome).toStrictEqual({ ok: false, kind: 'timeout' })
      expect(sent).toHaveLength(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('times out at 30 s across both requests: the catalog answers at 20 s, the key check never', async () => {
      const { fetchImpl, sent } = serve((request, index) =>
        index === 0 ? later(20_000, json(OPENROUTER_PAGE)) : hang(request.signal),
      )
      const run = watch(testProvider(valueOf('openrouter'), { fetchImpl }))
      await vi.advanceTimersByTimeAsync(29_999)
      expect(run.settled()).toBe(false)
      expect(sent).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(1)
      expect(await run.outcome).toStrictEqual({ ok: false, kind: 'timeout' })
      expect(sent[1].signal.aborted).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    })

    it("NIM: a silent model's try ends at 5 s and the next model is asked", async () => {
      const { fetchImpl, sent } = serve((request, index) => {
        if (index === 0) return json(NIM_PAGE)
        return modelOf(request) === 'z-ai/glm-5.3-flash'
          ? hang(request.signal)
          : json({ status: 422, title: 'Unprocessable Entity' }, 422)
      })
      const run = watch(testProvider(valueOf('nvidia-nim'), { fetchImpl }))
      await vi.advanceTimersByTimeAsync(4_999)
      expect(run.settled()).toBe(false)
      expect(sent.slice(1).map(modelOf)).toStrictEqual(['z-ai/glm-5.3-flash'])
      await vi.advanceTimersByTimeAsync(1)
      expect(await run.outcome).toStrictEqual({ ok: true })
      expect(sent.slice(1).map(modelOf)).toStrictEqual([
        'z-ai/glm-5.3-flash',
        'nvidia/nemotron-3.5-lightning-30b-a3b',
      ])
      expect(sent[1].signal.aborted).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('NIM: a refused key on the next model after a silent one is auth', async () => {
      const { fetchImpl } = serve((request, index) => {
        if (index === 0) return json(NIM_PAGE)
        return modelOf(request) === 'z-ai/glm-5.3-flash'
          ? hang(request.signal)
          : json({ status: 403, title: 'Forbidden' }, 403)
      })
      const run = watch(testProvider(valueOf('nvidia-nim'), { fetchImpl }))
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await run.outcome).toStrictEqual({ ok: false, kind: 'auth', status: 403 })
    })

    it('NIM: every kept model silent until the list runs out is timeout', async () => {
      const { fetchImpl, sent } = serve((request, index) =>
        index === 0 ? json(NIM_PAGE) : hang(request.signal),
      )
      const run = watch(testProvider(valueOf('nvidia-nim'), { fetchImpl }))
      await vi.advanceTimersByTimeAsync(14_999)
      expect(run.settled()).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await run.outcome).toStrictEqual({ ok: false, kind: 'timeout' })
      expect(sent.slice(1).map(modelOf)).toStrictEqual(NIM_KEPT)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('NIM: every model silent until the 30 s bound is timeout, six tries in', async () => {
      const { fetchImpl, sent } = serve((request, index) =>
        index === 0 ? json(NIM_LONG_PAGE) : hang(request.signal),
      )
      const run = watch(testProvider(valueOf('nvidia-nim'), { fetchImpl }))
      await vi.advanceTimersByTimeAsync(29_999)
      expect(run.settled()).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await run.outcome).toStrictEqual({ ok: false, kind: 'timeout' })
      expect(sent.slice(1)).toHaveLength(6)
      expect(vi.getTimerCount()).toBe(0)
    })

    it.each<[string, () => ProviderInstanceWithStub]>([
      ['a stub value', () => ({ ...valueOf('openai'), type: 'stub' })],
      [
        'an OpenAI-compatible value with no endpoint',
        () => valueOf('openai-compatible', { endpoint: undefined }),
      ],
    ])('leaves no timer after refusing %s', async (_label, value) => {
      const { fetchImpl } = serve(() => json({ data: [] }))
      await expect(testProvider(value(), { fetchImpl })).rejects.toThrow()
      expect(vi.getTimerCount()).toBe(0)
    })

    it.each<[string, () => Response | Promise<Response>, TestProviderResult]>([
      ['a 401', () => json({}, 401), { ok: false, kind: 'auth', status: 401 }],
      ['a 500', () => json({}, 500), { ok: false, kind: 'http', status: 500 }],
      [
        'a rejected fetch',
        () => Promise.reject(new TypeError('Failed to fetch')),
        { ok: false, kind: 'network' },
      ],
      ['a malformed 200', () => json({ data: {} }), { ok: false, kind: 'http', status: 200 }],
    ])('leaves no timer once the catalog fails on %s', async (_label, answer, result) => {
      const { fetchImpl } = serve(answer)
      expect(await testProvider(valueOf('openai'), { fetchImpl })).toStrictEqual(result)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('NIM: an answered try leaves no timer behind', async () => {
      const { fetchImpl } = serve((_sent, index) =>
        index === 0 ? json(NIM_PAGE) : json({ status: 400 }, 400),
      )
      expect(await testProvider(valueOf('nvidia-nim'), { fetchImpl })).toStrictEqual({ ok: true })
      expect(vi.getTimerCount()).toBe(0)
    })

    it("rejects with the caller's abort during the catalog fetch", async () => {
      const controller = new AbortController()
      const reason = new DOMException('stopped', 'AbortError')
      const { fetchImpl } = serve((request) => hang(request.signal))
      const run = watch(testProvider(valueOf('openai'), { fetchImpl, signal: controller.signal }))
      await vi.advanceTimersByTimeAsync(1_000)
      controller.abort(reason)
      expect(await run.outcome).toBe(reason)
      expect(vi.getTimerCount()).toBe(0)
    })

    it("rejects an aborted Test whose URL doesn't parse with the abort, holding neither URL nor key", async () => {
      const controller = new AbortController()
      const reason = new DOMException('stopped', 'AbortError')
      controller.abort(reason)
      const { fetchImpl, sent } = serve(() => json({ models: [] }))
      const error = await testProvider(
        valueOf('google', { endpoint: 'https://generativelanguage.googleapis.com:999999/v1beta' }),
        { fetchImpl, signal: controller.signal },
      ).catch((thrown: unknown) => thrown)
      expect(error).toBe(reason)
      expect(String(error)).not.toContain(KEY)
      expect(String(error)).not.toContain('generativelanguage')
      expect(sent).toHaveLength(0)
    })

    it.each<[ProviderType, unknown]>([
      ['openrouter', OPENROUTER_PAGE],
      ['nanogpt', NANOGPT_PAGE],
    ])("%s: rejects with the caller's abort while the key check hangs", async (type, page) => {
      const controller = new AbortController()
      const reason = new DOMException('stopped', 'AbortError')
      const { fetchImpl, sent } = serve((request, index) =>
        index === 0 ? json(page) : hang(request.signal),
      )
      const run = watch(testProvider(valueOf(type), { fetchImpl, signal: controller.signal }))
      await vi.advanceTimersByTimeAsync(1_000)
      expect(sent).toHaveLength(2)
      controller.abort(reason)
      expect(await run.outcome).toBe(reason)
      expect(vi.getTimerCount()).toBe(0)
    })

    it("rejects with the caller's abort during NIM's key check", async () => {
      const controller = new AbortController()
      const reason = new DOMException('stopped', 'AbortError')
      const { fetchImpl, sent } = serve((request, index) =>
        index === 0 ? json(NIM_PAGE) : hang(request.signal),
      )
      const run = watch(
        testProvider(valueOf('nvidia-nim'), { fetchImpl, signal: controller.signal }),
      )
      await vi.advanceTimersByTimeAsync(1_000)
      expect(sent).toHaveLength(2)
      controller.abort(reason)
      expect(await run.outcome).toBe(reason)
      expect(vi.getTimerCount()).toBe(0)
    })

    it.each<[string, unknown]>([
      ['the only kept model', nimPage(['z-ai/glm-5.3-flash'])],
      ['the first of three kept models', NIM_PAGE],
    ])(
      "NIM: rejects with the caller's abort landing after the try on %s expired, before its fetch rejects",
      async (_label, page) => {
        const controller = new AbortController()
        const reason = new DOMException('stopped', 'AbortError')
        let release = () => {}
        const released = new Promise<void>((resolve) => {
          release = resolve
        })
        const { fetchImpl, sent } = serve((request, index) =>
          index === 0 ? json(page) : hangReportingLate(request.signal, released),
        )
        const run = watch(
          testProvider(valueOf('nvidia-nim'), { fetchImpl, signal: controller.signal }),
        )
        await vi.advanceTimersByTimeAsync(NIM_KEY_CHECK_TRY_MS)
        expect(sent[1].signal.aborted).toBe(true)
        expect(run.settled()).toBe(false)
        controller.abort(reason)
        release()
        expect(await run.outcome).toBe(reason)
        expect(sent.slice(1).map(modelOf)).toStrictEqual(['z-ai/glm-5.3-flash'])
        expect(vi.getTimerCount()).toBe(0)
      },
    )

    it.each<[ProviderType, unknown]>([
      ['openrouter', OPENROUTER_PAGE],
      ['nanogpt', NANOGPT_PAGE],
    ])(
      "%s: rejects with the caller's abort during a key-check body read that resolves truncated",
      async (type, page) => {
        const controller = new AbortController()
        const reason = new DOMException('stopped', 'AbortError')
        const { fetchImpl, sent } = serve((request, index) =>
          index === 0 ? json(page) : expoCancelledRead(request.signal, '{"data": ', 200),
        )
        const run = watch(testProvider(valueOf(type), { fetchImpl, signal: controller.signal }))
        await vi.advanceTimersByTimeAsync(1_000)
        expect(sent).toHaveLength(2)
        expect(run.settled()).toBe(false)
        controller.abort(reason)
        expect(await run.outcome).toBe(reason)
      },
    )

    it("openrouter: timeout when the 30 s bound expires during /key's body read that resolves truncated", async () => {
      const { fetchImpl } = serve((request, index) =>
        index === 0 ? json(OPENROUTER_PAGE) : expoCancelledRead(request.signal, '{"data": ', 200),
      )
      const run = watch(testProvider(valueOf('openrouter'), { fetchImpl }))
      await vi.advanceTimersByTimeAsync(29_999)
      expect(run.settled()).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await run.outcome).toStrictEqual({ ok: false, kind: 'timeout' })
    })

    it("rejects with the caller's abort during NIM's key-check body read that resolves truncated", async () => {
      const controller = new AbortController()
      const reason = new DOMException('stopped', 'AbortError')
      const { fetchImpl, sent } = serve((request, index) =>
        index === 0 ? json(NIM_PAGE) : expoCancelledRead(request.signal, '{"status": 4', 400),
      )
      const run = watch(
        testProvider(valueOf('nvidia-nim'), { fetchImpl, signal: controller.signal }),
      )
      await vi.advanceTimersByTimeAsync(1_000)
      expect(sent).toHaveLength(2)
      expect(run.settled()).toBe(false)
      controller.abort(reason)
      expect(await run.outcome).toBe(reason)
    })

    it("NIM: a 400 whose body read the try's own 5 s wait cut short still passes", async () => {
      const { fetchImpl } = serve((request, index) =>
        index === 0 ? json(NIM_PAGE) : expoCancelledRead(request.signal, '{"status": 4', 400),
      )
      const run = watch(testProvider(valueOf('nvidia-nim'), { fetchImpl }))
      await vi.advanceTimersByTimeAsync(4_999)
      expect(run.settled()).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await run.outcome).toStrictEqual({ ok: true })
      expect(vi.getTimerCount()).toBe(0)
    })
  })
})

describe('testProvider: custom headers', () => {
  const PROXY = { 'X-Proxy-Auth': 'proxy-token-0002' }

  // Registering a value adds its header names to the redaction set, which only grows.
  afterEach(() => __resetHttpCallKnownSecrets())

  it('openrouter: sends it on the catalog and on /key', async () => {
    const { fetchImpl, sent } = serve((_sent, index) =>
      index === 0 ? json(OPENROUTER_PAGE) : json({ data: { label: 'sk-or-…0001' } }),
    )

    expect(
      await testProvider(valueOf('openrouter', { customHeaders: PROXY }), { fetchImpl }),
    ).toStrictEqual({ ok: true })
    expect(sent.map((request) => request.headers)).toStrictEqual([
      { 'x-proxy-auth': 'proxy-token-0002' },
      { authorization: `Bearer ${KEY}`, 'x-proxy-auth': 'proxy-token-0002' },
    ])
  })

  it('nanogpt: sends it on the personalized route', async () => {
    const { fetchImpl, sent } = serve((_sent, index) =>
      index === 0 ? json(NANOGPT_PAGE) : json({ object: 'list', data: [] }),
    )

    expect(
      await testProvider(valueOf('nanogpt', { customHeaders: PROXY }), { fetchImpl }),
    ).toStrictEqual({ ok: true })
    expect(sent[1].url).toBe('https://nano-gpt.com/api/personalized/v1/models')
    expect(sent[1].headers).toStrictEqual({
      authorization: `Bearer ${KEY}`,
      'x-proxy-auth': 'proxy-token-0002',
    })
  })

  it("nvidia-nim: sends it on the chat check beside the check's JSON content type", async () => {
    const { fetchImpl, sent } = serve((_sent, index) =>
      index === 0 ? json(NIM_PAGE) : json({ status: 400, title: 'Bad Request' }, 400),
    )

    expect(
      await testProvider(valueOf('nvidia-nim', { customHeaders: PROXY }), { fetchImpl }),
    ).toStrictEqual({ ok: true })
    expect(sent[1].method).toBe('POST')
    expect(sent[1].headers).toStrictEqual({
      authorization: `Bearer ${KEY}`,
      'content-type': 'application/json',
      'x-proxy-auth': 'proxy-token-0002',
    })
  })

  it("nvidia-nim: a custom Content-Type replaces the chat check's, not joining it", async () => {
    const { fetchImpl, sent } = serve((_sent, index) =>
      index === 0 ? json(NIM_PAGE) : json({ status: 400, title: 'Bad Request' }, 400),
    )

    expect(
      await testProvider(
        valueOf('nvidia-nim', { customHeaders: { 'Content-Type': 'application/vnd.proxy+json' } }),
        { fetchImpl },
      ),
    ).toStrictEqual({ ok: true })
    expect(sent[1].headers['content-type']).toBe('application/vnd.proxy+json')
    expect(sent[1].body).toBe(JSON.stringify({ model: 'z-ai/glm-5.3-flash' }))
  })
})
