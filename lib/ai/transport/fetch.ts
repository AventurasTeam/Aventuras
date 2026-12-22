import { abortCauseOf } from '@/lib/abort'
import { httpCallSink } from '@/lib/diagnostics'
import { isJsonObject } from '@/lib/json-object'
import { messageOf } from '@/lib/thrown'

import { platformFetch } from './platform-fetch'

type FetchWithCaptureOptions = {
  source: string
  fetchImpl?: typeof fetch
  actionId?: string
  /** Rewrites a JSON-object string `init.body` before capture and send, not a `Request`'s body. */
  rewriteBody?: (body: Record<string, unknown>) => Record<string, unknown>
}

// Statuses whose Response must not carry a body, so a rebuild can't pass one.
const BODYLESS_STATUSES = new Set([204, 205, 304])

function headersToRecord(headers: HeadersInit | undefined): Record<string, string> {
  return Object.fromEntries(new Headers(headers).entries())
}

async function captureRequestBody(request: Request): Promise<string | undefined> {
  // A whatwg Request has no `body`, so on native a GET slips past the null check and
  // reads as ''; that '' becomes the outgoing body, and OkHttp rejects any GET/HEAD body.
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  if (request.body === null) return undefined
  return request.clone().text()
}

function isEventStream(response: Response): boolean {
  return response.headers.get('content-type')?.toLowerCase().includes('text/event-stream') ?? false
}

// expo/fetch's FetchResponse.clone() throws 'Not implemented', so capture can't
// assume a second readable copy exists. Probing beats a platform flag: the answer
// is a property of the response we were handed, not of the bundle we're in.
function cloneOrNull(response: Response): Response | null {
  try {
    return response.clone()
  } catch {
    return null
  }
}

function streamOf(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text))
      controller.close()
    },
  })
}

function rebuildResponse(body: string, from: Response): Response {
  const bodyless = BODYLESS_STATUSES.has(from.status)
  const rebuilt = new Response(bodyless ? null : body, {
    status: from.status,
    statusText: from.statusText,
    headers: from.headers,
  })
  // React Native's whatwg-fetch Response has no `body`; the AI SDK reads JSON replies from it.
  if (!bodyless && rebuilt.body == null) {
    Object.defineProperty(rebuilt, 'body', { value: streamOf(body) })
  }
  return rebuilt
}

function methodOf(input: RequestInfo | URL, init: RequestInit): string {
  return (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
}

function jsonObjectIn(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    return isJsonObject(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

// Into init.body, before the Request is built: the capture reads the Request, and the native
// transport sends init.body itself.
function rewrittenInit(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  rewriteBody: FetchWithCaptureOptions['rewriteBody'],
): RequestInit | undefined {
  if (rewriteBody === undefined || init === undefined || typeof init.body !== 'string') return init
  const method = methodOf(input, init)
  if (method === 'GET' || method === 'HEAD') return init
  const body = jsonObjectIn(init.body)
  return body === undefined ? init : { ...init, body: JSON.stringify(rewriteBody(body)) }
}

// The caller's own signal, not the Request's copy, records a timeout; what fetch threw never does.
function failureFor(err: unknown, signal: AbortSignal | null | undefined): unknown {
  if (signal?.aborted !== true || abortCauseOf(signal) !== 'timeout') return err
  return Object.assign(new Error(messageOf(err)), { name: 'TimeoutError' })
}

type BuiltRequest = {
  init: RequestInit | undefined
  request: Request
  requestBody: string | undefined
}

async function buildRequest(
  input: RequestInfo | URL,
  givenInit: RequestInit | undefined,
  rewriteBody: FetchWithCaptureOptions['rewriteBody'],
): Promise<BuiltRequest> {
  const init = rewrittenInit(input, givenInit, rewriteBody)
  const request = new Request(input, init)
  return { init, request, requestBody: await captureRequestBody(request) }
}

export function createFetchWithCapture(options: FetchWithCaptureOptions): typeof fetch {
  const { fetchImpl } = options

  return async (input, givenInit) => {
    const { actionId } = options
    const attribution = {
      source: options.source,
      ...(actionId !== undefined ? { actionId } : {}),
    }
    const { init, request, requestBody } = await buildRequest(
      input,
      givenInit,
      options.rewriteBody,
    ).catch((err: unknown) => {
      // No headers: the refused value is usually the key, and exact-match redaction would miss it.
      const unbuiltId = httpCallSink.beginCall({
        method: methodOf(input, givenInit ?? {}),
        url: input instanceof Request ? input.url : String(input),
        requestHeaders: {},
        ...attribution,
      })
      httpCallSink.failCall(unbuiltId, err)
      throw err
    })
    const id = httpCallSink.beginCall({
      method: request.method,
      url: request.url,
      requestHeaders: headersToRecord(request.headers),
      requestBody,
      ...attribution,
    })

    try {
      // The raw init body, not the captured text: a transport that re-sends the
      // body itself must not round-trip a non-text one through `.text()`. With no
      // init body the captured text is sent, so capture must stay undefined for GET/HEAD.
      const outgoingBody = init?.body !== undefined ? init.body : requestBody
      const response =
        fetchImpl !== undefined
          ? await fetchImpl(request)
          : await platformFetch(request, outgoingBody)
      const responseHeaders = headersToRecord(response.headers)

      // `!= null`, not `!== null`: whatwg-fetch leaves body undefined rather than
      // null, and treating that as a live stream sends an unreadable response
      // down the streaming branch.
      if (isEventStream(response) && response.body != null) {
        const captureResponse = cloneOrNull(response)
        if (captureResponse === null) {
          // Native streaming transport: the body is the SDK's to consume, and
          // teeing it would put a shim in every provider call. Headers and status
          // are still captured; the body is not.
          httpCallSink.completeCall(id, {
            status: response.status,
            responseHeaders,
            streamed: true,
            bodyCaptured: false,
          })
          return response
        }

        // A refusal is read before it's handed on, as a JSON one is: a refused phase aborts the
        // run's signal once the SDK has read the error, which would kill a read still running.
        if (!response.ok) {
          // A failed read must not replace the refusal with a thrown error: the caller's status
          // decides whether the call is retried.
          try {
            const responseBody = await captureResponse.text()
            httpCallSink.completeCall(id, {
              status: response.status,
              responseHeaders,
              responseBody,
              streamed: false,
            })
          } catch (err) {
            httpCallSink.completeCall(id, {
              status: response.status,
              responseHeaders,
              streamed: false,
            })
            httpCallSink.failCall(id, failureFor(err, givenInit?.signal))
          }
          return response
        }

        void (async () => {
          try {
            const responseBody = await captureResponse.text()
            httpCallSink.completeCall(id, {
              status: response.status,
              responseHeaders,
              responseBody,
              streamed: true,
            })
          } catch (err) {
            httpCallSink.failCall(id, failureFor(err, givenInit?.signal))
          }
        })()

        return response
      }

      const captureResponse = cloneOrNull(response)
      if (captureResponse === null) {
        // No second copy available, so consume the original and hand the caller a rebuilt one.
        const responseBody = await response.text()
        httpCallSink.completeCall(id, {
          status: response.status,
          responseHeaders,
          responseBody,
          streamed: false,
        })
        return rebuildResponse(responseBody, response)
      }

      const responseBody = await captureResponse.text()
      httpCallSink.completeCall(id, {
        status: response.status,
        responseHeaders,
        responseBody,
        streamed: false,
      })

      return response
    } catch (err) {
      httpCallSink.failCall(id, failureFor(err, givenInit?.signal))
      throw err
    }
  }
}
