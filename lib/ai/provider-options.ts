import type { GoogleLanguageModelOptions } from '@ai-sdk/google'

import type { ProviderInstance, ReasoningLevel } from '../db'
import { isReasoningOn } from './reasoning'

// Spelled out rather than the adapter's `threshold` shortcut, whose category set leaves out
// CIVIC_INTEGRITY; fiction trips the default filters.
export const GOOGLE_SAFETY_SETTINGS: NonNullable<GoogleLanguageModelOptions['safetySettings']> = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_CIVIC_INTEGRITY', threshold: 'BLOCK_NONE' },
]

/** Per-call provider options, keyed as each adapter reads them. */
export type CallProviderOptions = {
  openai?: { store: false }
  google?: {
    safetySettings: typeof GOOGLE_SAFETY_SETTINGS
    thinkingConfig?: { includeThoughts: true }
  }
  openrouter?: { reasoning: { effort: ReasoningLevel } }
}

/** The provider options a call of `type` carries for `sent`, the level going out (undefined: none). */
export function providerOptionsOf(
  type: ProviderInstance['type'] | undefined,
  sent: ReasoningLevel | undefined,
): CallProviderOptions | undefined {
  switch (type) {
    // Omitted, store defaults to true and a replay goes out as references to stored items.
    case 'openai':
      return { openai: { store: false } }
    case 'google':
      return {
        google: {
          safetySettings: GOOGLE_SAFETY_SETTINGS,
          ...(isReasoningOn(sent) ? { thinkingConfig: { includeThoughts: true as const } } : {}),
        },
      }
    // OpenRouter's adapter never reads v7's top-level `reasoning`.
    case 'openrouter':
      return sent === undefined ? undefined : { openrouter: { reasoning: { effort: sent } } }
    default:
      return undefined
  }
}
