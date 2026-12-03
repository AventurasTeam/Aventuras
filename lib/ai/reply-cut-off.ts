import {
  InvalidResponseDataError,
  type FinishReason,
  type LanguageModelMiddleware,
  type LanguageModelUsage,
} from 'ai'

import type { CutOffMark } from '../db'

export type CutOffCause = CutOffMark['cause']

/** generation-pipeline.md → Two retry tiers: a reply the server stopped before it finished. */
export type ReplyCutOffFailure = {
  cause: CutOffCause
  /** As the provider reported; null when it reported none. Includes reasoning. */
  outputTokens: number | null
  /** The part of `outputTokens` spent thinking; unreported is null, or 0 on OpenAI-compatible. */
  reasoningTokens: number | null
  /** The max output the call sent; null when it sent none. */
  maxOutput: number | null
  /** The model's known window; null when unknown. */
  window: number | null
  providerId: string
  modelId: string
  /** The call's settings were the story override's, not a profile's: the copy names whose. */
  fromOverride: boolean
}

/** On a structured call only `'length'` is a cut-off; generateStructured treats a filter apart. */
export function isCutOff(finishReason: FinishReason | undefined): boolean {
  return finishReason === 'length'
}

export type ReplyStop = 'length' | 'interrupted' | 'content-filter'

/** Why the stream ended short, else null (generation-pipeline.md → Cut-off replies). No finish
 *  signal arrived: `interrupted`, or `other` with no raw reason. */
export function replyStopOf(
  finishReason: FinishReason | undefined,
  rawFinishReason: string | undefined,
): ReplyStop | null {
  if (finishReason === 'length' || finishReason === 'content-filter') return finishReason
  if (finishReason === 'interrupted') return 'interrupted'
  return finishReason === 'other' && rawFinishReason === undefined ? 'interrupted' : null
}

// Derived from the middleware contract, as prompt-schema.ts does: '@ai-sdk/provider' is transitive.
type StreamResult = Awaited<ReturnType<NonNullable<LanguageModelMiddleware['wrapStream']>>>
type StreamPart = StreamResult['stream'] extends ReadableStream<infer P> ? P : never

// @ai-sdk/openai-compatible 3.x's error part for a stream that closed with no finish_reason.
const NO_FINISH_REASON = 'Response stream ended without a finish reason.'

/**
 * Reports an openai-compatible stream that closed with no finish signal as `interrupted`, as the
 * anthropic adapter does, in place of the adapter's error: the reply is marked, not failed
 * (generation-pipeline.md → Cut-off replies).
 */
export function noFinishSignalMiddleware(): LanguageModelMiddleware {
  return {
    specificationVersion: 'v4',
    wrapStream: async ({ doStream }) => {
      const result = await doStream()
      let unsignalled = false
      return {
        ...result,
        stream: result.stream.pipeThrough(
          new TransformStream<StreamPart, StreamPart>({
            transform(part, controller) {
              if (
                part.type === 'error' &&
                InvalidResponseDataError.isInstance(part.error) &&
                part.error.message === NO_FINISH_REASON
              ) {
                unsignalled = true
                return
              }
              controller.enqueue(
                part.type === 'finish' && unsignalled
                  ? { ...part, finishReason: { unified: 'interrupted', raw: undefined } }
                  : part,
              )
            },
          }),
        ),
      }
    },
  }
}

export type ReplyCutOffInput = {
  /** A cause of its own beats anything the limits say; a `length` stop reads them. */
  stop?: ReplyStop
  usage: LanguageModelUsage | undefined
  /** The max output the call sent; undefined when it sent none. */
  maxOutput: number | undefined
  /** The model's known window; null when unknown. */
  window: number | null
  /** The request's token estimate; null when not estimated. */
  promptEstimate: number | null
  providerId: string
  modelId: string
  fromOverride: boolean
}

/** generation-pipeline.md → Cut-off replies: the cause comes from what the call knows. */
export function replyCutOff(input: ReplyCutOffInput): ReplyCutOffFailure {
  const outputTokens = input.usage?.outputTokens ?? null
  const reasoningTokens = input.usage?.outputTokenDetails?.reasoningTokens ?? null
  const maxOutput = input.maxOutput ?? null
  const { window, promptEstimate } = input
  // 0 reads as unreported: OpenAI-compatible reports a missing count as 0.
  const reportedInput = input.usage?.inputTokens
  const promptTokens = reportedInput ? reportedInput : promptEstimate
  const cause: CutOffCause =
    input.stop === 'interrupted' || input.stop === 'content-filter'
      ? input.stop
      : maxOutput !== null && (outputTokens === null || outputTokens >= maxOutput)
        ? 'max-output'
        : window !== null && promptTokens !== null && promptTokens + (outputTokens ?? 0) >= window
          ? 'window'
          : 'unknown'
  return {
    cause,
    outputTokens,
    reasoningTokens,
    maxOutput,
    window,
    providerId: input.providerId,
    modelId: input.modelId,
    fromOverride: input.fromOverride,
  }
}

/** Thrown by a parse step so callWithRetry returns the cut-off at once. */
export class ReplyCutOffError extends Error {
  readonly failure: ReplyCutOffFailure
  constructor(failure: ReplyCutOffFailure) {
    super(describeReplyCutOff(failure))
    this.name = 'ReplyCutOffError'
    this.failure = failure
  }
}

/** One English line for logs and failure details; names the cause verbatim. */
export function describeReplyCutOff(failure: ReplyCutOffFailure): string {
  const counts = [
    failure.outputTokens !== null
      ? `${failure.outputTokens} output tokens`
      : 'output tokens not reported',
    // 0 reads as unreported: OpenAI-compatible reports a missing count as 0.
    ...((failure.reasoningTokens ?? 0) > 0 ? [`${failure.reasoningTokens} reasoning`] : []),
    ...(failure.cause === 'max-output' && failure.maxOutput !== null
      ? [`max output ${failure.maxOutput}`]
      : []),
    ...(failure.cause === 'window' && failure.window !== null ? [`window ${failure.window}`] : []),
  ]
  return (
    `reply cut off (${failure.cause}): ${counts.join(', ')}; ` +
    `model ${failure.modelId} on provider ${failure.providerId}`
  )
}
