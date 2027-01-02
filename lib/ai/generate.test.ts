import { APICallError, type LanguageModelMiddleware } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { z } from 'zod'

import { logger, type Logger } from '@/lib/diagnostics'

import { REASONING_LEVELS, type ModelSettings, type ProviderInstance } from '../db'
import { captureWire, wireProvider } from './__tests__/wire-fixtures'
import { describeContextWindow, type ContextWindowFailure } from './context-window'
import {
  buildCallSettings,
  describeCallRetryError,
  generateStructured,
  marksSystemPrefix,
  parseStructured,
  profileTimeoutMs,
  streamText,
  type PromptHalves,
  type StructuredCallOptions,
  withMiddleware,
} from './generate'
import { getModel } from './model'
import { GOOGLE_SAFETY_SETTINGS } from './provider-options'
import { createProviderModel } from './providers'
import { resolveModel, type ResolveModelConfig } from './resolve-model'
import { runProviderCall, streamProviderCall } from './transport/provider-call'

// Model resolution defaults to the REAL resolver (streamText's tests assert the
// full resolve → call-settings mapping); the generateStructured describe swaps
// in a canned resolution per test via beforeEach. Store-backed model lookup and
// provider I/O are always faked.
const actualResolveModel = (
  await vi.importActual<{ resolveModel: typeof resolveModel }>('./resolve-model')
).resolveModel
const actualRunProviderCall = (
  await vi.importActual<{ runProviderCall: typeof runProviderCall }>('./transport/provider-call')
).runProviderCall
vi.mock('./resolve-model', async (orig) => {
  const actual = await orig<Record<string, unknown>>()
  return { ...actual, resolveModel: vi.fn(actual.resolveModel as typeof resolveModel) }
})
vi.mock('./model', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getModel: vi.fn(() => ({}) as never),
}))
vi.mock('./transport/provider-call', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  runProviderCall: vi.fn(() => Promise.resolve({ text: '{"description":"A tale."}' })),
  streamProviderCall: vi.fn(() => ({ textStream: (async function* () {})() })),
}))

const schema = z.object({ description: z.string() })

const PROMPT = { system: '', user: 'build prompt text' }

const structuredProvider = {
  id: 'p',
  type: 'openai-compatible' as const,
  displayName: 'Local',
  apiKey: 'key',
  favoriteModelIds: [],
}

const STRUCTURED_CFG = {
  providers: [structuredProvider],
  profiles: [],
  assignments: { 'wizard-assist': 'prof' },
}

const provider = {
  id: 'prov-1',
  type: 'anthropic' as const,
  displayName: 'Anthropic',
  apiKey: 'key',
  favoriteModelIds: [],
}

const STREAM_CFG = {
  providers: [provider],
  profiles: [
    {
      id: 'prof-narrative',
      kind: 'narrative' as const,
      name: 'Narrative',
      modelRef: { providerId: provider.id, modelId: 'model-1' },
      temperature: 0.7,
      maxOutput: 2048,
      reasoning: 'medium' as const,
      timeout: 45,
    },
  ],
  assignments: {},
}

describe('buildCallSettings', () => {
  // The timeout stays out: the SDK would build AbortSignal.timeout, which React Native lacks.
  it('maps every profile parameter but the timeout to its SDK option', () => {
    expect(
      buildCallSettings(
        { temperature: 0.7, maxOutput: 2048, reasoning: 'medium', timeout: 45 },
        'anthropic',
        undefined,
      ),
    ).toEqual({ temperature: 0.7, maxOutputTokens: 2048, reasoning: 'medium' })
  })

  // data-model.md → App settings storage: a stored `none` is sent, like any other level.
  it.each(REASONING_LEVELS)('sends a stored %s to a model flagged on or unknown', (level) => {
    expect(buildCallSettings({ reasoning: level }, 'openai-compatible', true)).toEqual({
      reasoning: level,
    })
    expect(buildCallSettings({ reasoning: level }, 'openai-compatible', undefined)).toEqual({
      reasoning: level,
    })
  })

  it('sends no level to a model whose reasoning capability resolves false', () => {
    expect(buildCallSettings({ temperature: 0.5, reasoning: 'high' }, 'anthropic', false)).toEqual({
      temperature: 0.5,
    })
  })

  it('maps an empty params object to no options', () => {
    expect(buildCallSettings({}, 'anthropic', true)).toEqual({})
  })
})

// tech-stack.md → Vercel AI SDK: OpenAI's store: false and Google's safety settings ride every
// call; OpenRouter's adapter takes the level only through its own option.
describe('buildCallSettings · provider options', () => {
  it('sends openai store: false on every call', () => {
    expect(buildCallSettings({}, 'openai', undefined)).toEqual({
      providerOptions: { openai: { store: false } },
    })
    expect(buildCallSettings({ reasoning: 'high' }, 'openai', undefined)).toEqual({
      reasoning: 'high',
      providerOptions: { openai: { store: false } },
    })
  })

  it('sends google its safety settings on every call, and asks for thoughts beside a level', () => {
    const safety = { safetySettings: GOOGLE_SAFETY_SETTINGS }
    expect(buildCallSettings({}, 'google', undefined)).toEqual({
      providerOptions: { google: safety },
    })
    expect(buildCallSettings({ reasoning: 'none' }, 'google', undefined)).toEqual({
      reasoning: 'none',
      providerOptions: { google: safety },
    })
    expect(buildCallSettings({ reasoning: 'low' }, 'google', undefined)).toEqual({
      reasoning: 'low',
      providerOptions: { google: { ...safety, thinkingConfig: { includeThoughts: true } } },
    })
    expect(buildCallSettings({ reasoning: 'low' }, 'google', false)).toEqual({
      providerOptions: { google: safety },
    })
  })

  it('sends openrouter its own reasoning option beside the top-level one, when a level goes out', () => {
    expect(buildCallSettings({}, 'openrouter', undefined)).toEqual({})
    expect(buildCallSettings({ reasoning: 'none' }, 'openrouter', undefined)).toEqual({
      reasoning: 'none',
      providerOptions: { openrouter: { reasoning: { effort: 'none' } } },
    })
    expect(buildCallSettings({ reasoning: 'max' }, 'openrouter', false)).toEqual({})
  })

  it.each(['anthropic', 'nanogpt', 'nvidia-nim', 'openai-compatible'] as const)(
    'sends %s no provider options',
    (type) => {
      expect(buildCallSettings({ reasoning: 'high' }, type, undefined)).toEqual({
        reasoning: 'high',
      })
    },
  )
})

describe('profileTimeoutMs', () => {
  it('reads seconds as milliseconds', () => {
    expect(profileTimeoutMs(45)).toBe(45_000)
  })

  // A timer fires at once on 0 and on a non-finite delay.
  it.each([0, -30, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined])(
    'reads an invalid timeout (%s) as none',
    (timeout) => {
      expect(profileTimeoutMs(timeout)).toBeUndefined()
    },
  )

  it("caps a huge timeout at setTimeout's largest delay", () => {
    expect(profileTimeoutMs(9_999_999)).toBe(2_147_483_647)
  })
})

describe('streamText', () => {
  beforeEach(() => {
    vi.mocked(resolveModel).mockImplementation(actualResolveModel)
  })

  it('resolves the target; streams both halves verbatim with the mapped options', () => {
    const onError = () => {}
    const signal = new AbortController().signal
    const untimed = {
      ...STREAM_CFG,
      profiles: STREAM_CFG.profiles.map(({ timeout: _, ...profile }) => profile),
    }

    const result = streamText('narrative', {
      prompt: { system: ' S\n', user: ' P\n' },
      config: untimed,
      abortSignal: signal,
      actionId: 'act_1',
      onError,
    })

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.modelId).toBe('model-1')
    expect(streamProviderCall).toHaveBeenCalledWith({
      // Wrapped even with no cache marker: the window check rides every stream.
      model: expect.objectContaining({ doStream: expect.any(Function) }),
      instructions: ' S\n',
      prompt: ' P\n',
      abortSignal: signal,
      onError,
      onEnd: expect.any(Function),
      temperature: 0.7,
      maxOutputTokens: 2048,
      reasoning: 'medium',
    })
  })

  // data-model.md → App settings storage: a model flagged off for reasoning gets no level, read
  // for the model the call resolved to, a story override's included.
  it("sends the level unless the call's own model is flagged off for reasoning", () => {
    const flagged = {
      ...provider,
      cachedModels: [
        { id: 'model-1', capabilities: { reasoning: true } },
        { id: 'model-2', capabilities: { reasoning: false } },
      ],
    }
    const config = {
      ...STREAM_CFG,
      providers: [flagged],
      profiles: STREAM_CFG.profiles.map(({ timeout: _, ...profile }) => profile),
    }

    streamText('narrative', { prompt: PROMPT, config })
    expect(vi.mocked(streamProviderCall).mock.lastCall?.[0]).toMatchObject({ reasoning: 'medium' })

    streamText('narrative', {
      prompt: PROMPT,
      config: {
        ...config,
        storyModels: {
          narrative: { providerId: provider.id, modelId: 'model-2', reasoning: 'medium' },
        },
      },
    })
    expect(vi.mocked(streamProviderCall).mock.lastCall?.[0]).not.toHaveProperty('reasoning')
  })

  // generation-pipeline.md → Cut-off replies: the narrative's cause rule needs the profile's limit.
  it("returns the profile's max output, and undefined when it sets none", () => {
    const untimed = STREAM_CFG.profiles.map(({ timeout: _, ...profile }) => profile)
    const set = streamText('narrative', {
      prompt: PROMPT,
      config: { ...STREAM_CFG, profiles: untimed },
    })
    const unset = streamText('narrative', {
      prompt: PROMPT,
      config: {
        ...STREAM_CFG,
        profiles: untimed.map(({ maxOutput: _, ...profile }) => profile),
      },
    })

    expect(set.ok && set.maxOutput).toBe(2048)
    expect(unset.ok).toBe(true)
    if (unset.ok) expect(unset.maxOutput).toBeUndefined()
  })

  describe("a profile's timeout", () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    const streamed = (abortSignal?: AbortSignal) => {
      vi.mocked(streamProviderCall).mockClear()
      const result = streamText('narrative', {
        prompt: PROMPT,
        config: STREAM_CFG,
        ...(abortSignal ? { abortSignal } : {}),
      })
      const call = vi.mocked(streamProviderCall).mock.calls.at(-1)?.[0]
      if (!result.ok || call === undefined) throw new Error('expected a stream')
      return { result, call }
    }

    it('bounds the stream with its own signal, never the SDK option', () => {
      const { result, call } = streamed()

      expect(call).not.toHaveProperty('timeout')
      expect(result.timeoutMs).toBe(45_000)
      vi.advanceTimersByTime(44_999)
      expect(call.abortSignal?.aborted).toBe(false)
      expect(result.timedOut()).toBe(false)
      vi.advanceTimersByTime(1)
      expect(call.abortSignal?.aborted).toBe(true)
      expect(result.timedOut()).toBe(true)
    })

    it('reads a cancel as no timeout, and a finished stream disarms the bound', () => {
      const controller = new AbortController()
      const cancelled = streamed(controller.signal)
      controller.abort()
      expect(cancelled.call.abortSignal?.aborted).toBe(true)
      expect(cancelled.result.timedOut()).toBe(false)

      const finished = streamed()
      finished.call.onEnd?.({} as never)
      vi.advanceTimersByTime(45_000)
      expect(finished.call.abortSignal?.aborted).toBe(false)
      expect(finished.result.timedOut()).toBe(false)
    })

    it('disarms the bound when the stream reports an abort', () => {
      const { result, call } = streamed()
      call.onAbort?.({ callId: 'call-1', steps: [] })
      vi.advanceTimersByTime(45_000)
      expect(call.abortSignal?.aborted).toBe(false)
      expect(result.timedOut()).toBe(false)
    })

    // The SDK calls onError for each error part and keeps the stream open, so a stall can follow.
    it("keeps the bound armed through an error part, still handing it to the caller's onError", () => {
      const onError = vi.fn()
      vi.mocked(streamProviderCall).mockClear()
      const result = streamText('narrative', { prompt: PROMPT, config: STREAM_CFG, onError })
      const call = vi.mocked(streamProviderCall).mock.calls.at(-1)?.[0]
      if (!result.ok || call === undefined) throw new Error('expected a stream')

      const error = new Error('bad chunk')
      call.onError?.({ error })
      expect(onError).toHaveBeenCalledWith({ error })
      vi.advanceTimersByTime(45_000)
      expect(call.abortSignal?.aborted).toBe(true)
      expect(result.timedOut()).toBe(true)
    })
  })

  // generation-pipeline.md → Two retry tiers: the prose streams live under Stop, with no limit.
  it('arms no bound on a stream when the settings set no timeout, so it runs past 300000 ms', () => {
    vi.useFakeTimers()
    try {
      const untimed = {
        ...STREAM_CFG,
        profiles: STREAM_CFG.profiles.map(({ timeout: _, ...profile }) => profile),
      }
      const controller = new AbortController()
      vi.mocked(streamProviderCall).mockClear()

      const result = streamText('narrative', {
        prompt: PROMPT,
        config: untimed,
        abortSignal: controller.signal,
      })
      const call = vi.mocked(streamProviderCall).mock.calls.at(-1)?.[0]
      if (!result.ok || call === undefined) throw new Error('expected a stream')

      expect(result.timeoutMs).toBeUndefined()
      expect(call.abortSignal).toBe(controller.signal)
      expect(vi.getTimerCount()).toBe(0)
      vi.advanceTimersByTime(300_001)
      expect(result.timedOut()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  // architecture.md → System and user halves: providers reject an empty system message.
  it.each(['', ' \n '])('sends no system message for a blank system half (%j)', (system) => {
    vi.mocked(streamProviderCall).mockClear()

    streamText('narrative', { prompt: { system, user: 'P' }, config: STREAM_CFG })

    expect(streamProviderCall).toHaveBeenCalledOnce()
    const call = vi.mocked(streamProviderCall).mock.calls.at(-1)?.[0]
    expect(call).not.toHaveProperty('instructions')
    expect(call).not.toHaveProperty('system')
    expect(call).toHaveProperty('prompt', 'P')
  })

  it('returns the resolve failure without calling the provider', () => {
    vi.mocked(streamProviderCall).mockClear()

    const result = streamText('narrative', {
      prompt: { system: 'S', user: 'P' },
      config: { ...STREAM_CFG, profiles: [] },
    })

    expect(result).toEqual({ ok: false, kind: 'no-profile-assigned', target: 'narrative' })
    expect(streamProviderCall).not.toHaveBeenCalled()
  })
})

describe('parseStructured', () => {
  it('parses strict JSON', () => {
    expect(parseStructured('{"description":"Hi"}', schema)).toEqual({ description: 'Hi' })
  })
  it('recovers via jsonrepair (trailing comma)', () => {
    expect(parseStructured('{"description":"Hi",}', schema).description).toBe('Hi')
  })
  it('recovers via jsonrepair (markdown fence)', () => {
    expect(parseStructured('```json\n{"description":"Hi"}\n```', schema).description).toBe('Hi')
  })
  it('throws on malformed-beyond-repair output', () => {
    expect(() => parseStructured('not json at all <<<', schema)).toThrow()
  })
  it('throws when valid JSON fails schema validation', () => {
    expect(() => parseStructured('{"wrong":1}', schema)).toThrow()
  })
  it('restores a key that lost its end quote, at any depth', () => {
    const nested = z.object({ items: z.array(z.object({ name: z.string(), turn: z.string() })) })
    const raw = '{"items": [{"name: "Brann", "turn":"t2"}, {"name:"Maela", "turn": "t4"}]}'
    expect(parseStructured(raw, nested)).toEqual({
      items: [
        { name: 'Brann', turn: 't2' },
        { name: 'Maela', turn: 't4' },
      ],
    })
  })
  it('keeps a key the object already has over a restored one', () => {
    expect(parseStructured('{"description": "Hi", "description: "No"}', schema).description).toBe(
      'Hi',
    )
  })
  it('leaves a strict document’s keys alone', () => {
    expect(parseStructured('{"a:": 1}', z.record(z.string(), z.number()))).toEqual({ 'a:': 1 })
  })

  describe('a pretty-printed key that lost its closing quote', () => {
    const entry = z.object({
      ref: z.string(),
      severity: z.number(),
      icon: z.string(),
      name: z.string(),
      placements: z.array(z.string()),
      tags: z.array(z.string()),
    })
    // The tag opens like a key, but the schema names no `warning`: it stays a string.
    const base = [
      '{',
      '  "ref": "c1",',
      '  "severity": 0.5,',
      '  "icon": "swords",',
      '  "name": "",',
      '  "placements": [],',
      '  "tags": [',
      '    "warning: hot"',
      '  ]',
      '}',
    ].join('\n')
    it.each([
      ['the value still quoted', '"ref": "c1",', '"ref: "c1",'],
      ['no space after the colon', '"ref": "c1",', '"ref:"c1",'],
      ['no closing quote at all', '"severity": 0.5,', '"severity: 0.5,'],
      ['the quote after a JSON value', '"placements": [],', '"placements: []",'],
      ['the quote after a bare word', '"icon": "swords",', '"icon: swords",'],
      ['the quote after nothing', '"name": "",', '"name: ",'],
      ['a value opening on the line', '"tags": [', '"tags: ['],
      ['a stray colon inside the quotes', '"icon": "swords",', '"icon:": "swords",'],
    ])('restores it with %s', (_, valid, slipped) => {
      expect(base).toContain(valid)
      expect(parseStructured(base.replace(valid, slipped), entry)).toEqual(JSON.parse(base))
    })
    it('restores a stray colon in a reply another slip sends to jsonrepair', () => {
      const raw = base
        .replace('"icon": "swords",', '"icon:": "swords",')
        .replace('"severity": 0.5,', '"severity: 0.5,')
      expect(parseStructured(raw, entry)).toEqual(JSON.parse(base))
    })
  })
})

describe('generateStructured', () => {
  beforeEach(() => {
    vi.mocked(resolveModel).mockImplementation(() => ({
      ok: true,
      providerId: structuredProvider.id,
      providerType: structuredProvider.type,
      modelId: 'm',
      params: {},
      fromOverride: false,
    }))
    vi.mocked(runProviderCall).mockImplementation(() =>
      Promise.resolve({ text: '{"description":"A tale."}' } as never),
    )
  })

  it('resolves the target, calls the provider, and parses structured output', async () => {
    const res = await generateStructured(
      'wizard-assist',
      PROMPT,
      schema,
      STRUCTURED_CFG,
      new AbortController().signal,
      { actionId: null },
    )
    expect(res).toEqual({ status: 'ok', value: { description: 'A tale.' }, recoverable: [] })
  })

  // observability.md → actionId threading: the model's fetch capture links to the run's action;
  // the registry builds from the call's resolved settings.
  it("builds the model with the call's settings and the run's action id, and none outside a run", async () => {
    const params = { temperature: 0.4 }
    vi.mocked(resolveModel).mockImplementation(() => ({
      ok: true,
      providerId: structuredProvider.id,
      providerType: structuredProvider.type,
      modelId: 'm',
      params,
      fromOverride: false,
    }))
    vi.mocked(getModel).mockClear()
    await generateStructured(
      'wizard-assist',
      PROMPT,
      schema,
      STRUCTURED_CFG,
      new AbortController().signal,
      { actionId: 'act_1' },
    )
    await generateStructured(
      'wizard-assist',
      PROMPT,
      schema,
      STRUCTURED_CFG,
      new AbortController().signal,
      { actionId: null },
    )
    expect(vi.mocked(getModel).mock.calls.map((call) => call[2])).toEqual([
      { settings: params, actionId: 'act_1' },
      { settings: params, actionId: undefined },
    ])
    const handed = vi.mocked(getModel).mock.calls.map((call) => call[3])
    expect(handed).toHaveLength(2)
    for (const providers of handed) expect(providers).toBe(STRUCTURED_CFG.providers)
  })

  // generation-pipeline.md → Two retry tiers: every arm carries the attempts it retried.
  it('returns the parse retry it recovered from beside the value', async () => {
    vi.mocked(runProviderCall)
      .mockResolvedValueOnce({ text: 'not json <<<' } as never)
      .mockResolvedValueOnce({ text: '{"description":"A tale."}' } as never)
    const res = await generateStructured(
      'wizard-assist',
      PROMPT,
      schema,
      STRUCTURED_CFG,
      new AbortController().signal,
      { actionId: null },
    )
    expect(res).toEqual({
      status: 'ok',
      value: { description: 'A tale.' },
      recoverable: [{ tier: 'parse', detail: expect.any(String), attempt: 0 }],
    })
  })

  it('returns the attempts it retried before failing', async () => {
    vi.mocked(runProviderCall).mockResolvedValue({ text: 'not json <<<' } as never)
    const res = await generateStructured(
      'wizard-assist',
      PROMPT,
      schema,
      STRUCTURED_CFG,
      new AbortController().signal,
      { actionId: null },
    )
    expect(res).toEqual({
      status: 'failed',
      error: { tier: 'parse', detail: expect.any(String), attempt: 1 },
      recoverable: [{ tier: 'parse', detail: expect.any(String), attempt: 0 }],
    })
  })

  it('returns an aborted call with the attempts it retried, none before its first', async () => {
    const controller = new AbortController()
    controller.abort()
    const res = await generateStructured(
      'wizard-assist',
      PROMPT,
      schema,
      STRUCTURED_CFG,
      controller.signal,
      { actionId: null },
    )
    expect(res).toEqual({ status: 'aborted', recoverable: [] })
  })

  it('returns the parse retry a call recovered from before it was aborted mid-flight', async () => {
    const controller = new AbortController()
    vi.mocked(runProviderCall)
      .mockResolvedValueOnce({ text: 'not json <<<' } as never)
      .mockImplementationOnce(async () => {
        controller.abort()
        throw new Error('aborted')
      })
    const res = await generateStructured(
      'wizard-assist',
      PROMPT,
      schema,
      STRUCTURED_CFG,
      controller.signal,
      { actionId: null },
    )
    expect(res).toEqual({
      status: 'aborted',
      recoverable: [{ tier: 'parse', detail: expect.any(String), attempt: 0 }],
    })
  })

  async function sentProviderCall(prompt: PromptHalves) {
    vi.mocked(runProviderCall).mockClear()
    await generateStructured(
      'wizard-assist',
      prompt,
      schema,
      STRUCTURED_CFG,
      new AbortController().signal,
      { actionId: null },
    )
    expect(runProviderCall).toHaveBeenCalledOnce()
    return vi.mocked(runProviderCall).mock.calls.at(-1)?.[0]
  }

  it('passes both halves verbatim: system as instructions, user as the prompt', async () => {
    const call = await sentProviderCall({ system: ' S\n', user: ' P\n' })
    expect(call).toHaveProperty('instructions', ' S\n')
    expect(call).not.toHaveProperty('system')
    expect(call).toHaveProperty('prompt', ' P\n')
  })

  it.each(['', ' \n '])('sends no instructions for a blank system half (%j)', async (system) => {
    const call = await sentProviderCall({ system, user: 'P' })
    expect(call).not.toHaveProperty('instructions')
    expect(call).not.toHaveProperty('system')
    expect(call).toHaveProperty('prompt', 'P')
  })

  it('applies resolved profile params to the provider call', async () => {
    vi.mocked(resolveModel).mockReturnValueOnce({
      ok: true,
      providerId: structuredProvider.id,
      providerType: structuredProvider.type,
      modelId: 'm',
      params: { temperature: 0.5, maxOutput: 100 },
      fromOverride: false,
    })
    await generateStructured(
      'wizard-assist',
      PROMPT,
      schema,
      STRUCTURED_CFG,
      new AbortController().signal,
      { actionId: null },
    )
    expect(runProviderCall).toHaveBeenCalledWith(
      expect.objectContaining({ temperature: 0.5, maxOutputTokens: 100 }),
    )
  })

  it("bounds each attempt by the profile's timeout, retrying the first as a timeout", async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(resolveModel).mockReturnValueOnce({
        ok: true,
        providerId: structuredProvider.id,
        providerType: structuredProvider.type,
        modelId: 'm',
        params: { timeout: 30 },
        fromOverride: false,
      })
      const attempts: AbortSignal[] = []
      vi.mocked(runProviderCall).mockImplementation(({ abortSignal }) => {
        if (abortSignal === undefined) throw new Error('expected a bound')
        attempts.push(abortSignal)
        return new Promise((_, reject) => {
          abortSignal.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
        })
      })
      const outer = new AbortController()

      const pending = generateStructured(
        'wizard-assist',
        PROMPT,
        schema,
        STRUCTURED_CFG,
        outer.signal,
        { actionId: null },
      )
      await vi.advanceTimersByTimeAsync(29_999)
      expect(attempts.map((signal) => signal.aborted)).toEqual([false])
      await vi.advanceTimersByTimeAsync(31_000)

      const timeout = {
        tier: 'provider',
        reason: 'timeout',
        detail: 'wizard-assist: timeout after 30000ms',
      }
      expect(await pending).toEqual({ status: 'failed', error: timeout, recoverable: [timeout] })
      expect(attempts.map((signal) => signal.aborted)).toEqual([true, true])
      expect(outer.signal.aborted).toBe(false)
      expect(vi.mocked(runProviderCall).mock.calls[0]?.[0]).not.toHaveProperty('timeout')
    } finally {
      vi.useRealTimers()
    }
  })

  // Left armed, a bound would hold a timer per attempt and a listener on the caller's signal.
  it("disarms an attempt's bound once the attempt settles", async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(resolveModel).mockReturnValueOnce({
        ok: true,
        providerId: structuredProvider.id,
        providerType: structuredProvider.type,
        modelId: 'm',
        params: { timeout: 30 },
        fromOverride: false,
      })
      const attempts: AbortSignal[] = []
      vi.mocked(runProviderCall).mockImplementation(({ abortSignal }) => {
        if (abortSignal === undefined) throw new Error('expected a bound')
        attempts.push(abortSignal)
        return Promise.resolve({ text: '{"description":"A tale."}' } as never)
      })
      const outer = new AbortController()

      const res = await generateStructured(
        'wizard-assist',
        PROMPT,
        schema,
        STRUCTURED_CFG,
        outer.signal,
        { actionId: null },
      )

      expect(res.status).toBe('ok')
      expect(vi.getTimerCount()).toBe(0)
      outer.abort()
      expect(attempts.map((signal) => signal.aborted)).toEqual([false])
    } finally {
      vi.useRealTimers()
    }
  })

  // generation-pipeline.md → Two retry tiers: 300 s per attempt when the settings set no timeout.
  describe('the per-attempt bound', () => {
    const TIMEOUT = {
      tier: 'provider',
      reason: 'timeout',
      detail: 'classifier: timeout after 300000ms',
    } as const
    // Each attempt's signal, in call order.
    let attempts: AbortSignal[] = []

    beforeEach(() => {
      vi.useFakeTimers()
      // Reset, not cleared: an unconsumed once-implementation would leak into the next case.
      vi.mocked(runProviderCall).mockReset()
      attempts = []
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    // Stalls until the attempt's signal aborts, then rejects as an aborted fetch does.
    const stall = ({ abortSignal }: { abortSignal?: AbortSignal }): Promise<never> => {
      if (abortSignal === undefined) throw new Error('expected a bound')
      attempts.push(abortSignal)
      return new Promise((_resolve, reject) => {
        const abort = () => reject(new DOMException('aborted', 'AbortError'))
        if (abortSignal.aborted) abort()
        else abortSignal.addEventListener('abort', abort, { once: true })
      })
    }
    const answer = ({ abortSignal }: { abortSignal?: AbortSignal }): Promise<never> => {
      if (abortSignal === undefined) throw new Error('expected a bound')
      attempts.push(abortSignal)
      return Promise.resolve({ text: '{"description":"A tale."}' } as never)
    }
    const classify = (signal: AbortSignal = new AbortController().signal) =>
      generateStructured('classifier', PROMPT, schema, STRUCTURED_CFG, signal, { actionId: null })

    it('retries an attempt that outlasts 300000 ms, returning the second reply with the timeout recovered', async () => {
      vi.mocked(runProviderCall).mockImplementationOnce(stall).mockImplementationOnce(answer)

      const pending = classify()
      await vi.advanceTimersByTimeAsync(299_999)
      expect(attempts.map((signal) => signal.aborted)).toEqual([false])
      await vi.advanceTimersByTimeAsync(1)
      expect(attempts.map((signal) => signal.aborted)).toEqual([true])
      await vi.advanceTimersByTimeAsync(500)

      expect(await pending).toEqual({
        status: 'ok',
        value: { description: 'A tale.' },
        recoverable: [TIMEOUT],
      })
      expect(attempts).toHaveLength(2)
      expect(attempts[1]?.aborted).toBe(false)
    })

    it('fails the call after a second stall, with the one timeout in recoverable', async () => {
      vi.mocked(runProviderCall).mockImplementation(stall)
      const settled = vi.fn()

      void classify().then(settled)
      // Two 300 s attempts and the 500 ms backoff between them.
      await vi.advanceTimersByTimeAsync(600_499)
      expect(settled).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)

      expect(settled).toHaveBeenCalledWith({
        status: 'failed',
        error: TIMEOUT,
        recoverable: [TIMEOUT],
      })
      expect(attempts.map((signal) => signal.aborted)).toEqual([true, true])
    })

    it('returns aborted, never a timeout, when the caller cancels during an attempt', async () => {
      vi.mocked(runProviderCall).mockImplementation(stall)
      const controller = new AbortController()

      const pending = classify(controller.signal)
      await vi.advanceTimersByTimeAsync(100_000)
      controller.abort()

      expect(await pending).toEqual({ status: 'aborted', recoverable: [] })
      expect(attempts).toHaveLength(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    // The SDK winds down after its signal aborts, so a cancel can land between expiry and rejection.
    it('returns aborted, never a timeout, when the caller cancels after the bound fired but before the attempt rejects', async () => {
      let rejected = false
      vi.mocked(runProviderCall).mockImplementation(({ abortSignal }) => {
        if (abortSignal === undefined) throw new Error('expected a bound')
        attempts.push(abortSignal)
        return new Promise((_resolve, reject) => {
          const windDown = () =>
            setTimeout(() => {
              rejected = true
              reject(new DOMException('aborted', 'AbortError'))
            }, 1_000)
          abortSignal.addEventListener('abort', windDown, { once: true })
        })
      })
      const controller = new AbortController()

      const pending = classify(controller.signal)
      await vi.advanceTimersByTimeAsync(300_500)
      expect(attempts.map((signal) => signal.aborted)).toEqual([true])
      expect(rejected).toBe(false)
      controller.abort()
      await vi.advanceTimersByTimeAsync(500)

      expect(rejected).toBe(true)
      expect(await pending).toEqual({ status: 'aborted', recoverable: [] })
      expect(runProviderCall).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('returns aborted with the timeout recovered when the caller cancels during the backoff, sending no second attempt', async () => {
      vi.mocked(runProviderCall).mockImplementation(stall)
      const controller = new AbortController()

      const pending = classify(controller.signal)
      // Inside the 500 ms backoff that follows the first attempt's expiry.
      await vi.advanceTimersByTimeAsync(300_250)
      expect(attempts.map((signal) => signal.aborted)).toEqual([true])
      controller.abort()
      await vi.advanceTimersByTimeAsync(1_000)

      expect(await pending).toEqual({ status: 'aborted', recoverable: [TIMEOUT] })
      expect(attempts).toHaveLength(1)
    })
  })

  it('returns not-configured when the resolver fails', async () => {
    vi.mocked(resolveModel).mockReturnValueOnce({
      ok: false,
      kind: 'no-profile-assigned',
      target: 'wizard-assist',
    })
    const res = await generateStructured(
      'wizard-assist',
      PROMPT,
      schema,
      STRUCTURED_CFG,
      new AbortController().signal,
      { actionId: null },
    )
    expect(res.status).toBe('not-configured')
  })
  it('returns failed when the call/parse ultimately fails', async () => {
    vi.mocked(runProviderCall).mockResolvedValue({ text: 'not json <<<' } as never)
    const res = await generateStructured(
      'wizard-assist',
      PROMPT,
      schema,
      STRUCTURED_CFG,
      new AbortController().signal,
      { actionId: null },
    )
    expect(res.status).toBe('failed')
  })

  it('returns failed (not a raw throw) for a schema JSON Schema cannot represent', async () => {
    const unrepresentable = z.object({ description: z.string() }).transform((v) => v.description)
    const res = await generateStructured(
      'wizard-assist',
      PROMPT,
      unrepresentable as never,
      STRUCTURED_CFG,
      new AbortController().signal,
      { actionId: null },
    )
    expect(res).toEqual({
      status: 'failed',
      error: { tier: 'parse', detail: expect.any(String), attempt: 0 },
      recoverable: [],
    })
  })

  // architecture.md → Structured output: a native reply's null for a property the schema leaves
  // optional reads as the property left out; on the prompt path the schema refuses the null.
  describe('a force-on reply', () => {
    const moodSchema = z.object({ description: z.string(), mood: z.string().optional() })
    const WITH_NULL = '{"description":"A tale.","mood":null}'
    let warn: MockInstance<Logger['warn']>

    beforeEach(() => {
      warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    })
    afterEach(() => {
      warn.mockRestore()
    })

    function settings(structuredOutput: 'auto' | 'force-on'): void {
      vi.mocked(resolveModel).mockImplementation(() => ({
        ok: true,
        providerId: structuredProvider.id,
        providerType: structuredProvider.type,
        modelId: 'm',
        params: { structuredOutput },
        fromOverride: false,
      }))
    }

    function call() {
      return generateStructured(
        'wizard-assist',
        PROMPT,
        moodSchema,
        STRUCTURED_CFG,
        new AbortController().signal,
        { actionId: null },
      )
    }

    it('parses a null for an optional property to the value a reply leaving it out gives', async () => {
      settings('force-on')
      vi.mocked(runProviderCall).mockResolvedValue({ text: WITH_NULL } as never)

      const res = await call()

      if (res.status !== 'ok') throw new Error(`expected ok, got ${res.status}`)
      expect(res.value).toStrictEqual(moodSchema.parse({ description: 'A tale.' }))
    })

    it('removes it before the strict parse of a cut reply too', async () => {
      settings('force-on')
      vi.mocked(runProviderCall).mockResolvedValue({
        text: WITH_NULL,
        finishReason: 'length',
        usage: { outputTokens: 12 },
      } as never)

      const res = await call()

      if (res.status !== 'ok') throw new Error(`expected ok, got ${res.status}`)
      expect(res.value).toStrictEqual(moodSchema.parse({ description: 'A tale.' }))
    })

    it('removes it from a reply the content filter stopped', async () => {
      settings('force-on')
      vi.mocked(runProviderCall).mockResolvedValue({
        text: WITH_NULL,
        finishReason: 'content-filter',
      } as never)

      const res = await call()

      if (res.status !== 'ok') throw new Error(`expected ok, got ${res.status}`)
      expect(res.value).toStrictEqual(moodSchema.parse({ description: 'A tale.' }))
    })

    it('keeps the null on the prompt path, where under auto it fails the reply', async () => {
      settings('auto')
      vi.mocked(runProviderCall).mockResolvedValue({ text: WITH_NULL } as never)

      expect(await call()).toMatchObject({ status: 'failed', error: { tier: 'parse' } })
    })
  })

  // generation-pipeline.md → Cut-off replies: refused, not repaired.
  describe('a reply the server cut off at its length limit', () => {
    let warn: MockInstance<Logger['warn']>

    beforeEach(() => {
      warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
      vi.mocked(runProviderCall).mockClear()
      vi.mocked(resolveModel).mockImplementation(() => ({
        ok: true,
        providerId: 'prov-1',
        providerType: 'openai-compatible',
        modelId: 'model-1',
        params: { maxOutput: 256 },
        fromOverride: false,
      }))
    })
    afterEach(() => {
      warn.mockRestore()
    })

    function reply(text: string, finishReason: string | undefined, outputTokens?: number) {
      vi.mocked(runProviderCall).mockResolvedValue({
        text,
        finishReason,
        usage:
          outputTokens === undefined
            ? undefined
            : { outputTokens, outputTokenDetails: { reasoningTokens: 40 } },
      } as never)
    }

    function call(actionId: string | null = 'act_1') {
      return generateStructured(
        'classifier',
        PROMPT,
        schema,
        STRUCTURED_CFG,
        new AbortController().signal,
        { actionId },
      )
    }

    const cutOffLogs = () => warn.mock.calls.filter(([kind]) => kind === 'provider.reply_cut_off')

    it('fails a reply that will not parse strictly after one call, with the numbers', async () => {
      // jsonrepair would close this into {"description":"A ta"}.
      reply('{"description":"A ta', 'length', 256)
      expect(await call()).toEqual({
        status: 'failed',
        error: {
          tier: 'reply-cut-off',
          cause: 'max-output',
          outputTokens: 256,
          reasoningTokens: 40,
          maxOutput: 256,
          window: null,
          providerId: 'prov-1',
          modelId: 'model-1',
          fromOverride: false,
        },
        recoverable: [],
      })
      expect(runProviderCall).toHaveBeenCalledOnce()
    })

    it.each([
      ['a trailing comma', '{"description":"A tale.",}', schema],
      ['an unclosed list', '{"items":["a","b"', z.object({ items: z.array(z.string()) })],
    ])('refuses a reply with %s that jsonrepair would fix', async (_label, text, replySchema) => {
      reply(text, 'length', 256)
      const res = await generateStructured(
        'classifier',
        PROMPT,
        replySchema as z.ZodType<unknown>,
        STRUCTURED_CFG,
        new AbortController().signal,
        { actionId: null },
      )
      expect(res).toMatchObject({ status: 'failed', error: { tier: 'reply-cut-off' } })
      expect(runProviderCall).toHaveBeenCalledOnce()
    })

    it('refuses a complete document of the wrong shape, after one call', async () => {
      reply('{"wrong":1}', 'length', 256)
      expect(await call()).toMatchObject({ status: 'failed', error: { tier: 'reply-cut-off' } })
      expect(runProviderCall).toHaveBeenCalledOnce()
    })

    // Repair would close this into a shorter list, and a pass would save it as whole.
    it('refuses a filtered reply only repair could close, retrying it as a parse failure', async () => {
      reply('{"items":["a","b"', 'content-filter')
      const res = await generateStructured(
        'classifier',
        PROMPT,
        z.object({ items: z.array(z.string()) }) as z.ZodType<unknown>,
        STRUCTURED_CFG,
        new AbortController().signal,
        { actionId: null },
      )
      expect(res).toMatchObject({ status: 'failed', error: { tier: 'parse' } })
      expect(res.status === 'failed' && describeCallRetryError(res.error)).toContain(
        'content filter stopped the reply',
      )
      expect(runProviderCall).toHaveBeenCalledTimes(2)
    })

    it('words a whole filtered reply that misses the schema by field path', async () => {
      reply('{"wrong":1}', 'content-filter')
      expect(await call()).toMatchObject({
        status: 'failed',
        error: {
          tier: 'parse',
          detail:
            "content filter stopped the reply: the reply doesn't fit its schema: description: expected string, received undefined",
        },
      })
    })

    it('accepts a filtered reply that parses strictly', async () => {
      reply('{"description":"A tale."}', 'content-filter')
      expect(await call()).toEqual({
        status: 'ok',
        value: { description: 'A tale.' },
        recoverable: [],
      })
    })

    it('still repairs a reply the model finished', async () => {
      reply('{"description":"A tale.",}', 'stop')
      expect(await call()).toMatchObject({ status: 'ok', value: { description: 'A tale.' } })
    })

    it('accepts a reply that parses strictly, a complete document at the limit', async () => {
      reply('{"description":"A tale."}', 'length', 256)
      expect(await call()).toEqual({
        status: 'ok',
        value: { description: 'A tale.' },
        recoverable: [],
        tokens: { prompt: 0, completion: 256 },
      })
    })

    it("names a cut under a story override as the override's", async () => {
      vi.mocked(resolveModel).mockReturnValue({
        ok: true,
        providerId: 'prov-1',
        providerType: 'openai-compatible',
        modelId: 'model-1',
        params: { maxOutput: 256 },
        fromOverride: true,
      })
      reply('{"description":"A ta', 'length', 256)

      expect(await call()).toMatchObject({
        status: 'failed',
        error: { tier: 'reply-cut-off', cause: 'max-output', maxOutput: 256, fromOverride: true },
      })
    })

    it.each([['stop'], [undefined]])(
      'still repairs a malformed reply whose finish reason is %s',
      async (finishReason) => {
        reply('{"description":"A tale.",}', finishReason, 256)
        expect(await call()).toEqual({
          status: 'ok',
          value: { description: 'A tale.' },
          recoverable: [],
          tokens: { prompt: 0, completion: 256 },
        })
        expect(cutOffLogs()).toEqual([])
      },
    )

    it('warns once on a refusal, with the numbers, the action and the syntax error', async () => {
      reply('{"description":"A ta', 'length', 256)
      await call('act_1')
      expect(cutOffLogs()).toEqual([
        [
          'provider.reply_cut_off',
          {
            outcome: 'refused',
            target: 'classifier',
            cause: 'max-output',
            outputTokens: 256,
            reasoningTokens: 40,
            maxOutput: 256,
            window: null,
            providerId: 'prov-1',
            modelId: 'model-1',
            fromOverride: false,
            parseError: expect.stringContaining('Unterminated string in JSON'),
          },
          { actionId: 'act_1' },
        ],
      ])
    })

    it('warns once on refusing a document of the wrong shape, with the schema error', async () => {
      reply('{"wrong":1}', 'length', 256)
      await call('act_1')
      expect(cutOffLogs()).toEqual([
        [
          'provider.reply_cut_off',
          expect.objectContaining({
            outcome: 'refused',
            parseError:
              "the reply doesn't fit its schema: description: expected string, received undefined",
          }),
          { actionId: 'act_1' },
        ],
      ])
    })

    it('logs no cut-off when a call runs out of parse retries on finished replies', async () => {
      reply('not json <<<', 'stop', 256)
      expect(await call()).toMatchObject({ status: 'failed', error: { tier: 'parse' } })
      expect(runProviderCall).toHaveBeenCalledTimes(2)
      expect(cutOffLogs()).toEqual([])
    })

    it('logs no cut-off when the provider call fails', async () => {
      vi.mocked(runProviderCall).mockRejectedValue(
        new APICallError({
          message: 'unauthorized',
          url: 'u',
          requestBodyValues: {},
          statusCode: 401,
        }),
      )
      expect(await call()).toMatchObject({ status: 'failed', error: { tier: 'provider' } })
      expect(cutOffLogs()).toEqual([])
    })

    it('warns on a strict accept at the limit, a sign the limit is tight', async () => {
      vi.mocked(resolveModel).mockImplementation(() => ({
        ok: true,
        providerId: 'prov-1',
        providerType: 'openai-compatible',
        modelId: 'model-1',
        params: {},
        fromOverride: false,
      }))
      reply('{"description":"A tale."}', 'length', 120)
      await call('act_2')
      expect(cutOffLogs()).toEqual([
        [
          'provider.reply_cut_off',
          {
            outcome: 'accepted',
            target: 'classifier',
            cause: 'unknown',
            outputTokens: 120,
            reasoningTokens: 40,
            maxOutput: null,
            window: null,
            providerId: 'prov-1',
            modelId: 'model-1',
            fromOverride: false,
          },
          { actionId: 'act_2' },
        ],
      ])
    })

    it('warns with no action outside a run', async () => {
      reply('{"description":"A ta', 'length')
      await call(null)
      expect(cutOffLogs()).toEqual([
        [
          'provider.reply_cut_off',
          expect.objectContaining({ outcome: 'refused', cause: 'max-output', outputTokens: null }),
          undefined,
        ],
      ])
    })
  })

  // C2: a caller's default bounds a call the settings leave unbounded; a cut names the settings'
  // figure, else that default (generation-pipeline.md → Cut-off replies).
  describe('a default max output', () => {
    let warn: MockInstance<Logger['warn']>

    beforeEach(() => {
      warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
      vi.mocked(runProviderCall).mockClear()
    })
    afterEach(() => {
      warn.mockRestore()
    })

    function settings(params: ModelSettings): void {
      vi.mocked(resolveModel).mockImplementation(() => ({
        ok: true,
        providerId: 'prov-1',
        providerType: 'openai-compatible',
        modelId: 'model-1',
        params,
        fromOverride: false,
      }))
    }

    function call(options: StructuredCallOptions) {
      return generateStructured(
        'lore-mgmt',
        PROMPT,
        schema,
        STRUCTURED_CFG,
        new AbortController().signal,
        options,
      )
    }

    const sent = () => vi.mocked(runProviderCall).mock.calls.at(-1)?.[0]

    // Cut inside its document, so the strict parse refuses it.
    function cutReply(outputTokens: number, request?: { body: unknown }): void {
      vi.mocked(runProviderCall).mockResolvedValue({
        text: '{"description":"A ta',
        finishReason: 'length',
        usage: { outputTokens },
        ...(request === undefined ? {} : { request }),
      } as never)
    }

    it('sends the default when the settings set no max output', async () => {
      settings({})
      await call({ actionId: null, defaultMaxOutput: 8_000 })
      expect(sent()).toHaveProperty('maxOutputTokens', 8_000)
    })

    it("sends the settings' own max output over the default", async () => {
      settings({ maxOutput: 2_048 })
      await call({ actionId: null, defaultMaxOutput: 8_000 })
      expect(sent()).toHaveProperty('maxOutputTokens', 2_048)
    })

    it('sends no max output when neither sets one', async () => {
      settings({})
      await call({ actionId: null })
      expect(sent()).not.toHaveProperty('maxOutputTokens')
    })

    it('reports the default it sent when the reply is cut at it', async () => {
      settings({})
      cutReply(8_000)
      expect(await call({ actionId: null, defaultMaxOutput: 8_000 })).toMatchObject({
        status: 'failed',
        error: {
          tier: 'reply-cut-off',
          cause: 'max-output',
          outputTokens: 8_000,
          maxOutput: 8_000,
        },
      })
    })

    // The copy names the settings' figure, so a body whose max_tokens carries a thinking budget
    // on top of it doesn't change what the cut reports.
    it("reports the settings' own max output on a cut, over the default and the request body", async () => {
      settings({ maxOutput: 2_048 })
      cutReply(2_048, { body: { max_tokens: 6_144 } })
      expect(await call({ actionId: null, defaultMaxOutput: 8_000 })).toMatchObject({
        status: 'failed',
        error: {
          tier: 'reply-cut-off',
          cause: 'max-output',
          outputTokens: 2_048,
          maxOutput: 2_048,
        },
      })
    })
  })
})

type SentMessage = { role: string; providerOptions?: { anthropic?: { cacheControl?: unknown } } }

/** A provider model that records the params its wrappers hand it, then fails the call. */
function recordingModel() {
  const seen: { prompt: SentMessage[] }[] = []
  const record = async (params: { prompt: SentMessage[] }) => {
    seen.push(params)
    throw new Error('recorded')
  }
  return {
    seen,
    model: {
      specificationVersion: 'v4',
      provider: 'test',
      modelId: 'm',
      supportedUrls: {},
      doGenerate: record,
      doStream: record,
    },
  }
}

/** The cache control `sent`'s middleware leaves on the system message reaching `inner`. */
async function systemCacheControl(
  sent: unknown,
  inner: ReturnType<typeof recordingModel>,
  method: 'doGenerate' | 'doStream',
): Promise<unknown> {
  const model = sent as Record<typeof method, (params: unknown) => Promise<unknown>>
  await model[method]({
    prompt: [
      { role: 'system', content: 'S' },
      { role: 'user', content: [{ type: 'text', text: 'P' }] },
    ],
  }).catch(() => undefined)
  expect(inner.seen).toHaveLength(1)
  return inner.seen.at(-1)?.prompt.find((m) => m.role === 'system')?.providerOptions?.anthropic
    ?.cacheControl
}

// architecture.md → System and user halves: the marker on `anthropic` and on OpenRouter's
// `anthropic/` models, and only when asked.
describe('cache marker', () => {
  const config = (type: string, modelId: string) => ({
    // ProviderInstance['type'] has no 'stub': a stub row reaches config.providers only at
    // runtime, through app settings, and the resolver's lookup ignores type.
    providers: [
      { id: 'prov-1', type, displayName: 'P', apiKey: 'k', favoriteModelIds: [] },
    ] as unknown as ProviderInstance[],
    profiles: [
      {
        id: 'prof-n',
        kind: 'narrative' as const,
        name: 'N',
        modelRef: { providerId: 'prov-1', modelId },
      },
      {
        id: 'prof-c',
        kind: 'agent' as const,
        name: 'C',
        modelRef: { providerId: 'prov-1', modelId },
      },
    ],
    assignments: { classifier: 'prof-c' },
  })

  beforeEach(() => {
    vi.mocked(resolveModel).mockImplementation(actualResolveModel)
    vi.mocked(runProviderCall).mockResolvedValue({ text: '{"description":"A tale."}' } as never)
  })

  async function streamMark(type: string, modelId: string, cacheSystemPrefix: boolean | undefined) {
    const inner = recordingModel()
    vi.mocked(getModel).mockReturnValueOnce(inner.model as never)
    streamText('narrative', {
      prompt: { system: 'S', user: 'P' },
      config: config(type, modelId),
      ...(cacheSystemPrefix === undefined ? {} : { cacheSystemPrefix }),
    })
    const sent = vi.mocked(streamProviderCall).mock.calls.at(-1)?.[0].model
    return systemCacheControl(sent, inner, 'doStream')
  }

  async function structuredMark(
    type: string,
    modelId: string,
    cacheSystemPrefix: boolean | undefined,
  ) {
    const inner = recordingModel()
    vi.mocked(getModel).mockReturnValueOnce(inner.model as never)
    await generateStructured(
      'classifier',
      { system: 'S', user: 'P' },
      schema,
      config(type, modelId),
      new AbortController().signal,
      { actionId: null, ...(cacheSystemPrefix === undefined ? {} : { cacheSystemPrefix }) },
    )
    const sent = vi.mocked(runProviderCall).mock.calls.at(-1)?.[0].model
    return systemCacheControl(sent, inner, 'doGenerate')
  }

  it.each([
    ['an anthropic provider', 'anthropic', 'm'],
    ["an openrouter provider's anthropic/ model", 'openrouter', 'anthropic/claude-sonnet-4.5'],
  ])('marks the system message on %s that asks, in both calls', async (_label, type, modelId) => {
    expect(await streamMark(type, modelId, true)).toEqual({ type: 'ephemeral' })
    expect(await structuredMark(type, modelId, true)).toEqual({ type: 'ephemeral' })
  })

  it.each([
    ['an openai-compatible provider that asks', 'openai-compatible', 'm', true],
    ['an anthropic provider that does not ask', 'anthropic', 'm', undefined],
    ['an anthropic provider that declines', 'anthropic', 'm', false],
    ['a stub provider row that asks', 'stub', 'm', true],
    ["an openrouter provider's openai/ model that asks", 'openrouter', 'openai/gpt-5', true],
    [
      "an openrouter provider's anthropic/ model that does not ask",
      'openrouter',
      'anthropic/claude-sonnet-4.5',
      undefined,
    ],
    [
      'an openai-compatible provider serving an anthropic/ id that asks',
      'openai-compatible',
      'anthropic/claude-sonnet-4.5',
      true,
    ],
  ])('leaves both calls unmarked on %s', async (_label, type, modelId, cacheSystemPrefix) => {
    expect(await streamMark(type, modelId, cacheSystemPrefix)).toBeUndefined()
    expect(await structuredMark(type, modelId, cacheSystemPrefix)).toBeUndefined()
  })
})

describe('marksSystemPrefix', () => {
  it.each([
    [true, 'anthropic', 'claude-sonnet-4-5', true],
    [true, 'openrouter', 'anthropic/claude-sonnet-4.5', true],
    [true, 'openrouter', 'openai/gpt-5', false],
    [true, 'openrouter', 'claude-sonnet-4.5', false],
    [true, 'openrouter', 'anthropic-x/m', false],
    [true, 'openrouter', 'x/anthropic/m', false],
    [true, 'openai-compatible', 'anthropic/claude-sonnet-4.5', false],
    [true, 'nanogpt', 'anthropic/claude-sonnet-4.5', false],
    [false, 'openrouter', 'anthropic/claude-sonnet-4.5', false],
    [undefined, 'anthropic', 'claude-sonnet-4-5', false],
  ] as const)('asked %s, on %s with %s: %s', (asked, type, modelId, marks) => {
    expect(marksSystemPrefix(asked, type, modelId)).toBe(marks)
  })
})

// generation-pipeline.md → Cut-off replies: Anthropic's JSON tool reply is the tool's input
// re-serialised, which always parses, so its cut is refused unread; the body sent tells the path.
describe("a cut reply on Anthropic's force-on path", () => {
  const anthropic = wireProvider('anthropic')
  let warn: MockInstance<Logger['warn']>
  let wire: ReturnType<typeof captureWire>

  // A result that never kept its request body reads as this one does.
  const withoutRequestBody: LanguageModelMiddleware = {
    specificationVersion: 'v4',
    wrapGenerate: async ({ doGenerate }) => {
      const result = await doGenerate()
      return { ...result, request: { ...result.request, body: undefined } }
    },
  }

  function answer(
    text: string,
    options: { finish?: 'stop' | 'length'; dropBody?: boolean } = {},
  ): void {
    wire = captureWire('anthropic', { text, finish: options.finish ?? 'length' })
    vi.mocked(getModel).mockImplementation((_providerId, modelId, modelOptions) => {
      const model = createProviderModel(anthropic, modelId, { ...modelOptions, fetch: wire.fetch })
      return options.dropBody === true ? withMiddleware(model, [withoutRequestBody]) : model
    })
  }

  function config(modelId: string, structuredOutput: 'auto' | 'force-on'): ResolveModelConfig {
    return {
      providers: [anthropic],
      profiles: [
        {
          id: 'prof-c',
          kind: 'agent',
          name: 'C',
          modelRef: { providerId: anthropic.id, modelId },
          structuredOutput,
        },
      ],
      assignments: { classifier: 'prof-c' },
    }
  }

  function call(modelId: string, structuredOutput: 'auto' | 'force-on' = 'force-on') {
    return generateStructured(
      'classifier',
      PROMPT,
      schema,
      config(modelId, structuredOutput),
      new AbortController().signal,
      { actionId: 'act_1' },
    )
  }

  const cutOffLogs = () => warn.mock.calls.filter(([kind]) => kind === 'provider.reply_cut_off')

  beforeEach(() => {
    warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    vi.mocked(resolveModel).mockImplementation(actualResolveModel)
    vi.mocked(runProviderCall).mockImplementation(actualRunProviderCall)
  })
  afterEach(() => {
    warn.mockRestore()
    vi.mocked(getModel).mockImplementation(() => ({}) as never)
    vi.mocked(runProviderCall).mockImplementation(() =>
      Promise.resolve({ text: '{"description":"A tale."}' } as never),
    )
  })

  it('refuses a cut through the JSON tool unread, its tool input complete, naming the tool path', async () => {
    answer('{"description":"A tale."}')

    expect(await call('claude-3-haiku-20240307')).toMatchObject({
      status: 'failed',
      error: { tier: 'reply-cut-off' },
      recoverable: [],
    })
    expect(wire.requests).toHaveLength(1)
    expect(wire.requests[0]?.body?.tools).toEqual([expect.objectContaining({ name: 'json' })])
    expect(wire.requests[0]?.body).not.toHaveProperty(['output_config', 'format'])
    expect(cutOffLogs()).toEqual([
      [
        'provider.reply_cut_off',
        expect.objectContaining({
          outcome: 'refused',
          refusal: 'json-tool',
          target: 'classifier',
          providerId: anthropic.id,
          modelId: 'claude-3-haiku-20240307',
        }),
        { actionId: 'act_1' },
      ],
    ])
    expect(cutOffLogs()[0]?.[1]).not.toHaveProperty('parseError')
  })

  it('parses a JSON-tool reply the model finished as before', async () => {
    answer('{"description":"A tale."}', { finish: 'stop' })

    expect(await call('claude-3-haiku-20240307')).toMatchObject({
      status: 'ok',
      value: { description: 'A tale.' },
    })
    expect(cutOffLogs()).toEqual([])
  })

  it('gives a cut on the native format the strict parse, accepting a complete document', async () => {
    answer('{"description":"A tale."}')

    expect(await call('claude-sonnet-4-5')).toMatchObject({
      status: 'ok',
      value: { description: 'A tale.' },
    })
    expect(wire.requests[0]?.body).toHaveProperty(['output_config', 'format'])
    expect(wire.requests[0]?.body).not.toHaveProperty('tools')
    expect(cutOffLogs()).toEqual([
      [
        'provider.reply_cut_off',
        expect.objectContaining({ outcome: 'accepted' }),
        { actionId: 'act_1' },
      ],
    ])
  })

  it('refuses a truncated cut on the native format with the parse error', async () => {
    answer('{"description":"A ta')

    expect(await call('claude-sonnet-4-5')).toMatchObject({
      status: 'failed',
      error: { tier: 'reply-cut-off' },
    })
    expect(cutOffLogs()).toEqual([
      [
        'provider.reply_cut_off',
        expect.objectContaining({
          outcome: 'refused',
          parseError: expect.stringContaining('Unterminated string in JSON'),
        }),
        { actionId: 'act_1' },
      ],
    ])
  })

  it('refuses a cut whose result kept no request body, naming the missing body', async () => {
    answer('{"description":"A tale."}', { dropBody: true })

    expect(await call('claude-sonnet-4-5')).toMatchObject({
      status: 'failed',
      error: { tier: 'reply-cut-off' },
    })
    expect(cutOffLogs()).toEqual([
      [
        'provider.reply_cut_off',
        expect.objectContaining({ outcome: 'refused', refusal: 'request-body-missing' }),
        { actionId: 'act_1' },
      ],
    ])
  })

  it('gives a cut under auto the strict parse, with no body to read', async () => {
    answer('{"description":"A tale."}', { dropBody: true })

    expect(await call('claude-sonnet-4-5', 'auto')).toMatchObject({
      status: 'ok',
      value: { description: 'A tale.' },
    })
  })
})

describe('describeCallRetryError', () => {
  it('reads a provider failure as its detail', () => {
    expect(
      describeCallRetryError({ tier: 'provider', reason: 'network', detail: '503 upstream' }),
    ).toBe('503 upstream')
  })

  it('reads a parse failure as its detail', () => {
    expect(describeCallRetryError({ tier: 'parse', detail: 'bad json', attempt: 1 })).toBe(
      'bad json',
    )
  })

  it('describes a cut-off, naming its cause', () => {
    expect(
      describeCallRetryError({
        tier: 'reply-cut-off',
        cause: 'unknown',
        outputTokens: 4096,
        reasoningTokens: null,
        maxOutput: null,
        window: null,
        providerId: 'prov-1',
        modelId: 'model-1',
        fromOverride: false,
      }),
    ).toBe('reply cut off (unknown): 4096 output tokens; model model-1 on provider prov-1')
  })

  it('describes a context-window failure as describeContextWindow does', () => {
    const failure: ContextWindowFailure = {
      detectedBy: 'provider',
      estimate: 71_234,
      window: null,
      windowSource: 'unknown',
      providerId: 'prov-1',
      modelId: 'model-1',
      detail: 'prompt is too long',
    }
    const line = describeCallRetryError({ tier: 'context-window', ...failure })
    expect(line).toBe(describeContextWindow(failure))
    expect(line).toContain('model-1')
  })
})
