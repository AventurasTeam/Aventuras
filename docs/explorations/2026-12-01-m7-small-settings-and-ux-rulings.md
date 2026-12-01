# M7.1 / M7.2 small settings and UX rulings

**Date:** 2026-12-01
**Status:** Integrated (2026-12-01)
**Followup:** `M7.1 / M7.2 small settings and UX rulings` in [`docs/followups.md`](../followups.md#ux)

Eight single-decision rulings lifted from
[`docs/implementation/roadmap.md`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
prior to M7 promotion. Each decision below is grounded in the current
runtime implementation and canonical docs.

---

## 1. Compact-density 44 px phone touch floor on `Chip` and `IconAction`

**Decision:** Scale vertical `hitSlop` at `compact` density via
`useDensity()` on `Chip` (plus the reader strip chips that reuse its
slop) and `IconAction`, preserving compact visual heights and
horizontal spacing.

- **Current gap:** At `regular` (the phone default), `Chip`
  (`h-control-xs` = 36 px) plus `CHIP_HIT_SLOP = 4` reaches 44 px, and
  `IconAction` (`sm`/`md`/`lg` = 24/28/32 px) plus `HIT_SLOPS`
  (`10`/`8`/`6`) reaches 44 px. At `compact`, heights drop to 32 px
  (`Chip`) and 22/24/28 px (`IconAction`), leaving 40–42 px tap
  targets (`lib/density/core/registry.ts`).
- **Contract:**
  - **`Chip` and reader strip chips:** Replace static
    `CHIP_HIT_SLOP = 4` (`components/ui/chip.tsx`) with a density-aware
    helper/hook (`chipHitSlop(density)` / `useChipHitSlop()`) consumed
    by `Chip`, `BrowseChip`, `ChapterChip`, and `BranchChip`:
    - `compact`: `{ top: 6, bottom: 6, left: 4, right: 4 }`
      (32 + 12 = 44 px vertical; horizontal remains 4 px so adjacent
      chips in a `gap-2` = 8 px row never overlap).
    - `regular` / `comfortable`: `4` uniform (44 px / 48 px).
  - **`IconAction` (`components/ui/icon-action.tsx`):** Read
    `useDensity()` for `HIT_SLOPS`:
    - `compact`: `sm: { top: 11, bottom: 11, left: 10, right: 10 }`,
      `md: { top: 10, bottom: 10, left: 8, right: 8 }`,
      `lg: { top: 8, bottom: 8, left: 6, right: 6 }` (44 px vertical
      without increasing horizontal overlap in tight icon clusters).
    - `regular` / `comfortable`: uniform `sm: 10, md: 8, lg: 6`.
  - **Platform note:** RN Web ignores `hitSlop` (desktop/mouse surface)
    and Android clips `hitSlop` to the parent container's bounds;
    top-bar containers already clear 44 px at compact (`--bar-h-md` =
    48 px), and compact phone hosts around `Chip` / `IconAction` must
    not clip below 44 px where the floor matters.

---

## 2. App Settings `default_calendar_id`

**Decision:** Keep `app_settings.default_calendar_id: string | null`,
seeded as `null` at first init, where **`null` means "follow the
built-in code default (`DEFAULT_CALENDAR_ID = 'earth-gregorian'`)"** —
never "unset" and never requiring an explicit pick.

- **Grounding:** Only one calendar (`earth-gregorian`) ships in v1
  (`lib/calendar/registry.ts`), `app_settings.default_calendar_id` is
  already nullable (`null` by default), and `StepCalendar`
  (`components/wizard/step-calendar.tsx`) already resolves
  `defaultCalendarId ?? DEFAULT_CALENDAR_ID` with missing-id fallback.
- **Consumer rule:** All three consumers resolve through the same
  fallback (`app_settings.default_calendar_id ?? DEFAULT_CALENDAR_ID`,
  falling back again to `DEFAULT_CALENDAR_ID` if a pointed custom
  calendar was deleted):
  1. **App Settings → Story Defaults → Calendar** displays
     `Earth (Gregorian)` selected when `null`; choosing a calendar
     writes its concrete id.
  2. **Story Creation Wizard (`StepCalendar`)** seeds new stories'
     `calendarSystemId` from the resolved default.
  3. **Vault → Calendars (`⭐ default` badge)** matches the resolved
     default rather than raw equality against `default_calendar_id`, so
     `Earth (Gregorian)` carries the `⭐ default` badge out of the box
     even while `default_calendar_id` is `null`.

---

## 3. Independent real-world date-time format setting

**Decision:** Park in [`docs/parked.md`](../parked.md#ux-parked)
under **Parked until signal** and remove from M7.1.

- **Boundary:** Real-world UI timestamps (`relativeTimeLabel` in
  `lib/i18n/relative-time.ts` and `components/chapters/chapter-copy.ts`,
  currently formatted by the UI locale's `relativeTime.date` /
  `dateWithYear`, e.g. `12 Apr, 14:33` on a 24-hour clock in `en`) are
  **strictly separate** from in-world story time
  (`CalendarSystem.displayFormat` Liquid templates in
  [`docs/calendar-systems/spec.md`](../calendar-systems/spec.md#calendar-definition),
  which format `worldTime` seconds relative to `worldTimeOrigin`).
  `earth-gregorian`'s `displayFormat` must not be overloaded for
  wall-clock UI timestamps.
- **Revisit signal:** Additional UI locales shipping (M8+) or real user
  demand for 12-hour / MDY UI timestamps independent of UI language.

---

## 4. Chapter-close lore cap of 3: key, persistence, and placement

**Decision:** App-only setting `app_settings.close_lore_create_cap`
(`closeLoreCreateCap` in `appSettingsConfigSchema` /
`APP_SETTINGS_DEFAULTS` / `appSettingsStore`), integer `0..20`, default
`3`, placed in **App Settings → Memory** under a distinct **App-wide
limits** subsection.

- **Storage:** `app_settings` (`lib/db/app-settings/app-settings.table.ts`)
  holds explicit columns with constant defaults (so
  `ALTER TABLE ... ADD ... NOT NULL` remains valid on already-seeded
  singletons). Add `close_lore_create_cap` (`integer` `NOT NULL`
  `DEFAULT 3`). Changes take effect immediately on the next chapter
  close across all stories; each close snapshots the cap at close start
  so mid-close edits do not shift the cap between parts.
- **Behavior when `0`:** `0` disables automatic lore creation during
  chapter close while preserving `update_lore` on existing lore rows:
  - If `cap === 0` and the branch has **0** existing lore rows,
    `startLore` (`lib/pipeline/definitions/close-agent/lore.ts`) returns
    `null`, skipping task `3a` cleanly (zero wasted LLM call).
  - If `cap === 0` and the branch has ≥ 1 existing lore row, task `3a`
    runs with `create_lore` omitted from its tool list (and
    `planCreateLore` still guarding via `landedCalls >= cap` →
    `LORE_REFUSAL.cap`) and `closeLoreLimits: { creates: 0, left: 0, bodyChars: LORE_BODY_LIMIT }`.
- **Runtime wiring note:** `lib/pipeline/definitions/close-agent/lore-tools.ts`
  currently interpolates `LORE_CREATE_CAP = 3` into module-level
  `NOTE.cap` and `createLoreTool.description`. Replace with
  `LORE_CREATE_CAP_DEFAULT = 3` (`MIN = 0`, `MAX = 20`), read the
  snapshotted cap from `WriteContext` / `TaskPromptContext`, format
  `NOTE.cap(cap)` dynamically on refusal, and make
  `createLoreTool.description` state the cap neutrally (deferring the
  exact number to the prompt's `closeLoreLimits.creates` line).
- **UI placement (`App Settings → Memory`):** Add an **App-wide
  limits** subsection visually separated from the **Story Defaults**
  subsections (`Chapter close`, `Prompt context`, `Classifier`,
  `Retrieval budgets`, `Embedder`), with helper copy `"Applies
immediately to the next chapter close on every story."` and a numeric
  control for `Lore creates per chapter` (`0–20`, default `3`; caption
  `"0 disables automatic lore creation; existing lore can still be
updated."`). `classifierWindowMaxEntries` stays an internal app-only
  default (`20`) unless later surfaced in the same subsection.

---

## 5. App Settings Data tab backup/restore ahead of M9.3

**Decision:** Ship the **Data** tab chrome in M7.1 with
disabled/stubbed actions (`Create backup…`, `Restore from backup…`,
`Export all…`) showing a muted availability note until M9.3 (full
backup & restore) and M9.4 (bulk `Export all stories`) land. Move
M7.6's key-leak `AlertDialog` (`Create full backup?`) to M9.3, and drop
the stray `clear caches` mention from M7.1 in `roadmap.md`.

- **Rationale:** M9.3 still owns settling the backup packaging shape
  ([`docs/parked.md`](../parked.md#data-model-post-v1): single combined
  file vs adjacent sidecar files for the failsafe JSON dump) and
  platform restore semantics (closing/reopening SQLite handles or
  restarting). Pinning a premature `BackupPort` / Electron IPC contract
  in M7.1 risks interface churn, and shipping a working `AlertDialog`
  in M7.6 that confirms into a stubbed no-op is poor UX.
- **No `clear caches` on Data tab:** `app-settings.md` and
  `app-settings.html` have no app-wide cache-clearing action (per-provider
  `Clear model cache` already lives on `Providers`), so removing
  `clear caches` from `roadmap.md` M7.1 aligns the roadmap with the
  screen spec.

---

## 6. Story Settings mode switch and composer defaults

**Decision:** Never silently re-seed `composerWrapPov` (or
`suggestionCategories`, `composerModesEnabled`, `suggestionsEnabled`,
`suggestionCount`) when switching `mode` in Story Settings. Wire
`AuthoringAidsPanel` to read the **in-session draft `mode`**.

- **Rationale:** Copy-at-creation means the story owns its settings
  after creation (`story-settings.md`). Re-seeding `composerWrapPov` on
  a `mode` radio click would clobber user choices on an
  `adventure → creative → adventure` toggle and silently inject a
  second dirty flagged field (`composerWrapPov`) into the
  definitional-change confirmation modal.
- **In-session behavior:** Because `AuthoringAidsPanel` sits directly
  below `mode` on the same `Generation` tab, reading the draft `mode`
  ensures:
  1. Switching `creative → adventure` immediately unlocks the
     `Composer modes` toggle and `Wrap POV` control right below `mode`,
     displaying the story's existing value (e.g. `third` on a story
     originally created in creative mode) so the user can change it
     explicitly if desired.
  2. `Reset to mode defaults` in the `Suggestion categories` menu
     resets against the draft `mode` rather than the saved
     `definition.mode`.

---

## 7. Classifier status block, failure toasts, and `lastError`

**Decision (two parts):**

### 7a. Truthful copy for Status block and reader failure toasts

- **Status block (`Story Settings → Memory → Classifier`):**
  - **Idle** — unchanged (`Last run N turns ago, processed P happenings + Q awareness rows.`).
  - **Running** — `Running... processed N of M turns.` Only when a
    periodic-classifier run is actively in flight on the branch.
  - **Held** (`isClassifierHeld`: persisted `state === 'running'` with
    no live periodic-classifier run on the branch, e.g. failed cancel
    reversal or failed `onPhaseException` retry) — render a distinct
    warning state (`⚠ Branch held: last memory run did not finish cleanly. Restart the app to recover.`), never claiming a pass is
    actively running or will run before the next turn.
  - **Failed** — `⚠ Last run failed: [reason].` Append
    `It runs again before your next turn.` **only when**
    `owedWorkAtSend` would actually run a pass (branch is not held,
    and at least one of: `deferred.pass`, cadence due via
    `shouldCadenceFire`, or `closeOwed` with `unprocessed > 0`). When
    nothing is owed (failed manual `[Run classifier now]` below
    cadence, or a post-failure head reversal that dropped unprocessed
    count below cadence), omit the sentence; `[Run classifier now]`
    sits directly below for manual retry.
- **Reader failure toasts (`use-memory-run-outcomes.ts`):** Drop the
  unconditional `"It runs again before your next turn."` promise from
  both non-`beforeTurn` warning toasts:
  - `Memory update failed.`
  - `Chapter close failed.`
    This keeps `use-memory-run-outcomes.ts` a pure synchronous event-bus
    listener (no async DB reads racing story leave) and avoids false
    promises after failed manual runs, failed manual closes, or
    post-failure reversals.

### 7b. Standardize `classifier_status.lastError` on bare causes

- **`classifier_status.lastError` always stores the bare cause** (no
  leading `classifier: ` prefix), matching `story-settings.html`
  (`⚠ Last run failed: rate limit exceeded.`) and
  `lib/pipeline/call-error.ts`.
- **Implementation seam:**
  - `onPreflightFailure` and `onPhaseException` in
    `lib/pipeline/definitions/periodic-classifier.ts` drop the
    `classifier: ` prefix when calling `recordFailure` (writing bare
    `detail`).
  - `structuredCallFailure` in `lib/pipeline/call-error.ts` keeps
    `lastError` bare across all tiers — including **timeouts** under
    the 2026-11-29 timeout hierarchy: `PipelineError.detail` (used by
    logs and reader system entries) still carries
    `providerTimeoutDetail('classifier', ms)`
    (`classifier: timeout after <ms>ms`), while `lastError` stores
    bare `timeout after <ms>ms` (stripping any leading `${target}: `
    prefix or formatting bare directly).

---

## 8. `ProviderModelPicker` broken-state scroll wording

**Decision:** Replace `"scoped to that provider's section"` with
unfiltered scrolling to that provider's first model row on
`model-not-in-catalog`, and simplify `provider-missing` to opening at
the top of the list.

- **`model-not-in-catalog`:** Click opens the picker **scrolled to that
  provider's section** — passing its first model row
  (`rowId('provider', { providerId: provider.id, modelId: provider.models[0].id })`)
  as `initialScrollRowId` (when `provider.models` is non-empty; top of
  list if the provider currently has 0 models). All other providers
  remain visible (never filtered; respects
  [`searchable-overlay-list.md`](../ui/patterns/searchable-overlay-list.md#filter-keyboard-focus--lifecycle)'s
  empty-query-on-open rule so the user can pick a replacement from any
  provider without clearing a filter).
- **`provider-missing`:** Click opens the picker at the **top of the
  list** (`initialScrollRowId = undefined`, no broken row to anchor —
  showing Favorites if any, then the first existing provider without a
  spurious scroll past Favorites).
- **Substrate & Storybook:** Zero changes to `SearchableOverlayList`
  (`~8 lines` in `components/compounds/provider-model-picker.tsx`).
  Storybook's `BrokenTriggerModelNotInCatalog` play verification should
  use a **non-first** provider so the scroll anchor is actually
  exercised.
