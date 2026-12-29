// Web and Electron already have a streaming-capable fetch; the Request built by
// the capture wrapper carries method, headers, body and signal, so it goes
// straight through. The native counterpart cannot use a Request — see
// platform-fetch.native.ts.
export function platformFetch(
  request: Request,
  _body: BodyInit | null | undefined,
): Promise<Response> {
  return fetch(request)
}

/**
 * Whether a response header is the app's own: Electron main puts its CORS headers and security
 * policy on every reply, in place of the provider's (electron/response-headers.ts).
 */
export function isAppSetResponseHeader(name: string): boolean {
  const lower = name.toLowerCase()
  return lower === 'content-security-policy' || lower.startsWith('access-control-')
}
