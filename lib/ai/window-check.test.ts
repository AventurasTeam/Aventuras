import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { generateText, tool, wrapLanguageModel, type LanguageModelMiddleware } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { z } from 'zod'

import { logger, type Logger } from '@/lib/diagnostics'
import { countTokens } from '@/lib/retrieval'

import { ContextWindowError, countPromptTokens, windowCheckMiddleware } from './context-window'
import { generateStructured, streamText, type PromptHalves } from './generate'
import { getModel } from './model'
import {
  schemaToTypeScriptBlock,
  type JsonSchema,
  type ModelPrompt,
  type ModelTools,
} from './prompt-schema'
import { promptEstimateOf, type PromptSectionsInput } from './prompt-sections'
import type { ModelSettings } from '../db'
import { resolveModel, type ResolveModelConfig } from './resolve-model'
import {
  __resetTruncationCheck,
  checkInputTokens,
  configureTruncationNotice,
} from './truncation-check'

// The real provider adapters over a capturing fetch, so each captured body is a request that went
// out. generate.test.ts fakes the provider call, where the window check never runs.
vi.mock('./model', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getModel: vi.fn(),
}))
vi.mock('./resolve-model', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  resolveModel: vi.fn(),
}))
vi.mock('./truncation-check', async (orig) => {
  const actual = await orig<Record<string, unknown>>()
  return { ...actual, checkInputTokens: vi.fn(actual.checkInputTokens as typeof checkInputTokens) }
})

type ProviderType = 'anthropic' | 'openai-compatible'
type Usage = { prompt_tokens: number; completion_tokens: number; total_tokens: number }

let bodies: Record<string, unknown>[] = []
// One answer per request a test expects; a request with none queued fails like a dead server.
let answers: (() => Response)[] = []

const capture: typeof fetch = async (_input, init) => {
  bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
  const answer = answers.shift()
  if (answer === undefined) throw new Error('no answer queued for this request')
  return answer()
}

function completion(
  content: string,
  opts: { finishReason?: 'stop' | 'length'; usage?: Usage } = {},
): () => Response {
  return () =>
    new Response(
      JSON.stringify({
        id: 'chatcmpl-test',
        object: 'chat.completion',
        created: 0,
        model: 'm',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content },
            finish_reason: opts.finishReason ?? 'stop',
          },
        ],
        ...(opts.usage !== undefined ? { usage: opts.usage } : {}),
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
}

// retry-after 0: a retrying call retries at once, so a missed short-circuit shows as a second body.
function rejection(status: number, body: unknown): () => Response {
  return () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'retry-after': '0' },
    })
}

function sseReply(content: string, usage: Usage): () => Response {
  const frame = (chunk: Record<string, unknown>) =>
    `data: ${JSON.stringify({ id: 'chatcmpl-test', object: 'chat.completion.chunk', created: 0, model: 'm', ...chunk })}\n\n`
  return () =>
    new Response(
      frame({
        choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }],
      }) +
        frame({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) +
        frame({ choices: [], usage }) +
        'data: [DONE]\n\n',
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    )
}

const LLAMA_MESSAGE =
  'request (71834 tokens) exceeds the available context size (65536 tokens), try increasing it'
const LLAMA_OVERFLOW = {
  error: {
    code: 400,
    message: LLAMA_MESSAGE,
    type: 'exceed_context_size_error',
    n_prompt_tokens: 71834,
    n_ctx: 65536,
  },
}
const ANTHROPIC_MESSAGE = 'prompt is too long: 208310 tokens > 200000 maximum'
const ANTHROPIC_OVERFLOW = {
  type: 'error',
  error: { type: 'invalid_request_error', message: ANTHROPIC_MESSAGE },
}
const PLAIN_500 = { error: { message: 'upstream exploded', type: 'server_error' } }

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

function useProvider(
  type: ProviderType,
  opts: { window?: number; params?: ModelSettings } = {},
): ResolveModelConfig {
  vi.mocked(getModel).mockReturnValue(MODELS[type]())
  vi.mocked(resolveModel).mockReturnValue({
    ok: true,
    providerId: 'prov',
    providerType: type,
    modelId: 'm',
    params: opts.params ?? {},
    fromOverride: false,
  })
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
    profiles: [],
    assignments: {},
  }
}

const schema = z.object({ summary: z.string() })
const CONTRACT = `Respond strictly with JSON. The JSON should be compatible with the TypeScript type Response from the following:\n\n${schemaToTypeScriptBlock(z.toJSONSchema(schema) as JsonSchema)}`
const CLOSING = 'Output ONLY the JSON object, no other text or markdown.'
const HALVES: PromptHalves = {
  system: '# Setting\nA drowned city.',
  user: '# Story so far\nThe bell rang.',
}

const asSent = (system: string, user: string): ModelPrompt => [
  { role: 'system', content: system },
  { role: 'user', content: [{ type: 'text', text: user }] },
]
// The narrative goes out as the halves; a structured call adds the JSON contract to both.
const BARE = countPromptTokens(asSent(HALVES.system, HALVES.user))
const SENT = countPromptTokens(
  asSent(`${HALVES.system}\n\n${CONTRACT}`, `${HALVES.user}\n\n${CLOSING}`),
)

let warn: MockInstance<Logger['warn']>
let debug: MockInstance<Logger['debug']>

beforeEach(() => {
  bodies = []
  answers = []
  __resetTruncationCheck()
  vi.mocked(checkInputTokens).mockClear()
  warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  debug = vi.spyOn(logger, 'debug').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  debug.mockRestore()
})

const windowLogs = () => warn.mock.calls.filter(([kind]) => kind === 'provider.context_window')

function structured(config: ResolveModelConfig, actionId: string | null = null) {
  return generateStructured('classifier', HALVES, schema, config, new AbortController().signal, {
    actionId,
  })
}

// architecture.md → The pre-send check.
describe('generateStructured: the window check', () => {
  // The window sits above the bare prompt's count, so only counting the contract refuses.
  it('refuses a call whose prompt as sent exceeds a known window, sending nothing', async () => {
    expect(BARE).toBeLessThan(SENT - 1)

    expect(await structured(useProvider('openai-compatible', { window: SENT - 1 }))).toEqual({
      status: 'failed',
      error: {
        tier: 'context-window',
        detectedBy: 'check',
        estimate: SENT,
        window: SENT - 1,
        windowSource: 'configured',
        providerId: 'prov',
        modelId: 'm',
      },
      recoverable: [],
    })
    expect(bodies).toEqual([])
    expect(checkInputTokens).not.toHaveBeenCalled()
  })

  it.each([
    ['equal to the estimate', SENT],
    ['unknown', undefined],
  ])('sends a call whose window is %s', async (_label, window) => {
    answers = [completion('{"summary":"A tale."}')]

    const res = await structured(
      useProvider('openai-compatible', window === undefined ? {} : { window }),
    )

    expect(res).toEqual({ status: 'ok', value: { summary: 'A tale.' }, recoverable: [] })
    expect(bodies).toHaveLength(1)
  })

  // Under force-on the schema rides response_format, not the prompt, so it isn't counted.
  it('counts the prompt alone under force-on', async () => {
    answers = [completion('{"summary":"A tale."}')]

    const res = await structured(
      useProvider('openai-compatible', {
        window: BARE,
        params: { structuredOutput: 'force-on' },
      }),
    )

    expect(res.status).toBe('ok')
    expect(bodies).toHaveLength(1)
  })

  it('warns once on a refusal, with the numbers and the action', async () => {
    await structured(useProvider('openai-compatible', { window: SENT - 1 }), 'act_1')

    expect(windowLogs()).toEqual([
      [
        'provider.context_window',
        {
          target: 'classifier',
          detectedBy: 'check',
          estimate: SENT,
          window: SENT - 1,
          windowSource: 'configured',
          providerId: 'prov',
          modelId: 'm',
        },
        { actionId: 'act_1' },
      ],
    ])
  })
})

// architecture.md → Recognizing an overflow rejection.
describe('generateStructured: an overflow rejection', () => {
  it.each([
    [400, undefined, { window: null, windowSource: 'unknown' }],
    [500, 100_000, { window: 100_000, windowSource: 'configured' }],
  ] as const)(
    'ends a %i overflow after one request, as provider-detected',
    async (status, window, known) => {
      answers = [rejection(status, LLAMA_OVERFLOW), rejection(status, LLAMA_OVERFLOW)]

      const res = await structured(
        useProvider('openai-compatible', window === undefined ? {} : { window }),
      )

      expect(res).toEqual({
        status: 'failed',
        error: {
          tier: 'context-window',
          detectedBy: 'provider',
          estimate: SENT,
          ...known,
          providerId: 'prov',
          modelId: 'm',
          detail: LLAMA_MESSAGE,
        },
        recoverable: [],
      })
      expect(bodies).toHaveLength(1)
    },
  )

  it('warns once on a rejection, quoting the provider, with no action outside a run', async () => {
    answers = [rejection(400, LLAMA_OVERFLOW)]

    await structured(useProvider('openai-compatible'), null)

    expect(windowLogs()).toEqual([
      [
        'provider.context_window',
        {
          target: 'classifier',
          detectedBy: 'provider',
          estimate: SENT,
          window: null,
          windowSource: 'unknown',
          providerId: 'prov',
          modelId: 'm',
          detail: LLAMA_MESSAGE,
        },
        undefined,
      ],
    ])
  })

  it('still retries a plain 500, and logs no window failure', async () => {
    answers = [rejection(500, PLAIN_500), rejection(500, PLAIN_500)]

    const res = await structured(useProvider('openai-compatible'))

    expect(res).toMatchObject({
      status: 'failed',
      error: { tier: 'provider', reason: 'network' },
      recoverable: [{ tier: 'provider', reason: 'network' }],
    })
    expect(bodies).toHaveLength(2)
    expect(windowLogs()).toEqual([])
  })
})

describe('generateStructured: after the reply', () => {
  // generation-pipeline.md → Cut-off replies: `window` needs both the window and the estimate.
  it('reads a length cut as window when the estimate and the output reach a known window', async () => {
    const window = SENT + 50
    answers = [
      completion('{"summary":"A ta', {
        finishReason: 'length',
        usage: { prompt_tokens: SENT, completion_tokens: 50, total_tokens: SENT + 50 },
      }),
    ]

    expect(await structured(useProvider('openai-compatible', { window }))).toEqual({
      status: 'failed',
      error: {
        tier: 'reply-cut-off',
        cause: 'window',
        outputTokens: 50,
        reasoningTokens: 0,
        maxOutput: null,
        window,
        providerId: 'prov',
        modelId: 'm',
        fromOverride: false,
      },
      recoverable: [],
    })
  })

  // architecture.md → Truncation cross-check: a parse retry is another call, checked on its own.
  it("checks each reply's reported input against the estimate", async () => {
    const sink = vi.fn()
    configureTruncationNotice(sink)
    const usage = { prompt_tokens: 1, completion_tokens: 5, total_tokens: 6 }
    answers = [
      completion('not json <<<', { usage }),
      completion('{"summary":"A tale."}', { usage }),
    ]

    expect((await structured(useProvider('openai-compatible'), 'act_1')).status).toBe('ok')

    const checked = {
      usage: expect.objectContaining({ inputTokens: 1 }),
      estimate: SENT,
      providerId: 'prov',
      modelId: 'm',
      providerType: 'openai-compatible',
      actionId: 'act_1',
    }
    expect(vi.mocked(checkInputTokens).mock.calls).toEqual([[checked], [checked]])
    // The window check's debug estimate carries the run too, on each attempt.
    expect(
      debug.mock.calls.filter(([kind]) => kind === 'provider.prompt_estimate').map((c) => c[2]),
    ).toEqual([{ actionId: 'act_1' }, { actionId: 'act_1' }])
    expect(sink).toHaveBeenCalledExactlyOnceWith({
      providerId: 'prov',
      modelId: 'm',
      reported: 1,
      estimate: SENT,
    })
  })

  it('names no action outside a run', async () => {
    answers = [
      completion('{"summary":"A tale."}', {
        usage: { prompt_tokens: SENT, completion_tokens: 5, total_tokens: SENT + 5 },
      }),
    ]

    await structured(useProvider('openai-compatible'), null)

    expect(checkInputTokens).toHaveBeenCalledOnce()
    const runOf = (kind: string) =>
      debug.mock.calls.filter(([logged]) => logged === kind).map((c) => c[2])
    expect(runOf('provider.input_ratio')).toEqual([undefined])
    expect(runOf('provider.prompt_estimate')).toEqual([undefined])
  })
})

// architecture.md → The pre-send check: a request's tool definitions count with its prompt.
describe('the window check on a request carrying tools', () => {
  const PROMPT_ONLY = countTokens(HALVES.system) + countTokens(HALVES.user)

  it('refuses, unsent, a call whose prompt fits the window but whose tool definitions do not', async () => {
    const sentTools: NonNullable<ModelTools> = []
    // Before the check, so it records the definitions exactly as the check receives them.
    const recordTools: LanguageModelMiddleware = {
      specificationVersion: 'v4',
      transformParams: async ({ params }) => {
        sentTools.push(...(params.tools ?? []))
        return params
      },
    }
    const model = wrapLanguageModel({
      model: MODELS['openai-compatible'](),
      middleware: [
        recordTools,
        windowCheckMiddleware({
          window: { tokens: PROMPT_ONLY, source: 'configured' },
          providerId: 'prov',
          modelId: 'm',
          onEstimate: () => {},
        }),
      ],
    })

    const error = await generateText({
      model,
      instructions: HALVES.system,
      prompt: HALVES.user,
      tools: {
        lookup: tool({
          description: 'Find a story row by name; returns its id, kind and description.',
          inputSchema: z.object({ query: z.string() }),
        }),
      },
      maxRetries: 0,
    }).then(
      () => null,
      (thrown: unknown) => thrown,
    )

    expect(error).toBeInstanceOf(ContextWindowError)
    expect(sentTools).toHaveLength(1)
    expect((error as ContextWindowError).failure).toStrictEqual({
      detectedBy: 'check',
      estimate: PROMPT_ONLY + countTokens(JSON.stringify(sentTools[0])),
      window: PROMPT_ONLY,
      windowSource: 'configured',
      providerId: 'prov',
      modelId: 'm',
    })
    expect(bodies).toEqual([])
  })
})

async function narrative(
  config: ResolveModelConfig,
  opts: { cacheSystemPrefix?: boolean; actionId?: string } = {},
) {
  const errors: unknown[] = []
  const call = streamText('narrative', {
    prompt: HALVES,
    config,
    onError: ({ error }) => {
      errors.push(error)
    },
    ...opts,
  })
  if (!call.ok) throw new Error(`resolve failed: ${call.kind}`)
  await call.stream.consumeStream()
  return { call, errors }
}

// architecture.md → The pre-send check: the narrative's refusal arrives as its stream error.
describe('streamText: the window check', () => {
  it.each([
    ['openai-compatible', false],
    ['anthropic', true],
  ] as const)(
    'refuses a %s stream over a known window before sending it (cache marker: %s)',
    async (type, cacheSystemPrefix) => {
      const { call, errors } = await narrative(useProvider(type, { window: BARE - 1 }), {
        cacheSystemPrefix,
      })

      expect(bodies).toEqual([])
      expect(errors).toHaveLength(1)
      expect(errors[0]).toBeInstanceOf(ContextWindowError)
      expect(call.contextWindowFailureOf(errors[0])).toEqual({
        detectedBy: 'check',
        estimate: BARE,
        window: BARE - 1,
        windowSource: 'configured',
        providerId: 'prov',
        modelId: 'm',
      })
      expect(call.window).toEqual({ tokens: BARE - 1, source: 'configured' })
      expect(call.promptEstimate()).toBe(BARE)
      expect(checkInputTokens).not.toHaveBeenCalled()
      // The caller logs it (the narrative phase), so the facade must not.
      expect(windowLogs()).toEqual([])
    },
  )

  it.each([
    ['equal to the estimate', BARE, { tokens: BARE, source: 'configured' }],
    ['unknown', undefined, { tokens: null, source: 'unknown' }],
  ] as const)('sends a stream whose window is %s', async (_label, window, resolved) => {
    answers = [
      sseReply('The bell rang.', {
        prompt_tokens: BARE,
        completion_tokens: 4,
        total_tokens: BARE + 4,
      }),
    ]

    const { call, errors } = await narrative(
      useProvider('openai-compatible', window === undefined ? {} : { window }),
    )

    expect(errors).toEqual([])
    expect(bodies).toHaveLength(1)
    expect(call.window).toEqual(resolved)
    expect(call.promptEstimate()).toBe(BARE)
  })

  it.each([
    ['unknown', undefined, { window: null, windowSource: 'unknown' }],
    ['known', BARE, { window: BARE, windowSource: 'configured' }],
  ] as const)(
    'reads a recognized overflow as a provider-detected failure under a %s window, after one request',
    async (_label, window, known) => {
      answers = [rejection(400, LLAMA_OVERFLOW)]

      const { call, errors } = await narrative(
        useProvider('openai-compatible', window === undefined ? {} : { window }),
      )

      expect(bodies).toHaveLength(1)
      expect(errors).toHaveLength(1)
      expect(call.contextWindowFailureOf(errors[0])).toEqual({
        detectedBy: 'provider',
        estimate: BARE,
        ...known,
        providerId: 'prov',
        modelId: 'm',
        detail: LLAMA_MESSAGE,
      })
      expect(windowLogs()).toEqual([])
    },
  )

  // Recognized only if the adapter throws the rejection from doStream, not as a stream part.
  it('reads an anthropic overflow as a provider-detected failure', async () => {
    answers = [rejection(400, ANTHROPIC_OVERFLOW)]

    const { call, errors } = await narrative(useProvider('anthropic'))

    expect(bodies).toHaveLength(1)
    expect(errors).toHaveLength(1)
    expect(call.contextWindowFailureOf(errors[0])).toEqual({
      detectedBy: 'provider',
      estimate: BARE,
      window: null,
      windowSource: 'unknown',
      providerId: 'prov',
      modelId: 'm',
      detail: ANTHROPIC_MESSAGE,
    })
  })

  it('reads any other error as no window failure', async () => {
    answers = [rejection(500, PLAIN_500)]

    const { call, errors } = await narrative(useProvider('openai-compatible'))

    expect(errors).toHaveLength(1)
    expect(call.contextWindowFailureOf(errors[0])).toBeNull()
    expect(call.contextWindowFailureOf(new Error('socket hang up'))).toBeNull()
  })
})

// architecture.md → Truncation cross-check: run on the finished stream's usage.
describe('streamText: the truncation cross-check', () => {
  it("checks a finished stream's reported input against the estimate", async () => {
    const sink = vi.fn()
    configureTruncationNotice(sink)
    answers = [
      sseReply('The bell rang.', { prompt_tokens: 1, completion_tokens: 4, total_tokens: 5 }),
    ]

    await narrative(useProvider('openai-compatible'), { actionId: 'act_7' })

    expect(checkInputTokens).toHaveBeenCalledExactlyOnceWith({
      usage: expect.objectContaining({ inputTokens: 1 }),
      estimate: BARE,
      providerId: 'prov',
      modelId: 'm',
      providerType: 'openai-compatible',
      actionId: 'act_7',
    })
    expect(sink).toHaveBeenCalledExactlyOnceWith({
      providerId: 'prov',
      modelId: 'm',
      reported: 1,
      estimate: BARE,
    })
    // The window check's debug estimate carries the run too.
    expect(
      debug.mock.calls.filter(([kind]) => kind === 'provider.prompt_estimate').map((c) => c[2]),
    ).toEqual([{ actionId: 'act_7' }])
  })
})

// architecture.md → The pre-send check: an estimate with nothing to send has to be the check's own.
describe('promptEstimateOf', () => {
  const SETUP =
    '# Setting\nA drowned kingdom of marsh and ruin, where the old roads run under water.\n\n'
  const SCENE = '# In scene\n## Kael\nA courier with a stolen sigil, soaked to the knee.\n\n'
  const SEPARATOR = '\n'
  const PROSE = [
    'The marsh road ended at a wall of black water.',
    'I test the stones with the butt of my spear.',
    'The keep answered with a single lantern, swinging in the rain.',
  ]
  // Far from the prose's own count, so a history encoded whole can't pass for a priced one.
  const STORED = 90
  const storySoFar = (contents: readonly string[]): string =>
    `# Story so far\n${contents.map((c) => `\n${c}\n`).join('')}`
  const HISTORY = storySoFar(PROSE)
  const BLANK_HISTORY = storySoFar(PROSE.map(() => ''))
  const USER = `${SCENE}${SEPARATOR}${HISTORY}`
  const BLANK_SYSTEM = ' \n'

  const halvesOf = (system: string, history: string): PromptSectionsInput['halves'] => ({
    system: { named: [], unnamed: [system] },
    user: {
      named: [
        { id: 'scene', text: SCENE },
        { id: 'history', text: history },
      ],
      unnamed: [SEPARATOR],
    },
  })
  const PRICED: PromptSectionsInput = {
    halves: halvesOf(SETUP, HISTORY),
    history: {
      blank: halvesOf(SETUP, BLANK_HISTORY),
      prose: { chars: PROSE.join('').length, tokens: STORED },
      renderMs: 1,
    },
  }

  async function checkedEstimate(
    config: ResolveModelConfig,
    prompt: PromptHalves,
    sections: PromptSectionsInput | undefined,
  ) {
    answers = [
      sseReply('The water held.', { prompt_tokens: 120, completion_tokens: 4, total_tokens: 124 }),
    ]
    const call = streamText('narrative', {
      prompt,
      config,
      sections,
    })
    if (!call.ok) throw new Error(`resolve failed: ${call.kind}`)
    await call.stream.consumeStream()
    return call.promptEstimate()
  }

  it.each<[string, PromptHalves, PromptSectionsInput | undefined, number]>([
    [
      'a priced history',
      { system: SETUP, user: USER },
      PRICED,
      countTokens(SETUP) +
        countTokens(SCENE) +
        countTokens(SEPARATOR) +
        countTokens(BLANK_HISTORY) +
        STORED,
    ],
    [
      'a blank system half',
      { system: BLANK_SYSTEM, user: USER },
      { halves: halvesOf(BLANK_SYSTEM, HISTORY) },
      countTokens(SCENE) + countTokens(SEPARATOR) + countTokens(HISTORY),
    ],
    ['no sections', HALVES, undefined, BARE],
  ])("gives the check's own estimate for %s", async (_label, prompt, sections, expected) => {
    expect(promptEstimateOf(prompt, sections)).toBe(expected)
    const config = useProvider('openai-compatible')
    expect(await checkedEstimate(config, prompt, sections)).toBe(expected)
  })

  // A primed count is trusted for a text about to be sent, and nothing here is sent.
  it('logs nothing and leaves the user half uncounted', async () => {
    const { __clearPromptCountCache, __promptCountCacheChars, countPromptText } =
      await import('./context-window')
    __clearPromptCountCache()

    promptEstimateOf({ system: SETUP, user: USER }, PRICED)

    expect(debug).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
    // The section texts are cached, as a call's are; the user half and the history's prose are not.
    const held = __promptCountCacheChars()
    expect(held).toBe([SETUP, SCENE, SEPARATOR, BLANK_HISTORY].join('').length)
    // A text already counted or primed would add nothing here.
    countPromptText(USER)
    expect(__promptCountCacheChars() - held).toBe(USER.length)
  })
})
