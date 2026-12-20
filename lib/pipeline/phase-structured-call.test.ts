import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import type {
  CallRetryError,
  generateStructured,
  PromptSectionsInput,
  ResolveModelConfig,
} from '@/lib/ai'

import { phaseStructuredCall, type PhaseStructuredOutcome } from './phase-structured-call'
import type { PhaseEmittedEvent } from './types'

const { generateStructuredMock } = vi.hoisted(() => ({
  generateStructuredMock: vi.fn<typeof generateStructured>(),
}))

vi.mock('@/lib/ai', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, generateStructured: generateStructuredMock }
})

const schema = z.object({ answer: z.string() })
const PROMPT = { system: 'Answer in one word.', user: 'Which turn?' }
const OPTIONS = { actionId: 'act_1', defaultMaxOutput: 8_000 }

const CONFIG: ResolveModelConfig = {
  providers: [
    {
      id: 'prov-1',
      type: 'openai-compatible',
      displayName: 'Local',
      apiKey: 'k',
      endpoint: 'http://x/v1',
      favoriteModelIds: [],
    },
  ],
  profiles: [
    {
      id: 'prof-lore',
      kind: 'agent',
      name: 'Lore',
      modelRef: { providerId: 'prov-1', modelId: 'm' },
      timeout: 45,
    },
  ],
  assignments: { 'lore-mgmt': 'prof-lore' },
}

const PARSE_RETRY: CallRetryError = {
  tier: 'parse',
  detail: 'Unexpected end of JSON input',
  attempt: 1,
}
const NETWORK_RETRY: CallRetryError = {
  tier: 'provider',
  reason: 'network',
  detail: 'fetch failed',
}
// generateStructured's error for an attempt past lore-mgmt's 45 s bound.
const TIMEOUT: CallRetryError = {
  tier: 'provider',
  reason: 'timeout',
  detail: 'lore-mgmt: timeout after 45000ms',
}
// The same timeout as the run reports it, its detail still prefixed.
const TIMEOUT_ERROR = {
  kind: 'provider',
  reason: 'timeout',
  detail: 'lore-mgmt: timeout after 45000ms',
}

async function run(
  signal: AbortSignal = new AbortController().signal,
  options: { actionId: string; defaultMaxOutput?: number } = OPTIONS,
): Promise<{
  events: PhaseEmittedEvent[]
  outcome: PhaseStructuredOutcome<{ answer: string }>
}> {
  const call = phaseStructuredCall({
    target: 'lore-mgmt',
    phaseName: 'boundary',
    prompt: PROMPT,
    schema,
    config: CONFIG,
    signal,
    options,
  })
  const events: PhaseEmittedEvent[] = []
  for (;;) {
    const step = await call.next()
    if (step.done) return { events, outcome: step.value }
    events.push(step.value)
  }
}

// Answers `aborted` once the signal it was handed aborts.
function hangUntilAborted(recoverable: readonly CallRetryError[] = []): void {
  generateStructuredMock.mockImplementation(
    (...args: unknown[]) =>
      new Promise((resolve) => {
        const signal = args[4] as AbortSignal
        const settle = () => resolve({ status: 'aborted', recoverable })
        if (signal.aborted) settle()
        else signal.addEventListener('abort', settle)
      }) as never,
  )
}

beforeEach(() => {
  generateStructuredMock.mockReset()
})

describe('phaseStructuredCall', () => {
  // generateStructured bounds each attempt: the phase arms nothing of its own.
  it("hands the call its target, prompt, schema, config and options, under the caller's own signal", async () => {
    generateStructuredMock.mockResolvedValue({
      status: 'ok',
      value: { answer: 't2' },
      recoverable: [],
    })
    const outer = new AbortController().signal

    await run(outer)

    expect(generateStructuredMock).toHaveBeenCalledOnce()
    const [target, prompt, sentSchema, config, signal, options] =
      generateStructuredMock.mock.calls[0]!
    expect(target).toBe('lore-mgmt')
    expect(prompt).toBe(PROMPT)
    expect(sentSchema).toBe(schema)
    expect(config).toBe(CONFIG)
    expect(options).toEqual({ actionId: 'act_1', defaultMaxOutput: 8_000 })
    expect(signal).toBe(outer)
  })

  it('sends only the action and the max output, an absent max output left absent', async () => {
    generateStructuredMock.mockResolvedValue({
      status: 'ok',
      value: { answer: 't2' },
      recoverable: [],
    })
    const none = { named: [], unnamed: [] }
    const stray = { actionId: 'act_1', sections: { halves: { system: none, user: none } } }
    // An upcast drops what the options type knows: the sections ride along unseen.
    const options: { actionId: string } = stray

    await run(undefined, options)

    expect(generateStructuredMock.mock.calls[0]![5]).toStrictEqual({ actionId: 'act_1' })
  })

  it('returns the value and the attempts it recovered from, one event per retried attempt', async () => {
    generateStructuredMock.mockResolvedValue({
      status: 'ok',
      value: { answer: 't2' },
      recoverable: [PARSE_RETRY],
    })

    expect(await run()).toEqual({
      events: [
        {
          type: 'recoverable_error',
          error: { kind: 'phase-logic', detail: 'Unexpected end of JSON input' },
        },
      ],
      outcome: { status: 'ok', value: { answer: 't2' }, recoverable: [PARSE_RETRY] },
    })
  })

  it('returns aborted on a cancel, after the events of the attempts it retried', async () => {
    hangUntilAborted([NETWORK_RETRY])
    const controller = new AbortController()

    const pending = run(controller.signal)
    controller.abort()

    expect(await pending).toEqual({
      events: [
        {
          type: 'recoverable_error',
          error: { kind: 'provider', reason: 'network', detail: 'fetch failed' },
        },
      ],
      outcome: { status: 'aborted' },
    })
  })

  // An attempt that timed out before the cancel stays a retried attempt; the call is a cancel.
  it('returns aborted for an aborted call, a timeout before it among the events', async () => {
    generateStructuredMock.mockResolvedValue({ status: 'aborted', recoverable: [TIMEOUT] })

    expect(await run()).toEqual({
      events: [{ type: 'recoverable_error', error: TIMEOUT_ERROR }],
      outcome: { status: 'aborted' },
    })
  })

  // classifier.md → Status block: the status keeps the bare cause, the reader the target's prefix.
  it('fails a call that timed out twice with the bare cause and the prefixed detail', async () => {
    generateStructuredMock.mockResolvedValue({
      status: 'failed',
      error: TIMEOUT,
      recoverable: [TIMEOUT],
    })

    expect(await run()).toEqual({
      events: [{ type: 'recoverable_error', error: TIMEOUT_ERROR }],
      outcome: {
        status: 'failed',
        error: TIMEOUT_ERROR,
        lastError: 'timeout after 45000ms',
        cause: { status: 'failed', error: TIMEOUT, recoverable: [TIMEOUT] },
      },
    })
  })

  it('fails a call whose model does not resolve as a config fault at its phase', async () => {
    generateStructuredMock.mockResolvedValue({
      status: 'not-configured',
      kind: 'no-profile-assigned',
    })

    expect(await run()).toEqual({
      events: [],
      outcome: {
        status: 'failed',
        error: {
          kind: 'config-resolver',
          failure: 'no-profile-assigned',
          target: 'lore-mgmt',
          phaseName: 'boundary',
        },
        lastError: 'no-profile-assigned',
        cause: { status: 'not-configured', kind: 'no-profile-assigned' },
      },
    })
  })

  it("fails a failed call with the run's error, the bare cause and the raw failure", async () => {
    const failure: CallRetryError = {
      tier: 'parse',
      detail: 'end_entry_id must be one of the listed turns: t1, t2',
      attempt: 2,
    }
    generateStructuredMock.mockResolvedValue({
      status: 'failed',
      error: failure,
      recoverable: [PARSE_RETRY],
    })

    expect(await run()).toEqual({
      events: [
        {
          type: 'recoverable_error',
          error: { kind: 'phase-logic', detail: 'Unexpected end of JSON input' },
        },
      ],
      outcome: {
        status: 'failed',
        error: {
          kind: 'phase-logic',
          detail: 'end_entry_id must be one of the listed turns: t1, t2',
        },
        lastError: 'end_entry_id must be one of the listed turns: t1, t2',
        cause: { status: 'failed', error: failure, recoverable: [PARSE_RETRY] },
      },
    })
  })
})

describe('phaseStructuredCall options (checked by tsc)', () => {
  it("takes no prompt sections, whose counts its outcome doesn't carry", () => {
    const none = { named: [], unnamed: [] }
    const sections: PromptSectionsInput = { halves: { system: none, user: none } }
    const call = () =>
      phaseStructuredCall({
        target: 'lore-mgmt',
        phaseName: 'boundary',
        prompt: PROMPT,
        schema,
        config: CONFIG,
        signal: new AbortController().signal,
        // @ts-expect-error the outcome drops promptSections, so the sections would go uncounted
        options: { ...OPTIONS, sections },
      })
    const withSections = { ...OPTIONS, sections }
    const callWithVariable = () =>
      phaseStructuredCall({
        target: 'lore-mgmt',
        phaseName: 'boundary',
        prompt: PROMPT,
        schema,
        config: CONFIG,
        signal: new AbortController().signal,
        // @ts-expect-error a variable takes no excess-property check, so only the type refuses it
        options: withSections,
      })
    expect(call).toBeTypeOf('function')
    expect(callWithVariable).toBeTypeOf('function')
  })
})
