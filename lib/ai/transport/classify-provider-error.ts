import {
  APICallError,
  InvalidArgumentError,
  InvalidMessageRoleError,
  InvalidPromptError,
  MessageConversionError,
  UnsupportedFunctionalityError,
} from 'ai'

import type { ResolveTarget } from '../agents'
import type { ContextWindowFailure } from '../context-window'
import type { ReplyCutOffFailure } from '../reply-cut-off'

export type ProviderReason = 'auth' | 'network' | 'timeout' | 'unknown'

// lib/ai-local vocabulary; the pipeline maps it to PipelineError, so lib/ai has no upward import.
export type CallRetryError =
  | {
      tier: 'provider'
      reason: ProviderReason
      detail?: string
      possibleCapabilityMismatch?: CapabilityHint
      /** Set with the hint: the call's settings were the story override's, so its copy names it. */
      fromOverride?: boolean
    }
  | { tier: 'parse'; detail: string; attempt: number }
  | ({ tier: 'context-window' } & ContextWindowFailure)
  | ({ tier: 'reply-cut-off' } & ReplyCutOffFailure)

/** An expired call's error detail, one shape for every agent and the narrative. */
export function providerTimeoutDetail(target: string, timeoutMs: number | undefined): string {
  return `${target}: timeout after ${timeoutMs}ms`
}

// Thrown when an attempt's own bound fires (runBoundedAttempt), so callWithRetry classifies it as
// a retryable provider timeout, not a user-cancel abort.
export class ProviderTimeoutError extends Error {
  /** `<target>: timeout after <ms>ms`, the failure's detail as classified. */
  readonly detail: string

  constructor(target: ResolveTarget, timeoutMs: number) {
    const detail = providerTimeoutDetail(target, timeoutMs)
    super(detail)
    this.name = 'ProviderTimeoutError'
    this.detail = detail
  }
}

const MAX_CAUSE_DEPTH = 5

// provider-utils' own test for a fetch that failed in transport. It wraps one only when it carries a
// cause, and Chromium's carries none, so the renderer's reaches the classifier raw.
const FETCH_FAILED_MESSAGES = ['fetch failed', 'failed to fetch']
// expo/fetch, the native transport, rejects with its own FetchError, an Error so prefixed.
const EXPO_FETCH_FAILED_PREFIX = 'fetch failed: '

function isRawFetchFailure(error: unknown): boolean {
  if (error instanceof TypeError) return FETCH_FAILED_MESSAGES.includes(error.message.toLowerCase())
  return error instanceof Error && error.message.startsWith(EXPO_FETCH_FAILED_PREFIX)
}

// Raised while the SDK builds the request, before anything is sent: every attempt fails alike.
const REQUEST_BUILD_ERRORS = [
  InvalidPromptError,
  InvalidArgumentError,
  InvalidMessageRoleError,
  MessageConversionError,
  UnsupportedFunctionalityError,
] as const

// A thrown value need not be coercible: `String()` on a null-prototype object
// throws, which would replace the provider failure with a TypeError.
function coerce(value: unknown): string {
  try {
    const text = String(value)
    return text === '[object Object]' ? JSON.stringify(value) : text
  } catch {
    return '[uncoercible value]'
  }
}

function labelOf(error: unknown): string {
  if (!(error instanceof Error)) return coerce(error)
  // The AI SDK stamps every error name with an `AI_` prefix; it carries no
  // information the surrounding log line doesn't already have.
  const name = error.name.replace(/^AI_/, '')
  const { message } = error
  if (message.length === 0) return name
  return name.length > 0 && name !== 'Error' && !message.startsWith(name)
    ? `${name}: ${message}`
    : message
}

/**
 * Flattens an error's `cause` chain into one line, root-most link last.
 *
 * The AI SDK wraps anything its response handler throws in an `APICallError`
 * whose own message names only the envelope ("Failed to process successful
 * response"); the actual failure — empty body, schema mismatch — is a `cause`
 * link down. A bare `.message` therefore reports nothing actionable.
 */
export function describeProviderError(error: unknown): string {
  const links: string[] = []
  let current: unknown = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current != null; depth++) {
    const label = labelOf(current)
    if (links.at(-1) !== label) links.push(label)
    current = current instanceof Error ? current.cause : undefined
  }
  return links.join(' ← ')
}

function parseRetryAfter(headers: Record<string, string> | undefined): number | undefined {
  if (headers === undefined) return undefined
  const key = Object.keys(headers).find((k) => k.toLowerCase() === 'retry-after')
  const raw = key ? headers[key] : undefined
  if (raw === undefined) return undefined
  const seconds = Number(raw)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const dateMs = Date.parse(raw)
  if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now())
  return undefined
}

const OVERFLOW_CODES = ['context_length_exceeded', 'exceed_context_size_error'] as const

const OVERFLOW_KEYWORDS = [
  'maximum context length',
  'context size',
  'context window',
  'prompt is too long',
  'input token count',
  'max_new_tokens must be',
] as const

// Specific parameter names before generic words ("json_schema not supported for reasoning models"
// is structured output), tool_choice before tools; `effort` last so `reasoning_effort` reads as
// `reasoning`. The spaced pair is vLLM's and OpenRouter's wording for a model or server that takes
// no tools.
const CAPABILITY_HINT_KEYWORDS = [
  { matched: 'response_format', capability: 'structuredOutput' },
  { matched: 'json_schema', capability: 'structuredOutput' },
  { matched: 'budget_tokens', capability: 'reasoning' },
  { matched: 'tool_choice', capability: 'toolCalling' },
  { matched: 'tool choice', capability: 'toolCalling' },
  { matched: 'tools', capability: 'toolCalling' },
  { matched: 'tool use', capability: 'toolCalling' },
  { matched: 'thinking', capability: 'reasoning' },
  { matched: 'reasoning', capability: 'reasoning' },
  { matched: 'effort', capability: 'reasoning' },
] as const satisfies readonly {
  matched: string
  capability: 'reasoning' | 'structuredOutput' | 'toolCalling'
}[]

/**
 * generation-pipeline.md → Fatal error categories: a best-effort hint, never an assertion.
 * `matched` is the keyword that matched, for the copy.
 */
export type CapabilityHint = (typeof CAPABILITY_HINT_KEYWORDS)[number]

/** Which capabilities a request as sent carried; a hint names no other. */
export type CarriedCapabilities = Readonly<Record<CapabilityHint['capability'], boolean>>

export const CARRIED_NOTHING: CarriedCapabilities = {
  reasoning: false,
  structuredOutput: false,
  toolCalling: false,
}

// A key is spelled as its wire likes (reasoning_effort, thinkingConfig, enable-thinking); the words
// compare with case, underscores, hyphens and spaces ignored.
function normalisedWord(text: string): string {
  return text.toLowerCase().replace(/[\s_-]/g, '')
}

const NAMING_WORDS = CAPABILITY_HINT_KEYWORDS.map(({ matched, capability }) => ({
  word: normalisedWord(matched),
  capability,
}))

/** The capabilities a custom JSON payload names: a key at any depth holding one of a capability's words. */
export function capabilitiesNamedIn(json: Readonly<Record<string, unknown>>): CarriedCapabilities {
  const named: Record<CapabilityHint['capability'], boolean> = {
    reasoning: false,
    structuredOutput: false,
    toolCalling: false,
  }
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(walk)
      return
    }
    if (typeof value !== 'object' || value === null) return
    for (const [key, inner] of Object.entries(value)) {
      const name = normalisedWord(key)
      for (const { word, capability } of NAMING_WORDS) {
        if (name.includes(word)) named[capability] = true
      }
      walk(inner)
    }
  }
  walk(json)
  return named
}

// A 2xx APICallError is a successful reply the SDK couldn't read: its body is the model's own text.
function isRejection(error: unknown): error is APICallError & { statusCode: number } {
  return APICallError.isInstance(error) && error.statusCode !== undefined && error.statusCode >= 400
}

function bodyText(error: APICallError): string {
  const body = error.responseBody?.trim()
  return body !== undefined && body !== '' ? body : error.message
}

// Backticks dropped: TGI writes "`max_new_tokens` must be".
function searchable(text: string): string {
  return text.toLowerCase().replace(/`/g, '')
}

// .NET writes a quote as \u0027 and PHP a slash as \/, which would hide an id from its cut.
function decodedJsonEscapes(text: string): string {
  return text.replace(
    /\\(?:u[0-9a-fA-F]{4}|["\\/bfnrt])/g,
    (escape) => JSON.parse(`"${escape}"`) as string,
  )
}

// JSON.parse never yields undefined, so undefined means the text is not JSON.
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function parsedBody(error: APICallError): unknown {
  const parsed = error.responseBody === undefined ? undefined : parseJson(error.responseBody)
  // Not JSON: what the SDK parsed, if anything, is all there is.
  return parsed === undefined ? error.data : parsed
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined
}

// A blank string is no message: `error.message: ""` must fall through to the next candidate.
function nonBlank(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

function stringField(value: unknown, key: string): string | undefined {
  return nonBlank(field(value, key))
}

// OpenAI's and llama.cpp's error.message, TGI's error string, vLLM's top-level message.
function messageOf(body: unknown): string | undefined {
  const inner = field(body, 'error')
  return stringField(inner, 'message') ?? nonBlank(inner) ?? stringField(body, 'message')
}

// OpenRouter's message for a provider's rejection is only "Provider returned error"; the
// provider's own body is error.metadata.raw, as JSON text, plain text or an object.
function upstreamMessage(body: unknown): string | undefined {
  const raw = field(field(field(body, 'error'), 'metadata'), 'raw')
  if (typeof raw !== 'string') return messageOf(raw)
  const text = raw.trim()
  return text === '' ? undefined : (messageOf(parseJson(text)) ?? text)
}

// The body itself last: the SDK's message for a body it couldn't parse is only the status text.
function providerMessage(error: APICallError, body: unknown): string {
  return upstreamMessage(body) ?? messageOf(body) ?? bodyText(error)
}

/** architecture.md → Recognizing an overflow rejection: by code, then keyword, on any 4xx/5xx. */
export function recognizeOverflow(error: unknown): { detail: string } | null {
  if (!isRejection(error)) return null
  const body = parsedBody(error)
  const inner = field(body, 'error')
  const codes = [stringField(inner, 'code'), stringField(inner, 'type'), stringField(body, 'code')]
  const byCode = codes.some(
    (code) => code !== undefined && (OVERFLOW_CODES as readonly string[]).includes(code),
  )
  if (!byCode) {
    const text = searchable(bodyText(error))
    if (!OVERFLOW_KEYWORDS.some((keyword) => text.includes(keyword))) return null
  }
  return { detail: providerMessage(error, body) }
}

// A keyword inside the call's model id (a "...-Thinking-..." id in a not-found reply) is no
// capability complaint, so the id, where it stands whole, is cut before the search: `think` leaves
// "thinking" and `glm-5` leaves `glm-5:free`, while a namespace before it (Google's `models/`) and
// a sentence's period or colon after it are no part of it.
function withoutModelId(text: string, modelId: string | undefined): string {
  const id = modelId?.toLowerCase().replace(/`/g, '')
  if (id === undefined || id === '') return text
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(
    new RegExp(`(?<![a-z0-9_:-]|[a-z0-9]\\.)${escaped}(?![a-z0-9_/-]|[.:][a-z0-9])`, 'g'),
    ' ',
  )
}

/**
 * A 4xx body naming a capability the request carried; never on a body recognized as an overflow,
 * nor on a 401 or a 429, whose status already names the cause. `modelId`: the call's model id,
 * cut where it stands whole from the text before the search.
 */
export function capabilityHintOf(
  error: unknown,
  carried: CarriedCapabilities,
  modelId: string | undefined,
): CapabilityHint | undefined {
  if (!isRejection(error) || error.statusCode >= 500) return undefined
  if (error.statusCode === 401 || error.statusCode === 429) return undefined
  if (recognizeOverflow(error) !== null) return undefined
  const text = withoutModelId(searchable(decodedJsonEscapes(bodyText(error))), modelId)
  const hit = CAPABILITY_HINT_KEYWORDS.find(
    ({ matched, capability }) => carried[capability] && text.includes(matched),
  )
  return hit === undefined ? undefined : { ...hit }
}

type ProviderFailure = Extract<CallRetryError, { tier: 'provider' }>

/** The narrative's stream error: a rejection has a status to read, anything else is the transport. */
export function streamErrorReason(error: unknown): ProviderReason {
  return APICallError.isInstance(error) ? classifyProviderError(error).error.reason : 'network'
}

/**
 * `carried`: what the failed request carried, for the hint; a caller that doesn't say gets none.
 * `fromOverride` rides beside a hint, naming whose setting the hint's copy points at; `modelId`
 * is the call's model (capabilityHintOf).
 */
export function classifyProviderError(
  error: unknown,
  carried: CarriedCapabilities = CARRIED_NOTHING,
  fromOverride?: boolean,
  modelId?: string,
): {
  error: ProviderFailure
  retryable: boolean
  retryAfterMs?: number
} {
  if (error instanceof ProviderTimeoutError) {
    return { error: { tier: 'provider', reason: 'timeout', detail: error.detail }, retryable: true }
  }
  if (APICallError.isInstance(error)) {
    const status = error.statusCode
    const retryAfterMs = parseRetryAfter(error.responseHeaders)
    const hint = capabilityHintOf(error, carried, modelId)
    const failure = (reason: ProviderFailure['reason']): ProviderFailure => ({
      tier: 'provider',
      reason,
      detail: describeProviderError(error),
      ...(hint !== undefined
        ? {
            possibleCapabilityMismatch: hint,
            ...(fromOverride !== undefined ? { fromOverride } : {}),
          }
        : {}),
    })
    // An overflow recurs on every attempt, whatever its status.
    const overflow = recognizeOverflow(error) !== null
    if (status === 401 || status === 403) {
      return { error: failure('auth'), retryable: false }
    }
    if (status === 429) {
      return {
        error: failure('network'),
        retryable: !overflow,
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      }
    }
    if (status !== undefined && status >= 400 && status < 500) {
      return { error: failure('unknown'), retryable: false }
    }
    return {
      error: failure('network'),
      retryable: !overflow,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    }
  }
  return {
    error: {
      tier: 'provider',
      reason: isRawFetchFailure(error) ? 'network' : 'unknown',
      detail: describeProviderError(error),
    },
    // A raw fetch failure has no SDK class, so anything not built-request is retried as transport.
    retryable: !REQUEST_BUILD_ERRORS.some((sdkError) => sdkError.isInstance(error)),
  }
}
