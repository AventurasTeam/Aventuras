import type { z } from 'zod'

import {
  generateStructured,
  type CallRetryError,
  type PromptHalves,
  type ResolveModelConfig,
  type ResolveTarget,
  type StructuredCallOptions,
} from '@/lib/ai'

import {
  retriedAttemptEvents,
  structuredCallFailure,
  type StructuredCallFailure,
} from './call-error'
import type { PhaseEmittedEvent, PipelineError } from './types'

export type PhaseStructuredOutcome<T> =
  | { status: 'ok'; value: T; recoverable: readonly CallRetryError[] }
  | { status: 'aborted' }
  | { status: 'failed'; error: PipelineError; lastError: string; cause: StructuredCallFailure }

/**
 * One structured call under the run's signal. generateStructured bounds each attempt, so an
 * `aborted` result is a cancel.
 */
export async function* phaseStructuredCall<T>(call: {
  target: ResolveTarget
  phaseName: string
  prompt: PromptHalves
  schema: z.ZodType<T>
  config: ResolveModelConfig
  signal: AbortSignal
  /** No `sections`: the outcome drops the call's section counts. */
  options: Pick<StructuredCallOptions, 'actionId' | 'defaultMaxOutput'> & { sections?: never }
}): AsyncGenerator<PhaseEmittedEvent, PhaseStructuredOutcome<T>> {
  // Named, not passed whole: an upcast options value can still carry sections.
  const { actionId, defaultMaxOutput } = call.options
  const result = await generateStructured(
    call.target,
    call.prompt,
    call.schema,
    call.config,
    call.signal,
    defaultMaxOutput === undefined ? { actionId } : { actionId, defaultMaxOutput },
  )
  yield* retriedAttemptEvents(result, call.target)
  if (result.status === 'ok')
    return { status: 'ok', value: result.value, recoverable: result.recoverable }
  if (result.status === 'aborted') return { status: 'aborted' }
  const { error, lastError } = structuredCallFailure(result, {
    target: call.target,
    phaseName: call.phaseName,
  })
  return { status: 'failed', error, lastError, cause: result }
}
