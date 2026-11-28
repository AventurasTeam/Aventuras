# Electron main-process unhandled-rejection and IPC observability emit path

- **Date:** 2026-11-28
- **Status:** Integrated (2026-11-28)
- **Target milestone:** M7.3 (Diagnostics)
- **Follow-up resolved:** `docs/followups.md` → _Electron main-process unhandled-rejection and IPC observability emit path (M7.3)_ (lifted from `docs/implementation/roadmap.md` 2026-11-26; originally surfaced by Slice 3.12a review, 2026-08-19)

## Problem

Electron's main process hosts SQLite (`node:sqlite` + `sqlite-vec`), the local ONNX embedder (`transformers.js`), embedder downloads, and the `app://bundle` protocol handler, yet has no `process.on('unhandledRejection')` handler and no IPC path to emit structured log records into the renderer's `diagnosticsStore`. [`docs/observability.md → Cross-platform`](../observability.md#cross-platform) anticipated layering main-process emit over the existing IPC bus without changing the logger contract, but left the wire shape, buffering, gating, redaction, and rejection-handler boundaries unspecified.

## Decided architecture

**Approach A — Renderer-gated `mainLog` + bounded pre-attach buffer on `window.native`:**

1. **Scope:** General main-process structured-log emit path (`error` / `warn` / `debug` → `LogEntry`), with main's unhandled-rejection handler as its first producer. `httpCallSink` and `turnCaptureSink` stay renderer-only (all LLM HTTP and pipelines execute renderer-side).
2. **Process error boundary:** Main registers `process.on('unhandledRejection')` and `process.on('rejectionHandled')` only. `process.on('uncaughtException')` is deliberately left to Electron's default fatal error dialog / exit (mirroring native's rule in [`docs/observability.md → Console mirroring`](../observability.md#console-mirroring): main owns SQLite, so keeping a corrupted process alive risks database corruption).
3. **Origin & kind policy:** No new `LogSubsystem` member (avoids a dead `electron` filter chip on Android) and no new `ALWAYS_RECORDED` kinds. Main rejections reuse `app.unhandled_rejection` and `app.rejection_handled_late` with namespaced `'main:<n>'` correlation ids (preventing collision with the renderer's numeric `0, 1, 2` ids), and renderer ingestion stamps `fields.process = 'main'` on every main-originated `LogEntry`.
4. **Wire contract & single-channel FIFO drain handshake (`window.native`):**
   - Extends `NATIVE_CHANNELS` (`electron/native/channels.ts`) with `subscribeMainLogs` (`'native:subscribe-main-logs'`), `unsubscribeMainLogs` (`'native:unsubscribe-main-logs'`), and `mainLog` (`'native:main-log'`), and extends `NativeApi` (`electron/native/types.ts` + `types/native.d.ts`) with `onMainLog(cb: (record: MainLogRecord) => void): () => void`.
   - `MainLogRecord`: `{ level: MainLogLevel; kind: string; fields: Record<string, unknown>; emittedAt: number }` (`emittedAt` stamped in main at emission time; no `actionId`).
   - Preload registers `ipcRenderer.on(NATIVE_CHANNELS.mainLog, listener)` synchronously, ref-counts local subscribers (with an idempotent `active` guard on each returned unsubscribe closure), and sends `native:subscribe-main-logs` on `0 → 1` and `native:unsubscribe-main-logs` on `1 → 0`.
   - On `native:subscribe-main-logs`, main registers `event.sender`, atomically splices the pre-attach buffer (`MAIN_LOG_BUFFER_CAP = 100`, FIFO), and immediately sends each drained record over the **same** `native:main-log` channel. Because drained and live records travel on one ordered channel with no `invoke` Promise in between, FIFO ordering is preserved with zero duplicates or gaps.
   - `electron/native/bridge-sync.test.ts` expands from slicing only `NativeApi` to asserting full-file containment of `electron/native/types.ts` inside `types/native.d.ts` (matching `lib/embedder/bridge-contract.test.ts`), plus asserting `MainLogSubsystem ⊆ LOG_SUBSYSTEMS`.
5. **Main-process emitter & window lifecycle (`electron/observability/logger.ts`):**
   - Exposes `mainLog.{error,warn,debug}(kind, fields?)` typed against `MainLogSubsystem = 'app' | 'bootstrap' | 'embedder'` plus `subscribeMainLogs` / `unsubscribeMainLogs`.
   - Sanitizes `fields` into structured-clone-safe plain values before buffering or sending (depth cap 6, cycle guard `'[Circular]'`, `Error` → `{ name, message, stack }`, functions/symbols/bigints stringified) and wraps sanitization and every `sender.send` in `try/catch` so `mainLog` can never throw.
   - Tracks subscribers in `Map<WebContents, () => void>` and detaches on explicit unsubscribe, `destroyed`, `render-process-gone`, and committed main-frame `did-navigate` (not `did-navigate-in-page`, matching `windowGuards` in `electron/main.ts` so Expo Router transitions keep the subscription while full reloads re-arm the pre-attach buffer).
   - If every subscriber in a live send pass is already dead/throwing (`delivered === 0`), the record falls back into the pre-attach buffer. Buffer drains once to the first subscribing window; live emissions broadcast to all currently subscribed windows.
   - **Main-side console mirroring:** Main mirrors only `ALWAYS_RECORDED` kinds (`app.unhandled_rejection`, `app.rejection_handled_late`) unconditionally to Node `console[level]` so terminal/headless/windowless crashes never lose them. Gated main logs do not print to Node `console` directly (main does not track the diagnostics gate); they mirror to Chromium DevTools via the renderer's `logger` when the gate is on. Boot-fatal `app.whenReady().then(boot).catch(...)` stays on `console.error` + `reportBootFailure`.
6. **Main-process rejection handler (`electron/observability/rejection-handler.ts`):**
   - Registered once at module startup in `electron/main.ts` right after `requestSingleInstanceLock()` confirms the primary instance, before `app.whenReady().then(boot)` runs `initDb()` or `createWindow()`.
   - Uses `WeakMap<Promise<unknown>, string>` with `'main:<n>'` ids and the same defensive reason extraction ladder + `'<unreportable rejection reason>'` fallback as `lib/boot/rejection-handler.ts`.
   - Scope boundary: catches detached/unawaited rejections in main (`void shell.openExternal`, `ipcMain.on`, background runtime/stream callbacks, boot promises). Rejections returned directly from `ipcMain.handle` are caught by Electron and rejected on the renderer's `ipcRenderer.invoke` Promise (owned by the renderer caller / renderer rejection handler).
7. **Renderer ingestion & boot wiring (`lib/diagnostics`, `lib/boot/main-log-bridge.ts`, `app/_layout.tsx`):**
   - `lib/diagnostics/kinds.ts` materializes `LOG_SUBSYSTEMS` as a runtime `const` tuple and derives `LogSubsystem` from it.
   - `lib/diagnostics/core/logger.ts` adds optional `emittedAt?: number` to internal `emit(...)` and exports `ingestMainLog(record: MainLogRecord): void`.
   - `ingestMainLog` validates `level` and `kind` prefix against `LOG_SUBSYSTEMS` (unknown prefix warns in dev and coerces to `'app.main_log_invalid_kind'` with `rawKind`), evaluates the diagnostics gate (`isDiagnosticsEnabled() || ALWAYS_RECORDED.has(kind)`, plus `isDiagnosticsDebugEnabled()` for `debug`) **before** redacting, recursively runs `redactSecretsInText` over string leaves in `fields` (guarded with `'<unreportable rejection reason>'` per failing leaf), stamps `process: 'main'` last, preserves `record.emittedAt` (when finite), pushes to `diagnosticsStore.logEntries`, and mirrors to DevTools `console[level]`.
   - `subscribeMainProcessLogs()` (`lib/boot/main-log-bridge.ts`) probes `window.native?.onMainLog` (no-op on non-Electron) and is invoked from `app/_layout.tsx` once `phase !== 'loading'` — after `runBootstrap()` has completed both `ensureDiagnosticsGate()` and `rehydrateAppSettings()` (which populates `setHttpCallKnownSecretValues`). Thus drained boot logs evaluate against the hydrated gate and populated secret list.

## Alternatives considered

- **Approach B (Two-way gate-synced `mainLog`):** Syncing `{ enabled, debugEnabled }` from renderer to main via IPC would drop gated `debug` calls before IPC and allow symmetric Node stdout mirroring, but introduces a boot-hydration race (main still has to buffer before `app_settings` hydrates), duplicates gate state, and couples settings toggle actions to Electron IPC. Can be added later as an optimization without changing `mainLog`'s API if main ever adds a hot `debug` producer.
- **Approach C (Separate `window.aventurasDiagnostics` bridge, live-only):** Dropping the pre-attach buffer loses startup and mid-reload rejections — exactly when `initDb()`, `sqlite-vec`, and early IPC setup run. A separate `window.*` global is unnecessary while only logger records cross IPC.
- **Dedicated `app.main_unhandled_rejection` kinds or a `'main'` subsystem:** Rejected to keep `ALWAYS_RECORDED` minimal (4 kinds) and avoid a dead `'main'` / `'electron'` filter chip in Tab 4 on mobile.
- **`process.on('uncaughtException')` / `uncaughtExceptionMonitor`:** Rejected — synchronous throws in main leave SQLite state undefined and stay under Electron's default fatal crash dialog / exit.

## Adversarial findings folded in

- **Tab 4 search scope:** `docs/ui/screens/diagnostics/diagnostics.md` specifies that Tab 4's free-text input filters `kind` only (not `fields`). Main-process origin is surfaced via the desktop/tablet `fields-preview` column and the expanded `JSONBlock` / phone Sheet rather than Tab 4's Kind search.
- **Preload unsubscribe idempotency:** Ref-counting `0 → 1` / `1 → 0` in `electron/preload.ts` requires a per-listener `active` boolean guard so double-invoking an unsubscribe callback cannot decrement the ref-count twice.
- **`bridge-sync.test.ts` narrow slice:** The existing `nativeApiBlock` helper checks only `export type NativeApi = { ... \n}`, which would miss `MainLogLevel` and `MainLogRecord`; updated to full-file containment matching `lib/embedder/bridge-contract.test.ts`.
- **Boot hydration ordering:** Subscribing at `phase !== 'loading'` (rather than alongside `registerRejectionHandler()` on initial mount) ensures drained boot records see both the hydrated diagnostics gate and populated `knownSecrets`.
- **Privacy candor on Node stderr:** Main mirrors `ALWAYS_RECORDED` rejections to Node `console[level]` before crossing IPC, where `knownSecrets` is unavailable; documented honestly in [`docs/observability.md → Privacy`](../observability.md#privacy) alongside the note that provider API keys only live in renderer HTTP calls.
