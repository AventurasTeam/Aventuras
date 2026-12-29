import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import { appResponseHeaders } from '@/electron/response-headers'
import { boundedSignal } from '@/lib/abort'

import { createFetchWithCapture } from './fetch'
import { withLaggingCopy } from '../__tests__/wire-fixtures'

const sink = vi.hoisted(() => ({
  beginCall: vi.fn(() => 'call-1'),
  completeCall: vi.fn(),
  failCall: vi.fn(),
}))

vi.mock('@/lib/diagnostics', () => ({ httpCallSink: sink }))

/** What the capture handed `failCall` for the call's one failure. */
function failure(): unknown {
  expect(sink.failCall).toHaveBeenCalledOnce()
  expect(sink.failCall.mock.calls[0]?.[0]).toBe('call-1')
  return sink.failCall.mock.calls[0]?.[1]
}

function failureError(): Error {
  const value = failure()
  if (!(value instanceof Error)) {
    throw new Error(`failCall was handed ${String(value)}, not an Error`)
  }
  return value
}

describe('createFetchWithCapture', () => {
  beforeEach(() => {
    sink.beginCall.mockClear()
    sink.completeCall.mockClear()
    sink.failCall.mockClear()
  })

  it('captures non-streaming responses without consuming returned body', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('{"ok":true}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const wrappedFetch = createFetchWithCapture({
      source: 'unit-test',
      fetchImpl,
      actionId: 'action-1',
    })

    const response = await wrappedFetch('https://example.test/v1/chat', {
      method: 'POST',
      headers: { 'x-test': '1' },
      body: 'hello',
    })

    expect(sink.beginCall).toHaveBeenCalledWith({
      method: 'POST',
      url: 'https://example.test/v1/chat',
      requestHeaders: { 'content-type': 'text/plain;charset=UTF-8', 'x-test': '1' },
      requestBody: 'hello',
      source: 'unit-test',
      actionId: 'action-1',
    })
    expect(sink.beginCall).toHaveBeenCalledOnce()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(sink.completeCall).toHaveBeenCalledWith('call-1', {
      status: 200,
      responseHeaders: { 'content-type': 'application/json' },
      responseBody: '{"ok":true}',
      streamed: false,
    })
    expect(await response.text()).toBe('{"ok":true}')
    expect(sink.failCall).not.toHaveBeenCalled()
  })

  it('leaves out of the capture every header Electron main sets, and hands them on', async () => {
    const { responseHeaders } = appResponseHeaders(
      { method: 'GET', statusCode: 200 },
      "script-src 'self'",
    )
    const setByMain = Object.entries(responseHeaders).map(([name, values]): [string, string] => [
      name,
      values.join(', '),
    ])
    expect(setByMain.length).toBeGreaterThan(1)
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('{"ok":true}', {
        headers: [['content-type', 'application/json'], ['x-request-id', 'req-1'], ...setByMain],
      }),
    )

    const response = await createFetchWithCapture({ source: 'unit-test', fetchImpl })(
      'https://example.test/v1/chat',
    )

    expect(sink.completeCall).toHaveBeenCalledExactlyOnceWith(
      'call-1',
      expect.objectContaining({
        responseHeaders: { 'content-type': 'application/json', 'x-request-id': 'req-1' },
      }),
    )
    for (const [name, value] of setByMain) expect(response.headers.get(name)).toBe(value)
  })

  it('captures request metadata and body from Request input', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('ok', {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      }),
    )
    const wrappedFetch = createFetchWithCapture({
      source: 'unit-test',
      fetchImpl,
    })
    const request = new Request('https://example.test/v1/request', {
      method: 'PUT',
      headers: { 'x-request': 'yes' },
      body: 'request-body',
    })

    const response = await wrappedFetch(request)

    expect(sink.beginCall).toHaveBeenCalledWith({
      method: 'PUT',
      url: 'https://example.test/v1/request',
      requestHeaders: { 'content-type': 'text/plain;charset=UTF-8', 'x-request': 'yes' },
      requestBody: 'request-body',
      source: 'unit-test',
    })
    expect(await response.text()).toBe('ok')
  })

  it('records no request body for a bodyless DELETE', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('ok'))
    const wrappedFetch = createFetchWithCapture({ source: 'unit-test', fetchImpl })

    await wrappedFetch('https://example.test/v1/models/m1', { method: 'DELETE' })

    expect(sink.beginCall).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'DELETE', requestBody: undefined }),
    )
  })

  it('fails the call with the error fetch threw, and rethrows it', async () => {
    const error = new Error('network down')
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(error)
    const wrappedFetch = createFetchWithCapture({
      source: 'unit-test',
      fetchImpl,
    })

    await expect(wrappedFetch('https://example.test/v1/chat')).rejects.toBe(error)
    expect(failure()).toBe(error)
    expect(sink.completeCall).not.toHaveBeenCalled()
  })

  it('tees event-stream responses and completes asynchronously with concatenated body', async () => {
    let resolveStream: (() => void) | undefined
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: one\n\n'))
        resolveStream = () => {
          controller.enqueue(new TextEncoder().encode('data: two\n\n'))
          controller.close()
        }
      },
    })
    const originalResponse = new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    })
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(originalResponse)
    const wrappedFetch = createFetchWithCapture({
      source: 'unit-test',
      fetchImpl,
    })

    const response = await wrappedFetch('https://example.test/v1/stream')

    expect(response).toBe(originalResponse)
    expect(sink.completeCall).not.toHaveBeenCalled()
    resolveStream?.()
    await vi.waitFor(() => {
      expect(sink.completeCall).toHaveBeenCalledWith('call-1', {
        status: 200,
        responseHeaders: { 'content-type': 'text/event-stream; charset=utf-8' },
        responseBody: 'data: one\n\ndata: two\n\n',
        streamed: true,
      })
    })
    expect(await response.text()).toBe('data: one\n\ndata: two\n\n')
  })

  it('fails call when capture-side stream reading errors', async () => {
    const streamError = new Error('stream exploded')
    let errorStream: (() => void) | undefined
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: one\n\n'))
        errorStream = () => controller.error(streamError)
      },
    })
    const originalResponse = new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    })
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(originalResponse)
    const wrappedFetch = createFetchWithCapture({
      source: 'unit-test',
      fetchImpl,
    })

    const response = await wrappedFetch('https://example.test/v1/stream')
    expect(response).toBe(originalResponse)
    errorStream?.()

    await vi.waitFor(() => {
      expect(sink.failCall).toHaveBeenCalled()
    })
    expect(failure()).toBe(streamError)
  })
  it('captures an event-stream refusal before handing it on, so an abort after it keeps it', async () => {
    const refusal = '{"error":{"code":404,"message":"model gone"}}'
    const wrappedFetch = createFetchWithCapture({
      source: 'unit-test',
      fetchImpl: withLaggingCopy(
        async () =>
          new Response(refusal, {
            status: 404,
            headers: { 'content-type': 'text/event-stream' },
          }),
      ),
    })
    const run = new AbortController()

    const response = await wrappedFetch('https://example.test/v1/stream', { signal: run.signal })
    expect(await response.text()).toBe(refusal)
    run.abort()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(sink.completeCall).toHaveBeenCalledWith('call-1', {
      status: 404,
      responseHeaders: { 'content-type': 'text/event-stream' },
      responseBody: refusal,
      streamed: false,
    })
    expect(sink.failCall).not.toHaveBeenCalled()
  })

  it('hands on an event-stream refusal whose capture read fails, keeping its status', async () => {
    const readError = new Error('connection reset')
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(readError)
      },
    })
    const refusal = new Response(stream, {
      status: 401,
      headers: { 'content-type': 'text/event-stream', 'x-request-id': 'req-1' },
    })
    const wrappedFetch = createFetchWithCapture({
      source: 'unit-test',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(refusal),
    })

    const response = await wrappedFetch('https://example.test/v1/stream')

    expect(response).toBe(refusal)
    expect(response.status).toBe(401)
    expect(response.headers.get('x-request-id')).toBe('req-1')
    expect(sink.completeCall).toHaveBeenCalledWith('call-1', {
      status: 401,
      responseHeaders: { 'content-type': 'text/event-stream', 'x-request-id': 'req-1' },
      streamed: false,
    })
    expect(failure()).toBe(readError)
    // The sink's last call sets the row's state: the other order would leave it completed.
    expect(sink.completeCall).toHaveBeenCalledBefore(sink.failCall)
  })

  // expo/fetch's FetchResponse.clone() throws 'Not implemented'. These two cover
  // the native transport's shape without needing the native bundle.
  describe('when the response cannot be cloned', () => {
    function uncloneable(
      body: BodyInit | null,
      headers: Record<string, string>,
      status = 200,
    ): Response {
      const response = new Response(body, { status, headers })
      Object.defineProperty(response, 'clone', {
        value: () => {
          throw new Error('Not implemented')
        },
      })
      return response
    }

    it('captures an event stream without its body and leaves the stream to the caller', async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: one\n\n'))
          controller.close()
        },
      })
      const originalResponse = uncloneable(stream, {
        'content-type': 'text/event-stream',
      })
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(originalResponse),
      })

      const response = await wrappedFetch('https://example.test/v1/stream')

      expect(response).toBe(originalResponse)
      expect(sink.completeCall).toHaveBeenCalledWith('call-1', {
        status: 200,
        responseHeaders: { 'content-type': 'text/event-stream' },
        streamed: true,
        bodyCaptured: false,
      })
      expect(sink.failCall).not.toHaveBeenCalled()
      // The point of skipping capture: the SDK still gets a readable stream.
      expect(await response.text()).toBe('data: one\n\n')
    })

    it('captures an event-stream refusal without its body and hands it on unread', async () => {
      const originalResponse = uncloneable(
        'data: {"error":"no such model"}\n\n',
        { 'content-type': 'text/event-stream' },
        404,
      )
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(originalResponse),
      })

      const response = await wrappedFetch('https://example.test/v1/stream')

      expect(response).toBe(originalResponse)
      expect(sink.completeCall).toHaveBeenCalledWith('call-1', {
        status: 404,
        responseHeaders: { 'content-type': 'text/event-stream' },
        streamed: true,
        bodyCaptured: false,
      })
      expect(sink.failCall).not.toHaveBeenCalled()
      expect(await response.text()).toBe('data: {"error":"no such model"}\n\n')
    })

    it('rebuilds a non-streaming response so the body is still readable', async () => {
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl: vi
          .fn<typeof fetch>()
          .mockResolvedValue(uncloneable('{"ok":true}', { 'content-type': 'application/json' })),
      })

      const response = await wrappedFetch('https://example.test/v1/embeddings')

      expect(sink.completeCall).toHaveBeenCalledWith('call-1', {
        status: 200,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '{"ok":true}',
        streamed: false,
      })
      expect(await response.json()).toEqual({ ok: true })
    })

    it("keeps the platform's own body on a rebuilt response that has one", async () => {
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl: vi
          .fn<typeof fetch>()
          .mockResolvedValue(uncloneable('{"ok":true}', { 'content-type': 'application/json' })),
      })

      const response = await wrappedFetch('https://example.test/v1/embeddings')
      await response.body?.getReader().read()

      // Reading a body the Response owns marks it used; a stream laid over it would not.
      expect(response.bodyUsed).toBe(true)
    })
  })

  // The rewrite runs before the Request is built, so the body captured is the body sent.
  describe('with a body rewrite', () => {
    const rewriteBody = vi.fn((body: Record<string, unknown>) => ({ ...body, top_k: 7 }))

    beforeEach(() => {
      rewriteBody.mockClear()
    })

    const rewriting = (fetchImpl: typeof fetch) =>
      createFetchWithCapture({ source: 'unit-test', fetchImpl, rewriteBody })

    const sentRequest = (fetchImpl: Mock<typeof fetch>): Request =>
      fetchImpl.mock.calls[0]?.[0] as Request

    it('rewrites a JSON-object body before capture, and sends what it captured', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'))

      await rewriting(fetchImpl)('https://example.test/v1/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test': '1' },
        body: JSON.stringify({ model: 'm', messages: [] }),
      })

      const sent = sentRequest(fetchImpl)
      const sentBody = await sent.text()
      expect(rewriteBody).toHaveBeenCalledOnce()
      expect(rewriteBody).toHaveBeenCalledWith({ model: 'm', messages: [] })
      expect(JSON.parse(sentBody)).toEqual({ model: 'm', messages: [], top_k: 7 })
      expect(sent.headers.get('x-test')).toBe('1')
      expect(sink.beginCall).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'POST', requestBody: sentBody }),
      )
    })

    it('passes a GET through untouched', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'))

      await rewriting(fetchImpl)('https://example.test/v1/models', { method: 'GET' })

      expect(rewriteBody).not.toHaveBeenCalled()
      expect(sentRequest(fetchImpl).method).toBe('GET')
      expect(sink.beginCall).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'GET', requestBody: undefined }),
      )
    })

    // The Request refuses a GET or HEAD body; the rewrite never runs on one first.
    it.each(['GET', 'HEAD'])('never rewrites a %s body', async (method) => {
      const fetchImpl = vi.fn<typeof fetch>()

      await expect(
        rewriting(fetchImpl)('https://example.test/v1/models', { method, body: '{"a":1}' }),
      ).rejects.toThrow(TypeError)
      expect(rewriteBody).not.toHaveBeenCalled()
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it.each([
      ['a JSON array', '[{"role":"user"}]'],
      ['a JSON string', '"hello"'],
      ['JSON null', 'null'],
      ['text that is not JSON', 'hello'],
    ])('passes %s through untouched', async (_label, body) => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'))

      await rewriting(fetchImpl)('https://example.test/v1/chat', { method: 'POST', body })

      expect(rewriteBody).not.toHaveBeenCalled()
      expect(await sentRequest(fetchImpl).text()).toBe(body)
      expect(sink.beginCall).toHaveBeenCalledWith(expect.objectContaining({ requestBody: body }))
    })

    it('passes a body that is not a string through untouched', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'))

      await rewriting(fetchImpl)('https://example.test/v1/upload', {
        method: 'POST',
        body: new URLSearchParams({ a: '1' }),
      })

      expect(rewriteBody).not.toHaveBeenCalled()
      expect(await sentRequest(fetchImpl).text()).toBe('a=1')
    })
  })

  // On an abort fetch throws no error named for a timeout; the caller's signal records the cause.
  describe('when the call is aborted', () => {
    const BOUND_MS = 5

    /** Never answers; on its request's abort, rejects with what `thrownFor` makes of the signal. */
    function rejectingOnAbort(thrownFor: (signal: AbortSignal) => unknown): typeof fetch {
      return (input) =>
        new Promise<Response>((_resolve, reject) => {
          if (!(input instanceof Request)) throw new Error('the capture hands its fetch a Request')
          const { signal } = input
          if (signal.aborted) reject(thrownFor(signal))
          else signal.addEventListener('abort', () => reject(thrownFor(signal)), { once: true })
        })
    }

    /** One frame, then the AbortError a body read fails with once `signal` aborts. */
    function streamCutBy(signal: AbortSignal): ReadableStream<Uint8Array> {
      return new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: one\n\n'))
          signal.addEventListener('abort', () => {
            controller.error(new DOMException('This operation was aborted', 'AbortError'))
          })
        },
      })
    }

    const FETCH_ERROR = new Error('Fetch request has been canceled')

    it.each<[string, (signal: AbortSignal) => unknown, unknown, string]>([
      [
        'the bare abort reason desktop rejects with',
        (signal) => signal.reason,
        'bounded-signal-expired',
        'bounded-signal-expired',
      ],
      [
        "expo/fetch's FetchError, named Error",
        () => FETCH_ERROR,
        FETCH_ERROR,
        'Fetch request has been canceled',
      ],
    ])(
      'names a call whose bound expired before the headers TimeoutError, given %s',
      async (_label, thrownFor, thrown, message) => {
        const bounded = boundedSignal(undefined, BOUND_MS)
        const wrappedFetch = createFetchWithCapture({
          source: 'unit-test',
          fetchImpl: rejectingOnAbort(thrownFor),
        })

        try {
          await expect(
            wrappedFetch('https://example.test/v1/chat', { signal: bounded.signal }),
          ).rejects.toBe(thrown)
        } finally {
          bounded.dispose()
        }

        const named = failureError()
        expect(named).not.toBe(thrown)
        expect(named.name).toBe('TimeoutError')
        expect(named.message).toBe(message)
      },
    )

    it('names a call whose bound expired during the stream read TimeoutError', async () => {
      const bounded = boundedSignal(undefined, BOUND_MS)
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
          new Response(streamCutBy(bounded.signal), {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          }),
        ),
      })

      try {
        await wrappedFetch('https://example.test/v1/stream', { signal: bounded.signal })
        await vi.waitFor(() => {
          expect(sink.failCall).toHaveBeenCalled()
        })
      } finally {
        bounded.dispose()
      }

      const named = failureError()
      expect(named.name).toBe('TimeoutError')
      expect(named.message).toBe('This operation was aborted')
      expect(sink.completeCall).not.toHaveBeenCalled()
    })

    it('names a refusal whose capture read the bound cut TimeoutError, and hands it on', async () => {
      const bounded = boundedSignal(undefined, BOUND_MS)
      const refusal = new Response(streamCutBy(bounded.signal), {
        status: 429,
        headers: { 'content-type': 'text/event-stream' },
      })
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(refusal),
      })

      try {
        await expect(
          wrappedFetch('https://example.test/v1/stream', { signal: bounded.signal }),
        ).resolves.toBe(refusal)
      } finally {
        bounded.dispose()
      }

      expect(sink.completeCall).toHaveBeenCalledWith('call-1', {
        status: 429,
        responseHeaders: { 'content-type': 'text/event-stream' },
        streamed: false,
      })
      expect(failureError().name).toBe('TimeoutError')
    })

    it("hands the sink a caller's stop as fetch threw it", async () => {
      const run = new AbortController()
      const bounded = boundedSignal(run.signal, 60_000)
      const stop = new DOMException('The operation was aborted.', 'AbortError')
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl: rejectingOnAbort(() => stop),
      })

      const call = wrappedFetch('https://example.test/v1/chat', { signal: bounded.signal })
      run.abort()
      try {
        await expect(call).rejects.toBe(stop)
      } finally {
        bounded.dispose()
      }

      expect(failure()).toBe(stop)
    })
  })

  // Unlogged, a bad port or a pasted key's stray character reads only as a network failure.
  describe('when the Request cannot be built', () => {
    function settle(call: Promise<Response>): Promise<unknown> {
      return call.then(
        () => undefined,
        (error: unknown) => error,
      )
    }

    it('records an unparseable URL as a failed call, and rethrows its error', async () => {
      const fetchImpl = vi.fn<typeof fetch>()
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl,
        actionId: 'action-1',
      })

      const thrown = await settle(
        wrappedFetch('http://example.test:99999/v1', { method: 'post', body: '{}' }),
      )

      expect(thrown).toBeInstanceOf(TypeError)
      expect(sink.beginCall).toHaveBeenCalledExactlyOnceWith({
        method: 'POST',
        url: 'http://example.test:99999/v1',
        requestHeaders: {},
        source: 'unit-test',
        actionId: 'action-1',
      })
      expect(failure()).toBe(thrown)
      expect(sink.completeCall).not.toHaveBeenCalled()
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('records a header value with a newline with no headers, and rethrows its error', async () => {
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl: vi.fn<typeof fetch>(),
      })

      const thrown = await settle(
        wrappedFetch('https://example.test/v1/chat', {
          method: 'POST',
          headers: { authorization: 'Bearer sk-abc\ndef' },
          body: '{}',
        }),
      )

      expect(thrown).toBeInstanceOf(TypeError)
      expect(sink.beginCall).toHaveBeenCalledExactlyOnceWith({
        method: 'POST',
        url: 'https://example.test/v1/chat',
        requestHeaders: {},
        source: 'unit-test',
      })
      expect(JSON.stringify(sink.beginCall.mock.calls)).not.toContain('sk-abc')
      expect(failure()).toBe(thrown)
    })

    it("takes a Request input's method and URL when its init can't be applied", async () => {
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl: vi.fn<typeof fetch>(),
      })
      const input = new Request('https://example.test/v1/models/m1', { method: 'DELETE' })

      const thrown = await settle(wrappedFetch(input, { headers: { 'x-trace': 'a\nb' } }))

      expect(thrown).toBeInstanceOf(TypeError)
      expect(sink.beginCall).toHaveBeenCalledExactlyOnceWith({
        method: 'DELETE',
        url: 'https://example.test/v1/models/m1',
        requestHeaders: {},
        source: 'unit-test',
      })
      expect(failure()).toBe(thrown)
    })

    it('records a body rewrite that throws as a failed call, and rethrows its error', async () => {
      const rewriteError = new Error('rewrite exploded')
      const fetchImpl = vi.fn<typeof fetch>()
      const wrappedFetch = createFetchWithCapture({
        source: 'unit-test',
        fetchImpl,
        rewriteBody: () => {
          throw rewriteError
        },
      })

      await expect(
        wrappedFetch('https://example.test/v1/chat', { method: 'POST', body: '{"model":"m"}' }),
      ).rejects.toBe(rewriteError)
      expect(sink.beginCall).toHaveBeenCalledExactlyOnceWith({
        method: 'POST',
        url: 'https://example.test/v1/chat',
        requestHeaders: {},
        source: 'unit-test',
      })
      expect(failure()).toBe(rewriteError)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('records the build error itself when the signal has already timed out', async () => {
      const bounded = boundedSignal(undefined, 1)
      await vi.waitFor(() => expect(bounded.signal.aborted).toBe(true))
      const wrappedFetch = createFetchWithCapture({ source: 'unit-test' })

      const thrown = await settle(
        wrappedFetch('http://example.test:99999/v1', { signal: bounded.signal }),
      )

      expect(thrown).toBeInstanceOf(TypeError)
      expect(failure()).toBe(thrown)
    })
  })
})
