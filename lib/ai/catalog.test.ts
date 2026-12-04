import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { providerInstanceSchema } from '@/lib/db'
import { appSettingsStore } from '@/lib/stores'

import {
  CATALOG_FETCH_TIMEOUT_MS,
  fetchModelCatalog,
  normalizeModelCatalog,
  readContextWindow,
  readToolCalling,
  type CatalogEntry,
} from './catalog'
import { CatalogFetchError, type CatalogFailureKind } from './catalog-error'
import {
  dedupeCatalogEntries,
  isEmbeddingId,
  NIM_EXCLUDED_PARTS,
  nimKeepsModel,
  parseCatalogPage,
} from './catalog-rows'
import type { ProviderType } from './provider-wire'
import type { ProviderInstanceWithStub } from './types'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

// A llama.cpp router's /models, trimmed: only a loaded model has `meta`, and `context_length` is
// the trained maximum, not the window the server runs the model at.
const ROUTER_CATALOG = {
  data: [
    {
      id: 'Gemma4-26B-A4B-QAT-MTP',
      object: 'model',
      owned_by: 'llamacpp',
      context_length: 262144,
      meta: { n_vocab: 262144, n_ctx: 65536, n_ctx_train: 262144 },
    },
    { id: 'Gemma4-26B', object: 'model', owned_by: 'llamacpp', context_length: 262144 },
  ],
}

// OpenRouter's /api/v1/models, trimmed: every row lists the request parameters the model accepts,
// and `context_length` is the served limit, which readContextWindow never reads.
const OPENROUTER_CATALOG = {
  data: [
    {
      id: 'qwen/qwen3-32b',
      context_length: 40960,
      supported_parameters: ['max_tokens', 'temperature', 'tool_choice', 'tools'],
    },
    {
      id: 'sao10k/l3-euryale-70b',
      context_length: 8192,
      supported_parameters: ['max_tokens', 'temperature', 'top_p'],
    },
  ],
}

// Mistral's /v1/models row, trimmed: a capabilities object of booleans.
const MISTRAL_ROW = {
  id: 'mistral-small-latest',
  object: 'model',
  capabilities: { completion_chat: true, function_calling: true, vision: false },
  max_context_length: 32768,
}

// NIM's GET /v1/models on 2026-12-04, keyed and keyless alike, in the order it lists them.
const NIM_LISTED_IDS = [
  'bigcode/starcoder2-15b',
  'fastino/gliner2-pii',
  'google/gemma-3-12b-it',
  'google/gemma-3-4b-it',
  'minimaxai/minimax-m3.1-flash',
  'mistralai/mistral-large-4-1t-a52b',
  'moonshotai/kimi-k3.1-pro',
  'nvidia/ai-synthetic-video-detector',
  'nvidia/cosmos-reason2-8b',
  'nvidia/embed-qa-4',
  'nvidia/ising-calibration-1.5-31b',
  'nvidia/llama-3.1-nemoguard-8b-topic-control',
  'nvidia/llama-3.1-nemotron-safety-guard-8b-v3',
  'nvidia/llama-3.2-nemoretriever-1b-vlm-embed-v1',
  'nvidia/llama-3.2-nv-embedqa-1b-v1',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3.5-content-safety',
  'nvidia/nemotron-3.5-embed-1b',
  'nvidia/nemotron-3.5-embed-8b',
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'nvidia/nv-embedqa-mistral-7b-v2',
  'nvidia/nvclip',
  'nvidia/riva-translate-4b-instruct-v2',
  'poolside/laguna-xs-2.1',
  'snowflake/arctic-embed-l',
  'stepfun-ai/step-5-preview',
  'thinkingmachines/inkling-2-small',
  'z-ai/glm-5.3-flash',
]

// The 15 of them the exclude list keeps.
const NIM_KEPT_IDS = [
  'google/gemma-3-12b-it',
  'google/gemma-3-4b-it',
  'minimaxai/minimax-m3.1-flash',
  'mistralai/mistral-large-4-1t-a52b',
  'moonshotai/kimi-k3.1-pro',
  'nvidia/cosmos-reason2-8b',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/riva-translate-4b-instruct-v2',
  'poolside/laguna-xs-2.1',
  'stepfun-ai/step-5-preview',
  'thinkingmachines/inkling-2-small',
  'z-ai/glm-5.3-flash',
]

// One id per excluded part, each holding that part and no other.
const NIM_DROPPED_BY_PART: [string, string][] = [
  ['nvidia/embed-qa-4', 'embed'],
  ['nvidia/nv-retriever-qa-v1', 'retriever'],
  ['baai/bge-m3', 'bge'],
  ['meta/llama-guard-4-12b', 'guard'],
  ['nvidia/shield-8b', 'shield'],
  ['nvidia/nemotron-3.5-content-safety', 'safety'],
  ['fastino/gliner2-pii', 'gliner'],
  ['nvidia/llama-3.1-nemotron-70b-reward', 'reward'],
  ['microsoft/phi-3-vision-128k-instruct', 'vision'],
  ['microsoft/phi-4-multimodal-instruct', 'multimodal'],
  ['nvidia/nemotron-3.5-super-vl-120b-a12b', 'vl'],
  ['nvidia/cosmos-vlm-8b', 'vlm'],
  ['nvidia/nvclip', 'nvclip'],
  ['google/paligemma', 'paligemma'],
  ['microsoft/kosmos-2', 'kosmos'],
  ['google/deplot', 'deplot'],
  ['adept/fuyu-8b', 'fuyu'],
  ['nvidia/neva-22b', 'neva'],
  ['nvidia/vila', 'vila'],
  ['nvidia/nemotron-parse', 'parse'],
  ['nvidia/ai-synthetic-video-detector', 'video'],
  ['nvidia/ising-calibration-1.5-31b', 'calibration'],
  ['ibm/granite-34b-code-instruct', 'code'],
  ['writer/palmyra-med-70b', 'med'],
  ['writer/palmyra-fin-70b-32k', 'fin'],
  ['nvidia/llama3-chatqa-1.5-8b', 'chatqa'],
  ['bigcode/starcoder2-15b', 'starcoder'],
  ['deepseek-ai/deepseek-coder-6.7b-instruct', 'coder'],
  ['meta/codellama-70b', 'codellama'],
  ['google/codegemma-7b', 'codegemma'],
  ['mistralai/codestral-22b-instruct-v0.1', 'codestral'],
  ['nvidia/nemoretriever-graphic-elements-v1', 'nemoretriever'],
  ['nvidia/llama-3.1-nemoguard-8b-topic-control', 'nemoguard'],
  ['google/shieldgemma-9b', 'shieldgemma'],
  ['nvidia/llama-3.2-nv-embedqa-1b-v1', 'embedqa'],
]

describe('readContextWindow', () => {
  it('reads max_model_len', () => {
    expect(readContextWindow({ max_model_len: 32768 })).toBe(32768)
  })

  it('reads meta.n_ctx', () => {
    expect(readContextWindow({ meta: { n_ctx: 65536 } })).toBe(65536)
  })

  it('prefers max_model_len when both are published', () => {
    expect(readContextWindow({ max_model_len: 32768, meta: { n_ctx: 65536 } })).toBe(32768)
  })

  it('tries meta.n_ctx when max_model_len is not a positive integer', () => {
    expect(readContextWindow({ max_model_len: 0, meta: { n_ctx: 65536 } })).toBe(65536)
  })

  it.each([0, -5, 1.5, '65536', null, 2 ** 53])('ignores %s in either field', (value) => {
    expect(readContextWindow({ max_model_len: value })).toBeUndefined()
    expect(readContextWindow({ meta: { n_ctx: value } })).toBeUndefined()
  })

  it('never reads context_length', () => {
    expect(readContextWindow({ context_length: 262144 })).toBeUndefined()
  })

  it.each([undefined, null, 'loaded', [65536]])('reads nothing from a meta of %s', (meta) => {
    expect(readContextWindow({ meta })).toBeUndefined()
  })

  it("reads a router's loaded model by n_ctx, past context_length and n_ctx_train", () => {
    expect(readContextWindow(ROUTER_CATALOG.data[0])).toBe(65536)
  })
})

describe('readToolCalling', () => {
  it("reads OpenRouter's supported_parameters: tools listed is true, absent is false", () => {
    expect(readToolCalling(OPENROUTER_CATALOG.data[0])).toBe(true)
    expect(readToolCalling(OPENROUTER_CATALOG.data[1])).toBe(false)
  })

  // Live OpenRouter rows list `tools` without `tool_choice` (amazon/nova-*), and the reverse is possible.
  it('reads `tools` alone as true and `tool_choice` alone as false', () => {
    expect(readToolCalling({ supported_parameters: ['max_tokens', 'tools'] })).toBe(true)
    expect(readToolCalling({ supported_parameters: ['tool_choice'] })).toBe(false)
  })

  it('reads an empty supported_parameters as no tool support', () => {
    expect(readToolCalling({ supported_parameters: [] })).toBe(false)
  })

  it("reads Mistral's capabilities.function_calling", () => {
    expect(readToolCalling(MISTRAL_ROW)).toBe(true)
    expect(readToolCalling({ ...MISTRAL_ROW, capabilities: { function_calling: false } })).toBe(
      false,
    )
  })

  it('takes supported_parameters over capabilities when a row publishes both', () => {
    expect(
      readToolCalling({
        supported_parameters: ['temperature'],
        capabilities: { function_calling: true },
      }),
    ).toBe(false)
  })

  it.each([
    ['no field', {}],
    ['supported_parameters that is not an array', { supported_parameters: 'tools' }],
    ['supported_parameters holding a non-string', { supported_parameters: ['tools', 1] }],
    ['a function_calling that is not a boolean', { capabilities: { function_calling: 'yes' } }],
    ['a capabilities that is not an object', { capabilities: ['function_calling'] }],
  ])('reads nothing from %s', (_label, raw) => {
    expect(readToolCalling(raw)).toBeUndefined()
  })

  it("reads nothing from a llama.cpp router's rows", () => {
    for (const row of ROUTER_CATALOG.data) expect(readToolCalling(row)).toBeUndefined()
  })
})

const KEY_OF = {
  anthropic: 'sk-ant-catalog-0001',
  openai: 'sk-openai-catalog-0002',
  google: 'AIzaCatalogKey0003',
  openrouter: 'sk-or-catalog-0004',
  nanogpt: 'nano-catalog-0005',
  'nvidia-nim': 'nvapi-catalog-0006',
  'openai-compatible': 'sk-local-catalog-0007',
} satisfies Record<ProviderType, string>

const EMPTY_PAGE_OF = {
  anthropic: { data: [], has_more: false },
  openai: { object: 'list', data: [] },
  google: { models: [] },
  openrouter: { data: [] },
  nanogpt: { object: 'list', data: [] },
  'nvidia-nim': { object: 'list', data: [] },
  'openai-compatible': { data: [] },
} satisfies Record<ProviderType, unknown>

// Google's documented 400 for a bad key.
const GOOGLE_KEY_INVALID = {
  error: {
    code: 400,
    message: 'API key not valid. Please pass a valid API key.',
    status: 'INVALID_ARGUMENT',
    details: [
      {
        '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
        reason: 'API_KEY_INVALID',
        domain: 'googleapis.com',
      },
    ],
  },
}

// A value as onboarding holds it: never stored.
function valueOf(
  type: ProviderType,
  overrides: Partial<ProviderInstanceWithStub> = {},
): ProviderInstanceWithStub {
  return {
    id: `unsaved-${type}`,
    type,
    displayName: type,
    apiKey: KEY_OF[type],
    favoriteModelIds: [],
    ...(type === 'openai-compatible' ? { endpoint: 'http://localhost:1234/v1' } : {}),
    ...overrides,
  }
}

type Sent = { method: string; url: string; headers: Record<string, string>; signal: AbortSignal }

function serve(answer: (sent: Sent, index: number) => Response | Promise<Response>): {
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
      signal: request.signal,
    }
    sent.push(entry)
    return answer(entry, sent.length - 1)
  }
  return { fetchImpl, sent }
}

// Never answers, rejecting as a fetch does once its signal aborts.
function hang(signal: AbortSignal): Promise<Response> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason)
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

// Android's expo/fetch: clone() throws, and text() on a cancelled request resolves truncated.
function expoCancelledRead(signal: AbortSignal, partial: string): Response {
  const response = new Response(null, {
    status: 200,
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

// A port past 65535: the request can't be built, and the transport's error names the URL.
const UNPARSEABLE_GOOGLE_ENDPOINT = 'https://generativelanguage.googleapis.com:999999/v1beta'

const REQUEST_OF: [ProviderType, string, Record<string, string>][] = [
  [
    'anthropic',
    'https://api.anthropic.com/v1/models?limit=1000',
    {
      'x-api-key': KEY_OF.anthropic,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
  ],
  ['openai', 'https://api.openai.com/v1/models', { authorization: `Bearer ${KEY_OF.openai}` }],
  [
    'google',
    `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${KEY_OF.google}`,
    {},
  ],
  ['openrouter', 'https://openrouter.ai/api/v1/models', {}],
  [
    'nanogpt',
    'https://nano-gpt.com/api/v1/models?detailed=true',
    { authorization: `Bearer ${KEY_OF.nanogpt}` },
  ],
  [
    'nvidia-nim',
    'https://integrate.api.nvidia.com/v1/models',
    { authorization: `Bearer ${KEY_OF['nvidia-nim']}` },
  ],
  [
    'openai-compatible',
    'http://localhost:1234/v1/models',
    { authorization: `Bearer ${KEY_OF['openai-compatible']}` },
  ],
]

describe('fetchModelCatalog', () => {
  it('bounds a fetch at 30 s', () => {
    expect(CATALOG_FETCH_TIMEOUT_MS).toBe(30_000)
  })

  it.each(REQUEST_OF)(
    '%s sends one GET to %s, its key where the table puts it',
    async (type, url, headers) => {
      const { fetchImpl, sent } = serve(() => jsonResponse(EMPTY_PAGE_OF[type]))
      expect(await fetchModelCatalog(valueOf(type), { fetchImpl })).toStrictEqual([])
      expect(sent).toHaveLength(1)
      expect(sent[0]).toMatchObject({ method: 'GET', url })
      expect(sent[0].headers).toStrictEqual(headers)
    },
  )

  it('sends no auth for a keyless OpenAI-compatible provider', async () => {
    const { fetchImpl, sent } = serve(() => jsonResponse(EMPTY_PAGE_OF['openai-compatible']))
    await fetchModelCatalog(valueOf('openai-compatible', { apiKey: '' }), { fetchImpl })
    expect(sent[0].headers).toStrictEqual({})
  })

  it('sends the browser-access header only to api.anthropic.com', async () => {
    const { fetchImpl, sent } = serve(() => jsonResponse(EMPTY_PAGE_OF.anthropic))
    await fetchModelCatalog(valueOf('anthropic', { endpoint: 'https://proxy.test/anthropic/v1' }), {
      fetchImpl,
    })
    expect(sent[0].url).toBe('https://proxy.test/anthropic/v1/models?limit=1000')
    expect(sent[0].headers).toStrictEqual({
      'x-api-key': KEY_OF.anthropic,
      'anthropic-version': '2023-06-01',
    })
  })

  it.each<[ProviderType, string, string]>([
    ['openai', ' https://proxy.test/openai/v1// ', 'https://proxy.test/openai/v1/models'],
    ['nvidia-nim', 'http://10.0.0.5:4321/v1', 'http://10.0.0.5:4321/v1/models'],
    [
      'google',
      'https://proxy.test/gemini/v1beta',
      `https://proxy.test/gemini/v1beta/models?pageSize=1000&key=${KEY_OF.google}`,
    ],
    ['nanogpt', 'https://proxy.test/nano/v1', 'https://proxy.test/nano/v1/models?detailed=true'],
  ])('%s: the endpoint %j replaces the base', async (type, endpoint, url) => {
    const { fetchImpl, sent } = serve(() => jsonResponse(EMPTY_PAGE_OF[type]))
    await fetchModelCatalog(valueOf(type, { endpoint }), { fetchImpl })
    expect(sent.map((request) => request.url)).toStrictEqual([url])
  })

  it("reads a router's windows by meta.n_ctx through the fetch", async () => {
    const { fetchImpl } = serve(() => jsonResponse(ROUTER_CATALOG))
    expect(await fetchModelCatalog(valueOf('openai-compatible'), { fetchImpl })).toStrictEqual([
      { id: 'Gemma4-26B-A4B-QAT-MTP', contextWindow: 65536 },
      { id: 'Gemma4-26B' },
    ])
  })

  it("reads OpenRouter's served window and flags through the fetch", async () => {
    const { fetchImpl } = serve(() => jsonResponse(OPENROUTER_CATALOG))
    expect(await fetchModelCatalog(valueOf('openrouter'), { fetchImpl })).toStrictEqual([
      {
        id: 'qwen/qwen3-32b',
        contextWindow: 40960,
        toolCalling: true,
        reasoning: false,
        structuredOutput: false,
      },
      {
        id: 'sao10k/l3-euryale-70b',
        contextWindow: 8192,
        toolCalling: false,
        reasoning: false,
        structuredOutput: false,
      },
    ])
  })

  it('returns every row deduped: ids trimmed, empty ones dropped, the first entry kept', async () => {
    const { fetchImpl } = serve(() =>
      jsonResponse({
        data: [
          { id: ' local-a ' },
          { id: 'local-a', max_model_len: 4096 },
          { id: '  ' },
          { id: 'local-b' },
        ],
      }),
    )
    expect(await fetchModelCatalog(valueOf('openai-compatible'), { fetchImpl })).toStrictEqual([
      { id: 'local-a', contextWindow: 4096 },
      { id: 'local-b' },
    ])
  })

  // Spread into push, a page this long overflows the call stack.
  it('returns every row of a 200,000-row page', async () => {
    const rows = Array.from({ length: 200_000 }, (_, index) => ({ id: `m-${index}` }))
    const { fetchImpl } = serve(() => jsonResponse({ object: 'list', data: rows }))
    expect(await fetchModelCatalog(valueOf('openai'), { fetchImpl })).toHaveLength(200_000)
  })

  it("follows Anthropic's after_id while has_more", async () => {
    const pages = [
      { data: [{ id: 'claude-a' }], has_more: true, first_id: 'claude-a', last_id: 'claude-a' },
      { data: [{ id: 'claude-b' }], has_more: false, first_id: 'claude-b', last_id: 'claude-b' },
    ]
    const { fetchImpl, sent } = serve((_sent, index) => jsonResponse(pages[index]))
    expect(await fetchModelCatalog(valueOf('anthropic'), { fetchImpl })).toStrictEqual([
      { id: 'claude-a' },
      { id: 'claude-b' },
    ])
    expect(sent.map((request) => request.url)).toStrictEqual([
      'https://api.anthropic.com/v1/models?limit=1000',
      'https://api.anthropic.com/v1/models?limit=1000&after_id=claude-a',
    ])
  })

  it("follows Google's pageToken, the key on every page", async () => {
    const pages = [
      { models: [{ name: 'models/gemini-a' }], nextPageToken: 'page-2' },
      { models: [{ name: 'models/gemini-b' }] },
    ]
    const { fetchImpl, sent } = serve((_sent, index) => jsonResponse(pages[index]))
    expect(await fetchModelCatalog(valueOf('google'), { fetchImpl })).toStrictEqual([
      { id: 'gemini-a' },
      { id: 'gemini-b' },
    ])
    expect(sent.map((request) => request.url)).toStrictEqual([
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${KEY_OF.google}`,
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=page-2&key=${KEY_OF.google}`,
    ])
  })

  it('stops at a cursor it already sent', async () => {
    const pages = [
      { data: [{ id: 'claude-a' }], has_more: true, last_id: 'cursor-x' },
      { data: [{ id: 'claude-b' }], has_more: true, last_id: 'cursor-y' },
      { data: [{ id: 'claude-c' }], has_more: true, last_id: 'cursor-x' },
    ]
    const { fetchImpl, sent } = serve((_sent, index) => jsonResponse(pages[Math.min(index, 2)]))
    expect(await fetchModelCatalog(valueOf('anthropic'), { fetchImpl })).toStrictEqual([
      { id: 'claude-a' },
      { id: 'claude-b' },
      { id: 'claude-c' },
    ])
    expect(sent.map((request) => request.url)).toStrictEqual([
      'https://api.anthropic.com/v1/models?limit=1000',
      'https://api.anthropic.com/v1/models?limit=1000&after_id=cursor-x',
      'https://api.anthropic.com/v1/models?limit=1000&after_id=cursor-y',
    ])
  })

  it.each<
    [
      string,
      ProviderType,
      (sent: Sent) => Response | Promise<Response>,
      CatalogFailureKind,
      number | undefined,
    ]
  >([
    ['a 401', 'google', () => jsonResponse({}, 401), 'auth', 401],
    ['a 403', 'google', () => jsonResponse({}, 403), 'auth', 403],
    [
      "Google's 400 naming API_KEY_INVALID",
      'google',
      () => jsonResponse(GOOGLE_KEY_INVALID, 400),
      'auth',
      400,
    ],
    [
      "Google's other 400",
      'google',
      () => jsonResponse({ error: { code: 400, message: 'Invalid page size.' } }, 400),
      'http',
      400,
    ],
    [
      "another type's 400 naming API_KEY_INVALID",
      'openai',
      () => jsonResponse(GOOGLE_KEY_INVALID, 400),
      'http',
      400,
    ],
    [
      'a 500',
      'google',
      () =>
        jsonResponse({ error: { code: 500, message: 'Internal error.', status: 'INTERNAL' } }, 500),
      'http',
      500,
    ],
    [
      'a 429',
      'google',
      () => jsonResponse({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }, 429),
      'http',
      429,
    ],
    [
      'a 404',
      'google',
      () => jsonResponse({ error: { code: 404, status: 'NOT_FOUND' } }, 404),
      'http',
      404,
    ],
    [
      'a rejected fetch',
      'google',
      (sent) => Promise.reject(new TypeError(`fetch failed: ${sent.url}`)),
      'network',
      undefined,
    ],
    ['a 200 not shaped as the catalog', 'google', () => jsonResponse({ models: {} }), 'http', 200],
    [
      'a 203 whose rows carry no id',
      'openai',
      () => jsonResponse({ object: 'list', data: [{ model: 'gpt-4o' }] }, 203),
      'http',
      203,
    ],
    [
      'an HTML 200',
      'google',
      () =>
        new Response('<!doctype html><title>Sign in</title>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      'http',
      200,
    ],
    [
      'a truncated JSON 200',
      'google',
      () => new Response('{"models": [{"name": "models/gem', { status: 200 }),
      'http',
      200,
    ],
  ])(
    'rejects %s on %s as its kind, holding neither URL nor key',
    async (_label, type, answer, kind, status) => {
      const { fetchImpl, sent } = serve(answer)
      const error = await fetchModelCatalog(valueOf(type), { fetchImpl }).catch(
        (thrown: unknown) => thrown,
      )
      expect(error).toBeInstanceOf(CatalogFetchError)
      expect(error).toMatchObject({ kind, status })
      expect((error as Error).cause).toBeUndefined()
      for (const text of [(error as Error).message, JSON.stringify(error)]) {
        expect(text).not.toContain(KEY_OF[type])
        expect(text).not.toContain(new URL(sent[0].url).host)
      }
    },
  )

  it('ties the status to the kind: auth and http carry one, timeout and network none', () => {
    expect(new CatalogFetchError('http', 500).failure).toStrictEqual({ kind: 'http', status: 500 })
    expect(new CatalogFetchError('network').failure).toStrictEqual({ kind: 'network' })
    const typeOnly = () => [
      // @ts-expect-error an http failure carries its status
      new CatalogFetchError('http'),
      // @ts-expect-error a timeout carries no status
      new CatalogFetchError('timeout', 500),
    ]
    expect(typeof typeOnly).toBe('function')
  })

  it('names the kind and the status in its message', async () => {
    const { fetchImpl } = serve(() => jsonResponse({}, 401))
    await expect(fetchModelCatalog(valueOf('openai'), { fetchImpl })).rejects.toThrow(
      'Model catalog fetch failed: auth 401',
    )
  })

  it("rejects with page 2's failure, returning nothing from page 1", async () => {
    const { fetchImpl } = serve((_sent, index) =>
      index === 0
        ? jsonResponse({ data: [{ id: 'claude-a' }], has_more: true, last_id: 'claude-a' })
        : jsonResponse({ data: [{ id: 'claude-b' }], has_more: false }, 500),
    )
    const error = await fetchModelCatalog(valueOf('anthropic'), { fetchImpl }).catch(
      (thrown: unknown) => thrown,
    )
    expect(error).toBeInstanceOf(CatalogFetchError)
    expect(error).toMatchObject({ kind: 'http', status: 500 })
  })

  it('rejects as http when page 2 has rows and none of them read, returning nothing from page 1', async () => {
    const { fetchImpl, sent } = serve((_sent, index) =>
      index === 0
        ? jsonResponse({ data: [{ id: 'claude-a' }], has_more: true, last_id: 'claude-a' })
        : jsonResponse({ data: [{ type: 'model', display_name: 'Claude B' }], has_more: false }),
    )
    const error = await fetchModelCatalog(valueOf('anthropic'), { fetchImpl }).catch(
      (thrown: unknown) => thrown,
    )
    expect(error).toBeInstanceOf(CatalogFetchError)
    expect(error).toMatchObject({ kind: 'http', status: 200 })
    expect(sent).toHaveLength(2)
  })

  it('returns an empty list for a page whose rows all read and NIM drops', async () => {
    const { fetchImpl } = serve(() =>
      jsonResponse({ object: 'list', data: [{ id: 'nvidia/embed-qa-4' }, { id: 'baai/bge-m3' }] }),
    )
    expect(await fetchModelCatalog(valueOf('nvidia-nim'), { fetchImpl })).toStrictEqual([])
  })

  it("follows Google's pageToken past a page whose rows all read and its filters drop", async () => {
    const pages = [
      {
        models: [
          { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
          {
            name: 'models/gemini-2.5-flash-image',
            supportedGenerationMethods: ['generateContent'],
          },
        ],
        nextPageToken: 'page-2',
      },
      { models: [{ name: 'models/gemini-b' }] },
    ]
    const { fetchImpl, sent } = serve((_sent, index) => jsonResponse(pages[index]))
    expect(await fetchModelCatalog(valueOf('google'), { fetchImpl })).toStrictEqual([
      { id: 'gemini-b' },
    ])
    expect(sent).toHaveLength(2)
  })

  it('refuses a stub value with a plain error, sending nothing', async () => {
    const { fetchImpl, sent } = serve(() => jsonResponse({ data: [] }))
    const error = await fetchModelCatalog(
      { ...valueOf('openai'), type: 'stub' },
      { fetchImpl },
    ).catch((thrown: unknown) => thrown)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(CatalogFetchError)
    expect((error as Error).message).toMatch(/stub/)
    expect(sent).toHaveLength(0)
  })

  it('refuses an OpenAI-compatible value with no endpoint, sending nothing', async () => {
    const { fetchImpl, sent } = serve(() => jsonResponse({ data: [] }))
    await expect(
      fetchModelCatalog(valueOf('openai-compatible', { endpoint: undefined }), { fetchImpl }),
    ).rejects.toThrow(/endpoint/)
    expect(sent).toHaveLength(0)
  })

  it('fetches a native value with no endpoint from its table base, reading and writing no store', async () => {
    appSettingsStore.__reset()
    const before = appSettingsStore.getAppSettings()
    expect(before.providers).toStrictEqual([])
    const { fetchImpl, sent } = serve(() => jsonResponse({ data: [{ id: 'qwen/qwen3-32b' }] }))
    expect(await fetchModelCatalog(valueOf('openrouter'), { fetchImpl })).toStrictEqual([
      { id: 'qwen/qwen3-32b' },
    ])
    expect(sent.map((request) => request.url)).toStrictEqual([
      'https://openrouter.ai/api/v1/models',
    ])
    expect(appSettingsStore.getAppSettings()).toStrictEqual(before)
  })
})

describe('fetchModelCatalog: the bound and aborts', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('rejects a fetch that never answers at 30 s as timeout, its signal aborted', async () => {
    const { fetchImpl, sent } = serve((request) => hang(request.signal))
    const settled = fetchModelCatalog(valueOf('openai'), { fetchImpl }).catch(
      (thrown: unknown) => thrown,
    )
    await vi.advanceTimersByTimeAsync(29_999)
    expect(sent[0].signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    const error = await settled
    expect(error).toBeInstanceOf(CatalogFetchError)
    expect(error).toMatchObject({ kind: 'timeout', status: undefined })
    expect((error as Error).message).toBe('Model catalog fetch failed: timeout')
    expect(sent[0].signal.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("rejects with the caller's abort, not a CatalogFetchError", async () => {
    const controller = new AbortController()
    const reason = new DOMException('stopped', 'AbortError')
    const { fetchImpl } = serve((request) => hang(request.signal))
    const settled = fetchModelCatalog(valueOf('openai'), {
      fetchImpl,
      signal: controller.signal,
    }).catch((thrown: unknown) => thrown)
    await vi.advanceTimersByTimeAsync(1_000)
    controller.abort(reason)
    expect(await settled).toBe(reason)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects with an abort the caller made before the fetch', async () => {
    const controller = new AbortController()
    const reason = new DOMException('stopped', 'AbortError')
    controller.abort(reason)
    const { fetchImpl } = serve((request) => hang(request.signal))
    await expect(
      fetchModelCatalog(valueOf('openai'), { fetchImpl, signal: controller.signal }),
    ).rejects.toBe(reason)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each<[string, () => ProviderInstanceWithStub]>([
    ['a stub value', () => ({ ...valueOf('openai'), type: 'stub' })],
    [
      'an OpenAI-compatible value with no endpoint',
      () => valueOf('openai-compatible', { endpoint: undefined }),
    ],
  ])('leaves no timer after refusing %s', async (_label, value) => {
    const { fetchImpl } = serve(() => jsonResponse(EMPTY_PAGE_OF.openai))
    await expect(fetchModelCatalog(value(), { fetchImpl })).rejects.toThrow()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each<[string, () => Response | Promise<Response>]>([
    ['a 401', () => jsonResponse({}, 401)],
    ['a 500', () => jsonResponse({}, 500)],
    ['a rejected fetch', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a malformed 200', () => jsonResponse({ data: {} })],
  ])('leaves no timer once a fetch fails on %s', async (_label, answer) => {
    const { fetchImpl } = serve(answer)
    await expect(fetchModelCatalog(valueOf('openai'), { fetchImpl })).rejects.toBeInstanceOf(
      CatalogFetchError,
    )
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leaves no timer once a fetch resolves', async () => {
    const { fetchImpl } = serve(() => jsonResponse(EMPTY_PAGE_OF.openai))
    await fetchModelCatalog(valueOf('openai'), { fetchImpl })
    expect(vi.getTimerCount()).toBe(0)
  })

  it("rejects with the caller's abort during page 2", async () => {
    const controller = new AbortController()
    const reason = new DOMException('stopped', 'AbortError')
    const { fetchImpl, sent } = serve((request, index) =>
      index === 0
        ? jsonResponse({ data: [{ id: 'claude-a' }], has_more: true, last_id: 'claude-a' })
        : hang(request.signal),
    )
    const settled = fetchModelCatalog(valueOf('anthropic'), {
      fetchImpl,
      signal: controller.signal,
    }).catch((thrown: unknown) => thrown)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sent).toHaveLength(2)
    controller.abort(reason)
    expect(await settled).toBe(reason)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("rejects an aborted fetch whose URL doesn't parse with the abort, holding neither URL nor key", async () => {
    const controller = new AbortController()
    const reason = new DOMException('stopped', 'AbortError')
    controller.abort(reason)
    const { fetchImpl, sent } = serve(() => jsonResponse(EMPTY_PAGE_OF.google))
    const error = await fetchModelCatalog(
      valueOf('google', { endpoint: UNPARSEABLE_GOOGLE_ENDPOINT }),
      { fetchImpl, signal: controller.signal },
    ).catch((thrown: unknown) => thrown)
    expect(error).toBe(reason)
    expect(String(error)).not.toContain(KEY_OF.google)
    expect(String(error)).not.toContain('generativelanguage')
    expect(sent).toHaveLength(0)
  })

  it('rejects as timeout when the bound expires during a body read that resolves truncated', async () => {
    const { fetchImpl } = serve((request) =>
      expoCancelledRead(request.signal, '{"data": [{"id": "gpt-4'),
    )
    const settled = fetchModelCatalog(valueOf('openai'), { fetchImpl }).catch(
      (thrown: unknown) => thrown,
    )
    await vi.advanceTimersByTimeAsync(CATALOG_FETCH_TIMEOUT_MS)
    const error = await settled
    expect(error).toBeInstanceOf(CatalogFetchError)
    expect(error).toMatchObject({ kind: 'timeout' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it("rejects with the caller's abort during a body read that resolves truncated", async () => {
    const controller = new AbortController()
    const reason = new DOMException('stopped', 'AbortError')
    const { fetchImpl } = serve((request) =>
      expoCancelledRead(request.signal, '{"data": [{"id": "gpt-4'),
    )
    const settled = fetchModelCatalog(valueOf('openai'), {
      fetchImpl,
      signal: controller.signal,
    }).catch((thrown: unknown) => thrown)
    await vi.advanceTimersByTimeAsync(1_000)
    controller.abort(reason)
    expect(await settled).toBe(reason)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects as timeout when the bound expires during page 2', async () => {
    const { fetchImpl, sent } = serve((request, index) =>
      index === 0
        ? jsonResponse({ data: [{ id: 'claude-a' }], has_more: true, last_id: 'claude-a' })
        : hang(request.signal),
    )
    const settled = fetchModelCatalog(valueOf('anthropic'), { fetchImpl }).catch(
      (thrown: unknown) => thrown,
    )
    await vi.advanceTimersByTimeAsync(29_999)
    expect(sent).toHaveLength(2)
    expect(sent[1].signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    const error = await settled
    expect(error).toBeInstanceOf(CatalogFetchError)
    expect(error).toMatchObject({ kind: 'timeout' })
  })
})

describe('normalizeModelCatalog', () => {
  it("marks an entry carrying the id pattern's embedding as detected, leaves a chat model bare", () => {
    expect(
      normalizeModelCatalog([{ id: 'text-embedding-3-small', embedding: true }, { id: 'gpt-4o' }]),
    ).toEqual([
      { id: 'text-embedding-3-small', capabilities: { embedding: true } },
      { id: 'gpt-4o' },
    ])
  })

  it("types an entry's embedding as true alone, and drops a false one", () => {
    // @ts-expect-error only the id pattern sets embedding, and only to true
    const entry: CatalogEntry = { id: 'm', embedding: false }
    expect(normalizeModelCatalog([entry])).toStrictEqual([{ id: 'm' }])
  })

  it('runs no id pattern of its own: an embed-shaped id without the entry flag stays bare', () => {
    expect(normalizeModelCatalog([{ id: 'text-embedding-3-small' }])).toStrictEqual([
      { id: 'text-embedding-3-small' },
    ])
  })

  it('preserves a user-set override over a fresh detection pass', () => {
    const result = normalizeModelCatalog(
      [{ id: 'text-embedding-3-small', embedding: true }],
      [{ id: 'text-embedding-3-small', capabilities: { embedding: false } }],
    )
    expect(result).toEqual([{ id: 'text-embedding-3-small', capabilities: { embedding: false } }])
  })

  it('keeps other user-set capabilities while filling in the detected one', () => {
    const result = normalizeModelCatalog(
      [{ id: 'text-embedding-3-small', embedding: true }],
      [{ id: 'text-embedding-3-small', capabilities: { reasoning: true } }],
    )
    expect(result).toEqual([
      { id: 'text-embedding-3-small', capabilities: { reasoning: true, embedding: true } },
    ])
  })

  it('stores a published window on a model seen for the first time', () => {
    expect(normalizeModelCatalog([{ id: 'gemma', contextWindow: 65536 }])).toEqual([
      { id: 'gemma', capabilities: { contextWindow: 65536 } },
    ])
  })

  it('replaces a stored window with a freshly published one, keeping the other keys', () => {
    const result = normalizeModelCatalog(
      [{ id: 'gemma', contextWindow: 65536 }],
      [{ id: 'gemma', capabilities: { contextWindow: 32768, reasoning: true } }],
    )
    expect(result).toEqual([
      { id: 'gemma', capabilities: { reasoning: true, contextWindow: 65536 } },
    ])
  })

  it('keeps the stored window when the fetch publishes none, as for an unloaded router model', () => {
    const result = normalizeModelCatalog(
      [{ id: 'gemma' }],
      [{ id: 'gemma', capabilities: { contextWindow: 65536 } }],
    )
    expect(result).toStrictEqual([{ id: 'gemma', capabilities: { contextWindow: 65536 } }])
  })

  it('keeps a stored embedding: false over detection while taking the fresh window', () => {
    const result = normalizeModelCatalog(
      [{ id: 'text-embedding-3-small', contextWindow: 8192, embedding: true }],
      [{ id: 'text-embedding-3-small', capabilities: { embedding: false } }],
    )
    expect(result).toEqual([
      { id: 'text-embedding-3-small', capabilities: { embedding: false, contextWindow: 8192 } },
    ])
  })

  it.each([true, false])('stores a published toolCalling of %s on a model seen first', (flag) => {
    expect(normalizeModelCatalog([{ id: 'qwen', toolCalling: flag }])).toStrictEqual([
      { id: 'qwen', capabilities: { toolCalling: flag } },
    ])
  })

  // architecture.md → Detection: a catalog's value replaces the stored one, `false` included.
  it('replaces a stored toolCalling with a freshly published one, keeping the other keys', () => {
    const result = normalizeModelCatalog(
      [{ id: 'qwen', toolCalling: false }],
      [{ id: 'qwen', capabilities: { toolCalling: true, reasoning: true } }],
    )
    expect(result).toStrictEqual([
      { id: 'qwen', capabilities: { toolCalling: false, reasoning: true } },
    ])
  })

  it('keeps the stored toolCalling when the fetch publishes none', () => {
    const result = normalizeModelCatalog(
      [{ id: 'qwen' }],
      [{ id: 'qwen', capabilities: { toolCalling: false } }],
    )
    expect(result).toStrictEqual([{ id: 'qwen', capabilities: { toolCalling: false } }])
  })

  it('leaves toolCalling unset when neither the fetch nor the store has it', () => {
    expect(normalizeModelCatalog([{ id: 'qwen' }])).toStrictEqual([{ id: 'qwen' }])
  })

  it('stores published reasoning and structuredOutput on a model seen first', () => {
    expect(
      normalizeModelCatalog([{ id: 'm', reasoning: true, structuredOutput: false }]),
    ).toStrictEqual([{ id: 'm', capabilities: { reasoning: true, structuredOutput: false } }])
  })

  it('replaces stored reasoning and structuredOutput with freshly published ones, false included', () => {
    const result = normalizeModelCatalog(
      [{ id: 'm', reasoning: false, structuredOutput: true }],
      [
        {
          id: 'm',
          capabilities: { reasoning: true, structuredOutput: false, taggedBlockReliable: true },
        },
      ],
    )
    expect(result).toStrictEqual([
      {
        id: 'm',
        capabilities: { reasoning: false, structuredOutput: true, taggedBlockReliable: true },
      },
    ])
  })

  it('keeps the stored reasoning and structuredOutput when the fetch publishes none', () => {
    const result = normalizeModelCatalog(
      [{ id: 'm' }],
      [{ id: 'm', capabilities: { reasoning: true, structuredOutput: false } }],
    )
    expect(result).toStrictEqual([
      { id: 'm', capabilities: { reasoning: true, structuredOutput: false } },
    ])
  })

  it('keeps a probed dimension and taggedBlockReliable, which no fetch publishes', () => {
    const result = normalizeModelCatalog(
      [{ id: 'seed/narrative', contextWindow: 131072 }],
      [
        {
          id: 'seed/narrative',
          capabilities: { taggedBlockReliable: true, embeddingDim: 768, contextWindow: 65536 },
        },
      ],
    )
    expect(result).toStrictEqual([
      {
        id: 'seed/narrative',
        capabilities: { taggedBlockReliable: true, embeddingDim: 768, contextWindow: 131072 },
      },
    ])
  })

  it('yields a toolCalling the stored schema keeps', () => {
    const cachedModels = normalizeModelCatalog([{ id: 'qwen', toolCalling: false }])
    expect(providerInstanceSchema.partial().parse({ cachedModels }).cachedModels).toStrictEqual([
      { id: 'qwen', capabilities: { toolCalling: false } },
    ])
  })

  it('yields the new flags as the stored schema keeps them', () => {
    const cachedModels = normalizeModelCatalog([
      { id: 'm', reasoning: true, structuredOutput: false, embedding: true },
    ])
    expect(providerInstanceSchema.partial().parse({ cachedModels }).cachedModels).toStrictEqual([
      { id: 'm', capabilities: { embedding: true, reasoning: true, structuredOutput: false } },
    ])
  })

  it('yields capabilities the stored schema accepts, at the largest safe window', () => {
    const cachedModels = normalizeModelCatalog([{ id: 'm', contextWindow: 2 ** 53 - 1 }])
    expect(() => providerInstanceSchema.partial().parse({ cachedModels })).not.toThrow()
  })
})

describe('isEmbeddingId', () => {
  it.each(['text-embedding-3-small', 'nomic-ai/nomic-EMBED-text-v1.5', 'acme/nvembedder-1b'])(
    'reads %s as an embedding model',
    (id) => {
      expect(isEmbeddingId(id)).toBe(true)
    },
  )

  it.each(['gpt-4o', 'meta/llama-3.3-70b-instruct'])('reads %s as no embedding model', (id) => {
    expect(isEmbeddingId(id)).toBe(false)
  })
})

describe('dedupeCatalogEntries', () => {
  it('trims ids and drops empty ones', () => {
    expect(
      dedupeCatalogEntries([{ id: '  gpt-4o ' }, { id: '' }, { id: '   ' }, { id: 'o3' }]),
    ).toStrictEqual([{ id: 'gpt-4o' }, { id: 'o3' }])
  })

  it('folds a repeated id into its first entry, in first-seen order', () => {
    expect(
      dedupeCatalogEntries([
        { id: 'a', contextWindow: 1000, reasoning: true },
        { id: 'b' },
        { id: ' a', contextWindow: 2000, reasoning: false },
      ]),
    ).toStrictEqual([{ id: 'a', contextWindow: 1000, reasoning: true }, { id: 'b' }])
  })

  it("lets a later duplicate fill only the first entry's gaps, false included", () => {
    expect(
      dedupeCatalogEntries([
        { id: 'a', toolCalling: false },
        {
          id: 'a',
          toolCalling: true,
          contextWindow: 4096,
          structuredOutput: false,
          embedding: true,
        },
        { id: 'a', reasoning: true },
      ]),
    ).toStrictEqual([
      {
        id: 'a',
        toolCalling: false,
        contextWindow: 4096,
        structuredOutput: false,
        embedding: true,
        reasoning: true,
      },
    ])
  })
})

describe('nimKeepsModel', () => {
  it("keeps 15 of NIM's 31 listed ids", () => {
    expect(NIM_LISTED_IDS.filter((id) => nimKeepsModel(id))).toStrictEqual(NIM_KEPT_IDS)
  })

  it.each(NIM_DROPPED_BY_PART)('drops %s, whose name holds the part %s', (id) => {
    expect(nimKeepsModel(id)).toBe(false)
  })

  it('excludes exactly the parts that table names', () => {
    expect([...NIM_EXCLUDED_PARTS].sort()).toStrictEqual(
      NIM_DROPPED_BY_PART.map(([, part]) => part).sort(),
    )
  })

  it.each([
    'bigcode/starcoder2-15b',
    'fastino/gliner2-pii',
    'nvidia/llama-3.1-nemoguard-8b-topic-control',
    'nvidia/llama-3.2-nv-embedqa-1b-v1',
    'nvidia/nv-embedqa-mistral-7b-v2',
  ])('drops %s, a compound name whole parts alone would let through', (id) => {
    expect(nimKeepsModel(id)).toBe(false)
  })

  it.each([
    'mistralai/mistral-medium-3-instruct',
    'infinitylabs/infinity-instruct-7b',
    'acme/videogame-narrator-8b',
    'acme/medley-70b',
  ])('keeps %s, whose parts only contain an excluded word', (id) => {
    expect(nimKeepsModel(id)).toBe(true)
  })

  it.each(['google/gemma-3-4b-it', 'nvidia/nemotron-3.5-bolt-e4b'])(
    'keeps %s: there is no size floor',
    (id) => {
      expect(nimKeepsModel(id)).toBe(true)
    },
  )

  it.each(['acme/foo_embed', 'acme/foo:guard'])(
    'drops %s, its parts split on _ and : too',
    (id) => {
      expect(nimKeepsModel(id)).toBe(false)
    },
  )

  it('drops acme/gliner12-pii, a part read less its whole run of trailing digits', () => {
    expect(nimKeepsModel('acme/gliner12-pii')).toBe(false)
  })

  it('reads parts case-insensitively', () => {
    expect(nimKeepsModel('NVIDIA/Embed-QA-4')).toBe(false)
  })
})

describe('parseCatalogPage', () => {
  const PAGE_OF: Record<ProviderType, (rows: unknown[]) => unknown> = {
    anthropic: (rows) => ({ data: rows, has_more: false }),
    google: (rows) => ({ models: rows }),
    openrouter: (rows) => ({ data: rows }),
    nanogpt: (rows) => ({ object: 'list', data: rows }),
    'nvidia-nim': (rows) => ({ object: 'list', data: rows }),
    openai: (rows) => ({ object: 'list', data: rows }),
    'openai-compatible': (rows) => ({ data: rows }),
  }

  // A row every type reads the id `id` from: Google's `name` less `models/`, the rest `id`.
  function rowNamed(id: string, fields: Record<string, unknown> = {}): Record<string, unknown> {
    return { id, name: `models/${id}`, ...fields }
  }

  // GET /v1/models?limit=1000 under anthropic-version 2023-06-01, trimmed, plus edge rows.
  const ANTHROPIC_PAGE = {
    data: [
      {
        type: 'model',
        id: 'claude-opus-4-5-20251101',
        display_name: 'Claude Opus 4.5',
        created_at: '2025-11-01T00:00:00Z',
        max_input_tokens: 200000,
        max_tokens: 64000,
        capabilities: {
          effort: { supported: true },
          structured_outputs: { supported: true },
          thinking: { supported: true, types: { adaptive: { supported: true } } },
        },
      },
      {
        type: 'model',
        id: 'claude-haiku-4-5-20251001',
        max_input_tokens: 200000,
        capabilities: { structured_outputs: { supported: true }, thinking: { supported: false } },
      },
      { type: 'model', id: 'claude-legacy', capabilities: null, context_length: 100000 },
    ],
    has_more: false,
    first_id: 'claude-opus-4-5-20251101',
    last_id: 'claude-legacy',
  }

  // GET /v1beta/models?pageSize=1000, trimmed, plus edge rows.
  const GOOGLE_PAGE = {
    models: [
      {
        name: 'models/gemini-2.5-pro',
        displayName: 'Gemini 2.5 Pro',
        inputTokenLimit: 1048576,
        outputTokenLimit: 65536,
        supportedGenerationMethods: ['generateContent', 'countTokens', 'createCachedContent'],
        thinking: true,
      },
      {
        name: 'models/gemini-2.0-flash',
        inputTokenLimit: 1048576,
        supportedGenerationMethods: ['generateContent', 'countTokens'],
        thinking: false,
      },
      {
        name: 'models/gemini-embedding-001',
        inputTokenLimit: 2048,
        supportedGenerationMethods: ['embedContent', 'countTextTokens'],
      },
      {
        name: 'models/gemini-2.5-flash-image',
        inputTokenLimit: 32768,
        supportedGenerationMethods: ['generateContent'],
      },
      { name: 'models/nano-banana-pro-preview', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemma-3-27b-it', inputTokenLimit: 131072 },
      {
        name: 'models/text-embedding-004',
        inputTokenLimit: 2048,
        supportedGenerationMethods: null,
      },
    ],
    nextPageToken: 'page-2',
  }

  // GET /api/v1/models, trimmed.
  const OPENROUTER_PAGE = {
    data: [
      {
        id: 'qwen/qwen3-32b',
        context_length: 40960,
        supported_parameters: [
          'max_tokens',
          'reasoning',
          'structured_outputs',
          'tool_choice',
          'tools',
        ],
      },
      {
        id: 'sao10k/l3-euryale-70b',
        context_length: 8192,
        supported_parameters: ['max_tokens', 'temperature'],
      },
      {
        id: 'mistralai/mixtral-8x7b-instruct',
        context_length: 32768,
        supported_parameters: ['max_tokens', 'structured_outputs', 'tools'],
      },
      {
        id: 'deepseek/deepseek-r1',
        context_length: 65536,
        supported_parameters: ['max_tokens', 'reasoning', 'tools'],
      },
      { id: 'openai/text-embedding-3-small', context_length: 8192 },
    ],
  }

  // GET /api/v1/models?detailed=true, trimmed, plus edge rows.
  const NANOGPT_PAGE = {
    object: 'list',
    data: [
      {
        id: 'prism-ml/ternary-bonsai-2-27b',
        name: 'Ternary Bonsai 2 27B',
        context_length: 262144,
        max_output_tokens: 32768,
        capabilities: {
          vision: true,
          reasoning: true,
          tool_calling: true,
          parallel_tool_calls: false,
          structured_output: true,
        },
      },
      {
        id: 'meta-llama/llama-3.3-70b-instruct',
        context_length: null,
        capabilities: { reasoning: true, tool_calling: false, structured_output: false },
      },
      {
        id: 'moonshotai/kimi-k2-instruct',
        context_length: 131072,
        capabilities: { reasoning: false, tool_calling: true, structured_output: true },
      },
      {
        id: 'deepseek/deepseek-r1',
        context_length: 65536,
        capabilities: { reasoning: true, tool_calling: true, structured_output: false },
      },
      {
        id: 'qwen/qwen3-embedding-8b',
        context_length: 32768,
        capabilities: { tool_calling: 'yes' },
      },
    ],
  }

  // NIM's listed ids, one row carrying fields canon doesn't read.
  const NIM_PAGE = {
    object: 'list',
    data: NIM_LISTED_IDS.map((id) =>
      id === 'moonshotai/kimi-k3.1-pro'
        ? {
            id,
            object: 'model',
            owned_by: 'moonshotai',
            context_window: 262144,
            supports_tools: true,
            supports_thinking: true,
            supports_structured_output: true,
          }
        : { id, object: 'model', owned_by: id.split('/')[0] },
    ),
  }

  it("reads Anthropic's max_input_tokens and its two capability flags, none from null capabilities", () => {
    expect(parseCatalogPage('anthropic', ANTHROPIC_PAGE)).toStrictEqual({
      entries: [
        {
          id: 'claude-opus-4-5-20251101',
          contextWindow: 200000,
          reasoning: true,
          structuredOutput: true,
        },
        {
          id: 'claude-haiku-4-5-20251001',
          contextWindow: 200000,
          reasoning: false,
          structuredOutput: true,
        },
        { id: 'claude-legacy' },
      ],
    })
  })

  it.each<[string, Record<string, unknown>, string | undefined]>([
    ['has_more true with a last_id', { has_more: true, last_id: 'claude-b' }, 'claude-b'],
    ['has_more false', { has_more: false, last_id: 'claude-b' }, undefined],
    ['has_more true without a last_id', { has_more: true }, undefined],
    ['has_more true with an empty last_id', { has_more: true, last_id: '' }, undefined],
    ['has_more as a string', { has_more: 'true', last_id: 'claude-b' }, undefined],
  ])("takes Anthropic's next cursor from %s", (_label, fields, next) => {
    const entries = [{ id: 'claude-a' }]
    expect(parseCatalogPage('anthropic', { data: [{ id: 'claude-a' }], ...fields })).toStrictEqual(
      next === undefined ? { entries } : { entries, next: { param: 'after_id', value: next } },
    )
  })

  it("reads Google's id less models/, inputTokenLimit and thinking; drops non-generating and image models", () => {
    expect(parseCatalogPage('google', GOOGLE_PAGE)).toStrictEqual({
      entries: [
        { id: 'gemini-2.5-pro', contextWindow: 1048576, reasoning: true },
        { id: 'gemini-2.0-flash', contextWindow: 1048576, reasoning: false },
        { id: 'gemma-3-27b-it', contextWindow: 131072 },
        { id: 'text-embedding-004', contextWindow: 2048, embedding: true },
      ],
      next: { param: 'pageToken', value: 'page-2' },
    })
  })

  it.each<[string, unknown]>([
    ['an empty nextPageToken', ''],
    ['a non-string nextPageToken', 7],
  ])('takes no Google cursor from %s', (_label, token) => {
    expect(parseCatalogPage('google', { models: [], nextPageToken: token })).toStrictEqual({
      entries: [],
    })
  })

  it('reads a Google page with no models key, or a null one, as an empty page', () => {
    expect(parseCatalogPage('google', {})).toStrictEqual({ entries: [] })
    expect(parseCatalogPage('google', { models: null })).toStrictEqual({ entries: [] })
    expect(parseCatalogPage('google', { nextPageToken: 'page-3' })).toStrictEqual({
      entries: [],
      next: { param: 'pageToken', value: 'page-3' },
    })
  })

  it("reads OpenRouter's context_length and its three flags from supported_parameters", () => {
    expect(parseCatalogPage('openrouter', OPENROUTER_PAGE)).toStrictEqual({
      entries: [
        {
          id: 'qwen/qwen3-32b',
          contextWindow: 40960,
          toolCalling: true,
          reasoning: true,
          structuredOutput: true,
        },
        {
          id: 'sao10k/l3-euryale-70b',
          contextWindow: 8192,
          toolCalling: false,
          reasoning: false,
          structuredOutput: false,
        },
        {
          id: 'mistralai/mixtral-8x7b-instruct',
          contextWindow: 32768,
          toolCalling: true,
          reasoning: false,
          structuredOutput: true,
        },
        {
          id: 'deepseek/deepseek-r1',
          contextWindow: 65536,
          toolCalling: true,
          reasoning: true,
          structuredOutput: false,
        },
        { id: 'openai/text-embedding-3-small', contextWindow: 8192, embedding: true },
      ],
    })
  })

  it("reads NanoGPT's context_length and its three capability flags", () => {
    expect(parseCatalogPage('nanogpt', NANOGPT_PAGE)).toStrictEqual({
      entries: [
        {
          id: 'prism-ml/ternary-bonsai-2-27b',
          contextWindow: 262144,
          toolCalling: true,
          reasoning: true,
          structuredOutput: true,
        },
        {
          id: 'meta-llama/llama-3.3-70b-instruct',
          toolCalling: false,
          reasoning: true,
          structuredOutput: false,
        },
        {
          id: 'moonshotai/kimi-k2-instruct',
          contextWindow: 131072,
          toolCalling: true,
          reasoning: false,
          structuredOutput: true,
        },
        {
          id: 'deepseek/deepseek-r1',
          contextWindow: 65536,
          toolCalling: true,
          reasoning: true,
          structuredOutput: false,
        },
        { id: 'qwen/qwen3-embedding-8b', contextWindow: 32768, embedding: true },
      ],
    })
  })

  it("keeps NIM's text models from its listed ids, reading none of the fields canon leaves out", () => {
    expect(parseCatalogPage('nvidia-nim', NIM_PAGE)).toStrictEqual({
      entries: NIM_KEPT_IDS.map((id) => ({ id })),
    })
  })

  it.each<ProviderType>(['nvidia-nim', 'openai'])(
    '%s reads the window and tools the OpenAI-compatible way',
    (type) => {
      const row = { id: 'm', max_model_len: 32768, supported_parameters: ['tools'] }
      expect(parseCatalogPage(type, PAGE_OF[type]([row, MISTRAL_ROW]))).toStrictEqual({
        entries: [
          { id: 'm', contextWindow: 32768, toolCalling: true },
          { id: 'mistral-small-latest', toolCalling: true },
        ],
      })
    },
  )

  it("reads an OpenAI-compatible router's windows by meta.n_ctx", () => {
    expect(parseCatalogPage('openai-compatible', ROUTER_CATALOG)).toStrictEqual({
      entries: [{ id: 'Gemma4-26B-A4B-QAT-MTP', contextWindow: 65536 }, { id: 'Gemma4-26B' }],
    })
  })

  it('reads an OpenAI-compatible bare array of { id } or { name }, the id preferred', () => {
    const body = [
      { id: 'a', name: 'not-a' },
      { name: 'b' },
      { id: '', name: 'c' },
      { id: 7, name: 'd' },
      { id: 'e', meta: { n_ctx: 4096 } },
      'f',
      {},
    ]
    expect(parseCatalogPage('openai-compatible', body)).toStrictEqual({
      entries: [
        { id: 'a' },
        { id: 'b' },
        { id: 'c' },
        { id: 'd' },
        { id: 'e', contextWindow: 4096 },
      ],
    })
  })

  it.each<ProviderType>(['anthropic', 'google', 'nvidia-nim', 'openai', 'openai-compatible'])(
    '%s never reads context_length',
    (type) => {
      expect(
        parseCatalogPage(type, PAGE_OF[type]([rowNamed('m', { context_length: 4096 })])),
      ).toStrictEqual({ entries: [{ id: 'm' }] })
    },
  )

  const WINDOW_FIELDS: [ProviderType, string][] = [
    ['anthropic', 'max_input_tokens'],
    ['google', 'inputTokenLimit'],
    ['openrouter', 'context_length'],
    ['nanogpt', 'context_length'],
  ]

  it.each(WINDOW_FIELDS)('%s reads its window from %s', (type, field) => {
    expect(
      parseCatalogPage(type, PAGE_OF[type]([rowNamed('m', { [field]: 131072 })])),
    ).toStrictEqual({ entries: [{ id: 'm', contextWindow: 131072 }] })
  })

  it.each(
    WINDOW_FIELDS.flatMap(([type, field]) =>
      [null, 1.5, 2 ** 53, 0, -1, '4096'].map((value): [ProviderType, string, unknown] => [
        type,
        field,
        value,
      ]),
    ),
  )('%s ignores a %s of %s', (type, field, value) => {
    expect(
      parseCatalogPage(type, PAGE_OF[type]([rowNamed('m', { [field]: value })])),
    ).toStrictEqual({ entries: [{ id: 'm' }] })
  })

  it.each<ProviderType>([
    'anthropic',
    'google',
    'openrouter',
    'nanogpt',
    'nvidia-nim',
    'openai',
    'openai-compatible',
  ])('%s flags an embed-shaped id from the id pattern', (type) => {
    expect(parseCatalogPage(type, PAGE_OF[type]([rowNamed('acme/nvembedder-1b')]))).toStrictEqual({
      entries: [{ id: 'acme/nvembedder-1b', embedding: true }],
    })
  })

  it.each<[ProviderType, Record<string, unknown>]>([
    [
      'anthropic',
      { capabilities: { thinking: { supported: 'true' }, structured_outputs: { supported: 1 } } },
    ],
    ['anthropic', { capabilities: { thinking: true, structured_outputs: null } }],
    ['google', { thinking: 'yes' }],
    ['openrouter', { supported_parameters: ['tools', 'reasoning', 7] }],
    ['openrouter', { supported_parameters: 'tools,reasoning' }],
    ['nanogpt', { capabilities: { tool_calling: 'yes', reasoning: 1, structured_output: null } }],
    ['nanogpt', { capabilities: ['tool_calling'] }],
  ])('%s reads no flag from %j', (type, fields) => {
    expect(parseCatalogPage(type, PAGE_OF[type]([rowNamed('m', fields)]))).toStrictEqual({
      entries: [{ id: 'm' }],
    })
  })

  it('drops rows that are not objects or whose id is not a non-empty string', () => {
    expect(
      parseCatalogPage('openai', {
        data: [{ id: '' }, { id: 42 }, {}, 'gpt-x', null, { id: 'gpt-4o' }],
      }),
    ).toStrictEqual({ entries: [{ id: 'gpt-4o' }] })
    expect(
      parseCatalogPage('google', {
        models: [{ name: 'models/' }, { displayName: 'Gemini' }, { name: 'models/gemini-x' }],
      }),
    ).toStrictEqual({ entries: [{ id: 'gemini-x' }] })
  })

  it.each<[ProviderType, unknown]>([
    ['anthropic', {}],
    ['anthropic', { data: {} }],
    ['anthropic', []],
    ['google', { models: {} }],
    ['google', []],
    ['google', 'models'],
    ['openrouter', { data: {} }],
    ['nanogpt', { data: null }],
    ['nvidia-nim', {}],
    ['openai', [{ id: 'gpt-4o' }]],
    ['openai-compatible', { data: {} }],
    ['openai-compatible', { models: [] }],
    ['openai-compatible', '<!doctype html>'],
    ['openai-compatible', null],
  ])('%s reads %j as no catalog page', (type, body) => {
    expect(parseCatalogPage(type, body)).toBeNull()
  })

  it.each<[string, ProviderType, unknown]>([
    [
      'openai',
      'openai',
      { object: 'list', data: [{ object: 'model', model: 'gpt-4o' }, 'gpt-4o'] },
    ],
    ['openrouter', 'openrouter', { data: [{ name: 'Qwen3 32B', context_length: 40960 }] }],
    ['nanogpt', 'nanogpt', { object: 'list', data: [{ name: 'Ternary Bonsai 2 27B' }] }],
    ['nvidia-nim', 'nvidia-nim', { object: 'list', data: [{ model: 'z-ai/glm-5.3-flash' }] }],
    ['an openai-compatible data page', 'openai-compatible', { data: [{ model: 'local-model' }] }],
    [
      'an openai-compatible bare array',
      'openai-compatible',
      [{ model: 'local-model' }, { id: 7 }, 'local-model', null],
    ],
    [
      'anthropic, a next page announced',
      'anthropic',
      { data: [{ type: 'model', display_name: 'Claude' }], has_more: true, last_id: 'claude-x' },
    ],
    [
      'google, a next page announced',
      'google',
      {
        models: [
          { displayName: 'Gemini', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/' },
        ],
        nextPageToken: 'page-2',
      },
    ],
    ['ids that trim to nothing', 'openai', { object: 'list', data: [{ id: '  ' }, { id: '' }] }],
  ])('reads a page of rows none of which read, %s, as no catalog page', (_label, type, body) => {
    expect(parseCatalogPage(type, body)).toBeNull()
  })

  it.each<[string, ProviderType, unknown, unknown]>([
    [
      "NIM's exclude patterns",
      'nvidia-nim',
      { object: 'list', data: [{ id: 'nvidia/embed-qa-4' }, { id: 'baai/bge-m3' }] },
      { entries: [] },
    ],
    [
      "Google's generateContent check",
      'google',
      {
        models: [
          { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
        ],
        nextPageToken: 'page-2',
      },
      { entries: [], next: { param: 'pageToken', value: 'page-2' } },
    ],
    [
      "Google's -image check",
      'google',
      {
        models: [
          {
            name: 'models/gemini-2.5-flash-image',
            supportedGenerationMethods: ['generateContent'],
          },
        ],
      },
      { entries: [] },
    ],
    [
      "Google's nano-banana check",
      'google',
      { models: [{ name: 'models/nano-banana-pro-preview' }] },
      { entries: [] },
    ],
  ])('reads a page emptied by %s alone as an empty page', (_label, type, body, page) => {
    expect(parseCatalogPage(type, body)).toStrictEqual(page)
  })
})
