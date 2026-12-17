import type { ReasoningLevel } from '../db'
import { STUB_MODEL_ID } from './providers'
import { sentReasoningOf } from './reasoning'
import type { ProviderInstanceWithStub } from './types'

type ProviderTypeWithStub = ProviderInstanceWithStub['type']

/**
 * Whether a set temperature reaches the request: `dropped` never does for this model;
 * `dropped-while-reasoning` doesn't at this level, but does at reasoning `none`.
 */
export type TemperatureSend = 'sent' | 'dropped' | 'dropped-while-reasoning'

// @ai-sdk/anthropic's family rules, first match wins; `false` = adapter drops temperature on every
// call. temperature.parity.test.ts holds this table to the adapter's.
const ANTHROPIC_FAMILIES: readonly (readonly [match: string | RegExp, samples: boolean])[] = [
  ['claude-sonnet-5-5', false],
  ['claude-opus-5-5', false],
  ['claude-haiku-5-5', false],
  ['claude-opus-5', false],
  ['claude-fable-5-2', false],
  ['claude-fable-5-1', false],
  ['claude-fable-5', false],
  ['claude-opus-4-8', false],
  ['claude-opus-4-7', false],
  ['claude-sonnet-5', false],
  ['claude-sonnet-4-6', true],
  ['claude-opus-4-6', true],
  ['claude-sonnet-4-5', true],
  ['claude-opus-4-5', true],
  ['claude-haiku-4-5', true],
  ['claude-opus-4-1', true],
  [/claude-sonnet-4(?:-|@)/, true],
  [/claude-opus-4(?:-|@)/, true],
  ['claude-3-haiku', true],
  [/claude-(?:instant(?:-|$)|v?2(?=$|[-.:])|3(?=$|[-.]))/, true],
  ['claude-', false],
]

function anthropicSamples(modelId: string): boolean {
  const family = ANTHROPIC_FAMILIES.find(([match]) =>
    typeof match === 'string' ? modelId.includes(match) : match.test(modelId),
  )
  // An id no family matches takes the adapter's legacy row, which samples.
  return family?.[1] ?? true
}

function anthropicSend(modelId: string, reasoning: ReasoningLevel | undefined): TemperatureSend {
  if (!anthropicSamples(modelId)) return 'dropped'
  // Any level but `none` turns thinking on, and createAnthropic keeps no temperature beside it.
  return reasoning === undefined || reasoning === 'none' ? 'sent' : 'dropped-while-reasoning'
}

// The listed OpenAI rows that take temperature at reasoning effort `none`; a dated id resolves as
// its date-stripped base. Every other listed row agrees with isOpenAiReasoningId.
const OPENAI_SAMPLES_AT_EFFORT_NONE: ReadonlySet<string> = new Set([
  'gpt-6.1-terra',
  'gpt-6-luna',
  'gpt-6-sol',
  'gpt-5.6',
  'gpt-5.6-luna',
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-5.5',
  'gpt-5.4',
  'gpt-5.4-mini',
  'gpt-5.4-nano',
  'gpt-5.3-codex',
  'gpt-5.2',
  'gpt-5.1-codex-max',
  'gpt-5.1-codex-mini',
  'gpt-5.1-codex',
  'gpt-5.1',
])

// @ai-sdk/openai's rule for an unlisted id: o-series, or GPT-5 and later bar the GPT-5 chat models.
function isOpenAiReasoningId(modelId: string): boolean {
  if (/^o\d+(?:-|$)/.test(modelId)) return true
  const gpt = /^gpt-(\d+)(\.\d+)?(?:-(.+))?$/.exec(modelId)
  if (gpt === null) return false
  const isGpt5Chat = gpt[2] === undefined && (gpt[3]?.startsWith('chat') ?? false)
  return Number(gpt[1]) >= 5 && !isGpt5Chat
}

function openAiSend(modelId: string, reasoning: ReasoningLevel | undefined): TemperatureSend {
  const base = modelId.replace(/-\d{4}-\d{2}-\d{2}$/, '')
  if (OPENAI_SAMPLES_AT_EFFORT_NONE.has(modelId) || OPENAI_SAMPLES_AT_EFFORT_NONE.has(base)) {
    // Unset sends no effort, and only an effort of exactly `none` keeps temperature.
    return reasoning === 'none' ? 'sent' : 'dropped-while-reasoning'
  }
  return isOpenAiReasoningId(modelId) ? 'dropped' : 'sent'
}

/**
 * Whether the adapter sends a set temperature for this model, given the stored reasoning level and
 * the model's resolved reasoning flag, which sends no level when false.
 */
export function temperatureSendOf(
  type: ProviderTypeWithStub,
  modelId: string,
  reasoning: ReasoningLevel | undefined,
  reasoningCapability: boolean | undefined,
): TemperatureSend {
  const sent = sentReasoningOf(reasoning, reasoningCapability)
  switch (type) {
    case 'anthropic':
      return anthropicSend(modelId, sent)
    case 'stub':
      return anthropicSend(STUB_MODEL_ID, sent)
    case 'openai':
      return openAiSend(modelId, sent)
    case 'google':
    case 'openrouter':
    case 'nanogpt':
    case 'nvidia-nim':
    case 'openai-compatible':
      return 'sent'
  }
}

/** The slider's maximum for a model of this provider type; no model drafted → 2. */
export function temperatureMaxOf(type: ProviderTypeWithStub | undefined): 1 | 2 {
  // @ai-sdk/anthropic clamps a temperature above 1 to 1 on every model.
  return type === 'anthropic' || type === 'stub' ? 1 : 2
}
