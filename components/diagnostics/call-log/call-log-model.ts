import type { ChipTone } from '@/components/ui/chip' // type-only: safe under the unit project
import type { HttpCall } from '@/lib/diagnostics'
import { CALL_LOG_SLOT_DEFAULTS, type CallLogSlot, type StatusBucket } from '@/lib/stores'

import { statusBucket } from '../format'
import type { HubBadgeTone } from '../tab-badge' // type-only: safe under the unit project

export type SourceOption = { value: string; label: string }

type PlainBody = { kind: 'none' } | { kind: 'json'; data: unknown } | { kind: 'text'; text: string }

type RequestBody = PlainBody | { kind: 'note'; note: 'evicted-request' }
type ResponseBody = PlainBody | { kind: 'note'; note: 'evicted-response' | 'not-captured' }

export type BodyDisplay = RequestBody | ResponseBody

type HeaderFields = Readonly<Record<string, string>>

type RequestSection = {
  kind: 'request'
  meta: { method: string; url: string; headers: HeaderFields }
  body: RequestBody
}

type OutcomeSection =
  | { kind: 'waiting' }
  | {
      kind: 'response'
      meta: { status: number; headers: HeaderFields; durationMs: number; toHeaders: boolean }
      body: ResponseBody
    }
  | {
      kind: 'error'
      meta: { error: string; errorName?: string } & (
        | { status: number; headers: HeaderFields }
        | { status?: never; headers?: never }
      )
      body: ResponseBody
    }

export type CallSection = RequestSection | OutcomeSection
type CallSections = readonly [RequestSection, OutcomeSection]

export type CallEmptyState =
  | { kind: 'buffer-empty' }
  | { kind: 'focus-hidden'; search: string; focus: HttpCall }
  | { kind: 'filters-with-tag'; actionId: string; othersAtDefault: boolean }
  | { kind: 'filters' }

const PROVIDER_SOURCE = 'provider:'
const NO_BODY: PlainBody = { kind: 'none' }
// Their request slot never held a body, so it shows none whatever the marks say.
const BODILESS_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD'])

type SearchText = { url: string; body: string }

// Keyed by the row object: a row the sink replaces (completed, stripped) is read afresh, and a
// large body is lowercased or parsed once per row, not on every live append.
const searchTexts = new WeakMap<HttpCall, SearchText>()
const sectionsByCall = new WeakMap<HttpCall, CallSections>()

function textOf(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value) ?? ''
  } catch {
    try {
      return String(value)
    } catch {
      return ''
    }
  }
}

function searchTextOf(call: HttpCall): SearchText {
  const cached = searchTexts.get(call)
  if (cached !== undefined) return cached
  const text = {
    url: call.url.toLowerCase(),
    body: textOf(call.requestBody).toLowerCase(),
  }
  searchTexts.set(call, text)
  return text
}

function matchesSearch(call: HttpCall, search: string): boolean {
  const needle = search.trim().toLowerCase()
  if (needle === '') return true
  const text = searchTextOf(call)
  if (text.url.includes(needle) || text.body.includes(needle)) return true
  // A body is JSON text: dialogue typed as it reads has its quotes held as `\"`.
  const escaped = JSON.stringify(needle).slice(1, -1)
  return escaped !== needle && text.body.includes(escaped)
}

export function callMatches(call: HttpCall, slot: CallLogSlot): boolean {
  if (!slot.states.includes(call.state)) return false
  if (call.source !== undefined && slot.hiddenSources.includes(call.source)) return false
  const bucket = statusBucket(call.status)
  if (bucket !== null && !slot.buckets.includes(bucket)) return false
  if (slot.actionId !== null && call.actionId !== slot.actionId) return false
  return matchesSearch(call, slot.search)
}

// Newest `startedAt` first; a tie goes to the call that arrived later.
export function sortCalls(calls: readonly HttpCall[]): readonly HttpCall[] {
  return calls
    .map((call, index) => ({ call, index }))
    .sort((a, b) => b.call.startedAt - a.call.startedAt || b.index - a.index)
    .map(({ call }) => call)
}

function sourceLabel(source: string, providerName: (providerId: string) => string | undefined) {
  if (!source.startsWith(PROVIDER_SOURCE)) return source
  const name = providerName(source.slice(PROVIDER_SOURCE.length))
  return name === undefined || name === '' ? source : name
}

function byLabel(a: SourceOption, b: SourceOption): number {
  const left = a.label.toLowerCase()
  const right = b.label.toLowerCase()
  if (left !== right) return left < right ? -1 : 1
  if (a.value === b.value) return 0
  return a.value < b.value ? -1 : 1
}

/** The sources in the buffer, named by their provider, or by the raw value once it is removed. */
export function sourceOptions(
  calls: readonly HttpCall[],
  providerName: (providerId: string) => string | undefined,
): readonly SourceOption[] {
  const sources = new Set<string>()
  for (const call of calls) if (call.source !== undefined) sources.add(call.source)
  return [...sources]
    .map((value) => ({ value, label: sourceLabel(value, providerName) }))
    .sort(byLabel)
}

/** The unfiltered count, toned by the worst outcome in the buffer. */
export function callLogBadgeOf(calls: readonly HttpCall[]): { count: number; tone: HubBadgeTone } {
  let tone: HubBadgeTone = 'neutral'
  for (const call of calls) {
    if (call.state === 'failed') return { count: calls.length, tone: 'danger' }
    if (call.state !== 'completed') continue
    const bucket = statusBucket(call.status)
    if (bucket === '5xx') return { count: calls.length, tone: 'danger' }
    if (bucket === '4xx') tone = 'warning'
  }
  return { count: calls.length, tone }
}

function parsedStructure(text: string): object | undefined {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null ? value : undefined
  } catch {
    return undefined
  }
}

/** Bodies are text: one holding a JSON object or array shows as it, any other as its text. */
export function bodyDisplay(body: unknown): PlainBody {
  // An empty response (a 204, a redirect) has nothing to show or copy.
  if (body === undefined || body === '') return NO_BODY
  if (typeof body !== 'string') return { kind: 'json', data: body }
  const data = parsedStructure(body)
  return data === undefined ? { kind: 'text', text: body } : { kind: 'json', data }
}

function requestBodyOf(call: HttpCall): RequestBody {
  if (BODILESS_METHODS.has(call.method.toUpperCase())) return NO_BODY
  if (call.evictedBodies?.request) return { kind: 'note', note: 'evicted-request' }
  return bodyDisplay(call.requestBody)
}

// Not captured comes first: that slot never held a body for byte pressure to evict.
function responseBodyOf(call: HttpCall): ResponseBody {
  if (call.bodyCaptured === false) return { kind: 'note', note: 'not-captured' }
  if (call.evictedBodies?.response) return { kind: 'note', note: 'evicted-response' }
  return bodyDisplay(call.responseBody)
}

function sectionsOf(call: HttpCall): CallSections {
  const request: RequestSection = {
    kind: 'request',
    meta: { method: call.method, url: call.url, headers: call.requestHeaders },
    body: requestBodyOf(call),
  }
  switch (call.state) {
    case 'in_flight':
      return [request, { kind: 'waiting' }]
    case 'completed':
      return [
        request,
        {
          kind: 'response',
          meta: {
            status: call.status,
            headers: call.responseHeaders,
            durationMs: call.durationMs,
            toHeaders: call.bodyCaptured === false,
          },
          body: responseBodyOf(call),
        },
      ]
    case 'failed': {
      // A refused event stream whose read failed completed first, so it still holds its response.
      const held =
        call.status === undefined ? {} : { status: call.status, headers: call.responseHeaders }
      return [
        request,
        {
          kind: 'error',
          meta: {
            error: call.error,
            ...(call.errorName === undefined ? {} : { errorName: call.errorName }),
            ...held,
          },
          body: responseBodyOf(call),
        },
      ]
    }
  }
}

/** The expansion's sections, built once per row object: the same object gives the same array. */
export function callSections(call: HttpCall): CallSections {
  const cached = sectionsByCall.get(call)
  if (cached !== undefined) return cached
  const sections = sectionsOf(call)
  sectionsByCall.set(call, sections)
  return sections
}

/** The arrival's focus row, when it is resident and the search, by itself, hides it. */
export function focusHiddenBySearch(
  calls: readonly HttpCall[],
  slot: CallLogSlot,
): HttpCall | undefined {
  if (slot.focusId === null) return undefined
  return calls.find((call) => call.id === slot.focusId && !matchesSearch(call, slot.search))
}

export function callEmptyState({
  total,
  visible,
  slot,
  hiddenFocus,
}: {
  total: number
  visible: number
  slot: CallLogSlot
  hiddenFocus: HttpCall | undefined
}): CallEmptyState | null {
  if (total === 0) return { kind: 'buffer-empty' }
  if (hiddenFocus !== undefined) {
    return { kind: 'focus-hidden', search: slot.search, focus: hiddenFocus }
  }
  if (visible > 0) return null
  if (slot.actionId === null) return { kind: 'filters' }
  return {
    kind: 'filters-with-tag',
    actionId: slot.actionId,
    othersAtDefault: callFiltersAtDefault(slot),
  }
}

/** Search, State, Source and Status back to all-on; the open row and the focus stay. */
export function clearCallFilters(slot: CallLogSlot, keepTag: boolean): CallLogSlot {
  return {
    ...slot,
    search: CALL_LOG_SLOT_DEFAULTS.search,
    states: CALL_LOG_SLOT_DEFAULTS.states,
    hiddenSources: CALL_LOG_SLOT_DEFAULTS.hiddenSources,
    buckets: CALL_LOG_SLOT_DEFAULTS.buckets,
    actionId: keepTag ? slot.actionId : null,
  }
}

function sameMembers<V>(a: readonly V[], b: readonly V[]): boolean {
  const left = new Set(a)
  const right = new Set(b)
  return left.size === right.size && [...left].every((value) => right.has(value))
}

/** Every filter but the Turn tag at its default. */
export function callFiltersAtDefault(slot: CallLogSlot): boolean {
  return (
    slot.search.trim() === CALL_LOG_SLOT_DEFAULTS.search &&
    sameMembers(slot.states, CALL_LOG_SLOT_DEFAULTS.states) &&
    slot.hiddenSources.length === 0 &&
    sameMembers(slot.buckets, CALL_LOG_SLOT_DEFAULTS.buckets)
  )
}

const BUCKET_TONE: Record<StatusBucket, ChipTone> = {
  '1xx': 'neutral',
  '2xx': 'success',
  '3xx': 'info',
  '4xx': 'warning',
  '5xx': 'danger',
}

export function statusBucketTone(bucket: StatusBucket): ChipTone {
  return BUCKET_TONE[bucket]
}
