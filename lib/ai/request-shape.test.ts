import { APICallError } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { fallbackClassifierSchema } from '@/lib/pipeline'

import type { ModelProfile, ModelSettings, ProviderInstance } from '../db'
import {
  captureWire,
  WIRE_MODEL_IDS,
  WIRE_TYPES,
  wireProvider,
  type CapturedRequest,
  type WireReplyOptions,
  type WireType,
} from './__tests__/wire-fixtures'
import { generateStructured, streamText, type PromptHalves } from './generate'
import { getModel } from './model'
import { resolveModelCapabilities } from './model-capabilities'
import { promptContract, schemaToTypeScriptBlock, type JsonSchema } from './prompt-schema'
import { createProviderModel } from './providers'
import { resolveModel, type ResolveModelConfig } from './resolve-model'
import { generateToolStep } from './tool-step'
import type { CallRetryError } from './transport/call-with-retry'
import type { CapabilityHint } from './transport/classify-provider-error'

// Real adapters via the registry over the capturing fetch. Default reply is a non-retryable 400
// (one send per call) whose body the capability hint tests set.
const actualResolveModel = (
  await vi.importActual<{ resolveModel: typeof resolveModel }>('./resolve-model')
).resolveModel
vi.mock('./model', () => ({ getModel: vi.fn() }))
vi.mock('./resolve-model', () => ({ resolveModel: vi.fn() }))

type Body = Record<string, unknown> & {
  system?: unknown
  messages: { role: string; content: unknown }[]
}

/** The parsed bodies the capturing fetch saw, in order. */
let bodies: Body[] = []
let requests: CapturedRequest[] = []

const rejectionOf = (message: string): unknown => ({
  type: 'error',
  error: { type: 'invalid_request_error', message },
})
let rejection = rejectionOf('captured')

function recordingFetch(type: WireType, reply: WireReplyOptions | undefined): typeof fetch {
  const wire = captureWire(type, reply ?? { reject: { status: 400, body: rejection } })
  return async (input, init) => {
    const response = await wire.fetch(input, init)
    const sent = wire.requests.at(-1)
    if (sent?.body === undefined) throw new Error(`the ${type} adapter sent no JSON body`)
    requests.push(sent)
    bodies.push(sent.body as Body)
    return response
  }
}

function useProvider(
  type: WireType,
  params: ModelSettings = {},
  opts: {
    fromOverride?: boolean
    modelId?: string
    /** Patched over wireProvider(type): cachedModels, capabilityOverrides, endpoint, customHeaders. */
    provider?: Partial<ProviderInstance>
    /** Default: a 400 carrying `rejection` as it stands when the config is built. */
    reply?: WireReplyOptions
  } = {},
): ResolveModelConfig {
  const provider = wireProvider(type, opts.provider)
  const wireFetch = recordingFetch(type, opts.reply)
  vi.mocked(getModel).mockImplementation((_providerId, modelId, options) =>
    createProviderModel(provider, modelId, { ...options, fetch: wireFetch }),
  )
  vi.mocked(resolveModel).mockReturnValue({
    ok: true,
    providerId: provider.id,
    providerType: type,
    modelId: opts.modelId ?? WIRE_MODEL_IDS[type],
    params,
    fromOverride: opts.fromOverride ?? false,
  })
  return { providers: [provider], profiles: [], assignments: {} }
}

/** The real resolveModel over `config`; getModel builds the named provider via the registry. */
function useRealResolve(
  config: ResolveModelConfig,
  type: WireType,
  reply?: WireReplyOptions,
): ResolveModelConfig {
  const wireFetch = recordingFetch(type, reply)
  vi.mocked(resolveModel).mockImplementation(actualResolveModel)
  vi.mocked(getModel).mockImplementation((providerId, modelId, options) => {
    const provider = config.providers.find((p) => p.id === providerId)
    if (provider === undefined) throw new Error(`no provider ${providerId} in the config`)
    return createProviderModel(provider, modelId, { ...options, fetch: wireFetch })
  })
  return config
}

const schema = z.object({ summary: z.string() })
const CONTRACT = `Respond strictly with JSON. The JSON should be compatible with the TypeScript type Response from the following:\n\n${schemaToTypeScriptBlock(z.toJSONSchema(schema) as JsonSchema)}`
const CLOSING = 'Output ONLY the JSON object, no other text or markdown.'
const HALVES: PromptHalves = {
  system: '# Setting\nA drowned city.',
  user: '# Story so far\nThe bell rang.',
}
const BLANK_SYSTEM: PromptHalves = { system: '', user: HALVES.user }
const EPHEMERAL = { type: 'ephemeral' }

async function narrative(
  prompt: PromptHalves,
  config: ResolveModelConfig,
  cacheSystemPrefix?: boolean,
): Promise<Body> {
  const call = streamText('narrative', {
    prompt,
    config,
    onError: () => {},
    ...(cacheSystemPrefix === undefined ? {} : { cacheSystemPrefix }),
  })
  if (!call.ok) throw new Error(`resolve failed: ${call.kind}`)
  await call.stream.consumeStream()
  return lastBody()
}

async function structured(
  prompt: PromptHalves,
  config: ResolveModelConfig,
  cacheSystemPrefix?: boolean,
): Promise<Body> {
  await generateStructured('classifier', prompt, schema, config, new AbortController().signal, {
    actionId: null,
    ...(cacheSystemPrefix === undefined ? {} : { cacheSystemPrefix }),
  })
  return lastBody()
}

function lastBody(): Body {
  expect(bodies).toHaveLength(1)
  return bodies[0]!
}

beforeEach(() => {
  bodies = []
  requests = []
  rejection = rejectionOf('captured')
})

// architecture.md → System and user halves: the halves go out as a system message and
// one user message; on anthropic the last system block as sent carries the marker.
describe('request shape', () => {
  it('(a) sends the narrative halves to anthropic as a marked system block and one user message', async () => {
    const body = await narrative(HALVES, useProvider('anthropic'), true)

    expect(body.system).toEqual([{ type: 'text', text: HALVES.system, cache_control: EPHEMERAL }])
    expect(body.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: HALVES.user }] },
    ])
  })

  it('(b) marks the system block with the contract appended on the prompt-injection path', async () => {
    const body = await structured(HALVES, useProvider('anthropic'), true)

    expect(body.system).toEqual([
      { type: 'text', text: `${HALVES.system}\n\n${CONTRACT}`, cache_control: EPHEMERAL },
    ])
    expect(body.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: `${HALVES.user}\n\n${CLOSING}` }] },
    ])
  })

  it('(c) marks the contract alone when the system half is blank', async () => {
    const body = await structured(BLANK_SYSTEM, useProvider('anthropic'), true)

    expect(body.system).toEqual([{ type: 'text', text: CONTRACT, cache_control: EPHEMERAL }])
  })

  it('(d) sends no cache control to anthropic when the call does not ask', async () => {
    const config = useProvider('anthropic')

    expect(JSON.stringify(await narrative(HALVES, config))).not.toContain('cache_control')
    bodies = []
    expect(JSON.stringify(await structured(HALVES, config))).not.toContain('cache_control')
  })

  // Pins the wire only: this adapter never sends providerOptions.anthropic, so a broken gate
  // is caught by generate.test.ts's openai-compatible case, not here.
  it('(e) sends openai-compatible a system message with no cache control, even when asked', async () => {
    const config = useProvider('openai-compatible')

    const stream = await narrative(HALVES, config, true)
    expect(stream.messages[0]).toEqual({ role: 'system', content: HALVES.system })
    expect(JSON.stringify(stream)).not.toContain('cache_control')

    bodies = []
    const call = await structured(HALVES, config, true)
    expect(call.messages[0]).toEqual({ role: 'system', content: `${HALVES.system}\n\n${CONTRACT}` })
    expect(JSON.stringify(call)).not.toContain('cache_control')
  })

  it.each(['anthropic', 'openai-compatible'] as const)(
    '(f) sends %s no system message on the force-on path with a blank system half',
    async (type) => {
      const body = await structured(
        BLANK_SYSTEM,
        useProvider(type, { structuredOutput: 'force-on' }),
        true,
      )

      expect(body.system).toBeUndefined()
      expect(body.messages.map((m) => m.role)).not.toContain('system')
    },
  )
})

// Where each wire carries a level: a body holding none of these paths sent no reasoning field.
const REASONING_PATHS: Readonly<Record<WireType, readonly string[]>> = {
  anthropic: ['thinking', 'output_config.effort'],
  openai: ['reasoning'],
  google: ['generationConfig.thinkingConfig'],
  openrouter: ['reasoning'],
  nanogpt: ['reasoning_effort'],
  'nvidia-nim': ['reasoning_effort'],
  'openai-compatible': ['reasoning_effort'],
}

// data-model.md → App settings storage: unset sends no field; a model whose reasoning capability
// resolves false gets none whatever is stored; an unknown capability sends the stored level.
describe('the reasoning level on the wire', () => {
  it.each(WIRE_TYPES)('sends %s no reasoning field when no level is set', async (type) => {
    const body = await structured(HALVES, useProvider(type))

    for (const path of REASONING_PATHS[type]) expect(body).not.toHaveProperty(path)
  })

  it.each(WIRE_TYPES)(
    'sends %s no reasoning field for a stored level when an override flags the model off',
    async (type) => {
      const modelId = WIRE_MODEL_IDS[type]
      const config = useProvider(
        type,
        { reasoning: 'high' },
        {
          provider: {
            cachedModels: [{ id: modelId, capabilities: { reasoning: true } }],
            capabilityOverrides: { [modelId]: { reasoning: false } },
          },
        },
      )

      const body = await structured(HALVES, config)

      for (const path of REASONING_PATHS[type]) expect(body).not.toHaveProperty(path)
    },
  )

  // Each type's own field for a medium level, the capability unknown.
  const MEDIUM_ON_THE_WIRE: Readonly<Record<WireType, readonly [path: string, value: unknown]>> = {
    anthropic: ['thinking', { type: 'enabled', budget_tokens: 19_200 }],
    openai: ['reasoning', { effort: 'medium', summary: 'detailed' }],
    google: ['generationConfig.thinkingConfig', { thinkingBudget: 19_661, includeThoughts: true }],
    openrouter: ['reasoning', { effort: 'medium' }],
    nanogpt: ['reasoning_effort', 'medium'],
    'nvidia-nim': ['reasoning_effort', 'medium'],
    'openai-compatible': ['reasoning_effort', 'medium'],
  }

  it.each(WIRE_TYPES)('sends %s a stored level in its own field', async (type) => {
    const [path, value] = MEDIUM_ON_THE_WIRE[type]

    const body = await structured(HALVES, useProvider(type, { reasoning: 'medium' }))

    expect(body).toHaveProperty(path, value)
  })

  // The OpenAI adapter leaves the option off a model it doesn't take as a reasoning model, and the
  // call goes through.
  it('sends gpt-4o no reasoning field for a stored level, and the call completes', async () => {
    const config = useProvider(
      'openai',
      { reasoning: 'high' },
      { modelId: 'gpt-4o', reply: { text: '{"summary":"kept"}' } },
    )

    const res = await generateStructured(
      'classifier',
      HALVES,
      schema,
      config,
      new AbortController().signal,
      { actionId: null },
    )

    expect(lastBody()).not.toHaveProperty('reasoning')
    expect(res).toMatchObject({ status: 'ok', value: { summary: 'kept' } })
  })

  // A stored none is sent even to an id that always reasons; the server decides what it does.
  it("sends a NanoGPT :thinking id a stored none as reasoning_effort 'none'", async () => {
    const config = useProvider(
      'nanogpt',
      { reasoning: 'none' },
      { modelId: 'zai-org/glm-5:thinking' },
    )

    expect(await structured(HALVES, config)).toHaveProperty('reasoning_effort', 'none')
  })
})

async function structuredFailure(config: ResolveModelConfig): Promise<CallRetryError> {
  const res = await generateStructured(
    'classifier',
    HALVES,
    schema,
    config,
    new AbortController().signal,
    { actionId: null },
  )
  if (res.status !== 'failed') throw new Error(`expected a failed call, got ${res.status}`)
  return res.error
}

async function narrativeHint(config: ResolveModelConfig): Promise<CapabilityHint | undefined> {
  let error: unknown
  const call = streamText('narrative', {
    prompt: HALVES,
    config,
    onError: (event) => {
      error = event.error
    },
  })
  if (!call.ok) throw new Error(`resolve failed: ${call.kind}`)
  await call.stream.consumeStream()
  expect(APICallError.isInstance(error)).toBe(true)
  return call.capabilityHintOf(error)
}

const REASONING: CapabilityHint = { capability: 'reasoning', matched: 'thinking' }

// generation-pipeline.md → Fatal error categories: a rejection naming a capability gets the hint
// only when the request as sent carried that capability.
describe('the capability hint', () => {
  it('hints at reasoning when an anthropic call sent a level', async () => {
    rejection = rejectionOf('thinking is not supported by this model')

    const error = await structuredFailure(useProvider('anthropic', { reasoning: 'medium' }))

    expect(lastBody().thinking).toEqual({ type: 'enabled', budget_tokens: 19_200 })
    expect(error).toMatchObject({ tier: 'provider', possibleCapabilityMismatch: REASONING })
  })

  // A stored none goes out as a field of its own (anthropic's disabled thinking), so it carries
  // reasoning too.
  it('hints at reasoning when an anthropic call sent none', async () => {
    rejection = rejectionOf('thinking is not supported by this model')

    const error = await structuredFailure(useProvider('anthropic', { reasoning: 'none' }))

    expect(lastBody().thinking).toEqual({ type: 'disabled' })
    expect(error).toMatchObject({ tier: 'provider', possibleCapabilityMismatch: REASONING })
  })

  it('hints at reasoning when an openai-compatible call sent a level', async () => {
    rejection = rejectionOf('reasoning_effort is not supported by this model')

    const error = await structuredFailure(useProvider('openai-compatible', { reasoning: 'medium' }))

    expect(lastBody().reasoning_effort).toBe('medium')
    expect(error).toMatchObject({
      tier: 'provider',
      possibleCapabilityMismatch: { capability: 'reasoning', matched: 'reasoning' },
    })
  })

  it.each(['anthropic', 'openai-compatible'] as const)(
    'gives no reasoning hint for %s with no level set',
    async (type) => {
      rejection = rejectionOf('thinking is not supported by this model')

      const error = await structuredFailure(useProvider(type))

      expect(lastBody()).not.toHaveProperty('thinking')
      expect(lastBody()).not.toHaveProperty('reasoning_effort')
      expect(error).toMatchObject({ tier: 'provider' })
      expect(error).not.toHaveProperty('possibleCapabilityMismatch')
    },
  )

  // Each adapter sends the response format its own way: anthropic never as response_format.
  it.each([
    ['anthropic', 'output_config'],
    ['openai-compatible', 'response_format'],
  ] as const)(
    'hints at structured output when a %s call sent it under force-on',
    async (type, key) => {
      rejection = rejectionOf('json_schema is not supported by this model')

      const error = await structuredFailure(useProvider(type, { structuredOutput: 'force-on' }))

      expect(lastBody()).toHaveProperty(key)
      expect(error).toMatchObject({
        possibleCapabilityMismatch: { capability: 'structuredOutput', matched: 'json_schema' },
      })
    },
  )

  // Under auto the schema goes out in the prompt, as the JSON contract.
  it('gives no structured hint under auto', async () => {
    rejection = rejectionOf('response_format is not supported by this model')

    const error = await structuredFailure(useProvider('openai-compatible'))

    expect(lastBody()).not.toHaveProperty('response_format')
    expect(error).toMatchObject({ tier: 'provider' })
    expect(error).not.toHaveProperty('possibleCapabilityMismatch')
  })

  it('hints at reasoning when an anthropic narrative sent a level', async () => {
    rejection = rejectionOf('thinking is not supported by this model')

    expect(await narrativeHint(useProvider('anthropic', { reasoning: 'medium' }))).toEqual(
      REASONING,
    )
  })

  // The dev llama.cpp router's reply for an absent model, verbatim.
  it('gives no hint for a model id naming thinking when no level is set', async () => {
    rejection = {
      error: {
        code: 400,
        message: "model 'Qwen3-30B-A3B-Thinking-2507' not found",
        type: 'invalid_request_error',
      },
    }

    expect(await narrativeHint(useProvider('openai-compatible'))).toBeUndefined()
  })

  describe('a missing model whose id names thinking, with reasoning carried', () => {
    const modelId = 'Qwen3-30B-A3B-Thinking-2507'
    const notFound = {
      error: { code: 400, message: `model '${modelId}' not found`, type: 'invalid_request_error' },
    }

    it('gives a narrative no hint', async () => {
      rejection = notFound

      const config = useProvider('openai-compatible', { reasoning: 'medium' }, { modelId })

      expect(await narrativeHint(config)).toBeUndefined()
      expect(lastBody().reasoning_effort).toBe('medium')
    })

    it('gives a structured call no hint, its custom JSON naming reasoning_effort', async () => {
      rejection = notFound

      const error = await structuredFailure(
        useProvider('openai-compatible', { customJson: { reasoning_effort: 'high' } }, { modelId }),
      )

      expect(lastBody().reasoning_effort).toBe('high')
      expect(error).toMatchObject({ tier: 'provider' })
      expect(error).not.toHaveProperty('possibleCapabilityMismatch')
    })
  })

  // carriedCapabilities reads toolCalling from the request's tools, which neither call sends.
  it.each(['tool_choice is not supported by this model', 'tools are not supported by this model'])(
    'gives no tool-calling hint for %j on a narrative or a structured call',
    async (message) => {
      rejection = rejectionOf(message)

      expect(await narrativeHint(useProvider('openai-compatible'))).toBeUndefined()
      expect(lastBody()).not.toHaveProperty('tools')

      bodies = []
      const error = await structuredFailure(useProvider('openai-compatible'))
      expect(lastBody()).not.toHaveProperty('tools')
      expect(error).toMatchObject({ tier: 'provider' })
      expect(error).not.toHaveProperty('possibleCapabilityMismatch')
    },
  )

  it('gives the narrative no structured hint: it sends no response format', async () => {
    rejection = rejectionOf('response_format is not supported by this model')

    const hint = await narrativeHint(
      useProvider('openai-compatible', { structuredOutput: 'force-on' }),
    )

    expect(lastBody()).not.toHaveProperty('response_format')
    expect(hint).toBeUndefined()
  })
})

// generation-pipeline.md → Cut-off replies → Whose setting it was: the hint's copy names the
// override's setting when the call ran on one, so the flag rides beside the hint.
describe('whose setting a hint names', () => {
  const FORCED_JSON = { structuredOutput: 'force-on' } as const

  it.each([true, false])(
    "carries fromOverride %s beside a structured call's hint",
    async (whose) => {
      rejection = rejectionOf('json_schema is not supported by this model')

      const error = await structuredFailure(
        useProvider('openai-compatible', FORCED_JSON, { fromOverride: whose }),
      )

      expect(error).toMatchObject({
        possibleCapabilityMismatch: { capability: 'structuredOutput', matched: 'json_schema' },
        fromOverride: whose,
      })
    },
  )

  it('sets no fromOverride on a rejection that gives no hint', async () => {
    rejection = rejectionOf('response_format is not supported by this model')

    const error = await structuredFailure(
      useProvider('openai-compatible', {}, { fromOverride: true }),
    )

    expect(error).not.toHaveProperty('possibleCapabilityMismatch')
    expect(error).not.toHaveProperty('fromOverride')
  })

  it("carries fromOverride beside a tool step's hint", async () => {
    rejection = rejectionOf('tools are not supported by this model')

    const res = await generateToolStep(
      'lore-mgmt',
      {
        prompt: HALVES,
        messages: [],
        tools: { lookup: { description: 'Find a row by name.', inputSchema: schema } },
        firstCall: true,
      },
      useProvider('openai-compatible', {}, { fromOverride: true }),
      new AbortController().signal,
      { actionId: null },
    )

    expect(res).toMatchObject({
      status: 'failed',
      error: { possibleCapabilityMismatch: { capability: 'toolCalling' }, fromOverride: true },
    })
  })

  // The narrative's stream error never reaches callWithRetry, so its phase reads the call's own.
  it.each([true, false])('tells the narrative phase fromOverride %s', async (whose) => {
    const call = streamText('narrative', {
      prompt: HALVES,
      config: useProvider('openai-compatible', {}, { fromOverride: whose }),
      onError: () => {},
    })
    if (!call.ok) throw new Error(`resolve failed: ${call.kind}`)
    await call.stream.consumeStream()

    expect(call.fromOverride).toBe(whose)
  })
})

// A step sends `tools` and `tool_choice`, so a rejection naming either hints at tool calling.
describe('the capability hint on a tool step', () => {
  async function stepFailure(config: ResolveModelConfig): Promise<CallRetryError> {
    const res = await generateToolStep(
      'lore-mgmt',
      {
        prompt: HALVES,
        messages: [],
        tools: { lookup: { description: 'Find a row by name.', inputSchema: schema } },
        firstCall: true,
      },
      config,
      new AbortController().signal,
      { actionId: null },
    )
    if (res.status !== 'failed') throw new Error(`expected a failed step, got ${res.status}`)
    return res.error
  }

  it.each([
    ['tool_choice is not supported by this model', 'tool_choice'],
    ['tools are not supported by this model', 'tools'],
  ] as const)('reads %j on a step as a tool-calling hint', async (message, matched) => {
    rejection = rejectionOf(message)

    const error = await stepFailure(useProvider('openai-compatible'))

    expect(lastBody()).toHaveProperty('tools')
    expect(lastBody()).toHaveProperty('tool_choice', 'auto')
    expect(error).toMatchObject({
      tier: 'provider',
      possibleCapabilityMismatch: { capability: 'toolCalling', matched },
    })
  })

  it("reads a step's custom JSON reasoning key as carried", async () => {
    rejection = rejectionOf('reasoning_effort is not supported by this model')

    const error = await stepFailure(
      useProvider('openai-compatible', { customJson: { reasoning_effort: 'high' } }),
    )

    expect(lastBody()).toHaveProperty('reasoning_effort', 'high')
    expect(error).toMatchObject({
      possibleCapabilityMismatch: { capability: 'reasoning', matched: 'reasoning' },
    })
  })
})

// Three ids through the adapter as the app builds it; the unlisted one gets no figure of the
// app's own, so it sends what 4.x picks for an id it doesn't know.
const ANTHROPIC_IDS = ['claude-3-haiku-20240307', 'claude-sonnet-5-5', 'claude-nova-1'] as const
type AnthropicId = (typeof ANTHROPIC_IDS)[number]
const BROWSER_ACCESS = 'anthropic-dangerous-direct-browser-access'

describe('Anthropic 4.x request', () => {
  function useAnthropic(
    modelId: AnthropicId,
    params: ModelSettings = {},
    endpoint?: string,
  ): ResolveModelConfig {
    return useProvider('anthropic', params, {
      modelId,
      ...(endpoint === undefined ? {} : { provider: { endpoint } }),
    })
  }

  it.each([
    ['claude-3-haiku-20240307', 'sends it', 0.7],
    ['claude-sonnet-5-5', 'drops it', undefined],
    ['claude-nova-1', 'drops it', undefined],
  ] as const)('given %s a temperature of 0.7 the request %s', async (id, _outcome, sent) => {
    const body = await structured(HALVES, useAnthropic(id, { temperature: 0.7 }))

    expect(body.temperature).toBe(sent)
  })

  it.each([
    ['claude-3-haiku-20240307', {}, 4096],
    ['claude-sonnet-5-5', {}, 128_000],
    ['claude-nova-1', {}, 128_000],
    ['claude-3-haiku-20240307', { maxOutput: 1000 }, 1000],
    ['claude-sonnet-5-5', { maxOutput: 1000 }, 1000],
    ['claude-nova-1', { maxOutput: 1000 }, 1000],
    ['claude-3-haiku-20240307', { maxOutput: 8000 }, 4096],
    ['claude-sonnet-5-5', { maxOutput: 8000 }, 8000],
    ['claude-nova-1', { maxOutput: 8000 }, 8000],
  ] as const)('sends %s under settings %j max_tokens %d', async (id, params, maxTokens) => {
    const body = await structured(HALVES, useAnthropic(id, params))

    expect(body.max_tokens).toBe(maxTokens)
  })

  it.each(['claude-sonnet-5-5', 'claude-nova-1'] as const)(
    'sends %s force-on structured output as output_config.format',
    async (id) => {
      const body = await structured(HALVES, useAnthropic(id, { structuredOutput: 'force-on' }))

      expect(body).toMatchObject({ output_config: { format: { type: 'json_schema' } } })
      expect(body).not.toHaveProperty('tools')
    },
  )

  it('sends claude-3-haiku-20240307 force-on structured output as a forced JSON tool', async () => {
    const config = useAnthropic('claude-3-haiku-20240307', { structuredOutput: 'force-on' })

    const body = await structured(HALVES, config)

    expect(body).not.toHaveProperty('output_config')
    expect(body.tools).toEqual([expect.objectContaining({ name: 'json' })])
    expect(body.tool_choice).toMatchObject({ type: 'any' })
  })

  it.each(ANTHROPIC_IDS)(
    'sends %s the browser-access header on the default host only',
    async (id) => {
      await structured(HALVES, useAnthropic(id))
      expect(requests[0]?.headers.get(BROWSER_ACCESS)).toBe('true')

      bodies = []
      requests = []
      await structured(HALVES, useAnthropic(id, {}, 'https://proxy.example.com/v1'))
      expect(requests[0]?.headers.get(BROWSER_ACCESS)).toBeNull()
    },
  )
})

const CHAT = '/chat/completions'
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash'

// The URL each adapter builds from the wire table's base, for a call and for a stream.
const SENT_URLS: Readonly<Record<WireType, { readonly call: string; readonly stream: string }>> = {
  anthropic: {
    call: 'https://api.anthropic.com/v1/messages',
    stream: 'https://api.anthropic.com/v1/messages',
  },
  openai: {
    call: 'https://api.openai.com/v1/responses',
    stream: 'https://api.openai.com/v1/responses',
  },
  google: {
    call: `${GEMINI}:generateContent`,
    stream: `${GEMINI}:streamGenerateContent?alt=sse`,
  },
  openrouter: {
    call: `https://openrouter.ai/api/v1${CHAT}`,
    stream: `https://openrouter.ai/api/v1${CHAT}`,
  },
  nanogpt: {
    call: `https://nano-gpt.com/api/v1${CHAT}`,
    stream: `https://nano-gpt.com/api/v1${CHAT}`,
  },
  'nvidia-nim': {
    call: `https://integrate.api.nvidia.com/v1${CHAT}`,
    stream: `https://integrate.api.nvidia.com/v1${CHAT}`,
  },
  'openai-compatible': {
    call: `http://127.0.0.1:9/v1${CHAT}`,
    stream: `http://127.0.0.1:9/v1${CHAT}`,
  },
}

const KEY_HEADERS = ['authorization', 'x-api-key', 'x-goog-api-key'] as const

// Where each adapter puts the provider's key (the fixture's `key-<type>`).
const SENT_KEY: Readonly<Record<WireType, readonly [(typeof KEY_HEADERS)[number], string]>> = {
  anthropic: ['x-api-key', 'key-anthropic'],
  openai: ['authorization', 'Bearer key-openai'],
  google: ['x-goog-api-key', 'key-google'],
  openrouter: ['authorization', 'Bearer key-openrouter'],
  nanogpt: ['authorization', 'Bearer key-nanogpt'],
  'nvidia-nim': ['authorization', 'Bearer key-nvidia-nim'],
  'openai-compatible': ['authorization', 'Bearer key-openai-compatible'],
}

describe('each type on the wire', () => {
  it.each(WIRE_TYPES)("sends a %s structured call to its adapter's URL", async (type) => {
    await structured(HALVES, useProvider(type))

    expect(requests.map((request) => [request.method, request.url])).toEqual([
      ['POST', SENT_URLS[type].call],
    ])
  })

  it.each(WIRE_TYPES)("streams a %s narrative from its adapter's URL", async (type) => {
    await narrative(HALVES, useProvider(type))

    expect(requests.map((request) => request.url)).toEqual([SENT_URLS[type].stream])
  })

  it.each(WIRE_TYPES)('places the %s key in its own header and no other', async (type) => {
    await structured(HALVES, useProvider(type))

    const [name, value] = SENT_KEY[type]
    const { headers, url } = requests[0]!
    expect(headers.get(name)).toBe(value)
    expect(KEY_HEADERS.filter((other) => other !== name && headers.has(other))).toEqual([])
    expect(new URL(url).searchParams.has('key')).toBe(false)
  })

  // OpenRouter's provider, called as a function, routes `openai/gpt-3.5-turbo-instruct` alone to
  // /completions.
  it('sends an openrouter instruct model to the chat route', async () => {
    const config = useProvider('openrouter', {}, { modelId: 'openai/gpt-3.5-turbo-instruct' })

    await generateStructured('classifier', HALVES, schema, config, new AbortController().signal, {
      actionId: null,
    })

    expect(requests.map((request) => request.url)).toEqual([`https://openrouter.ai/api/v1${CHAT}`])
  })
})

// architecture.md → Settings: strict types, defaults at load: a call runs on the story override's
// model and settings when one stands for its slot, else on its assigned profile's.
describe('whose model and settings a call sends', () => {
  const COMPATIBLE = wireProvider('openai-compatible')
  const PROFILE: ModelProfile = {
    id: 'prof-cls',
    kind: 'agent',
    name: 'Classifier',
    modelRef: { providerId: COMPATIBLE.id, modelId: 'profile-model' },
    temperature: 0.3,
  }
  const chain = (storyModels?: ResolveModelConfig['storyModels']): ResolveModelConfig => ({
    providers: [COMPATIBLE],
    profiles: [PROFILE],
    assignments: { classifier: PROFILE.id },
    ...(storyModels === undefined ? {} : { storyModels }),
  })

  it("sends the assigned profile's model and settings", async () => {
    const body = await structured(HALVES, useRealResolve(chain(), 'openai-compatible'))

    expect(body).toMatchObject({ model: 'profile-model', temperature: 0.3 })
  })

  it("sends the story override's model and settings over the profile's", async () => {
    const config = chain({
      classifier: { providerId: COMPATIBLE.id, modelId: 'override-model', temperature: 0.9 },
    })

    const body = await structured(HALVES, useRealResolve(config, 'openai-compatible'))

    expect(body).toMatchObject({ model: 'override-model', temperature: 0.9 })
  })
})

// architecture.md → Structured output: auto/force-off put the schema in the prompt; force-on sends
// the native form whatever the capability reads (schema converted on the strict wires).
describe('structured output per type', () => {
  type StructuredMode = NonNullable<ModelSettings['structuredOutput']>

  const NATIVE_SCHEMA = z.object({
    summary: z.string(),
    mood: z.string().optional().describe('one word'),
  })
  const NATIVE_CONTRACT = promptContract(z.toJSONSchema(NATIVE_SCHEMA) as JsonSchema)
  // NATIVE_SCHEMA as zod writes it, which anthropic and google receive.
  const ORIGINAL_SCHEMA = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    properties: {
      summary: { type: 'string' },
      mood: { type: 'string', description: 'one word' },
    },
    required: ['summary'],
    additionalProperties: false,
  }
  // NATIVE_SCHEMA as the strict wires receive it: all properties required, optional ones nullable.
  const SENT_SCHEMA = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    properties: {
      summary: { type: 'string' },
      mood: { anyOf: [{ type: 'string', description: 'one word' }, { type: 'null' }] },
    },
    required: ['summary', 'mood'],
    additionalProperties: false,
  }
  const CHAT_FORMAT = {
    type: 'json_schema',
    json_schema: { schema: SENT_SCHEMA, strict: true, name: 'response' },
  }
  // Where each wire carries its native form, and the form it sends.
  const NATIVE_FORMS: Record<WireType, { at: string[]; form: unknown }> = {
    anthropic: {
      at: ['output_config', 'format'],
      form: { type: 'json_schema', schema: ORIGINAL_SCHEMA },
    },
    openai: {
      at: ['text', 'format'],
      form: { type: 'json_schema', strict: true, name: 'response', schema: SENT_SCHEMA },
    },
    google: { at: ['generationConfig', 'responseJsonSchema'], form: ORIGINAL_SCHEMA },
    openrouter: { at: ['response_format'], form: CHAT_FORMAT },
    nanogpt: { at: ['response_format'], form: CHAT_FORMAT },
    'nvidia-nim': { at: ['response_format'], form: CHAT_FORMAT },
    'openai-compatible': { at: ['response_format'], form: CHAT_FORMAT },
  }
  const PROMPT_MODES: StructuredMode[] = ['auto', 'force-off']

  // A string as it sits inside the serialized body.
  const inBody = (text: string): string => JSON.stringify(text).slice(1, -1)

  async function structuredBody(config: ResolveModelConfig): Promise<Record<string, unknown>> {
    await generateStructured(
      'classifier',
      HALVES,
      NATIVE_SCHEMA,
      config,
      new AbortController().signal,
      { actionId: null },
    )
    expect(bodies).toHaveLength(1)
    return bodies[0]!
  }

  function expectPromptPath(type: WireType, body: Record<string, unknown>): void {
    expect(body).not.toHaveProperty(NATIVE_FORMS[type].at)
    expect(body).not.toHaveProperty('tools')
    const sent = JSON.stringify(body)
    expect(sent).toContain(inBody(NATIVE_CONTRACT.system))
    expect(sent).toContain(inBody(NATIVE_CONTRACT.closing))
  }

  function expectNativePath(type: WireType, body: Record<string, unknown>): void {
    expect(body).toHaveProperty(NATIVE_FORMS[type].at, NATIVE_FORMS[type].form)
    const sent = JSON.stringify(body)
    expect(sent).not.toContain(inBody(NATIVE_CONTRACT.system))
    expect(sent).not.toContain(inBody(NATIVE_CONTRACT.closing))
  }

  function overrideConfig(
    type: WireType,
    profile: StructuredMode,
    override: StructuredMode,
  ): ResolveModelConfig {
    const provider = wireProvider(type)
    const modelId = WIRE_MODEL_IDS[type]
    return {
      providers: [provider],
      profiles: [
        {
          id: 'prof-classifier',
          kind: 'agent',
          name: 'Classifier',
          modelRef: { providerId: provider.id, modelId },
          structuredOutput: profile,
        },
      ],
      assignments: { classifier: 'prof-classifier' },
      storyModels: {
        classifier: { providerId: provider.id, modelId, structuredOutput: override },
      },
    }
  }

  // A force-on stub over the real resolver; it speaks Anthropic's wire, so its fetch does too.
  function useForcedStub(reply?: WireReplyOptions): ResolveModelConfig {
    // ProviderInstance['type'] has no 'stub': a stub row reaches the config only through settings.
    const provider = {
      id: 'prov-stub',
      type: 'stub',
      displayName: 'Stub',
      apiKey: 'stub-key',
      favoriteModelIds: [],
    } as unknown as ProviderInstance
    const config: ResolveModelConfig = {
      providers: [provider],
      profiles: [
        {
          id: 'prof-classifier',
          kind: 'agent',
          name: 'Classifier',
          modelRef: { providerId: provider.id, modelId: 'happy' },
          structuredOutput: 'force-on',
        },
      ],
      assignments: { classifier: 'prof-classifier' },
    }
    return useRealResolve(config, 'anthropic', reply)
  }

  it.each(
    WIRE_TYPES.flatMap((type) =>
      PROMPT_MODES.map((mode): [WireType, StructuredMode] => [type, mode]),
    ),
  )(
    '%s under %s sends no native format, and its prompt carries the contract',
    async (type, mode) => {
      expectPromptPath(type, await structuredBody(useProvider(type, { structuredOutput: mode })))
    },
  )

  it.each(WIRE_TYPES)(
    "%s sends its native form under force-on, with the model's structuredOutput capability false",
    async (type) => {
      const modelId = WIRE_MODEL_IDS[type]
      const config = useProvider(
        type,
        { structuredOutput: 'force-on' },
        { provider: { capabilityOverrides: { [modelId]: { structuredOutput: false } } } },
      )
      const provider = config.providers[0]!
      expect(
        resolveModelCapabilities(provider.id, modelId, config.providers)?.structuredOutput,
      ).toBe(false)

      expectNativePath(type, await structuredBody(config))
    },
  )

  it("hands anthropic's JSON tool the schema unconverted on a model its table marks non-native", async () => {
    const body = await structuredBody(
      useProvider(
        'anthropic',
        { structuredOutput: 'force-on' },
        { modelId: 'claude-3-haiku-20240307' },
      ),
    )

    expect(body).not.toHaveProperty(['output_config', 'format'])
    expect(body.tools).toEqual([
      expect.objectContaining({ name: 'json', input_schema: ORIGINAL_SCHEMA }),
    ])
  })

  it("hands the stub's JSON tool the schema unconverted under force-on", async () => {
    const body = await structuredBody(useForcedStub())

    expect(body.tools).toEqual([
      expect.objectContaining({ name: 'json', input_schema: ORIGINAL_SCHEMA }),
    ])
  })

  async function forcedValue(config: ResolveModelConfig): Promise<unknown> {
    const res = await generateStructured(
      'classifier',
      HALVES,
      NATIVE_SCHEMA,
      config,
      new AbortController().signal,
      { actionId: null },
    )
    if (res.status !== 'ok') throw new Error(`expected ok, got ${res.status}`)
    return res.value
  }
  const WITH_NULL = '{"summary":"s","mood":null}'
  const LEFT_OUT = '{"summary":"s"}'

  // architecture.md → Structured output: the null goes on every type, unconverted ones included.
  it.each(['anthropic', 'google'] as const)(
    'parses a force-on reply on %s holding null for an optional property as one leaving it out',
    async (type) => {
      const useReply = (text: string): ResolveModelConfig =>
        useProvider(type, { structuredOutput: 'force-on' }, { reply: { text } })

      const withNull = await forcedValue(useReply(WITH_NULL))
      const leftOut = await forcedValue(useReply(LEFT_OUT))
      expect(withNull).toStrictEqual(leftOut)
    },
  )

  it('parses a force-on reply on the stub holding null for an optional property as one leaving it out', async () => {
    const withNull = await forcedValue(useForcedStub({ text: WITH_NULL }))
    const leftOut = await forcedValue(useForcedStub({ text: LEFT_OUT }))
    expect(withNull).toStrictEqual(leftOut)
  })

  // The adapter sends a schema with more than ten optional properties through its JSON tool, a
  // count the conversion would zero.
  it('sends anthropic the fallback classifier through its JSON tool on a model its table marks native', async () => {
    const config = useProvider(
      'anthropic',
      { structuredOutput: 'force-on' },
      { modelId: 'claude-sonnet-5-5' },
    )

    await generateStructured(
      'classifier',
      HALVES,
      fallbackClassifierSchema,
      config,
      new AbortController().signal,
      { actionId: null },
    )

    const body = lastBody()
    expect(body).not.toHaveProperty(['output_config', 'format'])
    expect(body.tools).toEqual([
      expect.objectContaining({
        name: 'json',
        input_schema: expect.objectContaining({ required: ['sceneEntities', 'worldTimeDelta'] }),
      }),
    ])
  })

  it('sends google the fallback classifier with its optional properties left optional', async () => {
    const config = useProvider('google', { structuredOutput: 'force-on' })

    await generateStructured(
      'classifier',
      HALVES,
      fallbackClassifierSchema,
      config,
      new AbortController().signal,
      { actionId: null },
    )

    expect(lastBody()).toHaveProperty(
      ['generationConfig', 'responseJsonSchema', 'required'],
      ['sceneEntities', 'worldTimeDelta'],
    )
  })

  it.each(WIRE_TYPES)(
    "%s sends the native form for a story override's force-on over a profile's auto",
    async (type) => {
      const config = useRealResolve(overrideConfig(type, 'auto', 'force-on'), type)

      expectNativePath(type, await structuredBody(config))
    },
  )

  it.each(WIRE_TYPES)(
    "%s puts the schema in the prompt for a story override's auto over a profile's force-on",
    async (type) => {
      const config = useRealResolve(overrideConfig(type, 'force-on', 'auto'), type)

      expectPromptPath(type, await structuredBody(config))
    },
  )
})

// patterns/model-settings.md → Fields: the call's resolved customJson merges over each type's body.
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

describe('custom JSON on the wire', () => {
  it.each(WIRE_TYPES)('sends %s its custom JSON key merged into the body', async (type) => {
    const { customJson, sent } = CUSTOM_KEY[type]

    const body = await structured(HALVES, useProvider(type, { customJson, maxOutput: 500 }))

    expect(body).toMatchObject(sent)
  })

  const provider = wireProvider('openai-compatible')
  const modelRef = { providerId: provider.id, modelId: WIRE_MODEL_IDS['openai-compatible'] }
  const chain: ResolveModelConfig = {
    providers: [provider],
    profiles: [
      {
        id: 'prof-cls',
        kind: 'agent',
        name: 'Classifier',
        modelRef,
        customJson: { top_k: 1, min_p: 0.2 },
      },
    ],
    assignments: { classifier: 'prof-cls' },
  }

  it("sends the profile's custom JSON when the story sets no override", async () => {
    const body = await structured(HALVES, useRealResolve(chain, 'openai-compatible'))

    expect(body).toMatchObject({ top_k: 1, min_p: 0.2 })
  })

  it("sends the story override's custom JSON, not the profile's", async () => {
    const overridden: ResolveModelConfig = {
      ...chain,
      storyModels: { classifier: { ...modelRef, customJson: { top_k: 9 } } },
    }

    const body = await structured(HALVES, useRealResolve(overridden, 'openai-compatible'))

    expect(body).toMatchObject({ top_k: 9 })
    expect(body).not.toHaveProperty('min_p')
  })
})

// generation-pipeline.md → Fatal error categories: a set level carries reasoning on every type,
// `none` included; carried reflects the call's options, not whether the adapter sent a field.
const REASONING_FIELD: Readonly<
  Record<
    WireType,
    {
      readonly field: (body: Record<string, unknown>) => unknown
      readonly message: string
      readonly matched: CapabilityHint['matched']
    }
  >
> = {
  anthropic: {
    field: (body) => body.thinking,
    message: 'thinking: this model does not support thinking',
    matched: 'thinking',
  },
  openai: {
    field: (body) => body.reasoning,
    message: "Unsupported parameter: 'reasoning.effort' is not supported with this model.",
    matched: 'reasoning',
  },
  google: {
    field: (body) => (body.generationConfig as Record<string, unknown> | undefined)?.thinkingConfig,
    message: 'thinkingConfig is not supported for this model',
    matched: 'thinking',
  },
  openrouter: {
    field: (body) => body.reasoning,
    message: 'reasoning is not supported by this model',
    matched: 'reasoning',
  },
  nanogpt: {
    field: (body) => body.reasoning_effort,
    message: 'reasoning_effort is not supported by this model',
    matched: 'reasoning',
  },
  'nvidia-nim': {
    field: (body) => body.reasoning_effort,
    message: 'reasoning_effort is not supported by this model',
    matched: 'reasoning',
  },
  'openai-compatible': {
    field: (body) => body.reasoning_effort,
    message: 'reasoning_effort is not supported by this model',
    matched: 'reasoning',
  },
}

describe('the reasoning hint per type', () => {
  const SET_LEVELS = WIRE_TYPES.flatMap((type) =>
    (['low', 'none'] as const).map((level) => [type, level] as const),
  )

  it.each(SET_LEVELS)('hints at reasoning on %s when the level %s was set', async (type, level) => {
    const { field, message, matched } = REASONING_FIELD[type]
    rejection = rejectionOf(message)

    const error = await structuredFailure(useProvider(type, { reasoning: level }))

    expect(field(lastBody())).toBeDefined()
    expect(error).toMatchObject({
      tier: 'provider',
      possibleCapabilityMismatch: { capability: 'reasoning', matched },
    })
  })

  it.each(WIRE_TYPES)('gives %s no reasoning hint with the level unset', async (type) => {
    const { field, message } = REASONING_FIELD[type]
    rejection = rejectionOf(message)

    const error = await structuredFailure(useProvider(type))

    expect(field(lastBody())).toBeUndefined()
    expect(error).toMatchObject({ tier: 'provider' })
    expect(error).not.toHaveProperty('possibleCapabilityMismatch')
  })

  // Anthropic's adaptive models carry the level as output_config.effort, which no other word names.
  it("hints at reasoning when Anthropic's adaptive path is refused naming effort", async () => {
    rejection = rejectionOf('output_config.effort: Input should be one of low, medium or high')

    const error = await structuredFailure(
      useProvider('anthropic', { reasoning: 'low' }, { modelId: 'claude-sonnet-4-6' }),
    )

    expect(lastBody()).toMatchObject({ output_config: { effort: 'low' } })
    expect(error).toMatchObject({
      possibleCapabilityMismatch: { capability: 'reasoning', matched: 'effort' },
    })
  })
})

// generation-pipeline.md → Fatal error categories: the call's customJson keys count, less what the
// merge drops.
describe('the capability hint from custom JSON', () => {
  const THINKING = { capability: 'reasoning', matched: 'thinking' } as const
  const ENABLE_THINKING = { chat_template_kwargs: { enable_thinking: true } }

  it('hints at reasoning from chat_template_kwargs.enable_thinking with no level set', async () => {
    rejection = rejectionOf('thinking is not supported by this model')

    const error = await structuredFailure(
      useProvider('openai-compatible', { customJson: ENABLE_THINKING }),
    )

    expect(lastBody()).toMatchObject(ENABLE_THINKING)
    expect(lastBody()).not.toHaveProperty('reasoning_effort')
    expect(error).toMatchObject({ possibleCapabilityMismatch: THINKING })
  })

  it("hints at reasoning from Gemini's nested thinkingConfig with no level set", async () => {
    rejection = rejectionOf('thinking is not supported by this model')
    const customJson = { generationConfig: { thinkingConfig: { thinkingBudget: 0 } } }

    const error = await structuredFailure(useProvider('google', { customJson }))

    expect(lastBody()).toMatchObject(customJson)
    expect(error).toMatchObject({ possibleCapabilityMismatch: THINKING })
  })

  it('hints at structured output from a response_format on the prompt path', async () => {
    rejection = rejectionOf('response_format is not supported by this model')
    const customJson = { response_format: { type: 'json_object' } }

    const error = await structuredFailure(useProvider('openai-compatible', { customJson }))

    expect(lastBody()).toMatchObject(customJson)
    expect(error).toMatchObject({
      possibleCapabilityMismatch: { capability: 'structuredOutput', matched: 'response_format' },
    })
  })

  it('gives no hint from a key the merge drops', async () => {
    rejection = rejectionOf('tool_choice is not supported by this model')

    const error = await structuredFailure(
      useProvider('openai-compatible', { customJson: { tool_choice: 'required' } }),
    )

    expect(lastBody()).not.toHaveProperty('tool_choice')
    expect(error).toMatchObject({ tier: 'provider' })
    expect(error).not.toHaveProperty('possibleCapabilityMismatch')
  })

  it("hints at reasoning on a narrative from the call's custom JSON", async () => {
    rejection = rejectionOf('thinking is not supported by this model')

    expect(
      await narrativeHint(useProvider('openai-compatible', { customJson: ENABLE_THINKING })),
    ).toEqual(THINKING)
  })
})
