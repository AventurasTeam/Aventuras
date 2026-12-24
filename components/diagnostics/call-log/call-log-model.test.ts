import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createFetchWithCapture } from '@/lib/ai/transport/fetch'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  HTTP_BODIES_BYTE_CEILING_DESKTOP,
  httpCallSink,
  setHttpBodyByteCeiling,
  type HttpCall,
} from '@/lib/diagnostics'
import { CALL_LOG_SLOT_DEFAULTS, type CallLogSlot } from '@/lib/stores'

import {
  bodyDisplay,
  callEmptyState,
  callFiltersAtDefault,
  callLogBadgeOf,
  callMatches,
  callSections,
  clearCallFilters,
  focusHiddenBySearch,
  sortCalls,
  statusBucketTone,
  sourceOptions,
} from './call-log-model'

type RequestFields = Pick<
  HttpCall,
  'method' | 'url' | 'requestHeaders' | 'requestBody' | 'source' | 'actionId' | 'startedAt'
>

const MESSAGES_URL = 'https://api.anthropic.com/v1/messages'
const REQUEST_JSON = { model: 'claude', messages: [{ role: 'user', content: 'Hello Mira' }] }
const REQUEST: RequestFields = {
  method: 'POST',
  url: MESSAGES_URL,
  requestHeaders: { 'content-type': 'application/json', 'x-api-key': '***' },
  requestBody: JSON.stringify(REQUEST_JSON),
  source: 'provider:anthropic',
  actionId: 'act_run_1',
  startedAt: 1_000,
}
const RESPONSE_HEADERS = { 'content-type': 'application/json' }
// Which bodies a strip took, as the sink records it.
const TOOK_REQUEST = { request: true } as const
const TOOK_RESPONSE = { response: true } as const
const RESPONSE_BODY = JSON.stringify({ id: 'msg_01', content: [{ type: 'text', text: 'Hi' }] })

// One builder per shape the sink writes: the union keeps a literal from mixing two of them.
function inFlight(id: string, over: Partial<RequestFields> = {}): HttpCall {
  return { ...REQUEST, ...over, id, state: 'in_flight' }
}

function completed(
  id: string,
  status: number,
  over: Partial<RequestFields> = {},
  responseBody: unknown = RESPONSE_BODY,
): HttpCall {
  return {
    ...REQUEST,
    ...over,
    id,
    state: 'completed',
    endedAt: 2_840,
    durationMs: 1_840,
    status,
    responseHeaders: RESPONSE_HEADERS,
    responseBody,
  }
}

function evicted(id: string, over: Partial<RequestFields> = {}): HttpCall {
  return {
    ...REQUEST,
    ...over,
    id,
    state: 'completed',
    endedAt: 2_840,
    durationMs: 1_840,
    status: 200,
    responseHeaders: RESPONSE_HEADERS,
    requestBody: undefined,
    responseBody: undefined,
    bodiesEvicted: true,
    evictedBodies: { request: true, response: true },
  }
}

function notCaptured(id: string, { evictedToo = false } = {}): HttpCall {
  const row = {
    ...REQUEST,
    id,
    state: 'completed',
    endedAt: 1_420,
    durationMs: 420,
    status: 200,
    responseHeaders: { 'content-type': 'text/event-stream' },
    streamed: true,
    bodyCaptured: false,
  } as const
  if (!evictedToo) return row
  return { ...row, requestBody: undefined, bodiesEvicted: true, evictedBodies: TOOK_REQUEST }
}

function failed(id: string, response?: { status: number; responseBody?: unknown }): HttpCall {
  const row = {
    ...REQUEST,
    id,
    state: 'failed',
    endedAt: 9_420,
    durationMs: 8_420,
    error: 'fetch failed',
    errorName: 'TypeError',
  } as const
  if (response === undefined) return row
  return {
    ...row,
    status: response.status,
    responseHeaders: RESPONSE_HEADERS,
    responseBody: response.responseBody,
  }
}

const slot = (over: Partial<CallLogSlot> = {}): CallLogSlot => ({
  ...CALL_LOG_SLOT_DEFAULTS,
  ...over,
})

const ids = (calls: readonly HttpCall[]) => calls.map((call) => call.id)

describe('callMatches', () => {
  it('passes every call at the default slot', () => {
    for (const call of [
      inFlight('a'),
      completed('b', 200),
      completed('c', 503),
      failed('d'),
      notCaptured('e'),
    ]) {
      expect(callMatches(call, slot())).toBe(true)
    }
  })

  it('searches the URL and the request body, ignoring case', () => {
    expect(callMatches(completed('a', 200), slot({ search: 'API.ANTHROPIC' }))).toBe(true)
    expect(callMatches(completed('a', 200), slot({ search: 'hello mira' }))).toBe(true)
    expect(callMatches(completed('a', 200), slot({ search: 'nowhere' }))).toBe(false)
  })

  it('searches the URL ignoring its case, and never the response', () => {
    const call = completed('a', 200, { url: 'https://API.Example.com/V1/Models' })
    expect(callMatches(call, slot({ search: 'v1/models' }))).toBe(true)
    expect(callMatches(call, slot({ search: 'msg_01' }))).toBe(false)
  })

  it('searches a string body as it is, not encoded again', () => {
    expect(callMatches(completed('a', 200), slot({ search: '"content":"hello mira"' }))).toBe(true)
  })

  it('finds quoted dialogue and a backslash as typed, though the body holds them escaped', () => {
    const content = '"Hello," Mira said, and opened C:\\Notes.'
    const call = completed('a', 200, {
      requestBody: JSON.stringify({ messages: [{ role: 'user', content }] }),
    })
    expect(callMatches(call, slot({ search: '"hello," Mira' }))).toBe(true)
    expect(callMatches(call, slot({ search: 'c:\\notes' }))).toBe(true)
    expect(callMatches(call, slot({ search: '"hello" Mira' }))).toBe(false)
  })

  it('ignores the spaces around the search text, and passes every call for spaces alone', () => {
    expect(callMatches(completed('a', 200), slot({ search: ' hello mira ' }))).toBe(true)
    expect(callMatches(completed('a', 200), slot({ search: '   ' }))).toBe(true)
    expect(callMatches(completed('a', 200), slot({ search: 'hello  mira' }))).toBe(false)
  })

  it('falls back to the string form, then to nothing, for a body JSON cannot take', () => {
    const big = completed('a', 200, { requestBody: BigInt('9007199254740993') })
    expect(callMatches(big, slot({ search: '9007199254740993' }))).toBe(true)

    // Neither JSON.stringify nor String can read a cycle with no prototype.
    const cycle = Object.create(null) as Record<string, unknown>
    cycle.self = cycle
    const opaque = completed('b', 200, { requestBody: cycle })
    expect(callMatches(opaque, slot({ search: 'self' }))).toBe(false)
    expect(callMatches(opaque, slot({ search: 'messages' }))).toBe(true)

    // JSON.stringify gives no text at all for a function.
    const silent = completed('c', 200, { requestBody: () => 'Lantern' })
    expect(callMatches(silent, slot({ search: 'lantern' }))).toBe(false)
  })

  it('lowercases a body once per row object, and afresh for the row that replaces it', () => {
    const lower = vi.spyOn(String.prototype, 'toLowerCase')
    try {
      const lowered = () =>
        lower.mock.contexts.filter((text) => text === REQUEST.requestBody).length
      const row = completed('a', 200)
      expect(callMatches(row, slot({ search: 'mira' }))).toBe(true)
      expect(callMatches(row, slot({ search: 'lantern' }))).toBe(false)
      expect(lowered()).toBe(1)
      expect(callMatches(completed('a', 503), slot({ search: 'mira' }))).toBe(true)
      expect(lowered()).toBe(2)
    } finally {
      lower.mockRestore()
    }
  })

  it('searches a request body that is not a string as its JSON', () => {
    const call = completed('a', 200, { requestBody: { prompt: 'Lantern Keeper' } })
    expect(callMatches(call, slot({ search: 'lantern keeper' }))).toBe(true)
  })

  it('searches the URL alone on a row whose bodies were evicted', () => {
    const marked: HttpCall = {
      ...REQUEST,
      requestBody: undefined,
      id: 'a',
      state: 'completed',
      endedAt: 2_840,
      durationMs: 1_840,
      status: 200,
      responseHeaders: RESPONSE_HEADERS,
      bodiesEvicted: true,
      evictedBodies: TOOK_REQUEST,
    }
    expect(callMatches(marked, slot({ search: 'hello mira' }))).toBe(false)
    expect(callMatches(marked, slot({ search: 'v1/messages' }))).toBe(true)
  })

  it('keeps the states selected, judging the row as it is now', () => {
    const onlyInFlight = slot({ states: ['in_flight'] })
    expect(callMatches(inFlight('a'), onlyInFlight)).toBe(true)
    expect(callMatches(completed('a', 200), onlyInFlight)).toBe(false)
    expect(callMatches(failed('b'), slot({ states: [] }))).toBe(false)
  })

  it('hides a hidden source, and a call with no source passes any hidden set', () => {
    const hidden = slot({ hiddenSources: ['provider:anthropic'] })
    expect(callMatches(completed('a', 200), hidden)).toBe(false)
    expect(callMatches(completed('b', 200, { source: 'provider:openai' }), hidden)).toBe(true)
    expect(callMatches(completed('c', 200, { source: undefined }), hidden)).toBe(true)
  })

  it('lets a row with no status pass the Status filter, and filters the rest by bucket', () => {
    const none = slot({ buckets: [] })
    expect(callMatches(inFlight('a'), none)).toBe(true)
    expect(callMatches(failed('b'), none)).toBe(true)
    expect(callMatches(completed('c', 200), none)).toBe(false)
    expect(callMatches(completed('d', 404), slot({ buckets: ['4xx'] }))).toBe(true)
    expect(callMatches(completed('e', 503), slot({ buckets: ['4xx'] }))).toBe(false)
    expect(callMatches(failed('f', { status: 400 }), slot({ buckets: ['5xx'] }))).toBe(false)
    expect(callMatches(failed('g', { status: 400 }), slot({ buckets: ['4xx'] }))).toBe(true)
  })

  it("keeps only the Turn tag's calls while a tag is set", () => {
    const tagged = slot({ actionId: 'act_run_1' })
    expect(callMatches(completed('a', 200), tagged)).toBe(true)
    expect(callMatches(completed('b', 200, { actionId: 'act_run_2' }), tagged)).toBe(false)
    expect(callMatches(completed('c', 200, { actionId: undefined }), tagged)).toBe(false)
    const searched = slot({ actionId: 'act_run_1', search: 'nowhere' })
    expect(callMatches(completed('d', 200), searched)).toBe(false)
  })
})

describe('sortCalls', () => {
  it('puts the newest start first', () => {
    const old = completed('old', 200, { startedAt: 1_000 })
    const mid = inFlight('mid', { startedAt: 2_000 })
    const late = completed('late', 200, { startedAt: 3_000 })
    expect(ids(sortCalls([old, late, mid]))).toEqual(['late', 'mid', 'old'])
  })

  it('breaks a tie newest-arrived first, the same way as the buffer grows and rows complete', () => {
    const a = inFlight('a', { startedAt: 5_000 })
    const b = inFlight('b', { startedAt: 5_000 })
    expect(ids(sortCalls([a, b]))).toEqual(['b', 'a'])
    const c = completed('c', 200, { startedAt: 5_000 })
    expect(ids(sortCalls([a, b, c]))).toEqual(['c', 'b', 'a'])
    const bDone = completed('b', 200, { startedAt: 5_000 })
    expect(ids(sortCalls([a, bDone, c]))).toEqual(['c', 'b', 'a'])
  })

  it('leaves the buffer as it was', () => {
    const buffer = [completed('x', 200, { startedAt: 1 }), completed('y', 200, { startedAt: 2 })]
    sortCalls(buffer)
    expect(ids(buffer)).toEqual(['x', 'y'])
  })
})

describe('sourceOptions', () => {
  const names: Record<string, string> = { anthropic: 'Anthropic', openai: 'OpenAI' }
  const providerName = (id: string): string | undefined => names[id]

  it('lists each source in the buffer once, named by its provider, sorted by name', () => {
    const calls = [
      completed('a', 200, { source: 'provider:openai' }),
      completed('b', 200),
      inFlight('c', { source: 'provider:openai' }),
      completed('d', 200, { source: undefined }),
    ]
    expect(sourceOptions(calls, providerName)).toEqual([
      { value: 'provider:anthropic', label: 'Anthropic' },
      { value: 'provider:openai', label: 'OpenAI' },
    ])
  })

  it("keeps a removed provider's raw source as its label, and it stays filterable", () => {
    const gone = completed('a', 200, { source: 'provider:gone' })
    expect(sourceOptions([gone], providerName)).toEqual([
      { value: 'provider:gone', label: 'provider:gone' },
    ])
    expect(callMatches(gone, slot({ hiddenSources: ['provider:gone'] }))).toBe(false)
  })

  it('names a source that is not a provider by its raw value', () => {
    // Neither may be read as a provider id: bare, or behind another prefix as long as `provider:`.
    const calls = [
      completed('a', 200, { source: 'internal:openai' }),
      completed('b', 200, { source: 'anthropic' }),
    ]
    expect(sourceOptions(calls, providerName)).toEqual([
      { value: 'anthropic', label: 'anthropic' },
      { value: 'internal:openai', label: 'internal:openai' },
    ])
  })

  it('keeps the raw source for a provider whose name is empty', () => {
    const calls = [completed('a', 200, { source: 'provider:blank' })]
    expect(sourceOptions(calls, () => '')).toEqual([
      { value: 'provider:blank', label: 'provider:blank' },
    ])
  })

  it('sorts by label ignoring case, then by value', () => {
    const labels: Record<string, string> = { a: 'Zed', p2: 'Mira', p1: 'mira', z: 'alder' }
    const calls = ['a', 'p2', 'p1', 'z'].map((id) =>
      completed(id, 200, { source: `provider:${id}` }),
    )
    expect(sourceOptions(calls, (id) => labels[id])).toEqual([
      { value: 'provider:z', label: 'alder' },
      { value: 'provider:p1', label: 'mira' },
      { value: 'provider:p2', label: 'Mira' },
      { value: 'provider:a', label: 'Zed' },
    ])
  })
})

describe('statusBucketTone', () => {
  it('tones 1xx neutral, 2xx success, 3xx info, 4xx warning and 5xx danger', () => {
    expect((['1xx', '2xx', '3xx', '4xx', '5xx'] as const).map(statusBucketTone)).toEqual([
      'neutral',
      'success',
      'info',
      'warning',
      'danger',
    ])
  })
})

describe('callLogBadgeOf', () => {
  it('is neutral, counting every call, with none failed, 4xx or 5xx', () => {
    expect(callLogBadgeOf([inFlight('a'), completed('b', 200), completed('c', 301)])).toEqual({
      count: 3,
      tone: 'neutral',
    })
    expect(callLogBadgeOf([])).toEqual({ count: 0, tone: 'neutral' })
  })

  it('warns with a 4xx', () => {
    expect(callLogBadgeOf([completed('a', 200), completed('b', 404)])).toEqual({
      count: 2,
      tone: 'warning',
    })
  })

  it('keeps the worst tone, whatever comes after it', () => {
    expect(callLogBadgeOf([completed('a', 404), completed('b', 200)])).toEqual({
      count: 2,
      tone: 'warning',
    })
    expect(callLogBadgeOf([completed('a', 503), completed('b', 404)])).toEqual({
      count: 2,
      tone: 'danger',
    })
    expect(callLogBadgeOf([failed('a'), completed('b', 404)])).toEqual({ count: 2, tone: 'danger' })
  })

  it('is danger with a failed call, a status on it or not, or a completed 5xx', () => {
    expect(callLogBadgeOf([completed('a', 404), failed('b')])).toEqual({ count: 2, tone: 'danger' })
    expect(callLogBadgeOf([failed('a', { status: 400 })])).toEqual({ count: 1, tone: 'danger' })
    expect(callLogBadgeOf([completed('a', 404), completed('b', 503)])).toEqual({
      count: 2,
      tone: 'danger',
    })
  })
})

describe('bodyDisplay', () => {
  it('shows no body for undefined or an empty string', () => {
    expect(bodyDisplay(undefined)).toEqual({ kind: 'none' })
    expect(bodyDisplay('')).toEqual({ kind: 'none' })
  })

  it('parses a string holding a JSON object or array', () => {
    expect(bodyDisplay('{"a":1}')).toEqual({ kind: 'json', data: { a: 1 } })
    expect(bodyDisplay('[1,2]')).toEqual({ kind: 'json', data: [1, 2] })
  })

  it('keeps any other string as its text', () => {
    const stream = 'event: message_start\ndata: {"type":"message_start"}\n\n'
    expect(bodyDisplay(stream)).toEqual({ kind: 'text', text: stream })
    expect(bodyDisplay('42')).toEqual({ kind: 'text', text: '42' })
    expect(bodyDisplay('"quoted"')).toEqual({ kind: 'text', text: '"quoted"' })
    expect(bodyDisplay('null')).toEqual({ kind: 'text', text: 'null' })
  })

  it('shows a value that is not a string as JSON', () => {
    expect(bodyDisplay({ a: 1 })).toEqual({ kind: 'json', data: { a: 1 } })
    expect(bodyDisplay(0)).toEqual({ kind: 'json', data: 0 })
    expect(bodyDisplay(null)).toEqual({ kind: 'json', data: null })
  })
})

describe('callSections', () => {
  const bodies = (call: HttpCall) =>
    callSections(call).map((section) => ('body' in section ? section.body : null))
  const REQUEST_META = { method: 'POST', url: MESSAGES_URL, headers: REQUEST.requestHeaders }

  it('gives an in-flight call its request and a wait', () => {
    expect(callSections(inFlight('a'))).toEqual([
      { kind: 'request', meta: REQUEST_META, body: { kind: 'json', data: REQUEST_JSON } },
      { kind: 'waiting' },
    ])
  })

  it('shows no request body for GET or HEAD, evicted or not, or for a request that sent none', () => {
    expect(bodies(completed('a', 200, { method: 'GET', requestBody: undefined }))[0]).toEqual({
      kind: 'none',
    })
    expect(bodies(evicted('b', { method: 'HEAD' }))[0]).toEqual({ kind: 'none' })
    expect(bodies(evicted('d', { method: 'GET' }))[0]).toEqual({ kind: 'none' })
    expect(bodies(evicted('e', { method: 'get' }))[0]).toEqual({ kind: 'none' })
    expect(bodies(completed('c', 200, { requestBody: undefined }))[0]).toEqual({ kind: 'none' })
  })

  it('gives a completed call its response meta and body', () => {
    expect(callSections(completed('a', 200))[1]).toEqual({
      kind: 'response',
      meta: { status: 200, headers: RESPONSE_HEADERS, durationMs: 1_840, toHeaders: false },
      body: { kind: 'json', data: JSON.parse(RESPONSE_BODY) },
    })
  })

  it('times a captured stream to its end, not to its headers', () => {
    const stream = 'event: message_stop\ndata: {}\n\n'
    const row: HttpCall = {
      ...REQUEST,
      id: 'a',
      state: 'completed',
      endedAt: 2_840,
      durationMs: 1_840,
      status: 200,
      responseHeaders: RESPONSE_HEADERS,
      responseBody: stream,
      streamed: true,
    }
    expect(callSections(row)[1]).toEqual({
      kind: 'response',
      meta: { status: 200, headers: RESPONSE_HEADERS, durationMs: 1_840, toHeaders: false },
      body: { kind: 'text', text: stream },
    })
  })

  it('notes a body not captured and marks the duration as time to headers', () => {
    expect(callSections(notCaptured('a'))[1]).toEqual({
      kind: 'response',
      meta: {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        durationMs: 420,
        toHeaders: true,
      },
      body: { kind: 'note', note: 'not-captured' },
    })
  })

  it('notes each evicted body and keeps the rest', () => {
    const [request, response] = callSections(evicted('a'))
    expect(request).toEqual({
      kind: 'request',
      meta: REQUEST_META,
      body: { kind: 'note', note: 'evicted-request' },
    })
    expect(response).toEqual({
      kind: 'response',
      meta: { status: 200, headers: RESPONSE_HEADERS, durationMs: 1_840, toHeaders: false },
      body: { kind: 'note', note: 'evicted-response' },
    })
  })

  it('notes only the bodies the strip took', () => {
    const held = {
      ...REQUEST,
      requestBody: undefined,
      state: 'completed',
      endedAt: 2_840,
      durationMs: 1_840,
      status: 200,
      responseHeaders: RESPONSE_HEADERS,
      bodiesEvicted: true,
    } as const
    const sent: HttpCall = { ...held, id: 'a', evictedBodies: TOOK_REQUEST }
    expect(bodies(sent)).toEqual([{ kind: 'note', note: 'evicted-request' }, { kind: 'none' }])
    const received: HttpCall = { ...held, id: 'b', evictedBodies: TOOK_RESPONSE }
    expect(bodies(received)).toEqual([{ kind: 'none' }, { kind: 'note', note: 'evicted-response' }])
  })

  it('gives each slot its own note when both marks are set', () => {
    expect(bodies(notCaptured('a', { evictedToo: true }))).toEqual([
      { kind: 'note', note: 'evicted-request' },
      { kind: 'note', note: 'not-captured' },
    ])
  })

  it('gives a call failed in transport its error and kind, and no response', () => {
    expect(callSections(failed('a'))[1]).toEqual({
      kind: 'error',
      meta: { error: 'fetch failed', errorName: 'TypeError' },
      body: { kind: 'none' },
    })
  })

  it('shows no response body on a failed call that holds no response, evicted or not', () => {
    const stripped: HttpCall = {
      ...REQUEST,
      id: 'a',
      state: 'failed',
      endedAt: 9_420,
      durationMs: 8_420,
      error: 'fetch failed',
      requestBody: undefined,
      bodiesEvicted: true,
      evictedBodies: TOOK_REQUEST,
    }
    expect(bodies(stripped)).toEqual([{ kind: 'note', note: 'evicted-request' }, { kind: 'none' }])
  })

  it('gives a failed call that holds a response its status, headers and body', () => {
    expect(
      callSections(failed('a', { status: 400, responseBody: '{"error":"invalid"}' }))[1],
    ).toEqual({
      kind: 'error',
      meta: {
        error: 'fetch failed',
        errorName: 'TypeError',
        status: 400,
        headers: RESPONSE_HEADERS,
      },
      body: { kind: 'json', data: { error: 'invalid' } },
    })
  })

  it('reads the body of a failed call that holds a response by the same rules', () => {
    const held = {
      ...REQUEST,
      state: 'failed',
      endedAt: 9_420,
      durationMs: 8_420,
      error: 'fetch failed',
      status: 400,
      responseHeaders: RESPONSE_HEADERS,
    } as const
    const marks = { requestBody: undefined, bodiesEvicted: true } as const
    const answered: HttpCall = { ...held, ...marks, id: 'a', evictedBodies: TOOK_RESPONSE }
    expect(bodies(answered)[1]).toEqual({ kind: 'note', note: 'evicted-response' })
    const unread: HttpCall = { ...held, ...marks, id: 'b', evictedBodies: TOOK_REQUEST }
    expect(bodies(unread)[1]).toEqual({ kind: 'none' })
    const uncaptured: HttpCall = { ...held, id: 'c', streamed: true, bodyCaptured: false }
    expect(bodies(uncaptured)[1]).toEqual({ kind: 'note', note: 'not-captured' })
    // The sink never records a response body here; not-captured wins even over such a record.
    const claimed: HttpCall = { ...uncaptured, ...marks, evictedBodies: TOOK_RESPONSE }
    expect(bodies(claimed)[1]).toEqual({ kind: 'note', note: 'not-captured' })
  })

  it('omits the error kind when the thrown value had none', () => {
    const plain: HttpCall = {
      ...REQUEST,
      id: 'a',
      state: 'failed',
      endedAt: 9_420,
      durationMs: 8_420,
      error: 'boom',
    }
    // Strict: toEqual would pass a key holding undefined.
    expect(callSections(plain)[1]).toStrictEqual({
      kind: 'error',
      meta: { error: 'boom' },
      body: { kind: 'none' },
    })
  })

  it('parses a body once per row object, and afresh for the row that replaces it', () => {
    const parse = vi.spyOn(JSON, 'parse')
    try {
      const row = completed('a', 200)
      const first = callSections(row)
      const parsed = parse.mock.calls.length
      expect(callSections(row)).toBe(first)
      expect(parse.mock.calls.length).toBe(parsed)
      expect(callSections(completed('a', 503))).not.toBe(first)
    } finally {
      parse.mockRestore()
    }
  })
})

describe('callSections on a row the sink stripped', () => {
  const bodies = (call: HttpCall) =>
    callSections(call).map((section) => ('body' in section ? section.body : null))

  beforeEach(() => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    clearBuffers()
  })

  afterEach(() => {
    setHttpBodyByteCeiling(HTTP_BODIES_BYTE_CEILING_DESKTOP)
    clearBuffers()
    __resetDiagnosticsGate()
  })

  // Both answers leave the response slot with nothing for a strip to take.
  it.each<[string, HttpCall['state'], () => Response]>([
    [
      'a refused event stream whose body could not be read',
      'failed',
      () => {
        const broken = new ReadableStream({
          start: (controller) => controller.error(new TypeError('network error')),
        })
        return new Response(broken, {
          status: 429,
          headers: { 'content-type': 'text/event-stream' },
        })
      },
    ],
    ['a 502 with an empty body', 'completed', () => new Response('', { status: 502 })],
  ])('claims no evicted response body for %s', async (_label, state, answer) => {
    const send = createFetchWithCapture({ source: 'unit-test', fetchImpl: async () => answer() })
    await send(MESSAGES_URL, { method: 'POST', body: JSON.stringify(REQUEST_JSON) })
    const read = () => bodies(getDiagnosticsSnapshot().httpCalls[0])

    expect(getDiagnosticsSnapshot().httpCalls[0].state).toBe(state)
    expect(read()).toEqual([{ kind: 'json', data: REQUEST_JSON }, { kind: 'none' }])

    setHttpBodyByteCeiling(1)

    expect(read()).toEqual([{ kind: 'note', note: 'evicted-request' }, { kind: 'none' }])
  })

  it('gives each slot its own note when both marks are set', () => {
    const id = httpCallSink.beginCall({
      method: 'POST',
      url: MESSAGES_URL,
      requestHeaders: {},
      requestBody: JSON.stringify(REQUEST_JSON),
    })
    httpCallSink.completeCall(id, {
      status: 200,
      responseHeaders: {},
      streamed: true,
      bodyCaptured: false,
    })
    setHttpBodyByteCeiling(1)

    const row = getDiagnosticsSnapshot().httpCalls.find((call) => call.id === id)
    expect(row?.bodiesEvicted).toBe(true)
    expect(row === undefined ? null : bodies(row)).toEqual([
      { kind: 'note', note: 'evicted-request' },
      { kind: 'note', note: 'not-captured' },
    ])
  })
})

describe('the empty states', () => {
  it('names a focus row the search alone hides', () => {
    const calls = [completed('a', 200), completed('b', 404)]
    expect(focusHiddenBySearch(calls, slot({ focusId: 'b', search: 'nowhere' }))).toBe(calls[1])
    expect(focusHiddenBySearch(calls, slot({ focusId: 'b', search: 'messages' }))).toBeUndefined()
    expect(focusHiddenBySearch(calls, slot({ focusId: 'gone', search: 'nowhere' }))).toBeUndefined()
    expect(focusHiddenBySearch(calls, slot({ focusId: null, search: 'nowhere' }))).toBeUndefined()
    expect(focusHiddenBySearch(calls, slot({ focusId: 'b', search: '' }))).toBeUndefined()
    expect(focusHiddenBySearch(calls, slot({ focusId: 'b', search: '  ' }))).toBeUndefined()
    expect(focusHiddenBySearch(calls, slot({ focusId: 'b', search: ' messages ' }))).toBeUndefined()
    // Another filter hiding the row is not the search's doing.
    expect(
      focusHiddenBySearch(calls, slot({ focusId: 'b', search: 'messages', buckets: ['2xx'] })),
    ).toBeUndefined()
  })

  it('lets a focus row that matches through, whatever other rows the search hides', () => {
    const other = completed('a', 200, { url: 'https://api.anthropic.com/v1/models' })
    expect(
      focusHiddenBySearch(
        [other, completed('b', 200)],
        slot({ focusId: 'b', search: 'v1/messages' }),
      ),
    ).toBeUndefined()
  })

  it('picks in order: buffer empty, focus hidden, filters with a tag, filters', () => {
    const tagged = slot({ actionId: 'act_run_1' })
    const hidden = completed('b', 404)
    const searched = slot({ actionId: 'act_run_1', search: 'nowhere' })
    expect(callEmptyState({ total: 0, visible: 0, slot: tagged, hiddenFocus: undefined })).toEqual({
      kind: 'buffer-empty',
    })
    expect(callEmptyState({ total: 0, visible: 0, slot: slot(), hiddenFocus: hidden })).toEqual({
      kind: 'buffer-empty',
    })
    for (const visible of [2, 0]) {
      expect(callEmptyState({ total: 3, visible, slot: searched, hiddenFocus: hidden })).toEqual({
        kind: 'focus-hidden',
        search: 'nowhere',
        focus: hidden,
      })
    }
    expect(callEmptyState({ total: 3, visible: 0, slot: tagged, hiddenFocus: undefined })).toEqual({
      kind: 'filters-with-tag',
      actionId: 'act_run_1',
      othersAtDefault: true,
    })
    expect(
      callEmptyState({ total: 3, visible: 0, slot: searched, hiddenFocus: undefined }),
    ).toEqual({
      kind: 'filters-with-tag',
      actionId: 'act_run_1',
      othersAtDefault: false,
    })
    expect(callEmptyState({ total: 3, visible: 0, slot: slot(), hiddenFocus: undefined })).toEqual({
      kind: 'filters',
    })
    expect(
      callEmptyState({ total: 3, visible: 1, slot: tagged, hiddenFocus: undefined }),
    ).toBeNull()
  })

  it('clears search, State, Source and Status, keeping or dropping the tag', () => {
    const busy = slot({
      search: 'x',
      states: ['failed'],
      hiddenSources: ['provider:openai'],
      buckets: ['5xx'],
      actionId: 'act_run_1',
      expandedId: 'b',
      focusId: 'b',
    })
    expect(clearCallFilters(busy, true)).toEqual({
      ...CALL_LOG_SLOT_DEFAULTS,
      actionId: 'act_run_1',
      expandedId: 'b',
      focusId: 'b',
    })
    expect(clearCallFilters(busy, false)).toEqual({
      ...CALL_LOG_SLOT_DEFAULTS,
      expandedId: 'b',
      focusId: 'b',
    })
  })

  it('knows when every filter but the tag is at its default', () => {
    expect(callFiltersAtDefault(slot({ actionId: 'act_run_1' }))).toBe(true)
    expect(callFiltersAtDefault(slot({ search: 'x' }))).toBe(false)
    // Spaces alone filter nothing.
    expect(callFiltersAtDefault(slot({ search: '  ' }))).toBe(true)
    expect(callFiltersAtDefault(slot({ states: ['completed', 'failed'] }))).toBe(false)
    expect(callFiltersAtDefault(slot({ hiddenSources: ['provider:openai'] }))).toBe(false)
    expect(callFiltersAtDefault(slot({ buckets: ['2xx', '3xx', '4xx', '5xx'] }))).toBe(false)
    // The same selection toggled back on in another order is still the default.
    expect(
      callFiltersAtDefault(slot({ states: [...CALL_LOG_SLOT_DEFAULTS.states].reverse() })),
    ).toBe(true)
    expect(
      callFiltersAtDefault(slot({ buckets: [...CALL_LOG_SLOT_DEFAULTS.buckets].reverse() })),
    ).toBe(true)
  })
})
