import { APICallError } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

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
import { schemaToTypeScriptBlock, type JsonSchema } from './prompt-schema'
import { createProviderModel } from './providers'
import { resolveModel, type ResolveModelConfig } from './resolve-model'
import { generateToolStep } from './tool-step'
import type { CallRetryError } from './transport/call-with-retry'
import type { CapabilityHint } from './transport/classify-provider-error'

// Each type's real adapter, built through the registry over the fixture's capturing fetch. By
// default every call answers a 400 (non-retryable, so each call sends exactly once), whose body
// the capability hint tests set.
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

/** The real resolveModel over `config`; getModel builds the provider it names through the registry. */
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
  it('hints at reasoning when an anthropic call sent its thinking setting', async () => {
    rejection = rejectionOf('thinking is not supported by this model')

    const error = await structuredFailure(useProvider('anthropic', { thinking: 2048 }))

    expect(lastBody().thinking).toEqual({ type: 'enabled', budget_tokens: 2048 })
    expect(error).toMatchObject({ tier: 'provider', possibleCapabilityMismatch: REASONING })
  })

  // The anthropic adapter sends a disabled setting as such; only an enabled one carries reasoning.
  it('gives no reasoning hint for anthropic with thinking disabled', async () => {
    rejection = rejectionOf('thinking is not supported by this model')

    const error = await structuredFailure(useProvider('anthropic', { thinking: 0 }))

    expect(lastBody().thinking).toEqual({ type: 'disabled' })
    expect(error).toMatchObject({ tier: 'provider' })
    expect(error).not.toHaveProperty('possibleCapabilityMismatch')
  })

  // No setting sends no `thinking` field; openai-compatible never gets one.
  it.each([
    ['anthropic with no thinking setting', 'anthropic', {}],
    ['openai-compatible with a thinking budget', 'openai-compatible', { thinking: 2048 }],
  ] as const)('gives no reasoning hint for %s', async (_label, type, params) => {
    rejection = rejectionOf('thinking is not supported by this model')

    const error = await structuredFailure(useProvider(type, params))

    expect(lastBody()).not.toHaveProperty('thinking')
    expect(error).toMatchObject({ tier: 'provider' })
    expect(error).not.toHaveProperty('possibleCapabilityMismatch')
  })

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

  it('hints at reasoning when an anthropic narrative sent its thinking setting', async () => {
    rejection = rejectionOf('thinking is not supported by this model')

    expect(await narrativeHint(useProvider('anthropic', { thinking: 2048 }))).toEqual(REASONING)
  })

  // The dev llama.cpp router's reply for an absent model, verbatim.
  it('gives no hint for a model id naming thinking when no thinking setting went out', async () => {
    rejection = {
      error: {
        code: 400,
        message: "model 'Qwen3-30B-A3B-Thinking-2507' not found",
        type: 'invalid_request_error',
      },
    }

    expect(
      await narrativeHint(useProvider('openai-compatible', { thinking: 2048 })),
    ).toBeUndefined()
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

  it.each([
    [
      'claude-3-haiku-20240307',
      'max output 1000',
      1000,
      { type: 'enabled', budget_tokens: 2048 },
      3048,
    ],
    ['claude-sonnet-5-5', 'max output 1000', 1000, { type: 'adaptive' }, 1000],
    ['claude-nova-1', 'max output 1000', 1000, { type: 'enabled', budget_tokens: 2048 }, 3048],
    [
      'claude-3-haiku-20240307',
      'no max output',
      undefined,
      { type: 'enabled', budget_tokens: 2048 },
      4096,
    ],
    ['claude-sonnet-5-5', 'no max output', undefined, { type: 'adaptive' }, 128_000],
    [
      'claude-nova-1',
      'no max output',
      undefined,
      { type: 'enabled', budget_tokens: 2048 },
      130_048,
    ],
  ] as const)(
    'sends %s a 2048 thinking budget under %s with the thinking and max_tokens that model takes',
    async (id, _label, maxOutput, thinking, maxTokens) => {
      const params = { thinking: 2048, ...(maxOutput === undefined ? {} : { maxOutput }) }

      const body = await structured(HALVES, useAnthropic(id, params))

      expect(body.thinking).toEqual(thinking)
      expect(body.max_tokens).toBe(maxTokens)
    },
  )

  it.each([
    ['claude-3-haiku-20240307', { type: 'disabled' }],
    ['claude-sonnet-5-5', { type: 'between_tools' }],
    ['claude-nova-1', { type: 'disabled' }],
  ] as const)('sends %s a disabled thinking setting as %j', async (id, thinking) => {
    const body = await structured(HALVES, useAnthropic(id, { thinking: 0 }))

    expect(body.thinking).toEqual(thinking)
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
