import { createAnthropic } from '@ai-sdk/anthropic'
import { generateText, streamText } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProviderInstance } from '../db'
import {
  captureWire,
  WIRE_MODEL_IDS,
  WIRE_TYPES,
  wireProvider,
  type CapturedRequest,
  type WireType,
} from './__tests__/wire-fixtures'
import { createProviderModel } from './providers'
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

describe('createProviderModel · anthropic', () => {
  async function sentHeaders(provider: ProviderInstanceWithStub): Promise<Headers> {
    const requests: Request[] = []
    vi.stubGlobal('fetch', async (request: Request) => {
      requests.push(request)
      return Response.json({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-test',
        content: [{ type: 'text', text: 'ok' }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      })
    })
    try {
      await generateText({
        model: createProviderModel(provider, 'claude-test', { settings: {} }),
        prompt: 'hi',
        maxRetries: 0,
      })
    } finally {
      vi.unstubAllGlobals()
    }
    expect(requests).toHaveLength(1)
    return requests[0].headers
  }

  // The desktop renderer is a browser origin, and Anthropic refuses its preflight without it.
  it.each([
    ['no endpoint', undefined],
    ["Anthropic's own endpoint", 'https://api.anthropic.com/v1'],
  ])('sends the browser-access header with %s', async (_case, endpoint) => {
    const headers = await sentHeaders({ ...anthropic, ...(endpoint ? { endpoint } : {}) })
    expect(headers.get('anthropic-dangerous-direct-browser-access')).toBe('true')
  })

  // A proxy answers its own CORS, and one listing its allowed headers would refuse this one.
  it('leaves the header off for a proxy endpoint', async () => {
    const headers = await sentHeaders({ ...anthropic, endpoint: 'https://proxy.example.com/v1' })
    expect(headers.get('anthropic-dangerous-direct-browser-access')).toBeNull()
  })

  // An endpoint that isn't a URL can't be Anthropic's own.
  it('leaves the header off for a malformed endpoint', () => {
    vi.mocked(createAnthropic).mockClear()
    createProviderModel({ ...anthropic, endpoint: 'api.anthropic.com/v1' }, 'claude-test', {
      settings: {},
    })
    expect(createAnthropic).toHaveBeenCalledOnce()
    expect(vi.mocked(createAnthropic).mock.calls[0]?.[0]).not.toHaveProperty('headers')
  })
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
