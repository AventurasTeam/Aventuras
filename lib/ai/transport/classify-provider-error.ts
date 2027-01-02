import {
  APICallError,
  InvalidArgumentError,
  InvalidMessageRoleError,
  InvalidPromptError,
  JSONParseError,
  MessageConversionError,
  RetryError,
  TypeValidationError,
  UnsupportedFunctionalityError,
} from 'ai'
import { z } from 'zod'

import { redactSecretsInText } from '@/lib/diagnostics'
import { escapeRegExp } from '@/lib/regexp'
import { stringifyThrown } from '@/lib/thrown'

import type { ResolveTarget } from '../agents'
import type { ContextWindowFailure } from '../context-window'
import type { ReplyCutOffFailure } from '../reply-cut-off'
import { issuesText } from '../reply-fault'

export type ProviderReason = 'auth' | 'network' | 'timeout' | 'unknown'

// lib/ai-local vocabulary; the pipeline maps it to PipelineError, so lib/ai has no upward import.
export type CallRetryError =
  | ({ tier: 'provider'; reason: ProviderReason; detail: string } & (
      | { possibleCapabilityMismatch?: undefined; fromOverride?: undefined }
      | {
          possibleCapabilityMismatch: CapabilityHint
          /** The call's settings were the story override's, so the hint's copy names it. */
          fromOverride: boolean
        }
    ))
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

// provider-utils' lead for a failed fetch that carried a cause.
const SDK_CONNECT_FAILED_PREFIX = 'Cannot connect to API: '
const NOT_REACHED = "the provider couldn't be reached"

// An abort on native rejects as any failed request does, and a wait that ran out after the
// connection, or one that broke off, had a provider behind it: none is one that couldn't be reached.
function endedUnderWay(transport: string): boolean {
  if (/was aborted|been cancell?ed/i.test(transport)) return true
  if (/connection reset|econnreset|unexpected end of stream|socket hang up/i.test(transport))
    return true
  return /time(?:d ?)?out/i.test(transport) && !/connect/i.test(transport)
}

/** A request that got no answer at all, the transport's own text behind it; an answer has a status. */
function noAnswerText(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined
  const { message } = error
  const unanswered = APICallError.isInstance(error)
    ? error.statusCode === undefined && message.startsWith(SDK_CONNECT_FAILED_PREFIX)
    : isRawFetchFailure(error)
  if (!unanswered) return undefined
  const prefix = [SDK_CONNECT_FAILED_PREFIX, EXPO_FETCH_FAILED_PREFIX].find((lead) =>
    message.startsWith(lead),
  )
  const transport = message.slice(prefix?.length ?? 0)
  if (endedUnderWay(transport)) return undefined
  return transport === '' ? NOT_REACHED : `${NOT_REACHED}: ${transport}`
}

// Raised while the SDK builds the request, before anything is sent: every attempt fails alike.
const REQUEST_BUILD_ERRORS = [
  InvalidPromptError,
  InvalidArgumentError,
  InvalidMessageRoleError,
  MessageConversionError,
  UnsupportedFunctionalityError,
] as const

// A class name tells a reader nothing, so it stands only where there is no message.
function linkText(error: unknown): string {
  if (error instanceof z.core.$ZodError) return issuesText(error.issues)
  if (!(error instanceof Error)) return messageOf(error) ?? stringifyThrown(error)
  if (isRejection(error)) return rejectionText(error)
  if (TypeValidationError.isInstance(error)) return unknownReplyText(error.value)
  if (JSONParseError.isInstance(error)) return unparsedReplyText(error.text)
  return nonBlank(error.message) ?? error.name.replace(/^AI_/, '')
}

/**
 * An error as people read it: a rejection in its provider's own words, anything else as its `cause`
 * chain, root-most link last, led by words that say so when no answer came. Known secrets are
 * redacted: the text is logged and saved in the story, and a provider can quote the key it refused.
 *
 * The AI SDK wraps anything its response handler throws in an `APICallError`
 * whose own message names only the envelope ("Failed to process successful
 * response"); the actual failure — empty body, schema mismatch — is a `cause`
 * link down. A bare `.message` therefore reports nothing actionable.
 */
export function describeProviderError(error: unknown): string {
  const thrown = lastFailure(error)
  const noAnswer = noAnswerText(thrown)
  const links: string[] = noAnswer === undefined ? [] : [noAnswer]
  let current: unknown = noAnswer === undefined ? thrown : causeOf(thrown)
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current != null; depth++) {
    const text = linkText(current)
    if (!links.some((link) => link.includes(text))) links.push(text)
    current = causeOf(current)
  }
  return withoutSecrets(links.join(' ← '))
}

// embedMany retries on its own and wraps its last failure, in a text that opens on a class name.
function lastFailure(error: unknown): unknown {
  return RetryError.isInstance(error) ? error.lastError : error
}

function causeOf(error: unknown): unknown {
  if (!(error instanceof Error)) return undefined
  // Under a value with a message of its own, the issues only say that an error is no reply.
  if (TypeValidationError.isInstance(error) && messageOf(error.value) !== undefined)
    return undefined
  // V8 puts the head of the text in its own message, where a cut key matches no secret.
  if (JSONParseError.isInstance(error)) return undefined
  return error.cause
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

// Specific names before generic words ("json_schema not supported for reasoning models" is
// structured output), tool_choice before tools, `effort` last so `reasoning_effort` reads as
// reasoning; the spaced pair is vLLM's and OpenRouter's wording for a model or server without tools.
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
  const named: Record<CapabilityHint['capability'], boolean> = { ...CARRIED_NOTHING }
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

type Rejection = APICallError & { statusCode: number }

// A 2xx APICallError is a successful reply the SDK couldn't read: its body is the model's own text.
function isRejection(error: unknown): error is Rejection {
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

// OpenAI's and llama.cpp's error.message, vLLM's top-level message, TGI's error string. That last:
// beside a message, as Fastify and Spring send both, it is only the status's name.
function messageOf(body: unknown): string | undefined {
  const inner = field(body, 'error')
  return stringField(inner, 'message') ?? stringField(body, 'message') ?? nonBlank(inner)
}

// JSON quoted inside JSON, in a server's text.
const MAX_ESCAPE_DEPTH = 3

/** Redacted under its JSON escapes too, which hide a secret; they stay where they hide none. */
function withoutSecrets(text: string): string {
  let clean = redactSecretsInText(text)
  let read = clean
  for (let depth = 0; depth < MAX_ESCAPE_DEPTH; depth++) {
    read = decodedJsonEscapes(read)
    const redacted = redactSecretsInText(read)
    if (redacted === read) continue
    clean = redacted
    read = redacted
  }
  return clean
}

const MAX_QUOTED_BODY_CHARS = 500

// Redacted before the cut, which could halve a key. Nothing for a page, or for a body with no word
// in it.
function quotedBody(body: string): string | undefined {
  const parsed = parseJson(body)
  const text = typeof parsed === 'string' ? parsed.trim() : (JSON.stringify(parsed) ?? body.trim())
  if (parsed === null || text.startsWith('<') || !/[\p{L}\p{N}]/u.test(text)) return undefined
  const chars = Array.from(withoutSecrets(text))
  return chars.length > MAX_QUOTED_BODY_CHARS
    ? `${chars.slice(0, MAX_QUOTED_BODY_CHARS).join('')}…`
    : chars.join('')
}

/** A reply in a shape the SDK's schema doesn't know, whose own text holds it and the issues as JSON. */
function unknownReplyText(value: unknown): string {
  return messageOf(value) ?? quotedBody(JSON.stringify(value) ?? '') ?? 'Type validation failed'
}

/** A reply that isn't JSON, a login page's among them; the SDK's own text holds all of it. */
function unparsedReplyText(text: string): string {
  if (text.trim() === '') return 'the reply was empty'
  const quoted = quotedBody(text)
  return quoted === undefined ? 'JSON parsing failed' : `JSON parsing failed: ${quoted}`
}

// OpenRouter's message for a provider's rejection is only "Provider returned error"; the
// provider's own body is error.metadata.raw, as JSON text, plain text or an object.
function upstreamMessage(body: unknown): string | undefined {
  const raw = field(field(field(body, 'error'), 'metadata'), 'raw')
  if (raw == null) return undefined
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw)
  return messageOf(parseJson(text)) ?? quotedBody(text)
}

// The SDK's own message last: for a body it couldn't parse it is the status text, '' over HTTP/2.
function providerMessage(error: Rejection, body: unknown): string {
  return (
    upstreamMessage(body) ??
    messageOf(body) ??
    quotedBody(error.responseBody ?? '') ??
    nonBlank(error.message) ??
    `HTTP ${error.statusCode}`
  )
}

// A router names the provider that refused, which its own message leaves out.
function rejectionText(error: Rejection): string {
  const body = parsedBody(error)
  const provider = stringField(field(field(body, 'error'), 'metadata'), 'provider_name')
  const message = providerMessage(error, body)
  return provider === undefined ? message : `[${provider}] ${message}`
}

/**
 * architecture.md → Recognizing an overflow rejection: by code, then keyword, on any 4xx/5xx.
 * `detail` is redacted as describeProviderError's text is.
 */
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
  return { detail: withoutSecrets(providerMessage(error, body)) }
}

// A keyword inside the call's own model id is no capability complaint, so the id is cut where it
// stands whole: `think` leaves "thinking", `glm-5` leaves `glm-5:free`; a `models/` prefix or a
// sentence's period or colon is no part of it.
function withoutModelId(text: string, modelId: string | undefined): string {
  const id = modelId?.toLowerCase().replace(/`/g, '')
  if (id === undefined || id === '') return text
  const escaped = escapeRegExp(id)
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

/**
 * The failed request as a hint reads it: what it carried, the call's model id (capabilityHintOf),
 * and whether it ran on the story's override, which the hint's copy names.
 */
export type SentRequest = { carried: CarriedCapabilities; modelId: string; fromOverride: boolean }

/** The narrative's stream error: a rejection has a status to read, anything else is the transport. */
export function streamErrorReason(error: unknown): ProviderReason {
  return APICallError.isInstance(error) ? classifyProviderError(error).error.reason : 'network'
}

/** `sent`: the failed request, for the hint; a caller that doesn't say gets none. */
export function classifyProviderError(
  thrown: unknown,
  sent?: SentRequest,
): {
  error: ProviderFailure
  retryable: boolean
  retryAfterMs?: number
} {
  const error = lastFailure(thrown)
  if (error instanceof ProviderTimeoutError) {
    return { error: { tier: 'provider', reason: 'timeout', detail: error.detail }, retryable: true }
  }
  if (APICallError.isInstance(error)) {
    const status = error.statusCode
    const retryAfterMs = parseRetryAfter(error.responseHeaders)
    const hint = sent && capabilityHintOf(error, sent.carried, sent.modelId)
    const failure = (reason: ProviderReason): ProviderFailure => {
      const unhinted = { tier: 'provider' as const, reason, detail: describeProviderError(error) }
      return sent !== undefined && hint !== undefined
        ? { ...unhinted, possibleCapabilityMismatch: hint, fromOverride: sent.fromOverride }
        : unhinted
    }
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
