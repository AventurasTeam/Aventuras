import {
  AbortController as RNAbortController,
  AbortSignal as RNAbortSignal,
} from 'abort-controller'
import type { LanguageModel } from 'ai'
import { convertArrayToReadableStream, MockLanguageModelV4 } from 'ai/test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { installAbortSignalShims } from '@/lib/polyfills/abort-signal'
import { messageOf } from '@/lib/thrown'

import type { ModelSettings } from '../db'
import {
  captureSlowWire,
  captureWire,
  WIRE_MODEL_IDS,
  WIRE_TYPES,
  wireProvider,
  type WireType,
} from './__tests__/wire-fixtures'
import {
  generateStructured,
  streamText,
  type PromptHalves,
  type StreamTextResult,
} from './generate'
import { getModel } from './model'
import { createProviderModel } from './providers'
import { resolveModel, type ResolveModelConfig } from './resolve-model'
import { generateToolStep, type ToolStepTool } from './tool-step'

// RN's global abort classes are abort-controller 3's (setUpXHR.js); each case swaps them in.
// Model resolution is faked (the model too, outside per-type cases); the real SDK runs.
vi.mock('./model', () => ({ getModel: vi.fn() }))
vi.mock('./resolve-model', () => ({ resolveModel: vi.fn() }))

type StreamPart =
  Awaited<ReturnType<MockLanguageModelV4['doStream']>>['stream'] extends ReadableStream<infer P>
    ? P
    : never
type Reply = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>
type NarrativeStream = Extract<StreamTextResult, { ok: true }>['stream']

const USAGE: Reply['usage'] = {
  inputTokens: { total: 12, noCache: 12, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
}
const STOP: Reply['finishReason'] = { unified: 'stop', raw: 'stop' }
const TOOL_CALLS: Reply['finishReason'] = { unified: 'tool-calls', raw: 'tool_calls' }

const HALVES: PromptHalves = { system: '# Setting\nA drowned city.', user: '# Task\nGo on.' }
const CONFIG: ResolveModelConfig = {
  providers: [
    {
      id: 'prov',
      type: 'openai-compatible',
      displayName: 'P',
      apiKey: 'key',
      favoriteModelIds: [],
    },
  ],
  profiles: [],
  assignments: {},
}
const TOOLS: Record<string, ToolStepTool> = {
  lookup: { description: 'Find a row by name.', inputSchema: z.object({ query: z.string() }) },
}

const OPENING: StreamPart[] = [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: 'The bell ' },
]

function useModel(
  model: LanguageModel,
  params: ModelSettings = {},
  type: WireType = 'openai-compatible',
): void {
  vi.mocked(getModel).mockReturnValue(model)
  vi.mocked(resolveModel).mockReturnValue({
    ok: true,
    providerId: 'prov',
    providerType: type,
    modelId: 'm',
    params,
    fromOverride: false,
  })
}

function finishingModel(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: convertArrayToReadableStream<StreamPart>([
        ...OPENING,
        { type: 'text-delta', id: 't1', delta: 'rang.' },
        { type: 'text-end', id: 't1' },
        { type: 'finish', finishReason: STOP, usage: USAGE },
      ]),
    }),
  })
}

// Opens, then holds the stream until the call's signal aborts, as a fetch does. `received` collects
// the signal each request was sent with.
function stallingModel(received: (AbortSignal | undefined)[]): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => {
      received.push(abortSignal)
      return {
        stream: new ReadableStream<StreamPart>({
          start(controller) {
            for (const part of OPENING) controller.enqueue(part)
            abortSignal?.addEventListener('abort', () =>
              controller.error(new DOMException('The operation was aborted.', 'AbortError')),
            )
          },
        }),
      }
    },
  })
}

function replyingModel(content: Reply['content'], finishReason: Reply['finishReason']) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({ content, finishReason, usage: USAGE, warnings: [] }),
  })
}

function narrative(abortSignal: AbortSignal) {
  const call = streamText('narrative', {
    prompt: HALVES,
    config: CONFIG,
    abortSignal,
    onError: () => {},
  })
  if (!call.ok) throw new Error(`resolve failed: ${call.kind}`)
  return call
}

// The parts as the narrative phase reads them, and each error part's message; `onDelta` runs at
// each text delta.
async function readParts(
  stream: NarrativeStream,
  onDelta: () => void = () => {},
): Promise<{ parts: string[]; errors: string[]; threw: boolean; thrown: unknown }> {
  const parts: string[] = []
  const errors: string[] = []
  // Apart from `thrown`: a React Native abort's reason is undefined, so its throw reads as none.
  let threw = false
  let thrown: unknown
  try {
    for await (const part of stream.stream) {
      parts.push(part.type)
      if (part.type === 'error') errors.push(messageOf(part.error))
      if (part.type === 'text-delta') onDelta()
    }
  } catch (error) {
    threw = true
    thrown = error
  }
  return { parts, errors, threw, thrown }
}

function step(signal: AbortSignal) {
  return generateToolStep(
    'lore-mgmt',
    { prompt: HALVES, messages: [], tools: TOOLS, firstCall: true },
    CONFIG,
    signal,
    { actionId: null },
  )
}

// Node reports an unhandled rejection once the microtasks run out, so before the next timer.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const NativeRequest = globalThis.Request
const NativeAbortController = globalThis.AbortController
const NativeAbortSignal = globalThis.AbortSignal

// Not a type predicate: the else branch would narrow the signal to never.
const isNativeSignal = (signal: AbortSignal): boolean => signal instanceof NativeAbortSignal

// Node's Request takes only its own AbortSignal, where React Native's takes abort-controller's: an
// abort-controller signal is relayed to a native one, so the SDK above still runs on RN's classes.
function bridgedInit(init: RequestInit | undefined): RequestInit | undefined {
  const signal = init?.signal
  if (signal === undefined || signal === null || isNativeSignal(signal)) return init
  const bridge = new NativeAbortController()
  if (signal.aborted) bridge.abort()
  else signal.addEventListener('abort', () => bridge.abort())
  return { ...init, signal: bridge.signal }
}

class BridgingRequest extends NativeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(input, bridgedInit(init))
  }
}

// More than any wire's reply has frames.
const RELEASE_CAP = 50

// A frame per macrotask, so each frame's parts reach the reader before the next goes out.
async function pump(release: () => void, done: () => boolean): Promise<void> {
  for (let released = 0; released < RELEASE_CAP && !done(); released++) {
    release()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
}

let unhandled: unknown[] = []
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason)
}

beforeEach(() => {
  vi.stubGlobal('AbortController', RNAbortController)
  vi.stubGlobal('AbortSignal', RNAbortSignal)
  unhandled = []
  process.on('unhandledRejection', onUnhandled)
})

afterEach(() => {
  process.off('unhandledRejection', onUnhandled)
  Reflect.deleteProperty(RNAbortSignal, 'any')
  Reflect.deleteProperty(RNAbortSignal.prototype, 'throwIfAborted')
  vi.unstubAllGlobals()
})

describe("without the shim, on React Native's abort classes", () => {
  it('runs on classes that have neither method', () => {
    expect(AbortSignal).toBe(RNAbortSignal)
    expect(typeof AbortSignal.any).toBe('undefined')
    expect(typeof new AbortController().signal.throwIfAborted).toBe('undefined')
  })

  it('completes a structured call', async () => {
    useModel(replyingModel([{ type: 'text', text: '{"summary":"The bell rang."}' }], STOP))

    const result = await generateStructured(
      'classifier',
      HALVES,
      z.object({ summary: z.string() }),
      CONFIG,
      new AbortController().signal,
      { actionId: null },
    )

    expect(result).toMatchObject({ status: 'ok', value: { summary: 'The bell rang.' } })
  })

  it('completes a tool step whose calls are all valid', async () => {
    useModel(
      replyingModel(
        [
          {
            type: 'tool-call',
            toolCallId: 'call_1',
            toolName: 'lookup',
            input: '{"query":"the door"}',
          },
        ],
        TOOL_CALLS,
      ),
    )

    const result = await step(new AbortController().signal)

    expect(result).toMatchObject({
      status: 'ok',
      step: {
        calls: [{ toolCallId: 'call_1', toolName: 'lookup', input: { query: 'the door' } }],
        invalidCalls: [],
      },
    })
  })
})

describe("with the shim, on React Native's abort classes", () => {
  beforeEach(() => {
    installAbortSignalShims(AbortSignal)
  })

  it('streams the narrative to its finish', async () => {
    useModel(finishingModel())

    const { parts, threw, thrown } = await readParts(narrative(new AbortController().signal).stream)

    expect(threw).toBe(false)
    expect(thrown).toBeUndefined()
    expect(parts).toContain('text-delta')
    expect(parts[parts.length - 1]).toBe('finish')
  })

  it('ends a cancelled stream with an abort part, throwing nothing', async () => {
    const received: (AbortSignal | undefined)[] = []
    useModel(stallingModel(received))
    const run = new AbortController()

    const { parts, threw, thrown } = await readParts(narrative(run.signal).stream, () =>
      run.abort(),
    )
    await settle()

    // With no timeout set, the request carries the run's own signal, merged with nothing.
    expect(received).toHaveLength(1)
    expect(received[0]).toBe(run.signal)
    expect(threw).toBe(false)
    expect(thrown).toBeUndefined()
    expect(parts).not.toContain('error')
    expect(parts[parts.length - 1]).toBe('abort')
    expect(unhandled).toEqual([])
  })

  it('ends a cancel under a set timeout as a cancel, not a timeout', async () => {
    const received: (AbortSignal | undefined)[] = []
    useModel(stallingModel(received), { timeout: 30 })
    const run = new AbortController()
    const call = narrative(run.signal)

    const { parts, threw, thrown } = await readParts(call.stream, () => run.abort())
    await settle()

    // The bound's signal sits between the run's and the request, so the stop reaches it relayed.
    expect(call.timeoutMs).toBe(30_000)
    expect(received).toHaveLength(1)
    expect(received[0]).not.toBe(run.signal)
    expect(threw).toBe(false)
    expect(thrown).toBeUndefined()
    expect(parts[parts.length - 1]).toBe('abort')
    expect(call.timedOut()).toBe(false)
    expect(unhandled).toEqual([])
  })

  it('returns a tool call that fails to parse in invalidCalls', async () => {
    useModel(
      replyingModel(
        [
          {
            type: 'tool-call',
            toolCallId: 'call_1',
            toolName: 'lookup',
            input: '{"query": "the do',
          },
        ],
        TOOL_CALLS,
      ),
    )

    const result = await step(new AbortController().signal)

    expect(result).toMatchObject({
      status: 'ok',
      step: { calls: [], invalidCalls: [{ toolCallId: 'call_1', toolName: 'lookup' }] },
    })
  })

  // What every type's stream reaches is streamText's AbortSignal.any merge, so that is what these
  // catch, through each adapter's own request and stream parsing.
  describe("through each type's real adapter", () => {
    beforeEach(() => {
      vi.stubGlobal('Request', BridgingRequest)
    })

    const realModel = (type: WireType, fetchImpl: typeof fetch): LanguageModel =>
      createProviderModel(wireProvider(type), WIRE_MODEL_IDS[type], {
        settings: {},
        fetch: fetchImpl,
      })

    it.each(WIRE_TYPES)('streams a %s narrative to its finish', async (type) => {
      const wire = captureWire(type)
      useModel(realModel(type, wire.fetch), {}, type)

      const { parts, errors, threw, thrown } = await readParts(
        narrative(new AbortController().signal).stream,
      )
      await settle()

      expect(errors).toEqual([])
      expect(threw).toBe(false)
      expect(thrown).toBeUndefined()
      expect(wire.requests).toHaveLength(1)
      expect(parts).toContain('text-delta')
      expect(parts[parts.length - 1]).toBe('finish')
      expect(unhandled).toEqual([])
    })

    it.each(WIRE_TYPES)(
      'ends a cancelled %s stream with an abort part, throwing nothing',
      async (type) => {
        const wire = captureSlowWire(type)
        useModel(realModel(type, wire.fetch), {}, type)
        const run = new AbortController()
        let finished = false

        const reading = readParts(narrative(run.signal).stream, () => run.abort()).finally(() => {
          finished = true
        })
        await pump(wire.release, () => run.signal.aborted || finished)
        const { parts, errors, threw, thrown } = await reading
        await settle()

        expect(errors).toEqual([])
        expect(threw).toBe(false)
        expect(thrown).toBeUndefined()
        expect(wire.requests).toHaveLength(1)
        expect(parts).toContain('text-delta')
        // The cancel landed mid-stream: the reply's finish never reached the reader.
        expect(parts).not.toContain('finish')
        expect(parts[parts.length - 1]).toBe('abort')
        expect(unhandled).toEqual([])
      },
    )
  })
})
