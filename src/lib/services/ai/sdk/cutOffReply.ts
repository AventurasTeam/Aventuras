/** A reply that stopped at the output token limit, for a service that cannot use part of one. */
export class CutOffReplyError extends Error {
  constructor(outputTokens: number | undefined) {
    super(
      outputTokens
        ? `Reply cut off at the output token limit (${outputTokens} tokens)`
        : 'Reply cut off at the output token limit',
    )
    this.name = 'CutOffReplyError'
  }
}

/** Whether a finish reason says the reply was cut off at the output token limit. */
export const isCutOff = (finishReason: string | undefined) => finishReason === 'length'
