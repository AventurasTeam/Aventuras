import { APICallError, generateText, wrapLanguageModel, type LanguageModelMiddleware } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { z } from 'zod'

import { logger, type Logger } from '@/lib/diagnostics'
import { countTokens } from '@/lib/retrieval'

import type { ProviderInstance } from '../db'
import {
  __clearPromptCountCache,
  __promptCountCacheChars,
  ContextWindowError,
  countPromptTokens,
  countWithStoredProse,
  describeContextWindow,
  displayEstimate,
  generationWindow,
  primePromptCount,
  windowCheckMiddleware,
  type ContextWindowFailure,
  type GenerationWindow,
} from './context-window'
import {
  jsonResponseFormatMiddleware,
  promptSchemaMiddleware,
  type JsonSchema,
  type ModelPrompt,
  type ModelTools,
} from './prompt-schema'

const { countTokensSpy } = vi.hoisted(() => ({
  countTokensSpy: vi.fn<(text: string) => number>(),
}))

vi.mock('@/lib/tokens', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  countTokensSpy.mockImplementation(actual.countTokens as (text: string) => number)
  return { ...actual, countTokens: countTokensSpy }
})

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>
type StreamResult = Awaited<ReturnType<MockLanguageModelV4['doStream']>>

type ToolResultOutput = Extract<
  Extract<ModelPrompt[number], { role: 'tool' }>['content'][number],
  { type: 'tool-result' }
>['output']

const base = {
  type: 'openai-compatible' as const,
  displayName: 'Local',
  apiKey: '',
  favoriteModelIds: [],
}

const PROVIDERS: ProviderInstance[] = [
  {
    ...base,
    id: 'prov-1',
    cachedModels: [
      { id: 'gemma', capabilities: { contextWindow: 65536 } },
      { id: 'qwen', capabilities: { contextWindow: 32768 } },
      { id: 'flags-only', capabilities: { reasoning: true } },
      { id: 'bare' },
    ],
    customModelIds: ['my-finetune'],
    contextWindowOverrides: { qwen: 16384, 'my-finetune': 8192 },
  },
  {
    ...base,
    id: 'prov-2',
    cachedModels: [{ id: 'gemma', capabilities: { contextWindow: 131072 } }],
  },
]

describe('generationWindow', () => {
  it('takes the configured figure over the detected one', () => {
    expect(generationWindow(PROVIDERS, 'prov-1', 'qwen')).toEqual({
      tokens: 16384,
      source: 'configured',
    })
  })

  it('takes a configured figure for a custom model the catalog never listed', () => {
    expect(generationWindow(PROVIDERS, 'prov-1', 'my-finetune')).toEqual({
      tokens: 8192,
      source: 'configured',
    })
  })

  it('falls back to the detected figure', () => {
    expect(generationWindow(PROVIDERS, 'prov-1', 'gemma')).toEqual({
      tokens: 65536,
      source: 'detected',
    })
  })

  it("reads the call's own provider for a model id two providers share", () => {
    expect(generationWindow(PROVIDERS, 'prov-2', 'gemma')).toEqual({
      tokens: 131072,
      source: 'detected',
    })
  })

  it.each(['flags-only', 'bare', 'unlisted'])('is unknown for %s, never assumed', (modelId) => {
    expect(generationWindow(PROVIDERS, 'prov-1', modelId)).toEqual({
      tokens: null,
      source: 'unknown',
    })
  })

  it('is unknown for a provider that is not configured', () => {
    expect(generationWindow(PROVIDERS, 'prov-gone', 'gemma')).toEqual({
      tokens: null,
      source: 'unknown',
    })
  })

  // Only prov-1 configures qwen.
  it.each(['prov-2', 'prov-gone'])(
    "never reads another provider's configured figure (%s)",
    (id) => {
      expect(generationWindow(PROVIDERS, id, 'qwen')).toEqual({ tokens: null, source: 'unknown' })
    },
  )

  it('reads no inherited property as a configured figure', () => {
    expect(generationWindow(PROVIDERS, 'prov-1', 'constructor')).toEqual({
      tokens: null,
      source: 'unknown',
    })
  })
})

const CHECK_FAILURE: ContextWindowFailure = {
  detectedBy: 'check',
  estimate: 71234,
  window: 65536,
  windowSource: 'configured',
  providerId: 'prov-1',
  modelId: 'gemma',
}

describe('describeContextWindow', () => {
  it('names the check, the numbers and the model', () => {
    expect(describeContextWindow(CHECK_FAILURE)).toBe(
      'prompt over the context window (check): estimate 71234 tokens, window 65536 (configured); ' +
        'model gemma on provider prov-1',
    )
  })

  it("ends a provider rejection with the provider's message", () => {
    expect(
      describeContextWindow({
        ...CHECK_FAILURE,
        detectedBy: 'provider',
        windowSource: 'detected',
        detail: 'request (71834 tokens) exceeds the available context size (65536 tokens)',
      }),
    ).toBe(
      'prompt over the context window (provider): estimate 71234 tokens, window 65536 (detected); ' +
        'model gemma on provider prov-1: ' +
        'request (71834 tokens) exceeds the available context size (65536 tokens)',
    )
  })

  it('leaves out an unknown window and an absent message', () => {
    expect(
      describeContextWindow({
        ...CHECK_FAILURE,
        detectedBy: 'provider',
        window: null,
        windowSource: 'unknown',
      }),
    ).toBe(
      'prompt over the context window (provider): estimate 71234 tokens; model gemma on provider prov-1',
    )
  })

  it('leaves a blank provider message off the line', () => {
    expect(describeContextWindow({ ...CHECK_FAILURE, detectedBy: 'provider', detail: '  ' })).toBe(
      'prompt over the context window (provider): estimate 71234 tokens, window 65536 (configured); ' +
        'model gemma on provider prov-1',
    )
  })
})

describe('ContextWindowError', () => {
  it('carries the failure, with its line as the message', () => {
    const error = new ContextWindowError(CHECK_FAILURE)
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('ContextWindowError')
    expect(error.failure).toBe(CHECK_FAILURE)
    expect(error.message).toBe(
      'prompt over the context window (check): estimate 71234 tokens, window 65536 (configured); ' +
        'model gemma on provider prov-1',
    )
  })
})

describe('countPromptTokens', () => {
  it('sums the system content and the text parts of user and assistant messages', () => {
    const prompt: ModelPrompt = [
      { role: 'system', content: 'Rules of the house.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'First, the door.' },
          { type: 'text', text: 'Then the stairs.' },
        ],
      },
      { role: 'assistant', content: [{ type: 'text', text: 'The door creaks open.' }] },
    ]
    expect(countPromptTokens(prompt)).toBe(
      countTokens('Rules of the house.') +
        countTokens('First, the door.') +
        countTokens('Then the stairs.') +
        countTokens('The door creaks open.'),
    )
  })

  // architecture.md → The pre-send check: a tool step counts its reasoning and tool results.
  it('counts reasoning and tool results; a file, reasoning-file or custom part stays 0', () => {
    const prompt: ModelPrompt = [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Look.' },
          { type: 'file', data: { type: 'data', data: 'iVBORw0KGgo=' }, mediaType: 'image/png' },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'A long chain of private thought about the door.' },
          {
            type: 'reasoning-file',
            data: { type: 'data', data: 'iVBORw0KGgo=' },
            mediaType: 'image/png',
          },
          { type: 'custom', kind: 'anthropic.compaction' },
          { type: 'text', text: 'Fine.' },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'lookup',
            output: { type: 'text', value: 'The cellar door is locked.' },
          },
        ],
      },
    ]
    expect(countPromptTokens(prompt)).toBe(
      countTokens('Look.') +
        countTokens('A long chain of private thought about the door.') +
        countTokens('Fine.') +
        countTokens('lookup') +
        countTokens('The cellar door is locked.'),
    )
  })

  // Both adapters serialize the input as JSON, so a string goes out quoted and escaped.
  it.each([
    ['a string input', '{"query":"the door"', '"{\\"query\\":\\"the door\\""'],
    ['an object input', { query: 'the door', limit: 2 }, '{"query":"the door","limit":2}'],
    ['an absent input', undefined, ''],
  ] as const)("counts a tool call's name and %s", (_label, input, sent) => {
    const prompt: ModelPrompt = [
      {
        role: 'assistant',
        content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input }],
      },
    ]
    expect(countPromptTokens(prompt)).toBe(countTokens('lookup') + countTokens(sent))
  })

  it.each<[string, ToolResultOutput, string]>([
    ['text', { type: 'text', value: 'Found the cellar door.' }, 'Found the cellar door.'],
    [
      'error-text',
      { type: 'error-text', value: "Model tried to call unavailable tool 'teleport'." },
      "Model tried to call unavailable tool 'teleport'.",
    ],
    [
      'json',
      { type: 'json', value: { found: true, name: 'Cellar door' } },
      '{"found":true,"name":"Cellar door"}',
    ],
    ['error-json', { type: 'error-json', value: { error: 'not found' } }, '{"error":"not found"}'],
    ['json with a string value', { type: 'json', value: 'Found the door.' }, '"Found the door."'],
    [
      'error-json with a string value',
      { type: 'error-json', value: 'No such "door".' },
      '"No such \\"door\\"."',
    ],
    [
      'content',
      { type: 'content', value: [{ type: 'text', text: 'A door.' }] },
      '[{"type":"text","text":"A door."}]',
    ],
    [
      'execution-denied with a reason',
      { type: 'execution-denied', reason: 'Refused.' },
      'Refused.',
    ],
    ['execution-denied without a reason', { type: 'execution-denied' }, 'Tool execution denied.'],
  ])("counts a %s tool result's name and output", (_label, output, sent) => {
    const prompt: ModelPrompt = [
      {
        role: 'tool',
        content: [{ type: 'tool-result', toolCallId: 'call-1', toolName: 'lookup', output }],
      },
    ]
    expect(countPromptTokens(prompt)).toBe(countTokens('lookup') + countTokens(sent))
  })

  // A provider-executed tool's result rides in the assistant message.
  it('counts a tool result in an assistant message too', () => {
    const prompt: ModelPrompt = [
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'search',
            output: { type: 'text', value: 'Three results.' },
          },
        ],
      },
    ]
    expect(countPromptTokens(prompt)).toBe(countTokens('search') + countTokens('Three results.'))
  })

  it('counts each tool definition as its JSON', () => {
    const prompt: ModelPrompt = [{ role: 'system', content: 'Rules of the house.' }]
    expect(
      countPromptTokens(prompt, [
        {
          type: 'function',
          name: 'lookup',
          description: 'Find a row by name.',
          inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
        },
        { type: 'function', name: 'finish', inputSchema: { type: 'object' } },
      ]),
    ).toBe(
      countTokens('Rules of the house.') +
        countTokens(
          '{"type":"function","name":"lookup","description":"Find a row by name.",' +
            '"inputSchema":{"type":"object","properties":{"query":{"type":"string"}}}}',
        ) +
        countTokens('{"type":"function","name":"finish","inputSchema":{"type":"object"}}'),
    )
  })

  it('is 0 for an empty prompt', () => {
    expect(countPromptTokens([])).toBe(0)
  })
})

const SYSTEM = 'You narrate a drowned city in the second person.'
const USER = 'The bell rang twice. What do I see from the tower?'
const PROMPT: ModelPrompt = [
  { role: 'system', content: SYSTEM },
  { role: 'user', content: [{ type: 'text', text: USER }] },
]
const ESTIMATE = countTokens(SYSTEM) + countTokens(USER)

function checkMiddleware(window: GenerationWindow) {
  const onEstimate = vi.fn<(estimate: number) => void>()
  const middleware = windowCheckMiddleware({
    window,
    providerId: 'prov-1',
    modelId: 'model-1',
    onEstimate,
  })
  return { middleware, onEstimate }
}

const GENERATED: GenerateResult = {
  content: [{ type: 'text', text: '{"summary":"A bell."}' }],
  finishReason: { unified: 'stop', raw: 'stop' },
  usage: {
    inputTokens: {
      total: undefined,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: { total: undefined, text: undefined, reasoning: undefined },
  },
  warnings: [],
}
const STREAMED: StreamResult = { stream: new ReadableStream() }

const HOOKS = ['generate', 'stream'] as const
type Hook = (typeof HOOKS)[number]

const unsent = (): never => {
  throw new Error('the other hook sent the request')
}

// PROMPT through the middleware's `hook`, around a model call that answers, or throws `error`.
function sendThrough(
  middleware: LanguageModelMiddleware,
  hook: Hook = 'generate',
  error?: unknown,
) {
  const options = { params: { prompt: PROMPT }, model: {} as never }
  if (hook === 'generate') {
    const send = vi.fn(async () => {
      if (error !== undefined) throw error
      return GENERATED
    })
    const pending = middleware.wrapGenerate!({ ...options, doGenerate: send, doStream: unsent })
    return { send, pending, answer: GENERATED }
  }
  const send = vi.fn(async () => {
    if (error !== undefined) throw error
    return STREAMED
  })
  const pending = middleware.wrapStream!({ ...options, doGenerate: unsent, doStream: send })
  return { send, pending, answer: STREAMED }
}

const OVERFLOW_MESSAGE =
  'request (71834 tokens) exceeds the available context size (65536 tokens), try increasing it'

function rejection(statusCode: number, body: unknown): APICallError {
  return new APICallError({
    message: 'Bad Request',
    url: 'http://127.0.0.1:9/v1/chat/completions',
    requestBodyValues: {},
    statusCode,
    responseBody: JSON.stringify(body),
  })
}

async function refusalOf(pending: PromiseLike<unknown>): Promise<ContextWindowError> {
  try {
    await pending
  } catch (error) {
    if (error instanceof ContextWindowError) return error
    throw error
  }
  throw new Error('expected a ContextWindowError; the call went through')
}

describe('the prompt count cache', () => {
  beforeEach(() => {
    __clearPromptCountCache()
    countTokensSpy.mockClear()
  })

  const encodings = (text: string): number =>
    countTokensSpy.mock.calls.filter(([counted]) => counted === text).length
  const systemOnly = (text: string): ModelPrompt => [{ role: 'system', content: text }]

  const STEP_TOOLS: ModelTools = [
    { type: 'function', name: 'update_thread', inputSchema: { type: 'object' } },
  ]
  const step = (result: string): ModelPrompt => [
    { role: 'system', content: 'Record what the chapter changed.' },
    { role: 'user', content: [{ type: 'text', text: 'Bring the open threads up to date.' }] },
    {
      role: 'assistant',
      content: [
        { type: 'reasoning', text: 'The letter reached the reeve.' },
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'update_thread',
          input: { id: 'th1', status: 'resolved' },
        },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'update_thread',
          output: { type: 'json', value: { result } },
        },
      ],
    },
  ]

  it('gives the same totals from a warm cache as from a fresh one', () => {
    const cold = countPromptTokens(step('ok'), STEP_TOOLS)
    const warm = countPromptTokens(step('ok'), STEP_TOOLS)
    const other = countPromptTokens(step('rejected'), STEP_TOOLS)
    __clearPromptCountCache()

    expect(warm).toBe(cold)
    expect(countPromptTokens(step('rejected'), STEP_TOOLS)).toBe(other)
    expect(cold).toBe(
      countTokens('Record what the chapter changed.') +
        countTokens('Bring the open threads up to date.') +
        countTokens('The letter reached the reeve.') +
        countTokens('update_thread') +
        countTokens('{"id":"th1","status":"resolved"}') +
        countTokens('update_thread') +
        countTokens('{"result":"ok"}') +
        countTokens('{"type":"function","name":"update_thread","inputSchema":{"type":"object"}}'),
    )
  })

  it('encodes a text it already counted once, whether repeated in a prompt or in a later step', () => {
    const system = 'Record what the chapter changed.'
    const said = 'The ferry runs at dawn.'
    const prompt: ModelPrompt = [
      { role: 'system', content: system },
      {
        role: 'user',
        content: [
          { type: 'text', text: said },
          { type: 'text', text: said },
        ],
      },
    ]

    const first = countPromptTokens(prompt)
    const second = countPromptTokens(prompt)

    expect(encodings(system)).toBe(1)
    expect(encodings(said)).toBe(1)
    expect(second).toBe(first)
    expect(first).toBe(countTokens(system) + 2 * countTokens(said))
  })

  it('holds 4096 texts and evicts the least recently counted, not the first counted', () => {
    const texts = Array.from({ length: 4097 }, (_, i) => `Entry ${i} of the ferry ledger.`)
    for (const text of texts.slice(0, 4096)) countPromptTokens(systemOnly(text))

    countTokensSpy.mockClear()
    countPromptTokens(systemOnly(texts[0]!))
    expect(encodings(texts[0]!)).toBe(0)

    // A 4097th text: the least recently counted is now the second, the first having just hit.
    countPromptTokens(systemOnly(texts[4096]!))
    countTokensSpy.mockClear()
    countPromptTokens(systemOnly(texts[0]!))
    countPromptTokens(systemOnly(texts[1]!))

    expect(encodings(texts[0]!)).toBe(0)
    expect(encodings(texts[1]!)).toBe(1)
  })

  it('counts a primed text at its primed value, never encoding it, as the most recently used', () => {
    const chapter = "The whole chapter, as a close task's system half holds it."
    countPromptTokens(systemOnly(chapter))
    for (let i = 0; i < 4095; i++) countPromptTokens(systemOnly(`Entry ${i} of the ferry ledger.`))
    primePromptCount(chapter, 9_999)
    // A 4097th text evicts the least recently used: Entry 0, since the prime refreshed the chapter.
    countPromptTokens(systemOnly('One text past the bound.'))
    countTokensSpy.mockClear()

    expect(countPromptTokens(systemOnly(chapter))).toBe(9_999)
    expect(encodings(chapter)).toBe(0)
  })

  it('keeps a primed 100k-character text through a thousand distinct small texts counted after it', () => {
    const chapter = 'The ferry crossed at dawn. '.repeat(3_800)
    expect(chapter.length).toBeGreaterThan(100_000)
    primePromptCount(chapter, 9_999)
    for (let i = 0; i < 1_000; i++) countPromptTokens(systemOnly(`Tool result ${i}: ok.`))
    countTokensSpy.mockClear()

    expect(countPromptTokens(systemOnly(chapter))).toBe(9_999)
    expect(encodings(chapter)).toBe(0)
  })

  // Varied prose of exactly `length` characters, led by `tag`: a run of one letter makes the
  // encoder crawl. Primed, such a text is never encoded; counted, varied prose stays quick.
  const prose = (tag: string, length: number): string =>
    `${tag}: ${'The ferry crossed at dawn. '.repeat(Math.ceil(length / 27))}`.slice(0, length)
  const big = (tag: string): string => prose(tag, 600_000)

  it('evicts the least recently used once the held texts pass 2,000,000 characters', () => {
    primePromptCount(big('a'), 11)
    primePromptCount(big('b'), 22)
    primePromptCount(big('c'), 33)
    // 3 x 600,000 = 1,800,000 held; a fourth makes 2,400,000, so the oldest goes.
    primePromptCount(big('d'), 44)
    countTokensSpy.mockClear()

    expect(countPromptTokens(systemOnly(big('b')))).toBe(22)
    expect(countPromptTokens(systemOnly(big('c')))).toBe(33)
    expect(countPromptTokens(systemOnly(big('d')))).toBe(44)
    expect(countTokensSpy).not.toHaveBeenCalled()
    countPromptTokens(systemOnly(big('a')))
    expect(encodings(big('a'))).toBe(1)
  })

  it('evicts as many texts as it takes to get back under the character budget', () => {
    primePromptCount(big('a'), 11)
    primePromptCount(big('b'), 22)
    primePromptCount(big('c'), 33)
    primePromptCount(prose('e', 1_500_000), 55)
    countTokensSpy.mockClear()

    expect(countPromptTokens(systemOnly(prose('e', 1_500_000)))).toBe(55)
    expect(countTokensSpy).not.toHaveBeenCalled()
    // Newest first: counting one puts it back and evicts, so only the first reads the state the
    // prime left.
    for (const tag of ['c', 'b', 'a']) {
      countPromptTokens(systemOnly(big(tag)))
      expect(encodings(big(tag))).toBe(1)
    }
  })

  it('keeps a text of exactly 2,000,000 characters', () => {
    const edge = prose('x', 2_000_000)
    primePromptCount(edge, 77)
    countTokensSpy.mockClear()

    expect(countPromptTokens(systemOnly(edge))).toBe(77)
    expect(countTokensSpy).not.toHaveBeenCalled()
  })

  it("keeps a pass's system half cached while the pass's other texts overflow the budget", () => {
    const system = prose('system', 1_000_000)
    primePromptCount(system, 5_555)
    // 30 x 70,000 = 2,100,000 characters of user text: the budget is passed mid-pass.
    const parts = Array.from({ length: 30 }, (_, i) => ({
      type: 'text' as const,
      text: prose(`part ${i}`, 70_000),
    }))

    countPromptTokens([
      { role: 'system', content: system },
      { role: 'user', content: parts },
    ])
    countTokensSpy.mockClear()

    // The budget held through the pass, the pinned system half and all.
    expect(__promptCountCacheChars()).toBeLessThanOrEqual(2_000_000)
    countTokensSpy.mockClear()

    expect(countPromptTokens(systemOnly(system))).toBe(5_555)
    expect(encodings(system)).toBe(0)
  })

  it("keeps a pass's system half cached when outside texts are counted after the pass", () => {
    const system = prose('system', 600_000)
    primePromptCount(system, 5_555)
    const parts = Array.from({ length: 30 }, (_, i) => ({
      type: 'text' as const,
      text: prose(`part ${i}`, 10_000),
    }))
    countPromptTokens([
      { role: 'system', content: system },
      { role: 'user', content: parts },
    ])

    // 600,000 + 300,000 held; 1,200,000 more makes 2,100,000, so 100,000 characters must go.
    primePromptCount(prose('a', 600_000), 11)
    primePromptCount(prose('b', 400_000), 22)
    primePromptCount(prose('c', 200_000), 33)
    countTokensSpy.mockClear()

    expect(countPromptTokens(systemOnly(system))).toBe(5_555)
    expect(encodings(system)).toBe(0)
  })

  it("lets a pass end its system half's pin, so a later prime can evict it", () => {
    countPromptTokens(systemOnly(big('s')))
    primePromptCount(big('a'), 11)
    primePromptCount(big('b'), 22)
    primePromptCount(big('c'), 33)
    countTokensSpy.mockClear()

    countPromptTokens(systemOnly(big('s')))
    expect(encodings(big('s'))).toBe(1)
  })

  it('logs a debug line for a primed text over the budget, which is not kept', () => {
    const debug = vi.spyOn(logger, 'debug').mockImplementation(() => {})
    try {
      primePromptCount(prose('z', 2_000_001), 77)

      expect(debug).toHaveBeenCalledWith('provider.prompt_count_uncached', {
        chars: 2_000_001,
        budget: 2_000_000,
      })
    } finally {
      debug.mockRestore()
    }
  })

  it('does not keep a text over 2,000,000 characters, and leaves the held ones be', () => {
    primePromptCount('A text held already.', 5)
    primePromptCount(prose('y', 2_000_001), 77)
    countTokensSpy.mockClear()

    expect(countPromptTokens(systemOnly('A text held already.'))).toBe(5)
    expect(countTokensSpy).not.toHaveBeenCalled()
    expect(countPromptTokens(systemOnly(prose('y', 2_000_001)))).not.toBe(77)
    expect(encodings(prose('y', 2_000_001))).toBe(1)
  })
})

describe('windowCheckMiddleware', () => {
  let debug: MockInstance<Logger['debug']>

  beforeEach(() => {
    debug = vi.spyOn(logger, 'debug').mockImplementation(() => {})
  })
  afterEach(() => {
    debug.mockRestore()
  })

  const estimateLogs = () =>
    debug.mock.calls
      .filter(([kind]) => kind === 'provider.prompt_estimate')
      .map(([, fields]) => fields)

  it.each(HOOKS)('refuses a prompt over a known window, unsent, on %s', async (hook) => {
    const { middleware } = checkMiddleware({ tokens: ESTIMATE - 1, source: 'configured' })
    const { send, pending } = sendThrough(middleware, hook)
    const error = await refusalOf(pending)
    expect(error.failure).toStrictEqual({
      detectedBy: 'check',
      estimate: ESTIMATE,
      window: ESTIMATE - 1,
      windowSource: 'configured',
      providerId: 'prov-1',
      modelId: 'model-1',
    })
    expect(send).not.toHaveBeenCalled()
  })

  // architecture.md → The pre-send check: on a tool step the tool definitions count too.
  it.each(HOOKS)(
    'refuses, unsent, a prompt the window holds once its tool definitions are counted, on %s',
    async (hook) => {
      const tools: ModelTools = [
        {
          type: 'function',
          name: 'lookup',
          description: 'Find a row by name.',
          inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
        },
      ]
      const withTools = ESTIMATE + countTokens(JSON.stringify(tools[0]))
      const { middleware, onEstimate } = checkMiddleware({ tokens: ESTIMATE, source: 'configured' })
      const send = vi.fn()
      const options = { params: { prompt: PROMPT, tools }, model: {} as never }
      const pending =
        hook === 'generate'
          ? middleware.wrapGenerate!({ ...options, doGenerate: send, doStream: unsent })
          : middleware.wrapStream!({ ...options, doGenerate: unsent, doStream: send })
      const error = await refusalOf(pending)
      expect(error.failure).toMatchObject({ detectedBy: 'check', estimate: withTools })
      expect(onEstimate).toHaveBeenCalledExactlyOnceWith(withTools)
      expect(send).not.toHaveBeenCalled()
    },
  )

  it.each(HOOKS)('sends a prompt exactly at the window on %s', async (hook) => {
    const { middleware } = checkMiddleware({ tokens: ESTIMATE, source: 'detected' })
    const { send, pending, answer } = sendThrough(middleware, hook)
    expect(await pending).toBe(answer)
    expect(send).toHaveBeenCalledOnce()
  })

  it('sends a prompt under the window', async () => {
    const { middleware } = checkMiddleware({ tokens: ESTIMATE + 1, source: 'detected' })
    expect(await sendThrough(middleware).pending).toBe(GENERATED)
  })

  it('skips the comparison for an unknown window but still reports the estimate', async () => {
    const { middleware, onEstimate } = checkMiddleware({ tokens: null, source: 'unknown' })
    expect(await sendThrough(middleware).pending).toBe(GENERATED)
    expect(onEstimate).toHaveBeenCalledTimes(1)
    expect(onEstimate).toHaveBeenCalledWith(ESTIMATE)
  })

  it('reports the estimate before refusing', async () => {
    const { middleware, onEstimate } = checkMiddleware({ tokens: 1, source: 'configured' })
    await refusalOf(sendThrough(middleware).pending)
    expect(onEstimate).toHaveBeenCalledTimes(1)
    expect(onEstimate).toHaveBeenCalledWith(ESTIMATE)
  })

  it('logs the estimate at debug on every call, a refused one included', async () => {
    await sendThrough(checkMiddleware({ tokens: null, source: 'unknown' }).middleware).pending
    await refusalOf(
      sendThrough(checkMiddleware({ tokens: 1, source: 'configured' }).middleware).pending,
    )
    expect(estimateLogs()).toEqual([
      {
        providerId: 'prov-1',
        modelId: 'model-1',
        estimate: ESTIMATE,
        window: null,
        windowSource: 'unknown',
        ms: expect.any(Number),
      },
      {
        providerId: 'prov-1',
        modelId: 'model-1',
        estimate: ESTIMATE,
        window: 1,
        windowSource: 'configured',
        ms: expect.any(Number),
      },
    ])
  })

  // Reading the system content is part of the count, so the clock moves only inside it.
  it('logs how long the count took', async () => {
    let now = 10
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    const prompt: ModelPrompt = [
      {
        role: 'system',
        get content() {
          now = 25
          return SYSTEM
        },
      },
    ]
    try {
      await checkMiddleware({ tokens: null, source: 'unknown' }).middleware.wrapGenerate!({
        params: { prompt },
        model: {} as never,
        doGenerate: async () => GENERATED,
        doStream: unsent,
      })
    } finally {
      clock.mockRestore()
    }
    expect(estimateLogs()).toEqual([expect.objectContaining({ ms: 15 })])
  })

  it('attributes the estimate log to its run when given an actionId', async () => {
    const attributed = windowCheckMiddleware({
      window: { tokens: null, source: 'unknown' },
      providerId: 'prov-1',
      modelId: 'model-1',
      onEstimate: () => {},
      actionId: 'act-1',
    })
    await sendThrough(attributed).pending
    await sendThrough(checkMiddleware({ tokens: null, source: 'unknown' }).middleware).pending
    const calls = debug.mock.calls.filter(([kind]) => kind === 'provider.prompt_estimate')
    expect(calls.map((call) => call[2])).toEqual([{ actionId: 'act-1' }, undefined])
  })

  // architecture.md → Recognizing an overflow rejection.
  it.each([
    ['generate', { tokens: null, source: 'unknown' }, { window: null, windowSource: 'unknown' }],
    ['stream', { tokens: null, source: 'unknown' }, { window: null, windowSource: 'unknown' }],
    [
      'generate',
      { tokens: ESTIMATE + 1, source: 'detected' },
      { window: ESTIMATE + 1, windowSource: 'detected' },
    ],
    [
      'stream',
      { tokens: ESTIMATE + 1, source: 'detected' },
      { window: ESTIMATE + 1, windowSource: 'detected' },
    ],
  ] as const)(
    'reads a recognized overflow on %s as provider-detected, under the window %o',
    async (hook, window, known) => {
      const overflow = rejection(400, {
        error: { message: OVERFLOW_MESSAGE, type: 'exceed_context_size_error' },
      })
      const { pending } = sendThrough(checkMiddleware(window).middleware, hook, overflow)
      expect((await refusalOf(pending)).failure).toStrictEqual({
        detectedBy: 'provider',
        estimate: ESTIMATE,
        ...known,
        providerId: 'prov-1',
        modelId: 'model-1',
        detail: OVERFLOW_MESSAGE,
      })
    },
  )

  it.each(HOOKS)('rethrows any other error from the model as it is, on %s', async (hook) => {
    const failure = rejection(500, { error: { message: 'upstream exploded' } })
    const { middleware } = checkMiddleware({ tokens: ESTIMATE + 1, source: 'detected' })
    await expect(sendThrough(middleware, hook, failure).pending).rejects.toBe(failure)
  })
})

// A structured call's chain, as generateStructured builds it: the check runs last.
describe('windowCheckMiddleware last in a chain', () => {
  const SCHEMA = z.toJSONSchema(z.object({ summary: z.string() })) as JsonSchema

  function structuredCall(window: GenerationWindow) {
    const sent = new MockLanguageModelV4({ doGenerate: async () => GENERATED })
    const onEstimate = vi.fn<(estimate: number) => void>()
    const model = wrapLanguageModel({
      model: sent,
      middleware: [
        jsonResponseFormatMiddleware(SCHEMA),
        promptSchemaMiddleware(),
        windowCheckMiddleware({ window, providerId: 'prov-1', modelId: 'model-1', onEstimate }),
      ],
    })
    const call = generateText({ model, instructions: SYSTEM, prompt: USER, maxRetries: 0 })
    return { sent, onEstimate, call }
  }

  it('counts the prompt the model receives, the injected contract included', async () => {
    const { sent, onEstimate, call } = structuredCall({ tokens: null, source: 'unknown' })
    await call
    expect(sent.doGenerateCalls).toHaveLength(1)
    const estimate = onEstimate.mock.calls[0]?.[0]
    expect(estimate).toBe(countPromptTokens(sent.doGenerateCalls[0].prompt))
    expect(estimate).toBeGreaterThan(ESTIMATE)
  })

  it('refuses, unsent, a window the bare prompt fits but the contract overflows', async () => {
    const { sent, call } = structuredCall({ tokens: ESTIMATE, source: 'detected' })
    const error = await refusalOf(call)
    expect(error.failure.window).toBe(ESTIMATE)
    expect(error.failure.windowSource).toBe('detected')
    expect(error.failure.estimate).toBeGreaterThan(ESTIMATE)
    expect(sent.doGenerateCalls).toHaveLength(0)
  })
})

describe('displayEstimate', () => {
  it.each([
    [0, 0],
    [999, 999],
    [1_000, 1_000],
    [1_001, 1_100],
    [1_100, 1_100],
    [65_537, 65_600],
    [71_234, 71_300],
  ])('prints %i as %i', (tokens, shown) => {
    expect(displayEstimate(tokens)).toBe(shown)
  })
})

// architecture.md → The pre-send check: a render holding each entry's prose once and whole is priced
// from the entries' stored counts; any other render is encoded.
describe('countWithStoredProse', () => {
  beforeEach(() => {
    __clearPromptCountCache()
    countTokensSpy.mockClear()
  })

  const encoded = (text: string): boolean => countTokensSpy.mock.calls.some(([t]) => t === text)
  const PROSE = ['Rain on the river, and the ferry late.', 'Tobin poles faster.']
  const STORED = 17
  const prose = { chars: PROSE.join('').length, tokens: STORED }
  const wrap = (contents: readonly string[]): string =>
    `# Story so far\n${contents.map((c) => `\n${c}\n`).join('')}`
  const blank = wrap(PROSE.map(() => ''))

  it('counts the blank render plus the stored counts, never encoding the prose', () => {
    const text = wrap(PROSE)

    expect(countWithStoredProse(text, blank, prose, { record: false })).toBe(
      countTokens(blank) + STORED,
    )
    expect(encoded(text)).toBe(false)
  })

  it.each([
    ['doubles', wrap(PROSE.map((c) => `${c} ${c}`))],
    ['truncates', wrap(PROSE.map((c) => c.slice(0, 10)))],
    ['moves elsewhere', wrap(PROSE.map(() => ''))],
  ])('encodes a render that %s the prose', (_label, text) => {
    expect(countWithStoredProse(text, blank, prose, { record: false })).toBe(countTokens(text))
    expect(encoded(text)).toBe(true)
  })

  it('records the priced count for the check only when asked', () => {
    const text = wrap(PROSE)
    countWithStoredProse(text, blank, prose, { record: false })
    countTokensSpy.mockClear()
    countPromptTokens([{ role: 'system', content: text }])
    expect(encoded(text)).toBe(true)

    __clearPromptCountCache()
    countWithStoredProse(text, blank, prose, { record: true })
    countTokensSpy.mockClear()
    expect(countPromptTokens([{ role: 'system', content: text }])).toBe(countTokens(blank) + STORED)
    expect(encoded(text)).toBe(false)
  })

  // A render with no prose is its blank render: priced, the recorded count would land on the
  // blank's own cache entry and grow by the stored counts at each render.
  it('adds no stored count to a render that holds no prose', () => {
    const none = { chars: 0, tokens: STORED }

    expect(countWithStoredProse(blank, blank, none, { record: true })).toBe(countTokens(blank))
    expect(countWithStoredProse(blank, blank, none, { record: true })).toBe(countTokens(blank))
  })

  it('keeps an unrecorded count out of the cache, a guard miss included', () => {
    const before = __promptCountCacheChars()
    countWithStoredProse(wrap(PROSE.map((c) => `${c} ${c}`)), blank, prose, { record: false })

    expect(__promptCountCacheChars()).toBe(before)
  })
})
