import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  bodyByteCeiling,
  estimateBodyBytes,
  HTTP_BODIES_BYTE_CEILING_DESKTOP,
  setHttpBodyByteCeiling,
} from './http-body-bytes'
import { httpCallSink } from './http-call-sink'
import { __resetHttpCallKnownSecrets, registerProviderSecrets } from './http-redaction'
import { turnCaptureSink } from './turn-capture-sink'
import { __resetDiagnosticsGate, configureDiagnosticsGate } from '../core/gate'
import { clearBuffers, diagnosticsStore, getDiagnosticsSnapshot } from '../core/store'
import type { HttpCall } from '../types'

type CallExtra = { actionId?: string; requestBody?: unknown }

function begin(name: string, extra: CallExtra = {}): string {
  return httpCallSink.beginCall({
    method: 'POST',
    url: `https://api.example.test/${name}`,
    requestHeaders: {},
    ...extra,
  })
}

function completed(name: string, extra: CallExtra = {}): string {
  const id = begin(name, extra)
  httpCallSink.completeCall(id, { status: 200, responseHeaders: {} })
  return id
}

function liveCapture(actionId: string): void {
  turnCaptureSink.beginTurn({ actionId, kind: 'per-turn', branchId: 'b1' })
}

function endedCapture(actionId: string): void {
  liveCapture(actionId)
  turnCaptureSink.endTurn(actionId, 'completed')
}

function ids(): string[] {
  return diagnosticsStore.getState().httpCalls.map((row) => row.id)
}

function rowOf(id: string): HttpCall {
  const row = diagnosticsStore.getState().httpCalls.find((candidate) => candidate.id === id)
  if (row === undefined) throw new Error(`no stored call ${id}`)
  return row
}

function stripped(id: string): boolean {
  return rowOf(id).bodiesEvicted === true
}

// A string body of `bytes` UTF-16 bytes, as the estimate counts it.
function body(bytes: number): string {
  return 'x'.repeat(bytes / 2)
}

describe('httpCallSink', () => {
  beforeEach(() => {
    diagnosticsStore.getState().__reset()
    __resetDiagnosticsGate()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    __resetHttpCallKnownSecrets()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    __resetHttpCallKnownSecrets()
  })

  it('does beginCall/completeCall roundtrip with stable id and duration', () => {
    vi.setSystemTime(new Date('2026-01-01T12:00:00.000Z'))
    const id = httpCallSink.beginCall({
      method: 'POST',
      url: 'https://api.example.test/v1/chat',
      requestHeaders: { authorization: 'Bearer public' },
      requestBody: { hello: 'world' },
      source: 'openai',
      actionId: 'act-1',
    })

    const rowBefore = diagnosticsStore.getState().httpCalls[0]
    expect(rowBefore.id).toBe(id)
    expect(rowBefore.state).toBe('in_flight')

    vi.setSystemTime(new Date('2026-01-01T12:00:01.250Z'))
    httpCallSink.completeCall(id, {
      status: 200,
      responseHeaders: { 'content-type': 'application/json' },
      responseBody: { ok: true },
      streamed: true,
      source: 'openai',
    })

    const rowAfter = diagnosticsStore.getState().httpCalls[0]
    expect(rowAfter).not.toBe(rowBefore)
    expect(rowAfter.id).toBe(rowBefore.id)
    expect(rowAfter.state).toBe('completed')
    expect(rowAfter.durationMs).toBe(1250)
    expect(rowAfter.status).toBe(200)
    expect(rowAfter.source).toBe('openai')
    expect(rowAfter.streamed).toBe(true)
  })

  it('replaces the selected row object while keeping the same row id', () => {
    const id = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/v1/models',
      requestHeaders: {},
    })
    const selectedBefore = diagnosticsStore.getState().httpCalls.find((row) => row.id === id)
    expect(selectedBefore).toBeDefined()

    httpCallSink.completeCall(id, { status: 200, responseHeaders: {} })

    const selectedAfter = diagnosticsStore.getState().httpCalls.find((row) => row.id === id)
    expect(selectedAfter).toBeDefined()
    expect(selectedAfter).not.toBe(selectedBefore)
    expect(selectedAfter?.id).toBe(selectedBefore?.id)
  })

  it('does beginCall/failCall roundtrip with failed state and duration', () => {
    vi.setSystemTime(new Date('2026-01-01T12:00:00.000Z'))
    const id = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/v1/models',
      requestHeaders: {},
    })

    vi.setSystemTime(new Date('2026-01-01T12:00:00.300Z'))
    httpCallSink.failCall(id, new Error('request failed'))

    const row = diagnosticsStore.getState().httpCalls[0]
    expect(row.state).toBe('failed')
    expect(row.error).toBe('request failed')
    expect(row.durationMs).toBe(300)
  })

  it('stores a rejection that quotes the request URL with its key redacted', () => {
    registerProviderSecrets({ apiKey: 'AIzaFakeKey0123456789' })
    const id = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://generativelanguage.example.test/v1beta/models?key=AIzaFakeKey0123456789',
      requestHeaders: {},
    })

    httpCallSink.failCall(
      id,
      new TypeError(
        'fetch failed: https://generativelanguage.example.test/v1beta/models?key=AIzaFakeKey0123456789 (ECONNRESET)',
      ),
    )

    expect(diagnosticsStore.getState().httpCalls[0].error).toBe(
      'fetch failed: https://generativelanguage.example.test/v1beta/models?key=*** (ECONNRESET)',
    )
  })

  it('stores a null-prototype rejection as a label rather than throwing', () => {
    const id = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/v1/models',
      requestHeaders: {},
    })

    httpCallSink.failCall(id, Object.create(null))

    expect(diagnosticsStore.getState().httpCalls[0]).toMatchObject({
      state: 'failed',
      error: '[uncoercible value]',
    })
  })

  it('stores a TypeError with its name in errorName and its message in error', () => {
    const id = begin('models')

    httpCallSink.failCall(id, new TypeError('network down'))

    expect(rowOf(id)).toMatchObject({
      state: 'failed',
      error: 'network down',
      errorName: 'TypeError',
    })
  })

  it('stores an Error named TimeoutError under that name', () => {
    const id = begin('models')

    httpCallSink.failCall(
      id,
      Object.assign(new Error('bounded-signal-expired'), { name: 'TimeoutError' }),
    )

    expect(rowOf(id)).toMatchObject({
      state: 'failed',
      error: 'bounded-signal-expired',
      errorName: 'TimeoutError',
    })
  })

  it('leaves errorName out for a thrown string, a plain object with a name, and an Error whose name is not a string', () => {
    const numericName = new Error('renamed')
    Object.defineProperty(numericName, 'name', { value: 7 })
    const thrown: unknown[] = [
      'network down',
      { name: 'TypeError', message: 'network down' },
      numericName,
    ]

    for (const error of thrown) httpCallSink.failCall(begin('models'), error)

    const rows = diagnosticsStore.getState().httpCalls
    expect(rows.map((row) => row.state)).toEqual(['failed', 'failed', 'failed'])
    expect(rows.map((row) => 'errorName' in row)).toEqual([false, false, false])
  })

  it('fails the row for an Error whose message is not a string, rather than throwing', () => {
    const numericMessage = new TypeError('replaced')
    Object.defineProperty(numericMessage, 'message', { value: 7 })
    const id = begin('models')

    expect(() => httpCallSink.failCall(id, numericMessage)).not.toThrow()

    expect(rowOf(id)).toMatchObject({
      state: 'failed',
      error: 'TypeError: 7',
      errorName: 'TypeError',
    })
  })

  it('leaves a call that already failed as it is when it completes', () => {
    const id = begin('failed')
    httpCallSink.failCall(id, new Error('connection reset'))
    const failed = rowOf(id)

    httpCallSink.completeCall(id, { status: 200, responseHeaders: {} })

    expect(rowOf(id)).toBe(failed)
  })

  // Gated by pnpm typecheck, not by the run: each line must stay a type error.
  it('refuses a call whose fields contradict its state', () => {
    const request = { id: 'c1', startedAt: 1, method: 'POST', url: 'x', requestHeaders: {} }
    const end = { endedAt: 2, durationMs: 1 }
    const response = { status: 200, responseHeaders: {} }
    const legal: HttpCall[] = [
      { ...request, state: 'in_flight', requestBody: 'x' },
      { ...request, ...end, ...response, state: 'completed' },
      { ...request, ...end, ...response, state: 'completed', streamed: true, bodyCaptured: false },
      { ...request, ...end, state: 'failed', error: 'reset' },
      { ...request, ...end, ...response, state: 'failed', error: 'reset', responseBody: 'x' },
      {
        ...request,
        ...end,
        ...response,
        state: 'completed',
        bodiesEvicted: true,
        evictedBodies: { response: true },
      },
      {
        ...request,
        ...end,
        state: 'failed',
        error: 'reset',
        bodiesEvicted: true,
        evictedBodies: { request: true },
      },
    ]
    const refused: HttpCall[] = [
      // @ts-expect-error an in-flight call hasn't ended
      { ...request, ...end, state: 'in_flight' },
      // @ts-expect-error an in-flight call has no answer
      { ...request, ...response, state: 'in_flight' },
      // @ts-expect-error an in-flight call has no error
      { ...request, state: 'in_flight', error: 'reset' },
      // @ts-expect-error an in-flight call's bodies are never stripped
      { ...request, state: 'in_flight', bodiesEvicted: true, evictedBodies: { request: true } },
      // @ts-expect-error a completed call has its end
      { ...request, ...response, state: 'completed' },
      // @ts-expect-error a completed call has its answer
      { ...request, ...end, state: 'completed' },
      // @ts-expect-error a completed call has no error
      { ...request, ...end, ...response, state: 'completed', error: 'reset' },
      // @ts-expect-error a failed call says why
      { ...request, ...end, state: 'failed' },
      // @ts-expect-error a failed call has its end
      { ...request, state: 'failed', error: 'reset' },
      // @ts-expect-error a status comes with its headers
      { ...request, ...end, state: 'failed', error: 'reset', status: 500 },
      // @ts-expect-error only a streamed body goes uncaptured
      { ...request, ...end, ...response, state: 'completed', bodyCaptured: false },
      // @ts-expect-error a strip says what it took
      { ...request, ...end, ...response, state: 'completed', bodiesEvicted: true },
      // @ts-expect-error only a stripped row names bodies
      { ...request, ...end, ...response, state: 'completed', evictedBodies: { request: true } },
    ]
    const marked = { ...request, ...end, ...response, state: 'completed' } as const
    // @ts-expect-error a strip takes at least one body
    refused.push({ ...marked, bodiesEvicted: true, evictedBodies: {} })
    const stripped = { ...marked, bodiesEvicted: true, evictedBodies: { request: true } } as const
    legal.push({ ...stripped, requestBody: undefined, responseBody: undefined })
    // @ts-expect-error a stripped row holds no request body
    refused.push({ ...stripped, requestBody: 'x' })
    // @ts-expect-error nor a response body
    refused.push({ ...stripped, responseBody: 'x' })
    const streamed = { ...request, ...end, ...response, streamed: true } as const
    // @ts-expect-error an uncaptured body isn't stored
    refused.push({ ...streamed, state: 'completed', bodyCaptured: false, responseBody: 'x' })
    // @ts-expect-error only a streamed body goes uncaptured
    httpCallSink.completeCall('c1', { ...response, bodyCaptured: false })
    // @ts-expect-error a call completes with a status
    httpCallSink.completeCall('c1', { responseHeaders: {} })

    expect(legal).toHaveLength(8)
    expect(refused).toHaveLength(17)
  })

  it('is a no-op while diagnostics are disabled', () => {
    configureDiagnosticsGate({ isEnabled: () => false, isDebugEnabled: () => false })
    const id = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/v1/models',
      requestHeaders: {},
    })

    httpCallSink.completeCall(id, {
      status: 200,
      responseHeaders: {},
    })

    expect(diagnosticsStore.getState().httpCalls).toEqual([])
  })

  it('reads a request body only while diagnostics are enabled', () => {
    const toJSON = vi.fn(() => ({ role: 'user' }))
    configureDiagnosticsGate({ isEnabled: () => false, isDebugEnabled: () => false })
    begin('gate-off', { requestBody: { toJSON } })
    expect(toJSON).not.toHaveBeenCalled()

    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    const id = begin('gate-on', { requestBody: { toJSON } })
    expect(toJSON).toHaveBeenCalled()
    expect(rowOf(id).requestBody).toEqual({ role: 'user' })
  })

  it('redacts headers and URL before writing while preserving set-cookie in response', () => {
    registerProviderSecrets({ apiKey: 'sk-secret' })
    registerProviderSecrets({ apiKey: '123' })
    const id = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/v1/models?api_key=sk-secret&trace=req-123-abc',
      requestHeaders: {
        authorization: 'Bearer sk-secret',
        'x-short-key': 'req-123-abc',
      },
    })

    httpCallSink.completeCall(id, {
      status: 200,
      responseHeaders: {
        'x-token': 'sk-secret',
        'set-cookie': 'sk-secret',
      },
    })

    const row = diagnosticsStore.getState().httpCalls[0]
    expect(row.url).toBe('https://api.example.test/v1/models?api_key=***&trace=req-123-abc')
    expect(row.requestHeaders).toEqual({
      authorization: '***',
      'x-short-key': 'req-123-abc',
    })
    expect(row.responseHeaders).toEqual({
      'x-token': '***',
      'set-cookie': 'sk-secret',
    })
  })

  it('records a registered custom header as ***, whatever its value, and the value elsewhere as sent', () => {
    registerProviderSecrets({ apiKey: 'sk-secret', customHeaders: { 'X-Proxy-Auth': 'on' } })
    httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/v1/models',
      requestHeaders: {
        authorization: 'Bearer sk-secret',
        'x-proxy-auth': 'on',
        'x-feature': 'on',
      },
    })

    expect(diagnosticsStore.getState().httpCalls[0].requestHeaders).toEqual({
      authorization: '***',
      'x-proxy-auth': '***',
      'x-feature': 'on',
    })
  })

  it('records a registered custom header a response echoes as ***, whatever its value', () => {
    registerProviderSecrets({ apiKey: 'sk-secret', customHeaders: { 'X-Proxy-Auth': 'on' } })
    const id = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/v1/models',
      requestHeaders: {},
    })

    httpCallSink.completeCall(id, {
      status: 200,
      responseHeaders: { 'x-proxy-auth': 'on', 'x-feature': 'on' },
    })

    expect(diagnosticsStore.getState().httpCalls[0].responseHeaders).toEqual({
      'x-proxy-auth': '***',
      'x-feature': 'on',
    })
  })

  describe("a response body that quotes the provider's key", () => {
    const KEY = 'sk-made-up-4f9a2c7e1b'
    const QUOTED = `{"error":{"message":"Incorrect API key provided: ${KEY}."}}`
    const HIDDEN = '{"error":{"message":"Incorrect API key provided: ***."}}'

    beforeEach(() => registerProviderSecrets({ apiKey: KEY }))

    function storedBody(status: number, responseBody: unknown): unknown {
      const id = begin('chat')
      httpCallSink.completeCall(id, { status, responseHeaders: {}, responseBody })
      return rowOf(id).responseBody
    }

    it.each([400, 401, 503])('hides the key in a %i', (status) => {
      expect(storedBody(status, QUOTED)).toBe(HIDDEN)
    })

    it.each([200, 399])('stores a %i as it came', (status) => {
      expect(storedBody(status, QUOTED)).toBe(QUOTED)
    })

    it('stores a refusal without the key as it came', () => {
      const refusal =
        '{"error":{"message":"No model at https://api.example.test/v1/models?after=%7Bx%7D&n=2#top"}}\r\n '
      expect(storedBody(404, refusal)).toBe(refusal)
    })

    it("stores a refusal's body that isn't text as it came", () => {
      const parsed = { error: { message: `Incorrect API key provided: ${KEY}.` } }
      expect(storedBody(401, parsed)).toEqual(parsed)
    })

    // The warning is logged from inside the row's own store write.
    it('keeps both the row and the warning when a URL in a refusal fails to parse', () => {
      expect(storedBody(400, `bad base http://gateway.example.test:99999/v1?key=${KEY}`)).toBe(
        'bad base http://gateway.example.test:99999/v1?key=***',
      )

      const { httpCalls, logEntries } = diagnosticsStore.getState()
      expect(httpCalls.map((row) => row.state)).toEqual(['completed'])
      expect(logEntries.map((entry) => entry.kind)).toEqual(['provider.url_redaction_failed'])
    })

    it('counts the stored text toward the byte ceiling, not the text received', () => {
      setHttpBodyByteCeiling(estimateBodyBytes(HIDDEN) + 400)
      try {
        const older = completed('older', { requestBody: body(400) })

        storedBody(401, QUOTED)

        expect(stripped(older)).toBe(false)
      } finally {
        setHttpBodyByteCeiling(HTTP_BODIES_BYTE_CEILING_DESKTOP)
      }
    })
  })

  describe('the 500-row cap', () => {
    const bufferFullLogs = () =>
      diagnosticsStore
        .getState()
        .logEntries.filter((entry) => entry.kind === 'provider.http_call_buffer_full')
        .map((entry) => entry.fields)

    /** Fills the buffer with 100 ended captures of five calls each; the calls' ids. */
    function fillWithEndedRuns(): string[] {
      const calls: string[] = []
      for (let run = 0; run < 100; run += 1) {
        liveCapture(`act-${run}`)
        for (let call = 0; call < 5; call += 1) {
          calls.push(completed(`run-${run}-${call}`, { actionId: `act-${run}` }))
        }
        turnCaptureSink.endTurn(`act-${run}`, 'completed')
      }
      return calls
    }

    it('evicts tier 1 oldest first, then tier 2, then tier 3, never an in-flight row, and drops a call when every row is in flight', () => {
      endedCapture('act-ended')
      liveCapture('act-live')
      const tier2 = completed('tier-2', { actionId: 'act-ended' })
      const tier3 = completed('tier-3', { actionId: 'act-live' })
      const unattributed = completed('tier-1-unattributed')
      const noCapture = completed('tier-1-no-capture', { actionId: 'act-gone' })
      const inFlight = Array.from({ length: 496 }, (_, i) => begin(`in-flight-${i}`))
      const evictable = () =>
        ids().filter((id) => [tier2, tier3, unattributed, noCapture].includes(id))
      expect(ids()).toHaveLength(500)

      const overflow = [begin('overflow-1')]
      expect(evictable()).toEqual([tier2, tier3, noCapture])
      overflow.push(begin('overflow-2'))
      expect(evictable()).toEqual([tier2, tier3])
      overflow.push(begin('overflow-3'))
      expect(evictable()).toEqual([tier3])
      overflow.push(begin('overflow-4'))
      expect(evictable()).toEqual([])
      expect(bufferFullLogs()).toEqual([])

      const dropped = begin('overflow-5')

      expect(ids()).toHaveLength(500)
      expect(ids()).not.toContain(dropped)
      expect(ids()).toEqual([...inFlight, ...overflow])
      expect(bufferFullLogs()).toEqual([{ cap: 500 }])
    })

    it('records a new call when the calls of 100 ended captures hold every row', () => {
      const runCalls = fillWithEndedRuns()
      expect(ids()).toEqual(runCalls)

      const fresh = begin('fresh')

      expect(ids()).toEqual([...runCalls.slice(1), fresh])
    })

    it('keeps every call a live close makes one at a time once ended captures hold every row', () => {
      fillWithEndedRuns()
      turnCaptureSink.beginTurn({ actionId: 'act-close', kind: 'chapter-close', branchId: 'b1' })

      const closeCalls: string[] = []
      for (let call = 0; call < 30; call += 1) {
        closeCalls.push(completed(`close-${call}`, { actionId: 'act-close' }))
      }

      expect(ids()).toHaveLength(500)
      expect(ids().slice(-30)).toEqual(closeCalls)
    })

    it('evicts a live capture oldest call first, a failed one too, once its calls hold every row, and marks it', () => {
      liveCapture('act-close')
      vi.setSystemTime(1_000)
      const failed = begin('close-failed', { actionId: 'act-close' })
      httpCallSink.failCall(failed, new Error('request failed'))
      vi.setSystemTime(2_000)
      const closeCalls = [failed]
      for (let call = 1; call < 501; call += 1) {
        closeCalls.push(completed(`close-${call}`, { actionId: 'act-close' }))
      }

      expect(ids()).toEqual(closeCalls.slice(1))
      expect(getDiagnosticsSnapshot().lastEvictedTurnCallAt).toBe(1_000)
    })

    it('raises lastEvictedTurnCallAt to an attributed victim start, never lowers it, and leaves it for an unattributed victim', () => {
      const mark = () => getDiagnosticsSnapshot().lastEvictedTurnCallAt
      endedCapture('act-ended')
      vi.setSystemTime(1_000)
      const early = completed('tier-2-early', { actionId: 'act-ended' })
      vi.setSystemTime(2_000)
      const unattributed = completed('tier-1-unattributed')
      vi.setSystemTime(3_000)
      const noCapture = completed('tier-1-no-capture', { actionId: 'act-gone' })
      vi.setSystemTime(3_500)
      completed('tier-2-late', { actionId: 'act-ended' })
      vi.setSystemTime(4_000)
      for (let i = 0; i < 496; i += 1) begin(`in-flight-${i}`)
      expect(mark()).toBeNull()

      begin('overflow-1')
      expect(ids()).not.toContain(unattributed)
      expect(mark()).toBeNull()

      begin('overflow-2')
      expect(ids()).not.toContain(noCapture)
      expect(mark()).toBe(3_000)

      begin('overflow-3')
      expect(ids()).not.toContain(early)
      expect(mark()).toBe(3_000)

      begin('overflow-4')
      expect(mark()).toBe(3_500)
    })
  })

  describe('the retained-body byte ceiling', () => {
    const throwing = (): never => {
      throw new Error('no JSON')
    }

    afterEach(() => {
      setHttpBodyByteCeiling(HTTP_BODIES_BYTE_CEILING_DESKTOP)
    })

    it('defaults to the desktop ceiling', () => {
      expect(bodyByteCeiling()).toBe(HTTP_BODIES_BYTE_CEILING_DESKTOP)
    })

    it('strips the oldest eligible bodies first, until the total fits', () => {
      setHttpBodyByteCeiling(1_000)
      const first = completed('first', { requestBody: body(400) })
      const second = completed('second', { requestBody: body(400) })
      const third = completed('third', { requestBody: body(400) })
      expect([first, second, third].map(stripped)).toEqual([true, false, false])
      expect(rowOf(first).requestBody).toBeUndefined()

      const fourth = begin('fourth', { requestBody: body(800) })

      expect([first, second, third, fourth].map(stripped)).toEqual([true, true, true, false])
      expect(rowOf(fourth).requestBody).toBe(body(800))
    })

    it('strips nothing at exactly the ceiling, and stops once the total is back at it', () => {
      setHttpBodyByteCeiling(1_000)
      const first = completed('first', { requestBody: body(400) })
      const second = completed('second', { requestBody: body(600) })
      expect([first, second].map(stripped)).toEqual([false, false])

      begin('third', { requestBody: body(400) })

      expect([first, second].map(stripped)).toEqual([true, false])
    })

    it('strips in tier order: a row with no resident capture before an older live run row', () => {
      setHttpBodyByteCeiling(1_000)
      liveCapture('act-live')
      const live = completed('live', { actionId: 'act-live', requestBody: body(400) })
      const unattributed = completed('unattributed', { requestBody: body(400) })

      begin('next', { requestBody: body(400) })

      expect(stripped(unattributed)).toBe(true)
      expect(stripped(live)).toBe(false)
      expect(rowOf(live).requestBody).toBe(body(400))
    })

    it('keeps every field of a stripped row but its two bodies', () => {
      setHttpBodyByteCeiling(1_000)
      endedCapture('act-ended')
      vi.setSystemTime(1_000)
      const id = httpCallSink.beginCall({
        method: 'POST',
        url: 'https://api.example.test/v1/chat',
        requestHeaders: { 'x-trace': 'trace-1' },
        requestBody: body(300),
        source: 'provider:p1',
        actionId: 'act-ended',
      })
      vi.setSystemTime(1_250)
      httpCallSink.completeCall(id, {
        status: 429,
        responseHeaders: { 'retry-after': '3' },
        responseBody: body(300),
        streamed: false,
      })
      const before = rowOf(id)

      begin('next', { requestBody: body(500) })

      expect(rowOf(id)).toStrictEqual({
        ...before,
        requestBody: undefined,
        responseBody: undefined,
        bodiesEvicted: true,
        evictedBodies: { request: true, response: true },
      })
    })

    it('strips an older row at once when a completion crosses the ceiling', () => {
      setHttpBodyByteCeiling(1_000)
      const older = completed('older', { requestBody: body(600) })
      const answered = begin('answered', { requestBody: body(200) })
      expect(stripped(older)).toBe(false)

      httpCallSink.completeCall(answered, {
        status: 200,
        responseHeaders: {},
        responseBody: body(400),
      })

      expect([older, answered].map(stripped)).toEqual([true, false])
    })

    it('strips an older row when the new call also evicts one at the row cap', () => {
      setHttpBodyByteCeiling(1_000)
      const evicted = completed('evicted')
      const older = completed('older', { requestBody: body(600) })
      for (let i = 0; i < 498; i += 1) begin(`in-flight-${i}`)

      const next = begin('next', { requestBody: body(600) })

      expect(ids()).toHaveLength(500)
      expect(ids()).not.toContain(evicted)
      expect([older, next].map(stripped)).toEqual([true, false])
    })

    it('never strips an in-flight row or the row just completed', () => {
      setHttpBodyByteCeiling(1_000)
      const inFlight = begin('in-flight', { requestBody: body(600) })
      const answered = begin('answered', { requestBody: body(200) })
      httpCallSink.completeCall(answered, {
        status: 200,
        responseHeaders: {},
        responseBody: body(400),
      })

      expect(stripped(inFlight)).toBe(false)
      expect(stripped(answered)).toBe(false)
      expect(rowOf(answered)).toMatchObject({ requestBody: body(200), responseBody: body(400) })

      begin('next', { requestBody: body(2) })

      expect(stripped(answered)).toBe(true)
      expect(rowOf(inFlight).requestBody).toBe(body(600))
    })

    it('leaves a lone row larger than the ceiling whole until a later call arrives', () => {
      setHttpBodyByteCeiling(1_000)
      const oversized = begin('oversized', { requestBody: body(2_000) })
      httpCallSink.completeCall(oversized, {
        status: 200,
        responseHeaders: {},
        responseBody: body(2_000),
      })
      expect(stripped(oversized)).toBe(false)
      expect(rowOf(oversized)).toMatchObject({
        requestBody: body(2_000),
        responseBody: body(2_000),
      })

      const next = begin('next', { requestBody: body(2_000) })

      expect(stripped(oversized)).toBe(true)
      expect(stripped(next)).toBe(false)
      expect(rowOf(next).requestBody).toBe(body(2_000))
    })

    it('strips at once when the ceiling is lowered, exempting no row', () => {
      const older = completed('older', { requestBody: body(400) })
      const newer = completed('newer', { requestBody: body(400) })
      expect([older, newer].map(stripped)).toEqual([false, false])

      setHttpBodyByteCeiling(500)
      expect([older, newer].map(stripped)).toEqual([true, false])

      setHttpBodyByteCeiling(100)
      expect([older, newer].map(stripped)).toEqual([true, true])
    })

    // One row per combination a strip can find: the two slots, and what counts as held.
    function rowsOfEveryHolding(): string[] {
      const answered = (name: string, extra: CallExtra, responseBody: unknown): string => {
        const id = begin(name, extra)
        httpCallSink.completeCall(id, { status: 200, responseHeaders: {}, responseBody })
        return id
      }
      const unanswered = begin('unanswered', { requestBody: body(40) })
      httpCallSink.failCall(unanswered, new Error('connection reset'))
      return [
        answered('both', { requestBody: body(40) }, body(40)),
        answered('empty-reply', { requestBody: body(40) }, ''),
        answered('no-reply-body', { requestBody: body(40) }, undefined),
        answered('no-request-body', {}, body(40)),
        answered('empty-request', { requestBody: '' }, { ok: true }),
        unanswered,
      ]
    }

    const HELD = [
      { request: true, response: true },
      { request: true },
      { request: true },
      { response: true },
      { response: true },
      { request: true },
    ]

    it('records which bodies each row held, when the ceiling is lowered', () => {
      const rows = rowsOfEveryHolding()

      setHttpBodyByteCeiling(1)

      expect(rows.map((id) => rowOf(id).evictedBodies)).toStrictEqual(HELD)
    })

    it('records which bodies each row held, when an arriving call forces the strip', () => {
      setHttpBodyByteCeiling(1_000)
      const rows = rowsOfEveryHolding()
      expect(rows.map(stripped)).toEqual([false, false, false, false, false, false])

      begin('next', { requestBody: body(1_000) })

      expect(rows.map((id) => rowOf(id).evictedBodies)).toStrictEqual(HELD)
    })

    it('counts only the rows held after clearBuffers()', () => {
      setHttpBodyByteCeiling(1_000)
      completed('before-clear', { requestBody: body(600) })
      clearBuffers()
      const kept = completed('after-clear', { requestBody: body(600) })

      begin('next', { requestBody: body(20) })

      expect(stripped(kept)).toBe(false)
      expect(rowOf(kept).requestBody).toBe(body(600))
    })

    it('strips an older failed row like a completed one, keeping its error', () => {
      setHttpBodyByteCeiling(1_000)
      const failed = begin('failed', { requestBody: body(600) })
      httpCallSink.failCall(failed, new Error('connection reset'))

      begin('next', { requestBody: body(600) })

      expect(rowOf(failed)).toMatchObject({
        state: 'failed',
        error: 'connection reset',
        bodiesEvicted: true,
        requestBody: undefined,
      })
    })

    it('never marks an older failed call that sent no body', () => {
      setHttpBodyByteCeiling(1_000)
      const bodiless = begin('bodiless')
      httpCallSink.failCall(bodiless, new Error('connection reset'))
      const older = completed('older', { requestBody: body(600) })

      begin('next', { requestBody: body(600) })

      expect(stripped(older)).toBe(true)
      expect(rowOf(bodiless)).not.toHaveProperty('bodiesEvicted')
    })

    it('carries a refusal estimate through its completion and its failure', () => {
      setHttpBodyByteCeiling(1_000)
      const refusal = begin('refusal', { requestBody: body(600) })
      httpCallSink.completeCall(refusal, { status: 500, responseHeaders: {}, streamed: false })
      httpCallSink.failCall(refusal, new Error('body read failed'))

      begin('next', { requestBody: body(600) })

      expect(rowOf(refusal)).toMatchObject({ state: 'failed', status: 500, bodiesEvicted: true })
    })

    it('keeps counting both bodies of a call that completed and then failed', () => {
      setHttpBodyByteCeiling(1_000)
      const answered = begin('answered', { requestBody: body(400) })
      httpCallSink.completeCall(answered, {
        status: 200,
        responseHeaders: {},
        responseBody: body(400),
      })
      httpCallSink.failCall(answered, new Error('connection reset'))
      expect(rowOf(answered)).toMatchObject({ requestBody: body(400), responseBody: body(400) })

      begin('next', { requestBody: body(400) })

      expect(stripped(answered)).toBe(true)
    })

    it('leaves lastEvictedTurnCallAt alone when it strips an attributed row', () => {
      setHttpBodyByteCeiling(1_000)
      endedCapture('act-ended')
      const attributed = completed('attributed', { actionId: 'act-ended', requestBody: body(600) })

      begin('next', { requestBody: body(600) })

      expect(stripped(attributed)).toBe(true)
      expect(getDiagnosticsSnapshot().lastEvictedTurnCallAt).toBeNull()
    })

    it('estimates any body without throwing', () => {
      const cyclic: Record<string, unknown> = { role: 'user' }
      cyclic.self = cyclic
      const bare: Record<string, unknown> = Object.create(null)
      bare.toJSON = throwing

      expect(estimateBodyBytes(undefined)).toBe(0)
      expect(estimateBodyBytes('hello')).toBe(10)
      expect(estimateBodyBytes({ a: 1 })).toBe('{"a":1}'.length * 2)
      expect(estimateBodyBytes(cyclic)).toBe('[object Object]'.length * 2)
      expect(estimateBodyBytes(10n)).toBe('10'.length * 2)
      expect(estimateBodyBytes({ toJSON: throwing })).toBe('[object Object]'.length * 2)
      expect(estimateBodyBytes(bare)).toBe(0)
    })

    it('records cyclic, BigInt and throwing-toJSON bodies without throwing', () => {
      const cyclic: Record<string, unknown> = { role: 'user' }
      cyclic.self = cyclic
      const bare: Record<string, unknown> = Object.create(null)
      bare.toJSON = throwing

      const calls = [cyclic, { toJSON: throwing }, bare].map((requestBody, i) => {
        const id = begin(`unserializable-${i}`, { requestBody })
        httpCallSink.completeCall(id, {
          status: 200,
          responseHeaders: {},
          responseBody: BigInt(i),
        })
        return id
      })

      expect(calls.map((id) => rowOf(id).state)).toEqual(['completed', 'completed', 'completed'])
      expect((rowOf(calls[0]).requestBody as Record<string, unknown>).role).toBe('user')
      expect(rowOf(calls[1]).requestBody).toBe('[uncoercible value]')
      expect(rowOf(calls[2]).requestBody).toBe('[uncoercible value]')
      expect(calls.map((id) => rowOf(id).responseBody)).toEqual([0n, 1n, 2n])
    })
  })

  it('snapshots mutable request and response bodies before storing', () => {
    const requestBody = { nested: { value: 1 } }
    const id = httpCallSink.beginCall({
      method: 'POST',
      url: 'https://api.example.test/v1/chat',
      requestHeaders: {},
      requestBody,
    })

    requestBody.nested.value = 2

    const responseBody = { usage: { tokens: 100 } }
    httpCallSink.completeCall(id, {
      status: 200,
      responseHeaders: {},
      responseBody,
    })
    responseBody.usage.tokens = 200

    const row = diagnosticsStore.getState().httpCalls.find((candidate) => candidate.id === id)
    expect(row?.requestBody).toEqual({ nested: { value: 1 } })
    expect(row?.responseBody).toEqual({ usage: { tokens: 100 } })
  })

  it('writes bodyCaptured only when completeCall is given it', () => {
    const uncaptured = begin('uncaptured', { requestBody: '{"stream":true}' })
    const captured = begin('captured', { requestBody: '{"stream":true}' })

    httpCallSink.completeCall(uncaptured, {
      status: 200,
      responseHeaders: {},
      streamed: true,
      bodyCaptured: false,
    })
    httpCallSink.completeCall(captured, {
      status: 200,
      responseHeaders: {},
      responseBody: 'data: one\n\n',
      streamed: true,
    })

    expect(rowOf(uncaptured)).toMatchObject({
      state: 'completed',
      streamed: true,
      bodyCaptured: false,
      requestBody: '{"stream":true}',
    })
    expect(rowOf(uncaptured).responseBody).toBeUndefined()
    expect(rowOf(captured)).toMatchObject({ state: 'completed', responseBody: 'data: one\n\n' })
    expect(rowOf(captured)).not.toHaveProperty('bodyCaptured')
  })

  it("hides a key in a stored URL's path, in a query value among other text and in its fragment, and keeps the host", () => {
    registerProviderSecrets({ apiKey: 'sk-in-the-path-0123456789' })
    registerProviderSecrets({ apiKey: 'ollama' })
    const urlOf = (url: string) =>
      rowOf(httpCallSink.beginCall({ method: 'GET', url, requestHeaders: {} })).url

    expect(
      urlOf(
        'https://gw.test/sk-in-the-path-0123456789/v1?auth=Bearer%20sk-in-the-path-0123456789#t=sk-in-the-path-0123456789',
      ),
    ).toBe('https://gw.test/***/v1?auth=Bearer%20***#t=***')
    expect(urlOf('http://ollama:11434/ollama/v1')).toBe('http://ollama:11434/***/v1')
  })

  it("hides a key a stored header quotes among other text, on a call's way out and back", () => {
    registerProviderSecrets({ apiKey: 'sk-quoted-0123456789' })
    const id = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://gw.test/v1',
      requestHeaders: { referer: 'https://gw.test/sk-quoted-0123456789/v1' },
    })
    httpCallSink.completeCall(id, {
      status: 401,
      responseHeaders: {
        'www-authenticate': 'Bearer error_description="key sk-quoted-0123456789"',
      },
    })

    expect(rowOf(id)).toMatchObject({
      requestHeaders: { referer: 'https://gw.test/***/v1' },
      responseHeaders: { 'www-authenticate': 'Bearer error_description="key ***"' },
    })
  })

  it('stores an unparseable URL with its registered key redacted, rather than throwing', () => {
    registerProviderSecrets({ apiKey: 'AIzaFakeKey0123456789' })
    const url =
      'http://generativelanguage.example.test:99999/v1beta/models?key=AIzaFakeKey0123456789'
    expect(() => new URL(url)).toThrow(TypeError)

    const id = httpCallSink.beginCall({ method: 'GET', url, requestHeaders: {} })

    expect(rowOf(id).url).toBe('http://generativelanguage.example.test:99999/v1beta/models?key=***')
    // Logged: a key the split by hand misses goes unredacted under the substring floor.
    expect(diagnosticsStore.getState().logEntries.map((entry) => entry.kind)).toContain(
      'provider.url_redaction_failed',
    )
  })

  it('redacts a percent-encoded key from the url and error of a call whose URL fails to parse', () => {
    registerProviderSecrets({ apiKey: 'private+token/abc=' })
    const url = 'https://example.test:99999/v1/models?key=private%2Btoken%2Fabc%3D'

    const id = httpCallSink.beginCall({ method: 'GET', url, requestHeaders: {} })
    httpCallSink.failCall(id, new TypeError(`Failed to parse URL from ${url}`))

    expect(rowOf(id).url).toBe('https://example.test:99999/v1/models?key=***')
    expect(rowOf(id).error).toBe(
      'Failed to parse URL from https://example.test:99999/v1/models?key=***',
    )
    expect(JSON.stringify(rowOf(id))).not.toContain('private%2Btoken')
  })

  it('redacts a percent-encoded key from an unparseable URL of a scheme other than http', () => {
    registerProviderSecrets({ apiKey: 'private+token/abc=' })
    const url = 'ws://example.test:99999/v1/models?key=private%2Btoken%2Fabc%3D'
    expect(() => new URL(url)).toThrow(TypeError)

    const id = httpCallSink.beginCall({ method: 'GET', url, requestHeaders: {} })

    expect(rowOf(id).url).toBe('ws://example.test:99999/v1/models?key=***')
  })

  it('redacts an encoded key in userinfo from the url and error of a refused call', () => {
    registerProviderSecrets({ apiKey: 'private+token/abc=' })
    const url = 'https://user:private%2Btoken%2Fabc%3D@example.test/v1'

    const id = httpCallSink.beginCall({ method: 'GET', url, requestHeaders: {} })
    httpCallSink.failCall(
      id,
      new TypeError(`Request cannot be constructed from a URL that includes credentials: ${url}`),
    )

    expect(rowOf(id).url).toBe('https://user:***@example.test/v1')
    expect(rowOf(id).error).toBe(
      'Request cannot be constructed from a URL that includes credentials: https://user:***@example.test/v1',
    )
    expect(JSON.stringify(rowOf(id))).not.toContain('private%2Btoken')
  })
})
