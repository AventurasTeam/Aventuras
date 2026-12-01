# Provider deletion impact on story model overrides

**Status:** Integrated (2026-11-30)
**Date:** 2026-11-30
**Resolves:** [followups.md → Provider deletion impact on story model overrides](../followups.md#ux) (lifted from [roadmap.md → M7.1](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding))
**Scope:** Inspection and deletion contract for `app_settings.providers[]` removal (`inspectProviderDeletion` / `deleteProvider`), confirm-with-impact and blocker `AlertDialog` coverage of `stories.settings.models` overrides, and canon cleanup of stale `provider-missing` / `agent-default` wording.

## Frame

When provider/profile deletion was designed on 2026-05-18 ([`2026-05-18-provider-profile-deletion.md`](./2026-05-18-provider-profile-deletion.md)), `stories.settings.models[slot]` held bare model-id strings (`Record<AgentId, string>`). Provider deletion therefore could not dangle a story override, and [`app-settings.md → Provider menu`](../ui/screens/app-settings/app-settings.md#provider-menu-) recorded _"No story-side query"_ for the confirm-with-impact dialog.

Slice 4.4 (2026-09-14, migration `0014_story_model_overrides_provider.sql`) changed `stories.settings.models[slot]` into provider-qualified `{ providerId, modelId }` overrides (later extended with `ModelSettings` in [`2026-11-17-story-override-settings.md`](./2026-11-17-story-override-settings.md)). Deleting a provider now leaves any matching story override dangling — failing `override-provider-missing` at pre-flight with `Fix story override` — while broken story overrides intentionally do **not** appear in the app-wide broken-config banner. Without story-override impact in the delete dialog, the user has no app-level visibility into which stories will break on next open.

At the same time, provider deletion **already** queries `stories` to enforce the per-story embedder blocker (`settings.embeddingBackend === 'provider' && settings.embedding_provider_id === providerId`), so checking `stories.settings.models` in the same scan adds zero extra DB round trips.

## Approaches considered

1. **Chosen (Approach A) — Single-pass `inspectProviderDeletion` + story-level impact bullet naming up to 3 stories (`+<K> more`)**
   - One read helper (`inspectProviderDeletion(providerId, db)`) runs a single recency-ordered query over non-draft `stories` (`WHERE status <> 'draft' AND settings IS NOT NULL`), parses raw `settings` JSON defensively in JS, and computes both blockers and impact in one pass.
   - Confirm-with-impact dialog renders up to two bullets (omitting zero counts): affected model profiles + affected stories with model overrides (`"Story A"`, `"Story B"`, `"Story C"`, `+K more`), reusing the embedder-blocker's title-truncation format.
   - `deleteProvider(providerId, ctx)` re-checks blockers against SQLite before removing the provider; zero mutations to `profiles[]` or `stories.settings.models`.

2. **Rejected (Approach B) — Dual SQLite `json_extract` / `json_each` queries + slot-count framing**
   - Separate SQL queries for embedder blockers vs `json_each(settings, '$.models')` overrides, leading with slot counts (`4 model overrides across 2 stories`).
   - Rejected: `json_each` throws `SQLITE_ERROR` on a hand-corrupted story blob, costs a second scan for no gain on local story counts, and slot-first wording adds noise relative to the story-first framing of the embedder blocker.

3. **Rejected (Approach C) — Opt-in "Clear affected story overrides" checkbox in the confirm dialog**
   - Rejected: contradicts the deletion-semantics posture (no cross-table cascades; references stay as data) and silently destroys per-override `ModelSettings` (`temperature`, `maxOutput`, `thinking`, `customJson`) that a Story Settings → Models re-pick preserves.

## Design

### 1. Inspection and deletion contract (`lib/actions/settings/`)

- **`inspectProviderDeletion(providerId, db)`** reads persisted `app_settings` and runs one SQLite query over `stories`:

  ```sql
  SELECT id, title, settings
  FROM stories
  WHERE status <> 'draft' AND settings IS NOT NULL
  ORDER BY COALESCE(last_opened_at, updated_at) DESC, updated_at DESC, id ASC
  ```

  - **Included statuses:** Both `active` and `archived` stories are inspected (archived stories keep live vec0 vectors and model overrides and can be unarchived later). `draft` rows (incomplete wizard sessions, whose `settings` is null anyway) are excluded.
  - **Defensive JSON read:** Reads the raw `settings` JSON text per row inside a `try/catch` and inspects `embeddingBackend`, `embedding_provider_id`, and `models` via plain runtime property guards (mirroring `lib/actions/stories/reset-settings.ts`, not full `storySettingsSchema.parse`). A story with an unrelated schema issue still blocks embedder deletion and still surfaces in override impact; an unparseable JSON blob is skipped rather than throwing `SQLITE_ERROR` and blocking unrelated cleanup.

- **Blockers (all active blockers collected):**
  - `isDefaultProvider`: `app.defaultProviderId === providerId`.
  - `isAppDefaultEmbedder`: `(app.defaultStorySettings.embeddingBackend ?? 'local') === 'provider' && app.embeddingProviderId === providerId`.
  - `embeddingStories`: non-draft stories where `raw.embeddingBackend === 'provider' && raw.embedding_provider_id === providerId`, preserving recency order.
  - **Non-blocker — interrupted embedder swap target (`embedding_swap_provider_id`):** A story with an interrupted swap targeting `providerId` keeps its source vectors intact on its active embedder, and [`SwapResumeDialog`](../memory/retrieval.md#model-swap-ux) already runs open-time pre-flight that disables `Resume` with a "removed provider" warning while keeping `Cancel switch` (`cancelStorySwap`) unconditionally functional. Pending swap targets therefore do not block provider deletion.

- **Impact (evaluated when no blockers fire):**
  - `affectedProfileCount`: count of `app.profiles[]` whose `modelRef.providerId === providerId`. (`PROVIDER_DEFAULTS` is a code constant keyed by provider type, not instance id, so no `default_models` walk exists.)
  - `affectedOverrideStories`: `{ id, title }[]` for each non-draft story whose `raw.models` plain object has at least one slot in `STORY_OVERRIDE_TARGETS` (`narrative`, `classifier`, `translation`, `suggestion`, `lore-mgmt`, `retrieval`) with `typeof entry === 'object' && entry !== null && entry.providerId === providerId`. Deduplicated per story (a story overriding two slots counts once) and kept in query recency order so the first 3 titles are the most recently played stories.

- **`deleteProvider(providerId, ctx)`:**
  - Re-runs the blocker check against SQLite before writing so stale UI state or direct callers cannot violate `default_provider_id`, active embedder pointers, or `providers[].length ≥ 1`.
  - Performs a single `app_settings` write removing only the matching element from `providers[]` and rehydrates `appSettingsStore`. Never mutates `app_settings.profiles[]` or `stories.settings.models`.

### 2. Confirm-with-impact and blocker `AlertDialog` UX

- **Confirm-with-impact (`AlertDialog`, destructive CTA):**
  - **Title:** `Delete provider "<displayName>"?`
  - **Buttons:** `Cancel` (`secondary`, default focus) + `Delete provider` (`destructive`).
  - **Zero-impact collapse:** When `affectedProfileCount === 0 && affectedOverrideStories.length === 0`, collapses to a plain confirmation (_"This can't be undone."_).
  - **Impact body:** All lines live inside `AlertDialogDescription` as nested `Text` with `\n` breaks (per [`alert-dialog.md → Body text`](../ui/patterns/alert-dialog.md#body-text)) so screen readers announce the full impact:
    - Framing: `Deleting this provider will leave broken references in:`
    - Profiles bullet (omitted when 0): `• <N> model profile(s) — their model selection will fail at next use.`
    - Story overrides bullet (omitted when 0), sharing the embedder-blocker's **up to 3 titles + `+<K> more`** formatter (blank title falls back to `Untitled story`):
      - 1 story: `• 1 story with model overrides ("Aria's Descent") — its overridden slots will fail at next use.`
      - 2–3 stories: `• 2 stories with model overrides ("Aria's Descent", "The Iron Road") — their overridden slots will fail at next use.`
      - 4+ stories: `• 5 stories with model overrides ("Aria's Descent", "The Iron Road", "Glass Harbor", +2 more) — their overridden slots will fail at next use.`
    - Closing note: references stay as data and surface clear errors when encountered; fix profiles in App Settings → Profiles and story overrides in each story's Settings → Models (re-picking keeps saved call settings).

- **Blocker dialog (`AlertDialog`, single `OK` action):**
  - Shares the same recency-ordered `up to 3 titles + +<K> more` formatter for `embeddingStories`.
  - Single active blocker → single-sentence copy naming the owning surface (App Settings → Providers → Default, App Settings → Memory, or Story Settings → Memory).
  - Multiple simultaneous blockers → bulleted list inside `AlertDialogDescription` so the user sees every anchor up front before retrying. No inline "fix this for me" shortcuts.

- **Post-confirm behavior (existing runtime, canon typo fixed):**
  - `app_settings.profiles[]` keep `modelRef.providerId`, show `⚠ Provider missing` on App Settings → Profiles and the global broken-config banner, and fail `provider-missing` at pre-flight.
  - `stories.settings.models[slot]` keep `{ providerId, modelId }` + `ModelSettings`, render broken on Story Settings → Models (`×` to clear; re-picking keeps settings), and fail **`override-provider-missing`** (fixing the stale `provider-missing` typo in `app-settings.md`) at pre-flight with `Fix story override` routing to that story's Models tab.

## Adversarial pass

- **Partially invalid `settings` blobs:** Verified against `lib/actions/stories/reset-settings.ts` (lines 42–62). Using raw JSON `try/catch` + plain property guards (rather than `storySettingsSchema.parse` or SQL `json_each`) ensures a story with an unrelated schema defect still blocks embedder deletion and still counts in override impact, while an unparseable blob degrades without crashing deletion.
- **Legacy bare string overrides:** Migration `0014_story_model_overrides_provider.sql` already upgraded bare strings to `{ providerId, modelId }`; the `typeof entry === 'object' && entry !== null` property guard makes inspection immune to any legacy or hand-edited non-object slot.
- **Draft vs archived vs duplicated stories:** Verified `lib/actions/wizard/session.ts:85-92` writes `status: 'draft'` with null `settings`, and `lib/actions/stories/duplicate-story.ts:201-219` copies `settings` verbatim. Filtering `status <> 'draft' AND settings IS NOT NULL` excludes wizard drafts while counting both `active` and `archived` stories (and any duplicates carrying copied overrides).
- **In-flight generation race:** Leaving the reader while a generation run is in flight is gated by `StoryLeaveDialog` (`Cancel & leave`); even on an unexpected race, `getModel` (`lib/ai/model.ts:13-23`) throws `Provider "<id>" is not configured` as the runtime safety net.
- **Pending embedder swaps (`embedding_swap_provider_id`):** Verified against `lib/db/stories/story-config-schema.ts:140` and [`retrieval.md → Model swap UX`](../memory/retrieval.md#model-swap-ux) (lines 526–561). Foreground swaps hold the app in modal UI, so only interrupted swap markers exist when reaching App Settings, and `SwapResumeDialog` already handles deleted providers cleanly via open-time pre-flight + decoupled `cancelStorySwap`.
- **Inbound anchors & canon drift:** Verified via repo-wide search that no headings change (`#provider-menu-`, `#app-settings-storage`, `#insulation-from-profile-changes` stay intact). Found and included two canon drift fixes in scope: `app-settings.md:466` (`provider-missing` → `override-provider-missing`) and `alert-dialog.md:19` (stale `agent-default` → stories with model overrides).

## Integration plan

- [`docs/ui/screens/app-settings/app-settings.md`](../ui/screens/app-settings/app-settings.md#provider-menu-) — update `Provider menu (⋯) → Remove` with the single-pass `inspectProviderDeletion` / `deleteProvider` contract, multi-blocker handling, story-overrides impact bullet (up to 3 recency-ordered titles + `+<K> more`), zero-impact collapse, and `override-provider-missing` correction.
- [`docs/data-model.md`](../data-model.md#app-settings-storage) — under `Provider / profile deletion semantics`, note that pending swap markers (`embedding_swap_provider_id`) do not block deletion (handled by `SwapResumeDialog`), and note that the confirm-with-impact dialog counts and names affected stories with model overrides (up to 3 titles + `+<K> more`) alongside affected profiles.
- [`docs/ui/screens/story-settings/story-settings.md`](../ui/screens/story-settings/story-settings.md#insulation-from-profile-changes) — under `Provider deleted`, note that the App Settings provider-deletion confirm dialog counts and names affected stories before removal.
- [`docs/ui/patterns/alert-dialog.md`](../ui/patterns/alert-dialog.md#alertdialog-pattern) — update the `Provider / profile deletion` bullet in `Used by` to replace stale `(profile / agent-default)` with model profiles and affected stories with model overrides (naming up to 3 titles).
- [`docs/ui/screens/app-settings/app-settings.html`](../ui/screens/app-settings/app-settings.html) — update line 860 footnote to mention story overrides alongside profiles.
- [`docs/implementation/roadmap.md`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding) — mark the M7.1 provider-deletion story-overrides deferral as settled with a concise contract summary and link to this exploration.
- [`docs/followups.md`](../followups.md#ux) — remove the resolved `Provider deletion impact on story model overrides (M7.1)` entry.
