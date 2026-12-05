# Slice 7.3 — Settings write layer

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** none. Startable on day one. Per
  [C12](../milestone.md#c12--canon-and-flips), removal, the model-list
  writers, the endpoint wipe, the catalog-store guard and
  `deleteProfile` start at once. Everything else here waits for the
  canon batch that lands R4, R5, R8, R16, R18, R19, R20 and R25.
- **Shares files with Milestone 7b, unordered
  ([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).** With
  [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md):
  `lib/diagnostics/index.ts`, where 7b.1 adds exports beside this
  slice's secret-registration ones; `http-call-sink.test.ts`, where
  7b.1 rewrites the cap test this slice adds a custom-header case
  beside; `lib/ai/transport/fetch.ts`; and `per-turn.ts`, where 7b.1
  declares the turn's anchor mode. The second to land rebases
  and keeps the other's lines.
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.4](../../07c-story-settings-memory-engine/slices/04-bundled-pack-guard.md):
  `lib/prompts/templateContextMap.ts`, where this slice rewrites the
  `piggybackFires` description and 7c.4 restructures the definitions
  around it. With
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md):
  the app settings schema, defaults and store, where 7c.5 adds the lore
  cap as a top-level key beside this slice's provider and profile
  shapes; `scripts/mock-llm/completions.ts`, where this slice rewords
  the flag text and 7c.5 logs a request's task; and
  `e2e/harness/seed.ts`, where each adds its own helpers. With
  [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md):
  `lib/ai/index.ts`, append-only, and `templateContextMap.ts`, where
  7c.6 rewrites six `classifierContext` descriptions. With
  [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md):
  `per-turn.ts`, where 7c.7 widens the `blockedBy` literal, and this
  slice's `no-model-selected` failure kind, which 7c.7's regen toast
  map takes. The second to land keeps the other's lines (criterion at
  the end of Acceptance criteria).
- **Blocks:** [Slice 7.4](./04-app-settings-shell-session.md), whose
  session commits through `commitAppSettingsOps` and whose provider
  cards call these writers, and
  [Slice 7.16](./16-story-embedder-block.md), whose embedder block reads
  capabilities through the merge.
  [Slice 7.15](./15-run-settings-leave-rule.md) starts at once and lands
  after this slice: once App Settings opens over a running story, only
  the grow-only redaction set keeps a key replaced mid-run hidden.
  Through 7.4 it gates
  [Slice 7.7](./07-model-lists-capability-editors.md),
  [Slice 7.11](./11-profiles-model-settings-form.md),
  [Slice 7.12](./12-provider-embedding-embedder-block.md),
  [Slice 7.13](./13-onboarding-banners.md) and
  [Slice 7.14](./14-story-overrides-fix-actions.md), and the landing of
  [Slice 7.6](./06-provider-adapters.md),
  [Slice 7.9](./09-appearance.md) and
  [Slice 7.10](./10-language-data-about-diagnostics.md). 7.11 fills
  C10's entries into the constant this slice ships, 7.13's exit action
  composes its seed builder and `addProviderOps`, and 7.14 builds
  provider deletion beside these writers.
- **Order-free meet:** with [Slice 7.2](./02-provider-catalogs-cors.md)
  (C1). Whichever of the two lands second makes `normalizeModelCatalog`
  detected-only, moves the launch refresh and the manual refresh onto
  `storeModelCatalog` in the same change, and sends a provider's custom
  headers on the catalog and `Test` calls. If 7.2 lands first it adds
  `registerProviderSecrets`, and this slice builds the rest behind it
  (C2). Each is an acceptance criterion below, written "if 7.2 has
  landed".

## Goal

Every write the Providers and Profiles screens need exists in `lib/`
and is tested alone, removal included. The slice delivers set-and-remove
patch writers, the save session's operation commit, writers that add
and remove list ids and overrides in SQL, the guarded writers for a
fetched model list and a probed dimension, the profile writers and
profile deletion, the capability override merge, the
`no-model-selected` resolver kind, a redaction set that only grows, a
narrative profile that always exists, and `PROVIDER_DEFAULTS`' shape
with its seed and reset. It builds no screen; 7.4, 7.7, 7.11, 7.12,
7.13, 7.14 and 7.16 call or read what it ships, and 7.15's mid-run key
test relies on its redaction set.

## Background

App Settings lives in one `app_settings` row, providers and profiles
as JSON arrays, and a store that every write re-reads holds the mirror
([`data-model.md → App settings storage`](../../../../data-model.md#app-settings-storage)).
Four writers exist (`lib/actions/settings/providers.ts:40-127`), each
merge is RFC 7386 `json_patch`, and the schema rejects `null`, so no
key can be removed and list writes send a whole array from render-time
state. A provider's detected model facts and the user's overrides sit
side by side, `resolveModelCapabilities` is meant to merge them, and an
endpoint change wipes the detected half
([`architecture.md → Detection`](../../../../architecture.md#detection)).
The rulings this slice builds are in the milestone's
[Open questions](../milestone.md#open-questions) and not yet in canon;
where canon and a ruling disagree, the ruling stands.

## Required reading

- [`data-model.md → App settings storage`](../../../../data-model.md#app-settings-storage):
  the provider and profile shapes, the reset-to-defaults seed map and
  its semantics, and profile deletion semantics
- [`app-settings.md → Provider list`](../../../../ui/screens/app-settings/app-settings.md#provider-list)
  (the endpoint wipe),
  [`Models — split by capability`](../../../../ui/screens/app-settings/app-settings.md#models--split-by-capability)
  (explicit `false`, pruning, the click cycles the writers serve),
  [`Context window`](../../../../ui/screens/app-settings/app-settings.md#context-window)
  (`Clear detected`),
  [`Provider menu (⋯)`](../../../../ui/screens/app-settings/app-settings.md#provider-menu-)
  (`Clear model cache`),
  [`Default provider`](../../../../ui/screens/app-settings/app-settings.md#default-provider),
  [`Narrative profile (always present)`](../../../../ui/screens/app-settings/app-settings.md#narrative-profile-always-present),
  [`Agent profiles`](../../../../ui/screens/app-settings/app-settings.md#agent-profiles)
  and
  [`Reset Profiles to defaults`](../../../../ui/screens/app-settings/app-settings.md#reset-profiles-to-defaults)
- [`onboarding.md → What gets seeded silently`](../../../../ui/screens/onboarding/onboarding.md#what-gets-seeded-silently)
- [`architecture.md → Detection`](../../../../architecture.md#detection)
  and [`The window figure`](../../../../architecture.md#the-window-figure)
- [`generation-pipeline.md → Config pre-flight validation`](../../../../generation-pipeline.md#config-pre-flight-validation)
  and
  [`reader-composer.md → Error surface`](../../../../ui/screens/reader-composer/reader-composer.md#error-surface--system-entries-vs-persistent-state-pill)
- [`observability.md → Header redaction`](../../../../observability.md#header-redaction)
  and [`Privacy`](../../../../observability.md#privacy)
- [`memory/piggyback.md → When piggyback fires`](../../../../memory/piggyback.md#when-piggyback-fires)
- [`code-conventions.md → Action layer`](../../../../code-conventions.md#action-layer),
  [`Syncing a store after a write`](../../../../code-conventions.md#syncing-a-store-after-a-write)
  and [`Type design`](../../../../code-conventions.md#type-design)
- [`testing.md → Coverage: thorough, not exhaustive`](../../../../testing.md#coverage-thorough-not-exhaustive),
  [`Fixture + seed contract`](../../../../testing.md#fixture--seed-contract)
  and [`Mock LLM`](../../../../testing.md#mock-llm) (the E2E helper and
  the mock text R19 changes)
- [`milestone.md → C2`](../milestone.md#c2--settings-writes) and
  [`C10`](../milestone.md#c10--provider-defaults), which this slice
  provides; [`C1`](../milestone.md#c1--the-wire-table-model-lists-and-test)
  for the meet with 7.2;
  [`C3`](../milestone.md#c3--the-app-settings-shell-and-its-save-session),
  which consumes it, and
  [`C4`](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story),
  whose mid-run key test (7.15) relies on the grow-only set;
  [`C7`](../milestone.md#c7--embedder-state-removal-and-the-probe) for
  the dimension writer; [`C11`](../milestone.md#c11--shared-files) and
  [`C12`](../milestone.md#c12--canon-and-flips); the
  [Definition of done](../milestone.md#definition-of-done), its
  Writes and No key in the call log items; and the rulings R4, R5, R8,
  R16, R18, R19, R20 and R25 under
  [Open questions](../milestone.md#open-questions)
- Lessons:
  [A JSON value that crosses a scalar subquery needs `json()`](../../../lessons-learned/sqlite-json-subtype-lost-across-subquery.md)
  (every array rebuild here),
  [Drizzle drops keys the table has no column for](../../../lessons-learned/drizzle-drops-unknown-keys.md),
  [`.toThrow(ErrorClass)` needs a typecheck beside it](../../../lessons-learned/tothrow-errorclass-needs-typecheck.md)
  (the typed errors) and
  [No harmless id leaks](../../../lessons-learned/no-harmless-id-leaks.md)
  (empty override objects and a provider's dedupe entries)

## Scope: in

The writer names below are this doc's; the plan picks the final ones,
and later slices use what ships. Every writer lives in
`lib/actions/settings/` and leaves through the `lib/actions` barrel
unless it says otherwise.

### Schema (C2, R8, R16, R18)

In `lib/db/app-settings/app-settings-schema.ts`, whose provider and
profile shapes this slice owns (C11):

- `providerInstanceSchema` gains three optional fields:
  - `customHeaders`: a record from header name to value. Names are
    non-empty and unique ignoring case, since fetch folds same-named
    headers together (C2 pins this shape). Each name is also an HTTP
    token (letters, digits and ``!#$%&'*+-.^_`|~``), since fetch throws
    on any other name and a stored one would fail every call to that
    provider. No name is one a browser request drops without an error,
    compared ignoring case: the Fetch spec's forbidden request-header
    names, any starting `Proxy-` or `Sec-`, `User-Agent` and
    `Access-Control-Request-Private-Network`, since desktop would send
    every call without it (R2: a, Implementation notes). The schema
    enforces all four.
  - `embedBatchTokenLimit`: a positive integer, as data-model gives it.
    7.12 reads it.
  - `capabilityOverrides`: a record by model id of `reasoning`,
    `structuredOutput`, `toolCalling`, `embedding` and
    `matryoshkaSupported` (booleans), `matryoshkaDims` (positive
    integers) and `maxInputTokens` (a positive integer). That is
    data-model's list less `taggedBlockReliable` (R18).
- `providerCapabilitiesSchema` loses `taggedBlockReliable` (R19). The
  schema strips unknown keys, so a stored entry that still holds the
  flag parses. The cache's other comments already say it holds
  detected facts only.
- `modelProfileSchema`'s `modelRef` becomes optional (R8). The one
  reader that dereferences it, `fromProfile`
  (`lib/ai/resolve-model.ts:58,64`), changes under The unset profile.
- All three new fields are optional with no default, so a stored row
  parses as it is and `normalizeAppSettingsRow` adds nothing for them.
  No migration.

### Patch writers (C2)

- **One element-patch builder** serves providers and profiles by id. It
  takes `set` and `remove`:
  - A provider patch is narrow (C2). Its `set` takes `displayName`,
    `apiKey`, `endpoint`, `customHeaders` and `embedBatchTokenLimit`,
    and nothing else; its `remove` takes `endpoint`, `customHeaders` and
    `embedBatchTokenLimit`. Lists, overrides and the model cache change
    only through writers of their own, so a patch can't clobber them.
    The interim form's `Fetch models`, which writes the cache through
    `updateProvider` today, moves onto `storeModelCatalog` (Callers
    moved).
  - A profile's `set` takes any `ModelProfile` key but `id` and `kind`,
    derived from the type, so 7.6's reasoning field and Milestone 7c's
    close switches follow without an edit here. Its `remove` takes the
    profile's optional keys, `modelRef` and every `ModelSettings` field
    among them.
- **The merged element is parsed first.** Before any SQL is built, the
  builder applies the patch in JS to the element as the store holds it
  and parses the result with the element's schema. A failure throws and
  writes nothing. Today only the patch is parsed (`providers.ts:56-58`),
  and a row the schema rejects sends the next launch to the recovery
  screen, whose one action resets everything. A key the patch type
  doesn't list throws instead of being stripped by the parse, as
  `assertKnownSettingsKeys` does for story settings
  (`lib/actions/stories/update-story-settings.ts:50-58`), and the
  values written are the parsed ones.
- **Removal** goes out through `json_patch` as a `null`
  (`lib/actions/settings/json-write.ts:17-19`). `customJson` and
  `customHeaders` are written whole with `json_set` and never merged:
  `customJson`'s values are the user's and may be `null`, which a merge
  reads as a delete, and a merged `customHeaders` keeps a header the
  user just deleted. `modelRef` is always set with both its keys.
- `updateProvider(id, { set, remove }, ctx)` replaces today's signature
  (`providers.ts:47-62`).
- **The stale-store error.** `persistConfig` (`providers.ts:18-38`)
  throws `AppSettingsStaleStoreError` where it throws a plain `Error`
  today, when the write landed and the re-read failed, modelled on
  `StorySettingsStaleStoreError` (`update-story-settings.ts:21-26`).
  Every writer this slice adds or changes writes through it or through
  the same rehydrate-and-throw step, so none skips the rehydrate that
  registers new secrets (C2). The immediate writers raise it as the
  commit does, `addProvider` and `storeModelCatalog` among them, so a
  surface that calls one can say "saved, but the app's copy is stale"
  and never a failure: a user told an add failed adds again, and gets
  two (C2).

### Endpoint and the model cache (C2)

- **`normalizeEndpoint`**, new in `lib/ai` (a file of its own; C11 gives
  `catalog.ts` to 7.2): trim whitespace at both ends, then strip
  trailing slashes; a missing endpoint is the empty string. It is the
  one normalizer (C2): every endpoint comparison in this slice runs
  both sides through it in JS before its statement is built. The SQL
  compares raw stored values only and never normalizes. It trims with
  `.trim()` as canon's rule does
  (`(endpoint ?? '').trim().replace(/\/+$/, '')`,
  [`architecture.md → The window figure`](../../../../architecture.md#the-window-figure)),
  so any whitespace JS trims, not ASCII alone.
- **The endpoint wipe.** A provider patch that sets or removes
  `endpoint` compares, in JS, the normalized endpoint of the element as
  the store holds it with the normalized endpoint the patch leaves.
  When they differ, the same statement clears `cachedModels` and
  `cachedAt`, and keeps `contextWindowOverrides`,
  `capabilityOverrides`, `customModelIds` and `favoriteModelIds`. The
  statement also clears them when the row's stored endpoint is no
  longer exactly the value the store held, so a write that landed
  before its rehydrate can't leave a cache fetched from another
  endpoint; a spurious wipe costs one refetch.
- **The toast dedupe.** `clearTruncationNotices(providerId)`, new in
  `lib/ai/truncation-check.ts`, drops that provider's entries from the
  once-per-session set (`truncation-check.ts:18,59-61`), whose only
  clear today is the test reset. The wipe calls it when the normalized
  endpoint changed against the store's value; a spurious clear costs
  one repeated toast.
- **`clearModelCache(providerId, ctx)`** removes `cachedModels` and
  `cachedAt`, keeps the four user fields, and clears the provider's
  dedupe entries.
- **`cachedAt` marks a stored fetch** (C10). `storeModelCatalog` sets
  it on every stored fetch, one that lists nothing included, the
  endpoint wipe and `clearModelCache` remove it, and the dimension
  writer never sets it, even when it appends the first entry to an
  empty cache (`providers.ts:74,86-89`). The fetched-list predicate
  under Provider defaults reads it, with the `listed` flag the merge
  below sets.

### Session operations (C2, R4)

- **`commitAppSettingsOps(ops, ctx)`** commits a list of operations in
  one transaction with one rehydrate after it. `AppSettingsOp` is a
  union of exactly three kinds: patch a provider by id, patch a profile
  by id (both through the element-patch builder), and set or unset one
  assignment slot. None adds or removes an array element (R4). The
  union is discriminated by kind, so Milestone 7c adds three members (a
  default story settings patch, one mode's default suggestion
  categories, and the lore cap); this slice builds none of them, and
  its type test pins its own three (Milestone 7c's Slice 7c.9 makes it
  six).
- Ops apply in list order: a later op on the same element sees the
  earlier one's result, in the JS parse as in SQL.
- **Assignments are written per changed slot**, `json_set` or
  `json_remove` on the one key, never the whole record. `setAssignments`
  replaces the column (`providers.ts:122-127`), so a dirty draft saved
  after a profile was deleted on the same tab would point slots back at
  it. `setAssignments` stays until 7.11 removes it (C12).
- **A reference to something gone is refused in the batch** (C2). An op
  whose provider or profile isn't stored, an assignment to a profile
  that isn't, or a profile patch that sets a `modelRef` naming a
  provider that isn't, is refused with nothing written, and always as
  `AppSettingsStaleReferenceError` naming the missing ids:
  - The JS step throws it first, on an element the store doesn't hold.
  - Behind it, the batch carries an in-batch guard, as `deleteBranch`
    guards its title (`lib/actions/stories/delete-branch.ts:94-101`):
    its first statement sets `providers` to `NULL` when any referenced
    id is missing from the row, which fails the column's `NOT NULL` and
    rolls the batch back, so a delete that lands between the store read
    and the commit is caught. On that failure the action reads the row
    to name the missing ids, rehydrates the store, and then throws, so
    the store no longer holds what the row lost and the tab's own
    invalid reason shows (C2). Any other failure rethrows.
  - The session's invalid reason (C3) is the first line; this is the
    backstop, and 7.4's session reports it as `invalid`, not as a
    failed save.
- **Save outcomes.** A write that landed with a failed re-read throws
  `AppSettingsStaleStoreError`, so 7.4's session reports `committed`
  and not a failed save. An empty list writes nothing.

### Model lists and overrides (C2)

- **Lists by id, in SQL.** `addFavoriteModel`, `removeFavoriteModel`,
  `addCustomModelId` and `removeCustomModelId`, each
  `(providerId, modelId, ctx)`, add or remove one id inside SQLite, as
  `upsertCachedModelCapabilities` (`providers.ts:68-92`) upserts one
  entry. Adding a present id and removing an absent one change nothing.
  Removing a custom id touches only `customModelIds`.
- **A custom id added under Embedding models** carries its `embedding`
  override in the same write (C2). `addCustomModelId` takes an optional
  override, for example `{ embedding: true }`, and sets those keys in
  `capabilityOverrides[modelId]` in the statement that adds the id.
  7.7's add under Embedding models passes it; the generation-side adds
  pass none.
- **Capability overrides.** `setCapabilityOverride` takes a provider
  id, a model id, and `{ set, remove }`. It sets keys, an explicit
  `false` included, and deletes keys. When the model's override object
  ends up empty it is deleted, never stored as `{}`. `matryoshkaDims` is
  stored deduplicated and sorted ascending. The click cycles canon gives
  each badge are 7.7's; the writer stores what it is handed.
- **Window overrides.** `setContextWindowOverride` takes a provider
  id, a model id and a token figure: it sets the figure, or deletes the
  key when the figure is `null`.
- **`clearDetectedContextWindow(providerId, modelId, ctx)`** deletes
  `cachedModels[i].capabilities.contextWindow` for that model and
  nothing else.

### Storing a fetched list, or a probed dimension (C1, C2)

- **`storeModelCatalog(providerId, { endpoint, models, fetchedAt }, ctx)`**
  stores one fetch and returns `landed` or `endpoint-changed` (C2).
  `endpoint` is the provider's `endpoint` field the list was fetched
  from, absent for a native provider that has none, and never the wire
  table's base URL the fetch resolved. `models` is the entries
  `normalizeModelCatalog` returns.
  - **The guard.** Before the statement is built it reads the stored
    element's endpoint from the store and compares the two sides
    through `normalizeEndpoint`. A difference returns
    `endpoint-changed` and writes nothing, so a fetch that outlives an
    endpoint change can't refill the cache the wipe just cleared. A
    missing endpoint normalizes to empty on both sides, or a native
    provider would never match. Otherwise the statement rebuilds the
    element only while its stored endpoint is still exactly the value
    read, so a change saved between the read and the write refuses
    too. Whether it matched is read back after the batch, since
    `runInTransaction` returns nothing. A provider no longer stored has
    no endpoint to match and reports `endpoint-changed`.
  - **The merge is in SQL, entry by entry.** Each fetched entry takes
    its detected capabilities, keeping the stored entry's
    `contextWindow`, `toolCalling`, `embedding` and `embeddingDim`
    where the fetched one has none (C1's keep-the-last-seen rule, in
    this one place). `embedding` is kept because the probe stores it
    with the dimension (`providers.ts:73`), and a probed model without
    it drops out of the embedder picker. After the write the list holds
    the fetched ids, and the stored entries whose id is among
    `customModelIds` as stored, and nothing else. Each fetched entry is
    written with `listed: true`, and each kept custom entry without it,
    even one an earlier fetch listed (C10). Merging in SQL is
    what keeps a dimension a probe stored meanwhile. `cachedAt` takes
    `fetchedAt` on every fetch that lands, one that lists nothing
    included.
- **The dimension writer gets the same guard.**
  `recordProviderEmbeddingDim` (`providers.ts:94-109`) takes the
  endpoint the probe ran against, compares both sides through
  `normalizeEndpoint` in JS, writes only while the row's stored
  endpoint is still the value read, and returns `landed` or
  `endpoint-changed`: a probe that outlives an endpoint change would
  otherwise put the old endpoint's dimension back, and nothing would
  probe again. It still throws on a provider the store doesn't hold
  (C7). It appends an entry for a model the cache doesn't hold and
  updates one it holds, and never sets `cachedAt` or `listed`, so an
  entry it appends never makes a list (C10).
- **Its caller reports the refusal.** `probeProviderEmbeddingDim`
  (`lib/actions/settings/embedder.ts:41-67`) passes the endpoint of the
  provider value it probed with, and on `endpoint-changed` returns a
  failure, never `ok`: a silent refusal would look like a stored
  dimension to the caller above it. The failure's kind is the plan's;
  7.12 rebuilds the function on its value form afterwards (C7, C11).

### The capability merge (C2)

- `resolveModelCapabilities` (`lib/ai/model-capabilities.ts:5-13`)
  returns the cached entry's capabilities with the model's override
  over them: an own key in the override wins, an explicit `false`
  included, and a key the override lacks inherits detection. A model
  with an override and no cached entry, a custom id among them,
  resolves to the override. An unknown provider, or a model with
  neither, resolves to `undefined` as today. The signature stays.
- Pre-flight's capability check (`lib/pipeline/runtime/preflight.ts:38-51`)
  reads through it, so an override reaches a chapter close's
  tool-calling gate with no change there.

### The unset profile (R8)

- `resolveModel` gains `no-model-selected` in `AppChainFailureKind`
  (`lib/ai/resolve-model.ts:32`): a narrative or assigned profile with
  no `modelRef` fails with it. The existing kinds keep their order:
  no profile, then a missing profile, then no model, then a missing
  provider.
- **The reader's copy and fix.** The exhaustive copy maps take the
  kind: `TURN_RESOLVER_COPY`, `PASS_RESOLVER_COPY`,
  `CLOSE_RESOLVER_COPY` and `FIX_LABEL`
  (`components/reader/system-entry-actions.tsx:98-130`), whose fix is
  `FIX_PROFILE`, the same as `profile-missing`'s, and
  `SUGGESTION_RESOLVER_COPY`
  (`components/reader/suggestion-failure.ts:8-13`). Their keys go in
  `locales/en/reader.json`. Story Settings' broken chain row reads the
  kind through a key template (`components/story-settings/models-panel.tsx:50`),
  so `storySettings:models.broken.no-model-selected` joins
  `locales/en/story-settings.json`. The fix lands where
  `profile-missing`'s does until 7.14 moves the landings.

### Redaction (C2, R5, R16)

In `lib/diagnostics/sinks/http-redaction.ts`:

- **The set only grows.** `setHttpCallKnownSecretValues`, which
  replaces the set wholesale (`:8-10`), goes. In its place
  `registerProviderSecrets(provider)`, exported from `lib/diagnostics`,
  takes a structural `{ apiKey, customHeaders? }` and adds to the set
  for the app session. A run on its snapshot (C4) keeps sending a key
  the user has since replaced, and that key stays hidden.
  `__resetHttpCallKnownSecrets()` empties it for tests; the app never
  calls it.
- **If 7.2 has landed,** `registerProviderSecrets` already exists: 7.2
  adds it over today's set when it lands first (C2). This slice keeps
  its name and signature and builds the grow-only set, the header names
  and the floor behind it.
- **Custom headers.** A registered header's name joins a set of names,
  compared ignoring case: `redactHeaders` hides the value of any request
  header so named, and `redactResponseHeaders` the value of any response
  header so named but `set-cookie`, whatever its length. The value joins
  the value-matching set only at 20 characters or more, the floor C2
  pins: a short value such as `true` would blank every header and URL
  parameter holding that word, and the substring pass would blank it in
  text. 20 sits above common header values (`application/json`,
  `text/event-stream`, a version date) and below the token shapes a
  proxy uses. A shorter value is hidden in a captured request or
  response by its header's name alone. A value behind a `Bearer `,
  `Basic ` or `Token ` prefix, in any casing, also registers the part
  after the prefix when that part, trimmed, clears the same floor
  (R3: a, Implementation notes).
- **The rehydrate registers every stored provider** through
  `registerProviderSecrets` (`lib/stores/app-settings/app-settings.ts:99,123`),
  so every write registers the keys and header values it stored.
- The stub registry (`lib/ai/stub/test-provider-registry.ts:8-12`),
  which passes the stored keys and the stubs' to the old setter, calls
  `registerProviderSecrets` for each stub provider only: the rehydrate
  registers the stored ones, and the registry never calls the reset.
  The tests that reset through the old setter move onto
  `__resetHttpCallKnownSecrets`:
  `lib/diagnostics/sinks/http-redaction.test.ts`,
  `http-call-sink.test.ts`, `lib/boot/rejection-handler.test.ts`,
  `lib/ai/model.test.ts` and `lib/actions/settings/providers.test.ts`.
- 7.2's catalog fetch and `Test`, 7.6's adapters and 7.12's embed and
  probe calls register the provider value they are handed through
  `registerProviderSecrets` before their first request (C2).

### Profiles (C2)

- **`createProfile(input, ctx)`** adds an agent profile from a name, an
  optional description and any optional fields, with no `modelRef`
  unless given (R8), and returns its id. Creation is immediate (R4).
- **`duplicateProfile(profileId, { name }, ctx)`** copies every field
  but `id`, `kind` and `name` under a fresh id. The copy is always an
  agent profile; a narrative source has no agent-only field to carry.
  The caller supplies the name, so its copy suffix is localized.
- **`deleteProfile(profileId, ctx)`** removes an agent profile and every
  assignment key that points at it in one transaction, and returns the
  agents it unset. The narrative profile is refused with nothing
  written; a missing id returns missing.
- **`upsertProfile` goes** (C2): it merges through `json_patch`, so it
  can't unset a field. It leaves `providers.ts:115-120` and both
  barrels (`lib/actions/settings/index.ts:18`, `lib/actions/index.ts:122`).
  It has no caller and no test today; `createProfile`,
  `duplicateProfile` and the session's profile patch are the writers.

### The narrative profile and the default provider (R20)

- `APP_SETTINGS_DEFAULTS.profiles` (`lib/db/app-settings/app-settings-defaults.ts:14`)
  holds one unset narrative profile: `kind: 'narrative'`, name
  `Narrative`, no `modelRef`, no settings. The store's default snapshot,
  a fresh singleton and a full settings reset all take it from there.
- **A stored row without one gets it before the store loads it,** inside
  the boot normalize's parse gate (C2). `runBootstrap`
  (`lib/boot/bootstrap.ts:143-174`) calls `normalizeAppSettingsRow`
  after crash recovery and before `rehydrateAppSettings`, where today
  it runs after a clean hydrate (`:158-172`). Its parse
  (`lib/actions/settings/normalize.ts:73-74`) becomes the gate: a row
  that parses gains the unset narrative profile in the `profiles` it
  writes when it holds no narrative element, and a row the schema
  rejects returns `skipped-corrupt` with nothing written, so the hydrate
  after it reports `config-corrupt` and the recovery screen still sees
  it. A failure of the normalize still never blocks boot.
- **The first provider added becomes the default when none is set.**
  `addProvider`'s statement sets `default_provider_id` to the new id
  when it is `NULL`. The insert is an exported op builder,
  `addProviderOps(provider)`, which `addProvider` runs, so 7.13's exit
  action composes the insert and this rule in its own transaction. It
  inserts the parsed value as given, `cachedModels` included, which is
  how onboarding stores a probed dimension (C7).

### Provider defaults (C10, R8, R25)

- **The type and an empty constant**, in `lib/ai/provider-defaults.ts`:
  `PROVIDER_DEFAULTS` is a partial record keyed by provider type.
  An entry holds the narrative's defaults, the agent profiles (name,
  description, defaults) and `defaultAssignments` from agent to profile
  name, per data-model's seed map. A role's defaults are a `modelId`
  and a partial of `ModelSettings`, derived from the settings schema's
  type and never a hand-written field list, so 7.6's rename flows
  through (C10). The constant ships as `{}`; 7.11 fills it.
- **The fetched-list predicate (C10, R25).** One exported function, for
  example `hasFetchedModelList(provider)`, in `lib/ai` beside the
  defaults: true when `cachedAt` is set and at least one cached entry
  carries `listed`, which `storeModelCatalog` sets on every entry its
  fetch listed, a custom id among them. A custom id alone never counts:
  it survives a cache clear, and a refresh keeps its entry unflagged
  even when the fetch lists nothing, so a fetch that listed nothing
  reads as unknown though it set `cachedAt`, and still does once a
  custom id it kept is removed. Neither does an entry a dimension probe
  appended: a probe appends, never sets the flag. An entry stored before the
  flag existed reads as unknown until the next refresh. 7.11's profile
  health, 7.14's picker mark and 7.13's banner read it, so a card and
  its picker agree; `resetProfiles` below reads it too.
- **The seed builder.** `buildProfileSeedOps` takes a provider value,
  with a table that defaults to `PROVIDER_DEFAULTS`, and returns the
  profile and assignment writes as `SqlOp[]` without running them
  (C10). It checks a default's model against `checkableModelIds`, beside
  the predicate in `lib/ai`: the value's cached entries flagged `listed`
  and its `customModelIds` when the predicate holds, none otherwise,
  so no caller derives the ids by hand:
  - An entry found: `profiles` becomes the narrative and the agent
    profiles under fresh ids, and `assignments` becomes the seeded
    matrix with names resolved to those ids. The narrative's defaults
    pass through `overrideSettingsOf('narrative', …)`
    (`lib/ai/model-settings.ts:30-40`), so an agent-only field never
    lands on it.
  - When those ids are non-empty, a default whose model id isn't among
    them seeds that profile with no `modelRef`; its other fields and
    its assignments stay. No ids is unknown, not wrong (R25): every
    default seeds as written.
  - No entry: one unset narrative profile and empty assignments.
  - An assignment that names a profile the entry doesn't hold throws:
    the table is code, so it's a programming error.
- **`resetProfiles(ctx)`** runs the builder against the stored default
  provider, then rehydrates. When the predicate holds for that
  provider, the ids are its cached entries flagged `listed` and its
  `customModelIds`, so the unflagged entry a removed custom id leaves
  behind doesn't count. Without a fetched list, after
  `Clear model cache` or an endpoint change, after a fetch that listed
  nothing, whether or not a custom id it kept has since been removed,
  and even once a probe has appended an entry, before any fetch or
  after one that listed nothing, there are no ids and the defaults
  seed as written, custom ids or not (R25). With no default provider
  it takes the no-defaults path, leaving the unset narrative profile
  R20 guarantees. When the type has an entry, the seed points at the
  provider, so the write carries the commit's in-batch guard: a default
  provider the row has lost since the store's read refuses with
  `AppSettingsStaleReferenceError`, nothing written, after the store
  re-reads. It reports which path ran and the source type, for 7.11's
  dialog.

### Piggyback's switch (R19)

- `resolvePiggybackFires` (`lib/pipeline/definitions/per-turn-piggyback.ts:57-63`)
  reads the story's `piggybackMode` alone. The capability argument goes
  from it and from both callers: `per-turn.ts:157-173`, whose narrative
  capability read exists only for it, and the fallback resolver's
  `when`, with `resolveNarrativeCapabilities`
  (`per-turn-piggyback.ts:757-778`).
- Test fixtures that set the flag drop it (`per-turn.test.ts`,
  `per-turn-piggyback.test.ts`, `lib/ai/model-capabilities.test.ts`).
- The dev seed loses the flag (`lib/db/devtools/seed-dataset.ts:2143-2147`).
- **The E2E helper.** `disablePiggybackCapability`
  (`e2e/harness/seed.ts:765-778`), which cleared the flag, goes. Its
  three callers (`classifier.spec.ts:36`, `suggestions.spec.ts:260`,
  `structured-force-on.spec.ts:39`) turn piggyback off through the
  story's mode instead, with `setPiggybackMode` (`seed.ts:375-379`) or
  a helper beside it that sets every seeded story's mode.
- **Text that still names the flag:** the mock LLM's
  (`scripts/mock-llm/completions.ts:110-114`, `server.ts:14`,
  `respond/tagged-block.ts:19`, `README.md:234`, and the test name at
  `server.test.ts:445`), the `piggybackFires` description in
  `lib/prompts/templateContextMap.ts:385`, and the comments at
  `per-turn.ts:155-159`, `seed.ts:376-377` and
  `e2e/tests/suggestions.spec.ts:98-99`.

### Callers moved (C2)

- **The interim form** (`components/compounds/provider-setup-form.tsx`):
  - Its field save (`:53-57`) calls `updateProvider` with `set`.
  - Its `Fetch models` (`:66-91`) fetches with the stored provider
    value, not its typed fields (C3's refresh rule), and stores through
    `storeModelCatalog` with that value's `endpoint`. `endpoint-changed`
    returns the form to idle, with no failed state and no log: the fetch
    was superseded, not failed. A fetch failure shows the failed state,
    and so does a write that fails outright, since the list isn't on
    disk; a write that landed with the store left stale
    (`AppSettingsStaleStoreError`) returns it to idle, as `superseded`
    does (C1, C2). It
    keeps today's two-argument `normalizeModelCatalog` until the meet
    below. If 7.2 has landed, the form already calls 7.2's manual
    refresh, which moves as below.
  - Its custom-id add (`:181-194`) calls `addCustomModelId`, which also
    ends its unchecked append.
- **Story Settings · Models** (`components/story-settings/models-panel.tsx:108-129`):
  the favourite toggle calls `addFavoriteModel` or `removeFavoriteModel`
  by the row's current state, and the custom add calls
  `addCustomModelId`. The custom add keeps its listed-id guard
  (`providerListsModel`, `:121`): a model the provider already lists is
  selected without a write, which the
  `AddListedModelPinsWithoutWriting` story pins.
  `toggledFavoriteIds` and `appendedCustomModelIds`
  (`models-panel-state.ts:100-121`) go with their tests.

### Second to land with 7.2 (C1)

If [Slice 7.2](./02-provider-catalogs-cors.md) has landed when this
slice does:

- `normalizeModelCatalog` (`lib/ai/catalog.ts:59-79`) becomes
  detected-only: it maps a fetch to detected entries and takes no
  stored list to spread. Its doc comment telling callers to store
  `false` to turn a flag off goes. Retention is `storeModelCatalog`'s
  alone from here.
- 7.2's manual refresh, `refreshProviderCatalog`, and the launch
  refresh write through `storeModelCatalog` with the provider's
  `endpoint` field they fetched from, in the same change. Any merge 7.2
  kept beside the refresh until then goes.
- The catalog fetch and `Test` send the provider value's
  `customHeaders`.
- `registerProviderSecrets` is 7.2's function, kept (Redaction above).

If 7.2 lands second, these are its.

### Canon and comments (C12)

The canon batch lands R4, R5, R8, R16, R18, R19, R20 and R25. This
slice's PR makes the edits no ruling lists:

- `generation-pipeline.md → Config pre-flight validation`: a resolved
  profile with no model selected fails pre-flight as
  `no-model-selected`.
- `reader-composer.md → Error surface`: a row for a profile with no
  model selected, `Fix profile` · `Retry` · `Dismiss`.
- `observability.md → Header redaction`: a custom header's value joins
  the value set at 20 characters or more, if the batch left the floor
  out. R5's edit carries the grow-only set and hiding by name.
- Stale code comments: `json-write.ts:17-19`, whose "no nullable field"
  note becomes the removal mechanism; `providers.ts:56-57`; the R19
  comments above; and the boot normalize's notes
  (`bootstrap.ts:159-161`, `normalize.ts:57-65`), rewritten for its new
  place before the first load.

## Scope: out

- The save session, its sections, dirty and invalid tracking and the
  navigate-away guard; the provider cards, the add step, the control
  for `Set as default` and the refresh control; the interim picker no
  longer writing the default provider (`providers.ts:156`); retargeting
  the reader's config fix links to `tab=profiles`:
  [Slice 7.4](./04-app-settings-shell-session.md).
- The run's settings snapshot, the leave rule and the mid-run key
  replacement test (C4): [Slice 7.15](./15-run-settings-leave-rule.md).
  This slice makes the set grow; 7.15 proves the run's old key stays
  hidden.
- The fetchers, `lib/ai/provider-wire.ts`, `refreshProviderCatalog` and
  the launch refresh, `testProvider` and its key-check routes,
  `BUILT_PROVIDER_TYPES` and the per-auth-placement redaction suite:
  [Slice 7.2](./02-provider-catalogs-cors.md). Only the meet above is
  shared.
- Sending custom headers on generation calls:
  [Slice 7.6](./06-provider-adapters.md); on embed and probe calls, the
  probe's value form, its per-endpoint dedupe key, the batch limit's
  reader and the default-embedder card's merge read:
  [Slice 7.12](./12-provider-embedding-embedder-block.md).
- Provider deletion: `inspectProviderDeletion`, `deleteProvider`, the
  blocker and impact dialogs on the provider card's `⋯` menu, a deleted
  provider's unsaved edits leaving the Providers session, and the
  deletion half of the Definition of done's E2E:
  [Slice 7.14](./14-story-overrides-fix-actions.md).
- The badges, their click cycles, the window chip, the remove control
  on custom ids (R23) and the Embedding models add that passes
  `embedding`: [Slice 7.7](./07-model-lists-capability-editors.md).
- The Profiles tab, the model settings form, `PROVIDER_DEFAULTS`'
  entries, `profileProblemsOf`'s empty-list rule (R25), the reset
  dialog, removing the interim picker, `quickWireModel` and
  `setAssignments`: [Slice 7.11](./11-profiles-model-settings-form.md).
- The model picker's badges read through the merge
  (`components/story-settings/models-panel-state.ts:58-75`), its
  embedding-only filter (R26) and the reader's fix landings:
  [Slice 7.14](./14-story-overrides-fix-actions.md).
- Story Settings' embedder block, which reads capabilities through the
  merge: [Slice 7.16](./16-story-embedder-block.md).
- Onboarding's exit action, its single-model pick and the probed
  dimension it puts in the inserted provider value (C7, C10):
  [Slice 7.13](./13-onboarding-banners.md).
- The default story settings operation, the lore-cap column, the
  piggyback panel and the per-model record: Milestone 7c.
- The appearance and language setters: 7.9 and 7.10.
- `ModelSettings`' fields and the `thinking` rename: 7.6 owns
  `model-settings-schema.ts` (C11). The stale timeout comment at its
  `:11` is [Slice 7.1](./01-sdk-v7-abort-contract.md)'s, which lands
  that one line first.

## Acceptance criteria

Every vitest file below runs with `pnpm vitest run --project unit`
followed by its path. Where a criterion names `providers.test.ts`, the
case may sit in the test file of the module that implements it
instead: `commit-ops.test.ts`, `catalog-store.test.ts`,
`model-lists.test.ts`, `model-overrides.test.ts`,
`element-patch.test.ts` or `persist.test.ts`, all in
`lib/actions/settings/` (Implementation notes).

**Schema.**

- `lib/db/app-settings/app-settings-schema.test.ts`: a provider holding
  `customHeaders`, `embedBatchTokenLimit` and `capabilityOverrides`
  parses; header names `X-Key` and `x-key` together fail, and so do an
  empty name, `X Key` and `X-Key:`; each name a browser request drops
  fails in two casings, as do names starting `Proxy-` or `Sec-`, while
  `Authorization`, `X-Proxy-Auth` and `X-Api-Key` parse; a profile
  without `modelRef` parses.
- `grep -rn "taggedBlockReliable" lib app components hooks e2e scripts`
  prints nothing.

**Patch writers.**

- `lib/actions/settings/providers.test.ts`: removing `endpoint`,
  `customHeaders` and `embedBatchTokenLimit` leaves each absent from
  the row and from the store after a fresh rehydrate (Definition of
  done, Writes).
- Same file: a `remove` naming a required key, cast past its type, a
  `set` with an unknown key, and a `set` of `customHeaders` holding a
  name a browser request drops each throw before any SQL, and the row
  is byte-identical after. Deleting the JS parse turns the first red.
- Same file: `customHeaders` set to `{ A, B }` and then to `{ A }` reads
  back as exactly `{ A }`.
- `lib/actions/settings/__tests__/patch-keys.typecheck.ts` (new) holds
  a `@ts-expect-error` line for a provider `remove` naming `apiKey`, a
  provider `set` naming `favoriteModelIds`, one naming `cachedModels`,
  a profile `remove` naming `kind`, and a role default in a
  `PROVIDER_DEFAULTS` entry naming a key `ModelSettings` lacks, so
  `pnpm typecheck` fails if the key types loosen.
- `grep -rln "cachedModels" lib components app hooks --include=*.ts --include=*.tsx`,
  test and story files aside, lists only files under
  `lib/actions/settings/`, the schema
  (`lib/db/app-settings/app-settings-schema.ts`), the dev seed
  (`lib/db/devtools/seed-dataset.ts`) and these readers, none of which
  writes the cache: `lib/ai/catalog.ts`, `lib/ai/model-capabilities.ts`,
  the fetched-list predicate's file,
  `components/compounds/embedder-default-card.tsx`,
  `components/compounds/provider-setup-form.tsx` and
  `components/story-settings/models-panel-state.ts`.
- `lib/actions/settings/commit-ops.test.ts` (new): a profile's
  `customJson` of `{ a: null, b: { c: 1 } }` reads back exactly, and a
  second set of `{ b: {} }` reads back as exactly `{ b: {} }`.
- `commit-ops.test.ts`: a rehydrate that fails after the write makes
  the call throw `AppSettingsStaleStoreError`, with the assertion
  checking the error's `name`, and the row holds the write.
- `providers.test.ts`: the same for the immediate writers (C2):
  `addProvider`, `addFavoriteModel` and a `storeModelCatalog` that
  lands each throw `AppSettingsStaleStoreError`, checked by `name`, and
  the row holds the write.

**Endpoint and the model cache.**

- `providers.test.ts`: changing `http://x/v1` to `http://x/v1/ ` keeps
  `cachedModels` and `cachedAt`; changing it to `http://y/v1`, or
  removing it, clears both and keeps `contextWindowOverrides`,
  `capabilityOverrides`, `customModelIds` and `favoriteModelIds`
  (Definition of done, Writes).
- Same file: with the row's endpoint changed to `http://y/v1` in SQL
  and the store left holding `http://x/v1`, a patch setting
  `http://x/v1/` still clears the cache. Removing the statement's raw
  endpoint check turns it red.
- `lib/ai/endpoint.test.ts` (new): a table of endpoints (surrounding
  spaces, a tab and a newline, one and several trailing slashes, empty,
  missing) through `normalizeEndpoint`, the one normalizer both guarded
  writers and the wipe call, each matching canon's
  `(endpoint ?? '').trim().replace(/\/+$/, '')`.
- `lib/ai/truncation-check.test.ts`: after `clearTruncationNotices('p1')`
  a second suspected truncation on `p1` notifies again and one on `p2`
  still doesn't.
- `providers.test.ts`: an endpoint change and `clearModelCache` each
  clear that provider's dedupe entries and no other's.

**Session operations.**

- `commit-ops.test.ts`: a provider patch, a profile patch and two
  assignment slots land in one `runInTransaction` call followed by one
  rehydrate.
- Same file: with `suggestion` reassigned in the row after the draft
  was read, committing a `classifier` op leaves `suggestion` as the row
  holds it.
- Same file (Definition of done, Profiles): `deleteProfile` on a
  profile assigned to `classifier` and `suggestion`, then a commit
  whose ops change only `lore-mgmt`, leaves both unset.
- Same file: an op naming an absent provider, an absent profile, an
  assignment to an absent profile, and a `modelRef` naming an absent
  provider each throw `AppSettingsStaleReferenceError` from the JS
  check, checked by `name`, and leave the row unchanged.
- Same file: a profile removed from the row in SQL after the store was
  read, the store left holding it, makes a commit assigning a slot to
  it throw `AppSettingsStaleReferenceError` (checked by `name`) with
  the row unchanged, and after the throw the store no longer holds that
  profile. Removing the in-batch guard turns it red; removing the
  rehydrate before the throw turns the store assertion red.
- `patch-keys.typecheck.ts` also holds a record keyed by
  `AppSettingsOp['kind']` with exactly the three kinds, each a
  provider patch, a profile patch or a slot write, checked with
  `satisfies`: `pnpm typecheck` fails if a kind is added or removed.
  None of the three adds or removes an array element.

**Model lists and overrides.**

- `providers.test.ts`: two concurrent `addFavoriteModel` calls for
  different ids both land; adding a present id and removing an absent
  one leave the row unchanged; the same for custom ids.
- Same file: `addCustomModelId` with `{ embedding: true }` stores the id
  and `capabilityOverrides[id].embedding` in one `runInTransaction`
  call, and `resolveModelCapabilities` then reads `embedding: true` for
  it.
- Same file: an override of `toolCalling: false` over a detected `true`
  stores `false`; removing an override's last key leaves no entry for
  that model in `capabilityOverrides`; `setContextWindowOverride` with
  `null` deletes the key; `clearDetectedContextWindow` removes only
  `contextWindow` from that model's cached capabilities.
- `grep -rn "toggledFavoriteIds\|appendedCustomModelIds" components lib`
  prints nothing.
- `grep -rn "updateProvider(" components app hooks` finds only the
  interim form's field save.
- `pnpm test:run` passes the `AddListedModelPinsWithoutWriting` story
  in `components/story-settings/models-panel.stories.tsx`: the custom
  add keeps its listed-id guard.
- In `provider-setup-form.tsx`, the `Fetch models` handler's
  `endpoint-changed` branch (7.2's `superseded` result, if 7.2 has
  landed) and a thrown `AppSettingsStaleStoreError` set the idle state
  and call no logger; the fetch's own failure and a write that fails
  outright set `failed`.

**Storing a fetched list, or a probed dimension.**

- `providers.test.ts`: a list fetched from `http://x/v1` reports
  `landed` while the stored endpoint is `http://x/v1/`, and
  `endpoint-changed` with the row untouched while it is `http://y/v1`;
  a provider with no endpoint accepts a list fetched with none; a
  provider no longer stored reports `endpoint-changed`.
- Same file: with the row's endpoint changed in SQL after the store was
  read, the store left stale, `storeModelCatalog` reports
  `endpoint-changed` and the cache is untouched. Removing the
  statement's exact match turns it red.
- Same file: with `m1` stored with a `contextWindow`, a `toolCalling`,
  `embedding: true` and an `embeddingDim`, a fetch listing `m1` bare
  keeps all four; one publishing a new window and `toolCalling: false`
  replaces those two and keeps the other two; a custom id's stored
  entry survives a fetch that doesn't list it; a listed model the fetch
  drops is gone.
- Same file: a fetch writes `listed: true` on each entry it lists, a
  custom id among them, and none on a custom-only entry it keeps, even
  one an earlier fetch flagged; a probe keeps a listed entry's flag and
  appends its own entry without one.
- Same file: a `storeModelCatalog` and a `recordProviderEmbeddingDim`
  for another model, a custom id or one the fetch lists, run
  concurrently, both land. Moving the merge out
  of SQL turns it red.
- Same file: `recordProviderEmbeddingDim` handed an endpoint the row no
  longer holds writes nothing and reports `endpoint-changed`.
- Same file: with `cachedAt` set, `recordProviderEmbeddingDim` updates
  an entry the cache holds and appends one for any id it doesn't, with
  no `listed` flag and `cachedAt` as it was. After a fetch that listed
  nothing, a probe of a non-custom id appends its entry unflagged and
  the predicate stays false.
- `lib/actions/settings/embedder.test.ts`: a probe whose stored
  endpoint changes while it runs returns `ok: false` and stores no
  dimension; once a fetch has landed, a probe of a non-custom id the
  cache doesn't hold returns `ok` and stores its dimension.

**The capability merge.**

- `lib/ai/model-capabilities.test.ts`: an override's `false` beats a
  detected `true` (Definition of done, Writes); a key the override
  lacks inherits; a custom id with only an override resolves to it; an
  unknown provider resolves to `undefined`.
- `lib/pipeline/runtime/preflight.test.ts`: a chapter close whose
  `lore-mgmt` model is detected `toolCalling: true` with an override of
  `false` fails with `tool-calling-off`; without the override it passes
  (Definition of done, Writes).

**The unset profile.**

- `lib/ai/resolve-model.test.ts`: a narrative profile and an assigned
  agent profile without `modelRef` each fail with `no-model-selected`
  and their target.
- `components/reader/system-entry-actions.test.tsx`: a turn's, a
  pass's and a close's `no-model-selected` entry each render its copy
  and `Fix profile`; `components/reader/suggestion-failure.test.ts`
  the strip's copy.
- `pnpm typecheck` passes, which the exhaustive maps make the check
  that no map lacks the kind.
- `locales/en/story-settings.json` holds
  `models.broken.no-model-selected`, which the key template at
  `models-panel.tsx:50` reads and no typecheck catches.

**Redaction.**

- `lib/diagnostics/sinks/http-redaction.test.ts`: a key registered and
  then absent from a later registration is still redacted; a header
  named `X-Proxy-Auth` with value `abc` is hidden in captured request
  headers, and so is one named `x-proxy-auth`, and in captured response
  headers too, `set-cookie` passing as sent, while `abc` elsewhere
  passes; a 20-character header value is redacted in another header and
  by the substring pass in text, and a 19-character one isn't; a
  header value `Bearer <token>`, `basic <token>` or `TOKEN <token>`
  with a 20-character token leaves the token redacted alone in text, a
  URL parameter and a response header of another name, and the whole
  value still redacted, while a 19-character token, trimmed, stays
  unregistered; `__resetHttpCallKnownSecrets` empties both sets.
- `lib/stores/app-settings/app-settings.test.ts`: a hydrate holding
  key `K1`, then one holding `K2` in its place, leaves both redacted.
  `providers.test.ts`: the same through `updateProvider`.
- `lib/diagnostics/sinks/http-call-sink.test.ts`: a captured request
  carrying a registered custom header, and a response echoing it,
  record its value as `***`
  (Definition of done, No key in the call log, at the sink).
- `grep -rn "setHttpCallKnownSecretValues" lib app components hooks scripts e2e`
  prints nothing.
- `grep -rln "__resetHttpCallKnownSecrets" lib app components hooks`
  lists only `http-redaction.ts`, the `lib/diagnostics` barrel and test
  files.
- `lib/actions/settings/rehydrate-invariant.test.ts` (new) runs a table
  of writers on a test database. Each leaves the store equal to a fresh
  parse of the row, and every provider writer leaves each stored key
  and long header value redacted. Deleting the rehydrate from one
  writer turns it red.
  - In the table: every writer this slice adds or changes, the ones the
    barrel keeps while they last (`addProvider`, `setDefaultProvider`,
    `setAssignments`, `quickWireModel`), and the embedder, appearance
    and diagnostics setters (`setEmbedderDefaults`,
    `setAppearanceThemeId`, `setReaderRailCollapsed`,
    `setDiagnosticsEnabled`, `setDebugLevelEnabled`), which write the
    same row. The two probes are in it too, run with an injected stub
    test function, since their default probes the network.
  - Excluded, by name: `normalizeAppSettingsRow`, which writes at boot
    before the first load and by design never rehydrates;
    `resetAppSettings`, the recovery screen's reset, which returns its
    hydrate result rather than throwing; and the op builders
    (`addProviderOps`, `buildProfileSeedOps`), which write nothing.
  - A function the `lib/actions/settings` barrel exports that is in
    neither list fails the test, so a setter a later slice adds there
    (7.9's, 7.10's) joins the table.

**Profiles.**

- `lib/actions/settings/profiles.test.ts` (new): `createProfile` adds
  an agent profile without `modelRef` and returns its id;
  `duplicateProfile` copies every field under a new id as an agent
  profile; `deleteProfile` removes an agent profile and both of its
  assignments in one write, refuses the narrative profile with the row
  unchanged, and reports a missing id.
- `grep -rn "upsertProfile" lib app components hooks` prints nothing.

**The narrative profile and the default provider.**

- `lib/db/app-settings/app-settings-defaults.test.ts`: the defaults hold
  exactly one profile, of kind `narrative`, without `modelRef`.
- `lib/actions/settings/normalize.test.ts`: a row with `profiles: []`
  gains one unset narrative profile; a row with a narrative profile
  keeps its profiles; a row the schema rejects returns
  `skipped-corrupt` and is untouched.
- `lib/boot/bootstrap.test.ts`: a row with `profiles: []` boots to a
  store holding one unset narrative profile; an unparseable `profiles`
  column is left as it is and the boot reports `config-corrupt`.
- `lib/boot/bootstrap-order.test.ts`: `normalizeAppSettingsRow` runs
  before `rehydrateAppSettings`.
- `providers.test.ts`: the first `addProvider` sets the default, a
  second leaves it, and one with providers but a `NULL` default sets
  it; a provider value inserted with a cached `embeddingDim` reads it
  back.

**Provider defaults.**

- `lib/actions/settings/provider-defaults.test.ts` (new), against a
  fixture table: an entry seeds the narrative and agent profiles under
  fresh ids and the matrix by name; a default whose model a provider
  value's fetched list lacks seeds that profile without `modelRef`; a
  value with no fetched list seeds every default as written (R25); a
  type with no entry seeds one unset narrative profile and no
  assignments; an assignment naming an unknown profile throws; building
  the ops writes nothing until they run.
- Same file: `resetProfiles` re-seeds from the default provider's
  flagged and custom ids and replaces both columns; after
  `clearModelCache`, with a custom id still stored, it seeds every
  default as written, and so it does after `clearModelCache` then a
  `recordProviderEmbeddingDim`, and after a `storeModelCatalog` of a
  fetch that listed nothing, a landed probe after it or not; with no
  default provider it takes the
  no-defaults path; a default provider the row has lost behind the
  store refuses with `AppSettingsStaleReferenceError`, nothing written.
- `lib/ai/provider-defaults.test.ts` (new), `checkableModelIds` (none
  without a fetched list, else the flagged and custom ids) and the
  fetched-list predicate (C10) on provider values: false with `cachedAt`
  unset; false with `cachedAt` set and no cached models; false with
  `cachedAt` set and only unflagged entries, a custom id's, a probe's or
  one stored before the flag; true with `cachedAt` set and one entry
  flagged `listed`, one whose id is also a custom id included;
  `cachedAt: 0` counts as set.
- `providers.test.ts`, the predicate through the writers: true after a
  `storeModelCatalog` that lands a list naming any id, a custom id
  included; false after a `storeModelCatalog` of a fetch that lists
  nothing, which sets `cachedAt` and keeps a custom id's entry, and
  still false once that custom id is removed, or once a custom id
  probed after it is removed; false after
  `clearModelCache`, and still false after a
  `recordProviderEmbeddingDim` that follows it, with `cachedAt` unset;
  false again after an endpoint wipe. `lib/ai` exports it, and
  `grep -rn "cachedAt" components app hooks --include=*.tsx --include=*.ts`,
  test and story files aside, prints nothing: the rule lives in the
  predicate alone.
- `PROVIDER_DEFAULTS` is `{}`.

**Piggyback's switch.**

- `lib/pipeline/definitions/per-turn-piggyback.test.ts`:
  `resolvePiggybackFires` is true exactly when `piggybackMode` is
  `on`, whatever the narrative model.
- `pnpm test:e2e -- classifier.spec suggestions.spec structured-force-on.spec`
  passes, with piggyback off through the story's mode.
- `scripts/mock-llm/server.test.ts` passes.
- `grep -rn "flagged reliable\|disablePiggybackCapability" lib e2e scripts`
  prints nothing.

**If 7.2 has landed.**

- `lib/ai/catalog.test.ts`: `normalizeModelCatalog` returns detected
  entries only and takes no stored list (`pnpm typecheck`), and
  `grep -rn "turn a flag off" lib/ai` prints nothing.
- 7.2's refresh tests assert that `refreshProviderCatalog` stores
  through `storeModelCatalog`: a fetch that outlives an endpoint change
  stores nothing, and a refresh after a probe keeps the probed
  `embedding` and `embeddingDim`.
- 7.2's captured-request tests for the catalog fetch and `Test` assert
  a provider's custom header goes out, and its registration tests call
  `registerProviderSecrets`.

**Gates.**

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`,
  `pnpm compiler:check`, `pnpm test:run` (the unit and Storybook
  projects) and `pnpm lint:docs` pass on the branch's tip.

**With Milestone 7b** ([Milestone 7b →
C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)). If
[Slice
7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md) has
landed: `lib/diagnostics/index.ts` keeps its exports beside this slice's
secret-registration ones; `http-call-sink.test.ts` keeps its cap and
eviction cases beside this slice's custom-header case;
`lib/ai/transport/fetch.ts` still marks a native streamed call as not
captured and still hands the thrown error to the sink; and `per-turn.ts`
still declares its anchor mode. Both slices' tests pass after the
rebase.

**With Milestone 7c** ([Milestone 7c →
C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
If [Slice
7c.4](../../07c-story-settings-memory-engine/slices/04-bundled-pack-guard.md)
has landed: this slice's `piggybackFires` wording goes into the entry
as 7c.4 restructured it, with no `required` line, and any variable this
slice adds to a template's context is declared in `TEMPLATE_VARIABLES`,
so CI's zero-issue check on the bundled pack passes. If [Slice
7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
has landed: the config schema, the defaults and the store keep
`closeLoreCreateCap` as a top-level key beside this slice's provider
and profile shapes, with its default and its store fields;
`scripts/mock-llm/completions.ts` keeps the request's task in the log
entry it builds and the reworded lane comment at `:141`; and
`e2e/harness/seed.ts` keeps `setProfileCloseShape` and
`setCloseLoreCreateCap`. If [Slice
7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
has landed: `lib/ai/index.ts` keeps `countPromptText` and
`countStructuredPrompt` beside this slice's exports, and
`templateContextMap.ts` keeps 7c.6's six `classifierContext`
descriptions beside this slice's `piggybackFires` wording. If [Slice
7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
has landed: `per-turn.ts` keeps `chapter-summary-regen` in its
`blockedBy` (`:612` today), and `per-turn.test.ts` its assertion of that
array; and this slice adds `no-model-selected` to 7c.7's
`SUMMARY_REGEN_RESOLVER_COPY` (`components/chapters/run-summary-regen.ts`),
with a line saying lore-mgmt's profile has no model, as it adds the
kind to the reader's maps, so `pnpm typecheck` passes. The other
slice's tests pass after the rebase.

## Tests

- **Unit (vitest, test database).** The bulk. Every writer runs
  against `createTestDb` and asserts the row and the store; the SQL
  merges and guards are the risk, so each guard and merge gets a
  concurrent or interleaved case, as the dimension tests do today
  (`providers.test.ts:67-93`). An interleaved case changes the row in
  SQL between the store read and the commit and leaves the store
  stale. New files: `commit-ops.test.ts`, `profiles.test.ts`,
  `provider-defaults.test.ts`, `rehydrate-invariant.test.ts`,
  `lib/ai/endpoint.test.ts` and `lib/ai/provider-defaults.test.ts`
  (the predicate, on values alone).
- **Mutation checks.** Green isn't covered in this repo. Mutate and
  restore by copying the file aside: the JS parse before SQL, the
  statement's exact endpoint match in both guarded writers, the wipe's
  raw endpoint check, the in-SQL catalog merge, the commit's in-batch
  reference guard and the rehydrate before its throw, the grow-only
  set, the per-slot assignment write, the dimension writer leaving
  `cachedAt` alone, and the boot insertion's order. Each must turn its
  test red.
- **Component.** The reader's copy through
  `system-entry-actions.test.tsx` and `suggestion-failure.test.ts`. No
  new story: the slice builds no component. The Story Settings models
  panel's stories run unchanged in the Storybook project, the listed-id
  guard's among them.
- **E2E.** None new; the slice is `lib/`. The three specs whose helper
  changes run as the R19 criterion says.

## Open questions

None open. The four this doc raised (removing a custom id, the
narrative profile's id, size, and the interim form after a thrown
write) are answered under Implementation notes.

## Implementation notes

**Developer decisions.**

- **Custom header values are printable ASCII (D1).**
  `providerInstanceSchema` refuses a `customHeaders` value holding
  anything outside 0x20–0x7E and tab; leading and trailing spaces stay
  allowed, since fetch strips them on send. `Headers.set` throws on CR,
  LF, NUL and anything above U+00FF (verified on Node 24), and
  Android's OkHttp is read as ASCII-only (not verified on a device), so
  a stored bad value would fail every call to that provider. The clause
  is in the `customHeaders` comment under
  [`data-model.md → App settings storage`](../../../../data-model.md#app-settings-storage).
- **The trimmed-key triage item folded in (D2).** fetch strips a header
  value's whitespace, so a key stored with spaces went out in a form
  the set didn't hold. `registerProviderSecrets` registers each key,
  and each header value of 20 characters or more, in four forms: raw
  (what a URL parameter carries), with HTTP whitespace (space, tab, CR,
  LF) stripped from the end (what follows a `Bearer ` prefix), stripped
  from both ends (a whole header value), and JS-trimmed (what a server
  that trims Unicode whitespace may echo in a body). The floor and the
  empty-key skip read the JS-trimmed length. Trimming at save was
  rejected: the store would differ from the row. The item left
  `triage.md` in this slice's PR.
- **The interim form after a thrown write (D3, Open question 4).** A
  write that fails outright shows `failed`, since the list isn't on
  disk; `superseded` and `AppSettingsStaleStoreError` show idle, as
  7.2's criteria 20 and 23 have it. The scope and acceptance above say
  so.
- **The catalog guard compares the endpoint only (Q4).** A key change
  while a catalog fetch runs doesn't supersede `storeModelCatalog`'s
  write. Accepted downside: a catalog that varies by key (NanoGPT's
  account selection) can store the previous key's list until the next
  refresh.
- **One applied value pairs a patch with its element (a deviation from
  the plan's Interface).** `applyProviderPatch` and `applyProfilePatch`
  return one opaque value (`AppliedProviderPatch`,
  `AppliedProfilePatch`) carrying the parsed element with the patch it
  came from, and `providerPatchExpr` and `profilePatchExpr` take that
  value, so a caller can't pair a patch with an element it didn't
  produce. The plan passed the two separately, an invariant kept by
  convention, which
  [`code-conventions.md → Type design`](../../../../code-conventions.md#type-design)
  rules out. The slice review applied the same rule to the cache wipe:
  `applyProviderPatch` decides it from the element it patches and the
  applied value carries it, so `providerPatchExpr` takes that value
  alone. No behaviour changed.
- **Q6 (b) and Q7 (ii) were dropped (Q21).** Once Q10 (c) made them
  unnecessary, the dimension writer's skip and its `not-listed` result
  went (developer, 2026-12-05): a probe appends, never sets the flag.
- **A fetched list is an entry its fetch flagged (Q10 (c)).** A
  `cachedModels` entry carries `listed: true` (`z.literal(true)`) when
  a catalog fetch listed its id: `storeModelCatalog` sets it on every
  entry its fetch lists, a custom id among them, and afresh on each
  landed refresh. An entry kept only as a custom id, and one a probe
  appended, carry none. `hasFetchedModelList` is `cachedAt` set and at
  least one flagged entry; it no longer reads custom ids, so a fetch
  that listed nothing stays unknown after a custom id it kept is
  removed. No migration and no boot rewrite: an entry stored before the
  flag reads as unknown until the next refresh. `data-model.md`'s
  entry shape and predicate, C10 and the scope above carry it.
- **Onboarding's insert carries the flag (Q11).** Within the app the
  flag comes only from a catalog fetch's listing: through
  `storeModelCatalog`, or onboarding's insert of the list it fetched.
  7.13 builds the value it inserts with `listed: true` on every entry
  its fetch listed and `cachedAt` at the fetch's time, and inserts it
  through `addProviderOps` in its own transaction. C10 and
  [Slice 7.13](./13-onboarding-banners.md) say so.
- **Registered header names hide response headers too (developer, on
  CodeRabbit's response-header thread on #855).** A registered custom
  header's name hides that header's value in a captured request
  (`redactHeaders`) and in a captured response
  (`redactResponseHeaders`), names compared ignoring case; a response's
  `set-cookie` still passes as sent.
  [`observability.md → Header redaction`](../../../../observability.md#header-redaction)
  says so. A custom header named `Content-Type` hides that header both
  ways for the session.
- **`RoleDefaults` is `{ modelId: string } & ModelSettings`.**
  `data-model.md`'s Reset-to-defaults sketch says so now, in place of a
  `Pick` that named `reasoning`. It names no field, so 7.6's rename
  needs no edit here.
- **Header names desktop drops are refused (slice review, R2: a).**
  `providerInstanceSchema` refuses a `customHeaders` name that a browser
  `Request`, as Electron's renderer builds the catalog fetch and
  `Test`, drops without an error, so desktop would send every call
  without it while Android probably sent it. One rule on both
  platforms; no migration, since the field is new and no seed, fixture
  or mock carries such a name. The names are the Fetch spec's
  forbidden request-header names (its list as of 30 November 2026, 21
  names), any starting `Proxy-` or `Sec-`, and two Chromium also
  drops: `User-Agent` and `Access-Control-Request-Private-Network`. A
  probe on Electron 41.2.2 dropped every one of them, and kept
  `Authorization`, `X-Proxy-Auth`, `X-Api-Key`, `Content-Type`,
  `Proxy` and `Access-Control-Request-Local-Network`. The last added
  name is provisional (coordinator, beside the developer's R2). The
  spec's value-dependent rule (`X-HTTP-Method`,
  `X-HTTP-Method-Override` and `X-Method-Override` naming `CONNECT`,
  `TRACE` or `TRACK`, which the probe saw dropped too) isn't a name
  rule and stays out. An Electron main-process transport
  (`net.fetch`) would send these names, and the rule would then need
  relaxing.
- **A prefixed custom header's token registers too (slice review, R3:
  a).** `registerProviderSecrets` also registers the part after a
  `Bearer `, `Basic ` or `Token ` prefix, matched in any casing on the
  value with HTTP whitespace stripped, when that part, trimmed, is 20
  characters or more, beside the whole value and its D2 forms. Before,
  a proxy token set as `Authorization: Bearer <token>` stayed in clear
  when a server echoed it alone in error text, a URL parameter or a
  response header of another name.
  [`observability.md → Header redaction`](../../../../observability.md#header-redaction)
  says so.

**Settled during execution.**

- **The seed reads flagged and custom ids.** With a fetched list, a
  default's model is checked against the cached ids flagged `listed`
  and `customModelIds`, so a removed custom id's leftover entry doesn't
  count (a consequence of Q10). `checkableModelIds` in `lib/ai` derives
  them, and `buildProfileSeedOps` reads it from the provider value it
  is given.
- **The endpoint wipe is judged per op.** `commitAppSettingsOps`
  compares each provider op's endpoint with the element as the earlier
  ops in its list leave it, not with the store's. A commit taking an
  endpoint from x to y and back to x wipes the cache and re-arms the
  truncation toasts though the endpoint ends where it began. The slice
  accepts that as a spurious clear: one refetch, one repeated toast.
  The scope's "against the store's value" reads true for a one-op
  commit.
- **`storeModelCatalog` refuses a list that repeats an id.** Its merge
  joins stored entries by id, so a repeated id would land twice and
  double on every store; the parse throws before any SQL. Upstream
  dedupe makes it unreachable today.

**Implementer choices a later slice relies on.**

- **The narrative profile's id (Open question 2)** is the fixed
  `DEFAULT_NARRATIVE_PROFILE_ID` in
  `lib/db/app-settings/app-settings-defaults.ts`, in `generateId`'s
  `prof_<uuid>` shape. The defaults stay a constant, so its four users
  (the singleton insert, the recovery reset, the store's default
  snapshot and the boot normalize) changed nothing, and the uuid keeps
  it apart from the dev seed's `prof_narrative`. `buildProfileSeedOps`
  still gives fresh ids.
- **Removing a custom id (Open question 1)** was settled by canon:
  [`app-settings.md → Provider list`](../../../../ui/screens/app-settings/app-settings.md#provider-list)
  keeps its favourite and overrides, so `removeCustomModelId` touches
  only `customModelIds`, and 7.7's remove control composes the writers
  for anything more.
- **Size (Open question 3).** The plan ran 22 tasks, and developer
  decisions added four: Q6 with Q7, its caller lines in the second PR,
  Q10, and Q21, which undid the first two. The defaults didn't split
  out: the promotion ruling
  allows a little over twenty.
- **Tests sit beside the module that implements a writer**
  (`commit-ops.test.ts`, `catalog-store.test.ts`, `model-lists.test.ts`,
  `model-overrides.test.ts`, `element-patch.test.ts`, `persist.test.ts`)
  where the criteria name `providers.test.ts`: smaller files, and fewer
  tasks editing one file.
- **`maxInputTokens` left the cache schema.** Canon's cached
  capabilities hold detected facts only and nothing wrote it; the
  user's figure is a `capabilityOverrides` key. `ModelCapabilities` is
  the merged shape, and every reader goes through
  `resolveModelCapabilities`.
- **Typed errors.** An immediate writer whose target provider or
  profile the store doesn't hold throws `AppSettingsStaleReferenceError`
  before any SQL, the dimension writer included; `storeModelCatalog`
  reports `endpoint-changed` instead and `deleteProfile` `missing`.
  `createProfile` and `duplicateProfile` don't check a `modelRef`'s
  provider (carried to 7.11). A guarded writer whose read-back fails
  re-reads the store and judges from it; only when that re-read fails
  too does it throw `AppSettingsStaleStoreError`, its statement's
  outcome unknown. The commit
  checks references before it parses a patch, so 7.4's session shows
  its invalid reason rather than a failed save, and it tells the
  in-batch guard's failure by re-reading the row, since the `NOT NULL`
  text differs between node:sqlite and expo-sqlite. `updateProvider` is
  a one-op commit. Appearance, diagnostics and `setEmbedderDefaults`
  keep their failure behaviour (7.9, 7.10 and 7.12 own them) and join
  only the rehydrate-invariant table.
- **The meet with 7.2 took its criteria 22–25.** Besides the list
  above, `providerBase` calls `normalizeEndpoint`, and custom headers
  go on after the type's own and the call's own, each replacing a
  same-named header in any casing.
- **`resetProfiles` reports `sourceType`** as the default provider's
  type whenever one is stored, entry or not; only a missing or
  dangling default reports `null`, which 7.11's dialog copy needs.
- **What a later edit must keep.** `storeModelCatalog` reads the stored
  entries in a `MATERIALIZED` CTE over an uncorrelated read of the row,
  not off the element being rebuilt: reading the element took 6–10 s at
  3,000 stored by 3,000 fetched models, this way about 80 ms at 20,000
  by 20,000. It keeps the four retained keys through `->`, since
  `json_extract` turns `true` into `1`, which the schema rejects. That
  SQL needs SQLite 3.44; Electron's 3.51.2 ran it in the full E2E suite,
  and expo-sqlite's 3.50.3 ran it on the slot AVD (a launch refresh over
  a mixed cache, `Fetch models`, the form's saves). The test running the
  catalog store and the dimension writer concurrently catches a merge
  moved out of SQL only while neither awaits before `runInTransaction`.
  The boot normalize runs before the first load but logs its outcome
  after the hydrate, since the diagnostics gate before the load reads
  the default snapshot and would drop the entry.

**PR shape (provisional).** One PR at 99 files by CodeRabbit's count.
It ran as a thin native stack for a while, when the callers'
`not-listed` line pushed the slice to about 101; once Q21 dropped
that line, the stack's second PR held one story, which folded back
in. Alternative: the plan's task split.

**Carried forward.** To
[Slice 7.11's Open questions](./11-profiles-model-settings-form.md#open-questions):
a new profile's `modelRef` naming a gone provider, and duplicate
profile names in a defaults entry. To
[Slice 7.12's](./12-provider-embedding-embedder-block.md#open-questions):
the default-embedder card's Test on a stale store and a padded model
id, its swapped result type names, and the probe dedupe key. To
[Slice 7.14's](./14-story-overrides-fix-actions.md#open-questions): the
Models panel's write-failure toast on a stale store, and its listed-id
guard counting a probe's entry. From the slice review: to
[Slice 7.4's](./04-app-settings-shell-session.md#open-questions), a key
holding a character a header can't carry; to 7.11's, which ids its
reset dialog and health rule count; to 7.12's, the probe's refusal
reason.
