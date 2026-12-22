import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { httpCallSink } from './http-call-sink'
import { __resetHttpCallKnownSecrets, registerProviderSecrets } from './http-redaction'
import { turnCaptureSink } from './turn-capture-sink'
import { __resetDiagnosticsGate, configureDiagnosticsGate } from '../core/gate'
import { diagnosticsStore, getDiagnosticsSnapshot } from '../core/store'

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
    const id = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/v1/models',
      requestHeaders: {},
    })

    httpCallSink.failCall(id, new TypeError('network down'))

    expect(diagnosticsStore.getState().httpCalls[0]).toMatchObject({
      state: 'failed',
      error: 'network down',
      errorName: 'TypeError',
    })
  })

  it('stores an Error named TimeoutError under that name', () => {
    const id = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/v1/models',
      requestHeaders: {},
    })

    httpCallSink.failCall(
      id,
      Object.assign(new Error('bounded-signal-expired'), { name: 'TimeoutError' }),
    )

    expect(diagnosticsStore.getState().httpCalls[0]).toMatchObject({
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

    for (const error of thrown) {
      const id = httpCallSink.beginCall({
        method: 'GET',
        url: 'https://api.example.test/v1/models',
        requestHeaders: {},
      })
      httpCallSink.failCall(id, error)
    }

    const rows = diagnosticsStore.getState().httpCalls
    expect(rows.map((row) => row.state)).toEqual(['failed', 'failed', 'failed'])
    expect(rows.map((row) => 'errorName' in row)).toEqual([false, false, false])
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

  it('skips redaction and body snapshot work while diagnostics are disabled', () => {
    configureDiagnosticsGate({ isEnabled: () => false, isDebugEnabled: () => false })
    const throwingRequestBody = {
      toJSON() {
        throw new Error('snapshot should not run')
      },
    }

    let id = ''
    expect(() => {
      id = httpCallSink.beginCall({
        method: 'GET',
        url: 'http://%',
        requestHeaders: {},
        requestBody: throwingRequestBody,
      })
    }).not.toThrow()

    expect(() =>
      httpCallSink.completeCall(id, {
        status: 200,
        responseHeaders: {},
      }),
    ).not.toThrow()
    expect(diagnosticsStore.getState().httpCalls).toEqual([])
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

  describe('the 500-row cap', () => {
    const bufferFullLogs = () =>
      diagnosticsStore
        .getState()
        .logEntries.filter((entry) => entry.kind === 'provider.http_call_buffer_full')
        .map((entry) => entry.fields)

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
      const runCalls: string[] = []
      for (let run = 0; run < 100; run += 1) {
        liveCapture(`act-${run}`)
        for (let call = 0; call < 5; call += 1) {
          runCalls.push(completed(`run-${run}-${call}`, { actionId: `act-${run}` }))
        }
        turnCaptureSink.endTurn(`act-${run}`, 'completed')
      }
      expect(ids()).toEqual(runCalls)

      const fresh = begin('fresh')

      expect(ids()).toEqual([...runCalls.slice(1), fresh])
    })

    it('keeps every call a live close makes one at a time once ended captures hold every row', () => {
      for (let run = 0; run < 100; run += 1) {
        liveCapture(`act-${run}`)
        for (let call = 0; call < 5; call += 1) {
          completed(`run-${run}-${call}`, { actionId: `act-${run}` })
        }
        turnCaptureSink.endTurn(`act-${run}`, 'completed')
      }
      turnCaptureSink.beginTurn({ actionId: 'act-close', kind: 'chapter-close', branchId: 'b1' })

      const closeCalls: string[] = []
      for (let call = 0; call < 30; call += 1) {
        closeCalls.push(completed(`close-${call}`, { actionId: 'act-close' }))
      }

      expect(ids()).toHaveLength(500)
      expect(ids().slice(-30)).toEqual(closeCalls)
    })

    it('evicts a live capture oldest call first, a failed one too, once its calls hold every row', () => {
      liveCapture('act-close')
      const failed = begin('close-failed', { actionId: 'act-close' })
      httpCallSink.failCall(failed, new Error('request failed'))
      const closeCalls = [failed]
      for (let call = 1; call < 501; call += 1) {
        closeCalls.push(completed(`close-${call}`, { actionId: 'act-close' }))
      }

      expect(ids()).toEqual(closeCalls.slice(1))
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
})
