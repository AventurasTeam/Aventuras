import { escapeRegExp } from '@/lib/regexp'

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

/** Empties what is registered. Tests only: the app never calls it. */
export function __resetHttpCallKnownSecrets(): void {
  knownSecrets.clear()
  secretPatterns.clear()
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

  return redactSecretsInText(value)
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

// `+` is literal in userinfo, so this isn't the query's decoding.
function isSecretUserinfo(part: string): boolean {
  if (knownSecrets.has(part)) return true
  try {
    return knownSecrets.has(decodeURIComponent(part))
  } catch {
    return false
  }
}

// A fragment isn't parsed as params (an endpoint ending in '#' puts the whole query there), so
// only the substring pass scrubs it: a key under that pass's floor stays.
export function redactUrl(url: string): string {
  const base = 'http://aventuras.local'
  const parsed = new URL(url, base)
  let changed = false

  if (isSecretUserinfo(parsed.username)) {
    parsed.username = REDACTED
    changed = true
  }
  if (isSecretUserinfo(parsed.password)) {
    parsed.password = REDACTED
    changed = true
  }

  // Not from `url`: the parser drops a tab or newline that would split a key there.
  const search = redactRawQuery(parsed.search)
  if (search !== parsed.search) {
    parsed.search = search
    changed = true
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

// Greedy to the last `@` of the authority: a raw one in a password belongs to it.
const USERINFO_PATTERN = /^([a-z][a-z\d+.-]*:\/\/)([^/?#]*)@/i

function redactRawUserinfo(url: string): string {
  return url.replace(USERINFO_PATTERN, (_match, scheme: string, userinfo: string) => {
    const colon = userinfo.indexOf(':')
    const parts = colon === -1 ? [userinfo] : [userinfo.slice(0, colon), userinfo.slice(colon + 1)]
    const redacted = parts.map((part) => (isSecretUserinfo(part) ? REDACTED : part))
    return `${scheme}${redacted.join(':')}@`
  })
}

function redactRawQuerySegment(segment: string): string {
  const valueStart = segment.indexOf('=') + 1
  if (valueStart === 0) return segment
  // Decoded as the form value a server reads; a malformed % sequence stays as written.
  const value = new URLSearchParams(`v=${segment.slice(valueStart)}`).get('v') ?? ''
  return knownSecrets.has(value) ? `${segment.slice(0, valueStart)}${REDACTED}` : segment
}

// Only a matched value changes: re-encoded, a raw key in another would escape the substring pass.
function redactRawQuery(url: string): string {
  const [beforeFragment] = url.split('#', 1)
  const queryStart = beforeFragment.indexOf('?') + 1
  if (queryStart === 0) return url

  const query = beforeFragment.slice(queryStart).split('&').map(redactRawQuerySegment).join('&')
  return `${url.slice(0, queryStart)}${query}${url.slice(beforeFragment.length)}`
}

// For a URL `new URL` refuses.
export function redactUnparsedUrl(url: string): string {
  return redactRawQuery(redactRawUserinfo(url))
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
      // Logged: a key the split by hand misses goes unredacted under MIN_SUBSTRING_SECRET_LENGTH.
      logger.warn('provider.url_redaction_failed', { length: match.length })
      return redactUnparsedUrl(url) + noise
    }
  })
}

// Floor of 6: local openai-compatible servers use short conventional keys ('ollama'
// is the shortest documented); higher leaks those, lower false-positives ordinary
// text. Keys under 6 stay unprotected — see docs/observability.md, Privacy.
const MIN_SUBSTRING_SECRET_LENGTH = 6

type Span = readonly [start: number, end: number]

const secretPatterns = new Map<string, RegExp>()

/** The number in hex, either letter case matching. */
function hexPattern(value: number, digits: number): string {
  return Array.from(value.toString(16).padStart(digits, '0'), (digit) =>
    /[a-f]/.test(digit) ? `[${digit}${digit.toUpperCase()}]` : digit,
  ).join('')
}

// Three levels of JSON inside JSON, each doubling the backslashes of the one within.
const BACKSLASHES = String.raw`\\{1,8}`

/** What follows the backslash in the short escape of a character a key or a header can hold. */
const SHORT_ESCAPES: Readonly<Record<string, string>> = { '"': '"', '/': '/', '\t': 't' }

/** JSON's escapes of the character. */
function jsonEscapesPattern(char: string): string {
  const units = Array.from({ length: char.length }, (_, i) => hexPattern(char.charCodeAt(i), 4))
  const escaped = units.map((unit) => `${BACKSLASHES}u${unit}`).join('')
  if (char === '\\') return `${escaped}|${BACKSLASHES}`
  const short = SHORT_ESCAPES[char]
  return short === undefined ? escaped : `${escaped}|${BACKSLASHES}${short}`
}

/**
 * Matches the secret with any of its characters percent-encoded, in either letter case, or escaped
 * as JSON where `jsonEscapes` says so.
 */
function secretPattern(secret: string, jsonEscapes: boolean): RegExp {
  const id = `${jsonEscapes ? 'json' : 'text'}:${secret}`
  const known = secretPatterns.get(id)
  if (known !== undefined) return known
  const source = Array.from(secret, (char) => {
    const encoded = Array.from(new TextEncoder().encode(char), (byte) => hexPattern(byte, 2))
    const forms = [`%${encoded.join('%')}`, escapeRegExp(char)]
    return `(?:${[...(jsonEscapes ? [jsonEscapesPattern(char)] : []), ...forms].join('|')})`
  }).join('')
  const pattern = new RegExp(source, 'g')
  secretPatterns.set(id, pattern)
  return pattern
}

/**
 * `keptSpan` finds the part of the text, as it stands, in which a match may stay. `jsonEscapes`
 * hides a secret under JSON's escapes too.
 */
export function redactKnownSecretSubstrings(
  text: string,
  {
    keptSpan,
    jsonEscapes = false,
  }: { keptSpan?: (text: string) => Span; jsonEscapes?: boolean } = {},
): string {
  let result = text
  // Longest first: a shorter key that's a prefix of a longer one would
  // otherwise redact only its own span and leave the longer key's tail.
  const secrets = Array.from(knownSecrets)
    .filter((secret) => secret.length >= MIN_SUBSTRING_SECRET_LENGTH)
    .sort((a, b) => b.length - a.length)
  for (const secret of secrets) {
    // Runs over whole reply bodies, so the pattern waits for a text that can need it.
    const encoded = result.includes('%') || (jsonEscapes && result.includes('\\'))
    if (!encoded && !result.includes(secret)) continue
    const [start, end] = keptSpan?.(result) ?? [0, 0]
    result = result.replace(secretPattern(secret, jsonEscapes), (match: string, at: number) =>
      at >= start && at + match.length <= end ? match : REDACTED,
    )
  }
  return result
}

// Longest first, so before the URL pass: that one splits a URL as it stands, and a shorter key it
// hides first would leave the tail of a longer one with a separator in it.
export function redactSecretsInText(text: string): string {
  return redactUrlsInText(redactKnownSecretSubstrings(text))
}

const ESCAPED_URL_PATTERN = /https?:(?:\\{0,8}\/){2}[^\s)"'>]+/gi
const URL_ESCAPE = /\\{1,8}(?:\/|u([\da-f]{4}))/gi

/** URLs with a slash or a separator escaped, which the URL pass can't split; one redacted is unescaped. */
function redactEscapedUrlsInText(text: string): string {
  return text.replace(ESCAPED_URL_PATTERN, (match) => {
    // The escape of the quote that closes the URL's string.
    let end = match.length
    while (match[end - 1] === '\\') end--
    const url = match
      .slice(0, end)
      .replace(URL_ESCAPE, (_escape, unit: string | undefined) =>
        unit === undefined ? '/' : String.fromCharCode(Number.parseInt(unit, 16)),
      )
    const redacted = redactUrlsInText(url)
    return redacted === url ? match : redacted + match.slice(end)
  })
}

/** As `redactSecretsInText`, under JSON's escapes too: for a short text, as the search costs more. */
export function redactEscapedSecretsInText(text: string): string {
  const substrings = redactKnownSecretSubstrings(text, { jsonEscapes: true })
  return redactUrlsInText(redactEscapedUrlsInText(substrings))
}

// The scheme with any userinfo, then the host and port. A `\` ends the authority as a `/` does.
const URL_HOST = /^([a-z][a-z\d+.-]*:\/\/(?:[^/?#\\]*@)?)([^/?#\\]*)/i

function hostSpan(url: string): Span {
  const [whole = '', beforeHost = ''] = URL_HOST.exec(url) ?? []
  return [beforeHost.length, whole.length]
}

/**
 * A URL as the app stores or logs it: `redactUrl`'s exact matches, then a key of six characters or
 * more wherever else it stands but inside the host, as `ollama` is a usual key and a usual host.
 * Never throws.
 */
export function redactStoredUrl(url: string): string {
  try {
    return redactKnownSecretSubstrings(redactUrl(url), { keptSpan: hostSpan })
  } catch {
    // By hand first: outside an http(s):// span the text pass misses a short or encoded key. The
    // host's place too, since here it may hold the start of a key with a slash in it.
    return redactSecretsInText(redactUnparsedUrl(url))
  }
}
