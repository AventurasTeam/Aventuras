import { vi } from 'vitest'

// Imports nothing of lib/ai: fetch.test.ts's diagnostics mock can't load providers or generate.

/** A JSON body as a provider answers one. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** Never answers, rejecting as a fetch does once its signal aborts. */
export function hang(signal: AbortSignal): Promise<Response> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason)
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

/**
 * expo/fetch on Android: clone() throws, and a cancelled request's text() resolves with the body
 * read so far rather than rejecting.
 */
export function expoCancelledRead(signal: AbortSignal, partial: string, status = 200): Response {
  const response = new Response(null, {
    status,
    headers: { 'content-type': 'application/json' },
  })
  Object.defineProperty(response, 'clone', {
    value: () => {
      throw new Error('Not implemented')
    },
  })
  Object.defineProperty(response, 'text', {
    value: () =>
      new Promise<string>((resolve) => {
        if (signal.aborted) resolve(partial)
        else signal.addEventListener('abort', () => resolve(partial), { once: true })
      }),
  })
  return response
}

/** A request as `serve` records it; `body` is null on a GET. */
export type Sent = {
  method: string
  url: string
  headers: Record<string, string>
  body: string | null
  signal: AbortSignal
}

/** A fetch to inject that records each request and answers it with `answer`. */
export function serve(answer: (sent: Sent, index: number) => Response | Promise<Response>): {
  fetchImpl: typeof fetch
  sent: Sent[]
} {
  const sent: Sent[] = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init)
    const entry: Sent = {
      method: request.method,
      url: request.url,
      headers: Object.fromEntries(request.headers.entries()),
      body: request.method === 'GET' ? null : await request.text(),
      signal: request.signal,
    }
    sent.push(entry)
    return answer(entry, sent.length - 1)
  }
  return { fetchImpl, sent }
}

function requestOf(input: RequestInfo | URL, init?: RequestInit): Request {
  return input instanceof Request ? input : new Request(input, init)
}

/** Stubs the global fetch to record each request and answer it; `vi.unstubAllGlobals` undoes it. */
export function stubFetch(answer: (request: Request) => Response | Promise<Response>): Request[] {
  const requests: Request[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = requestOf(input, init)
      requests.push(request)
      return answer(request)
    }),
  )
  return requests
}

export type PendingFetch = { request: Request; answer: (response: Response) => void }

/** Stubs the global fetch to hold each request until the test answers it. */
export function deferFetch(): PendingFetch[] {
  const pending: PendingFetch[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          pending.push({ request: requestOf(input, init), answer: resolve })
        }),
    ),
  )
  return pending
}
