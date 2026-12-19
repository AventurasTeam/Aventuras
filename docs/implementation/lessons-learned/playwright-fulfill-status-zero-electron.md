# Playwright's `route.fulfill` answers status 0 once main sets `onHeadersReceived`

On an Electron session with a main-process `webRequest.onHeadersReceived`
listener, a response Playwright fulfils with `route.fulfill` reaches the
renderer at **status 0**, its body intact. The AI SDK reads status 0 as
`!ok`, so a fulfilled provider call fails as an error with a good body
in it. Measured on Electron 41.2.2 with playwright-core 1.59.1.

**Symptom.** A spec that fulfils a provider's request from the
Electron context sees the catalog fetch or a chat call fail in the
renderer, while the same body served by a real server succeeds.
`response.status` reads `0` and `response.ok` reads `false`. Main holds
such a listener for CORS and CSP (`electron/main.ts`), so every app
launch has one.

## Why

Observed, not traced to a cause: with any `onHeadersReceived` listener
on the session, the listener is never called for the fulfilled request,
and the renderer's response carries status 0. The mechanism inside
Chromium or Playwright wasn't established.

## How to apply

- **Redirect, don't fulfil.** From the harness, register a main-side
  `session.defaultSession.webRequest.onBeforeRequest({ urls })` through
  `app.app.evaluate(...)` and answer `{ redirectURL }` with the same path
  under the mock. `routeProviderBaseToMock` in
  `e2e/harness/native-route.ts` does this, and its unroute is
  `onBeforeRequest(null)`. The mock's own response then passes through
  main's `onHeadersReceived` like any server's. No product code changes.
- **One listener per session.** Electron keeps a single
  `onBeforeRequest` listener, so the redirect replaces any other. Main
  registers none today; a product listener added later would be
  replaced under test.
- **Bearer is stripped.** A cross-origin redirect drops
  `Authorization: Bearer` (Fetch's redirect rule). `x-api-key` and a
  `?key=` query survive. The renderer sees `response.redirected` true
  and a `null` origin, so a spec never asserts a Bearer header at the
  mock.

## Testing

`onboarding.spec.ts` proves the redirect on a base that can't resolve
(`https://native-route.invalid/api/v1`, RFC 2606) before its native case
runs: the renderer's catalog, key-check and both chat requests reach the
mock. See [`testing.md → Mock LLM`](../../testing.md#mock-llm).

Found 2026-12-18 in Slice 7.13's harness proof.
