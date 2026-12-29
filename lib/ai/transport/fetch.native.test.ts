import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { embedMany, generateText } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createFetchWithCapture } from './fetch'

const expoFetch = vi.hoisted(() =>
  vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(new Response('{}')),
  ),
)

const sink = vi.hoisted(() => ({
  beginCall: vi.fn(() => 'call-1'),
  completeCall: vi.fn(),
  failCall: vi.fn(),
}))

vi.mock('expo/fetch', () => ({ fetch: expoFetch }))
vi.mock('./platform-fetch', () => import('./platform-fetch.native'))
vi.mock('@/lib/diagnostics', () => ({ httpCallSink: sink }))

const CHAT_URL = 'http://10.0.2.2:4319/v1/chat/completions'

// React Native's global Request is whatwg-fetch's, which defines no `body`
// property: it reads undefined, never null, even on a GET.
class WhatwgShapedRequest extends Request {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(input, init)
    Object.defineProperty(this, 'body', { value: undefined })
  }
}

const NodeResponse = Response

// The global Response is whatwg-fetch's too: one built from a string has no `body`.
class WhatwgShapedResponse extends NodeResponse {}
Object.defineProperty(WhatwgShapedResponse.prototype, 'body', { get: () => undefined })

// expo/fetch's FetchResponse: a readable body, and a clone() that throws.
function expoResponse(body: string | null, status = 200): Response {
  const response = new NodeResponse(body, {
    status,
    headers: { 'content-type': 'application/json' },
  })
  Object.defineProperty(response, 'clone', {
    value: () => {
      throw new Error('Not implemented')
    },
  })
  return response
}

function openAICompatible() {
  return createOpenAICompatible({
    name: 'local',
    baseURL: 'http://10.0.2.2:4319/v1',
    fetch: createFetchWithCapture({ source: 'unit-test' }),
  })
}

describe('createFetchWithCapture over the native transport', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('Request', WhatwgShapedRequest)
    vi.stubGlobal('Response', WhatwgShapedResponse)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(['GET', 'HEAD'])('sends and captures a %s without a body', async (method) => {
    await createFetchWithCapture({ source: 'unit-test' })('http://10.0.2.2:4319/v1/models', {
      method,
    })

    expect(expoFetch).toHaveBeenCalledOnce()
    expect(expoFetch.mock.calls[0]?.[1]?.body ?? null).toBeNull()
    expect(sink.beginCall).toHaveBeenCalledWith(
      expect.objectContaining({ method, requestBody: undefined }),
    )
  })

  function expectPostBodyCapturedAndSent() {
    expect(sink.beginCall).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'POST', requestBody: 'hello' }),
    )
    expect(expoFetch.mock.calls[0]?.[1]?.body).toBe('hello')
  }

  it('still captures and sends a POST body passed in init', async () => {
    await createFetchWithCapture({ source: 'unit-test' })(CHAT_URL, {
      method: 'POST',
      body: 'hello',
    })

    expectPostBodyCapturedAndSent()
  })

  it('still captures and sends a POST body carried by a Request', async () => {
    await createFetchWithCapture({ source: 'unit-test' })(
      new WhatwgShapedRequest(CHAT_URL, { method: 'POST', body: 'hello' }),
    )

    expectPostBodyCapturedAndSent()
  })

  // expo/fetch sends init.body, never the Request's: the rewrite must land there.
  it('sends the rewritten body over the native transport, and captures the same text', async () => {
    await createFetchWithCapture({
      source: 'unit-test',
      rewriteBody: (body) => ({ ...body, top_k: 7 }),
    })(CHAT_URL, { method: 'POST', body: '{"model":"m"}' })

    const merged = '{"model":"m","top_k":7}'
    expect(expoFetch).toHaveBeenCalledOnce()
    expect(expoFetch.mock.calls[0]?.[1]?.body).toBe(merged)
    expect(sink.beginCall).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'POST', requestBody: merged }),
    )
  })

  // No main process rewrites a reply here, so the provider sent whatever arrives.
  it('keeps the CORS and security-policy headers of a reply in the capture', async () => {
    const headers = {
      'access-control-allow-origin': 'https://app.example',
      'content-security-policy': "default-src 'none'",
      'content-type': 'application/json',
    }
    expoFetch.mockResolvedValueOnce(new NodeResponse('{}', { headers }))

    await createFetchWithCapture({ source: 'unit-test' })(CHAT_URL)

    expect(sink.completeCall).toHaveBeenCalledExactlyOnceWith(
      'call-1',
      expect.objectContaining({ responseHeaders: headers }),
    )
  })

  describe('when a non-streamed reply cannot be cloned', () => {
    it('parses an embedding reply in full, and logs the body it read', async () => {
      const reply =
        '{"object":"list","data":[{"object":"embedding","index":0,"embedding":[0.25,0.5,0.75]}],"model":"m"}'
      expoFetch.mockResolvedValueOnce(expoResponse(reply))

      const { embeddings } = await embedMany({
        model: openAICompatible().embeddingModel('m'),
        values: ['probe'],
        maxRetries: 0,
      })

      expect(embeddings).toEqual([[0.25, 0.5, 0.75]])
      expect(sink.completeCall).toHaveBeenCalledWith(
        'call-1',
        expect.objectContaining({ status: 200, responseBody: reply, streamed: false }),
      )
    })

    it('parses a non-streamed generation reply in full', async () => {
      expoFetch.mockResolvedValueOnce(
        expoResponse(
          '{"id":"c","object":"chat.completion","created":0,"model":"m","choices":[{"index":0,"message":{"role":"assistant","content":"the reply"},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}',
        ),
      )

      const { text } = await generateText({
        model: openAICompatible()('m'),
        prompt: 'P',
        maxRetries: 0,
      })

      expect(text).toBe('the reply')
    })

    it('hands back a 204 with no body', async () => {
      expoFetch.mockResolvedValueOnce(expoResponse(null, 204))

      const response = await createFetchWithCapture({ source: 'unit-test' })(CHAT_URL, {
        method: 'POST',
        body: '{}',
      })

      expect(response.status).toBe(204)
      expect(response.body ?? null).toBeNull()
    })

    it("keeps a refusal's JSON body for the SDK's error", async () => {
      const refusal = '{"error":{"message":"the model refuses this request"}}'
      expoFetch.mockResolvedValueOnce(expoResponse(refusal, 400))

      await expect(
        generateText({ model: openAICompatible()('m'), prompt: 'P', maxRetries: 0 }),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: 'the model refuses this request',
        responseBody: refusal,
      })
    })
  })
})
