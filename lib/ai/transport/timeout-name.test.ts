import { generateText, streamText, type LanguageModel } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { boundedSignal } from '@/lib/abort'
import {
  __resetDiagnosticsGate,
  __resetHttpCallKnownSecrets,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
} from '@/lib/diagnostics'
import { EmbedderCallError } from '@/lib/embedder'

import { WIRE_MODEL_IDS, WIRE_TYPES, wireProvider, type WireType } from '../__tests__/wire-fixtures'
import { embedViaProvider } from '../embedding'
import { createProviderModel } from '../providers'

const BOUND_MS = 1000
const EXPIRED = 'bounded-signal-expired'

type StalledWire = { fetchImpl: typeof fetch; arrived: Promise<void> }

/** Never answers; rejects with its request signal's reason on abort, as fetch does on desktop. */
function stalledWire(): StalledWire {
  let arrive: () => void = () => undefined
  const arrived = new Promise<void>((resolve) => {
    arrive = () => resolve()
  })
  const fetchImpl: typeof fetch = (input) =>
    new Promise<Response>((_resolve, reject) => {
      if (!(input instanceof Request)) throw new Error('the capture hands its fetch a Request')
      const { signal } = input
      if (signal.aborted) reject(signal.reason)
      else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      arrive()
    })
  return { fetchImpl, arrived }
}

function modelOn(type: WireType, wire: StalledWire): LanguageModel {
  return createProviderModel(wireProvider(type), WIRE_MODEL_IDS[type], {
    settings: {},
    fetch: wire.fetchImpl,
  })
}

/** Runs `call` under a bound that expires once its request reaches the wire; what it threw. */
async function expireMidRequest(
  wire: StalledWire,
  call: (abortSignal: AbortSignal) => PromiseLike<unknown>,
): Promise<unknown> {
  const bounded = boundedSignal(undefined, BOUND_MS)
  try {
    const settled = call(bounded.signal).then(
      () => undefined,
      (error: unknown) => error,
    )
    await Promise.race([wire.arrived, settled])
    vi.advanceTimersByTime(BOUND_MS)
    return await settled
  } finally {
    bounded.dispose()
  }
}

function expectOneTimedOutRow(providerId: string): void {
  expect(getDiagnosticsSnapshot().httpCalls).toEqual([
    expect.objectContaining({
      source: `provider:${providerId}`,
      state: 'failed',
      errorName: 'TimeoutError',
      error: EXPIRED,
    }),
  ])
}

// The cause is recorded on the caller's signal object: an SDK path that merged signals would hand
// the capture a new one, and the row would lose its name.
describe('a call whose bound expires before its reply', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    clearBuffers()
    __resetHttpCallKnownSecrets()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    __resetDiagnosticsGate()
    __resetHttpCallKnownSecrets()
    clearBuffers()
  })

  it.each(WIRE_TYPES)('names a %s generateText call TimeoutError', async (type) => {
    const wire = stalledWire()

    const failure = await expireMidRequest(wire, (abortSignal) =>
      generateText({ model: modelOn(type, wire), prompt: 'P', maxRetries: 0, abortSignal }),
    )

    expect(failure).toBeDefined()
    expectOneTimedOutRow(`prov-${type}`)
  })

  it.each(WIRE_TYPES)('names a %s streamText call TimeoutError', async (type) => {
    const wire = stalledWire()

    await expireMidRequest(wire, (abortSignal) =>
      streamText({
        model: modelOn(type, wire),
        prompt: 'P',
        maxRetries: 0,
        abortSignal,
        onError: () => undefined,
      }).consumeStream(),
    )

    await vi.waitFor(() => {
      expectOneTimedOutRow(`prov-${type}`)
    })
  })

  it('names an embed call TimeoutError through its linked signal', async () => {
    const wire = stalledWire()
    vi.spyOn(globalThis, 'fetch').mockImplementation(wire.fetchImpl)

    const failure = await expireMidRequest(wire, (abortSignal) =>
      embedViaProvider(wireProvider('openai-compatible'), 'local-embed', ['t0'], { abortSignal }),
    )

    expect(failure).toBeInstanceOf(EmbedderCallError)
    expectOneTimedOutRow('prov-openai-compatible')
  })
})
