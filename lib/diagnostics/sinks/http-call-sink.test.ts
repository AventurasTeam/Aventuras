import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { httpCallSink } from './http-call-sink'
import { __resetHttpCallKnownSecrets, registerProviderSecrets } from './http-redaction'
import { __resetDiagnosticsGate, configureDiagnosticsGate } from '../core/gate'
import { diagnosticsStore } from '../core/store'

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

  it('caps at 200 and evicts oldest completed rows while preserving in-flight rows', () => {
    const firstInFlightId = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/first-in-flight',
      requestHeaders: {},
    })

    for (let i = 0; i < 199; i += 1) {
      const id = httpCallSink.beginCall({
        method: 'GET',
        url: `https://api.example.test/completed-${i}`,
        requestHeaders: {},
      })
      httpCallSink.completeCall(id, { status: 200, responseHeaders: {} })
    }

    expect(diagnosticsStore.getState().httpCalls).toHaveLength(200)

    const overflowId = httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.test/overflow',
      requestHeaders: {},
    })

    const rows = diagnosticsStore.getState().httpCalls
    expect(rows).toHaveLength(200)
    expect(rows.some((row) => row.id === firstInFlightId)).toBe(true)
    expect(rows.some((row) => row.url === 'https://api.example.test/completed-0')).toBe(false)
    expect(rows.some((row) => row.id === overflowId)).toBe(true)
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
