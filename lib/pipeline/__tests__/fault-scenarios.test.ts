import { generateText } from 'ai'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { callWithRetry, getModel, ProviderTimeoutError } from '@/lib/ai'
import { type StubScenario } from '@/lib/ai/stub/scenarios'
import { resetTestProviders, setTestProviders } from '@/lib/ai/stub/test-provider-registry'
import { getDiagnosticsSnapshot } from '@/lib/diagnostics'
import {
  definePipeline,
  pipelineEventBus,
  runPipeline,
  toPipelineError,
  type PhaseContext,
  type PhaseEmittedEvent,
  type PhaseFn,
  type PhaseResult,
} from '@/lib/pipeline'
import { generationStore } from '@/lib/stores'

import { expectRan, makeHarness, resetSingletons } from './harness'

const base = { affordance: 'invisible', gateBehavior: 'hard-gate', concurrencyPolicy: {} } as const
const STUB = {
  id: 'stub-1',
  type: 'stub' as const,
  displayName: 'Stub',
  apiKey: 'stub-key',
  favoriteModelIds: [] as string[],
}

type Parsed = { reply?: string; refusal?: boolean }

function stubPhase(scenario: StubScenario): PhaseFn {
  return async function* ({
    actionId,
    abortSignal,
  }: PhaseContext): AsyncGenerator<PhaseEmittedEvent, PhaseResult> {
    const model = getModel('stub-1', scenario, { settings: {}, actionId }, [])
    const treatRejectionAsTimeout = scenario === 'mid-stream-timeout'

    const callFn = async (signal: AbortSignal): Promise<string> => {
      try {
        const { text } = await generateText({ model, prompt: 'go', abortSignal: signal })
        return text
      } catch (e) {
        // The mid-stream-timeout stub rejects with a timeout-class error; surface it
        // as a retryable provider timeout. A true user cancel aborts `signal` instead.
        if (treatRejectionAsTimeout && !signal.aborted)
          throw new ProviderTimeoutError('classifier', 30_000)
        throw e
      }
    }

    const res = await callWithRetry(callFn, (raw) => JSON.parse(raw) as Parsed, {
      maxProviderAttempts: 2,
      maxParseAttempts: 2,
      signal: abortSignal,
    })
    for (const e of res.recoverable)
      yield { type: 'recoverable_error', error: toPipelineError(e, 'classifier') }
    if (res.status === 'aborted') return { status: 'aborted' }
    if (res.status === 'failed')
      return { status: 'failed', error: toPipelineError(res.error, 'classifier') }
    if (res.result.refusal) {
      return { status: 'failed', error: { kind: 'phase-logic', detail: 'model refused' } }
    }
    yield {
      type: 'delta_emitted',
      action: {
        kind: 'createStoryEntry',
        source: 'ai_classifier',
        payload: {
          entry: {
            id: 'entry_stub',
            branchId: 'b1',
            position: 1,
            kind: 'ai_reply',
            content: res.result.reply ?? '',
            createdAt: 1,
          },
        },
      },
    }
    return { status: 'completed' }
  }
}

function recoverableCount(): number {
  return getDiagnosticsSnapshot().logEntries.filter((e) => e.kind === 'pipeline.recoverable_error')
    .length
}

describe('stub fault scenarios', () => {
  beforeEach(() => {
    resetSingletons()
    setTestProviders([STUB])
  })
  afterEach(() => {
    resetTestProviders()
    resetSingletons()
  })

  it('happy → completed; the captured fetch carries the run actionId', async () => {
    const { ctx } = await makeHarness()
    definePipeline({ kind: 'stub', phases: [{ name: 'gen', run: stubPhase('happy') }], ...base })

    const result = expectRan(await runPipeline('stub', ctx))

    expect(result.outcome).toBe('completed')
    const call = getDiagnosticsSnapshot().httpCalls.find((c) => c.source === 'provider:stub-1')
    expect(call?.actionId).toBe(result.actionId)
  })

  it('malformed JSON → failed via parse-retry with a recoverable event', async () => {
    const { ctx } = await makeHarness()
    definePipeline({
      kind: 'stub',
      phases: [{ name: 'gen', run: stubPhase('malformed-json') }],
      ...base,
    })

    const result = expectRan(await runPipeline('stub', ctx))

    expect(result.outcome).toBe('failed')
    expect(result.error?.kind).toBe('phase-logic')
    expect(recoverableCount()).toBe(1) // maxParseAttempts - 1
  })

  it('mid-stream timeout → failed via provider-retry with a recoverable event', async () => {
    const { ctx } = await makeHarness()
    definePipeline({
      kind: 'stub',
      phases: [{ name: 'gen', run: stubPhase('mid-stream-timeout') }],
      ...base,
    })

    const result = expectRan(await runPipeline('stub', ctx))

    expect(result.outcome).toBe('failed')
    expect(result.error).toMatchObject({
      kind: 'provider',
      reason: 'timeout',
      detail: 'classifier: timeout after 30000ms',
    })
    expect(recoverableCount()).toBe(1) // maxProviderAttempts - 1
  })

  it('refusal → failed with no retries', async () => {
    const { ctx } = await makeHarness()
    definePipeline({ kind: 'stub', phases: [{ name: 'gen', run: stubPhase('refusal') }], ...base })

    const result = expectRan(await runPipeline('stub', ctx))

    expect(result.outcome).toBe('failed')
    expect(result.error).toMatchObject({ kind: 'phase-logic', detail: 'model refused' })
    expect(recoverableCount()).toBe(0)
  })

  // A computed detail, so a log that read `error.detail` directly would come up empty here.
  it('logs what failed on both the phase and the run', async () => {
    const { ctx } = await makeHarness()
    const cutOff = async function* (): AsyncGenerator<PhaseEmittedEvent, PhaseResult> {
      return {
        status: 'failed',
        error: {
          kind: 'reply-cut-off',
          target: 'narrative',
          cause: 'unknown',
          outputTokens: null,
          reasoningTokens: null,
          maxOutput: null,
          window: null,
          providerId: 'prov-1',
          modelId: 'model-1',
          fromOverride: false,
        },
      }
    }
    definePipeline({ kind: 'stub', phases: [{ name: 'gen', run: cutOff }], ...base })

    expect(expectRan(await runPipeline('stub', ctx)).outcome).toBe('failed')

    const fields = (kind: string) =>
      getDiagnosticsSnapshot().logEntries.find((e) => e.kind === kind)?.fields
    const logged = {
      errorKind: 'reply-cut-off',
      errorDetail:
        'reply cut off (unknown): output tokens not reported; model model-1 on provider prov-1',
    }
    expect(fields('pipeline.phase_failed')).toMatchObject({ phase: 'gen', ...logged })
    expect(fields('pipeline.run_aborted')).toMatchObject({ reason: 'phase-failure', ...logged })
    const aborted = getDiagnosticsSnapshot().logEntries.find(
      (e) => e.kind === 'pipeline.run_aborted',
    )
    expect(aborted?.level).toBe('error')
  })

  it("logs a phase-logic failure's subsystem on phase_failed", async () => {
    const { ctx } = await makeHarness()
    const empty = async function* (): AsyncGenerator<PhaseEmittedEvent, PhaseResult> {
      return {
        status: 'failed',
        error: { kind: 'phase-logic', subsystem: 'empty-reply', detail: 'no text' },
      }
    }
    definePipeline({ kind: 'stub', phases: [{ name: 'gen', run: empty }], ...base })

    expect(expectRan(await runPipeline('stub', ctx)).outcome).toBe('failed')

    const logged = getDiagnosticsSnapshot().logEntries.find(
      (e) => e.kind === 'pipeline.phase_failed',
    )
    expect(logged?.fields).toMatchObject({ phase: 'gen', subsystem: 'empty-reply' })
  })

  it('user cancellation → aborted, ambient cleared', async () => {
    const { ctx } = await makeHarness()
    definePipeline({
      kind: 'stub',
      phases: [{ name: 'gen', run: stubPhase('cancellation-respects') }],
      ...base,
    })
    const off = pipelineEventBus.subscribe('phase_start', (e) => {
      const run = generationStore.getTxState().runs.get(e.runId)
      run?.abortController.abort()
    })

    const result = expectRan(await runPipeline('stub', ctx))
    off()

    expect(result.outcome).toBe('aborted')
    const aborted = getDiagnosticsSnapshot().logEntries.find(
      (e) => e.kind === 'pipeline.run_aborted',
    )
    // A warn or error line would raise the dev client's LogBox toast on every Stop.
    expect(aborted).toMatchObject({ level: 'debug', fields: { reason: 'user-cancel' } })
  })
})
