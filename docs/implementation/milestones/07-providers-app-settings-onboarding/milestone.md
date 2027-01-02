# Milestone 7: Providers, App Settings and onboarding

## Goal

Any provider works, and a new user can set one up from first launch.
The app runs on AI SDK v7 with seven provider types, each generating
through its own adapter. Every control
[App Settings](../../../ui/screens/app-settings/app-settings.md) shows
does what it says: providers and their model lists, profiles and
assignments, embedding models, appearance, language and the diagnostics
switches. [Onboarding](../../../ui/screens/onboarding/onboarding.md)
walks a first launch through a provider and an embedder, and the story
list says what is still missing.

## Why now

M2 to M6 built the story loop on one interim form that wires a single
OpenAI-compatible provider to every agent. Everything a user would set
by hand (which model runs which agent, its temperature and reasoning,
a model's context window, the embedder) has storage and a resolver but
no screen, and five of the seven provider types the schema names can't
generate. Chapters, branches and the memory pipeline are in place, so
nothing below this layer is still moving. The two milestones planned
beside this one build on it: Milestone 7b's Diagnostics Hub opens over
a running story, which needs this milestone's leave rule, and
Milestone 7c's Story Settings and Story Defaults tabs mount in this
milestone's shell and save through its session.

## Narrative / overview

**The roadmap entry was three milestones.** It carried App Settings,
onboarding, Story Settings, the memory engine's remaining switches, the
Diagnostics Hub and the memory probe: 29 slices by the layout this
planning chose, against M5's 14 and M6's 10. It was cut along the two
seams every layout proposal found. This milestone keeps providers, App
Settings and onboarding. Milestone 7b takes the Diagnostics Hub and the
probe. Milestone 7c takes Story Settings, Story Defaults and the memory
engine behind them. Their roadmap entries carry the slices, rulings and
open items that left with them.

**The cut is by contract, not by tab.** The entry had the first tab's
slice own the shell and the rest consume it. Research found the shell
was the small part: the settings writers can't remove a key, App
Settings has no save session, and the capability overrides, the
provider defaults and five adapters don't exist. So engines land before
the screens that read them.

Four tracks compose the milestone. Five slices start at once.

**The provider track** makes every type generate.
[Slice 7.1](./slices/01-sdk-v7-abort-contract.md) moves the app to AI
SDK v7 and bounds each provider call per attempt, so a timed-out
attempt retries instead of ending the call. The two ride together
because v7 changes how the SDK takes an abort signal and the timeout
work changes how the app composes one.
[Slice 7.2](./slices/02-provider-catalogs-cors.md) ports the wire table
for the seven types, fetches and tests each type's model list, and has
Electron main answer the browser's cross-origin check, without which
NVIDIA NIM can't be called from the desktop app (C1).
[Slice 7.6](./slices/06-provider-adapters.md) then puts all seven on
the wire, with reasoning as an effort level, native structured output
when a profile forces it, and a profile's custom JSON (C5).

**The settings track** makes App Settings a real edit surface.
[Slice 7.3](./slices/03-settings-write-layer.md) is every write the
screens need, in `lib/` and tested alone: removal, the capability
overrides and their merge, the model-list writers, the profile writers,
the provider defaults (C2).
[Slice 7.15](./slices/15-run-settings-leave-rule.md) changes two rules
under the reader: a run reads the settings it started with, and opening
App Settings or the Diagnostics Hub over a story is no longer leaving
it (C4).
[Slice 7.4](./slices/04-app-settings-shell-session.md) builds the
shell, the save session and the provider cards on it (C3).
[Slice 7.7](./slices/07-model-lists-capability-editors.md) fills each
provider card with its models, their badges and window editors, and
points every window failure at the editor that fixes it.
[Slice 7.11](./slices/11-profiles-model-settings-form.md) builds
Profiles, Assignments and the one model settings form profiles and
story overrides share, and retires the interim form.
[Slice 7.14](./slices/14-story-overrides-fix-actions.md) puts that form
on a story's overrides, lands the reader's fix actions on the right
profile, and builds provider deletion with its consequences shown.

**The embedder track** finishes local and provider embedders.
[Slice 7.5](./slices/05-local-embedder-health.md) makes an install
whose files are missing or damaged read as broken everywhere, and
removable through one path (C7).
[Slice 7.8](./slices/08-local-embedder-install.md) adds installs beyond
the curated list.
[Slice 7.12](./slices/12-provider-embedding-embedder-block.md) finishes
embedding through a provider, and
[Slice 7.16](./slices/16-story-embedder-block.md) gives Story Settings'
embedder block the embedder's real state.

**The app track** covers what isn't generation.
[Slice 7.9](./slices/09-appearance.md) makes every stored appearance
value apply.
[Slice 7.10](./slices/10-language-data-about-diagnostics.md) applies
the UI language and fills the three remaining app tabs.
[Slice 7.13](./slices/13-onboarding-banners.md) is last: onboarding
reuses the pieces every other track built, and the story list's banner
reports what a skipped setup left out.

Five decisions made at promotion show up across slices. Each is a
ruling listed under [Open questions](#open-questions) with the canon it
changes.

- **A save covers one tab.** Providers and Profiles each have their
  own Save. Appearance, Language, Diagnostics and Embedding models
  apply at once. Adding a provider or a profile happens at once, and
  deleting one happens behind a confirm. The session never holds a new
  or a removed row (R4).
- **A run uses the settings it started with.** App Settings' settings
  need no lock during generation, because an edit applies from the next
  run (R5). Its Data actions do lock, from Milestone 9.3 (R5's
  amendment).
- **Reasoning is an effort level**, not a token budget (R3).
- **Onboarding writes at its exit.** Four steps on every path, and
  nothing past Step 1 is stored until `Finish` or `Skip` (R6).
- **A profile may exist without a model** (R8).

What changes from "before" to "after": a fresh install opens on a
wizard instead of a form, any of seven provider types runs a story,
and a user who wants a different model for the classifier, a longer
timeout or a hand-set context window has a place to set it.

Five deliberate limits. The App Settings rail ships nine tabs: Memory
holds only the default-embedder card it holds today, and grows into the
Story Defaults mirror with Milestone 7c, when Composer arrives too;
Translation comes with M8 and Calendar with M8.3. Only an
OpenAI-compatible provider embeds; native provider embeddings are
parked. The model settings form has no close switches: Milestone 7c's
close slice adds the two fields and their presentation in the form. The
Diagnostics Hub stays the stub it is today. One UI locale ships, and
the language wiring is proven against a temporary second one.

## Slices

- [Slice 7.1](./slices/01-sdk-v7-abort-contract.md) — AI SDK v7 on
  every target, a timeout per attempt, and the classifier's bare error
- [Slice 7.2](./slices/02-provider-catalogs-cors.md) — the wire table
  for seven types, model lists, detection, `Test`, and desktop CORS
  (C1)
- [Slice 7.3](./slices/03-settings-write-layer.md) — the settings write
  layer: removal, overrides and their merge, model-list writers,
  profile writers, the provider defaults (C2, C10)
- [Slice 7.4](./slices/04-app-settings-shell-session.md) — the App
  Settings shell, the per-tab save session and the provider cards
  (C3, C6)
- [Slice 7.5](./slices/05-local-embedder-health.md) — local embedder
  health and removal (C7)
- [Slice 7.6](./slices/06-provider-adapters.md) — seven adapters on the
  wire: reasoning, native structured output, custom JSON (C5)
- [Slice 7.7](./slices/07-model-lists-capability-editors.md) — model
  lists, capability and window editors, `Set window` (C6, C9)
- [Slice 7.8](./slices/08-local-embedder-install.md) — installing local
  embedders by Hugging Face id or from files, and the
  execution-provider picker
- [Slice 7.9](./slices/09-appearance.md) — Appearance: theme, accent,
  density, reader font size, the jump button (C8)
- [Slice 7.10](./slices/10-language-data-about-diagnostics.md) —
  Language, Data, About and the Diagnostics tab (C8)
- [Slice 7.11](./slices/11-profiles-model-settings-form.md) — Profiles,
  Assignments, the shared model settings form, the defaults' entries
  (C6, C10)
- [Slice 7.12](./slices/12-provider-embedding-embedder-block.md) —
  provider embedding and the default-embedder card (C7)
- [Slice 7.13](./slices/13-onboarding-banners.md) — onboarding and the
  story list's banner
- [Slice 7.14](./slices/14-story-overrides-fix-actions.md) — a story's
  model overrides, the reader's fix actions, the model picker and
  provider deletion (C6)
- [Slice 7.15](./slices/15-run-settings-leave-rule.md) — a run's
  settings snapshot, the leave rule and `Open App Settings` (C4)
- [Slice 7.16](./slices/16-story-embedder-block.md) — Story Settings'
  embedder block

## Dependency graph

```
day one:  7.1   7.2   7.3   7.5        7.9*   7.10*   7.15*
                                       (* starts at once, lands after its gate)

7.2, 7.3 ──────→ 7.4
7.3 ───────────→ 7.15        (landing)
7.1, 7.2 ──────→ 7.6
7.4 ───────────→ 7.6         (landing)
7.4, 7.15 ─────→ 7.7
7.5 ───────────→ 7.8
7.4 ───────────→ 7.9, 7.10   (landing)
7.4, 7.6, 7.7 ─→ 7.11
7.1, 7.5, 7.7 ─→ 7.12
7.2, 7.6, 7.9, 7.10, 7.11, 7.12 ─→ 7.13
7.11, 7.15 ────→ 7.14
7.3, 7.5 ──────→ 7.16

7.2 ┄ 7.3    (no edge: the second to land sends custom headers on the
              catalog and Test calls, and moves the refresh onto the
              guarded catalog-store writer, C1)
7.8 ┄ 7.16   (no edge: the second to land moves both onto one
              story-embedder health helper, with the model label
              and reason text it also exports, and onto one
              helper for the renderer's platform key)
7.4 ┄ 7.15   (no edge: both edit the reader's fix actions, 7.4 their
              target and 7.15 their guard; the second to land rebases)
7.12 ┄ 7.16  (no edge: both edit Story Settings' memory panel, 7.12 the
              swap picker's probe gate and 7.16 the block around it;
              the second to land rebases, C11)
7.9 ┄ 7.10   (no edge: 7.9 owns the reader document's props; the second
              to land rebases, C8)
7.8 ┄ 7.13   (no edge: both touch the embedder download dialog; the
              second to land rebases, C11)
```

Each "second to land" job is an acceptance criterion in both slices of
its pair, written as "if the other has landed".

- **Day-one startable:** 7.1, 7.2, 7.3 and 7.5, and the first parts
  of 7.9, 7.10 and 7.15. None of the four needs a ruling that isn't
  made.
- **7.2 and 7.3 gate 7.4.** The session commits through 7.3's
  operations and the provider cards call its writers; the add step and
  `Test` use 7.2's type list and `testProvider`.
- **7.6 follows 7.1 and 7.2, and lands after 7.4.** It builds adapters
  on v7 and reads the wire table 7.2 ports. Its manual turn per hosted
  type needs a way to add a provider of that type, which is 7.4's add
  step.
- **7.7 follows 7.4 and 7.15.** It fills the cards 7.4 builds, and
  its `Set window` links rely on 7.15's leave rule.
- **7.9 and 7.10 land after 7.4.** Their wiring (theme, density, font
  size, language) touches no settings screen and starts at once. Their
  tabs mount in 7.4's shell.
- **7.11 follows 7.4, 7.6 and 7.7.** The roadmap's own notes call the
  structured-output and custom-JSON controls a trap if the form ships
  before the wiring, so the adapters come first. Its window line links
  to 7.7's editor.
- **7.12 follows 7.1, 7.5 and 7.7.** It builds on 7.5's ready-only
  filters, its resolver and its removal refusal, reuses 7.7's popover
  for the embedder's two editors, and rebuilds the provider embed call
  that 7.1 migrates to v7.
- **7.13 needs** a working catalog fetch, every native type generating,
  the Step 1 controls, the seeded defaults and the provider-embedder
  path.
- **7.14 follows 7.11 and 7.15.** It uses 7.11's form and Profiles
  landings, and its fix actions push under 7.15's leave rule. Nothing
  waits on it.
- **7.15 starts at once and lands after 7.3.** It is pipeline and
  navigation code with no tie to the settings shell. It lands after
  7.3 for one reason: once App Settings can open over a running story,
  a key replaced mid-run keeps going out, and only 7.3's grow-only
  redaction set keeps that key hidden in a captured call. Milestone
  7b's hub needs the slice too.
- **7.16 follows 7.3 and 7.5**, for the capability merge and the
  resolver's reasons. Nothing waits on it.
- **Critical path:** 7.3 → 7.4 → 7.7 → 7.12 → 7.13. The route through
  7.11 is a little shorter.

Sequencing dominates. A contract below is pinned only where two slices
are written or built side by side; the rest record what the first slice
fixes for the ones after it.

## Slice contracts

### C1 — The wire table, model lists and Test

Provider: [Slice 7.2](./slices/02-provider-catalogs-cors.md).
Consumers: 7.4, 7.6, 7.7, 7.11, 7.12, 7.13.

- **One wire table.** `lib/ai` gains a table keyed by provider type
  with each type's base URL, where its key goes (a header, a Bearer
  token, or a query parameter) and its catalog path, ported from
  master's `config.ts`. The catalog fetch reads it today's way for one
  type only: `joinModelsUrl` appends `/models` to a required endpoint
  and sends a Bearer key (`lib/ai/catalog.ts:81-103`). Slice 7.6's
  adapters read the same table for their base URLs.
- **`fetchModelCatalog` keeps its shape.** It takes a provider value
  and an optional `fetchImpl` (`catalog.ts:85-88`), and gains an
  optional `signal` and a 30 second bound. It takes the provider as a
  value, never an id, and must not require a stored row: onboarding and
  the add step fetch before anything is written (R6, R4). For a native
  type the endpoint is optional.
- **`CatalogEntry` grows** (`catalog.ts:18`) by `reasoning`,
  `structuredOutput` and `embedding`, each optional, from the sources
  R16 names. Windows also come from Anthropic's `max_input_tokens`,
  Google's `inputTokenLimit` and OpenRouter's `context_length`.
- **Cached models hold detected values only.** `normalizeModelCatalog`
  spreads the stored entry's capabilities over the id-pattern flags
  (`catalog.ts:65-79`), and its comment tells callers to store `false`
  to turn a flag off. After C2 a user's choice lives in
  `capabilityOverrides`, so the function stops being a place a user
  value can sit, and maps a fetch to detected entries and nothing
  more. Keeping the last seen `contextWindow`, `toolCalling` and probed
  `embeddingDim` when a fetch of the same endpoint publishes none, for
  custom ids as for listed ones, is the job of C2's catalog-store
  writer, in one place. Detected-only is therefore part of the meet
  between 7.2 and 7.3, not something 7.2 does alone: the spread it
  removes is the only retention there is until C2's writer exists, and
  without it the first refresh would drop a probed dimension. Whichever
  of the two lands second makes the function detected-only and moves
  the launch refresh and the manual refresh onto the writer in the
  same change. The one flag the dev seed stores there, `taggedBlockReliable`, has no
  reader left once C2 lands (R19).
- **`testProvider(provider, { signal })`** returns ok, or a failure of
  kind `auth`, `network`, `timeout`, `empty` or `http`. It takes a
  provider value, as the fetch does. It checks the key by a route that
  needs one: OpenRouter, NanoGPT and NIM return their model list for a
  bad key or none, so listing models proves nothing there. Onboarding's
  Step 3 therefore calls it beside the catalog fetch for those types.
- **Names.** The wire table is `lib/ai/provider-wire.ts`. The refresh
  the cards and the launch call is `refreshProviderCatalog(providerId,
ctx)`. It returns ok with a count, a failure with its kind, or
  `superseded` when the provider was deleted or its endpoint changed
  while the fetch ran; that last one writes nothing and is not shown
  as a failure.
- **Detection (R16).** Beside the sources R16 first named, the
  fetchers read NanoGPT's published window and tool calling and
  Anthropic's published thinking and structured-output flags. No
  source publishes an embedding flag, so `CatalogEntry.embedding`
  stays filled by the id pattern alone. NIM's exclude patterns match
  whole name parts, so `med` no longer drops an id containing
  `medium`; master's rule dropping models under 24B is not ported.
- **Both register what they send (C2's redaction rule).** Before its
  first request, each calls `registerProviderSecrets` with the provider
  value it was handed, since that value may never have been stored.
- **`BUILT_PROVIDER_TYPES`.** The schema already names seven types
  (`lib/db/app-settings/app-settings-schema.ts:53-61`) while
  `createProviderModel` builds two and the stub
  (`lib/ai/providers.ts:31-86`). 7.2 adds the list in `lib/ai` holding
  the types that generate today. 7.6 widens it to seven. The add step
  (7.4) and onboarding (7.13) offer only what it holds.
- **Desktop CORS (R7).** Electron main replaces the CORS response
  headers on every response the app window receives, in the one
  `onHeadersReceived` listener that already sets the content security
  policy (`electron/main.ts:121-127`). A second listener would replace
  the first. Replacing means deleting the server's own, whatever their
  casing, and then setting one set: the listener spreads the server's
  headers as sent, Anthropic and the E2E mock
  (`scripts/mock-llm/respond/wire.ts:26-30`) already send an
  allow-origin, and a doubled one fails the browser's check. Filling in
  only where a server sends none is not enough either: OpenRouter's
  preflight lists the headers it allows by name, so a user's custom
  header would be refused there.
  The set is allow-origin `*`, allow-headers `*, Authorization` (the
  listener sees no request headers to echo, and `Authorization` has to
  be named beside the wildcard), all response headers exposed so a
  rate limit's `retry-after` stays readable, and a max-age. Nothing in
  the app sends credentials, so the wildcards hold. 7.2's first task
  proves it against NIM's `/models` and `/chat/completions`, against
  Anthropic, against OpenRouter with a custom header, and against the
  mock, preflight included, in the dev app and in the packaged one,
  which load from different origins (`electron/main.ts:267-273`). It
  rewrites the status line if a preflight is answered with an error.
  The same task checks one thing header injection can't fix: whether
  the packaged app, which loads from a secure origin, can call a plain
  `http://` server on the local network at all. If either check fails,
  7.2 stops and reports before the listener lands, and the milestone
  reopens: provider calls would move into Electron main, which changes
  C5.
- **Custom headers.** A provider's `customHeaders` (C2) go out on the
  catalog and Test calls. Whichever of 7.2 and 7.3 lands second wires
  it.

### C2 — Settings writes

Provider: [Slice 7.3](./slices/03-settings-write-layer.md). Consumers:
7.4, 7.7, 7.11, 7.12, 7.13, 7.14, 7.16, and Milestone 7c.

Today four writers exist (`lib/actions/settings/providers.ts:40-127`),
every merge is `json_patch` (`lib/actions/settings/json-write.ts:21-36`),
and the schema rejects `null`, so nothing can be removed.

- **Schema.** `providerInstanceSchema`
  (`app-settings-schema.ts:51-73`) gains `customHeaders`,
  `embedBatchTokenLimit` and `capabilityOverrides`, with the fields
  [`data-model.md → App settings storage`](../../../data-model.md#app-settings-storage)
  gives them, less `taggedBlockReliable` (R18). `modelProfileSchema`'s
  `modelRef` becomes optional (`app-settings-schema.ts:75-82`).
- **`taggedBlockReliable` goes (R19).** It leaves
  `providerCapabilitiesSchema` (`app-settings-schema.ts:25`), and
  `resolvePiggybackFires` reads the story's `piggybackMode` alone where
  it also demands the flag today
  (`lib/pipeline/definitions/per-turn-piggyback.ts:57-63`). The E2E
  helper that turns piggyback off by clearing the flag sets the mode
  instead. Without this, C1's detected-only cache would drop the flag
  on the launch refresh and piggyback would stop firing on a dev seed.
- **Removal.** Each patch writer takes the keys to set and the keys to
  remove, the second typed to the schema's optional keys only.
  `json_patch` deletes a key whose patch value is `null`
  (`json-write.ts:17-19`). Before any SQL is built the writer applies
  the patch to the stored element in JS and parses the result, because
  today only the patch is validated (`providers.ts:56-58`) and a row
  the schema rejects sends the next launch to the recovery screen,
  whose one action resets everything. Two fields are replaced whole
  and never merged, because `json_patch` merges an object value key by
  key: `customJson`, whose values are the user's and may be `null`, and
  `customHeaders`, where a merge would keep a header the user just
  deleted.
- **Session operations.** A save is a list of operations committed in
  one transaction with one rehydrate after it:
  `commitAppSettingsOps(ops, ctx)`. The operations patch a provider by
  id, patch a profile by id and set or unset one assignment slot.
  Milestone 7c adds three more: a patch of the default story settings,
  one mode's default suggestion categories, and the lore cap. None adds
  or removes an array element (R4). Assignments are written per changed slot,
  never as the whole record: `setAssignments` replaces the column
  (`providers.ts:122-127`), and a dirty draft saved after a profile was
  deleted on the same tab would point slots back at it.
- **Save outcomes.** When the write lands and the re-read fails, the
  commit throws a typed "committed, store stale" error, as the story
  settings writer does, so the session can report `committed` and not
  a failed save for a write that is on disk. The immediate writers
  raise the same error, and a surface that calls one shows "saved, but
  the app's copy is stale", never a failure: a user told an add failed
  adds again, and gets two. A commit refused for a stale reference rolls
  back whole, and 7.3 reloads the store before it throws, so the tab's
  own invalid reason then shows; the same typed error comes from the
  JS check that finds the store doesn't hold the element; the session reports it as `invalid`, not as a failed
  save. A refusal is its own class, refused with nothing written and
  never shown as landed: besides the stale reference, Slice 7.11 adds
  `ProfileNameTakenError` (a name another profile has) and
  `AppSettingsStaleViewError` (the row no longer holds what the store
  showed when the write was built: a delete's or a reset's confirmed
  impact). Each says whether its reload succeeded: a surface that shows
  the reason from the reloaded store (a save's invalid reason, a
  dialog's reloaded impact) reports a failure instead when it didn't.
- **Immediate writers.** Add provider (exists, `providers.ts:40-45`;
  its statement builder is exported so onboarding can compose it),
  `createProfile` and `duplicateProfile`, favourites and custom model
  ids added and removed in SQL by id, capability and window overrides
  set and cleared with empty per-model objects pruned,
  `Clear detected`, `Clear model cache`, `deleteProfile` with its
  assignment unset, `resetProfiles`. A custom id added under Embedding
  models is added with its `embedding` override in one write.
  `upsertProfile` goes: it merges, so it can't unset a field
  (`providers.ts:115-120`). Provider deletion's inspector and writer
  are 7.14's, built with the dialogs that call them.
- **The endpoint wipe.** A patch that changes a provider's normalized
  endpoint clears `cachedModels` and `cachedAt` in the same statement
  and keeps the overrides, custom ids and favourites
  ([`app-settings.md → Provider list`](../../../ui/screens/app-settings/app-settings.md#provider-list)).
- **Storing a fetched list, or a probed dimension.** One writer stores
  a catalog fetch. It takes the endpoint the list was fetched from and
  lands only if the stored normalized endpoint still equals it, so a
  fetch that outlives an endpoint change can't refill the cache the
  wipe just cleared. A missing endpoint compares as empty, or a native
  provider would never match. It merges in SQL, entry by entry, which
  is also where C1's keep-the-last-seen rule lives, so it can't drop a
  dimension a probe stored meanwhile. The kept keys are
  `contextWindow`, `toolCalling`, `embedding` and `embeddingDim`: the
  probe stores the last two together (`providers.ts:73`), and losing
  the flag would drop a probed model out of the embedder picker. After
  a refresh the list holds the fetched ids and the stored entries
  whose id is among the provider's custom ids, and nothing else. Both
  sides of the endpoint comparison go through one normalizer, in JS,
  before the statement is built, and "the endpoint fetched from" means
  the provider's `endpoint` field, not the wire table's base URL. Each
  guarded writer says whether it landed or found the endpoint changed;
  a silent refusal would look like success to the probe above it. The dimension writer
  (`providers.ts:64-109`) gets the same guard: a probe that outlives an
  endpoint change would otherwise put the old endpoint's dimension
  back, and nothing would probe again. It appends an entry for a model
  the cache doesn't hold and updates one it holds, and never sets
  `cachedAt` or `listed`, so an entry it appends never makes a list
  (C10).
- **The narrative profile always exists (R20).** The defaults hold no
  profile today (`lib/db/app-settings/app-settings-defaults.ts:13-16`).
  They gain an unset narrative profile, and a stored row without one
  gets it before the settings are loaded into the store, not after, so
  a user who skipped onboarding has a card to set a model on. The
  insert sits inside the boot normalize's parse gate, which moves ahead
  of the first load, so it never writes into a row the schema rejects. The first
  provider added becomes the default when none is set.
- **Redaction.** The known-secret set is replaced wholesale from the
  stored keys on every rehydrate
  (`lib/diagnostics/sinks/http-redaction.ts:8-10`,
  `lib/stores/app-settings/app-settings.ts:99,123`). It becomes a set
  that only grows during an app session, and its derivation takes each
  provider's custom header values with its key. A run on its snapshot
  (C4) keeps sending a key the user has since replaced, and that key
  must stay hidden. Every call that is handed a provider value
  registers that value's key and header values before its first
  request, through `registerProviderSecrets(provider)` in
  `lib/diagnostics`, the one additive entry point (if 7.2 lands before
  7.3 it adds the function, and 7.3 builds the rest behind it): the catalog fetch and `Test` (7.2), the adapters (7.6), the
  embed call and the dimension probe (7.12). A custom header's value is
  hidden in a captured request, and in a captured response other than
  its `set-cookie`, by its header's name. It joins the
  value-matching set only when long enough to be distinctive, since a
  value such as `true` there would blank that word everywhere; the
  floor is 20 characters. Header names are registered with the values
  and matched without regard to case. Tests get a reset the app never
  calls.
- **`customHeaders`' shape.** A record from header name to value, the
  names non-empty and unique ignoring case. Canon has no shape for it
  yet (R16's batch writes this one).
- **A provider patch is narrow.** It sets or removes a card's display
  name, key, endpoint, custom headers and batch limit, and nothing
  else. Model lists, overrides and the model cache change only through
  their own writers.
- **`commitAppSettingsOps` refuses a stale reference.** An operation
  that names a provider or profile no longer stored is refused in the
  same statement batch, behind C3's invalid-draft check.
- **The merge.** `resolveModelCapabilities` returns the cached entry's
  capabilities and nothing else (`lib/ai/model-capabilities.ts:5-13`).
  It gains the override merge: an own key in the override wins, an
  explicit `false` included, and it resolves a custom id that has no
  cached entry. Pre-flight's capability check
  (`lib/pipeline/runtime/preflight.ts:38-51`) reads through it, so an
  override reaches a chapter close's tool-calling gate with no further
  work.
- **The unset profile (R8).** The resolver gains `no-model-selected`
  beside its other kinds (`lib/ai/resolve-model.ts:59-99`), with the
  reader's copy for it and the same fix action `profile-missing` has.
- **Every write rehydrates**, as `persistConfig` does
  (`providers.ts:18-38`), and the rehydrate adds the stored keys and
  header values to the redaction set, so no writer may skip it.
- **The interim form.** Changing `updateProvider` into a set-and-remove
  writer touches the interim form's three calls
  (`components/compounds/provider-setup-form.tsx`), which 7.3 updates
  with the two `models-panel` callers.

### C3 — The App Settings shell and its save session

Provider: [Slice 7.4](./slices/04-app-settings-shell-session.md).
Consumers: 7.7, 7.9, 7.10, 7.11, 7.12, 7.14, and Milestone 7c.

- **The rail (R12).** Three groups: Providers, Profiles, Embedding
  models; Memory, Composer; Appearance, Language, Data, About,
  Diagnostics. The route lists eleven ids with `translation` among them
  (`app/settings/index.tsx:23-50`); `translation` goes, and `composer`
  stays in the id list but out of the rail until Milestone 7c mounts
  it. `memory` stays in the rail holding the default-embedder card it
  holds today (`app/settings/index.tsx:165-166`), which is the only
  App Settings control that picks the default embedder's backend and
  provider model, and where the story-creation gate and the
  provider-delete blocker send the user. The default tab on desktop is
  `providers`, where it is `diagnostics` today
  (`app/settings/index.tsx:64`).
- **The tab registry.** The route's inline tab switch
  (`app/settings/index.tsx:146-168`) becomes a registry: one entry per
  tab with its id, its rail group, whether it is a form tab or an
  instant tab, and its panel. 7.4 registers all nine tabs, with a
  placeholder panel where a later slice builds the body; each later
  slice replaces its tab's panel and none edits the route. An entry may carry a secondary line for its phone row, as
  canon draws for Appearance. Every tab body moves out of the route
  into its panel, the Diagnostics wiring included.
- **The shell is shared with Story Settings.** `StorySettingsShell`
  becomes the one settings shell, so the phone-row fixes reach Story
  Settings too. The phone save-bar lift the roadmap carried is not
  needed once a save covers one tab.
- **A link can arrive while App Settings is open.** The route reads
  its `tab` once today (`app/settings/index.tsx:55-57`), and the
  navigation helper reuses an open screen and only sets new
  parameters. The shell reacts to a parameter change, runs the
  tab-switch guard, and then consumes the parameters.
- **One session per tab (R4).** A tab is a form tab or an instant tab.
  Form tabs in this milestone: Providers and Profiles. One tab can be
  dirty at a time; switching tabs or leaving while dirty raises the
  [navigate-away guard](../../../ui/patterns/save-sessions.md#navigate-away-guard--global-intercept).
  On phone the bar sits on the tab's own pushed screen.
- **The session's API mirrors Story Settings'.** A section registers
  its dirty fields, an invalid reason and a reset, as
  `useStorySettingsSection` does
  (`components/story-settings/save-session.tsx:576-623`), and returns
  C2's operations where the story session returns a story patch
  (`save-session.tsx:36-40`). 7.4 decides whether that is one
  generalized session or a second one beside it. Either way the
  navigate-away guard, the window-close guard and the save outcomes
  behave as Story Settings' do.
- **What is in a session.** On Providers: a card's display name, key,
  endpoint and custom headers (7.4), and the embedding batch limit
  (7.12). On Profiles: a profile's name, model and model settings, and
  the Assignments zone (7.11). Everything else on those two tabs is
  immediate: adding, deleting behind a confirm, favourites, custom
  model ids, the window and Matryoshka popovers, refresh, `Test`,
  `Set as default`, reset.
- **A draft that names something gone is invalid.** A section whose
  draft points at a provider or profile no longer stored publishes an
  invalid reason, so a save can't write the reference back. The session
  can also discard one provider's sections by its id from outside, which
  provider deletion (7.14) calls for the card it removes; every section
  on a card, 7.12's batch limit included, is keyed to that provider.
- **Refresh waits for a save.** A card's refresh is disabled while its
  key, endpoint or custom headers are dirty: it fetches with the stored values, which
  the user is replacing, while `Test` uses the typed ones.
- **Instant tabs mount a bare panel** and write through their own
  setters, as the theme and the diagnostics switches do today
  (`lib/actions/settings/appearance.ts:20-22`). Memory is one in this
  milestone: its card commits through its own action.
- **The interim picker.** 7.4 replaces the Providers tab's interim
  form (`app/settings/index.tsx:161`) with the cards. The form binds
  the first provider only and writes provider fields at once, so it
  can't sit beside them. 7.4 cuts it down to its assignment half, a
  model picker over every provider that calls `quickWireModel`, and
  mounts that on the Profiles tab until 7.11 replaces it. The reader's
  config fix links and the wizard's `Set up in Settings` link, which
  push `tab=providers` and a bare `/settings` today, go to
  `tab=profiles` with it. The picker stops writing the default
  provider, which `quickWireModel` does today (`providers.ts:156`) and
  which would silently override `Set as default` once several
  providers exist.
- **One place picks the default embedder (R24).** The Embedding models
  rows lose the `Set as default` button
  (`components/compounds/embedding-models-panel.tsx:236-249`; the
  callback behind it stays, since adopting a first install still calls
  it); the Memory
  tab's card is the control.

### C4 — A run's settings, and what counts as leaving a story

Provider: [Slice 7.15](./slices/15-run-settings-leave-rule.md).
Consumers: 7.7, 7.14, and Milestone 7b.

- **One snapshot per run (R5).** `driveRun` already takes a settings
  snapshot for pre-flight
  (`lib/pipeline/runtime/orchestrator.ts:607-615`,
  `preflight.ts:8-10`). That same snapshot goes on the run's
  `PhaseContext` (`lib/pipeline/types.ts:121`), and the phases read it
  where they read the live store today: `per-turn.ts:151`,
  `periodic-classifier.ts:193`, `chapter-close-boundary-call.ts:65`,
  `chapter-close-metadata-call.ts:106`, `suggestion-refresh.ts:119`
  and `per-turn-piggyback.ts:513`, all under
  `lib/pipeline/definitions/`. Each run in a chain takes its own.
- **The model comes from the snapshot too.** `getModel` looks the
  provider up in the live store (`lib/ai/model.ts:9-16`).
  `prepareGeneration` already holds the resolved config
  (`lib/ai/generate.ts:120-128`), so the provider is taken from there.
  The test-provider fallback stays.
- **The diagnostics gate stays live.** Retrieval reads it per call on
  purpose (`per-turn-retrieval.ts:159-162`); it is not a generation
  setting.
- **Leaving (R5).** The story-leave modal fires only when navigation
  leaves the story's stack. What stops the prompt is the pushes no
  longer passing through the guard: the Actions menu's hub entry stops
  routing through `leaveStory`
  (`components/compounds/app-actions-menu.tsx:84`), and the reader's
  fix actions push without `guardLeave`. The pop check also steps past
  the App Settings and Diagnostics routes to the route below them
  (`hooks/use-story-leave-guard.ts`) and asks that it is one of this
  story's, so they count as the story only on its stack. Nothing on a
  pushed App Settings leaves the stack today: Back returns to the story.
  An entry that later does, such as canon's `Return to Library`, which
  no code builds yet, guards itself. Another story reached from it (its
  Embedding models story row, then that story's reader) asks before its
  screen opens it while this one is busy, as any screen opening a story
  does; its Story Settings opens no story and doesn't ask. Once it
  opens, this story's screens leave the stack: it holds one story at a
  time, with App Settings and the hub kept in place.
- **A way in.** The Actions menu's APP group holds only the hub entry
  (`components/compounds/app-actions-menu-pure.tsx:36-48`), though
  canon lists `Open App Settings` there. 7.15 adds it, absent on App
  Settings itself and unguarded. The menu works out for itself that it
  is on App Settings, so 7.15 edits no route file of 7.4's. Without it only a failure's fix link
  opens App Settings from a story. The guard's own plumbing
  (`beforeLeaveStory`, `guardLeave`) stays for the exit that will use
  it.
- **Order.** The snapshot lands in the same slice as the rule that
  stops App Settings prompting, never after it: without it an edit
  made during a run changes that run's later phases.
- **Embedding calls stay on live settings.** A run's three
  provider-embedding paths read the live store
  (`lib/embedder-swap/app-deps.ts:331-336`), and so do the drain and
  the swap. Moving only the in-run calls to the snapshot would split
  one story's embeds across two provider values, so they stay. C2's
  redaction rule covers them either way.
- **The context field reaches the tests.** `PhaseContext` gains a
  required field. About 55 files under `lib/` refer to the type and
  about 25 build a whole context by hand, as one script does; 7.15
  gives them one shared builder to move to. The snapshot is passed
  down from `driveRun`, not stored on the run's state, which some
  fifty more test files build by hand.
- **A route pushed above the pushed screens.** A story's route can be
  pushed above App Settings or the hub: `SwapResumeHost`'s `Resume`
  navigates to the open story's Story Settings from any screen, App
  Settings opened from the Library included. The pop check therefore
  steps past App Settings and the hub to the route below them, so a back
  from the story over App Settings on the Library still asks. Milestone
  7b's entry link dismisses to a reader already beneath the hub and
  pushes no story route.

### C5 — Model settings on the wire

Provider: [Slice 7.6](./slices/06-provider-adapters.md). Consumers:
7.11, 7.12, 7.14.

- **Reasoning (R3).** `thinking` (`lib/db/app-settings/model-settings-schema.ts:10`)
  is replaced by `reasoning`, one of `none`, `minimal`, `low`,
  `medium`, `high`, `xhigh`, `max`; unset means the provider's default.
  `FIELD_SLOTS` lists it for every slot
  (`lib/ai/model-settings.ts:6-13`). It goes out through v7's top-level
  `reasoning` option, with a provider option for OpenRouter, where
  today only Anthropic reads a budget (`generate.ts:87-93`). Nothing
  writes `thinking` today, so no data moves.
- **Structured output (R2).** `auto` and `force-off` both put the
  format in the prompt. `force-on` sends the provider's native form
  even when the model's `structuredOutput` capability reads `false`.
- **Custom JSON.** A profile's or an override's `customJson` is merged
  into the request body. Which keys are reserved, and where the merge
  sits relative to call capture and the sent `max_tokens`, is 7.6's to
  settle, and its slice doc records the answer for 7.11's help text.
- **Timeouts** are 7.1's: a profile's `timeout` bounds one attempt.
- **The sent body is kept on structured calls too.** v7 drops the
  request body from a result unless asked. 7.1 asks for it on tool
  steps, where the sent `max_tokens` is read, and on structured calls,
  where 7.6's check for an Anthropic JSON-tool reply cut at the limit
  reads it; without it a cut reply would parse and commit as complete.
- **One abort signal reaches the SDK, and a shim covers the rest.**
  7.1 establishes the rule and 7.6 and 7.12 keep it: a call that needs
  two reasons to stop composes them into one signal itself. The rule
  alone doesn't keep v7 off what React Native lacks. Its global abort
  classes have neither `AbortSignal.any` nor `throwIfAborted`; v7's
  stream call always merges the caller's signal with one of its own,
  and its tool-call parser calls `throwIfAborted` on a malformed call.
  (The Google and OpenRouter adapters call it too, but only on paths
  the app never builds.) So 7.1 installs a native-only shim for both, only
  where they are missing, with a test that runs the SDK against React
  Native's abort classes and fails without it. This comes from reading
  the v7 packages' source; 7.1's first task confirms it on a device.
- **The capability hint follows reasoning.** The hint that a rejected
  call may have sent something the model can't take learns that
  reasoning went out from Anthropic's thinking option alone
  (`generate.ts:194-200`). 7.6 moves that read to the new option, with
  a test per type, or the hint goes silent everywhere. `effort`
  joins the words the hint looks for, since Anthropic's adaptive
  models carry the level under that name.
- **A model flagged off for reasoning gets no reasoning field**,
  whatever level is stored: the form hides the control there but keeps
  the value, and a level the user can't see must not go out. A stored
  `none` counts as reasoning sent.
- **Reserved custom JSON keys.** The merge happens inside the capturing
  fetch, before the capture, so the captured body is the body sent.
  Keys that would change the prompt, the model, the stream, the tools
  or the output limit are reserved per wire, as are the Responses API's
  `store` and `include`, which R16's `store: false` and a close's
  replay rely on, and the list is exported from `lib/ai` for 7.11's
  help text.
- 7.6 changes the schema and the call. 7.11 builds the controls and
  reads the capability each is shown under through C2's merge.

### C6 — Settings deep links

Pinned: the links are emitted in five slices and land in four, and an
unknown parameter is ignored without an error. Their builders live in
one module, `components/app-settings/settings-links.ts`: 7.4 creates it
with the first row's, and each slice that lands a link adds its builder
there, so an emitter
imports a builder and never writes a link by hand.

| Link                                                               | Lands in | Emitted by      |
| ------------------------------------------------------------------ | -------- | --------------- |
| `/settings?tab=providers&add=1`                                    | 7.4      | 7.13, 7.14      |
| `/settings?tab=providers&providerId=<id>&modelId=<id>&edit=window` | 7.7      | 7.7, 7.11, 7.14 |
| `/settings?tab=providers&providerId=<id>&highlight=custom-id`      | 7.7      | 7.13            |
| `/settings?tab=profiles&slot=<agent>`                              | 7.11     | 7.13, 7.14      |
| `/settings?tab=profiles&profileId=<id>`                            | 7.11     | 7.13            |
| `/story-settings/<storyId>?tab=models&slot=<agent>`                | 7.14     | 7.14            |

- The shell consumes a link's parameters once, so a re-render or a
  back navigation doesn't reopen an editor.
- `slot` names an agent, since a failure knows the slot and not the
  profile. The landing resolves it to the profile, or to the Assignments
  row when none is assigned. `profileId` names a profile directly, for
  the banner's link to a broken profile no agent uses.
- **Links that exist today keep working.** The story-creation gate and
  the wizard's embed-failure button push `/settings?tab=memory` (since
  [Slice 7c.9](../07c-story-settings-memory-engine/slices/09-story-defaults.md)
  with `highlight=embedder`, which lands on the card),
  `/settings?tab=embedding-models` and, for a provider with no
  endpoint, `/settings?tab=providers`
  (`components/app-settings/settings-links.ts`, `embedderGateSettingsHref`).
  All three tabs stay in the rail (C3). The reader's fix for a missing provider on any slot,
  `Fix profile` by R8's amendment, pushes `slot=<the failing slot>`;
  on `translation` or `retrieval`, which have no Assignments row yet,
  it pushes `/settings?tab=profiles` with no `slot` (Slice 7.14's
  planning decision).
- The wizard's `Set up in Settings` link pushes `slot=wizard-assist`
  when a provider exists and the `add=1` link when none does, since
  Assignments offers nothing to do without one.
- A bare `/settings` opens Providers on desktop and the tab list on
  phone.
- After Milestone 7c's
  [Slice 7c.1](../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md),
  a Story Settings link that lands on another tab while a tab is dirty
  is deferred behind that screen's leave prompt.

### C7 — Embedder state, removal and the probe

Providers: [Slice 7.5](./slices/05-local-embedder-health.md) for the
local side, consumed by 7.8, 7.12 and 7.16, and
[Slice 7.12](./slices/12-provider-embedding-embedder-block.md) for the
probe, consumed by 7.13. Sequenced.

- **`InstalledModelInfo`** moves out of the hook, where it holds an id
  and a size (`hooks/use-installed-models.ts:6`), and gains the
  manifest's `source`, `dim` and file list, the scanners'
  `missingFiles` and `corruptMeta`, and the runtime's execution
  provider with where it was chosen (the catalog's default or the
  user), which Story Settings' label reads (7.16). A model is ready when no file is missing, the manifest
  parses and `dim` is positive.
- **Resolver reasons.** `resolveEmbedderConfig`'s local arm takes its
  dimension from the catalog alone and has one failure for an unknown
  id (`lib/embedder/resolve-config.ts:51-60`). It gains
  `model-not-installed`, `model-files-missing` and
  `missing-local-integration`, and its callers move.
- **The drain.** The live resolver resolves once per pass. The drain's
  check before each batch's commit stays synchronous and by identity
  (`lib/embedder/drain.ts:98-106`), so no disk scan sits between the
  check and the commit.
- **One removal path**, which evicts the session and then deletes.
  7.5 exports the removal mark, readable from anywhere in
  `lib/embedder`, and a hold that any runtime call can take on a model
  for as long as it runs, counted so that one hold can wrap calls that
  take their own; 7.8's import and execution-provider change
  take both.
- **Remove is refused while the model is in use (R21).** Once App
  Settings can open over a running story (C4), a remove could delete
  files under a turn that is embedding with them, and a run's settings
  snapshot doesn't cover files. Remove refuses, with a message, while
  any story using the model has a run, a drain or a swap in flight.
  7.5 builds this whichever of 7.15 and 7.5 lands first.
- **The probe takes a provider value and writes nothing.** Today
  `ensureProviderEmbeddingDim` and `probeProviderEmbeddingDim` look the
  provider up in the store and fail when it is absent
  (`lib/actions/settings/embedder.ts:46-50,74-77`), and
  `recordProviderEmbeddingDim` throws on an absent provider
  (`lib/actions/settings/providers.ts:103-105`). 7.12 gives the probe
  a form that takes a provider value and returns the dimension, so
  onboarding can probe before anything is stored (R6) and write the
  dimension in its exit action. The stored-provider forms stay for
  every other caller.
- **Probe before commit.** The default-embedder card commits and then
  probes today (`components/compounds/embedder-default-card.tsx`), and
  reads capabilities without C2's merge. 7.12 reverses the order and
  moves the read.
- **Custom headers** go out on embed and probe calls, as on every
  other call to that provider.
- **How Remove knows (R21).** The drain controller reports which story
  its pass is for. The in-use check and a removal mark happen in one
  synchronous step; while a model is marked the local runtime refuses
  embeds, smoke tests and token counts for it, and the live resolver
  reads it as not installed. A per-model count of calls in flight
  covers embeds no story owns, such as `Test embedder`. A swap started
  in this session reaches the store only when it finishes, so each
  operation records its target model when it is admitted and the check
  reads that, not the stored marker alone. So an embed
  can now be refused because a remove is under way, which 7.8, 7.12
  and 7.16 handle as an embedder error.
- **Ready installs only.** 7.5's scanners list damaged folders, so 7.5
  also filters the two lists that would offer them: the Memory card's
  local picker and the swap candidates.
- **One probe per endpoint.** In-flight probes are shared by provider
  and model today (`lib/actions/settings/embedder.ts:80`); the key
  gains the endpoint, and a default is committed only once its
  dimension is stored, so a pick made right after an endpoint change
  can't adopt the old endpoint's dimension.
- **Onboarding's dimension.** The exit action stores a probed
  dimension by putting it in the cached models of the provider value
  it inserts, since the dimension writer needs a stored provider.

### C8 — App-level controls, and the diagnostics gate

Providers: [Slice 7.9](./slices/09-appearance.md) and
[Slice 7.10](./slices/10-language-data-about-diagnostics.md).
Consumers: 7.13, and Milestone 7b.

- The theme picker (with its `System` entry, R14), the density picker
  and the language picker are components that take a value and an
  `onChange` and write nothing themselves. App Settings passes them the
  setters; onboarding's Step 1 holds their values until `Next`.
- **A theme written through its setter applies at once**, whoever
  writes it. The theme provider reads the stored id once today
  (`lib/themes/react/theme-provider.tsx:22-24`), and onboarding commits
  Step 1 through the setters. So the root provider follows the stored
  `themeId`: 7.9 pins that, with a test in which a setter-only write
  changes the applied theme without a remount.
- **Language (R22).** The translate function is imported directly in
  about 250 production files and nothing subscribes to a change, so a
  new language shows only after the app's tree is rebuilt. In App
  Settings a change is stored at once and applies at the next start,
  and the tab says so: rebuilding there would reset navigation under a
  story. In onboarding it applies at once, by rebuilding the tree,
  because nothing is open yet. 7.10 builds the rebuild:
  `rebuildInUiLanguage(code)` applies a language and remounts everything
  under the root layout, writing nothing, and `appliedUiLanguage()` says
  which language is showing; both come from the `lib/i18n` barrel.
  Step 1's language picker calls the first when a language is picked,
  not at `Next`, and opens on the second. A remount drops component
  state, so 7.13 keeps Step 1's picks outside the remounted tree and
  comes back to Step 1 with them. The desktop menu, built in Electron
  main at start, follows at the next start. The check that a pick
  shows at once is 7.13's, with a temporary locale of its own.
- **The reader document's props.** The reader renders in a document
  with its own JS context on Android, so app state reaches it only as
  props: the theme id does today. 7.9 owns that prop surface and adds
  accent, density and font size on the reader document, and the accent
  alone on the model-card document, which renders no reader content.
  7.10 adds the UI language to the reader
  document, since i18n is a module singleton fixed at English there
  (`lib/i18n/i18n.ts:35-38`) and the reader's chrome would otherwise
  stay English on Android. The model-card document renders no app
  text. The second of the two to land rebases.
- `useDiagnosticsGate()` returns whether capture is in effect, the
  stored switch, and whether a dev build forces it on. 7.10 builds it
  for the Diagnostics tab's locked master switch; Milestone 7b's hub
  and probe read it.

### C9 — Which model a failure names

Provider: [Slice 7.7](./slices/07-model-lists-capability-editors.md).
Consumer: 7.14. Sequenced.

A window failure, and a cut-off reply's window mark, each persist the
provider and model that produced them (`systemFailure` sits at
`lib/db/story-entries/entry-metadata.ts:197`), so `Set window` lands on
that model's editor after a restart and after the assignment has
changed. `Fix profile` needs no such record: it follows the failure's
slot as the slot stands now.

### C10 — Provider defaults

Providers: [Slice 7.3](./slices/03-settings-write-layer.md) (the shape
and the actions) and
[Slice 7.11](./slices/11-profiles-model-settings-form.md) (the
entries). Consumer: 7.13.

- `PROVIDER_DEFAULTS` is a partial record keyed by provider type. An
  entry holds the narrative profile, the agent profiles, and the
  assignment table by profile name
  ([`onboarding.md → What gets seeded silently`](../../../ui/screens/onboarding/onboarding.md#what-gets-seeded-silently)).
- **A type with no entry takes the no-defaults path:** seeding writes
  an unset narrative profile, and `Reset Profiles` shows canon's "no
  recommended defaults" copy. OpenAI-compatible never has an entry.
- **A default whose model is absent from the fetched list seeds
  unset**, not pointing at a model that isn't there.
- **The seed composes.** It is a statement builder that takes a
  provider value, checks each default's model against that value's
  fetched list (the predicate below; its flagged entries and custom
  ids), and returns the profile and assignment writes without running
  them. So
  onboarding's exit action can put the provider insert, the seed, the
  embedder pointers and the stamp in one transaction (R6), and
  `Reset Profiles` runs the same builder against the stored default
  provider.
- **No default provider** means the no-defaults path too: reset leaves
  the unset narrative profile C2 guarantees.
- **The type follows `ModelSettings`.** A role's defaults are
  `{ modelId: string } & ModelSettings`, derived from the settings
  schema and naming no field of their own, so 7.6's change of the
  thinking budget reaches them with no edit here.
- **An empty model list is unknown, not wrong (R25).** The absent-model
  rule applies only when a fetched list exists. "A fetched list"
  means a catalog fetch stored it: `cachedAt` is set and at least one
  cached entry carries `listed`. Within the app the flag comes only
  from a catalog fetch's listing: through the catalog-store writer, or
  onboarding's insert of the list it fetched (7.13 builds the value
  with `listed: true` on every entry its fetch listed and `cachedAt`
  at the fetch's time, and inserts it through `addProviderOps` in one
  transaction). The catalog-store writer sets the flag on every entry
  its fetch listed, a custom id the fetch also lists included, and
  each landed refresh sets the flags afresh.
  An entry kept only because its id is a custom id carries none, and
  neither does an entry a dimension probe appended, so a fetch that
  listed nothing reads as unknown though it set `cachedAt`, and still
  does once a custom id it kept is removed. An entry stored before the
  flag existed reads as unknown until the next refresh.
  The probe appends an entry for a model the cache doesn't hold and
  updates one it holds, and an entry it appends never makes a list. So the
  catalog-store writer sets `cachedAt` and
  the flags, the endpoint wipe and `Clear model cache` remove them, the
  probe sets neither, and onboarding's inserted provider (7.13) carries
  `cachedAt` and the flag on each entry its fetch listed. 7.3 exports
  the one predicate; 7.11's profile health, the model picker's broken
  mark and 7.13's banner all read it, so a card and its picker agree. After
  `Clear model cache` or an endpoint change, a reset seeds the
  defaults as written, and a profile whose model can't be checked
  against an empty list doesn't read as broken.
- **The single-model pick (R6)** is not the builder's: onboarding adds
  statements beside it that set the narrative profile's model and, by
  R6's amendment, insert a `Default` agent profile on the same model
  with every registry agent assigned to it.
- 7.3 ships the type, the seed and reset actions tested against a
  fixture table, and an empty constant. 7.11 fills the entries, with
  the model ids supplied by the developer at its planning.

### C11 — Shared files

- `lib/db/app-settings/app-settings-schema.ts`: 7.3 owns the provider
  and profile shapes. 7.9 retypes `readerFontScale` in the same file's
  appearance block (`:13`) and owns that block.
- `lib/db/app-settings/model-settings-schema.ts` and
  `lib/ai/model-settings.ts`: 7.6 owns them in this milestone.
  Milestone 7c's close slice adds its two fields, and can land first.
  [Milestone 7c's C8](../07c-story-settings-memory-engine/milestone.md#c8--shared-files)
  lists the files the two milestones share.
- `lib/ai/catalog.ts`: 7.2 owns it. 7.3's merge lives in
  `lib/ai/model-capabilities.ts`; 7.3 edits `catalog.ts` only if it
  lands second and so makes the function detected-only (C1).
- `lib/ai/providers.ts` and `lib/ai/generate.ts`: 7.1 migrates them,
  then 7.6 rewrites the adapter switch. 7.15's change to `getModel` and
  `prepareGeneration` is a few lines in `generate.ts` and `model.ts`;
  the second of it and 7.6 to land rebases.
- The pipeline files 7.1 and 7.15 both edit, unordered:
  `lib/pipeline/definitions/per-turn.ts` (7.1 moves its stream aliases,
  7.15 its settings read), `periodic-classifier.ts`, and
  `lib/pipeline/runtime/orchestrator.ts` and `lib/pipeline/types.ts`
  (7.15's context field; 7.1's bare-error change turns out to sit in
  `periodic-classifier.ts` alone). Different lines; the second to land
  rebases. 7.3 edits `per-turn.ts` too, removing the capability read
  beside 7.15's settings read (R19).
- `lib/ai/embedding.ts`: 7.1 migrates it to v7, then 7.12 rebuilds the
  embed path. 7.6 leaves embedding construction alone.
- `app/settings/index.tsx`: 7.4 owns it. 7.7, 7.9, 7.10, 7.11 and 7.12
  add panels through the shell's tab registry and don't edit the route,
  except 7.7's two edits: it passes each applied link to the panels as
  `linkRequest`, which 7.11's Profiles landings read with no further
  route edit, and it reads the link keys from the route's own params
  ([7.7's notes](./slices/07-model-lists-capability-editors.md#developer-decisions)).
- `electron/main.ts`: 7.2 edits the `onHeadersReceived` listener; 7.5
  and 7.8 add embedder IPC handlers; 7.10 makes the menu and the
  failed-boot dialog follow the UI language.
- The embedder download dialog: 7.8 adds the Hugging Face id path,
  7.9 passes the accent to its model card, and 7.13 calls it from
  Step 4. Whichever lands later rebases.
- The reader's system-entry copy and actions: 7.3 adds the
  `no-model-selected` kind, 7.4 retargets the config fix links, 7.15
  takes the guard off the pushes, 7.7 adds the `Set window` links and
  7.14 the fix landings.
- **Migrations.** Only 7.9 needs one (the font-scale retype), and it
  lands as 7.9's first PR, ahead of the rest of that slice, so no
  day-one slice waits behind the shell for it. A slice that finds it
  needs another says so in its plan and generates it after 7.9's.
- Files more than one slice edits that the lines above don't name;
  the second to land rebases: `lib/diagnostics/sinks/http-redaction.ts`
  and `lib/ai/transport/fetch.ts` (7.2, 7.3, 7.6);
  `lib/boot/bootstrap.ts` and `lib/boot/use-bootstrap.ts` (7.2, 7.3,
  7.4, 7.7, 7.10, 7.12); `app/_layout.tsx` (7.7, 7.9, 7.10, 7.13);
  `app/reader-composer/[branchId].tsx` and the reader document's prop
  types (7.7, 7.9, 7.10, 7.14, 7.15);
  `components/compounds/app-actions-menu.tsx` (7.10, 7.15);
  `components/compounds/provider-setup-form.tsx` (7.2, 7.3, 7.4, 7.11);
  `lib/actions/settings/embedder.ts` (7.3, 7.12);
  `components/compounds/provider-model-picker.tsx` (7.11, 7.14);
  `components/story-settings/memory-panel.tsx` (7.5, 7.12, 7.16);
  `e2e/tests/structured-force-on.spec.ts` (7.3, 7.6).
- Locale files: every slice adds keys. No slice renames another's.
- Milestone 7b's slices run beside this milestone's and edit some of
  these files: the orchestrator and three pipeline definitions, the
  retrieval phase, the capture fetch, Electron main and the native
  bridge, the diagnostics barrel, the root layout and the model-card
  fetch.
  [Its C7](../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)
  lists each with the slices on both sides, and slices 7.3, 7.5, 7.6,
  7.8, 7.9, 7.10, 7.12 and 7.15 here carry the matching line.

### C12 — Canon and flips

- **The rulings land in canon first.** The rulings under
  [Open questions](#open-questions) change canon, and go through one
  `aventuras-design` pass. No slice starts the tasks a ruling governs
  before that pass lands. Not gated, and startable now: 7.1 whole;
  7.2's wire table, its fetchers for the sources canon already names,
  and the CORS proof; 7.3's removal, model-list writers, endpoint wipe
  and catalog-store guard; 7.5 except the remove refusal (the default
  control's removal is startable too: canon already puts that choice
  on Memory alone); 7.9's wiring except the theme's `System` entry;
  7.10's Data, About, gate hook and locked switch; 7.15's snapshot.
  Also startable, since no ruling governs them or canon already allows
  them: 7.2's refresh, its mock catalog route, the secret registration
  and `Test`'s key-check routes (canon lets `Test` use an auth
  endpoint); 7.3's `deleteProfile`. 7.14's provider deletion follows
  rules canon already holds, though the graph holds 7.14 itself.
- **Each slice's PR makes the canon edits its doc lists**, among them
  the stale notes this planning found in canon and in code comments.
- **Flips.** 7.6 flips `structured-force-on.spec.ts`, which pins the
  control as unwired. 7.11 removes the interim provider form and
  `quickWireModel` (`providers.ts:129-158`). Of the three placeholder
  exports with no caller today, `setDefaultProvider` gains one in 7.4,
  and the other two go: `upsertProfile` because it can't unset a field
  (7.3 removes it; `createProfile` and the session's profile patch
  replace it), `setAssignments` for C2's per-slot operation. 7.4 keeps the interim form's assignment half
  (C3): removing it before Profiles exists would leave no way to point
  an agent at a model.
- **Un-parking.** 7.1 removes the AI SDK v7 entry from
  [`parked.md`](../../../parked.md).

## Definition of done

- **v7 everywhere.** The unit and E2E suites are green on AI SDK v7.
  An Android dev client boots and runs a turn, the web export loads,
  and the Node-side scripts and Playwright specs load the SDK. A test
  with a delayed mock shows a second attempt running after the first
  times out. A test that runs the SDK against React Native's abort
  classes passes with the shim and fails without it.
- **Seven types.** For each provider type, captured-request tests pin
  the URL, the auth placement, and the body for a reasoning level, for
  forced native structured output and for a custom JSON key. A manual
  turn has run against each hosted type, recorded in Slice 7.6's notes.
- **Desktop CORS.** NIM, Anthropic and the E2E mock each list models
  and generate from the desktop app, in dev mode and in packaged mode,
  recorded in Slice 7.2's notes; NIM's manual turn in the packaged app
  is in Slice 7.6's.
- **No key in the call log.** With capture on, a key typed in
  onboarding's Step 3, a key under `Test` before it is saved, a custom
  header value, and a key replaced while a run is still using it each
  appear redacted in the captured call (vitest, one test per path).
- **Writes.** A removed key stays removed after a rehydrate. An
  endpoint change clears the model cache and keeps the overrides. A
  capability override of `false` beats a detected `true`, and turning
  tool calling off for a model makes a chapter close refuse at
  pre-flight (vitest).
- **One tab, one save.** Editing a provider's key and switching to
  Profiles prompts. Discard restores the stored value. Adding a
  provider needs no Save, and deleting one asks first (E2E).
- **A run keeps its settings.** Changing the classifier's profile
  between a turn's pre-flight and its fallback classifier phase leaves
  that phase on the old profile; changing a provider's key between two
  tool steps of a chapter close leaves the later step on the old key.
  The next run uses the new values. Both tests fail on the code as it
  stood before Slice 7.15, shown by a mutation check (vitest). From a
  story with no failure entry, the Actions menu opens App Settings over
  a running turn with no leave modal, and Back returns to the story
  (E2E).
- **Skipped setup still works.** After skipping onboarding at Step 1
  and adding a provider in App Settings, Profiles shows a narrative
  card to set a model on, and that provider is the default (E2E).
- **Fix links land.** A context-window failure's `Set window` opens
  that model's window editor; `Fix profile` opens the failing slot's
  profile.
- **Profiles.** An edited profile's reasoning level and custom JSON
  appear in the captured request, and its timeout shows as a first
  attempt that times out and a second that runs. Deleting an agent profile
  unsets its assignments after the dialog, and a dirty Assignments
  draft saved afterwards doesn't point a slot back at it.
  `Reset Profiles` re-seeds from the defaults. The interim provider
  form is gone.
- **Remove is safe.** Removing a local model is refused while a story
  using it has a run, a drain or a swap in flight (vitest on the
  removal path).
- **Local embedders.** With `tokenizer.json` deleted from an installed
  model, the Embedding models tab shows it damaged with Remove, the
  story-creation gate refuses it, and a story on it names the reason.
  A model installed from files embeds, on desktop and on Android.
- **Provider embedding.** On the Memory tab's card, a provider default
  can't be committed while its dimension probe fails. A 200-row embed
  splits by token budget.
- **Appearance and language.** Density, reader font size, the accent
  override and the jump button each visibly apply on desktop and on
  Android, inside the reader too. A database holding the old numeric
  font scale still boots. After a restart, a temporary second locale
  shows in the UI, the reader's chrome on Android and the desktop menu;
  in onboarding it shows at once. It is removed before the slice
  merges.
- **First launch.** A fresh database opens onboarding. A native key
  seeds profiles and a working turn, with the E2E harness sending the
  native provider's requests to the mock (or, if the harness can't
  intercept them, by a manual run recorded in Slice 7.13's notes). An OpenAI-compatible server with
  one model needs no model pick. `Skip` lands on the story list with
  the banner naming what is missing. Closing the app on Step 3 and
  reopening shows the wizard again (E2E on a fresh-database fixture).
- **Canon.** The canon batch has landed, and each slice's canon edits
  are in its PR.

## Open questions

- **Unaudited.** The contract audit ran its two rechecks and stopped,
  as planned. Nothing rechecked what the second recheck and the slice
  writers' reports then changed: C1's replace-every-response CORS rule
  and NIM's and NanoGPT's key-check routes, both since run against the
  live servers with real keys in Slice 7.2
  ([Implementation notes](./slices/02-provider-catalogs-cors.md#implementation-notes)),
  and its detected-only meet; C2's kept keys, its
  refresh rule, the landed-or-refused result, the narrow provider
  patch, the stale-reference refusal and the named secret-registration
  function; C3's shared shell, its link-while-open rule and the
  retargeted fix links; C4's move to Slice 7.15 and its
  embeds-stay-live decision; C5's shim, read from package source, its
  `any` path then run on an Android dev client in Slice 7.1 (a turn and
  its Stop) and its `throwIfAborted` path only in Node, under
  abort-controller 3's classes (`lib/ai/hermes-abort.test.ts`)
  ([Implementation notes](./slices/01-sdk-v7-abort-contract.md#implementation-notes));
  C7's removal design, its per-endpoint probe and onboarding's
  dimension; C8's language rule; C10's empty-list rule; and the splits
  that made Slices 7.15 and 7.16. The final audit's own fixes had no
  audit either: the store reload on a stale-reference refusal and the
  stale-store error on immediate writes (C2); the `cachedAt` test for
  a fetched list (C10); the in-flight targets a remove reads and the
  exports 7.8 takes (C7); the theme following its stored id (C8); the
  request body on structured calls (C5); R6's landing rule; and each
  slice doc's last amendments. Read them all at slice planning.
- **Canon batch: landed 2026-12-03.** Twenty-six rulings were made at
  promotion (2026-12-02), the last eight at the audits' and the slice
  writers' triage. One `aventuras-design` pass landed them, in seven
  commits, with Milestone 7c's R1 and R6.5; it amended R5 (the Data
  tab's gate) and R8 (`Fix profile`), each marked below. A slice's
  "if the batch hasn't" canon edits check against it. What each is,
  and the canon it changes:
  - **R1, providers.** Seven types (Anthropic, OpenAI, Google,
    OpenRouter, NanoGPT, NVIDIA NIM, OpenAI-compatible), ported from
    the v1 app's provider code, on AI SDK v7. Not ported: its response
    patch that reports zero usage, and its always-on JSON repair, both
    of which contradict canon. Canon: `tech-stack.md`, `parked.md` (the
    v7 entry).
  - **R2, structured output.** `auto` puts the format in the prompt on
    every type. The control shows two options, `In the prompt` (stored
    `auto`) and `Native` (`force-on`); a stored `force-off` behaves as
    `auto`. `Native` sends even when the model's flag reads `false`.
    Canon: `patterns/model-settings.md`, `app-settings.md` (Override
    semantic), `testing.md`, `tech-stack.md`.
  - **R3, reasoning.** An effort level replaces the token budget (C5).
    The roadmap's question of what bounds the slider dissolves. Canon:
    `data-model.md` (App settings storage, two places),
    `patterns/model-settings.md`, `app-settings.md`,
    `generation-pipeline.md` (Fatal error categories: when reasoning
    counts as carried, a stored `none` included, and `effort` among the
    hint's words), `story-settings.md` (An override row). A model
    flagged off for reasoning gets no reasoning field (C5).
  - **R4, save scope.** One session per tab, as C3 lists. Canon:
    `app-settings.md` (Save session, Mobile expression),
    `save-sessions.md` (Where applied, and a per-tab variant),
    `collapse.md` (Two-pane navigation surfaces) and `touch.md` (Save
    bar on phone), which still describe one session across tabs.
    Milestone 7c's R1
    ([its Open questions](../07c-story-settings-memory-engine/milestone.md#open-questions))
    extends this ruling to Story Settings and edits three of the same
    docs (`save-sessions.md`, `collapse.md`, `touch.md`), so the two
    belong in one canon pass.
  - **R5, a run's settings and leaving a story.** As C4. App Settings
    is not restricted during generation; Story Settings keeps its run
    gate. **Amended 2026-12-03 at the canon batch:** App Settings' Data
    actions (full backup, restore, export all stories) disable while
    the story under App Settings holds its edit gate, since reaching
    App Settings no longer leaves the story through the abort-confirm
    that made a backup safe. They are stubs in this milestone;
    Milestone 9.3 wires them with the gate. Canon:
    `app-settings.md` (During a run), `principles.md` (What's gated,
    the tooltip), `parked.md` (Backup / export consistency).
    Canon: `generation-pipeline.md` (Transaction lifecycle),
    `principles.md` (Edit restrictions during in-flight generation, and
    the story-leave modal under Affordance loci), `app-settings.md`,
    `observability.md` (Privacy and Header redaction: the set grows
    for the session, header values hide by name, C2),
    `architecture.md` (Truncation cross-check) and `toast.md`, which
    still run `Set window` through the leave guard.
  - **R6, onboarding.** Four steps on every path. Step 3's button is
    `Next`; it fetches the model list and writes nothing. `Finish` or
    `Skip` on Step 4 writes the provider, the seeded profiles and (on
    `Finish`) the embedder in one action and stamps completion; a skip
    from an earlier step writes Step 1 only. After `Finish` a native
    pick lands on the story list and an OpenAI-compatible pick on
    Profiles or Providers. Closing the app mid-wizard is not a skip:
    the wizard opens again. A full settings reset reopens it too. When
    an OpenAI-compatible server lists exactly one model, the narrative
    profile gets it. Step 4's advanced-setup link is a skip from Step
    4: it writes the provider and the stamp and lands on Embedding
    models, seeding as any skip from Step 4 does. "Exactly one model"
    counts the models not detected as embedding models. After `Finish`,
    an OpenAI-compatible pick whose server listed no usable model (none,
    or only embedding models) lands on Providers with the custom-id
    field highlighted. Any other `Finish` that leaves the narrative
    profile without a model lands on Profiles: an OpenAI-compatible pick with several models, a native
    type with no defaults entry, or one whose default model is absent
    from the fetched list. Otherwise it lands on the story list. A skip lands on the story list
    whatever it leaves unset; the banner says what is missing. A curated embedder already installed
    and ready skips the download. Canon: `onboarding.md`
    (Cross-cutting decisions, Steps 3 and 4, Path A, Skip behavior) and
    its wireframe; `memory/model-management.md` (its onboarding
    paragraph, which sends the link to a different tab and has it
    return to the wizard); `app-settings.md` (Onboarding adjacency,
    which calls a skip permanent). **Amended 2026-12-03 at the canon
    batch:** the one-model OpenAI-compatible path also seeds one agent
    profile, `Default`, on that model, with every agent in the registry
    assigned to it, so `Finish` leaves no agent unassigned and the
    profile-errors banner doesn't fire, as Slice 7.13's E2E expects.
    Canon: `onboarding.md` (What gets seeded silently).
  - **R7, desktop CORS.** As C1. Canon: `architecture.md` or
    `tech-stack.md`, wherever the desktop transport is described.
  - **R8, provider defaults and the unset profile.** As C10 and C2.
    Canon: `data-model.md` (App settings storage), `onboarding.md`
    (What gets seeded silently), `app-settings.md` (Reset Profiles),
    `generation-pipeline.md` (Config pre-flight validation) and
    `reader-composer.md` (Error surface: the new kind, and the
    provider-missing rows, which become `Fix default` as the code has
    it and lose the one describing a per-agent default the resolver no
    longer has). **Amended 2026-12-03 at the canon batch:** the
    provider-missing rows read `Fix profile`, not the code's
    `Fix default`: the fix re-picks that profile's model, and no
    default is involved since the per-agent default is gone. Like every
    `Fix profile`, it follows a story override of the slot. Slice 7.14
    changes the code's label.
  - **R9, which types embed.** OpenAI-compatible only. Native cards
    read `Embedding models · none`, and onboarding's provider-embedder
    group appears only for an OpenAI-compatible pick. Canon:
    `app-settings.md` (Models — split by capability),
    `memory/retrieval.md`, `onboarding.md` (Path B), a `parked.md`
    entry for native embeddings.
  - **R10, the embedder's input window.** An input-window chip on
    embedding model rows writes
    `capabilityOverrides[modelId].maxInputTokens`. Assigning a
    tokenizer to a provider embedder is parked. Canon: `app-settings.md`
    (Context window), `memory/retrieval.md`, `parked.md`.
  - **R11, UI language.** It ships with its wiring: the stored code is
    applied, seeded once from the OS locale (English when unsupported,
    no stored `System` value), and the desktop's main-process strings
    follow it. When a change shows is R22's. Canon: `app-settings.md`
    (Language), `onboarding.md` (Step 1).
  - **R12, the rail.** As C3: nine tabs in this milestone, Memory
    holding the default-embedder card only. The `translation` tab and
    the `translation` and `retrieval` rows in Assignments (7.11) and in
    Story Settings' override picker (7.14) are hidden until a pipeline
    reads them. A story that already stores one of those two overrides
    keeps showing its row, so it can be cleared; only `+ Add override`
    hides them. Story Settings loses its `calendar` and `pack` rail
    entries (Milestone 7c removes them).
    Canon: `app-settings.md` (Layout, Section split) and its wireframe,
    `story-settings.md`.
  - **R13, the banner's host.** The story list hosts the three-variant
    banner. App Settings shows profile errors on the cards and has no
    banner. Canon: `app-settings.md` (Per-profile error states),
    `story-settings.md`, `story-list.md` (its banner section names two
    variants); `banners.md` stands, with the no-embedder variant firing
    exactly when story creation would refuse.
  - **R14, theme.** The picker has a `System` entry, the default, in
    App Settings and in onboarding. Canon: `onboarding.md` (Step 1).
  - **R15, the Diagnostics tab.** "Performance stats + raw-settings
    export" leaves v1: an export would carry keys in plain text. The
    per-story activation section is copy and a link. Canon:
    `app-settings.md` (Diagnostics).
  - **R16, provider behaviours.** Ported from the v1 app: extraction of
    `<think>` tags, NIM's exclude patterns on the fetched list,
    OpenRouter's attribution headers naming this app, and Google's
    safety settings off. Capability flags are detected from the sources
    that code reads, windows from the three fields C1 names. OpenAI's
    Responses API runs with `store: false`. `customHeaders` joins the
    provider shape and the redaction set. The detection sources and the
    NIM filters are as C1 lists them; `Test` checks a key by a route
    that needs one. Canon: `architecture.md` (Detection),
    `data-model.md` (the `customHeaders` shape C2 pins),
    `observability.md` (redaction).
  - **R17, embedder edges.** The execution-provider picker shows only
    where the runtime offers more than one. A provider embedder whose
    dimension is unknown at run time is probed once instead of
    failing. Canon: `memory/model-management.md`, `app-settings.md`.
  - **R18, `taggedBlockReliable`.** It leaves `capabilityOverrides`;
    the later of the two designs that disagree listed it by mistake.
    Canon: `data-model.md`, `architecture.md`, `memory/retrieval.md`.
  - **R19, piggyback's switch.** Piggyback fires on the story's
    `piggybackMode` alone; the capability flag it also demanded is
    deleted (C2). This pulls forward the code half of the roadmap's
    "piggyback as the user's switch"; the panel and the per-model
    record stay with Milestone 7c. Canon: `memory/piggyback.md` already
    says so; `data-model.md` and `architecture.md` lose the flag (with
    R18).
  - **R20, the narrative profile and the default provider.** The
    narrative profile always exists, unset until a model is picked. The
    first provider added becomes the default when none is set. Canon:
    `data-model.md` (App settings storage), `app-settings.md` (Default
    provider, Narrative profile).
  - **R21, removing an embedder in use.** Refused while any story
    using the model has a run, a drain or a swap in flight (C7). Canon:
    `memory/model-management.md`, `app-settings.md` (Installed local
    models).
  - **R22, when a language change shows.** At the next start in App
    Settings, at once in onboarding (C8). Canon: `app-settings.md`
    (Language), `onboarding.md` (Step 1).
  - **R23, removing a model row.** The remove control sits on custom
    ids only: a refresh would bring a listed model back. Canon:
    `app-settings.md` (Provider list).
  - **R24, one place picks the default embedder.** The Memory tab's
    card; the Embedding models rows lose `Set as default` (C3). Canon:
    `app-settings.md` (Installed local models),
    `memory/model-management.md`.
  - **R25, an empty model list is unknown.** As C10. Canon:
    `app-settings.md` (Per-profile error states, Reset Profiles).
  - **R26, embedding models stay out of generation pickers.** The
    model picker doesn't offer a model that resolves as embedding-only
    for a generation slot (7.14). It reads the capability through C2's
    merge, so an override can bring a misfiled model back. Canon: `patterns/provider-model-picker.md`.
- **Moved out of the milestone by a ruling.** Era flips and both
  Calendar tabs (Story Settings' and App Settings' default-calendar
  tab) go to M8.3, since no calendar with eras exists before it. Both
  Translation forms go to M8. Story Settings' Pack tab is parked; the
  registry and validator stay, in Milestone 7c, as a guard on the
  bundled pack. The classifier's tuning signal and thresholds go to
  followups. The roadmap carries each from this commit.
- **Facts a slice's first task settles.**
  - 7.1: that every v7 package loads under Metro on Android, the web
    export, the Electron renderer, and the Node-side loaders; that the
    sent request body is still readable, which the `max_tokens` check
    depends on; that a stream ends cleanly on abort. Slice 7.1 answered
    all three
    ([Implementation notes](./slices/01-sdk-v7-abort-contract.md#implementation-notes)).
  - 7.2: the CORS proof in C1, and whether the packaged app can reach a
    plain `http://` server on the local network. Slice 7.2 answered
    both, and its listener also answers a preflight's error status with
    `204`
    ([Implementation notes](./slices/02-provider-catalogs-cors.md#implementation-notes)).
  - 7.6: what budget the Anthropic and Google adapters derive from each
    reasoning level on models that take a budget, and how that moves
    the sent `max_tokens`.
  - 7.8: which execution providers each shipped runtime build offers.
    Slice 7.8 answered it by runs for Linux (dev and packaged) and
    Android (the slot AVD), and from the binaries for macOS and
    Windows
    ([Implementation notes](./slices/08-local-embedder-install.md#implementation-notes)).
- **Sizes.** By their writers' counts no slice is over twenty tasks
  after the moves this planning made. Slices 7.3 (19 to 20), 7.5 (18,
  which its writer suspects is nearer 20 to 22), 7.6 and 7.9 (about 19
  each) sit closest. 7.3's split, if its plan passes twenty, is the
  provider defaults as a slice of their own; 7.5's is the swap trap;
  7.12's is the Providers tab's three editors. 7.9's split, if its plan
  passes twenty tasks, is the accent override on one side and density
  with font size on the other; the document's props are pinned either
  way. The developer ruled at promotion that a slice a little over
  twenty is fine, so a split is for a plan that lands well past it, not
  at 21 or 22. 7.9's reading-size setting also makes reader prose 18 px
  by default, canon's figure, where it takes the browser's size today.
- **Keys for the manual turns.** Slice 7.6's turn against each hosted
  type needs an account on six services. The developer supplies them,
  or says which types go unproven.
- **No slice owns these; each is in followups from this commit.**
  Reader prose never uses the theme's reading font, so two themes'
  bundled fonts never show. A malformed appearance value sends boot to
  the recovery screen, whose one action resets everything, where canon
  says it falls back to defaults. Nothing binds the status-bar style
  canon describes. The theme type has no line-height multiplier,
  harmless while every theme ships the default. The theme audit script
  doesn't run the accent derivation canon says it does.
  `classifierWindowMaxEntries` has no surface either, and no followup:
  the 2026-12-01 ruling keeps it an internal default.
- **Model ids for the defaults.** The developer supplies them at 7.11's
  planning, and decides there whether NIM gets an entry.
- **OpenRouter's cache marker.** `parked.md`'s note on it is stale
  twice over; whether the system-prefix marker admits OpenRouter is
  7.6's question.
- **What the other two milestones consume from this one.** Milestone
  7b: the leave rule and the run snapshot (C4), `useDiagnosticsGate`
  (C8), and the per-story activation link 7.10 leaves hidden until the
  probe's toggle exists. Milestone 7c: the tab registry and the per-tab
  session (C3), C2's operations (7c adds three: a default story
  settings patch, one mode's default suggestion categories and the lore
  cap), the model settings form's owner table (7c adds the close
  switches' slot and their presentation), the Memory tab's card,
  `Set window`'s landing, and the run's settings snapshot (C4).
- **Left with the other two milestones.** Milestone 7b: the
  Diagnostics Hub, the probe and its design packet, four rulings on
  the hub's rows, and the cap and eviction half of the HTTP-call item
  (its action-id half is 7.12's, at both embed call sites), the action
  id on the classifier's description embeds, and embedder downloads,
  which Milestone 7b ruled stay out of the call log. Milestone 7c,
  whose promotion has since ruled on its items
  ([its Open questions](../07c-story-settings-memory-engine/milestone.md#open-questions)):
  Story Settings' save scope (per tab, its R1), the lead field's place
  in a save (outside it, written at once, its R2), the bundled pack's
  include rule (its C7 and R4), the classifier status block's counts
  (its R5) and the reader's two classifier failure toasts, the
  reconcile embed timeout, the lore cap with its App-wide limits row,
  memory headroom, the Advanced tab's export (none: M9.4 owns it, its
  R6.1), the default-story-settings session operation (three
  operations, its C4) and the effective-dimension row's place in the
  Story Defaults mirror (written at once inside the Memory tab, its
  R6.5). Milestone 7b's roadmap entry carries its items, and Milestone
  7c's milestone doc its own.
