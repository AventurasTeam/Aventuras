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

The listener's presence is the trigger, shown by experiment. The
listener-removed run was made in both launch modes (dev and packaged);
the other two were run in dev only:

- **Listener removed.** With
  `session.defaultSession.webRequest.onHeadersReceived(null)` run from
  `app.app.evaluate` before the route was installed, every fulfilled
  response answered 200 with the right body: the preflighted key check
  and JSON POSTs and the SSE whole-body fulfil included.
- **Pass-through listener.** Replacing it with one that only adds a
  header and keeps every incoming value still gave status 0.
- **Never called.** A recording listener saw an unrouted renderer fetch
  and recorded nothing for the fulfilled one, which still came back
  with status 0. So it is not main's header rewrite changing the status.

The step after that is inferred, not read from source: Electron's
webRequest proxy handles the DevTools-fulfilled response without
calling the listener, and leaves its status 0.

Those three runs are the quickest check for the next person who sees a
status 0 from a fulfilled route: remove the listener, then put a
pass-through one back, then record.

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
