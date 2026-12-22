import type { LanguageModelUsage } from 'ai'

import type { TokenCounts } from '../db'
import type { ProviderInstanceWithStub } from './types'

/** A call's counts as the provider reported them, as an entry stores them. */
export type TokenFigures = TokenCounts

// `raw` is the provider's own usage block. The SDK's usage reads a figure the server didn't send as
// 0, so only a number found here counts as reported.
function numberIn(raw: unknown, ...path: string[]): number | undefined {
  let value = raw
  for (const key of path) {
    if (value === null || typeof value !== 'object') return undefined
    value = (value as Record<string, unknown>)[key]
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

// The Anthropic adapter builds `raw` by spreading each stream event's usage over the last, so a
// message_delta's null replaces message_start's number; its own figures skip a null but read a
// null message_start as 0, so only a figure above 0 there was sent.
function anthropicCacheFigure(
  raw: unknown,
  key: string,
  adapted: () => number | undefined,
): number | undefined {
  const sentNull =
    raw !== null && typeof raw === 'object' && (raw as Record<string, unknown>)[key] === null
  if (!sentNull) return numberIn(raw, key)
  const figure = adapted()
  return figure !== undefined && figure > 0 ? figure : undefined
}

function present<K extends string>(key: K, value: number | undefined): Partial<Record<K, number>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, number>)
}

function chatCompletionsFigures(raw: unknown): Partial<Record<'reasoning' | 'cacheRead', number>> {
  return {
    ...present('reasoning', numberIn(raw, 'completion_tokens_details', 'reasoning_tokens')),
    ...present('cacheRead', numberIn(raw, 'prompt_tokens_details', 'cached_tokens')),
  }
}

/**
 * The prompt and reply counts, with reasoning and cache figures only when the provider sent them
 * (data-model.md → Entry metadata shape). Undefined when the call reported no counts at all.
 */
export function tokenFiguresOf(
  usage: LanguageModelUsage | undefined,
  providerType: ProviderInstanceWithStub['type'],
): TokenFigures | undefined {
  // The SDK hands over a usage object of undefined fields when a stream reports none.
  if (usage?.inputTokens == null && usage?.outputTokens == null) return undefined
  const counts = { prompt: usage.inputTokens ?? 0, completion: usage.outputTokens ?? 0 }
  const { raw } = usage
  switch (providerType) {
    case 'openai-compatible':
    case 'nanogpt':
    case 'nvidia-nim':
      return { ...counts, ...chatCompletionsFigures(raw) }
    // Its adapter reads a reply with no usage block as zeros; only the missing raw block tells.
    case 'openrouter':
      if (raw === undefined) return undefined
      return {
        ...counts,
        ...chatCompletionsFigures(raw),
        ...present('cacheWrite', numberIn(raw, 'prompt_tokens_details', 'cache_write_tokens')),
      }
    case 'openai':
      return {
        ...counts,
        ...present('reasoning', numberIn(raw, 'output_tokens_details', 'reasoning_tokens')),
        ...present('cacheRead', numberIn(raw, 'input_tokens_details', 'cached_tokens')),
      }
    case 'google':
      return {
        ...counts,
        ...present('reasoning', numberIn(raw, 'thoughtsTokenCount')),
        ...present('cacheRead', numberIn(raw, 'cachedContentTokenCount')),
      }
    // The dev stub provider is built on the Anthropic adapter, so its usage has that shape.
    case 'anthropic':
    case 'stub':
      return {
        ...counts,
        ...present('reasoning', numberIn(raw, 'output_tokens_details', 'thinking_tokens')),
        ...present(
          'cacheRead',
          anthropicCacheFigure(
            raw,
            'cache_read_input_tokens',
            () => usage.inputTokenDetails.cacheReadTokens,
          ),
        ),
        ...present(
          'cacheWrite',
          anthropicCacheFigure(
            raw,
            'cache_creation_input_tokens',
            () => usage.inputTokenDetails.cacheWriteTokens,
          ),
        ),
      }
    default:
      return providerType satisfies never
  }
}
