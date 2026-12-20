# Slice 7.13 — Onboarding and the story list's banner

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:**
  [Slice 7.2](./02-provider-catalogs-cors.md) (`fetchModelCatalog`
  with its signal and 30 s bound, `testProvider` with its key-check
  routes, `BUILT_PROVIDER_TYPES`, the wire table, the mock's OpenRouter
  catalog and key check: C1),
  [Slice 7.6](./06-provider-adapters.md) (every native type generating,
  so a native `Finish` ends in a working turn),
  [Slice 7.9](./09-appearance.md) (the theme picker with `System` and
  the density picker, and their setters: C8, R14),
  [Slice 7.10](./10-language-data-about-diagnostics.md) (the language
  picker, its setter, the `ui_language` seed, and
  `rebuildInUiLanguage(code)` and `appliedUiLanguage()` from the
  `lib/i18n` barrel: C8, R11, R22),
  [Slice 7.11](./11-profiles-model-settings-form.md)
  (`PROVIDER_DEFAULTS`' entries, C10; the `slot` and `profileId`
  landings and their builders, C6; `profileProblemsOf` and the cards'
  error states, with R25's empty-list rule, R13) and
  [Slice 7.12](./12-provider-embedding-embedder-block.md) (the probe
  that takes a provider value, C7; the exported embedder-defaults
  statement, with its effective-dimension drop). Through them:
  [Slice 7.3](./03-settings-write-layer.md) (C2 and
  `AppSettingsStaleStoreError`, C10's seed builder and fetched-list
  predicate, R20's unset narrative profile),
  [Slice 7.4](./04-app-settings-shell-session.md) (the shell, the
  `add=1` landing, and `components/app-settings/settings-links.ts` with
  its first builders), [Slice 7.7](./07-model-lists-capability-editors.md)
  (the `highlight=custom-id` landing and its builder) and
  [Slice 7.5](./05-local-embedder-health.md) (installed-model state and
  the gate's reasons).
  No edge with [Slice 7.8](./08-local-embedder-install.md): both touch
  the embedder download dialog, and the second to land rebases (C11,
  [Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** none
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md):
  `app/_layout.tsx`, where this slice adds the onboarding gate and 7c.2
  mounts its lead picker's host. With
  [Slice 7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md):
  the `lib/actions/settings` barrel and 7.3's rehydrate test table. The
  second to land keeps the other's lines (the last paragraph of
  Acceptance criteria).

## Goal

A first launch opens a four-step wizard that sets the app's basics, a
provider and an embedder, and writes them in one action at its exit;
a skipped or partial setup leaves the story list naming what is still
missing. This delivers the root gate on `onboarding_completed_at`, the
four steps on desktop and phone, the exit action and its landings, the
story list's banner with all three variants, a fresh-database E2E
fixture with the specs the milestone's Definition of done gives this
slice, and the canon lines they change.

## Background

Nothing reads `onboarding_completed_at` today: the app boots to the
story list whatever it holds (`app/_layout.tsx:115`), and the story
list's banner host renders only the no-providers variant
(`components/story/app-banner-host.tsx:11-22`). R6 reshapes canon's
flow: four steps on every path, Step 3's `Next` fetches the model list
(and on a native pick checks the key, C1) and writes nothing, and
`Finish` or `Skip` on Step 4 writes everything in one action; closing
the app mid-wizard is not a skip, and a full settings reset reopens the
wizard. R22 shows a language picked on Step 1 at once, by rebuilding
the app's tree. Onboarding builds almost nothing of
its own below the screen: the pickers, the catalog fetch, the probe,
the seed and the settings landings are other slices' contracts, and
this slice composes them. R13 makes the story list the only banner
host.

## Required reading

- [`onboarding.md`](../../../../ui/screens/onboarding/onboarding.md#layout)
  whole, as R6, R9, R11 and R14 leave it after the canon batch (C12):
  [Cross-cutting decisions](../../../../ui/screens/onboarding/onboarding.md#cross-cutting-decisions),
  [Step 1](../../../../ui/screens/onboarding/onboarding.md#step-1--app-basics),
  [Step 2](../../../../ui/screens/onboarding/onboarding.md#step-2--pick-your-provider),
  [Step 3](../../../../ui/screens/onboarding/onboarding.md#step-3--configure-provider),
  [Step 4](../../../../ui/screens/onboarding/onboarding.md#step-4--pick-an-embedder),
  [Skip behavior](../../../../ui/screens/onboarding/onboarding.md#skip-behavior),
  [What gets seeded silently](../../../../ui/screens/onboarding/onboarding.md#what-gets-seeded-silently)
  and
  [Mobile expression](../../../../ui/screens/onboarding/onboarding.md#mobile-expression),
  with its wireframe
- [`banners.md → Variants`](../../../../ui/patterns/banners.md#variants),
  [`Mutual exclusion + priority`](../../../../ui/patterns/banners.md#mutual-exclusion--priority)
  and
  [`What does NOT trigger a banner`](../../../../ui/patterns/banners.md#what-does-not-trigger-a-banner);
  [`story-list.md → Banner — AI configuration`](../../../../ui/screens/story-list/story-list.md#banner--ai-configuration)
- [`app-settings.md → Per-profile error states`](../../../../ui/screens/app-settings/app-settings.md#per-profile-error-states),
  as R13 leaves it, and
  [`Onboarding adjacency`](../../../../ui/screens/app-settings/app-settings.md#onboarding-adjacency)
- [`embedder-download.md → Invocation contract`](../../../../ui/patterns/embedder-download.md#invocation-contract);
  [`model-management.md → Download flow`](../../../../memory/model-management.md#download-flow)
  and
  [`License attestation`](../../../../memory/model-management.md#license-attestation);
  [`retrieval.md → Capability flags — provider-side`](../../../../memory/retrieval.md#capability-flags--provider-side),
  for why a provider embedder can't become the default without a known
  dimension
- [`data-model.md → App settings storage`](../../../../data-model.md#app-settings-storage)
- [`layout.md → Surface bindings`](../../../../ui/foundations/mobile/layout.md#surface-bindings--existing-app-surfaces),
  [`navigation.md → Onboarding + wizard chrome on phone`](../../../../ui/foundations/mobile/navigation.md#onboarding--wizard-chrome-on-phone),
  [`platform.md → Safe areas`](../../../../ui/foundations/mobile/platform.md#safe-areas),
  [`OS back integration`](../../../../ui/foundations/mobile/platform.md#os-back-integration)
  and
  [`Keyboard avoidance`](../../../../ui/foundations/mobile/platform.md#keyboard-avoidance);
  [`forms.md → Select primitive`](../../../../ui/patterns/forms.md#select-primitive)
- [`code-conventions.md → Action layer`](../../../../code-conventions.md#action-layer),
  [`Syncing a store after a write`](../../../../code-conventions.md#syncing-a-store-after-a-write),
  [`i18n discipline`](../../../../code-conventions.md#i18n-discipline)
  and
  [`Testing discipline`](../../../../code-conventions.md#testing-discipline)
- [`testing.md → Fixture + seed contract`](../../../../testing.md#fixture--seed-contract),
  [`Embedder in E2E`](../../../../testing.md#embedder-in-e2e) (the
  download flow is manual-only),
  [`Mock LLM`](../../../../testing.md#mock-llm),
  [`Launch modes`](../../../../testing.md#launch-modes) and
  [`Selector strategy`](../../../../testing.md#selector-strategy)
- The milestone: the contracts it consumes,
  [C1](../milestone.md#c1--the-wire-table-model-lists-and-test),
  [C6](../milestone.md#c6--settings-deep-links),
  [C7](../milestone.md#c7--embedder-state-removal-and-the-probe) (the
  probe),
  [C8](../milestone.md#c8--app-level-controls-and-the-diagnostics-gate)
  and [C10](../milestone.md#c10--provider-defaults); those it follows,
  [C2](../milestone.md#c2--settings-writes) (redaction, the rehydrate,
  R20), [C11](../milestone.md#c11--shared-files) and
  [C12](../milestone.md#c12--canon-and-flips); the rulings R6, R8, R9,
  R11, R12, R13, R14, R20, R22 and R25 under
  [Open questions](../milestone.md#open-questions); and
  [Definition of done](../milestone.md#definition-of-done) (First
  launch, Skipped setup still works, No key in the call log, and
  Appearance and language's "in onboarding it shows at once")
- Lessons:
  [A stale typed-routes file fails a local typecheck](../../../lessons-learned/stale-typed-routes-local-typecheck.md#how-to-apply)
  (a new route),
  [KAV `automaticOffset` races layout animations](../../../lessons-learned/kav-automatic-offset-animation-race.md#how-to-apply)
  (Step 3's fields on Android),
  [`BackHandler` is not inert on web](../../../lessons-learned/backhandler-web-console-error.md#how-to-apply)
  and
  [A portaled overlay outlives screen focus](../../../lessons-learned/portaled-overlay-outlives-screen-focus.md#how-to-apply)
  (the download dialog over a step that routes away)

## Scope: in

R6, R13, R14, R22 and R25 govern almost every task here, so the tasks
start after the canon batch lands (C12). The first task, the E2E
interception proof and the fresh-database fixture, rests on no ruling
and starts once 7.2 has merged.

**First task: the harness.**

- Prove that the E2E harness can send a native provider's requests to
  the mock: the renderer's calls to OpenRouter's base URL from C1's wire
  table, the catalog, the key check and chat completions, preflight
  included, in the `dev`
  and `packaged` launch modes, with no product change (Playwright's
  request routing on the Electron context is the first route to try).
  If it can't, the native path is a manual run recorded in
  Implementation notes and the E2E covers the OpenAI-compatible path.
- A fresh-database fixture: a temp `userData` with no database and the
  fixture embedder copied in (`installEmbedderModel`,
  `e2e/harness/embedder.ts:104`), so the app runs its migrations and
  inserts the singleton itself. Every spec today boots on `db:seed`,
  which stamps onboarding (`lib/db/devtools/seed-dataset.ts:2186`).
- The mock's model lists. The E2E mock answers only
  `/chat/completions` today (`e2e/harness/mock-llm.ts:433`). 7.2 adds
  an opt-in OpenRouter catalog that takes its models and also answers
  OpenRouter's key check (`GET …/key`), which Step 3's `Next` now calls
  (C1); the native spec passes it the ids `PROVIDER_DEFAULTS.openrouter`
  names, read from the constant, never copied, or C10 seeds them unset
  as absent. This slice adds the same catalog opt-in in the
  OpenAI-compatible shape, so a spec can serve one model.

**The root gate.**

- A chromeless full-screen route, `app/onboarding.tsx`. While the
  hydrated store's `onboardingCompletedAt` is null, every route the app
  opens on renders the wizard instead; once it is set, the wizard route
  redirects to the story list. The gate reads the store, which
  `useBootstrap` has hydrated before the Router mounts
  (`app/_layout.tsx:73`), not the database. `app/_layout.tsx` is shared
  with 7.9 and 7.10 (C11); this slice lands after both and rebases.
- A full settings reset reopens the wizard (R6). The reset already
  writes the defaults' null stamp (`lib/actions/settings/reset.ts:8-14`),
  so this is the gate working, and a test pins it.
- A database whose stamp is null opens the wizard whatever else it
  holds, including a development database configured through the
  interim form. Skip is the way through.

**The wizard's state.** One reducer, component-local and pure
(`components/onboarding/onboarding-machine.ts`, the way the download
dialog keeps its machine in
`components/compounds/embedder-download-dialog-machine.ts`): the step,
Step 1's values, the type, Step 3's fields, the fetched list, Step 4's
pick, the probe and the exit's pending and error states. Nothing past
Step 1 reaches SQLite or a Zustand store before the exit (R6), and
nothing survives a close: the wizard reopens on Step 1 with Step 1's
stored values. The machine and its effects log no key: a failure's log
names the kind and the provider type, never the key.

One hand-off crosses 7.10's rebuild, which remounts everything under
the root layout, the wizard with it, and drops component state (C8).
Before calling it, the wizard puts Step 1's picks (language, theme,
density) in a module-level holder in `components/onboarding/`, in
memory only, so a close still drops it; the rebuild doesn't reload the
JS context, so module state survives it. The next mount opens on Step 1
with those picks: it reads the holder during its first render and
clears it in an effect, so a strict-mode double render can't read it
empty. A mount with nothing handed over opens on Step 1 with the stored
values. Only Step 1's picks cross: a user who came back to Step 1 and
picks a language loses Steps 2 and 3's in-memory state with the
remount, so no typed key ever sits in the holder.

**Step 1 (C8, R11, R14, R22).**

- The language, theme and density pickers 7.9 and 7.10 build, each
  given a value and an `onChange` and writing nothing itself. The theme
  and density open on their stored values, `system` and `default` on a
  fresh database. The language opens on `appliedUiLanguage()`, which
  equals the code 7.10's seed stored from the OS locale until a rebuild
  changes it. 7.10 writes that seed with the singleton insert, before
  the boot hydrate, so it is in the store when the wizard first renders.
- Picking a language applies it at once (R22): when the picked code
  differs from `appliedUiLanguage()`, the picker's `onChange` hands
  Step 1's picks over, the new code among them, and calls
  `rebuildInUiLanguage(code)`. Step 1 comes back in the new language
  with the theme and density picks kept. Nothing is written; a close
  before `Next` reopens in the stored language. A pick equal to the
  applied language hands nothing over and rebuilds nothing. Theme and
  density don't apply before `Next`.
- `Next` commits the three values through the setters App Settings
  passes the same pickers, then advances. The theme and density apply
  through their setters (C8); the language is already showing. A failed
  write keeps Step 1 up with an inline error and advances nothing.

**Step 2.**

- Four radio cards in canon's order: OpenRouter, NanoGPT, NVIDIA NIM,
  OpenAI-compatible, each offered only while `BUILT_PROVIDER_TYPES`
  holds it (C1). `Next` needs a pick. Changing the pick clears Step 3's
  fields and any fetched list.
- The footer link is an exit: it commits nothing past Step 1, stamps
  completion and lands on C6's `add=1` link, built by 7.4's builder.

**Step 3.**

- Native types: an API key field and the per-type "get a key" link,
  which opens the provider's key page in the default browser, as the
  download dialog's licence link does. The URLs are a small table in the
  onboarding module, keyed by the three native wizard types.
- OpenAI-compatible: the endpoint, required, and the key, optional.
- `Test` beside the key, as canon draws it: C1's
  `testProvider(provider, { signal })` on the typed values, which checks
  the key by its type's key-check route, its outcome shown inline, never
  blocking `Next`. On an OpenAI-compatible pick it is the one way to
  learn the endpoint works before moving on.
- The wizard mints the provider's id here and keeps it, so the typed
  value the fetch and `Test` are handed (C1 takes a value, never an id)
  and the row the exit writes are the same provider, and so are their
  captured calls.
- `Next` calls `fetchModelCatalog` with the typed value and a signal
  (C1), under a loading state. On the three native types it calls
  `testProvider` beside it with the same signal: their catalogs answer a
  bad key or none with a list, so the fetch alone proves nothing about
  the key (C1). Each call has C1's 30 s bound; Back and Skip abort both.
  `Next` writes nothing (R6), and runs on every press, so a key edited
  after a successful fetch is fetched and checked again. `testProvider`
  fetches the catalog itself before its key check (7.2), so a native
  `Next` sends that request twice; C1 pins the two calls.
  - Native: advances only when the list holds at least one entry and
    the check returns ok. A failed check, a fetch error, a timeout or an
    empty list keeps Step 3 in its error state with `Retry`, which runs
    both again; only success or Skip leaves it. A check failing with
    `auth` says the key was rejected; every other failure takes canon's
    "Couldn't reach" copy.
  - OpenAI-compatible: no key check. Advances whatever the fetch's
    outcome, holding the list, the empty list or the failure for Step 4
    and the landing.
- C1's registration rule hides the typed key: the fetch and `Test` each
  pass the typed value to `registerProviderSecrets` (C2) before their
  first request. This slice carries the Definition of done's test for
  that path. On OpenRouter the catalog request carries no key (7.2's
  wire table); the key goes out on the key check, so that is the request
  the test must find.

**Step 4.**

- One grouped Select (canon's single picker), opening on the catalog's
  `default`-tagged entry (`getDefaultCatalogEntry`,
  `lib/embedder/catalog.ts:84`).
  - **Curated local models**: `EMBEDDER_CATALOG`'s entries.
  - **Provider models**: the Step 3 list's entries detected as
    embedding (C1's `CatalogEntry.embedding`, which 7.2's fetch fills
    from the id pattern, so the list `fetchModelCatalog` returns already
    carries it), shown only for an OpenAI-compatible pick (R9) and only
    when there is one, omitted rather than disabled otherwise.
- `Finish` on a curated entry:
  - one 7.5's state reads as installed and ready skips the download and
    goes straight to the exit action (R6). A settings reset keeps the
    embedders folder, and the E2E fixture copies a model in, so this is
    a real path;
  - any other opens the embedder download dialog with its catalog init
    (C11). Declining the licence or cancelling returns to Step 4 with
    the pick kept and nothing written. An install runs the exit action.
    The dialog closes before the wizard routes away.
- `Finish` on a provider entry runs C7's probe form, which takes the
  typed provider value and writes nothing, under a pending state. A
  failure shows the probe's typed error inline and writes nothing; the
  user can retry, pick another entry or skip. Success hands the
  dimension to the exit action, which stores it, so no default lands
  without a known dimension.
- The advanced-setup link is a skip from Step 4 (R6): it writes what
  Skip on Step 4 writes, the seed and the single-model pick included,
  and lands on Embedding models.

**The exit action.** `lib/actions/settings/onboarding.ts`, exported
through `lib/actions`. An exit from Step 4 is one `runInTransaction`
call and one rehydrate after it (C2: every write rehydrates); an
earlier exit writes the stamp alone, after Step 1's setters when it
leaves from Step 1. Before any SQL is built, the exit parses what it
builds itself, the provider value and the single-model pick's
`modelRef`, against the schema in JS, so a row the schema rejects
can't send the next launch to the recovery screen. The seed's writes
are 7.3's statements, built from the code table (C10); the exit holds
no profile values to parse.

| Exit                                 | Writes                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| Skip on Step 1                       | Step 1's current values through their setters, then the stamp                               |
| Skip on Step 2 or 3, Step 2's footer | the stamp (Step 1 was committed on `Next`)                                                  |
| Skip on Step 4, advanced setup       | the provider, the default pointer, the seed, the single-model pick, the stamp               |
| `Finish`                             | the provider, the default pointer, the seed, the single-model pick, the embedder, the stamp |

- **The provider**: the parsed value with the type's default display
  name (7.4's add step's), the typed key and, for OpenAI-compatible,
  the endpoint. When the fetch returned a list, the value carries it as
  its model cache, detected values only (C1), with `cachedAt` set to
  the fetch's time and `listed: true` on each entry the fetch listed
  (C10), so App Settings needs no refetch and C10's fetched-list
  predicate reads it as fetched; without both every profile on it
  would read as unchecked. A failed
  fetch stores neither. A probed dimension goes into that cache
  (C7): the picked model's entry carries `embedding: true` and
  `embeddingDim`, the two keys the dimension writer stores together
  (`lib/actions/settings/providers.ts:73`), since that writer needs a
  stored provider. The insert is 7.3's `addProviderOps(provider)`, the
  statement `addProvider` runs.
- **The default pointer**: `defaultProviderId` is the new provider,
  set explicitly: `addProviderOps` sets it only when none is set (R20),
  and a database that reached the wizard may hold one.
- **The seed**: C10's builder, 7.3's `buildProfileSeedOps`, given the
  provider value the action inserts (whose `listed` flags and
  `cachedAt` carry the fetched list), returns the profile and
  assignment writes, which join the transaction unchanged. The exit
  action passes its table through, so tests run it against a fixture
  table rather than the shipped entries. A type with no entry, and every
  OpenAI-compatible pick, takes the no-defaults path; a default whose
  model the list lacks seeds unset. The action returns the narrative
  model it left set, or none, which the landing and the toast read, so
  they follow the same table.
- **The single-model pick (R6, C10)**: one statement beside the
  builder, not an input to it, on every exit that seeds: `Finish`,
  Skip on Step 4 and the advanced-setup link. When an
  OpenAI-compatible list holds exactly one model not detected as
  embedding (the fetch's `embedding` flag, as Step 4 reads it), a
  statement after the seed's sets the narrative profile's `modelRef` to
  it. It finds the profile by its kind, since there is exactly one
  (R20). A server with one chat model and one embedding model still
  fills it. By R6's amendment (canon batch, 2026-12-03) it also
  inserts one agent profile, `Default`, on the same model, and assigns
  every agent in the registry to it, so no agent is left unassigned
  and the profile-errors banner stays quiet.
- **The embedder**, on `Finish`: the embedder-defaults statement 7.12
  exports, the one `setEmbedderDefaults`
  (`lib/actions/settings/embedder.ts:17-39`) runs, joined to the
  transaction unchanged. It writes the pointers and the backend and
  drops `default_story_settings.effectiveDim` when the backend, provider
  or model changes, so the drop comes with it. Local: the model id, a
  null provider id, backend `local`. Provider: the model id, the new
  provider's id, backend `provider`.
- **The stamp**: `onboardingCompletedAt` set to now.
- A transaction that fails writes nothing, and the step shows an inline
  error with its exit live again. A commit whose rehydrate fails throws
  7.3's `AppSettingsStaleStoreError` (C2), which the wizard treats as
  done: it routes on and never offers a second write. `Finish`, `Skip`
  and the exits are disabled while one is pending.

**Landings and the toast.**

- `Skip for now`, from any step, lands on the story list, where the
  banner names what is missing. The Step 2 footer link and Step 4's
  advanced-setup link land where Scope: in gives them above.
- `Finish` lands by R6's rule, in this order, reading the pick and the
  narrative model the exit action reports:
  1. an OpenAI-compatible pick whose list held no model not detected as
     embedding, or whose fetch failed: Providers with the custom-id
     field highlighted (C6's `highlight=custom-id` row);
  2. any other `Finish` that leaves the narrative profile without a
     model: Profiles. That is an OpenAI-compatible pick with several
     models, a native type with no `PROVIDER_DEFAULTS` entry, and one
     whose narrative default is absent from the fetched list;
  3. otherwise the story list, with canon's success toast naming the
     narrative model ("Default model: …"): a native type whose default
     seeded, and an OpenAI-compatible pick the single-model pick
     filled.
- Every App Settings landing is pushed over the story list, so Back
  returns there, not to the wizard.
- **No link is written by hand (C6).** Every settings link this slice
  pushes comes from `components/app-settings/settings-links.ts`: 7.4's
  `add=1` builder, 7.7's `highlight=custom-id` builder, and 7.11's
  `slot` and `profileId` builders. The tab-only links have no C6 row
  and come from the same module: 7.4's `tab=profiles` builder, and the
  three hrefs the gate dialog holds today (`tab=providers`, `tab=memory`
  and `tab=embedding-models`), which this slice lifts there with the
  dialog's routing function and exports (the banner, below). The
  no-providers CTA and the advanced-setup link use them directly.

**Phone and Android.**

- The layout canon gives the wizard: a 560 px centred card on a dim
  backdrop on desktop and tablet, full-bleed on phone with no radius,
  border or shadow; the phone paddings; the footer horizontal; card
  edges inside the safe area.
- Step 3's fields and the footer stay above the soft keyboard on
  Android, through `KeyboardInsetColumn`, not the library's
  `KeyboardAvoidingView`.
- Android back steps back one step, and on Step 1 does what back does
  at the app's root. It never skips and never stamps.

**The story list's banner (R13).** `AppBannerHost` becomes the
resolver canon describes: one variant renders, in the order
no-providers, no-embedder, profile-errors. The decision is a pure
function beside it (`components/story/app-banner.ts`), which the host
feeds.

| Variant        | Fires when                                      | CTA                      |
| -------------- | ----------------------------------------------- | ------------------------ |
| no-providers   | `providers` is empty                            | Providers                |
| no-embedder    | the story-creation gate refuses the app default | by reason, below         |
| profile-errors | at least one broken profile or unset assignment | the first error's, below |

- **No-providers** keeps today's target, Providers
  (`app/index.tsx:280-282`), now taken from `settings-links.ts`.
- **No-embedder** fires exactly when story creation would refuse, which
  banners.md's "Story creation is hard-gated until resolved" promises:
  it reads the story-creation gate (`resolveEmbedderGate`,
  `lib/embedder/gate.ts:38-85`, as 7.5 leaves it) with installed state,
  through the same listing the story-creation wizard's entry gate uses.
  It renders nothing while that read is pending or has failed, since a
  failed listing is not "nothing installed" (`app/wizard.tsx:67-91`).
  The listing reruns when the story list regains focus, so a model
  installed in App Settings clears the banner on return. Its CTA goes
  by the gate's reason, exactly as the story-creation wizard's gate
  dialog routes (`components/wizard/embedder-gate-blocked.tsx:18-32`,
  as 7.5 leaves it): `model-not-installed` and `model-files-missing` to
  Embedding models, where installing fixes them;
  `provider-missing-endpoint` to Providers; every other reason, a
  local backend with nothing picked among them, to Memory, whose card
  is the only control that picks a default (R24). This slice lifts the
  dialog's `settingsHref(reason)` into `settings-links.ts` as one
  exported function, and the dialog and the banner both call it.
- **Profile-errors** links the first error: a broken profile by C6's
  `profileId` link, an unset slot by its `slot` link, both through
  7.11's builders. It counts through the rule 7.11's cards render
  (R13), `profileProblemsOf` in `lib/ai/profile-health.ts`, exported
  from `lib/ai`, so the banner and the cards can't disagree. The count
  is canon's: broken profiles (no model selected, R8; a provider
  missing; a key missing on a type that needs one; a model missing from
  its provider's fetched list) and unset assignments. An empty model
  list is unknown, not wrong (R25): `profileProblemsOf` reads C10's
  exported fetched-list predicate, so after `Clear model cache` or an
  endpoint change no profile on that provider counts until a list is
  fetched again.
  Assignments count over 7.11's `LIVE_AGENT_IDS`
  (`lib/ai/agents.ts`), so the `translation` and `retrieval` slots,
  hidden until a pipeline reads them, never count (R12). A provider no
  profile references never counts (banners.md's carve-out). The first
  error is taken in display order: the narrative profile, agent profiles
  in stored order, then assignment rows in `LIVE_AGENT_IDS` order. A
  missing key links to its profile, whose card names it; C6 has no
  Providers link for it.
- Copy: the existing no-providers keys stay; the two new variants use
  canon's copy with i18n plurals for the count (`landing:banner.*`).
- The host's stale comment (`components/story/app-banner-host.tsx:7-10`)
  goes.

**E2E.** The specs in Acceptance criteria, on the fresh-database
fixture, and the flip of `e2e/tests/settings-corrupt.spec.ts`, which
expects the story list after a reset (`:34-37`) and now meets the
wizard.

**Canon edits this PR makes**, on top of the canon batch's. The batch
lands R6 (Path A's ready install, the single-model count, Onboarding
adjacency's reset exception), R13 (`story-list.md`'s three variants)
and R22; this PR checks they landed and adds:

- `banners.md → Variants`, Embedder not configured: the CTA routes by
  the gate's reason, as the gate dialog does (above), where it names
  Embedding models alone, and the trigger reads as the story-creation
  gate refusing the app default, if the batch left "no embedder default
  is set". R13 keeps banners.md as the host's spec; this refines one
  variant's trigger and link.
- `app-settings.md → Per-profile error states`: the
  banner's link for a missing key goes to that profile, whose card
  names it and links Providers (7.11), not to "Keys", if R13's batch
  left "or Keys if the issue is a missing key".
- `app-settings.md → Onboarding adjacency`: "the two default agent
  profiles" becomes the defaults `PROVIDER_DEFAULTS` holds for the type
  (C10).
- `onboarding.md → Step 3`, the native variant: `Next` checks the key
  beside the fetch (C1), and a rejected key has its own copy.
- `onboarding.md → What gets seeded silently`: the backend is stored
  as `default_story_settings.embeddingBackend` beside the pointers, not
  derived from the provider id, if R8's batch edit left the old line.
- `onboarding.md → Mobile expression`: the exit link's copy matches
  Step 2's. `→ Step 1`: `Next` writes `appearance` and `ui_language`,
  if R11's, R14's and R22's edits left "into `app_settings.appearance`".
- `onboarding.md → Data-model touchpoints`: the open TODO on default
  model ids points at `PROVIDER_DEFAULTS`, unless 7.11's PR did.
- `testing.md → Fixture + seed contract`: the fresh-database fixture as
  a second kind. `→ Mock LLM`: the model lists, and how a native
  provider's calls reach the mock (or that they don't, if the first task
  fails).

## Scope: out

- `PROVIDER_DEFAULTS`' entries and model ids, the Profiles tab, its
  `slot` and `profileId` landings and builders, and the profile cards'
  error states: [Slice 7.11](./11-profiles-model-settings-form.md).
  This slice reads its `profileProblemsOf` and `LIVE_AGENT_IDS`.
- `settings-links.ts` itself and the `add=1` and `tab=profiles`
  builders: [Slice 7.4](./04-app-settings-shell-session.md); the
  `highlight=custom-id` builder:
  [Slice 7.7](./07-model-lists-capability-editors.md). This slice adds
  only the lifted gate routing and its three hrefs.
- The seed builder, `resetProfiles`, R20's unset narrative profile, the
  first-provider-becomes-default rule, the fetched-list predicate and
  `AppSettingsStaleStoreError`:
  [Slice 7.3](./03-settings-write-layer.md).
- The embedder-defaults statement and its effective-dimension drop:
  [Slice 7.12](./12-provider-embedding-embedder-block.md), which tests
  them; this slice composes the statement.
- The theme, density and language pickers, their setters, the
  `ui_language` seed, the UI language's wiring, `rebuildInUiLanguage`
  and `appliedUiLanguage`, and the desktop menu following a language at
  the next start: [Slice 7.9](./09-appearance.md) and
  [Slice 7.10](./10-language-data-about-diagnostics.md). This slice
  calls the rebuild and owns the wizard's hand-off across it.
- The catalog fetchers, `testProvider` and its key-check routes, the
  wire table, detection, the mock's OpenRouter catalog and key check,
  and the redaction registration inside the fetch and `Test`:
  [Slice 7.2](./02-provider-catalogs-cors.md).
- R25's empty-list rule inside `profileProblemsOf`:
  [Slice 7.11](./11-profiles-model-settings-form.md). The banner reads
  it.
- The probe that takes a provider value and the default-embedder card:
  [Slice 7.12](./12-provider-embedding-embedder-block.md).
- The `add=1` landing and App Settings' add step:
  [Slice 7.4](./04-app-settings-shell-session.md). The
  `highlight=custom-id` landing:
  [Slice 7.7](./07-model-lists-capability-editors.md).
- Hugging Face id and file import (App Settings only), and the
  execution-provider picker: [Slice 7.8](./08-local-embedder-install.md).
  Step 4 offers the curated list alone.
- Installed-model health, readiness and removal:
  [Slice 7.5](./05-local-embedder-health.md).
- Embedding through a native provider type: parked (R9).
- A banner on App Settings: none (R13); its cards show profile errors
  (7.11). The story-creation wizard's embedder gate dialog stays as it
  is.
- The story-creation wizard's `Set up in Settings` link
  (`app/wizard.tsx:397-402`): 7.4 retargets it to `tab=profiles` (C3),
  and [Slice 7.14](./14-story-overrides-fix-actions.md) makes it push
  `slot=wizard-assist`, or the `add=1` link when no provider exists
  (C6). Onboarding emits neither.
- The status bar following the theme's mode, which onboarding's Mobile
  expression cites: no code binds it on any screen, and it is app-wide,
  not this slice's. It is in followups from the milestone's commit
  ([Open questions](../milestone.md#open-questions)).
- A "resume setup" entry: canon has none (banners.md).

## Acceptance criteria

**The gate.**

- `e2e/tests/onboarding.spec.ts`, fresh-database launch: the app opens
  on Step 1 and the story list's `New story` is absent; the DB holds a
  null `onboarding_completed_at`.
- The same spec: after Step 1's `Next` with Density set to `Compact`,
  the DB's `appearance.density` is `compact`. On Step 3 of an
  OpenAI-compatible pick with an endpoint typed, the app is closed and
  relaunched on the same `userData`: Step 1 shows again, Density shows
  `Compact`, the DB holds no provider and a null stamp.
- `e2e/tests/settings-corrupt.spec.ts`: after `Reset`, the wizard
  opens; `Skip for now` lands on the story list with the seeded story,
  the DB stamp is set and the providers array is empty.
- `lib/actions/settings/onboarding.test.ts`: after a stamped exit,
  `resetAppSettings` leaves `onboardingCompletedAt` null in the store.

**The wizard.**

- `components/onboarding/onboarding-machine.test.ts`:
  - Step 1: picking a language other than `appliedUiLanguage()` hands
    Step 1's three picks over and calls `rebuildInUiLanguage` once with
    the code, calling no setter; picking the applied language does
    neither; `Next` calls the three setters and no rebuild;
  - a mount with Step 1's picks handed over opens on Step 1 with them
    and clears the holder; a mount with none opens on Step 1 with the
    stored values; a language picked after Back from Step 3 comes back
    on Step 1 with Step 3's fields gone;
  - native Step 3: `Next` starts the fetch and the key check with one
    signal, and advances only on a non-empty list and an ok check; a
    failed check (`auth` among them), a fetch error, a timeout or an
    empty list each hold Step 3 in its error state, with `Retry` running
    both again;
  - OpenAI-compatible Step 3 makes no key check, and advances after a
    list, an empty list and a failure alike, holding the outcome;
  - changing the Step 2 pick clears Step 3's fields and list; Back from
    Step 4 keeps Step 3's fields;
  - Back and Skip while the fetch or the check runs abort their shared
    signal;
  - the provider-models group exists only for an OpenAI-compatible pick
    whose list holds an entry detected as embedding;
  - a curated pick that is installed and ready goes to the exit with no
    dialog, and any other opens the dialog;
  - the landing for each exit, per Scope: in, and `Finish`'s three
    outcomes in R6's order: an OpenAI-compatible pick whose list held
    only embedding models, or none, or whose fetch failed, lands on the
    `highlight=custom-id` link; an OpenAI-compatible pick with two chat
    models, a native type with no entry and one whose default the list
    lacks land on Profiles with no toast; a native type whose default
    seeded and an OpenAI-compatible pick with one chat model land on the
    story list with a toast naming the narrative model.
- `components/onboarding/*.stories.tsx`, play functions: Step 1 calls
  no setter until `Next`, then hands it the three values; picking a
  language calls the stubbed rebuild with its code; Step 2's
  `Next` is disabled with no pick; Step 3 shows the "get a key" link for
  each native type and none for OpenAI-compatible; `Test` shows its
  outcome and leaves `Next` enabled after a failure; Step 3's native
  error state shows `Retry` and keeps `Skip for now` live, with the
  rejected-key copy for `auth` and the "Couldn't reach" copy otherwise;
  Step 4's Select shows both
  groups for an OpenAI-compatible pick with an embedding model and only
  the curated group otherwise; a probe failure shows inline and leaves
  `Finish` live; at a 360 px viewport the card is full-bleed with the
  footer on one row.
- `components/onboarding/provider-step.test.ts`, the Definition of
  done's Step 3 path: with capture on and a stubbed `fetchImpl`, for an
  OpenRouter pick and for an OpenAI-compatible pick with a key, the test
  first finds the captured request that sent the key (OpenRouter's key
  check; the OpenAI-compatible catalog) with its `Authorization` header
  present, so a run that sent no key can't pass, then finds that header
  redacted and the key nowhere in the captured records. A failed fetch's
  and a failed check's log entries name the kind and the type and hold
  no key.

**The exit action.** `lib/actions/settings/onboarding.test.ts`:

- `Finish`, native, against C10's fixture table: one
  `runInTransaction` call holding the provider insert, the default
  pointer, the seed's writes, the embedder pointers and the stamp, then
  one rehydrate; the stored provider carries the fetched list as its
  cache with `cachedAt` set, and C10's fetched-list predicate reads true
  for it; the profiles and assignments equal the fixture entry's.
- `Finish` with `default_story_settings.effectiveDim: 512` stored and an
  embedder other than the stored one leaves no `effectiveDim` key.
- `Finish` with a provider embedder: that model's cached entry in the
  inserted provider carries `embedding: true` and the probed
  `embeddingDim`, no separate dimension write runs,
  `embeddingProviderId` is the new provider and the backend is
  `provider`.
- The action's result: a native type whose narrative default is in the
  list reports that model; one whose default the list lacks, a type
  with no entry, and an OpenAI-compatible pick with no single-model pick
  report none; the single-model pick reports its model.
- Skip on Step 4 and the advanced-setup link write the provider, the
  pointer and the seed with no embedder pointer; Skip on Steps 2 and 3
  and the Step 2 footer link write only the stamp; Skip on Step 1 writes
  Step 1's values, then the stamp.
- A transaction that throws leaves the row as it was, stamp null, and
  the action rejects; a rehydrate that fails after the commit rejects
  with `AppSettingsStaleStoreError`, checked by its `name`.
- The single-model pick: one listed model sets the narrative
  `modelRef` and inserts the `Default` agent profile on it with every
  registry agent assigned; two leave both unset; one chat model and one
  embedding model set it to the chat model; a native type never takes
  it; Skip on Step 4 with one listed model sets it too.
- A type with no entry, and an OpenAI-compatible pick, leave the
  narrative profile unset with no agent profile.

**The banner.**

- `components/story/app-banner.test.ts`: the priority across all eight
  combinations of the three conditions; no-embedder silent while the
  installed listing is pending or failed; the count excludes the
  `translation` and `retrieval` slots and an unreferenced provider with
  no key; a profile whose model is absent from a provider with no cached
  models doesn't count (R25), and the same profile counts once that
  provider holds a list without the model; the CTA for each variant and
  each embedder reason, per Scope: in, a local `no-model` going to
  Memory; the first error's link follows display order.
- `components/app-settings/settings-links.test.ts`: the lifted gate
  routing sends `model-not-installed` and `model-files-missing` to
  Embedding models, `provider-missing-endpoint` to Providers, and every
  other reason, local `no-model` among them, to Memory.
- No hand-written settings link: the command below prints no line
  outside a test or a story file, so every such link comes from
  `components/app-settings/settings-links.ts`. At HEAD it prints four,
  all of which this slice moves (`app/index.tsx:281`,
  `components/wizard/embedder-gate-blocked.tsx:22-24`).

  ```sh
  git grep -nF '/settings?' -- components/onboarding components/story \
    components/wizard app/onboarding.tsx app/index.tsx
  ```

**The flows.**

- `e2e/tests/onboarding.spec.ts`, native, if the first task proved
  interception: OpenRouter with a key, the mock's catalog serving
  `PROVIDER_DEFAULTS.openrouter`'s ids and answering the key check
  (7.2's opt-in), Step 4 on the installed fixture
  model, `Finish`, with no download dialog opening. The story list
  shows no banner; the DB holds one
  `openrouter` provider as the default, profiles and assignments equal
  to the constant's entry, the fixture model as `embedding_model_id` and
  a set stamp. A story created through the story-creation wizard then
  runs a turn, and the mock records the narrative call naming the
  seeded narrative model. If interception failed, this case is a manual
  desktop run recorded in Implementation notes.
- The same spec, OpenAI-compatible with a one-model list at the mock:
  `Finish` with the installed fixture model lands on the story list
  with the success toast and no banner; the DB's narrative `modelRef`
  names that model (the Definition of done's "needs no model pick").
- The same spec, OpenAI-compatible with a two-model list: `Finish`
  lands on App Settings · Profiles with the narrative profile unset;
  Back shows the story list, not the wizard.
- `e2e/tests/onboarding-skip.spec.ts`, Skip on Step 1: the story list
  shows the no-providers banner; the DB holds a stamp, no provider and
  an unset narrative profile. The banner's CTA opens Providers; adding
  an OpenAI-compatible provider at the mock through 7.4's add step
  makes it `default_provider_id` in the DB, and Profiles shows the
  narrative card with no model (the Definition of done's "Skipped setup
  still works").
- The same spec, a second launch: an OpenAI-compatible pick, Skip on
  Step 4; the story list shows the no-embedder banner, though the
  fixture model is installed and ready; the DB holds the provider and
  no `embedding_model_id`; the banner's CTA opens App Settings · Memory.
- If Slice 7.8 has landed: Step 4 opens 7.8's dialog through its
  catalog init unchanged, and the manual desktop download below runs on
  that dialog (C11).
- The first command below passes in the `dev` project and the second in
  `packaged`. The specs are named by path: the filter matches the
  absolute path, so a bare `onboarding` would also match a worktree
  named after this slice and run the whole suite.

  ```sh
  pnpm test:e2e -- e2e/tests/onboarding.spec.ts \
    e2e/tests/onboarding-skip.spec.ts e2e/tests/settings-corrupt.spec.ts
  pnpm test:e2e:packaged -- e2e/tests/onboarding.spec.ts \
    e2e/tests/onboarding-skip.spec.ts
  ```

**Manual.**

- Desktop, on a fresh `userData`: a curated download from Step 4,
  licence through install, then `Finish` lands on the story list with
  no banner. Recorded in Implementation notes; the download can't run
  in E2E.
- A pick shows at once (R22, C8, the Definition of done's "in
  onboarding it shows at once"): a temporary locale of this slice's
  own, built as
  [Slice 7.10's proof](./10-language-data-about-diagnostics.md#scope-in)
  builds one. On desktop dev with a fresh `userData`: set Density to
  `Compact`, then pick the locale: Step 1 shows in it at once with
  Density still reading `Compact` and not yet applied; `Next`: Step 2
  shows in it, the density applies and the DB's `ui_language` holds the
  code. Recorded in Implementation notes; at merge, `git grep` finds no
  registration of the temporary code.
- Android, on the slot AVD with a fresh install: the wizard renders
  full-bleed inside the safe area; Step 3's key field and footer stay
  above the soft keyboard; back steps back and on Step 1 leaves the app
  with the stamp still null; picking the temporary locale shows Step 1
  in it at once; Skip lands on the story list with the banner.
  Recorded in Implementation notes.

**Canon.** Each edit under "Canon edits this PR makes" is in the PR,
and `pnpm lint:docs` passes.

**With Milestone 7b** ([Milestone 7b →
C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)). If
[Slice
7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md) has
landed: the root gate this slice adds to `app/_layout.tsx` leaves the
main-log bridge mounted and the native body ceiling set on every path,
onboarding included.

**With Milestone 7c** ([Milestone 7c →
C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
If [Slice
7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
has landed: `app/_layout.tsx` keeps `<LeadPickerHost />` right after
`<ChapterOverlaysHost />`, inside the tree the language rebuild
remounts, beside this slice's root gate. If [Slice
7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md)
has landed: `lib/actions/settings/index.ts` keeps 7c.9's exports beside
the onboarding exit action's, and `rehydrate-invariant.test.ts` keeps
one row per 7c.9 operation kind beside this slice's row or named
exclusion.

## Tests

- **Vitest (`--project unit`)**: the machine and its hand-off across
  the rebuild (the rebuild stubbed), the exit action, the banner
  resolver, the lifted gate routing in `settings-links.test.ts` and the
  Step 3 redaction path. The exit action's and the landing's tests
  compose against C10's fixture table, not the shipped entries, so a
  model id or an entry 7.11 changes can't break them.
- **Storybook**: one story file per step's view and the shell, with
  the play functions above, at desktop and phone viewports. Views take
  props; the machine's effects stay out of them.
- **E2E**: two new spec files on the fresh-database fixture, plus the
  `settings-corrupt` flip. They drive through the UI and assert in the
  DB, with role and name resolved through the app's i18n keys
  (`e2e/locators/onboarding.ts`). The native case depends on the first
  task.
- **Manual**: the curated download and the temporary locale on
  desktop, and the Android pass, all in Implementation notes. The Fold
  isn't needed.

## Open questions

- **`Test` on Step 3.** Canon draws it and R6 doesn't remove it, so it
  stays, though on a native pick `Next` now makes the same check. If the
  canon batch drops it, the button and its stories go and nothing else
  changes.
- **NIM's key check with a good key.** 7.2's proof records whether NIM's
  check can report `auth`. If it falls back to the catalog alone, a NIM
  `Next` passes a bad key and the first turn is where the user learns;
  this slice changes nothing for it and records it.
- **Interception.** The first task decides whether the native path is
  E2E or manual.
- **Probe timing.** The probe runs on `Finish`, as the download does.
  Probing on pick would warn earlier at the cost of a call per pick;
  the plan may switch if the stories show the wait reads badly.
- **A key that can't go on the wire** (from Slice 7.4's Implementation
  notes, its D3). `providerInstanceSchema.apiKey` refuses a key outside
  printable ASCII and tab, and Step 3's insert parses through
  `addProviderOps`, so such a key fails at `Finish` as a parse error.
  Default: Step 3's key field refuses it first with App Settings'
  message (`settings:providers.draft.faults.unsendableKey`, through the
  same predicate, `isSendableHeaderValue` from `lib/db`). Its endpoint
  field likewise refuses what App Settings' does
  (`isHttpUrl` in `components/app-settings/provider-card-draft.ts`):
  anything but an absolute `http:` or `https:` URL with no query or
  fragment and a host fetch's URL parser accepts, since the schema
  doesn't check a stored endpoint and a scheme-less one resolves
  against the app's own origin, the key with it. Routed here at Slice
  7.4's review (2026-12-06), which settled the triage item for App
  Settings' card and add dialog.
- **A Step 1 write that lands stale** (from Slice 7.9's review, R7).
  `setAppearanceThemeId` and `setAppearanceDensity` throw
  `AppSettingsStaleStoreError` when the write lands and the re-read
  fails (C2), so Step 1's `Next` must not treat it as the failed write
  that keeps Step 1 up. Default: C2's stale warning, then advance.
- **Focus after Step 1's rebuild** (from Slice 7.10's Implementation
  notes). A pick in the language picker calls `rebuildInUiLanguage`,
  which remounts the tree, picker included, so keyboard focus lands on
  `<body>` and not on the new picker's trigger, where canon returns it
  when its dropdown closes
  ([`overlays.md → Popover — ARIA contract`](../../../../ui/patterns/overlays.md#popover--aria-contract)).
  Should Step 1 refocus the picker after its rebuild? 7.10's rebuild
  story doesn't check focus.
- **Navigating across Step 1's rebuild** (from Slice 7.10's review).
  The rebuild remounts expo-router's `Stack`, and while the old one
  unmounts the navigation container isn't ready: a `navigate` from a
  remounted screen's mount effect fails, and one from a layout effect
  is dropped with no error (probed in jsdom on
  `@react-navigation/core` 7.17.2, 2026-12-14). `<Redirect>` and
  expo-router's `useFocusEffect` wait a render and are safe. If the
  wizard's steps are routes, the mount that reads the hand-off shouldn't
  navigate from an effect. Not checked on a device: Android back
  straight after a rebuild, and the keyboard's resize mode with a
  `KeyboardInsetColumn` screen mounted; Step 1's own check can cover
  both.

## Implementation notes

Shipped as the four-step onboarding wizard with its Step 4 curated
installer, the story list's banner, and the E2E specs that drive both.

### Developer decisions

- **A damaged curated install picked on Step 4 (D1).** Refused inline:
  no dialog, nothing written. The user picks another entry, skips, or
  takes the advanced-setup link to Embedding models, where Remove
  lives. Canon:
  [`onboarding.md → Path A`](../../../../ui/screens/onboarding/onboarding.md#path-a--curated-local-model).
  Code: `components/onboarding/curated-install-state.ts` and
  `embedder-step.tsx`.
- **The single-model pick is a synthetic defaults table (D2).**
  `onboardingSeedTable` / `singleModelDefaults`
  (`lib/actions/settings/onboarding-values.ts`) build a one-type table
  that goes to `buildProfileSeedOps`, not a statement beside the
  builder. This departs from the slice's "one statement beside the
  builder, not an input to it": no reusable by-kind `modelRef`,
  profile-insert or slot statement exists, and the builder already
  parses, mints ids, checks names and writes both columns in one
  statement.
- **Native provider calls reach the E2E mock through a redirect, not
  Playwright routing.** The developer's answer, in the developer's
  words "Q91: A". Playwright's `route.fulfill` leaves a fulfilled
  response at status 0 under main's `onHeadersReceived` listener
  (Electron 41.2.2, playwright-core 1.59.1), so
  `routeProviderBaseToMock` (`e2e/harness/native-route.ts`) registers a
  session `onBeforeRequest` redirect from the harness, and native E2E
  runs in dev and packaged. The slice's text calls Playwright routing
  "the first route to try", so this departs from the mechanism, not the
  slice. Canon:
  [`testing.md → Mock LLM`](../../../../testing.md#mock-llm); lesson:
  [`playwright-fulfill-status-zero-electron.md`](../../../lessons-learned/playwright-fulfill-status-zero-electron.md).
- **The profile-errors banner's copy names problems, not profiles.** The
  developer's answer, in the developer's words "Q99: A". The count is
  broken profiles plus unset assignments, so "5 profiles" read for one
  broken profile after a NIM or multi-model setup. The copy is "N
  problems in Profiles need attention." (one: "1 problem in Profiles
  needs attention."); the keys and the count are unchanged. Canon:
  [`banners.md → Variants`](../../../../ui/patterns/banners.md#variants).
- **Native Step 3's Test-failure copy names the exits that exist.** The
  developer's answer, in the developer's words "Q101: A". A native type
  can't advance while its provider check fails, so "or finish setup"
  named an exit the user doesn't have. `providerConfig.testFailed` now
  reads "Couldn't reach <Provider>. Check the key and try again, or skip
  for now and fix it later in Settings."; `testFailedCompatible` keeps
  "finish setup", since that path can advance. Canon:
  [`onboarding.md → Step 3`](../../../../ui/screens/onboarding/onboarding.md#step-3--configure-provider).

### Implementer choices

- **The banner's priority test covers six combinations, not the
  slice's eight.** With no provider the always-present narrative
  profile is broken, so "no providers, no profile errors" can't be
  built.
- **Step 4 shows the picked curated model's description under the
  picker, not in each row.** A custom row would leave the web trigger
  empty.
- **Step 3's `Test` stays enabled while a test runs** (a second press
  restarts it), and focus survives `Retry`, per
  [`rnweb-disabled-under-focus-blurs.md`](../../../lessons-learned/rnweb-disabled-under-focus-blurs.md)
  and App Settings' provider card. Step 3's and Step 4's error regions
  are always mounted with `collapsable={false}` and `aria-live`, per
  [`android-flattens-live-regions.md`](../../../lessons-learned/android-flattens-live-regions.md).
  Step 4's probe failure is announced assertively (an error that
  blocks `Finish`), its "Checking the model…" politely.
- **A native route lives until its app closes.** Unrouting before close
  would let the turn's background agent calls reach the real provider,
  so a native-route test goes last in its launch.
- **Step 3's fields live in the wizard's reducer, not in
  `react-hook-form`.** The slice's "The wizard's state" puts every
  step's fields in the one reducer, with `Next` as Step 3's submit;
  [`code-conventions.md → Forms`](../../../../code-conventions.md#forms)
  asks for `react-hook-form` on input clusters with a submit, and the
  slice's reducer placement is the exception.
- **Log kinds stay in existing subsystems** (`provider.onboarding_*`,
  `action_layer.onboarding_*`, `embedder.onboarding_*`,
  `app.onboarding_key_link_*`): `LogKind` is `${LogSubsystem}.${string}`
  and a new subsystem would add a Logs chip.
- **"Get a key" URLs.** NanoGPT `https://nano-gpt.com/api` (confirmed by
  NanoGPT's docs), NIM `https://build.nvidia.com/settings/api-keys`
  (consistent with NVIDIA's docs) and OpenRouter
  `https://openrouter.ai/keys` (a keyless GET at the slice review
  redirects through sign-in to the account's keys page; an unknown
  sibling path answers 404).
- **Desktop density pick is `Comfortable`, not `Compact`.** A desktop
  window resolves the stored `default` to compact already
  (`e2e/tests/appearance.spec.ts`), so with `Compact` "not yet applied"
  reads the same as applied and the check can't fail. `Comfortable`
  keeps `data-density="compact"` on `<body>` until `Next`, then
  switches.

### Pending

- **A committed-but-stale OpenAI-compatible `Finish` with no chat
  model still pushes the custom-id landing.** Provisional. The session
  flag opens the story list, which pushes Providers; on a store that is
  still stale, Providers may not show the new provider, and the
  stale-save toast already asks for a restart. The alternative: on a
  stale exit, land on the story list with the stale toast only.
- **The `.invalid` guard is provisional.** `onboarding.spec.ts` first
  runs the redirect against an unresolvable `.invalid` base, serial
  before the native case, so a request it misses fails instead of
  reaching a real provider. The native case runs the same check first
  when a filtered run drops that test. The developer may rule
  otherwise.

### Manual runs

The temporary locale was `nl`, pseudo-localised by
`scripts/pseudo-locale.ts` and registered in `lib/i18n/i18n.ts` for the
runs only; it was removed before merge, and `git grep` finds no
registration of it. The native OpenRouter flow already runs against the
mock in both launch modes through the redirect, so no manual native run
with a real key is needed.

| Check                                                                                                                 | Platform                      | Date       | Result                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Step 1 in the temporary locale at once; Comfortable kept, not applied; focus on the language trigger; nothing written | desktop dev, fresh `userData` | 2026-12-19 | pass: `data-density` `compact` before and after the pick, Density still `Comfortable`, Step 1 pseudo-marked, focus on the Language trigger, the row still `en`, `default`, null                                                                                                                                                                     |
| `Next`: Step 2 in the locale, Comfortable applied, `ui_language` `nl`                                                 | desktop dev                   | 2026-12-19 | pass: Step 2 pseudo-marked, `data-density` `comfortable`, the row `nl`, `comfortable`, null                                                                                                                                                                                                                                                         |
| Curated download from Step 4 (licence through install), `Finish` lands on the story list with the toast and no banner | desktop dev                   | 2026-12-19 | pass, toast unseen: the dialog showed the source URL and revision, the download installed, the app landed on the story list with no banner, and the row held `Xenova/all-MiniLM-L6-v2`, a null provider id and a set stamp. The toast expired during the download wait, so it wasn't seen; the stored provider and model ref name `manual/one-chat` |
| Full-bleed Step 1 inside the safe area                                                                                | Android dev client, slot AVD  | 2026-12-19 | pass: no card border or corners, the title clear of the status bar, the footer clear of the navigation bar                                                                                                                                                                                                                                          |
| Step 1 in the temporary locale at once; back straight after the rebuild (M4)                                          | Android dev client, slot AVD  | 2026-12-19 | pass: Step 1 pseudo-marked on the pick, `Next` then hardware back returned to Step 1 in `nl`, no blank stack                                                                                                                                                                                                                                        |
| Step 3's key field and footer above the soft keyboard (M3)                                                            | Android dev client, slot AVD  | 2026-12-19 | pass: the key field and the three footer buttons sat directly above the keyboard, no gap, no overlap                                                                                                                                                                                                                                                |
| Back steps back, and on Step 1 leaves the app with the stamp null                                                     | Android dev client, slot AVD  | 2026-12-19 | pass: Step 3, 2, 1, then the launcher; the pulled database read `rows` 1, `stamp` null, `lang` `nl`; a cold relaunch opened Step 1 in `nl`                                                                                                                                                                                                          |
| Skip lands on the story list with the no-providers banner                                                             | Android dev client, slot AVD  | 2026-12-19 | pass, in English: on a cleared install, `Skip for now` on Step 1 landed on the story list with the no-providers banner. The `nl` run's Skip wasn't captured: its first tap hit the dev client's warning toast and the install was cleared before a second tap was captured                                                                          |
| Step 4's picker as a phone-tier bottom sheet                                                                          | Android dev client, slot AVD  | 2026-12-19 | pass for the curated group: a bottom sheet titled "Embedder model" under the group header "Curated local models", two rows, the picked one checked. The provider group wasn't exercised: its endpoint was unreachable, so its header never showed                                                                                                   |
| Step 3's and Step 4's alert regions under TalkBack                                                                    | Android dev client, slot AVD  |            | not run: TalkBack isn't practical to drive on the headless AVD                                                                                                                                                                                                                                                                                      |
| After an App Settings install, returning to the story list clears the no-embedder banner                              | desktop dev                   |            | not run: the desktop run installed through Step 4, so no no-embedder banner arose                                                                                                                                                                                                                                                                   |

Seen on the way, outside this slice's code:

- The dev client's "Open debugger to view warnings" toast covers the
  wizard's footer on first load, so the first tap on `Skip for now`
  landed on it, on the `nl` run and again on a cleared install. A
  release build has no such toast.
- The status bar's clock and icons are white on the light pages; the
  followup is [Nothing binds the status-bar style](../../../../followups.md#ux).
