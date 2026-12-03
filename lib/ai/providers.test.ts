import { createAnthropic } from '@ai-sdk/anthropic'
import { generateText, streamText } from 'ai'
import { describe, expect, it, vi } from 'vitest'

import { createProviderModel } from './providers'
import type { ProviderInstanceWithStub } from './types'

// A spy that still builds the real provider: a malformed endpoint never reaches fetch, so the
// header can only be read off the options the provider was built with.
vi.mock('@ai-sdk/anthropic', async (orig) => {
  const actual = await orig<{ createAnthropic: typeof createAnthropic }>()
  return { ...actual, createAnthropic: vi.fn(actual.createAnthropic) }
})

const oai: ProviderInstanceWithStub = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-local',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}

describe('createProviderModel · openai-compatible', () => {
  it('builds a language model for an openai-compatible provider', () => {
    const model = createProviderModel(oai, 'my-model', 'action-1')
    expect(model).toBeDefined()
  })

  it('still throws for an unsupported provider type', () => {
    const google = { ...oai, type: 'google' as const }
    expect(() => createProviderModel(google, 'm')).toThrow()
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

// architecture.md → Truncation cross-check: most servers send no stream usage unless asked.
describe('createProviderModel · openai-compatible streams', () => {
  it('asks for usage on a streamed call and reads the prompt count it gets back', async () => {
    const bodies: { stream?: boolean; stream_options?: { include_usage?: boolean } }[] = []
    vi.stubGlobal('fetch', async (request: Request) => {
      const body = (await request.json()) as (typeof bodies)[number]
      bodies.push(body)
      return eventStream([
        {
          ...CHUNK,
          choices: [{ index: 0, delta: { role: 'assistant', content: 'ok' }, finish_reason: null }],
        },
        { ...CHUNK, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
        // As a server does: the usage chunk only when the request asked for it.
        ...(body.stream_options?.include_usage === true
          ? [
              {
                ...CHUNK,
                choices: [],
                usage: { prompt_tokens: 42, completion_tokens: 1, total_tokens: 43 },
              },
            ]
          : []),
      ])
    })
    try {
      const result = streamText({
        model: createProviderModel(oai, 'my-model'),
        prompt: 'hi',
        maxRetries: 0,
      })
      await result.consumeStream()
      expect(bodies).toHaveLength(1)
      expect(bodies[0]).toMatchObject({ stream: true, stream_options: { include_usage: true } })
      expect((await result.usage).inputTokens).toBe(42)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('createProviderModel · anthropic', () => {
  const anthropic: ProviderInstanceWithStub = {
    id: 'prov-a',
    type: 'anthropic',
    displayName: 'Anthropic',
    apiKey: 'sk-ant',
    favoriteModelIds: [],
  }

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
        model: createProviderModel(provider, 'claude-test'),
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
    createProviderModel({ ...anthropic, endpoint: 'api.anthropic.com/v1' }, 'claude-test')
    expect(createAnthropic).toHaveBeenCalledOnce()
    expect(vi.mocked(createAnthropic).mock.calls[0]?.[0]).not.toHaveProperty('headers')
  })
})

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

  it('reads an openai-compatible stream that ends with no finish reason as interrupted, no error', async () => {
    vi.stubGlobal('fetch', async () =>
      eventStream([
        {
          ...CHUNK,
          choices: [
            { index: 0, delta: { role: 'assistant', content: 'The door' }, finish_reason: null },
          ],
        },
      ]),
    )
    try {
      expect(await streamed(createProviderModel(oai, 'my-model'))).toEqual({
        text: 'The door',
        errors: [],
        finishReason: 'interrupted',
        rawFinishReason: undefined,
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('passes any other error part through', async () => {
    vi.stubGlobal('fetch', async () =>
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
    try {
      const { errors, finishReason } = await streamed(createProviderModel(oai, 'my-model'))
      expect(errors).toHaveLength(1)
      expect(errors[0]).toMatchObject({ message: expect.stringContaining('upstream overloaded') })
      expect(finishReason).toBe('error')
    } finally {
      vi.unstubAllGlobals()
    }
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
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    )
    const anthropic: ProviderInstanceWithStub = {
      id: 'prov-a',
      type: 'anthropic',
      displayName: 'Anthropic',
      apiKey: 'sk-ant',
      favoriteModelIds: [],
    }
    try {
      expect(await streamed(createProviderModel(anthropic, 'claude-test'))).toEqual({
        text: 'The door',
        errors: [],
        finishReason: 'interrupted',
        rawFinishReason: undefined,
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
