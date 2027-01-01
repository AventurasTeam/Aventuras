import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { ModelMessage } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { z } from 'zod'

import { logger, type Logger } from '@/lib/diagnostics'

import type { ModelProfile, ModelSettings } from '../db'
import {
  captureWire,
  WIRE_MODEL_IDS,
  WIRE_TYPES,
  wireProvider,
  type CapturedRequest,
  type WireReplyOptions,
  type WireType,
} from './__tests__/wire-fixtures'
import type { PromptHalves } from './generate'
import { getModel } from './model'
import { createProviderModel } from './providers'
import type { ResolveModelConfig } from './resolve-model'
import {
  generateToolStep,
  TOOL_STEP_MAX_OUTPUT_DEFAULT,
  type ToolStep,
  type ToolStepCall,
  type ToolStepRequest,
  type ToolStepResult,
  type ToolStepTool,
} from './tool-step'
import { __resetTruncationCheck } from './truncation-check'

// The real adapters over a capturing fetch, as request-shape.test.ts does; the real resolver, so a
// profile's maxOutput and timeout reach the step the way a configured lore-mgmt profile's would.
vi.mock('./model', () => ({ getModel: vi.fn() }))

type ProviderType = 'anthropic' | 'openai-compatible'
type Body = Record<string, unknown> & { messages: Record<string, unknown>[] }
type Answer = (signal: AbortSignal | undefined) => Response | Promise<Response>

let bodies: Body[] = []
// One answer per request a test expects; a request with none queued fails like a dead server.
let answers: Answer[] = []

const capture: typeof fetch = async (_input, init) => {
  bodies.push(JSON.parse(String(init?.body)) as Body)
  const answer = answers.shift()
  if (answer === undefined) throw new Error('no answer queued for this request')
  return answer(init?.signal ?? undefined)
}

const MODELS = {
  anthropic: () => createAnthropic({ apiKey: 'test-key', fetch: capture })('claude-sonnet-4-5'),
  'openai-compatible': () =>
    createOpenAICompatible({
      name: 'local',
      baseURL: 'http://127.0.0.1:9/v1',
      apiKey: 'test-key',
      fetch: capture,
    })('local-model'),
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

type WireCall = { id: string; name: string; arguments: string }

function openaiReply(
  opts: {
    content?: string
    reasoning?: string
    calls?: WireCall[]
    finish?: string
    usage?: { prompt_tokens: number; completion_tokens: number }
  } = {},
): Answer {
  return () =>
    json({
      id: 'chatcmpl-test',
      object: 'chat.completion',
      created: 0,
      model: 'local-model',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: opts.content ?? '',
            ...(opts.reasoning !== undefined ? { reasoning_content: opts.reasoning } : {}),
            ...(opts.calls !== undefined
              ? {
                  tool_calls: opts.calls.map((call) => ({
                    id: call.id,
                    type: 'function',
                    function: { name: call.name, arguments: call.arguments },
                  })),
                }
              : {}),
          },
          finish_reason: opts.finish ?? (opts.calls !== undefined ? 'tool_calls' : 'stop'),
        },
      ],
      ...(opts.usage !== undefined
        ? {
            usage: {
              ...opts.usage,
              total_tokens: opts.usage.prompt_tokens + opts.usage.completion_tokens,
            },
          }
        : {}),
    })
}

function anthropicReply(
  content: unknown[],
  stopReason: string,
  usage = { input_tokens: 10, output_tokens: 5 },
): Answer {
  return () =>
    json({
      type: 'message',
      id: 'msg_test',
      role: 'assistant',
      model: 'claude-sonnet-4-5',
      content,
      stop_reason: stopReason,
      stop_sequence: null,
      usage,
    })
}

// retry-after 0: a retrying call retries at once, so a missed short-circuit shows as a second body.
function rejection(status: number, body: unknown): Answer {
  return () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'retry-after': '0' },
    })
}

// Answers only when aborted, as a stalled server does.
const hang: Answer = (signal) =>
  new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), {
      once: true,
    })
  })

const after =
  (ms: number, answer: Answer): Answer =>
  (signal) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(answer(signal)), ms)
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          reject(new DOMException('aborted', 'AbortError'))
        },
        { once: true },
      )
    })

const LORE_PROFILE: ModelProfile = {
  id: 'prof-lore',
  kind: 'agent',
  name: 'Lore',
  modelRef: { providerId: 'prov', modelId: 'm' },
}

function useProvider(
  type: ProviderType,
  opts: { profile?: Partial<ModelProfile>; window?: number; override?: true | ModelSettings } = {},
): ResolveModelConfig {
  vi.mocked(getModel).mockReturnValue(MODELS[type]())
  return {
    providers: [
      {
        id: 'prov',
        type,
        displayName: 'P',
        apiKey: 'test-key',
        favoriteModelIds: [],
        ...(opts.window !== undefined ? { contextWindowOverrides: { m: opts.window } } : {}),
      },
    ],
    // The classifier's profile has a timeout of its own, which the step must not read.
    profiles: [
      { ...LORE_PROFILE, ...opts.profile },
      { ...LORE_PROFILE, id: 'prof-cls', name: 'Classifier', timeout: 5 },
    ],
    assignments: { 'lore-mgmt': 'prof-lore', classifier: 'prof-cls' },
    ...(opts.override !== undefined
      ? {
          storyModels: {
            'lore-mgmt': {
              providerId: 'prov',
              modelId: 'm',
              ...(opts.override === true ? {} : opts.override),
            },
          },
        }
      : {}),
  }
}

// Through the registry and its capturing fetch, as the app builds a model: the profile's settings,
// custom JSON included, reach the body.
function useRegistryProvider(
  type: WireType,
  params: ModelSettings = {},
  reply?: WireReplyOptions,
  modelId: string = WIRE_MODEL_IDS[type],
): { config: ResolveModelConfig; requests: CapturedRequest[] } {
  const provider = wireProvider(type)
  const wire = captureWire(type, reply)
  vi.mocked(getModel).mockImplementation((_providerId, modelId, options) =>
    createProviderModel(provider, modelId, { ...options, fetch: wire.fetch }),
  )
  return {
    config: {
      providers: [provider],
      profiles: [
        {
          ...LORE_PROFILE,
          modelRef: { providerId: provider.id, modelId },
          ...params,
        },
      ],
      assignments: { 'lore-mgmt': LORE_PROFILE.id },
    },
    requests: wire.requests,
  }
}

const HALVES: PromptHalves = {
  system: '# Chapter\nThe drowned city, chapter two.',
  user: '# Task\nRecord who learned what.',
}
const TOOLS: Record<string, ToolStepTool> = {
  lookup: { description: 'Find a row by name.', inputSchema: z.object({ query: z.string() }) },
  finish: { description: 'End the task.', inputSchema: z.object({}) },
}
// A step already answered: the call and the result the caller sent back.
const EARLIER: ModelMessage[] = [
  {
    role: 'assistant',
    content: [
      { type: 'tool-call', toolCallId: 'call_0', toolName: 'lookup', input: { query: 'bell' } },
    ],
  },
  {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: 'call_0',
        toolName: 'lookup',
        output: { type: 'text', value: 'ent_bell: the tower bell' },
      },
    ],
  },
]

// What joins two tasks of one conversation (memory/chapter-close.md → Conversations): the first
// task's step and its closing text, then the next task's user half.
const CLOSING_TEXT = 'The lore is up to date.'
const NEXT_TASK = '# Your task: identity\nKeep each character true to this chapter.'
const CARRIED: ModelMessage[] = [
  ...EARLIER,
  { role: 'assistant', content: [{ type: 'text', text: CLOSING_TEXT }] },
  { role: 'user', content: NEXT_TASK },
]

function step(
  config: ResolveModelConfig,
  over: Partial<ToolStepRequest> = {},
  opts: { signal?: AbortSignal; actionId?: string; cacheSystemPrefix?: boolean } = {},
): Promise<ToolStepResult> {
  return generateToolStep(
    'lore-mgmt',
    { prompt: HALVES, messages: EARLIER, tools: TOOLS, firstCall: true, ...over },
    config,
    opts.signal ?? new AbortController().signal,
    {
      actionId: opts.actionId ?? null,
      ...(opts.cacheSystemPrefix !== undefined
        ? { cacheSystemPrefix: opts.cacheSystemPrefix }
        : {}),
    },
  )
}

function okStep(result: ToolStepResult): ToolStep {
  if (result.status !== 'ok') throw new Error(`expected an ok step, got ${JSON.stringify(result)}`)
  return result.step
}

let warn: MockInstance<Logger['warn']>

beforeEach(() => {
  bodies = []
  answers = []
  __resetTruncationCheck()
  warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  vi.useRealTimers()
})

const warnings = (kind: string) => warn.mock.calls.filter(([logged]) => logged === kind)

const LOOKUP_DOOR: WireCall = { id: 'call_1', name: 'lookup', arguments: '{"query":"the door"}' }

// architecture.md → System and user halves: the pair first, the steps after it.
describe('generateToolStep: one request', () => {
  it('sends openai-compatible the pair, the conversation and the tools, once', async () => {
    answers = [openaiReply({ calls: [LOOKUP_DOOR] })]

    okStep(await step(useProvider('openai-compatible')))

    expect(bodies).toHaveLength(1)
    expect(bodies[0]!.messages).toEqual([
      { role: 'system', content: HALVES.system },
      { role: 'user', content: HALVES.user },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_0',
            type: 'function',
            function: { name: 'lookup', arguments: '{"query":"bell"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call_0', content: 'ent_bell: the tower bell' },
    ])
    const wireTools = bodies[0]!.tools as { function: { name: string } }[]
    expect(wireTools.map((t) => t.function.name)).toEqual(['lookup', 'finish'])
    expect(wireTools[0]).toEqual({
      type: 'function',
      function: {
        name: 'lookup',
        description: 'Find a row by name.',
        parameters: {
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
          additionalProperties: false,
        },
      },
    })
  })

  it('sends openai-compatible an earlier task, then the next one, in order after the pair', async () => {
    answers = [openaiReply({ content: 'Done.' })]

    okStep(await step(useProvider('openai-compatible'), { messages: CARRIED, firstCall: false }))

    expect(bodies[0]!.messages).toEqual([
      { role: 'system', content: HALVES.system },
      { role: 'user', content: HALVES.user },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_0',
            type: 'function',
            function: { name: 'lookup', arguments: '{"query":"bell"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call_0', content: 'ent_bell: the tower bell' },
      { role: 'assistant', content: CLOSING_TEXT },
      { role: 'user', content: NEXT_TASK },
    ])
  })

  // With every call invalid the SDK answers them all itself, so only its one-step default stops it.
  it('sends once when every call in the reply is invalid', async () => {
    answers = [
      openaiReply({
        calls: [
          { id: 'call_1', name: 'lookup', arguments: '{"query": "the do' },
          { id: 'call_2', name: 'teleport', arguments: '{}' },
        ],
      }),
      openaiReply({ content: 'Done.' }),
    ]

    const result = okStep(await step(useProvider('openai-compatible')))

    expect(bodies).toHaveLength(1)
    expect(result.calls).toEqual([])
    expect(result.invalidCalls.map((call) => call.toolCallId)).toEqual(['call_1', 'call_2'])
  })

  it('sends anthropic the system half, then the user half and the conversation, and the tools', async () => {
    answers = [
      anthropicReply(
        [{ type: 'tool_use', id: 'toolu_1', name: 'lookup', input: { query: 'the door' } }],
        'tool_use',
      ),
    ]

    okStep(await step(useProvider('anthropic')))

    expect(bodies).toHaveLength(1)
    expect(bodies[0]!.system).toEqual([{ type: 'text', text: HALVES.system }])
    expect(bodies[0]!.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: HALVES.user }] },
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'call_0', name: 'lookup', input: { query: 'bell' } }],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'call_0', content: 'ent_bell: the tower bell' },
        ],
      },
    ])
    expect((bodies[0]!.tools as { name: string }[]).map((t) => t.name)).toEqual([
      'lookup',
      'finish',
    ])
  })

  it('sends anthropic an earlier task, then the next one, in order after the pair', async () => {
    answers = [anthropicReply([{ type: 'text', text: 'Done.' }], 'end_turn')]

    okStep(await step(useProvider('anthropic'), { messages: CARRIED, firstCall: false }))

    expect(bodies[0]!.system).toEqual([{ type: 'text', text: HALVES.system }])
    expect(bodies[0]!.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: HALVES.user }] },
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'call_0', name: 'lookup', input: { query: 'bell' } }],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'call_0', content: 'ent_bell: the tower bell' },
        ],
      },
      { role: 'assistant', content: [{ type: 'text', text: CLOSING_TEXT }] },
      { role: 'user', content: [{ type: 'text', text: NEXT_TASK }] },
    ])
  })

  it.each(['anthropic', 'openai-compatible'] as const)(
    'sends %s no system message for a blank system half',
    async (type) => {
      answers = [
        type === 'anthropic'
          ? anthropicReply([{ type: 'text', text: 'Done.' }], 'end_turn')
          : openaiReply({ content: 'Done.' }),
      ]

      okStep(await step(useProvider(type), { prompt: { system: '  ', user: HALVES.user } }))

      expect(bodies[0]).not.toHaveProperty('system')
      expect(bodies[0]!.messages.map((m) => m.role)).not.toContain('system')
    },
  )

  it('takes no tool that carries an execute', () => {
    const runsItself: ToolStepTool = {
      description: 'Runs itself.',
      inputSchema: z.object({}),
      // @ts-expect-error the caller runs each call; the SDK would run an execute in parallel
      execute: async () => 'done',
    }
    expect(runsItself.description).toBe('Runs itself.')
  })

  // The adapters send a schema's root as it is, and a provider takes only an object as tool input.
  it('takes only an object schema', () => {
    const notObjects: ToolStepTool[] = [
      // @ts-expect-error a string root
      { description: 'A name.', inputSchema: z.string() },
      {
        description: 'A row by kind.',
        // @ts-expect-error a union root
        inputSchema: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('entity'), id: z.string() }),
          z.object({ kind: z.literal('lore'), id: z.string() }),
        ]),
      },
      {
        description: 'Find a row by name.',
        // @ts-expect-error a transform on the schema, whose output the SDK replays as the input
        inputSchema: z.object({ query: z.string() }).transform(({ query }) => query.trim()),
      },
    ]
    expect(notObjects).toHaveLength(3)
  })
})

// memory/chapter-close.md → Conversations: the reply's calls go back unrun, in the model's order.
describe('generateToolStep: the calls', () => {
  it('returns valid calls in the order the reply gave them', async () => {
    answers = [
      openaiReply({
        reasoning: 'Look first, then finish.',
        calls: [
          LOOKUP_DOOR,
          { id: 'call_2', name: 'finish', arguments: '{}' },
          { id: 'call_3', name: 'lookup', arguments: '{"query":"the bell"}' },
        ],
      }),
    ]

    const result = okStep(await step(useProvider('openai-compatible')))

    expect(result.calls).toEqual([
      { toolCallId: 'call_1', toolName: 'lookup', input: { query: 'the door' } },
      { toolCallId: 'call_2', toolName: 'finish', input: {} },
      { toolCallId: 'call_3', toolName: 'lookup', input: { query: 'the bell' } },
    ])
    expect(result.invalidCalls).toEqual([])
    expect(result.finishReason).toBe('tool-calls')
    // Reasoning stays in the response messages, so the next step sends it back.
    expect(result.responseMessages[0]).toMatchObject({
      role: 'assistant',
      content: [{ type: 'reasoning', text: 'Look first, then finish.' }, {}, {}, {}],
    })
  })

  it('returns anthropic tool_use blocks as calls in their order', async () => {
    answers = [
      anthropicReply(
        [
          { type: 'text', text: 'Checking two rows.' },
          { type: 'tool_use', id: 'toolu_1', name: 'lookup', input: { query: 'the door' } },
          { type: 'tool_use', id: 'toolu_2', name: 'finish', input: {} },
        ],
        'tool_use',
      ),
    ]

    const result = okStep(await step(useProvider('anthropic')))

    expect(result.calls).toEqual([
      { toolCallId: 'toolu_1', toolName: 'lookup', input: { query: 'the door' } },
      { toolCallId: 'toolu_2', toolName: 'finish', input: {} },
    ])
    expect(result.text).toBe('Checking two rows.')
    expect(result.usage).toMatchObject({ inputTokens: 10, outputTokens: 5, totalTokens: 15 })
  })

  // The SDK marks both invalid and answers each itself (ai generate-text.ts, the tool-error parts).
  it('puts a malformed call and an unknown tool in invalidCalls, each answered, the valid one not', async () => {
    answers = [
      openaiReply({
        calls: [
          LOOKUP_DOOR,
          { id: 'call_2', name: 'lookup', arguments: '{"query": "the do' },
          { id: 'call_3', name: 'teleport', arguments: '{}' },
        ],
      }),
    ]

    const result = okStep(await step(useProvider('openai-compatible')))

    expect(result.calls).toEqual([
      { toolCallId: 'call_1', toolName: 'lookup', input: { query: 'the door' } },
    ])
    expect(result.invalidCalls).toEqual([
      {
        toolCallId: 'call_2',
        toolName: 'lookup',
        detail: expect.stringMatching(
          /^Invalid input for tool lookup: AI_JSONParseError: JSON parsing failed/,
        ),
      },
      {
        toolCallId: 'call_3',
        toolName: 'teleport',
        detail: expect.stringMatching(/^Model tried to call unavailable tool 'teleport'/),
      },
    ])
    const answered = result.responseMessages.flatMap((message) =>
      message.role === 'tool'
        ? message.content.flatMap((part) => (part.type === 'tool-result' ? [part.toolCallId] : []))
        : [],
    )
    expect(answered).toEqual(['call_2', 'call_3'])
  })

  it('reads an anthropic call whose input breaks the schema as invalid', async () => {
    answers = [
      anthropicReply(
        [
          { type: 'tool_use', id: 'toolu_1', name: 'lookup', input: { name: 'the door' } },
          { type: 'tool_use', id: 'toolu_2', name: 'finish', input: {} },
        ],
        'tool_use',
      ),
    ]

    const result = okStep(await step(useProvider('anthropic')))

    expect(result.calls).toEqual([{ toolCallId: 'toolu_2', toolName: 'finish', input: {} }])
    expect(result.invalidCalls).toEqual([
      {
        toolCallId: 'toolu_1',
        toolName: 'lookup',
        detail: expect.stringMatching(
          /^Invalid input for tool lookup: AI_TypeValidationError: Type validation failed/,
        ),
      },
    ])
  })
})

const DOOR_CALL = { name: 'lookup', input: { query: 'the door' } }
const DOOR_ANSWER = 'ent_door: the iron door'

// A caller's answer to one call, sent after the step's own messages as a close's task sends it.
function answerTo(call: ToolStepCall, value: string): ModelMessage {
  return {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        output: { type: 'text', value },
      },
    ],
  }
}

// A task's first two steps: the first reply holds one call, the second step replays it.
async function twoSteps(
  config: ResolveModelConfig,
  requests: CapturedRequest[],
): Promise<{ call: ToolStepCall; requests: CapturedRequest[] }> {
  const first = okStep(await step(config, { messages: [] }))
  expect(first.calls).toHaveLength(1)
  const call = first.calls[0]!
  okStep(
    await step(config, {
      messages: [...first.responseMessages, answerTo(call, DOOR_ANSWER)],
      firstCall: false,
    }),
  )
  expect(requests).toHaveLength(2)
  return { call, requests }
}

describe('generateToolStep: on each type', () => {
  it.each(WIRE_TYPES)('returns the call a %s reply holds', async (type) => {
    const { config } = useRegistryProvider(type, {}, { toolCall: DOOR_CALL })

    const result = okStep(await step(config, { messages: [] }))

    expect(result.finishReason).toBe('tool-calls')
    expect(result.calls.map(({ toolName, input }) => ({ toolName, input }))).toEqual([
      { toolName: 'lookup', input: { query: 'the door' } },
    ])
  })
})

describe('generateToolStep: a missing model whose id names thinking', () => {
  it('gives its failure no reasoning hint when reasoning is carried', async () => {
    const modelId = 'Qwen3-30B-A3B-Thinking-2507'
    const { config } = useRegistryProvider(
      'openai-compatible',
      { customJson: { reasoning_effort: 'high' } },
      {
        reject: {
          status: 400,
          body: {
            error: { message: `model '${modelId}' not found`, type: 'invalid_request_error' },
          },
        },
      },
      modelId,
    )

    const result = await step(config, { messages: [] })

    expect(result).toMatchObject({ status: 'failed', error: { tier: 'provider' } })
    expect(result).not.toHaveProperty('error.possibleCapabilityMismatch')
  })
})

// tech-stack.md → Vercel AI SDK: under store: false a replay sends every item inline.
describe('generateToolStep: OpenAI', () => {
  it('sends the tools as Responses function tools, with store false', async () => {
    const { config, requests } = useRegistryProvider('openai', {}, { toolCall: DOOR_CALL })

    okStep(await step(config, { messages: [] }))

    const body = requests[0]!.body!
    expect(requests[0]!.url).toMatch(/\/responses$/)
    expect(body.model).toBe('gpt-5')
    expect(body.store).toBe(false)
    expect(body.include).toEqual(['reasoning.encrypted_content'])
    expect(body.tools).toEqual([
      expect.objectContaining({
        type: 'function',
        name: 'lookup',
        description: 'Find a row by name.',
        parameters: expect.objectContaining({
          type: 'object',
          properties: { query: { type: 'string' } },
        }),
      }),
      expect.objectContaining({ type: 'function', name: 'finish', description: 'End the task.' }),
    ])
  })

  it('replays the first step inline: its reasoning item, the call and the answer', async () => {
    const provider = useRegistryProvider('openai', {}, { toolCall: DOOR_CALL })
    const { call, requests } = await twoSteps(provider.config, provider.requests)

    const replay = requests[1]!.body!
    expect(call.toolCallId).toBe('call-lookup')
    // The fixture's reasoning item for a call named `lookup` (wire-fixtures.ts → toolCallBody).
    expect((replay.input as unknown[]).slice(-3)).toEqual([
      {
        type: 'reasoning',
        id: 'rs-lookup',
        encrypted_content: 'enc-lookup',
        summary: [{ type: 'summary_text', text: 'Calls lookup.' }],
      },
      {
        type: 'function_call',
        call_id: 'call-lookup',
        name: 'lookup',
        arguments: '{"query":"the door"}',
      },
      { type: 'function_call_output', call_id: 'call-lookup', output: DOOR_ANSWER },
    ])
    expect(replay.store).toBe(false)
    expect(replay).not.toHaveProperty('previous_response_id')
    expect(JSON.stringify(replay)).not.toContain('item_reference')
  })

  // The adapter sends a reasoning model's system half as the input's `developer` message.
  it('sends an earlier task, then the next one, in order after the pair', async () => {
    const { config, requests } = useRegistryProvider('openai')

    okStep(await step(config, { messages: CARRIED, firstCall: false }))

    expect(requests[0]!.body!.input).toEqual([
      { role: 'developer', content: HALVES.system },
      { role: 'user', content: [{ type: 'input_text', text: HALVES.user }] },
      {
        type: 'function_call',
        call_id: 'call_0',
        name: 'lookup',
        arguments: '{"query":"bell"}',
      },
      { type: 'function_call_output', call_id: 'call_0', output: 'ent_bell: the tower bell' },
      { role: 'assistant', content: CLOSING_TEXT },
      { role: 'user', content: [{ type: 'input_text', text: NEXT_TASK }] },
    ])
    expect(requests[0]!.body).not.toHaveProperty('instructions')
  })
})

describe('generateToolStep: Google', () => {
  it('sends the tools as function declarations', async () => {
    const { config, requests } = useRegistryProvider('google', {}, { toolCall: DOOR_CALL })

    okStep(await step(config, { messages: [] }))

    expect(requests[0]!.url).toMatch(/\/models\/gemini-2\.5-flash:generateContent$/)
    expect(requests[0]!.body!.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: 'lookup',
            description: 'Find a row by name.',
            parametersJsonSchema: expect.objectContaining({
              type: 'object',
              properties: { query: { type: 'string' } },
            }),
          },
          {
            name: 'finish',
            description: 'End the task.',
            parametersJsonSchema: expect.objectContaining({ type: 'object' }),
          },
        ],
      },
    ])
  })

  it('replays the first step as functionCall and functionResponse parts, its signature kept', async () => {
    const provider = useRegistryProvider('google', {}, { toolCall: DOOR_CALL })
    const { call, requests } = await twoSteps(provider.config, provider.requests)

    // `sig-lookup` is the fixture's signature for a call named `lookup`.
    expect((requests[1]!.body!.contents as unknown[]).slice(-2)).toEqual([
      {
        role: 'model',
        parts: [
          {
            functionCall: { id: call.toolCallId, name: 'lookup', args: { query: 'the door' } },
            thoughtSignature: 'sig-lookup',
          },
        ],
      },
      {
        role: 'user',
        parts: [
          {
            functionResponse: {
              id: call.toolCallId,
              name: 'lookup',
              response: { name: 'lookup', content: DOOR_ANSWER },
            },
          },
        ],
      },
    ])
  })

  it('sends an earlier task, then the next one, in order after the pair', async () => {
    const { config, requests } = useRegistryProvider('google')

    okStep(await step(config, { messages: CARRIED, firstCall: false }))

    const body = requests[0]!.body!
    expect(body.systemInstruction).toEqual({ parts: [{ text: HALVES.system }] })
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: HALVES.user }] },
      {
        role: 'model',
        parts: [{ functionCall: { id: 'call_0', name: 'lookup', args: { query: 'bell' } } }],
      },
      {
        role: 'user',
        parts: [
          {
            functionResponse: {
              id: 'call_0',
              name: 'lookup',
              response: { name: 'lookup', content: 'ent_bell: the tower bell' },
            },
          },
        ],
      },
      { role: 'model', parts: [{ text: CLOSING_TEXT }] },
      { role: 'user', parts: [{ text: NEXT_TASK }] },
    ])
  })
})

// memory/chapter-close.md → When a task stops: the profile's max output, else 16k.
describe('generateToolStep: the output limit', () => {
  it('is 16384 tokens', () => {
    expect(TOOL_STEP_MAX_OUTPUT_DEFAULT).toBe(16384)
  })

  it.each([
    ['no profile max output', {}, 16384],
    ["the profile's max output", { profile: { maxOutput: 2048 } }, 2048],
    ['a story override that sets none', { override: true, profile: { maxOutput: 2048 } }, 16384],
    [
      "a story override's own max output",
      { override: { maxOutput: 1024 }, profile: { maxOutput: 2048 } },
      1024,
    ],
  ] as const)('sends max_tokens for %s', async (_label, opts, sent) => {
    answers = [openaiReply({ content: 'Done.' })]

    okStep(await step(useProvider('openai-compatible', opts)))

    expect(bodies[0]!.max_tokens).toBe(sent)
  })
})

const timedOut = (detail: string) => ({ tier: 'provider', reason: 'timeout', detail }) as const

// generation-pipeline.md → Two retry tiers: each attempt holds the agent's bound, a provider retry
// a whole one of its own, and no timer or listener outlives a settled step.
describe('generateToolStep: the per-attempt bound', () => {
  it("bounds each attempt by lore-mgmt's profile timeout, retrying the first as a timeout", async () => {
    vi.useFakeTimers()
    answers = [hang, hang]
    const settled = vi.fn<(result: ToolStepResult) => void>()

    void step(useProvider('openai-compatible', { profile: { timeout: 45 } })).then(settled)
    await vi.advanceTimersByTimeAsync(44_999)
    expect(bodies).toHaveLength(1)
    // The first bound fires at 45 000 ms; the retry goes out after the 500 ms backoff.
    await vi.advanceTimersByTimeAsync(1_001)
    expect(bodies).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(44_499)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    const timeout = timedOut('lore-mgmt: timeout after 45000ms')
    expect(settled).toHaveBeenCalledOnce()
    expect(settled.mock.lastCall![0]).toEqual({
      status: 'failed',
      error: timeout,
      recoverable: [timeout],
    })
  })

  // 30 s then 40 s, a 500 ms backoff between: past a 45 s bound shared by the two, inside one each.
  it('gives a provider retry a whole bound of its own', async () => {
    vi.useFakeTimers()
    answers = [
      after(30_000, rejection(500, { error: { message: 'upstream exploded' } })),
      after(40_000, DONE),
    ]

    const pending = step(useProvider('openai-compatible', { profile: { timeout: 45 } }))
    await vi.advanceTimersByTimeAsync(70_500)

    expect(await pending).toMatchObject({
      status: 'ok',
      step: { text: 'Done.' },
      recoverable: [{ tier: 'provider', reason: 'network' }],
    })
    expect(bodies).toHaveLength(2)
  })

  it("takes a story override's own timeout, not the profile's", async () => {
    vi.useFakeTimers()
    answers = [hang, hang]

    const pending = step(
      useProvider('openai-compatible', { override: { timeout: 20 }, profile: { timeout: 45 } }),
    )
    await vi.advanceTimersByTimeAsync(40_500)

    const timeout = timedOut('lore-mgmt: timeout after 20000ms')
    expect(await pending).toEqual({ status: 'failed', error: timeout, recoverable: [timeout] })
  })

  it('bounds each attempt at 300000 ms under a story override that sets no timeout', async () => {
    vi.useFakeTimers()
    answers = [hang, hang]

    const pending = step(useProvider('openai-compatible', { override: true }))
    await vi.advanceTimersByTimeAsync(299_999)
    expect(bodies).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(300_501)

    const timeout = timedOut('lore-mgmt: timeout after 300000ms')
    expect(await pending).toEqual({ status: 'failed', error: timeout, recoverable: [timeout] })
    expect(bodies).toHaveLength(2)
  })

  // Many steps in one close: an armed bound would hold a timer and a listener on the run's signal.
  it("leaves no timer, and no listener on the caller's signal, once a step settles", async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const sent: (AbortSignal | undefined)[] = []
    answers = [
      (signal) => {
        sent.push(signal)
        return DONE(signal)
      },
    ]

    const pending = step(useProvider('openai-compatible'), {}, { signal: controller.signal })
    // Well short of any bound: flushes the reply's reading without firing a 300 s timer.
    await vi.advanceTimersByTimeAsync(1_000)
    const result = await pending

    expect(result.status).toBe('ok')
    expect(vi.getTimerCount()).toBe(0)
    controller.abort()
    expect(sent).toHaveLength(1)
    expect(sent[0]?.aborted).toBe(false)
  })

  it('returns aborted when the caller cancels', async () => {
    const controller = new AbortController()
    answers = [hang]

    const pending = step(useProvider('openai-compatible'), {}, { signal: controller.signal })
    await vi.waitFor(() => expect(bodies).toHaveLength(1))
    controller.abort()

    expect(await pending).toEqual({ status: 'aborted', recoverable: [] })
  })
})

describe('generateToolStep: before the request', () => {
  it('returns not-configured when lore-mgmt has no profile', async () => {
    const config = { ...useProvider('openai-compatible'), assignments: {} }

    expect(await step(config)).toEqual({ status: 'not-configured', kind: 'no-profile-assigned' })
    expect(bodies).toEqual([])
  })

  it('fails, sending nothing, on a tool schema with no JSON Schema form', async () => {
    const result = await step(useProvider('openai-compatible'), {
      tools: {
        ...TOOLS,
        schedule: { description: 'Set a date.', inputSchema: z.object({ when: z.date() }) },
      },
    })

    expect(result).toEqual({
      status: 'failed',
      error: { tier: 'parse', detail: expect.stringMatching(/^tool schedule: /), attempt: 0 },
      recoverable: [],
    })
    expect(bodies).toEqual([])
  })

  // A pipe's output side converts here, so only the SDK's input-side conversion refuses it.
  it('fails, sending nothing, on a tool schema whose input side has no JSON Schema form', async () => {
    const result = await step(useProvider('openai-compatible'), {
      tools: {
        ...TOOLS,
        lookup: {
          description: 'Find a row by name.',
          inputSchema: z.object({ query: z.custom<string>(() => true).pipe(z.string()) }),
        },
      },
    })

    expect(result).toEqual({
      status: 'failed',
      error: { tier: 'parse', detail: expect.stringMatching(/^tool lookup: /), attempt: 0 },
      recoverable: [],
    })
    expect(bodies).toEqual([])
  })

  // The SDK returns a transform's output as the call's input, which the next step sends back.
  it('fails, sending nothing, on a transform on a field', async () => {
    const result = await step(useProvider('openai-compatible'), {
      tools: {
        ...TOOLS,
        lookup: {
          description: 'Find a row by name.',
          inputSchema: z.object({ query: z.string().transform((query) => query.trim()) }),
        },
      },
    })

    expect(result).toEqual({
      status: 'failed',
      error: {
        tier: 'parse',
        detail: expect.stringMatching(/^tool lookup: .*Transforms/),
        attempt: 0,
      },
      recoverable: [],
    })
    expect(bodies).toEqual([])
  })

  it('sends a tool whose schema has a default and a preprocess', async () => {
    answers = [openaiReply({ calls: [LOOKUP_DOOR] })]

    const result = okStep(
      await step(useProvider('openai-compatible'), {
        tools: {
          lookup: {
            description: 'Find a row by name.',
            inputSchema: z.object({
              query: z.preprocess((value) => String(value).trim(), z.string()),
              limit: z.number().default(5),
            }),
          },
        },
      }),
    )

    expect(bodies).toHaveLength(1)
    expect(result.calls).toEqual([
      { toolCallId: 'call_1', toolName: 'lookup', input: { query: 'the door', limit: 5 } },
    ])
  })
})

// architecture.md → System and user halves: the step carries the chain a structured call does.
describe('generateToolStep: the chain', () => {
  it('marks the anthropic system block when asked, and only then', async () => {
    const done = anthropicReply([{ type: 'text', text: 'Done.' }], 'end_turn')
    answers = [done, done]

    okStep(await step(useProvider('anthropic'), {}, { cacheSystemPrefix: true }))
    okStep(await step(useProvider('anthropic'), {}, { cacheSystemPrefix: false }))

    expect(bodies[0]!.system).toEqual([
      { type: 'text', text: HALVES.system, cache_control: { type: 'ephemeral' } },
    ])
    expect(JSON.stringify(bodies[1])).not.toContain('cache_control')
  })

  // architecture.md → Truncation cross-check: a reported input under half the estimate.
  it('checks the reported input of the reply against the estimate', async () => {
    answers = [openaiReply({ content: 'Done.', usage: { prompt_tokens: 1, completion_tokens: 2 } })]

    const config = useProvider('openai-compatible')

    okStep(await step(config, {}, { actionId: 'act_1' }))

    expect(vi.mocked(getModel).mock.lastCall).toEqual([
      'prov',
      'm',
      { settings: {}, actionId: 'act_1' },
      config.providers,
    ])
    expect(warnings('provider.prompt_truncation_suspected')).toEqual([
      [
        'provider.prompt_truncation_suspected',
        expect.objectContaining({ providerId: 'prov', modelId: 'm', reported: 1 }),
        { actionId: 'act_1' },
      ],
    ])
  })
})

// Whole calls the server stopped at its limit: never run, never returned.
const CUT_CALLS: WireCall[] = [{ id: 'call_cut', name: 'lookup', arguments: '{"query":"the cut"}' }]
const AT_DEFAULT = { prompt_tokens: 120, completion_tokens: 16384 }
const cutReply = (usage = AT_DEFAULT) => openaiReply({ calls: CUT_CALLS, finish: 'length', usage })
const DONE = openaiReply({ content: 'Done.' })

const CUT_AT_DEFAULT = {
  cause: 'max-output',
  outputTokens: 16384,
  reasoningTokens: 0,
  maxOutput: 16384,
  window: null,
  providerId: 'prov',
  modelId: 'm',
  fromOverride: false,
} as const

const cutLogs = () => warnings('provider.reply_cut_off')

// generation-pipeline.md → Cut-off replies: a step's cut is retried once, then comes back `stopped`.
describe('generateToolStep: a reply cut off', () => {
  it('retries a cut once, and returns the next reply with the cut in recoverable', async () => {
    answers = [cutReply(), DONE]

    const result = await step(useProvider('openai-compatible'))

    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toEqual(bodies[0])
    expect(result).toMatchObject({
      status: 'ok',
      step: { text: 'Done.', calls: [] },
      recoverable: [{ tier: 'reply-cut-off', ...CUT_AT_DEFAULT }],
    })
    expect(JSON.stringify(result)).not.toContain('call_cut')
  })

  it('stops the task on a second cut, returning neither reply', async () => {
    answers = [cutReply(), cutReply()]

    const result = await step(useProvider('openai-compatible'))

    expect(bodies).toHaveLength(2)
    expect(result).toEqual({
      status: 'stopped',
      reason: 'cut-off',
      failure: CUT_AT_DEFAULT,
      recoverable: [{ tier: 'reply-cut-off', ...CUT_AT_DEFAULT }],
    })
    expect(JSON.stringify(result)).not.toContain('call_cut')
  })

  it("names a cut under a story override as the override's", async () => {
    answers = [cutReply(), cutReply()]

    const result = await step(useProvider('openai-compatible', { override: true }))

    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'cut-off',
      failure: { cause: 'max-output', fromOverride: true },
      recoverable: [{ tier: 'reply-cut-off', fromOverride: true }],
    })
  })

  it("reports the profile's max output on a cut at it", async () => {
    answers = [
      cutReply({ prompt_tokens: 120, completion_tokens: 2048 }),
      cutReply({ prompt_tokens: 120, completion_tokens: 2048 }),
    ]

    const result = await step(useProvider('openai-compatible', { profile: { maxOutput: 2048 } }))

    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'cut-off',
      failure: { cause: 'max-output', outputTokens: 2048, maxOutput: 2048 },
    })
  })

  // A budget row's thinking budget goes on top of max_tokens (19,200 at medium on
  // claude-sonnet-4-5), so 12k out is under what it sent.
  it('reads a cut against the max output the request sent, thinking budget included', async () => {
    const windowCut = anthropicReply([{ type: 'text', text: 'The door' }], 'max_tokens', {
      input_tokens: 188_000,
      output_tokens: 12_000,
    })
    answers = [windowCut, windowCut]

    const result = await step(
      useProvider('anthropic', { profile: { reasoning: 'medium' }, window: 200_000 }),
    )

    expect(bodies[0]!.max_tokens).toBe(35_584)
    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'cut-off',
      failure: { cause: 'window', outputTokens: 12_000, maxOutput: 35_584, window: 200_000 },
    })
  })

  it('logs the retried cut, then the stopping one, with the target and the numbers', async () => {
    answers = [cutReply(), cutReply()]

    await step(useProvider('openai-compatible'), {}, { actionId: 'act_1' })

    expect(cutLogs()).toEqual([
      [
        'provider.reply_cut_off',
        { outcome: 'retried', target: 'lore-mgmt', ...CUT_AT_DEFAULT },
        { actionId: 'act_1' },
      ],
      [
        'provider.reply_cut_off',
        { outcome: 'stopped', target: 'lore-mgmt', ...CUT_AT_DEFAULT },
        { actionId: 'act_1' },
      ],
    ])
  })

  it('logs one retried cut when the retry finishes', async () => {
    answers = [cutReply(), DONE]

    await step(useProvider('openai-compatible'))

    expect(cutLogs()).toEqual([
      [
        'provider.reply_cut_off',
        { outcome: 'retried', target: 'lore-mgmt', ...CUT_AT_DEFAULT },
        undefined,
      ],
    ])
  })

  it("lists the first run's retries, the cut, then the retry's", async () => {
    answers = [
      rejection(500, { error: { message: 'first' } }),
      cutReply(),
      rejection(500, { error: { message: 'second' } }),
      DONE,
    ]

    const result = await step(useProvider('openai-compatible'))

    expect(result).toMatchObject({ status: 'ok' })
    expect(result).toHaveProperty('recoverable', [
      expect.objectContaining({ tier: 'provider', detail: expect.stringContaining('first') }),
      { tier: 'reply-cut-off', ...CUT_AT_DEFAULT },
      expect.objectContaining({ tier: 'provider', detail: expect.stringContaining('second') }),
    ])
  })

  it('fails a provider failure at once, with no cut-off retry', async () => {
    answers = [rejection(401, { error: { message: 'bad key' } })]

    const result = await step(useProvider('openai-compatible'))

    expect(result).toMatchObject({ status: 'failed', error: { tier: 'provider' }, recoverable: [] })
    expect(bodies).toHaveLength(1)
    expect(cutLogs()).toEqual([])
  })

  it('sends a retryable provider failure twice, then fails', async () => {
    answers = [
      rejection(500, { error: { message: 'first' } }),
      rejection(500, { error: { message: 'second' } }),
      DONE,
    ]

    const result = await step(useProvider('openai-compatible'))

    expect(bodies).toHaveLength(2)
    expect(result).toMatchObject({
      status: 'failed',
      error: { tier: 'provider', detail: expect.stringContaining('second') },
      recoverable: [{ tier: 'provider', detail: expect.stringContaining('first') }],
    })
  })

  it('names the window from the estimate when the server reports no input', async () => {
    answers = [
      cutReply({ prompt_tokens: 0, completion_tokens: 7_999 }),
      cutReply({ prompt_tokens: 0, completion_tokens: 7_999 }),
    ]

    const result = await step(useProvider('openai-compatible', { window: 8_000 }))

    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'cut-off',
      failure: { cause: 'window', window: 8_000, outputTokens: 7_999 },
    })
  })

  // generation-pipeline.md → Cut-off replies: a non-streamed body that omits its finish_reason
  // arrives whole.
  it("reads an 'other' finish with no raw reason as a step", async () => {
    answers = [
      () =>
        json({
          id: 'chatcmpl-test',
          object: 'chat.completion',
          created: 0,
          model: 'local-model',
          choices: [{ index: 0, message: { role: 'assistant', content: 'Done.' } }],
        }),
    ]

    const result = okStep(await step(useProvider('openai-compatible')))

    expect(result.finishReason).toBe('other')
    expect(bodies).toHaveLength(1)
  })
})

// The output limit is reserved: a step reads back the max_tokens the SDK built, so a custom one
// must neither go out nor change the figure a cut reports.
describe('generateToolStep: custom JSON', () => {
  it.each(['anthropic', 'openai-compatible'] as const)(
    "sends %s the profile's custom JSON less max_tokens, and reports a cut at the max_tokens sent",
    async (type) => {
      const { config, requests } = useRegistryProvider(
        type,
        { customJson: { max_tokens: 99, top_k: 7 } },
        { finish: 'length' },
      )

      const result = await step(config)

      expect(requests).toHaveLength(2)
      expect(requests[0]?.body).toMatchObject({
        top_k: 7,
        max_tokens: TOOL_STEP_MAX_OUTPUT_DEFAULT,
      })
      expect(result).toMatchObject({
        status: 'stopped',
        reason: 'cut-off',
        failure: { maxOutput: TOOL_STEP_MAX_OUTPUT_DEFAULT },
      })
    },
  )
})

// A filter's stop takes the cut-off path: a filter may not trip twice, and one that does stops the
// task instead of failing the close.
describe('generateToolStep: a reply a filter stopped', () => {
  const FILTERED = { cause: 'content-filter', providerId: 'prov', modelId: 'm' } as const

  it.each([
    ['openai-compatible', () => openaiReply({ calls: CUT_CALLS, finish: 'content_filter' })],
    [
      'anthropic',
      () =>
        anthropicReply(
          [{ type: 'tool_use', id: 'call_cut', name: 'lookup', input: { query: 'the cut' } }],
          'refusal',
        ),
    ],
  ] as const)('retries a %s filter once, then stops', async (type, filtered) => {
    answers = [filtered(), filtered()]

    const result = await step(useProvider(type))

    expect(bodies).toHaveLength(2)
    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'cut-off',
      failure: FILTERED,
      recoverable: [{ tier: 'reply-cut-off', ...FILTERED }],
    })
    expect(JSON.stringify(result)).not.toContain('call_cut')
    expect(cutLogs().map(([, fields]) => fields)).toEqual([
      expect.objectContaining({ outcome: 'retried', cause: 'content-filter' }),
      expect.objectContaining({ outcome: 'stopped', cause: 'content-filter' }),
    ])
  })

  it("stops on the second stop's cause when it differs from the first", async () => {
    answers = [cutReply(), openaiReply({ calls: CUT_CALLS, finish: 'content_filter' })]

    expect(await step(useProvider('openai-compatible'))).toMatchObject({
      status: 'stopped',
      reason: 'cut-off',
      failure: FILTERED,
      recoverable: [{ tier: 'reply-cut-off', ...CUT_AT_DEFAULT }],
    })
  })

  it('returns the retry when the filter does not trip again', async () => {
    answers = [openaiReply({ content: 'No.', finish: 'content_filter' }), DONE]

    expect(await step(useProvider('openai-compatible'))).toMatchObject({
      status: 'ok',
      step: { text: 'Done.' },
      recoverable: [{ tier: 'reply-cut-off', cause: 'content-filter' }],
    })
  })
})

// memory/chapter-close.md → When a task stops: the retry's attempts each get a whole bound.
describe('generateToolStep: the bound across a cut-off retry', () => {
  it('gives the retry a whole bound after a cut that took most of the first', async () => {
    vi.useFakeTimers()
    answers = [after(25_000, cutReply()), after(25_000, cutReply())]

    const pending = step(useProvider('openai-compatible', { profile: { timeout: 30 } }))
    await vi.advanceTimersByTimeAsync(50_000)

    expect(await pending).toMatchObject({ status: 'stopped', reason: 'cut-off' })
    expect(bodies).toHaveLength(2)
  })

  it("fails as a timeout when both of the retry's attempts outlast their bound, keeping the first cut", async () => {
    vi.useFakeTimers()
    answers = [after(25_000, cutReply()), hang, hang]

    const pending = step(useProvider('openai-compatible', { profile: { timeout: 30 } }))
    // The cut at 25 000 ms, the retry's first attempt to 55 000, the backoff, its second to 85 500.
    await vi.advanceTimersByTimeAsync(85_500)

    const timeout = timedOut('lore-mgmt: timeout after 30000ms')
    expect(await pending).toEqual({
      status: 'failed',
      error: timeout,
      recoverable: [{ tier: 'reply-cut-off', ...CUT_AT_DEFAULT }, timeout],
    })
    expect(bodies).toHaveLength(3)
  })

  it('returns aborted, keeping the first cut, when the caller cancels the retry', async () => {
    const controller = new AbortController()
    answers = [cutReply(), hang]

    const pending = step(useProvider('openai-compatible'), {}, { signal: controller.signal })
    await vi.waitFor(() => expect(bodies).toHaveLength(2))
    controller.abort()

    expect(await pending).toEqual({
      status: 'aborted',
      recoverable: [{ tier: 'reply-cut-off', ...CUT_AT_DEFAULT }],
    })
  })
})

const LLAMA_MESSAGE =
  'request (71834 tokens) exceeds the available context size (65536 tokens), try increasing it'
const LLAMA_OVERFLOW = {
  error: { code: 400, message: LLAMA_MESSAGE, type: 'exceed_context_size_error' },
}

// architecture.md → The pre-send check: a task's first call on a fresh conversation failing fails
// the close; a later step outgrowing the window only stops its task.
describe('generateToolStep: the window', () => {
  const windowLogs = () => warnings('provider.context_window')

  it.each([
    [true, 'failed'],
    [false, 'stopped'],
  ] as const)(
    'refuses unsent a call over a known window; firstCall %s is %s',
    async (firstCall, _status) => {
      const result = await step(useProvider('openai-compatible', { window: 10 }), { firstCall })

      const failure = {
        detectedBy: 'check',
        estimate: expect.any(Number),
        window: 10,
        windowSource: 'configured',
        providerId: 'prov',
        modelId: 'm',
      }
      expect(result).toEqual(
        firstCall
          ? { status: 'failed', error: { tier: 'context-window', ...failure }, recoverable: [] }
          : { status: 'stopped', reason: 'window', failure, recoverable: [] },
      )
      expect(bodies).toEqual([])
    },
  )

  it.each([
    [true, 'failed'],
    [false, 'stopped'],
  ] as const)(
    'reads a provider overflow after one request; firstCall %s is %s',
    async (firstCall, _status) => {
      answers = [rejection(400, LLAMA_OVERFLOW), rejection(400, LLAMA_OVERFLOW)]

      const result = await step(useProvider('openai-compatible'), { firstCall })

      const failure = {
        detectedBy: 'provider',
        estimate: expect.any(Number),
        window: null,
        windowSource: 'unknown',
        providerId: 'prov',
        modelId: 'm',
        detail: LLAMA_MESSAGE,
      }
      expect(result).toEqual(
        firstCall
          ? { status: 'failed', error: { tier: 'context-window', ...failure }, recoverable: [] }
          : { status: 'stopped', reason: 'window', failure, recoverable: [] },
      )
      expect(bodies).toHaveLength(1)
    },
  )

  it.each([
    ['check', { window: 10 }, []],
    ['provider', {}, [rejection(400, LLAMA_OVERFLOW)]],
  ] as const)(
    'logs a %s window failure once, with no cut-off',
    async (detectedBy, opts, queued) => {
      answers = [...queued]

      await step(
        useProvider('openai-compatible', opts),
        { firstCall: false },
        { actionId: 'act_1' },
      )

      expect(windowLogs()).toEqual([
        [
          'provider.context_window',
          expect.objectContaining({
            target: 'lore-mgmt',
            detectedBy,
            estimate: expect.any(Number),
          }),
          { actionId: 'act_1' },
        ],
      ])
      expect(cutLogs()).toEqual([])
    },
  )
})
