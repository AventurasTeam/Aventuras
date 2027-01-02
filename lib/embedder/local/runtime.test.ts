import { afterEach, describe, expect, it, vi } from 'vitest'

import { boundedSignal } from '@/lib/abort'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import type {
  EmbedderBridge,
  EmbedderInstalledFolder,
  EmbedderWriteResult,
} from '@/types/embedder-bridge'

import { __resetRemovalMarksForTest, tryMarkLocalModelForRemoval } from './removal-mark'
import {
  countTokensLocal,
  embedLocal,
  envelopeToError,
  listInstalledLocal,
  setLocalModelEp,
  smokeTestLocal,
} from './runtime'
import type { ExecutionProviderName } from '../execution-providers'
import { EmbedderCallError, EmbedderCancelledError, EmbedderInitError } from '../types'

type EmbedArgs = Parameters<EmbedderBridge['embed']>[0]
type EmbedResult = Awaited<ReturnType<EmbedderBridge['embed']>>
type BridgeStub = Pick<EmbedderBridge, 'embed' | 'cancelEmbed'>

// A CALL failure whose message merely reads like a cancel — named for its envelope
// tier so these tests aren't misread as cancel coverage.
const CALL_FAILED: EmbedResult = {
  ok: false,
  error: { kind: 'call', message: 'embed cancelled' },
}
// Both values round-trip through Float32Array exactly, so the assertion can
// name them literally.
const ONE_VECTOR: EmbedResult = { ok: true, vectors: [[0.5, -0.25]], dim: 2, truncated: [] }

function stubBridge(bridge: BridgeStub): void {
  vi.stubGlobal('window', { aventurasEmbedder: bridge })
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a rejection, got a resolved value')
    },
    (error: unknown) => error,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  __resetRemovalMarksForTest()
})

describe('envelopeToError', () => {
  it('maps kind "init" to EmbedderInitError, preserving the message', () => {
    const error = envelopeToError({ kind: 'init', message: 'session never came up' })
    expect(error).toBeInstanceOf(EmbedderInitError)
    expect(error.message).toBe('session never came up')
  })

  it('maps kind "call" to EmbedderCallError, preserving the message', () => {
    const logError = vi.spyOn(logger, 'error').mockImplementation(() => {})

    const error = envelopeToError({ kind: 'call', message: 'run failed' })

    expect(error).toBeInstanceOf(EmbedderCallError)
    expect(error.message).toBe('run failed')
    expect(logError).toHaveBeenCalledWith('embedder.local_runtime_failed', expect.anything())
  })

  it('maps kind "cancelled" to its own class, without an error-level entry', () => {
    const logError = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const logDebug = vi.spyOn(logger, 'debug').mockImplementation(() => {})

    const error = envelopeToError({ kind: 'cancelled', message: 'embed cancelled' })

    // Its own class, not EmbedderCallError: the sync stage reads the difference to
    // return a cancelled arm, so a consumer can't handle a user stop as a fault.
    expect(error).toBeInstanceOf(EmbedderCancelledError)
    expect(logError).not.toHaveBeenCalled()
    expect(logDebug).toHaveBeenCalledWith('embedder.local_embed_cancelled', expect.anything())
  })
})

describe('embedLocal cancel vs timeout', () => {
  // Cancel and timeout both reach main as a bare aborted signal, so both come back in
  // this envelope; only the renderer tells them apart, and confusing them hides a fault.
  const CANCELLED: EmbedResult = {
    ok: false,
    error: { kind: 'cancelled', message: 'embed cancelled' },
  }

  it('logs a user cancel at debug and never at error', async () => {
    const logError = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const logDebug = vi.spyOn(logger, 'debug').mockImplementation(() => {})
    const controller = new AbortController()
    const bounded = boundedSignal(controller.signal, 60_000)
    stubBridge({
      embed: vi.fn(async (_args: EmbedArgs) => {
        controller.abort()
        return CANCELLED
      }),
      cancelEmbed: vi.fn(async () => undefined),
    })

    const error = await rejectionOf(embedLocal('model-a', ['a text'], bounded.signal))
    bounded.dispose()

    expect(error).toBeInstanceOf(EmbedderCancelledError)
    expect(logError).not.toHaveBeenCalled()
    expect(logDebug).toHaveBeenCalledWith('embedder.local_embed_cancelled', expect.anything())
  })

  it('logs an expired bound at error, as the provider fault it is', async () => {
    const logError = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const logDebug = vi.spyOn(logger, 'debug').mockImplementation(() => {})
    // Expires while the bridge call is outstanding, which is the real ordering:
    // the embed is already in flight when the bound runs out.
    const bounded = boundedSignal(undefined, 1)
    stubBridge({
      embed: vi.fn(async (_args: EmbedArgs) => {
        await new Promise((resolve) => setTimeout(resolve, 20))
        return CANCELLED
      }),
      cancelEmbed: vi.fn(async () => undefined),
    })

    const error = await rejectionOf(embedLocal('model-a', ['a text'], bounded.signal))
    bounded.dispose()

    expect(error).toBeInstanceOf(EmbedderCallError)
    expect((error as EmbedderCallError).message).toBe('embed timed out')
    expect(logDebug).not.toHaveBeenCalledWith('embedder.local_embed_cancelled', expect.anything())
    expect(logError).toHaveBeenCalledWith('embedder.local_runtime_failed', expect.anything())
  })
})

describe('embedLocal', () => {
  it('sends no requestId when no signal could ask for a cancel', async () => {
    const embed = vi.fn(async (_args: EmbedArgs) => ONE_VECTOR)
    const cancelEmbed = vi.fn(async () => undefined)
    stubBridge({ embed, cancelEmbed })

    const result = await embedLocal('model-a', ['a text'])

    expect(embed).toHaveBeenCalledWith({ modelId: 'model-a', texts: ['a text'] })
    expect(result.dim).toBe(2)
    expect(Array.from(result.vectors[0])).toEqual([0.5, -0.25])
  })

  it('refuses an already-aborted signal without reaching the bridge', async () => {
    const embed = vi.fn(async (_args: EmbedArgs) => ONE_VECTOR)
    const cancelEmbed = vi.fn(async () => undefined)
    stubBridge({ embed, cancelEmbed })

    const error = await rejectionOf(embedLocal('model-a', ['a text'], AbortSignal.abort()))

    expect(error).toBeInstanceOf(EmbedderCancelledError)
    expect((error as Error).message).toBe('embed cancelled')
    expect(embed).not.toHaveBeenCalled()
  })

  // runSyncStage lists tables and queries a family per kind before the embed, so a
  // bound can expire in that window; read as a user cancel it retries a dead provider.
  it('reports a bound that expired before the embed as a timeout', async () => {
    const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const embed = vi.fn(async (_args: EmbedArgs) => ONE_VECTOR)
    const cancelEmbed = vi.fn(async () => undefined)
    stubBridge({ embed, cancelEmbed })
    const bounded = boundedSignal(undefined, 0)
    await vi.waitFor(() => expect(bounded.signal.aborted).toBe(true))

    const error = await rejectionOf(embedLocal('model-a', ['a text'], bounded.signal))

    expect((error as Error).message).toBe('embed timed out')
    expect(embed).not.toHaveBeenCalled()
    expect(errorLog).toHaveBeenCalledWith('embedder.local_runtime_failed', {
      kind: 'call',
      error: 'embed timed out',
    })
    bounded.dispose()
    errorLog.mockRestore()
  })

  it('cancels under the same requestId the embed was sent with', async () => {
    const controller = new AbortController()
    let sentRequestId: string | undefined
    const cancelEmbed = vi.fn(async () => undefined)
    const embed = vi.fn(async (args: EmbedArgs) => {
      sentRequestId = args.requestId
      controller.abort()
      return CALL_FAILED
    })
    stubBridge({ embed, cancelEmbed })

    const error = await rejectionOf(embedLocal('model-a', ['a text'], controller.signal))

    expect(error).toBeInstanceOf(EmbedderCallError)
    expect((error as Error).message).toBe('embed cancelled')
    expect(sentRequestId).toEqual(expect.stringMatching(/\S/))
    // Any other id names a controller main does not hold, so the embed runs on.
    expect(cancelEmbed).toHaveBeenCalledWith({ requestId: sentRequestId })
  })

  it('releases the abort listener once the embed resolves', async () => {
    const controller = new AbortController()
    const cancelEmbed = vi.fn(async () => undefined)
    const embed = vi.fn(async (_args: EmbedArgs) => ONE_VECTOR)
    stubBridge({ embed, cancelEmbed })

    await embedLocal('model-a', ['a text'], controller.signal)
    controller.abort()

    expect(cancelEmbed).not.toHaveBeenCalled()
  })

  it('logs a failing cancel rather than leaking an unhandled rejection', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const controller = new AbortController()
    const cancelEmbed = vi.fn(async () => {
      throw new Error('bridge closed')
    })
    const embed = vi.fn(async (_args: EmbedArgs) => {
      controller.abort()
      return CALL_FAILED
    })
    stubBridge({ embed, cancelEmbed })

    await rejectionOf(embedLocal('model-a', ['a text'], controller.signal))
    await Promise.resolve()

    expect(warn).toHaveBeenCalledWith('embedder.cancel_embed_failed', { error: 'bridge closed' })
  })
})

describe('listInstalledLocal', () => {
  const LEGACY_MINILM: EmbedderInstalledFolder = {
    id: 'Xenova/all-MiniLM-L6-v2',
    dirName: 'xenova--all-minilm-l6-v2',
    sizeBytes: 90_000,
    fileNames: [
      'meta.json',
      'model.onnx',
      'config.json',
      'tokenizer.json',
      'tokenizer_config.json',
    ],
    meta: { ok: true, value: { id: 'Xenova/all-MiniLM-L6-v2', installedAt: 123 } },
    runtime: null,
    lastTest: null,
  }

  it("derives main's folder listing, backfilling a legacy curated manifest from the catalog", async () => {
    vi.stubGlobal('window', {
      aventurasEmbedder: { listInstalled: vi.fn(async () => [LEGACY_MINILM]) },
    })

    await expect(listInstalledLocal()).resolves.toEqual([
      {
        id: 'Xenova/all-MiniLM-L6-v2',
        dirName: 'xenova--all-minilm-l6-v2',
        sizeBytes: 90_000,
        corruptMeta: false,
        source: 'catalog',
        installedAt: 123,
        dim: 384,
        files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
        missingFiles: [],
      },
    ])
  })

  it('rejects when the listing does, rather than reading as nothing installed', async () => {
    vi.stubGlobal('window', {
      aventurasEmbedder: {
        listInstalled: vi.fn(async () => {
          throw new Error('EACCES: embedders root')
        }),
      },
    })

    await expect(listInstalledLocal()).rejects.toThrow('EACCES: embedders root')
  })
})

describe('the removal mark and the hold (desktop)', () => {
  const MODEL = 'Acme/Held-Model'

  function heldCallBridge() {
    return {
      embed: vi.fn(async (_args: EmbedArgs) => ONE_VECTOR),
      countTokens: vi.fn(async () => ({ ok: true as const, counts: [3] })),
      smokeTest: vi.fn(async () => ({ ok: true as const, dim: 2 })),
      setRuntimeEp: vi.fn(async () => ({ ok: true as const })),
      cancelEmbed: vi.fn(async () => undefined),
    }
  }

  type HeldCall = [
    name: string,
    method: 'embed' | 'countTokens' | 'smokeTest' | 'setRuntimeEp',
    call: () => Promise<unknown>,
  ]
  const HELD_CALLS: HeldCall[] = [
    ['embedLocal', 'embed', () => embedLocal(MODEL, ['a text'])],
    ['countTokensLocal', 'countTokens', () => countTokensLocal(MODEL, ['a text'])],
    ['smokeTestLocal', 'smokeTest', () => smokeTestLocal(MODEL)],
    [
      'setLocalModelEp',
      'setRuntimeEp',
      () => setLocalModelEp(MODEL, 'cpu', 'user', { test: true }),
    ],
  ]

  it.each(HELD_CALLS)(
    '%s refuses a marked model without reaching the bridge',
    async (_name, method, call) => {
      const bridge = heldCallBridge()
      vi.stubGlobal('window', { aventurasEmbedder: bridge })
      tryMarkLocalModelForRemoval(MODEL)

      const error = await rejectionOf(call())

      expect(error).toBeInstanceOf(EmbedderInitError)
      expect(bridge[method]).not.toHaveBeenCalled()
    },
  )

  it.each(HELD_CALLS)('%s holds the model until it settles', async (_name, _method, call) => {
    vi.stubGlobal('window', { aventurasEmbedder: heldCallBridge() })

    const pending = call()
    expect(tryMarkLocalModelForRemoval(MODEL)).toEqual({ ok: false, reason: 'held' })
    await pending

    expect(tryMarkLocalModelForRemoval(MODEL).ok).toBe(true)
  })
})

describe('setLocalModelEp (desktop)', () => {
  const MODEL = 'Acme/Ep-Model'

  function stubSetRuntimeEp(impl: EmbedderBridge['setRuntimeEp']) {
    const setRuntimeEp = vi.fn<EmbedderBridge['setRuntimeEp']>(impl)
    vi.stubGlobal('window', { aventurasEmbedder: { setRuntimeEp } })
    return setRuntimeEp
  }

  it.each<[ExecutionProviderName, 'catalog' | 'user', boolean]>([
    ['coreml', 'catalog', true],
    ['cpu', 'user', false],
  ])('sends %s, source %s and test %s to main as given', async (ep, source, test) => {
    const setRuntimeEp = stubSetRuntimeEp(async () => ({ ok: true }))

    await setLocalModelEp(MODEL, ep, source, { test })

    expect(setRuntimeEp).toHaveBeenCalledWith({ modelId: MODEL, ep, source, test })
  })

  it("rejects with EmbedderInitError carrying main's refusal", async () => {
    stubSetRuntimeEp(async () => ({ ok: false, message: 'CoreML could not compile the graph' }))

    const error = await rejectionOf(setLocalModelEp(MODEL, 'coreml', 'user', { test: true }))

    expect(error).toBeInstanceOf(EmbedderInitError)
    expect((error as Error).message).toBe('CoreML could not compile the graph')
  })

  it.each([
    ['folder-held', t('embedder:executionProvider.refused.folderHeld')],
    ['change-running', t('embedder:executionProvider.refused.changeRunning')],
  ] as const)(
    'rejects a refusal main types as %s with its copy, not English from main',
    async (reason, copy) => {
      stubSetRuntimeEp(async () => ({ ok: false, reason }))

      const error = await rejectionOf(setLocalModelEp(MODEL, 'coreml', 'user', { test: true }))

      expect(error).toBeInstanceOf(EmbedderInitError)
      expect((error as Error).message).toBe(copy)
      expect(copy).not.toMatch(/^embedder:/)
    },
  )

  it('holds the model until main answers, so a remove is refused meanwhile', async () => {
    const answer = Promise.withResolvers<EmbedderWriteResult>()
    const setRuntimeEp = stubSetRuntimeEp(() => answer.promise)

    const change = setLocalModelEp(MODEL, 'cpu', 'user', { test: false })
    await vi.waitFor(() => expect(setRuntimeEp).toHaveBeenCalled())
    expect(tryMarkLocalModelForRemoval(MODEL)).toEqual({ ok: false, reason: 'held' })

    answer.resolve({ ok: true })
    await change
    expect(tryMarkLocalModelForRemoval(MODEL).ok).toBe(true)
  })
})
