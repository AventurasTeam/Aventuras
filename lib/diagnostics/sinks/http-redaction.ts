import { logger } from '../core/logger'

const REDACTED = '***'
const AUTH_PREFIXES = ['bearer ', 'basic ', 'token ']

// Both only grow for the app session: a run keeps sending the key it started with after the user
// replaces it, and that key must stay hidden.
const knownSecrets = new Set<string>()
const knownHeaderNames = new Set<string>()

// A short custom-header value such as `true` would blank that word in every header, URL and text;
// one under this length is hidden by its header's name alone.
const MIN_HEADER_VALUE_SECRET_LENGTH = 20

// What fetch strips from a header value's ends; a no-break space, VT or FF stays.
const HTTP_WHITESPACE: ReadonlySet<string> = new Set(['\t', '\n', '\r', ' '])

function trimHttpWhitespaceEnd(value: string): string {
  let end = value.length
  while (end > 0 && HTTP_WHITESPACE.has(value[end - 1])) end--
  return value.slice(0, end)
}

function trimHttpWhitespace(value: string): string {
  const withoutEnd = trimHttpWhitespaceEnd(value)
  let start = 0
  while (start < withoutEnd.length && HTTP_WHITESPACE.has(withoutEnd[start])) start++
  return withoutEnd.slice(start)
}

// fetch trims both ends of a whole header value; after a `Bearer ` prefix only the end is trimmed
// (that prefix keeps the start), and in a URL the raw form goes out. The fully trimmed form is what
// a server that trims Unicode whitespace would echo back in a body.
function addSecret(value: string): void {
  const trimmed = value.trim()
  if (trimmed.length === 0) return
  knownSecrets.add(value)
  knownSecrets.add(trimHttpWhitespaceEnd(value))
  knownSecrets.add(trimHttpWhitespace(value))
  knownSecrets.add(trimmed)
}

function addLongHeaderSecret(value: string): void {
  if (value.trim().length >= MIN_HEADER_VALUE_SECRET_LENGTH) addSecret(value)
}

// A server may echo the token alone, so it registers beside the whole value.
function authTokenOf(value: string): string | undefined {
  const sent = trimHttpWhitespace(value)
  const prefix = AUTH_PREFIXES.find((candidate) => sent.toLowerCase().startsWith(candidate))
  return prefix === undefined ? undefined : sent.slice(prefix.length)
}

/**
 * Adds the value's key, custom header names, and long header values with the long token behind
 * an auth prefix; nothing is ever removed.
 */
export function registerProviderSecrets(provider: {
  apiKey: string
  customHeaders?: Readonly<Record<string, string>>
}): void {
  addSecret(provider.apiKey)
  for (const [name, value] of Object.entries(provider.customHeaders ?? {})) {
    knownHeaderNames.add(name.toLowerCase())
    addLongHeaderSecret(value)
    const token = authTokenOf(value)
    if (token !== undefined) addLongHeaderSecret(token)
  }
}

/** Empties both sets. Tests only: the app never calls it. */
export function __resetHttpCallKnownSecrets(): void {
  knownSecrets.clear()
  knownHeaderNames.clear()
}

export function redactHeaderValue(value: string): string {
  if (knownSecrets.has(value)) return REDACTED

  const lowerValue = value.toLowerCase()
  for (const prefix of AUTH_PREFIXES) {
    if (!lowerValue.startsWith(prefix)) continue
    const stripped = value.slice(prefix.length)
    if (knownSecrets.has(stripped)) return REDACTED
  }

  return value
}

function redactNamedHeader(name: string, value: string): string {
  return knownHeaderNames.has(name.toLowerCase()) ? REDACTED : redactHeaderValue(value)
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key, redactNamedHeader(key, value)]),
  )
}

// `set-cookie` is the provider's own session state, not a secret of ours, so it passes as sent.
export function redactResponseHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key,
      key.toLowerCase() === 'set-cookie' ? value : redactNamedHeader(key, value),
    ]),
  )
}

// A fragment isn't parsed as params (an endpoint ending in '#' puts the whole query there), so
// only the substring pass scrubs it: a key under that pass's floor stays.
export function redactUrl(url: string): string {
  const base = 'http://aventuras.local'
  const parsed = new URL(url, base)
  let changed = false

  if (knownSecrets.has(parsed.username)) {
    parsed.username = REDACTED
    changed = true
  }
  if (knownSecrets.has(parsed.password)) {
    parsed.password = REDACTED
    changed = true
  }

  const redactedEntries = Array.from(parsed.searchParams.entries()).map(([key, value]) =>
    knownSecrets.has(value) ? [key, REDACTED] : [key, value],
  )
  if (redactedEntries.some(([, value]) => value === REDACTED)) {
    changed = true
    parsed.search = ''
    for (const [key, value] of redactedEntries) {
      parsed.searchParams.append(key, value)
    }
  }

  const hash = redactKnownSecretSubstrings(parsed.hash)
  if (hash !== parsed.hash) {
    parsed.hash = hash
    changed = true
  }

  if (!changed) return url

  return /^https?:\/\//i.test(url)
    ? parsed.toString()
    : `${parsed.pathname}${parsed.search}${parsed.hash}`
}

// Splits the query off by hand, for a URL `new URL` refuses.
export function redactUrlQuery(url: string): string {
  const [beforeFragment] = url.split('#', 1)
  const queryStart = beforeFragment.indexOf('?') + 1
  if (queryStart === 0) return url

  const entries = Array.from(new URLSearchParams(beforeFragment.slice(queryStart)).entries())
  if (!entries.some(([, value]) => knownSecrets.has(value))) return url

  const redacted = new URLSearchParams()
  for (const [key, value] of entries) {
    redacted.append(key, knownSecrets.has(value) ? REDACTED : value)
  }
  return `${url.slice(0, queryStart)}${redacted.toString()}${url.slice(beforeFragment.length)}`
}

const EMBEDDED_URL_PATTERN = /https?:\/\/[^\s)"'>]+/gi
// Trailing punctuation or a V8 ":line:col" frame suffix that the URL match would
// otherwise absorb into the query value, breaking redactUrl's exact-match check.
const TRAILING_NOISE = /(:\d+:\d+|[,.;:\]}])+$/
// TRAILING_NOISE is $- but not ^-anchored, so .match retries from every offset —
// quadratic on a long hostile run. Bound the slice rather than prove the regex
// safe; real trailing noise never nears 32.
const MAX_TRAILING_NOISE_SCAN = 32

// URL-shaped spans only, redacted through redactUrl's exact-match check — a blind
// substring scan would false-positive on short keys (see this file's test).
export function redactUrlsInText(text: string): string {
  return text.replace(EMBEDDED_URL_PATTERN, (match) => {
    const tail = match.slice(-MAX_TRAILING_NOISE_SCAN)
    const noise = tail.match(TRAILING_NOISE)?.[0] ?? ''
    const url = noise ? match.slice(0, -noise.length) : match
    try {
      return redactUrl(url) + noise
    } catch {
      // Userinfo and path go unchecked here, so it must not fail silently: a key shorter than
      // MIN_SUBSTRING_SECRET_LENGTH in either reaches the log.
      logger.warn('provider.url_redaction_failed', { length: match.length })
      return redactUrlQuery(url) + noise
    }
  })
}

// Floor of 6: local openai-compatible servers use short conventional keys ('ollama'
// is the shortest documented); higher leaks those, lower false-positives ordinary
// text. Keys under 6 stay unprotected — see docs/observability.md, Privacy.
const MIN_SUBSTRING_SECRET_LENGTH = 6

export function redactKnownSecretSubstrings(text: string): string {
  let result = text
  // Longest first: a shorter key that's a prefix of a longer one would
  // otherwise redact only its own span and leave the longer key's tail.
  const secrets = Array.from(knownSecrets)
    .filter((secret) => secret.length >= MIN_SUBSTRING_SECRET_LENGTH)
    .sort((a, b) => b.length - a.length)
  for (const secret of secrets) {
    result = result.split(secret).join(REDACTED)
  }
  return result
}

export function redactSecretsInText(text: string): string {
  return redactKnownSecretSubstrings(redactUrlsInText(text))
}
