# Diagnostics effective gate and `__DEV__` force-on

- **Date:** 2026-12-01
- **Status:** Integrated (2026-12-01)
- **Trigger:** Roadmap M7.1 item routed from the 2026-11-26 triage pass (`Diagnostics settings show capture off in a dev build that forces it on`).
- **Scope:** Canonical contract for the effective diagnostics master gate across Settings, Actions menu, Memory Probe, and `lib/diagnostics`. Docs-only integration ahead of M7.1 implementation.

---

## Problem

`lib/boot/bootstrap.ts:36-45` wires `isDiagnosticsEnabled()` to:

```ts
;(typeof __DEV__ !== 'undefined' && __DEV__) ||
  appSettingsStore.getAppSettings().diagnostics.enabled
```

while `isDiagnosticsDebugEnabled()` reads only the stored `debug_level_enabled` flag.

Three consumers bypassed the effective gate and read the stored `app_settings.diagnostics.enabled` column directly:

1. **App Settings · Diagnostics** (`app/settings/index.tsx:59-60`, `components/compounds/diagnostics-settings-panel.tsx:21-33`) showed the master toggle **off** and the debug toggle **disabled** in `__DEV__` builds while capture was running. Turning the master toggle off in dev called `setDiagnosticsEnabled(false)`, clearing the in-memory ring buffers while sinks kept writing.
2. **Global Actions menu** (`components/compounds/app-actions-menu.tsx:63`) hid `Open Diagnostics Hub` in `__DEV__` builds unless the stored DB flag was flipped on.
3. **Memory Probe capture** (`lib/pipeline/definitions/per-turn-retrieval.ts:162-166`) checked the stored flag directly, ignoring `__DEV__`, and Story Settings · Memory → Probe (`docs/ui/screens/story-settings/story-settings.md`) gated its per-story toggle on the stored flag alone.

Meanwhile `docs/observability.md:1186-1187` documented the `__DEV__` force-on inside the gate thunk, while `app-settings.md`, `diagnostics.md`, `actions-menu.md`, `story-settings.md`, and `probe.md` made no mention of it.

---

## Decisions

### 1. Single effective master gate across all surfaces

Define one effective-gate helper/selector shared by every consumer:

- **Imperative runtime (sinks, pipeline, probe):** `isDiagnosticsEnabled()` (`lib/diagnostics/core/gate.ts`), backed at boot by `isDevDiagnosticsForced() || appSettingsStore.getAppSettings().diagnostics.enabled` where `isDevDiagnosticsForced = () => typeof __DEV__ !== 'undefined' && __DEV__`.
- **Reactive UI (App Settings, Actions menu, Story Settings):** subscribe to `app_settings.diagnostics.enabled` and combine with `isDevDiagnosticsForced()` (e.g., `useDiagnosticsGate()` returning `{ effectiveEnabled, storedEnabled, forcedOn }`).

Production builds (`__DEV__ === false`) behave identically to before: `forcedOn` is `false`, `effectiveEnabled === storedEnabled`, and diagnostics + probe default off.

### 2. App Settings · Diagnostics behavior in `__DEV__`

- **Master toggle (`Enable diagnostics capture`):** When `forcedOn` is `true`, renders **checked and locked (`disabled={true}`)** with explanatory hint/reason copy noting that diagnostics capture is forced on in dev builds. Because the toggle is locked, the user cannot trigger `setDiagnosticsEnabled(false)` from the UI in dev, eliminating the buffer-wipe-while-capturing contradiction.
- **Debug toggle (`Include debug-level emissions`):** Disabled only when `!effectiveEnabled` (not `!storedEnabled`), so debug-level logging is directly toggleable in dev without altering the stored master flag.
- **Action & Storybook purity:** Keep `setDiagnosticsEnabled` (`lib/actions/settings/diagnostics.ts`) pure with no `__DEV__` guard so unit tests can exercise off-writes and `clearBuffers()` directly. Pass an explicit `forcedOn?: boolean` prop into `DiagnosticsSettingsPanel` so Storybook stories render both standard and dev-forced states deterministically without reading Vite's `__DEV__` global.

### 3. Actions menu and Diagnostics Hub visibility

- `AppActionsMenu` reads the effective gate (`effectiveEnabled`), so `Open Diagnostics Hub` appears in the `APP` section automatically in `__DEV__` builds and whenever `app_settings.diagnostics.enabled` is on in production builds.

### 4. Memory Probe unified under the effective gate

- `captureProbe()` (`lib/pipeline/definitions/per-turn-retrieval.ts:162`) checks `isDiagnosticsEnabled()` rather than reading `app_settings.diagnostics.enabled` directly, and **Story Settings · Memory → Probe** unlocks its per-story `probe_mode_active` toggle whenever the effective app-level gate is on.
- **Why unify rather than split:**
  - `observability.md` and `app-settings.md` already define the diagnostics switch as the single master gate for sinks and probe writes.
  - Per-story `stories.settings.probe_mode_active` defaults to `false`, so dev builds do not accumulate `probe_captures` rows unless a developer opts a specific story in.
  - Unifying avoids a split-brain UI where App Settings shows diagnostics locked ON while Story Settings claims the app-level diagnostics gate is OFF.
- `probe.md`'s build-mode note is clarified: probe code is never stripped from production bundles (both runtime gates still default `false` in production); in `__DEV__` builds, the dev force-on satisfies the app-level gate while per-story opt-in remains off by default.
- Also fixes a stale reference label in `story-settings.md` (`App Settings · Diagnostics → Memory probe mode` → `App Settings · Diagnostics → Enable diagnostics capture`).

### 5. Test compatibility

- Vitest unit tests run with `__DEV__ === undefined` (`isDevDiagnosticsForced() === false`), and packaged E2E runs with `__DEV__ === false`, so existing tests retain their exact stored-flag semantics. Dev-forced behavior is tested explicitly via `vi.stubGlobal('__DEV__', true)` (restored in `afterEach`).

---

## Integrated destinations

- [`docs/observability.md`](../observability.md#store-ownership-and-gate-wiring) (gate wiring, memory probe consolidation, wipe semantics, UI placement)
- [`docs/memory/probe.md`](../memory/probe.md#scope) (two-level effective gate and build-mode note)
- [`docs/ui/screens/app-settings/app-settings.md`](../ui/screens/app-settings/app-settings.md#app--diagnostics) and [`app-settings.html`](../ui/screens/app-settings/app-settings.html)
- [`docs/ui/screens/diagnostics/diagnostics.md`](../ui/screens/diagnostics/diagnostics.md) (top-level gating and Actions menu entry)
- [`docs/ui/patterns/actions-menu.md`](../ui/patterns/actions-menu.md#curated-core)
- [`docs/ui/screens/story-settings/story-settings.md`](../ui/screens/story-settings/story-settings.md#probe)
- [`docs/implementation/roadmap.md`](../implementation/roadmap.md) (M7.1 item marked settled)
