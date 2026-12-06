import type { ProviderPatch } from '@/lib/actions'
import {
  isDroppedHeaderName,
  isHeaderToken,
  isSendableHeaderValue,
  type ProviderInstance,
} from '@/lib/db'

/**
 * The key field replaces, never edits: `replaced` with an empty value keeps the stored key, or
 * keeps it removed when `emptyMeans` is `removed` (Add key after Remove).
 */
export type ProviderKeyDraft =
  | { mode: 'stored' }
  | { mode: 'replaced'; value: string; emptyMeans?: 'removed' }
  | { mode: 'removed' }

export type ProviderCardDraft = {
  displayName: string
  key: ProviderKeyDraft
  endpoint: string
  customHeadersText: string
}

/** In card order, which is the save bar's label order. */
export type ProviderDraftField = 'displayName' | 'apiKey' | 'endpoint' | 'customHeaders'

export type CustomHeadersFault =
  | { kind: 'invalid-json' }
  | { kind: 'not-object' }
  | { kind: 'non-string-value'; name: string }
  | { kind: 'blank-name' }
  | { kind: 'not-token'; name: string }
  | { kind: 'dropped-name'; name: string }
  | { kind: 'duplicate-name'; name: string }
  | { kind: 'unsendable-value'; name: string }

export type ProviderDraftFault =
  | { field: 'displayName'; kind: 'blank' }
  | { field: 'apiKey'; kind: 'unsendable' }
  | { field: 'endpoint'; kind: 'required' | 'not-http-url' }
  | ({ field: 'customHeaders' } & CustomHeadersFault)

type HeaderRecord = Readonly<Record<string, string>>

type ParsedHeaders =
  | { ok: true; headers: HeaderRecord | undefined }
  | { ok: false; fault: CustomHeadersFault }

const MASK = '•'.repeat(8)
// A short key shows no tail: three of its characters give away too much of it.
const MASK_TAIL_FROM_LENGTH = 12
const MASK_TAIL_LENGTH = 3
// A pattern, not `new URL`: React Native's URL can't be relied on to parse. No userinfo: fetch
// refuses a URL carrying credentials.
const HTTP_URL =
  /^https?:\/\/(\[[0-9a-f.]*:[0-9a-f:.]*\]|[^\s/?#:@[\]]+)(?::(\d{1,5}))?(?:[/?#]\S*)?$/i
const ALL_DIGITS_AND_DOTS = /^[\d.]+$/
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/
const MAX_PORT = 65535
const MAX_OCTET = 255

export function draftFromProvider(provider: ProviderInstance): ProviderCardDraft {
  return {
    displayName: provider.displayName,
    key: { mode: 'stored' },
    endpoint: provider.endpoint ?? '',
    customHeadersText: formatCustomHeaders(provider.customHeaders),
  }
}

export function effectiveApiKey(provider: ProviderInstance, draft: ProviderCardDraft): string {
  switch (draft.key.mode) {
    case 'stored':
      return provider.apiKey
    case 'removed':
      return ''
    case 'replaced':
      if (draft.key.value !== '') return draft.key.value
      return draft.key.emptyMeans === 'removed' ? '' : provider.apiKey
  }
}

/** Indented JSON; no headers and an empty object are both empty text. */
export function formatCustomHeaders(headers: HeaderRecord | undefined): string {
  return headers === undefined || Object.keys(headers).length === 0
    ? ''
    : JSON.stringify(headers, null, 2)
}

/** The text as `customHeaders`, checked by the schema's rules; empty text and `{}` are none. */
export function parseCustomHeadersText(text: string): ParsedHeaders {
  const trimmed = text.trim()
  if (trimmed === '') return { ok: true, headers: undefined }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, fault: { kind: 'invalid-json' } }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, fault: { kind: 'not-object' } }
  }
  const seen = new Set<string>()
  const entries: [string, string][] = []
  for (const [name, value] of Object.entries(parsed)) {
    if (typeof value !== 'string') return { ok: false, fault: { kind: 'non-string-value', name } }
    const fault = headerFault(name, value, seen)
    if (fault !== null) return { ok: false, fault }
    seen.add(name.toLowerCase())
    entries.push([name, value])
  }
  return { ok: true, headers: entries.length === 0 ? undefined : Object.fromEntries(entries) }
}

function headerFault(
  name: string,
  value: string,
  seen: ReadonlySet<string>,
): CustomHeadersFault | null {
  if (name.trim() === '') return { kind: 'blank-name' }
  if (!isHeaderToken(name)) return { kind: 'not-token', name }
  if (isDroppedHeaderName(name)) return { kind: 'dropped-name', name }
  // fetch folds same-named headers together, whatever their casing.
  if (seen.has(name.toLowerCase())) return { kind: 'duplicate-name', name }
  if (!isSendableHeaderValue(value)) return { kind: 'unsendable-value', name }
  return null
}

/** An http(s) URL whose host is a name, an IPv4 address or a bracketed IPv6 one; ports 1–65535. */
export function isHttpUrl(value: string): boolean {
  const match = HTTP_URL.exec(value.trim())
  if (match === null) return false
  const [, host = '', port] = match
  if (port !== undefined && (Number(port) < 1 || Number(port) > MAX_PORT)) return false
  // A host of digits and dots is an IPv4 address to fetch, never a name.
  if (ALL_DIGITS_AND_DOTS.test(host)) return isIpv4(host)
  return true
}

function isIpv4(host: string): boolean {
  return IPV4.test(host) && host.split('.').every((octet) => Number(octet) <= MAX_OCTET)
}

/** The endpoint to add, trimmed, or null while the text isn't an http(s) URL. */
export function endpointToAdd(value: string): string | null {
  const trimmed = value.trim()
  return isHttpUrl(trimmed) ? trimmed : null
}

/** 8 dots, plus the last 3 characters of a key of 12 or more; empty for an empty key. */
export function maskApiKey(key: string): string {
  if (key === '') return ''
  return key.length >= MASK_TAIL_FROM_LENGTH ? MASK + key.slice(-MASK_TAIL_LENGTH) : MASK
}

/** The first reason the draft can't be saved, in card order; null when it can. */
export function providerDraftFault(
  provider: ProviderInstance,
  draft: ProviderCardDraft,
): ProviderDraftFault | null {
  if (draft.displayName.trim() === '') return { field: 'displayName', kind: 'blank' }
  return providerWireFault(provider, draft)
}

/** The first fault among the fields a request carries, in card order: `Test` waits on these alone. */
export function providerWireFault(
  provider: ProviderInstance,
  draft: ProviderCardDraft,
): ProviderDraftFault | null {
  if (draft.key.mode === 'replaced' && !isSendableHeaderValue(draft.key.value)) {
    return { field: 'apiKey', kind: 'unsendable' }
  }
  const endpoint = draft.endpoint.trim()
  if (endpoint === '' && provider.type === 'openai-compatible') {
    return { field: 'endpoint', kind: 'required' }
  }
  if (endpoint !== '' && !isHttpUrl(endpoint)) return { field: 'endpoint', kind: 'not-http-url' }
  const headers = parseCustomHeadersText(draft.customHeadersText)
  if (!headers.ok) return { field: 'customHeaders', ...headers.fault }
  return null
}

// An empty object is stored as no headers, so it reads clean against a draft of empty text.
function storedHeaders(provider: ProviderInstance): HeaderRecord | undefined {
  const headers = provider.customHeaders
  return headers === undefined || Object.keys(headers).length === 0 ? undefined : headers
}

function sameHeaders(a: HeaderRecord | undefined, b: HeaderRecord | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  const names = Object.keys(a)
  return names.length === Object.keys(b).length && names.every((name) => b[name] === a[name])
}

function headersChanged(provider: ProviderInstance, text: string): boolean {
  const parsed = parseCustomHeadersText(text)
  return parsed.ok
    ? !sameHeaders(parsed.headers, storedHeaders(provider))
    : text !== formatCustomHeaders(provider.customHeaders)
}

export function providerDraftDirtyFields(
  provider: ProviderInstance,
  draft: ProviderCardDraft,
): readonly ProviderDraftField[] {
  const fields: ProviderDraftField[] = []
  if (draft.displayName.trim() !== provider.displayName.trim()) fields.push('displayName')
  if (effectiveApiKey(provider, draft) !== provider.apiKey) fields.push('apiKey')
  if (draft.endpoint.trim() !== (provider.endpoint ?? '').trim()) fields.push('endpoint')
  if (headersChanged(provider, draft.customHeadersText)) fields.push('customHeaders')
  return fields
}

/** C2's narrow provider patch for a draft with no fault; null when nothing changed. */
export function providerDraftToPatch(
  provider: ProviderInstance,
  draft: ProviderCardDraft,
): ProviderPatch | null {
  const dirty = providerDraftDirtyFields(provider, draft)
  const set: {
    displayName?: string
    apiKey?: string
    endpoint?: string
    customHeaders?: Record<string, string>
  } = {}
  const remove: ('endpoint' | 'customHeaders')[] = []
  if (dirty.includes('displayName')) set.displayName = draft.displayName.trim()
  if (dirty.includes('apiKey')) set.apiKey = effectiveApiKey(provider, draft)
  if (dirty.includes('endpoint')) {
    const endpoint = draft.endpoint.trim()
    if (endpoint !== '') set.endpoint = endpoint
    // OpenAI-compatible has no default base to fall back to: clearing it is the `required` fault.
    else if (provider.type !== 'openai-compatible') remove.push('endpoint')
  }
  if (dirty.includes('customHeaders')) {
    const parsed = parseCustomHeadersText(draft.customHeadersText)
    if (parsed.ok && parsed.headers === undefined) remove.push('customHeaders')
    else if (parsed.ok && parsed.headers !== undefined) set.customHeaders = { ...parsed.headers }
  }
  const hasSet = Object.keys(set).length > 0
  if (!hasSet && remove.length === 0) return null
  return { ...(hasSet ? { set } : {}), ...(remove.length > 0 ? { remove } : {}) }
}

/** The key, endpoint or custom headers are dirty: what a refresh would fetch with is replaced. */
export function providerDraftTouchesWire(
  provider: ProviderInstance,
  draft: ProviderCardDraft,
): boolean {
  return providerDraftDirtyFields(provider, draft).some((field) => field !== 'displayName')
}

/** The stored provider with the draft's key, endpoint and headers: what `Test` sends. */
export function testValueFor(
  provider: ProviderInstance,
  draft: ProviderCardDraft,
): ProviderInstance {
  const value: ProviderInstance = { ...provider, apiKey: effectiveApiKey(provider, draft) }
  const endpoint = draft.endpoint.trim()
  if (endpoint === '') delete value.endpoint
  else value.endpoint = endpoint
  const headers = parseCustomHeadersText(draft.customHeadersText)
  if (headers.ok && headers.headers === undefined) delete value.customHeaders
  else if (headers.ok && headers.headers !== undefined) value.customHeaders = { ...headers.headers }
  return value
}
