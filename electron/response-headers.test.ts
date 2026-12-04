import { describe, expect, it } from 'vitest'

import {
  appResponseHeaders,
  CORS_RESPONSE_HEADERS,
  PREFLIGHT_STATUS_LINE,
  type ReceivedResponse,
} from './response-headers'

const POLICY = "default-src 'self'; connect-src * data: blob:"

const CORS_SET = {
  'Access-Control-Allow-Origin': ['*'],
  'Access-Control-Allow-Headers': ['*, Authorization'],
  'Access-Control-Expose-Headers': ['*'],
  'Access-Control-Max-Age': ['7200'],
}

function corsHeadersOf(headers: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => name.toLowerCase().startsWith('access-control-')),
  )
}

function received(overrides: Partial<ReceivedResponse> = {}): ReceivedResponse {
  return { method: 'GET', statusCode: 200, responseHeaders: {}, ...overrides }
}

describe('appResponseHeaders · CORS headers', () => {
  it('exports the set it applies', () => {
    expect(CORS_RESPONSE_HEADERS).toEqual(CORS_SET)
  })

  it('gives a response with no CORS headers exactly the four', () => {
    const { responseHeaders } = appResponseHeaders(
      received({ responseHeaders: { 'content-type': ['application/json'] } }),
      POLICY,
    )
    expect(corsHeadersOf(responseHeaders)).toEqual(CORS_SET)
  })

  it("replaces the server's own CORS headers, whatever their casing", () => {
    const { responseHeaders } = appResponseHeaders(
      received({
        responseHeaders: {
          'Access-Control-Allow-Origin': ['https://example.com'],
          'access-control-allow-headers': ['content-type'],
          'Access-Control-Allow-Credentials': ['true'],
          'access-control-allow-methods': ['GET'],
          'access-control-max-age': ['600'],
          'access-control-expose-headers': ['x-foo'],
        },
      }),
      POLICY,
    )
    expect(corsHeadersOf(responseHeaders)).toEqual(CORS_SET)
  })

  it('keeps every other header with its name and value', () => {
    const { responseHeaders } = appResponseHeaders(
      received({
        responseHeaders: {
          'x-request-id': ['req-123'],
          'content-type': ['text/event-stream'],
          'Retry-After': ['30'],
          'Access-Control-Allow-Origin': ['https://example.com'],
        },
      }),
      POLICY,
    )
    expect(responseHeaders).toEqual({
      'x-request-id': ['req-123'],
      'content-type': ['text/event-stream'],
      'Retry-After': ['30'],
      ...CORS_SET,
      'Content-Security-Policy': [POLICY],
    })
  })

  it('gives a response with no headers at all the four and the policy', () => {
    const result = appResponseHeaders({ method: 'GET', statusCode: 200 }, POLICY)
    expect(result.responseHeaders).toEqual({ ...CORS_SET, 'Content-Security-Policy': [POLICY] })
  })

  it('returns lists of its own: changing one leaves the set and the next call unchanged', () => {
    const first = appResponseHeaders(received(), POLICY)
    for (const values of Object.values(corsHeadersOf(first.responseHeaders))) {
      values.push('changed')
    }

    expect(CORS_RESPONSE_HEADERS).toEqual(CORS_SET)
    expect(corsHeadersOf(appResponseHeaders(received(), POLICY).responseHeaders)).toEqual(CORS_SET)
  })
})

describe('appResponseHeaders · content security policy', () => {
  it.each<[string, ReceivedResponse]>([
    [
      'a GET 200 with headers',
      received({
        responseHeaders: {
          'content-type': ['text/html'],
          'Content-Security-Policy': ['default-src *'],
        },
      }),
    ],
    ['a POST 500', received({ method: 'POST', statusCode: 500 })],
    ['a refused preflight', received({ method: 'OPTIONS', statusCode: 405 })],
    ['a response with no headers', { method: 'GET', statusCode: 304 }],
  ])('sets the policy on %s', (_name, details) => {
    expect(appResponseHeaders(details, POLICY).responseHeaders['Content-Security-Policy']).toEqual([
      POLICY,
    ])
  })
})

describe('appResponseHeaders · preflight status line', () => {
  it('names the 204 status line it sends', () => {
    expect(PREFLIGHT_STATUS_LINE).toBe('HTTP/1.1 204 No Content')
  })

  it.each([302, 400, 401, 403, 405, 500])('answers an OPTIONS %i with 204', (statusCode) => {
    const result = appResponseHeaders(received({ method: 'OPTIONS', statusCode }), POLICY)
    expect(result.statusLine).toBe('HTTP/1.1 204 No Content')
    expect(corsHeadersOf(result.responseHeaders)).toEqual(CORS_SET)
  })

  it.each<[string, number]>([
    ['OPTIONS', 200],
    ['OPTIONS', 204],
    ['OPTIONS', 299],
    ['GET', 404],
    ['POST', 500],
    ['GET', 200],
  ])('keeps the status of %s %i', (method, statusCode) => {
    const result = appResponseHeaders(received({ method, statusCode }), POLICY)
    expect('statusLine' in result).toBe(false)
  })
})
