import type { LanguageModelUsage } from 'ai'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { captureWire, WIRE_MODEL_IDS, wireProvider, type WireType } from './__tests__/wire-fixtures'
import { createProviderModel } from './providers'
import { runProviderCall, streamProviderCall } from './transport/provider-call'
import type { ProviderInstanceWithStub } from './types'
import { tokenFiguresOf } from './usage-figures'

// As the SDK hands usage over: a figure the server didn't send already reads as 0 here.
function usage(raw: NonNullable<LanguageModelUsage['raw']> | undefined): LanguageModelUsage {
  return {
    inputTokens: 1200,
    inputTokenDetails: { noCacheTokens: 1200, cacheReadTokens: 0, cacheWriteTokens: 0 },
    outputTokens: 300,
    outputTokenDetails: { textTokens: 300, reasoningTokens: 0 },
    totalTokens: 1500,
    raw,
  }
}

// data-model.md → Entry metadata shape: cache and reasoning figures only when the provider sent them.
describe('tokenFiguresOf', () => {
  it('reads nothing from a call that reported no counts', () => {
    const none = { ...usage(undefined), inputTokens: undefined, outputTokens: undefined }

    expect(tokenFiguresOf(undefined, 'openai-compatible')).toBeUndefined()
    expect(tokenFiguresOf(none, 'openai-compatible')).toBeUndefined()
  })

  it('leaves out the figures an OpenAI-compatible server sent no block for', () => {
    expect(tokenFiguresOf(usage({ prompt_tokens: 1200 }), 'openai-compatible')).toEqual({
      prompt: 1200,
      completion: 300,
    })
  })

  it("records an OpenAI-compatible server's cache read and reasoning, 0 included", () => {
    const sent = usage({
      prompt_tokens_details: { cached_tokens: 0 },
      completion_tokens_details: { reasoning_tokens: 0 },
    })
    const cached = usage({
      prompt_tokens_details: { cached_tokens: 1100 },
      completion_tokens_details: { reasoning_tokens: 120 },
    })

    expect(tokenFiguresOf(sent, 'openai-compatible')).toEqual({
      prompt: 1200,
      completion: 300,
      reasoning: 0,
      cacheRead: 0,
    })
    expect(tokenFiguresOf(cached, 'openai-compatible')).toEqual({
      prompt: 1200,
      completion: 300,
      reasoning: 120,
      cacheRead: 1100,
    })
  })

  it.each(['anthropic', 'stub'] as const)(
    "records %s's cache read and write, and no reasoning when it sends none",
    (providerType) => {
      const raw = {
        input_tokens: 100,
        cache_read_input_tokens: 900,
        cache_creation_input_tokens: 200,
      }

      expect(tokenFiguresOf(usage(raw), providerType)).toEqual({
        prompt: 1200,
        completion: 300,
        cacheRead: 900,
        cacheWrite: 200,
      })
    },
  )

  it.each(['anthropic', 'stub'] as const)(
    "records %s's thinking tokens as reasoning",
    (providerType) => {
      const raw = { input_tokens: 100, output_tokens_details: { thinking_tokens: 40 } }

      expect(tokenFiguresOf(usage(raw), providerType)).toEqual({
        prompt: 1200,
        completion: 300,
        reasoning: 40,
      })
    },
  )

  it('records no Anthropic cache figure that was null on every event', () => {
    const raw = {
      input_tokens: 100,
      cache_read_input_tokens: null,
      cache_creation_input_tokens: null,
    }

    expect(tokenFiguresOf(usage(raw), 'anthropic')).toEqual({ prompt: 1200, completion: 300 })
  })

  it('reads no figure of one shape off another provider', () => {
    const anthropicShaped = usage({ cache_read_input_tokens: 900 })
    const openaiShaped = usage({ prompt_tokens_details: { cached_tokens: 900 } })

    expect(tokenFiguresOf(anthropicShaped, 'openai-compatible')).toEqual({
      prompt: 1200,
      completion: 300,
    })
    expect(tokenFiguresOf(openaiShaped, 'anthropic')).toEqual({ prompt: 1200, completion: 300 })
  })

  it('ignores a figure that is not a finite number', () => {
    const odd = usage({
      prompt_tokens_details: { cached_tokens: null },
      completion_tokens_details: { reasoning_tokens: 'many' },
    })

    expect(tokenFiguresOf(odd, 'openai-compatible')).toEqual({ prompt: 1200, completion: 300 })
  })
})

const ANTHROPIC: ProviderInstanceWithStub = {
  id: 'prov-a',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant',
  favoriteModelIds: [],
}
const LOCAL: ProviderInstanceWithStub = {
  id: 'prov-l',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-local',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}

type SentBody = { stream?: boolean; stream_options?: { include_usage?: boolean } }

// The app's own adapters reach the network through the global fetch (lib/ai/transport/fetch.ts).
function answerWith(answer: (body: SentBody) => Response): SentBody[] {
  const bodies: SentBody[] = []
  vi.stubGlobal('fetch', async (request: Request) => {
    const body = (await request.json()) as SentBody
    bodies.push(body)
    return answer(body)
  })
  return bodies
}

function eventStream(events: readonly { event?: string; data: unknown }[]): Response {
  const body = events
    .map(
      ({ event, data }) =>
        `${event === undefined ? '' : `event: ${event}\n`}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`,
    )
    .join('')
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

const ANTHROPIC_CACHE = { cache_read_input_tokens: 900, cache_creation_input_tokens: 200 }
const ANTHROPIC_THINKING = { output_tokens_details: { thinking_tokens: 12 } }

const anthropicReply = (extras: object = { ...ANTHROPIC_CACHE, ...ANTHROPIC_THINKING }): Response =>
  Response.json({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-4-5',
    content: [{ type: 'text', text: 'The bell rang.' }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 20, ...extras },
  })

// Cache figures come on message_start alone here, so they must survive a message_delta that
// carries only the output and thinking counts, or nulls in their place.
const anthropicStream = (deltaUsage: object = {}): Response =>
  eventStream([
    {
      event: 'message_start',
      data: {
        type: 'message_start',
        message: {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'claude-sonnet-4-5',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 100, output_tokens: 1, ...ANTHROPIC_CACHE },
        },
      },
    },
    {
      event: 'content_block_start',
      data: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    },
    {
      event: 'content_block_delta',
      data: {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'The bell rang.' },
      },
    },
    { event: 'content_block_stop', data: { type: 'content_block_stop', index: 0 } },
    {
      event: 'message_delta',
      data: {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: { output_tokens: 20, ...ANTHROPIC_THINKING, ...deltaUsage },
      },
    },
    { event: 'message_stop', data: { type: 'message_stop' } },
  ])

const OPENAI_COUNTS = { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 }
const OPENAI_USAGE = {
  ...OPENAI_COUNTS,
  prompt_tokens_details: { cached_tokens: 1100 },
  completion_tokens_details: { reasoning_tokens: 120 },
}
const CHUNK = {
  id: 'chatcmpl-1',
  object: 'chat.completion.chunk',
  created: 0,
  model: 'local-model',
}

const openaiReply = (usageBlock: object = OPENAI_USAGE): Response =>
  Response.json({
    id: 'chatcmpl-1',
    object: 'chat.completion',
    created: 0,
    model: 'local-model',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: 'The bell rang.' },
        finish_reason: 'stop',
      },
    ],
    usage: usageBlock,
  })

// As a server does: the usage chunk only when the request asked for it.
const openaiStream = (body: SentBody): Response =>
  eventStream([
    {
      data: {
        ...CHUNK,
        choices: [
          {
            index: 0,
            delta: { role: 'assistant', content: 'The bell rang.' },
            finish_reason: null,
          },
        ],
      },
    },
    { data: { ...CHUNK, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] } },
    ...(body.stream_options?.include_usage === true
      ? [{ data: { ...CHUNK, choices: [], usage: OPENAI_USAGE } }]
      : []),
    { data: '[DONE]' },
  ])

const ANTHROPIC_FIGURES = {
  prompt: 1200,
  completion: 20,
  reasoning: 12,
  cacheRead: 900,
  cacheWrite: 200,
}
const OPENAI_FIGURES = { prompt: 1200, completion: 300, reasoning: 120, cacheRead: 1100 }

describe('tokenFiguresOf through the real adapters', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("reads Anthropic's reasoning and cache figures off a reply", async () => {
    answerWith(() => anthropicReply())

    const reply = await runProviderCall({
      model: createProviderModel(ANTHROPIC, 'claude-sonnet-4-5', { settings: {} }),
      prompt: 'Ring the bell.',
    })

    expect(tokenFiguresOf(reply.usage, 'anthropic')).toEqual(ANTHROPIC_FIGURES)
  })

  it("reads Anthropic's reasoning and cache figures off a stream, cache from its message_start", async () => {
    answerWith(anthropicStream)

    const stream = streamProviderCall({
      model: createProviderModel(ANTHROPIC, 'claude-sonnet-4-5', { settings: {} }),
      prompt: 'Ring the bell.',
    })
    await stream.consumeStream()

    expect(tokenFiguresOf(await stream.usage, 'anthropic')).toEqual(ANTHROPIC_FIGURES)
  })

  it("keeps an Anthropic stream's message_start cache figures over a message_delta's nulls", async () => {
    answerWith(() =>
      anthropicStream({ cache_read_input_tokens: null, cache_creation_input_tokens: null }),
    )

    const stream = streamProviderCall({
      model: createProviderModel(ANTHROPIC, 'claude-sonnet-4-5', { settings: {} }),
      prompt: 'Ring the bell.',
    })
    await stream.consumeStream()
    const usage = await stream.usage

    expect(usage.raw).toMatchObject({ cache_read_input_tokens: null })
    expect(tokenFiguresOf(usage, 'anthropic')).toEqual(ANTHROPIC_FIGURES)
  })

  it("reads an OpenAI-compatible server's reasoning and cache figures off a reply", async () => {
    answerWith(() => openaiReply())

    const reply = await runProviderCall({
      model: createProviderModel(LOCAL, 'local-model', { settings: {} }),
      prompt: 'Ring the bell.',
    })

    expect(tokenFiguresOf(reply.usage, 'openai-compatible')).toEqual(OPENAI_FIGURES)
  })

  it("reads an OpenAI-compatible server's reasoning and cache figures off a stream it asked usage of", async () => {
    const bodies = answerWith(openaiStream)

    const stream = streamProviderCall({
      model: createProviderModel(LOCAL, 'local-model', { settings: {} }),
      prompt: 'Ring the bell.',
    })
    await stream.consumeStream()

    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({ stream: true, stream_options: { include_usage: true } })
    expect(tokenFiguresOf(await stream.usage, 'openai-compatible')).toEqual(OPENAI_FIGURES)
  })

  // The SDK's usage reads a figure the server didn't send as 0; only the raw block can tell.
  it.each([
    [
      'anthropic',
      ANTHROPIC,
      'claude-sonnet-4-5',
      () => anthropicReply({}),
      { prompt: 100, completion: 20 },
    ],
    [
      'openai-compatible',
      LOCAL,
      'local-model',
      () => openaiReply(OPENAI_COUNTS),
      { prompt: 1200, completion: 300 },
    ],
  ] as const)(
    'leaves out the cache figures the %s server sent none of, though the SDK reads them as 0',
    async (type, provider, modelId, answer, figures) => {
      answerWith(answer)

      const reply = await runProviderCall({
        model: createProviderModel(provider, modelId, { settings: {} }),
        prompt: 'Ring the bell.',
      })

      expect(reply.usage.inputTokenDetails.cacheReadTokens).toBe(0)
      expect(tokenFiguresOf(reply.usage, type)).toEqual(figures)
    },
  )

  it.each([
    ['anthropic', ANTHROPIC, 'claude-sonnet-4-5', () => anthropicReply()],
    ['openai-compatible', LOCAL, 'local-model', () => openaiReply()],
  ] as const)(
    "reads a one-step %s reply's usage as that step's",
    async (_type, provider, modelId, answer) => {
      answerWith(answer)

      const reply = await runProviderCall({
        model: createProviderModel(provider, modelId, { settings: {} }),
        prompt: 'Ring the bell.',
      })

      expect(reply.steps).toHaveLength(1)
      expect(reply.usage).toEqual(reply.finalStep.usage)
    },
  )
})

const COUNTS = { prompt: 1200, completion: 300 }

// data-model.md → Entry metadata shape, on OpenAI, Google, OpenRouter, NanoGPT and NVIDIA NIM.
describe('tokenFiguresOf · the other types', () => {
  it.each(['nanogpt', 'nvidia-nim', 'openrouter'] as const)(
    "records %s's Chat Completions cache read and reasoning, 0 included",
    (type) => {
      const sent = usage({
        prompt_tokens_details: { cached_tokens: 0 },
        completion_tokens_details: { reasoning_tokens: 0 },
      })
      const cached = usage({
        prompt_tokens_details: { cached_tokens: 1100 },
        completion_tokens_details: { reasoning_tokens: 120 },
      })

      expect(tokenFiguresOf(sent, type)).toEqual({ ...COUNTS, reasoning: 0, cacheRead: 0 })
      expect(tokenFiguresOf(cached, type)).toEqual({ ...COUNTS, reasoning: 120, cacheRead: 1100 })
    },
  )

  it("records OpenRouter's cache write, and no other Chat Completions type's", () => {
    const raw = usage({ prompt_tokens_details: { cached_tokens: 1000, cache_write_tokens: 100 } })

    expect(tokenFiguresOf(raw, 'openrouter')).toEqual({
      ...COUNTS,
      cacheRead: 1000,
      cacheWrite: 100,
    })
    expect(tokenFiguresOf(raw, 'nanogpt')).toEqual({ ...COUNTS, cacheRead: 1000 })
    expect(tokenFiguresOf(raw, 'nvidia-nim')).toEqual({ ...COUNTS, cacheRead: 1000 })
  })

  it("records OpenAI's Responses reasoning and cache read", () => {
    const raw = usage({
      input_tokens: 1200,
      input_tokens_details: { cached_tokens: 1100 },
      output_tokens: 300,
      output_tokens_details: { reasoning_tokens: 120 },
    })

    expect(tokenFiguresOf(raw, 'openai')).toEqual({ ...COUNTS, reasoning: 120, cacheRead: 1100 })
  })

  it("records Google's thoughts as reasoning and its cached content as a cache read", () => {
    const raw = usage({
      promptTokenCount: 1200,
      candidatesTokenCount: 180,
      thoughtsTokenCount: 120,
      cachedContentTokenCount: 1100,
    })

    expect(tokenFiguresOf(raw, 'google')).toEqual({ ...COUNTS, reasoning: 120, cacheRead: 1100 })
  })

  it.each([
    ['nanogpt', { prompt_tokens: 1200 }],
    ['nvidia-nim', { prompt_tokens: 1200 }],
    ['openrouter', { prompt_tokens: 1200 }],
    ['openai', { input_tokens: 1200, output_tokens: 300 }],
    ['google', { promptTokenCount: 1200, candidatesTokenCount: 300 }],
  ] as const)('leaves out the figures %s sent no block for', (type, raw) => {
    expect(tokenFiguresOf(usage(raw), type)).toEqual(COUNTS)
  })

  it('reads no figure of one wire off another', () => {
    const chatShaped = usage({
      prompt_tokens_details: { cached_tokens: 900 },
      completion_tokens_details: { reasoning_tokens: 9 },
    })
    const responsesShaped = usage({
      input_tokens_details: { cached_tokens: 900 },
      output_tokens_details: { reasoning_tokens: 9 },
    })
    const geminiShaped = usage({ cachedContentTokenCount: 900, thoughtsTokenCount: 9 })

    expect(tokenFiguresOf(chatShaped, 'openai')).toEqual(COUNTS)
    expect(tokenFiguresOf(chatShaped, 'google')).toEqual(COUNTS)
    expect(tokenFiguresOf(responsesShaped, 'openrouter')).toEqual(COUNTS)
    expect(tokenFiguresOf(responsesShaped, 'google')).toEqual(COUNTS)
    expect(tokenFiguresOf(geminiShaped, 'nanogpt')).toEqual(COUNTS)
    expect(tokenFiguresOf(geminiShaped, 'openai')).toEqual(COUNTS)
  })

  // OpenRouter's adapter reports zeros for a reply with no usage block; only the raw block tells.
  it('reads an OpenRouter usage with no raw block as no figures, and only on OpenRouter', () => {
    expect(tokenFiguresOf(usage(undefined), 'openrouter')).toBeUndefined()
    expect(tokenFiguresOf(usage(undefined), 'nanogpt')).toEqual(COUNTS)
  })
})

// The fixture's reply for the wire, its usage block swapped for `block`.
function answeringWithUsage(
  type: WireType,
  usageKey: 'usage' | 'usageMetadata',
  block: Record<string, unknown>,
): typeof fetch {
  const wire = captureWire(type)
  return async (input, init) => {
    const reply = (await (await wire.fetch(input, init)).json()) as Record<string, unknown>
    return Response.json({ ...reply, [usageKey]: block })
  }
}

const runOn = (type: WireType, wireFetch: typeof fetch) =>
  runProviderCall({
    model: createProviderModel(wireProvider(type), WIRE_MODEL_IDS[type], {
      settings: {},
      fetch: wireFetch,
    }),
    prompt: 'Ring the bell.',
  })

describe('tokenFiguresOf through the other adapters', () => {
  it.each([
    [
      'openai',
      'usage',
      {
        input_tokens: 1200,
        input_tokens_details: { cached_tokens: 1100 },
        output_tokens: 300,
        output_tokens_details: { reasoning_tokens: 120 },
        total_tokens: 1500,
      },
      { ...COUNTS, reasoning: 120, cacheRead: 1100 },
    ],
    [
      'google',
      'usageMetadata',
      {
        promptTokenCount: 1200,
        candidatesTokenCount: 180,
        thoughtsTokenCount: 120,
        cachedContentTokenCount: 1100,
        totalTokenCount: 1500,
      },
      { ...COUNTS, reasoning: 120, cacheRead: 1100 },
    ],
    [
      'openrouter',
      'usage',
      {
        ...OPENAI_COUNTS,
        prompt_tokens_details: { cached_tokens: 1000, cache_write_tokens: 100 },
        completion_tokens_details: { reasoning_tokens: 120 },
      },
      { ...COUNTS, reasoning: 120, cacheRead: 1000, cacheWrite: 100 },
    ],
    ['nanogpt', 'usage', OPENAI_USAGE, OPENAI_FIGURES],
    ['nvidia-nim', 'usage', OPENAI_USAGE, OPENAI_FIGURES],
  ] as const)(
    "reads %s's figures off its adapter's raw usage",
    async (type, key, block, figures) => {
      const reply = await runOn(type, answeringWithUsage(type, key, block))

      expect(tokenFiguresOf(reply.usage, type)).toEqual(figures)
    },
  )

  it('gives no figures for an OpenRouter reply with no usage block, where its adapter reads zeros', async () => {
    const reply = await runOn('openrouter', captureWire('openrouter', { noUsage: true }).fetch)

    expect(reply.usage.inputTokens).toBe(0)
    expect(tokenFiguresOf(reply.usage, 'openrouter')).toBeUndefined()
  })

  it.each(['nanogpt', 'nvidia-nim'] as const)(
    'gives no figures for a %s reply with no usage block',
    async (type) => {
      const reply = await runOn(type, captureWire(type, { noUsage: true }).fetch)

      expect(tokenFiguresOf(reply.usage, type)).toBeUndefined()
    },
  )
})
