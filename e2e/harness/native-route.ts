import type { LaunchedApp } from './launch'

/**
 * Redirects renderer requests under `baseUrl` to the same path under `mockUrl` (`MockLlm.url`, its
 * `/v1` base) via main's `onBeforeRequest`. One listener per session, so it replaces any other;
 * the returned unroute clears it.
 */
export async function routeProviderBaseToMock(
  app: LaunchedApp,
  baseUrl: string,
  mockUrl: string,
): Promise<() => Promise<void>> {
  const base = baseUrl.replace(/\/+$/, '')
  const mock = mockUrl.replace(/\/+$/, '')
  // Not route.fulfill: with main's onHeadersReceived set, a fulfilled reply reads status 0.
  await app.app.evaluate(
    ({ session }, { base, mock }) => {
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: [`${base}/*`] },
        (details, callback) =>
          callback({ redirectURL: `${mock}${details.url.slice(base.length)}` }),
      )
    },
    { base, mock },
  )
  return async () => {
    await app.app.evaluate(({ session }) => session.defaultSession.webRequest.onBeforeRequest(null))
  }
}
