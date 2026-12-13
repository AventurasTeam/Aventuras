import { readFileSync } from 'node:fs'

import { createAnthropic } from '@ai-sdk/anthropic'
import { generateText, streamText } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import {
  __resetDiagnosticsGate,
  __resetHttpCallKnownSecrets,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  logger,
  type Logger,
} from '@/lib/diagnostics'

import type { ModelSettings, ProviderInstance } from '../db'
import {
  captureWire,
  WIRE_MODEL_IDS,
  WIRE_TYPES,
  wireProvider,
  withLaggingCopy,
  type CapturedRequest,
  type WireType,
} from './__tests__/wire-fixtures'
import { buildCallSettings } from './generate'
import { APP_HOMEPAGE, createProviderModel } from './providers'
import type { ProviderInstanceWithStub } from './types'

// A spy that still builds the real provider: a malformed endpoint never reaches fetch, so the
// header can only be read off the options the provider was built with.
vi.mock('@ai-sdk/anthropic', async (orig) => {
  const actual = await orig<{ createAnthropic: typeof createAnthropic }>()
  return { ...actual, createAnthropic: vi.fn(actual.createAnthropic) }
})

// A call reaches a server only through an injected fetch or a case's own stub.
beforeEach(() => {
  vi.stubGlobal('fetch', () => Promise.reject(new Error('the platform fetch was reached')))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const anthropic: ProviderInstanceWithStub = {
  id: 'prov-a',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant',
  favoriteModelIds: [],
}

const STUB: ProviderInstanceWithStub = {
  id: 'prov-stub',
  type: 'stub',
  displayName: 'Stub',
  apiKey: 'stub-key',
  favoriteModelIds: [],
}

const PROXY = 'https://proxy.example.test/v1'

// The adapter each type is built on, as its model names it.
const ADAPTER_NAMES: Readonly<Record<WireType, string>> = {
  anthropic: 'anthropic.messages',
  openai: 'openai.responses',
  google: 'google.generative-ai',
  openrouter: 'openrouter',
  nanogpt: 'nanogpt.chat',
  'nvidia-nim': 'nvidiaNim.chat',
  'openai-compatible': 'openaiCompatible.chat',
}

// Each adapter's generation path under its base.
const PATHS: Readonly<Record<WireType, string>> = {
  anthropic: '/messages',
  openai: '/responses',
  google: '/models/gemini-2.5-flash:generateContent',
  openrouter: '/chat/completions',
  nanogpt: '/chat/completions',
  'nvidia-nim': '/chat/completions',
  'openai-compatible': '/chat/completions',
}

const TABLE_URLS: Readonly<Record<WireType, string>> = {
  anthropic: 'https://api.anthropic.com/v1/messages',
  openai: 'https://api.openai.com/v1/responses',
  google:
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  nanogpt: 'https://nano-gpt.com/api/v1/chat/completions',
  'nvidia-nim': 'https://integrate.api.nvidia.com/v1/chat/completions',
  'openai-compatible': 'http://127.0.0.1:9/v1/chat/completions',
}

const BROWSER_ACCESS = 'anthropic-dangerous-direct-browser-access'

// The header each adapter puts its own key in.
const KEY_HEADER: Readonly<Record<WireType, string>> = {
  anthropic: 'x-api-key',
  openai: 'authorization',
  google: 'x-goog-api-key',
  openrouter: 'authorization',
  nanogpt: 'authorization',
  'nvidia-nim': 'authorization',
  'openai-compatible': 'authorization',
}

const userKey = (header: string): string =>
  header === 'authorization' ? 'Bearer user-key' : 'user-key'

async function generateOnce(
  provider: ProviderInstance,
): Promise<{ text: string; request: CapturedRequest }> {
  const wire = captureWire(provider.type)
  const { text } = await generateText({
    model: createProviderModel(provider, WIRE_MODEL_IDS[provider.type], {
      settings: {},
      fetch: wire.fetch,
    }),
    prompt: 'hi',
    maxRetries: 0,
  })
  expect(wire.requests).toHaveLength(1)
  return { text, request: wire.requests[0]! }
}

describe('createProviderModel · the registry', () => {
  it.each(WIRE_TYPES)('builds %s on its own adapter', (type) => {
    const model = createProviderModel(wireProvider(type), WIRE_MODEL_IDS[type], { settings: {} })
    expect(model).toMatchObject({ provider: ADAPTER_NAMES[type], modelId: WIRE_MODEL_IDS[type] })
  })

  it.each([
    ['no endpoint', undefined],
    ['a blank endpoint', '   '],
  ] as const)('refuses openai-compatible with %s', (_case, endpoint) => {
    expect(() =>
      createProviderModel(wireProvider('openai-compatible', { endpoint }), 'local-model', {
        settings: {},
      }),
    ).toThrow('Provider "prov-openai-compatible" (openai-compatible) requires an endpoint')
  })

  it.each(WIRE_TYPES)("sends one %s call to the wire table's URL", async (type) => {
    const { text, request } = await generateOnce(wireProvider(type))
    expect(text).toBe('ok')
    expect([request.method, request.url]).toEqual(['POST', TABLE_URLS[type]])
  })

  it.each(WIRE_TYPES)("sends %s to the provider's endpoint when one is set", async (type) => {
    const { request } = await generateOnce(wireProvider(type, { endpoint: PROXY }))
    expect(request.url).toBe(`${PROXY}${PATHS[type]}`)
  })

  // A typed endpoint's spaces and trailing slashes never reach the path.
  it.each(WIRE_TYPES)('sends %s to its endpoint less spaces and trailing slashes', async (type) => {
    const { request } = await generateOnce(wireProvider(type, { endpoint: `  ${PROXY}//  ` }))
    expect(request.url).toBe(`${PROXY}${PATHS[type]}`)
    expect(new URL(request.url).pathname).not.toContain('//')
  })
})

describe('createProviderModel · the stub', () => {
  it('answers from the scenario its model id names', async () => {
    const { text } = await generateText({
      model: createProviderModel(STUB, 'happy', { settings: {} }),
      prompt: 'go',
      maxRetries: 0,
    })
    expect(text).toBe('{"reply":"hi"}')
  })

  it('answers from an injected fetch in place of its scenario', async () => {
    const wire = captureWire('anthropic')
    const { text } = await generateText({
      model: createProviderModel(STUB, 'happy', { settings: {}, fetch: wire.fetch }),
      prompt: 'go',
      maxRetries: 0,
    })
    expect(text).toBe('ok')
    expect(wire.requests).toHaveLength(1)
  })
})

// architecture.md → Truncation cross-check: most servers send no stream usage unless asked.
describe('createProviderModel · streamed usage', () => {
  it.each(['openrouter', 'nanogpt', 'nvidia-nim', 'openai-compatible'] as const)(
    'asks %s for usage on a streamed call and reads the count it gets back',
    async (type) => {
      const wire = captureWire(type)
      const result = streamText({
        model: createProviderModel(wireProvider(type), WIRE_MODEL_IDS[type], {
          settings: {},
          fetch: wire.fetch,
        }),
        prompt: 'hi',
        maxRetries: 0,
      })
      await result.consumeStream()

      expect(wire.requests[0]?.body).toMatchObject({
        stream: true,
        stream_options: { include_usage: true },
      })
      // The fixture's prompt count, sent only in the usage chunk a request asks for.
      expect((await result.usage).inputTokens).toBe(10)
    },
  )
})

// data-model.md → App settings storage: custom headers go out on every call, over the app's fixed
// headers, so a name the user sets wins whatever its case.
describe('createProviderModel · headers', () => {
  it.each(WIRE_TYPES)('sends a %s custom header on a generation call', async (type) => {
    const { request } = await generateOnce(
      wireProvider(type, { customHeaders: { 'X-Story-Token': 'tok-88' } }),
    )
    expect(request.headers.get('x-story-token')).toBe('tok-88')
  })

  it.each(WIRE_TYPES)(
    "lets a %s custom header named like its key header, in another case, replace the adapter's",
    async (type) => {
      const name = KEY_HEADER[type]
      const { request } = await generateOnce(
        wireProvider(type, { customHeaders: { [name.toUpperCase()]: userKey(name) } }),
      )
      expect(request.headers.get(name)).toBe(userKey(name))
    },
  )

  it.each([
    ['anthropic', 'Anthropic-Dangerous-Direct-Browser-Access', 'false'],
    ['openrouter', 'x-openrouter-title', 'My Fork'],
    ['openrouter', 'http-referer', 'https://fork.example.test'],
  ] as const)(
    "lets a %s custom %s win over the app's own, sent once",
    async (type, name, value) => {
      const { request } = await generateOnce(
        wireProvider(type, { customHeaders: { [name]: value } }),
      )
      expect(request.headers.get(name)).toBe(value)
    },
  )

  it.each(WIRE_TYPES)(
    "sends %s the browser-access header only at Anthropic's own host",
    async (type) => {
      const { request } = await generateOnce(wireProvider(type))
      expect(request.headers.get(BROWSER_ACCESS)).toBe(type === 'anthropic' ? 'true' : null)
    },
  )

  // The header is for Anthropic's own host alone.
  it.each([
    [PROXY, null],
    ['https://api.anthropic.com/v1/', 'true'],
    ['https://api.anthropic.com:443/v1', 'true'],
    ['https://api.anthropic.com:8443/v1', null],
  ] as const)('sends Anthropic at %s the browser-access header %s', async (endpoint, sent) => {
    const { request } = await generateOnce(wireProvider('anthropic', { endpoint }))
    expect(request.headers.get(BROWSER_ACCESS)).toBe(sent)
  })

  it("sends OpenRouter's attribution headers", async () => {
    const { request } = await generateOnce(wireProvider('openrouter'))
    expect(request.headers.get('x-openrouter-title')).toBe('Aventuras')
    expect(request.headers.get('http-referer')).toBe(APP_HOMEPAGE)
  })

  it("pins OpenRouter's referer to package.json's homepage", () => {
    const { homepage } = JSON.parse(readFileSync('package.json', 'utf8')) as { homepage?: unknown }
    expect(APP_HOMEPAGE).toBe(homepage)
  })

  // An endpoint that isn't a URL never reaches fetch, so only the options the adapter got tell.
  it('leaves the header out for an endpoint that is not a URL', () => {
    vi.mocked(createAnthropic).mockClear()
    createProviderModel(
      wireProvider('anthropic', { endpoint: 'api.anthropic.com/v1' }),
      'claude-test',
      { settings: {} },
    )
    expect(createAnthropic).toHaveBeenCalledOnce()
    expect(vi.mocked(createAnthropic).mock.calls[0]?.[0]).not.toHaveProperty([
      'headers',
      BROWSER_ACCESS,
    ])
  })
})

// observability.md → Header redaction: a provider value never stored is hidden from its first call.
describe('createProviderModel · secrets', () => {
  beforeEach(() => {
    clearBuffers()
    __resetHttpCallKnownSecrets()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  })

  afterEach(() => {
    __resetDiagnosticsGate()
    __resetHttpCallKnownSecrets()
    clearBuffers()
  })

  // Under the 20-character floor, so only its header's name, registered in another case, hides it.
  const STORY_TOKEN = 'tok-88'

  it.each(WIRE_TYPES)(
    "hides a never-stored %s provider's key and custom header in its first capture",
    async (type) => {
      const apiKey = `sk-${type}-redaction-probe`
      await generateOnce(
        wireProvider(type, { apiKey, customHeaders: { 'X-Story-Token': STORY_TOKEN } }),
      )

      const calls = getDiagnosticsSnapshot().httpCalls
      expect(calls).toHaveLength(1)
      expect(calls[0]?.requestHeaders[KEY_HEADER[type]]).toBe('***')
      expect(calls[0]?.requestHeaders['x-story-token']).toBe('***')
      expect(JSON.stringify(calls)).not.toContain(apiKey)
      expect(JSON.stringify(calls)).not.toContain(STORY_TOKEN)
    },
  )

  it.each(WIRE_TYPES)(
    "hides the %s custom header that replaced the adapter's key header",
    async (type) => {
      const name = KEY_HEADER[type]
      await generateOnce(
        wireProvider(type, { customHeaders: { [name.toUpperCase()]: userKey(name) } }),
      )
      expect(getDiagnosticsSnapshot().httpCalls[0]?.requestHeaders[name]).toBe('***')
    },
  )
})

// A refused phase aborts the run's signal at once, so the refusal must be in the call log by then.
describe('createProviderModel · a refused stream', () => {
  beforeEach(() => {
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  })

  afterEach(() => {
    __resetDiagnosticsGate()
    clearBuffers()
  })

  const REFUSAL = { error: { code: 404, message: 'model gone', status: 'NOT_FOUND' } }

  it.each(['google', 'anthropic'] as const)(
    'keeps a %s refusal sent as an event stream when the run aborts right after',
    async (type) => {
      const wire = captureWire(type, {
        reject: { status: 404, body: REFUSAL, contentType: 'text/event-stream' },
      })
      const model = createProviderModel(wireProvider(type), WIRE_MODEL_IDS[type], {
        settings: {},
        fetch: withLaggingCopy(wire.fetch),
      })
      const run = new AbortController()
      const result = streamText({
        model,
        prompt: 'hi',
        maxRetries: 0,
        abortSignal: run.signal,
        onError: () => {},
      })
      const parts: string[] = []
      for await (const part of result.stream) parts.push(part.type)
      run.abort()
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(parts).toContain('error')
      expect(getDiagnosticsSnapshot().httpCalls).toMatchObject([
        {
          state: 'completed',
          status: 404,
          responseHeaders: { 'content-type': 'text/event-stream' },
          responseBody: JSON.stringify(REFUSAL),
        },
      ])
    },
  )
})

const CHUNK = { id: 'chatcmpl-1', object: 'chat.completion.chunk', created: 0, model: 'my-model' }

function eventStream(frames: readonly unknown[]): Response {
  const body = frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('')
  return new Response(`${body}data: [DONE]\n\n`, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })
}

function modelAnswering(
  provider: ProviderInstanceWithStub,
  modelId: string,
  answer: () => Response,
): Parameters<typeof streamText>[0]['model'] {
  return createProviderModel(provider, modelId, { settings: {}, fetch: async () => answer() })
}

// generation-pipeline.md → Cut-off replies: a stream that closes with no finish signal reads as
// interrupted, never as a failure.
describe('createProviderModel · a stream with no finish signal', () => {
  async function streamed(model: Parameters<typeof streamText>[0]['model']) {
    const errors: unknown[] = []
    const result = streamText({
      model,
      prompt: 'hi',
      maxRetries: 0,
      onError: ({ error }) => {
        errors.push(error)
      },
    })
    let text = ''
    for await (const part of result.stream) if (part.type === 'text-delta') text += part.text
    return {
      text,
      errors,
      finishReason: await result.finishReason,
      rawFinishReason: await result.rawFinishReason,
    }
  }

  it.each(['nanogpt', 'nvidia-nim', 'openai-compatible'] as const)(
    'reads a %s stream that ends with no finish reason as interrupted, no error',
    async (type) => {
      const model = modelAnswering(wireProvider(type), 'my-model', () =>
        eventStream([
          {
            ...CHUNK,
            choices: [
              { index: 0, delta: { role: 'assistant', content: 'The door' }, finish_reason: null },
            ],
          },
        ]),
      )

      expect(await streamed(model)).toEqual({
        text: 'The door',
        errors: [],
        finishReason: 'interrupted',
        rawFinishReason: undefined,
      })
    },
  )

  it('passes any other error part through', async () => {
    const model = modelAnswering(wireProvider('openai-compatible'), 'my-model', () =>
      eventStream([
        {
          ...CHUNK,
          choices: [
            { index: 0, delta: { role: 'assistant', content: 'The' }, finish_reason: null },
          ],
        },
        { error: { message: 'upstream overloaded', type: 'server_error' } },
      ]),
    )

    const { errors, finishReason } = await streamed(model)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ message: expect.stringContaining('upstream overloaded') })
    expect(finishReason).toBe('error')
  })

  // The anthropic adapter reports the same stream as interrupted on its own.
  it('reads an anthropic stream cut before its stop as interrupted', async () => {
    const events = [
      {
        type: 'message_start',
        message: {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'claude-test',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 1 },
        },
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'The door' } },
    ]
    const body = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('')
    const model = modelAnswering(
      anthropic,
      'claude-test',
      () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    )

    expect(await streamed(model)).toEqual({
      text: 'The door',
      errors: [],
      finishReason: 'interrupted',
      rawFinishReason: undefined,
    })
  })
})

// tech-stack.md → Vercel AI SDK: OpenAI's Responses API with store: false, Google's safety
// settings at BLOCK_NONE, both per-call options the real adapters put on the wire.
describe('createProviderModel · per-call provider options', () => {
  async function sentBody(
    type: WireType,
    modelId: string,
    params: ModelSettings,
  ): Promise<Record<string, unknown>> {
    const wire = captureWire(type)
    const model = createProviderModel(wireProvider(type), modelId, {
      settings: params,
      fetch: wire.fetch,
    })
    await generateText({
      model,
      prompt: 'x',
      maxRetries: 0,
      ...buildCallSettings(params, type, undefined),
    })
    expect(wire.requests).toHaveLength(1)
    const body = wire.requests[0]?.body
    if (body === undefined) throw new Error(`${type} sent no JSON body`)
    return body
  }

  it.each([{}, { reasoning: 'high' }] as const)(
    'sends openai store: false under settings %j',
    async (params) => {
      expect(await sentBody('openai', 'gpt-5', params)).toHaveProperty('store', false)
    },
  )

  // Under store: false the replay of a reasoning model's items needs their encrypted content.
  it('asks for reasoning.encrypted_content on a reasoning model, and not on gpt-4o', async () => {
    expect(await sentBody('openai', 'gpt-5', {})).toHaveProperty('include', [
      'reasoning.encrypted_content',
    ])
    expect(await sentBody('openai', 'gpt-4o', {})).not.toHaveProperty('include')
  })

  const EVERY_CATEGORY_AT_BLOCK_NONE = [
    'HARM_CATEGORY_HARASSMENT',
    'HARM_CATEGORY_HATE_SPEECH',
    'HARM_CATEGORY_SEXUALLY_EXPLICIT',
    'HARM_CATEGORY_DANGEROUS_CONTENT',
    'HARM_CATEGORY_CIVIC_INTEGRITY',
  ].map((category) => ({ category, threshold: 'BLOCK_NONE' }))

  it.each([{}, { reasoning: 'none' }, { reasoning: 'high' }] as const)(
    'sends google every safety category at BLOCK_NONE under settings %j',
    async (params) => {
      expect(await sentBody('google', 'gemini-2.5-flash', params)).toHaveProperty(
        'safetySettings',
        EVERY_CATEGORY_AT_BLOCK_NONE,
      )
    },
  )

  it('asks google for thoughts only beside a level other than none', async () => {
    expect(await sentBody('google', 'gemini-2.5-flash', {})).not.toHaveProperty(
      'generationConfig.thinkingConfig',
    )
    expect(await sentBody('google', 'gemini-2.5-flash', { reasoning: 'none' })).toHaveProperty(
      'generationConfig.thinkingConfig',
      { thinkingBudget: 0 },
    )
    expect(await sentBody('google', 'gemini-2.5-flash', { reasoning: 'low' })).toHaveProperty(
      'generationConfig.thinkingConfig',
      { thinkingBudget: 6_554, includeThoughts: true },
    )
  })
})

// patterns/model-settings.md → Fields: merged over the body each adapter built, in its own names.
const CUSTOM_KEY: Readonly<
  Record<WireType, { customJson: Record<string, unknown>; sent: Record<string, unknown> }>
> = {
  anthropic: { customJson: { top_k: 7 }, sent: { top_k: 7 } },
  openai: { customJson: { service_tier: 'flex' }, sent: { service_tier: 'flex' } },
  google: {
    customJson: { generationConfig: { topK: 7 } },
    sent: { generationConfig: { maxOutputTokens: 500, topK: 7 } },
  },
  openrouter: { customJson: { top_k: 7 }, sent: { top_k: 7 } },
  nanogpt: { customJson: { top_k: 7 }, sent: { top_k: 7 } },
  'nvidia-nim': { customJson: { top_k: 7 }, sent: { top_k: 7 } },
  'openai-compatible': { customJson: { top_k: 7 }, sent: { top_k: 7 } },
}

// Only keys each wire's merge drops: the body goes out as the adapter built it.
const RESERVED_ONLY: Readonly<
  Record<WireType, { customJson: Record<string, unknown>; dropped: readonly string[] }>
> = {
  anthropic: { customJson: { max_tokens: 1, system: 'x' }, dropped: ['max_tokens', 'system'] },
  openai: { customJson: { store: true, include: [] }, dropped: ['store', 'include'] },
  google: {
    customJson: { generationConfig: { maxOutputTokens: 1 }, contents: [] },
    dropped: ['generationConfig.maxOutputTokens', 'contents'],
  },
  openrouter: {
    customJson: { max_tokens: 1, stream_options: { include_usage: false } },
    dropped: ['max_tokens', 'stream_options'],
  },
  nanogpt: { customJson: { model: 'other', max_tokens: 1 }, dropped: ['model', 'max_tokens'] },
  'nvidia-nim': {
    customJson: { messages: [], max_completion_tokens: 1 },
    dropped: ['messages', 'max_completion_tokens'],
  },
  'openai-compatible': {
    customJson: { stream: true, tool_choice: 'none' },
    dropped: ['stream', 'tool_choice'],
  },
}

describe('createProviderModel · custom JSON', () => {
  let debug: MockInstance<Logger['debug']>

  beforeEach(() => {
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    debug = vi.spyOn(logger, 'debug')
  })

  afterEach(() => {
    debug.mockRestore()
    __resetDiagnosticsGate()
    clearBuffers()
  })

  // One model, `calls` generations on it: a log at build shows once, however many calls follow.
  async function sentTexts(type: WireType, settings: ModelSettings, calls = 1): Promise<string[]> {
    const wire = captureWire(type)
    const texts: string[] = []
    const model = createProviderModel(wireProvider(type), WIRE_MODEL_IDS[type], {
      settings,
      actionId: 'act_1',
      fetch: async (input, init) => {
        const request = new Request(input, init)
        texts.push(await request.clone().text())
        return wire.fetch(request)
      },
    })
    for (let call = 0; call < calls; call++) {
      await generateText({ model, prompt: 'hi', maxOutputTokens: 500, maxRetries: 0 })
    }
    expect(texts).toHaveLength(calls)
    return texts
  }

  const droppedLogs = () =>
    debug.mock.calls.filter(([kind]) => kind === 'provider.custom_json_dropped')

  it.each(WIRE_TYPES)(
    'sends %s its custom JSON key, and captures the body it sent',
    async (type) => {
      const { customJson, sent } = CUSTOM_KEY[type]

      const [text] = await sentTexts(type, { customJson })

      expect(JSON.parse(String(text))).toMatchObject(sent)
      const captured = getDiagnosticsSnapshot().httpCalls
      expect(captured).toHaveLength(1)
      expect(captured[0]?.requestBody).toBe(text)
      expect(droppedLogs()).toEqual([])
    },
  )

  it.each(WIRE_TYPES)(
    "sends %s the adapter's body unchanged under custom JSON it drops, logging each path once",
    async (type) => {
      const { customJson, dropped } = RESERVED_ONLY[type]

      const [plain] = await sentTexts(type, {})
      const merged = await sentTexts(type, { customJson }, 2)

      expect(merged).toEqual([plain, plain])
      expect(droppedLogs()).toEqual(
        dropped.map((path) => [
          'provider.custom_json_dropped',
          { providerId: `prov-${type}`, type, path },
          { actionId: 'act_1' },
        ]),
      )
    },
  )
})
