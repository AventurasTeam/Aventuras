export type ReceivedResponse = {
  method: string
  statusCode: number
  responseHeaders?: Record<string, string[]>
}

export type RewrittenResponse = {
  responseHeaders: Record<string, string[]>
  statusLine?: typeof PREFLIGHT_STATUS_LINE
}

// Replaced, not filled in: a server that allows headers by name (OpenRouter) refuses a custom one.
// `*` omits Authorization, so it's named; wildcards hold only without `credentials: 'include'`.
export const CORS_RESPONSE_HEADERS: Readonly<
  Record<`Access-Control-${string}`, readonly string[]>
> = {
  'Access-Control-Allow-Origin': ['*'],
  'Access-Control-Allow-Headers': ['*, Authorization'],
  'Access-Control-Expose-Headers': ['*'],
  'Access-Control-Max-Age': ['7200'],
}

export const PREFLIGHT_STATUS_LINE = 'HTTP/1.1 204 No Content'

const CORS_HEADER_PREFIX = 'access-control-'

// A server or proxy that refuses OPTIONS would fail every preflighted call. The app sends no
// OPTIONS of its own, and the real request still reports its own status.
function isRefusedPreflight({ method, statusCode }: ReceivedResponse): boolean {
  return method === 'OPTIONS' && (statusCode < 200 || statusCode > 299)
}

/** Main's rewrite of a response: its headers, and a 204 status line for a refused preflight. */
export function appResponseHeaders(
  details: ReceivedResponse,
  contentSecurityPolicy: string,
): RewrittenResponse {
  const kept = Object.entries(details.responseHeaders ?? {}).filter(
    ([name]) => !name.toLowerCase().startsWith(CORS_HEADER_PREFIX),
  )
  const cors = Object.entries(CORS_RESPONSE_HEADERS).map(([name, values]): [string, string[]] => [
    name,
    [...values],
  ])
  const responseHeaders: Record<string, string[]> = {
    ...Object.fromEntries(kept),
    ...Object.fromEntries(cors),
    'Content-Security-Policy': [contentSecurityPolicy],
  }
  return isRefusedPreflight(details)
    ? { responseHeaders, statusLine: PREFLIGHT_STATUS_LINE }
    : { responseHeaders }
}
