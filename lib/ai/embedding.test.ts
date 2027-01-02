import { getEventListeners } from 'node:events'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { boundedSignal } from '@/lib/abort'
import {
  __resetDiagnosticsGate,
  __resetHttpCallKnownSecrets,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
} from '@/lib/diagnostics'
import { EmbedderCallError, EmbedderCancelledError, EmbedderInitError } from '@/lib/embedder'

import {
  DEFAULT_EMBED_BATCH_TOKEN_LIMIT,
  embedViaProvider,
  MAX_EMBED_BATCH_ROWS,
  MAX_PARALLEL_EMBED_BATCHES,
  packEmbedBatches,
} from './embedding'
import type { ProviderInstanceWithStub } from './types'

const { countTokensMock } = vi.hoisted(() => ({
  countTokensMock: vi.fn<(text: string) => number>(),
}))

vi.mock('@/lib/tokens', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, countTokens: countTokensMock }
})

const provider: ProviderInstanceWithStub = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-local',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}

function embeddingsResponse(vectors: number[][]): Response {
  return new Response(
    JSON.stringify({
      data: vectors.map((embedding) => ({ embedding, object: 'embedding' })),
      model: 'text-embedding-3-small',
      usage: { prompt_tokens: 4, total_tokens: 4 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )
}

// retry-after-ms 0: the SDK retries a 5xx twice, and the header skips its 2 s and 4 s waits.
function errorResponse(status: number): Response {
  return new Response(JSON.stringify({ error: { message: `upstream answered ${status}` } }), {
    status,
    headers: { 'content-type': 'application/json', 'retry-after-ms': '0' },
  })
}

/** `t0`, `t1`, …: each text names its input index. */
function texts(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `t${i}`)
}

function indexOf(text: string): number {
  return Number(text.slice(1))
}

type Wire = { texts: string[]; request: Request }
type HeldWire = Wire & { release: (response: Response) => void }

/** One `[index, 1]` vector per text, so each vector names the input it answers. */
function indexedResponse(wire: Wire): Response {
  return embeddingsResponse(wire.texts.map((text) => [indexOf(text), 1]))
}

function byFirstIndex(a: Wire, b: Wire): number {
  return indexOf(a.texts[0]) - indexOf(b.texts[0])
}

/** A chunk reaches fetch in microtasks, so a timer turn is past any that was let through. */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/** The network under the capture fetch: answers each request, counting them and the most in flight. */
function stubNetwork(answer: (wire: Wire) => Response | Promise<Response>): {
  wires: Wire[]
  sent: () => number
  peak: () => number
} {
  const wires: Wire[] = []
  let sent = 0
  let inFlight = 0
  let peak = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    sent += 1
    inFlight += 1
    peak = Math.max(peak, inFlight)
    try {
      const request = new Request(input, init)
      const body = (await request.clone().json()) as { input: string[] }
      const wire: Wire = { texts: body.input, request }
      wires.push(wire)
      return await answer(wire)
    } finally {
      inFlight -= 1
    }
  })
  return { wires, sent: () => sent, peak: () => peak }
}

/** Holds each request until the test releases it; an aborted one rejects as fetch does. */
function holding(held: HeldWire[]): (wire: Wire) => Promise<Response> {
  return (wire) =>
    new Promise<Response>((resolve, reject) => {
      const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'))
      if (wire.request.signal.aborted) {
        abort()
      } else {
        wire.request.signal.addEventListener('abort', abort)
        held.push({ ...wire, release: resolve })
      }
    })
}

beforeEach(() => {
  countTokensMock.mockReset().mockReturnValue(1)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the embed batch limits', () => {
  it('hold the values canon gives', () => {
    expect(DEFAULT_EMBED_BATCH_TOKEN_LIMIT).toBe(64_000)
    expect(MAX_EMBED_BATCH_ROWS).toBe(96)
    expect(MAX_PARALLEL_EMBED_BATCHES).toBe(2)
  })
})

describe('packEmbedBatches', () => {
  const sizes = (batches: number[][]): number[] => batches.map((batch) => batch.length)

  it('fills each chunk to the token limit, in input order', () => {
    const batches = packEmbedBatches(texts(200), 64_000, () => 900)

    expect(sizes(batches)).toEqual([71, 71, 58])
    expect(batches.flat()).toEqual(Array.from({ length: 200 }, (_, i) => i))
  })

  it('keeps a chunk that lands exactly on the limit', () => {
    expect(packEmbedBatches(texts(4), 1_800, () => 900)).toEqual([
      [0, 1],
      [2, 3],
    ])
  })

  it('packs to a smaller limit', () => {
    const batches = packEmbedBatches(texts(200), 8_192, () => 900)

    expect(batches).toHaveLength(23)
    expect(batches[22]).toEqual([198, 199])
  })

  it('caps a chunk at 96 texts', () => {
    expect(sizes(packEmbedBatches(texts(200), 64_000, () => 10))).toEqual([96, 96, 8])
  })

  it('puts a text over the limit in a chunk of its own', () => {
    const count = (text: string): number => (text === 't4' ? 70_000 : 10)

    expect(packEmbedBatches(texts(10), 64_000, count)).toEqual([[0, 1, 2, 3], [4], [5, 6, 7, 8, 9]])
  })

  it('puts a first text over the limit alone too', () => {
    const count = (text: string): number => (text === 't0' ? 70_000 : 10)

    expect(packEmbedBatches(texts(2), 64_000, count)).toEqual([[0], [1]])
  })

  it('counts nothing for one text', () => {
    const count = vi.fn(() => 1)

    expect(packEmbedBatches(['t0'], 64_000, count)).toEqual([[0]])
    expect(count).not.toHaveBeenCalled()
  })

  it('packs no texts into no chunks', () => {
    expect(packEmbedBatches([], 64_000, () => 1)).toEqual([])
  })
})

describe('embedViaProvider', () => {
  it('embeds texts via the openai-compatible embeddings endpoint, in order', async () => {
    let calledUrl = ''
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      calledUrl = new Request(input).url
      return embeddingsResponse([
        [0.1, 0.2, 0.3],
        [0.4, 0.5, 0.6],
      ])
    })

    const result = await embedViaProvider(provider, 'text-embedding-3-small', ['a', 'b'])

    expect(calledUrl).toBe('http://localhost:1234/v1/embeddings')
    expect(result.dim).toBe(3)
    expect(result.vectors).toHaveLength(2)
    expect(result.vectors[0]).toBeInstanceOf(Float32Array)
    expect(Array.from(result.vectors[0])).toEqual([0.1, 0.2, 0.3].map((n) => Math.fround(n)))
    expect(Array.from(result.vectors[1])).toEqual([0.4, 0.5, 0.6].map((n) => Math.fround(n)))
  })

  it('threads a dimensions param through to the request body', async () => {
    let requestBody: unknown
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      requestBody = await new Request(input).json()
      return embeddingsResponse([[0.1, 0.2, 0.3, 0.4]])
    })

    await embedViaProvider(provider, 'text-embedding-3-small', ['a'], { dimensions: 4 })

    expect(requestBody).toMatchObject({ dimensions: 4 })
  })

  it('still sends dimensions when the display name contains a dot', async () => {
    let requestBody: unknown
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      requestBody = await new Request(input).json()
      return embeddingsResponse([[0.1, 0.2, 0.3, 0.4]])
    })

    // The adapter name matches the generation registry's, whatever the display name.
    await embedViaProvider(
      { ...provider, displayName: 'api.openai.com' },
      'text-embedding-3-small',
      ['a'],
      { dimensions: 4 },
    )

    expect(requestBody).toMatchObject({ dimensions: 4 })
  })

  it('omits the dimensions param from the request body when not passed', async () => {
    let requestBody: unknown
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      requestBody = await new Request(input).json()
      return embeddingsResponse([[0.1, 0.2, 0.3]])
    })

    await embedViaProvider(provider, 'text-embedding-3-small', ['a'])

    expect(requestBody).not.toHaveProperty('dimensions')
  })

  it("sends the provider's custom headers on every request", async () => {
    const network = stubNetwork(indexedResponse)

    await embedViaProvider(
      { ...provider, customHeaders: { 'X-Proxy-Auth': 'tok-77' } },
      'm',
      texts(192),
    )

    expect(network.wires.map((wire) => wire.request.headers.get('x-proxy-auth'))).toEqual([
      'tok-77',
      'tok-77',
    ])
  })

  it('rejects anthropic providers with an init error (no embedding endpoint)', async () => {
    const anthropicProvider: ProviderInstanceWithStub = {
      id: 'prov-anthropic',
      type: 'anthropic',
      displayName: 'Anthropic',
      apiKey: 'sk-ant',
      favoriteModelIds: [],
    }

    let caught: unknown
    try {
      await embedViaProvider(anthropicProvider, 'claude-3-haiku-20240307', ['a'])
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(EmbedderInitError)
    expect((caught as EmbedderInitError).kind).toBe('init')
  })

  it('throws an init error when an openai-compatible provider is missing an endpoint', async () => {
    const missingEndpoint = { ...provider, endpoint: undefined }

    let caught: unknown
    try {
      await embedViaProvider(missingEndpoint, 'text-embedding-3-small', ['a'])
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(EmbedderInitError)
    expect((caught as EmbedderInitError).kind).toBe('init')
  })

  it('maps a 401 response to an init error, not a call error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    )

    let caught: unknown
    try {
      await embedViaProvider(provider, 'text-embedding-3-small', ['a'])
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(EmbedderInitError)
    expect((caught as EmbedderInitError).kind).toBe('init')
  })

  // Embedding calls are outside the context window check: an overflow is a plain call error here.
  it('maps an overflow 400 to a call error carrying the provider message', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            message: 'input (9000 tokens) exceeds the available context size (8192 tokens)',
            type: 'exceed_context_size_error',
          },
        }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      ),
    )

    let caught: unknown
    try {
      await embedViaProvider(provider, 'text-embedding-3-small', ['a'])
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(EmbedderCallError)
    expect((caught as EmbedderCallError).message).toBe(
      'input (9000 tokens) exceeds the available context size (8192 tokens)',
    )
  })

  it('maps a network failure during embedMany to a call error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'))

    let caught: unknown
    try {
      await embedViaProvider(provider, 'text-embedding-3-small', ['a'])
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(EmbedderCallError)
    expect((caught as EmbedderCallError).kind).toBe('call')
  })

  it('throws a call error when the response returns mismatched vector dims', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      embeddingsResponse([
        [0.1, 0.2],
        [0.1, 0.2, 0.3],
      ]),
    )

    let caught: unknown
    try {
      await embedViaProvider(provider, 'text-embedding-3-small', ['a', 'b'])
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(EmbedderCallError)
    expect((caught as EmbedderCallError).kind).toBe('call')
  })
})

describe('embedViaProvider packing', () => {
  it('sends 200 texts at 900 tokens as 71, 71 and 58 with no limit set', async () => {
    countTokensMock.mockReturnValue(900)
    const network = stubNetwork(indexedResponse)

    await embedViaProvider(provider, 'm', texts(200))

    expect([...network.wires].sort(byFirstIndex).map((wire) => wire.texts.length)).toEqual([
      71, 71, 58,
    ])
  })

  it("packs to the provider's embedBatchTokenLimit", async () => {
    countTokensMock.mockReturnValue(900)
    const network = stubNetwork(indexedResponse)

    await embedViaProvider({ ...provider, embedBatchTokenLimit: 8_192 }, 'm', texts(200))

    const wires = [...network.wires].sort(byFirstIndex)
    expect(wires).toHaveLength(23)
    expect(wires[22]?.texts).toEqual(['t198', 't199'])
  })

  it('sends 200 short texts as 96, 96 and 8', async () => {
    countTokensMock.mockReturnValue(10)
    const network = stubNetwork(indexedResponse)

    await embedViaProvider(provider, 'm', texts(200))

    expect([...network.wires].sort(byFirstIndex).map((wire) => wire.texts.length)).toEqual([
      96, 96, 8,
    ])
  })

  it('sends a text over the limit in a request of its own', async () => {
    countTokensMock.mockImplementation((text) => (text === 't4' ? 70_000 : 10))
    const network = stubNetwork(indexedResponse)

    await embedViaProvider(provider, 'm', texts(10))

    expect([...network.wires].sort(byFirstIndex).map((wire) => wire.texts)).toEqual([
      ['t0', 't1', 't2', 't3'],
      ['t4'],
      ['t5', 't6', 't7', 't8', 't9'],
    ])
  })

  it('counts no tokens for a call of one text', async () => {
    const network = stubNetwork(indexedResponse)

    await embedViaProvider(provider, 'm', ['t0'])

    expect(countTokensMock).not.toHaveBeenCalled()
    expect(network.sent()).toBe(1)
  })
})

describe('embedViaProvider chunks in flight', () => {
  it('maps each vector to its input when chunks answer out of order', async () => {
    const held: HeldWire[] = []
    stubNetwork(holding(held))

    const call = embedViaProvider(provider, 'm', texts(200))
    await vi.waitFor(() => expect(held).toHaveLength(2))
    const [first, second] = [...held].sort(byFirstIndex)
    second.release(indexedResponse(second))
    // The second chunk's worker moving on to the third proves the second landed first.
    await vi.waitFor(() => expect(held).toHaveLength(3))
    first.release(indexedResponse(first))
    held[2].release(indexedResponse(held[2]))
    const { vectors, dim } = await call

    expect(dim).toBe(2)
    expect(vectors.map((vector) => vector[0])).toEqual(Array.from({ length: 200 }, (_, i) => i))
  })

  it('keeps two requests in flight, never three', async () => {
    const held: HeldWire[] = []
    const network = stubNetwork(holding(held))

    const call = embedViaProvider(provider, 'm', texts(200))
    await vi.waitFor(() => expect(held).toHaveLength(2))
    await settle()
    expect(network.sent()).toBe(2)
    held[0].release(indexedResponse(held[0]))
    await vi.waitFor(() => expect(held).toHaveLength(3))
    held[1].release(indexedResponse(held[1]))
    held[2].release(indexedResponse(held[2]))
    await call

    expect(network.sent()).toBe(3)
    expect(network.peak()).toBe(2)
  })

  it('aborts the sibling in flight when a chunk answers 500, and rejects as a call error', async () => {
    const held: HeldWire[] = []
    let siblingHeld!: () => void
    const siblingIsHeld = new Promise<void>((resolve) => {
      siblingHeld = resolve
    })
    stubNetwork(async (wire) => {
      if (wire.texts[0] !== 't0') {
        const answer = holding(held)(wire)
        siblingHeld()
        return answer
      }
      await siblingIsHeld
      return errorResponse(500)
    })

    await expect(embedViaProvider(provider, 'm', texts(192))).rejects.toBeInstanceOf(
      EmbedderCallError,
    )

    expect(held).toHaveLength(1)
    expect(held[0].request.signal.aborted).toBe(true)
  })

  it('rejects as an init error when a chunk answers 401', async () => {
    const held: HeldWire[] = []
    stubNetwork((wire) => (wire.texts[0] === 't0' ? errorResponse(401) : holding(held)(wire)))

    await expect(embedViaProvider(provider, 'm', texts(192))).rejects.toBeInstanceOf(
      EmbedderInitError,
    )
  })

  it('rejects chunks that answer different dimensions', async () => {
    stubNetwork((wire) =>
      embeddingsResponse(
        wire.texts.map(() => (wire.texts[0] === 't0' ? [0.1, 0.2] : [0.1, 0.2, 0.3])),
      ),
    )

    const call = embedViaProvider(provider, 'm', texts(192))

    await expect(call).rejects.toBeInstanceOf(EmbedderCallError)
    await expect(call).rejects.toThrow(
      'provider returned embedding vectors of mismatched dimension',
    )
  })

  it("sends no queued chunk once the caller's signal aborts", async () => {
    const held: HeldWire[] = []
    const network = stubNetwork(holding(held))
    const caller = new AbortController()

    const call = embedViaProvider(provider, 'm', texts(200), { abortSignal: caller.signal })
    await vi.waitFor(() => expect(held).toHaveLength(2))
    caller.abort()

    await expect(call).rejects.toBeInstanceOf(EmbedderCancelledError)
    await settle()
    expect(network.sent()).toBe(2)
    expect(held.map((wire) => wire.request.signal.aborted)).toEqual([true, true])
  })

  it('sends no further chunk when the caller aborts while the chunks in flight still land', async () => {
    const caller = new AbortController()
    let bothSent!: () => void
    const inFlight = new Promise<void>((resolve) => {
      bothSent = resolve
    })
    // Answered whatever the signal says, so both chunks land and only the loop can hold the third.
    const network = stubNetwork(async (wire) => {
      if (network.sent() === 2) {
        caller.abort()
        bothSent()
      }
      await inFlight
      return indexedResponse(wire)
    })

    await expect(
      embedViaProvider(provider, 'm', texts(200), { abortSignal: caller.signal }),
    ).rejects.toBeInstanceOf(EmbedderCancelledError)
    expect(network.sent()).toBe(2)
  })

  it("leaves no listener on the caller's signal once the call settles", async () => {
    stubNetwork(indexedResponse)
    const caller = new AbortController()

    await embedViaProvider(provider, 'm', texts(192), { abortSignal: caller.signal })

    expect(getEventListeners(caller.signal, 'abort')).toEqual([])
  })

  it('sends nothing under a signal that already aborted', async () => {
    const network = stubNetwork(indexedResponse)
    const caller = new AbortController()
    caller.abort()

    await expect(
      embedViaProvider(provider, 'm', texts(2), { abortSignal: caller.signal }),
    ).rejects.toBeInstanceOf(EmbedderCancelledError)
    expect(network.sent()).toBe(0)
  })

  // lib/embedder/local/cancel.ts: an expiry aborts like a stop and is told apart by its cause.
  it("keeps a bounded signal's expiry a failed call, in flight or before it starts", async () => {
    const held: HeldWire[] = []
    stubNetwork(holding(held))
    const bounded = boundedSignal(undefined, 10)

    const inFlight = embedViaProvider(provider, 'm', texts(192), { abortSignal: bounded.signal })

    await expect(inFlight).rejects.toBeInstanceOf(EmbedderCallError)
    expect(held).toHaveLength(2)
    await expect(
      embedViaProvider(provider, 'm', texts(2), { abortSignal: bounded.signal }),
    ).rejects.toThrow('provider embedding aborted')
    bounded.dispose()
  })

  it('keeps a chunk failure that came before a stop a failure', async () => {
    const held: HeldWire[] = []
    const caller = new AbortController()
    stubNetwork((wire) => {
      if (wire.texts[0] === 't0') return errorResponse(401)
      // The failure aborts this sibling, and the caller stops on hearing it.
      wire.request.signal.addEventListener('abort', () => caller.abort())
      return holding(held)(wire)
    })

    await expect(
      embedViaProvider(provider, 'm', texts(192), { abortSignal: caller.signal }),
    ).rejects.toBeInstanceOf(EmbedderInitError)
    expect(caller.signal.aborted).toBe(true)
  })
})

describe('embedViaProvider under a runtime with no AbortSignal.any', () => {
  beforeEach(() => {
    vi.spyOn(AbortSignal, 'any').mockImplementation(() => {
      throw new TypeError('AbortSignal.any is not a function')
    })
  })

  it('completes a two-chunk call', async () => {
    const network = stubNetwork(indexedResponse)

    const { vectors } = await embedViaProvider(provider, 'm', texts(192), {
      abortSignal: new AbortController().signal,
    })

    expect(network.sent()).toBe(2)
    expect(vectors).toHaveLength(192)
    expect(AbortSignal.any).not.toHaveBeenCalled()
  })

  it("aborts every request in flight on the caller's abort", async () => {
    const held: HeldWire[] = []
    stubNetwork(holding(held))
    const caller = new AbortController()

    const call = embedViaProvider(provider, 'm', texts(192), { abortSignal: caller.signal })
    await vi.waitFor(() => expect(held).toHaveLength(2))
    caller.abort()

    await expect(call).rejects.toBeInstanceOf(EmbedderCancelledError)
    expect(held.map((wire) => wire.request.signal.aborted)).toEqual([true, true])
  })
})

describe('embed call capture', () => {
  const KEY = 'sk-embed-redaction-probe-0007'
  // 20 characters: the floor for a value to join the known-secret set.
  const PROXY_VALUE = 'proxy-token-20-chars'

  beforeEach(() => {
    clearBuffers()
    __resetHttpCallKnownSecrets()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  })

  afterEach(() => {
    __resetDiagnosticsGate()
    __resetHttpCallKnownSecrets()
    clearBuffers()
  })

  // Never stored: the known-secret set starts empty, so only the call's own registration hides them.
  it('sends the key and the custom header, and the call log holds neither', async () => {
    expect(PROXY_VALUE).toHaveLength(20)
    const network = stubNetwork(indexedResponse)
    const unsaved: ProviderInstanceWithStub = {
      ...provider,
      id: 'unsaved-embed',
      apiKey: KEY,
      customHeaders: { 'X-Proxy-Auth': PROXY_VALUE },
    }

    await embedViaProvider(unsaved, 'm', texts(2))

    const sent = network.wires.find(
      (wire) => wire.request.headers.get('x-proxy-auth') === PROXY_VALUE,
    )
    expect(sent?.request.headers.get('authorization')).toBe(`Bearer ${KEY}`)
    const calls = getDiagnosticsSnapshot().httpCalls
    expect(calls).toHaveLength(1)
    expect(calls[0]?.source).toBe('provider:unsaved-embed')
    expect(calls[0]?.requestHeaders['x-proxy-auth']).toBe('***')
    expect(calls[0]?.requestHeaders.authorization).toBe('***')
    expect(JSON.stringify(calls)).not.toContain(KEY)
    expect(JSON.stringify(calls)).not.toContain(PROXY_VALUE)
  })

  it('stamps every captured call with the action id passed', async () => {
    stubNetwork(indexedResponse)

    await embedViaProvider(provider, 'm', texts(192), { actionId: 'act_1' })

    expect(getDiagnosticsSnapshot().httpCalls.map((call) => call.actionId)).toEqual([
      'act_1',
      'act_1',
    ])
  })

  it('stamps no action id when none is passed', async () => {
    stubNetwork(indexedResponse)

    await embedViaProvider(provider, 'm', texts(192))

    const calls = getDiagnosticsSnapshot().httpCalls
    expect(calls).toHaveLength(2)
    expect(calls.some((call) => 'actionId' in call)).toBe(false)
  })
})
