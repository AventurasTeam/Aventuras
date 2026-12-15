# Slice 7.16 — Story Settings' embedder block

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** [Slice 7.3](./03-settings-write-layer.md) (C2's
  capability merge, which the effective-dim row reads the native
  dimension through) and [Slice 7.5](./05-local-embedder-health.md)
  (`InstalledModelInfo` with `runtimeEp`, `missingFiles` and
  `corruptMeta`; the resolver's local reasons and its required
  `installedLocal`; the one installed-models state; the ready-only swap
  candidates; the pending-swap card's pre-flight and `lastErrorByStory`;
  the removal mark, C7).
- **Blocks:** none.
- **Pairs with, no edge:** [Slice 7.8](./08-local-embedder-install.md).
  The second of the two to land moves both onto one story-embedder health
  helper, with the model label and reason text it also exports, and onto
  one helper for the renderer's platform key
  ([dependency graph](../milestone.md#dependency-graph)). The names are
  this doc's: `resolveStoryEmbedderHealth`, `storyEmbedderModelLabel`
  and `storyEmbedderReasonText` in `lib/embedder/story-embedder-health.ts`,
  and `embedderPlatformKey` in `lib/embedder/platform-key.ts`, all
  exported through `lib/embedder/index.ts`.
- **Shares files, no edge:** [Slice 7.12](./12-provider-embedding-embedder-block.md)
  edits `components/story-settings/memory-panel.tsx` and its stories for
  the swap picker's probe gate. The second of the two to land rebases.
- **Shares docs with Milestone 7c
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  The Story Settings wireframe and `story-settings.md`, which this
  slice edits in their Embedder section, are also edited by
  [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
  (the Classifier section) and
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
  (Retrieval budgets), each in its own section.
- **Contracts:** consumes
  [C2](../milestone.md#c2--settings-writes) (the merge,
  `resolveModelCapabilities`, signature unchanged) and the local side of
  [C7](../milestone.md#c7--embedder-state-removal-and-the-probe):
  `InstalledModelInfo` with its execution provider and where it was
  chosen, which the execution-provider line reads, and the removal mark
  this slice handles as an embedder error.
  Follows [C11](../milestone.md#c11--shared-files) and
  [C12](../milestone.md#c12--canon-and-flips).
- **Gated by C12:** no. No ruling governs this slice's tasks; it starts
  once 7.3 and 7.5 have merged.
- **Size:** 8 tasks.

## Goal

Story Settings · Memory shows the story's embedder as it really is: which
model it is, whether it can embed right now, and what the user can do
about it. This slice builds on the story-embedder health helper, model
label, reason copy and platform key that Slice 7.8 landed, and on
Slice 7.5's one provider check. It delivers the
`resolveStoryEmbedderDisplay` view-model and the rebuilt
block in `MemoryPanel`: the four display fields, the status banner that
stays hidden while nothing is wrong, the actions' states and reasons, and
the human model label in the re-index confirm.

## Background

The block shows an unconditional stale count (`0 rows pending re-embed.`
included), a raw model id, and a reason line mapped over three resolver
reasons (`components/story-settings/memory-panel.tsx:57-63,185-196,331-339`).
It misses a deleted or non-embedding provider, which the resolver passes
as healthy (`lib/embedder/resolve-config.ts:62-83`), and its
`Re-index this story now` stays enabled on a broken embedder (`:358-366`).
Canon replaced it with a view-model, a banner shown only for stale rows or
a structurally broken embedder, and action states that steer a broken
story to `Switch embedder`. Slice 7.5 lands the inventory and reasons the
block reads; what this slice adds is the presentation and the health
rule over them.

## Required reading

- [story-settings.md → Embedder](../../../../ui/screens/story-settings/story-settings.md#embedder),
  whole, and its wireframe's Embedder section
  (`docs/ui/screens/story-settings/story-settings.html`, the
  `staleness-preview` block and its four states)
- [model-management.md → Staleness UI](../../../../memory/model-management.md#staleness-ui),
  with [Settings · Memory tab — resolution surface](../../../../memory/model-management.md#settings--memory-tab--resolution-surface)
- [model-management.md → Config resolution and missing-files health pre-flight](../../../../memory/model-management.md#config-resolution-and-missing-files-health-pre-flight)
  (the reasons the helper reports) and
  [On-disk manifest (`meta.json`) and inventory scan](../../../../memory/model-management.md#on-disk-manifest-metajson-and-inventory-scan)
  (`runtimeEp`, readiness)
- [model-management.md → Storage layout](../../../../memory/model-management.md#storage-layout)
  (`runtime.json` and its `source`) and
  [Curated catalog](../../../../memory/model-management.md#curated-catalog)
  (`default_ep[platform]`)
- [model-management.md → Embedder config — where it lives in Settings](../../../../memory/model-management.md#embedder-config--where-it-lives-in-settings)
  (no per-story EP override)
- [retrieval.md → Compute lifecycle](../../../../memory/retrieval.md#compute-lifecycle)
  (a stale flag before a sync is the normal dirty state, not a failure),
  [Model swap UX](../../../../memory/retrieval.md#model-swap-ux) and
  [Matryoshka effective dim](../../../../memory/retrieval.md#matryoshka-effective-dim)
- [app-settings.md → Embedding status — across stories](../../../../ui/screens/app-settings/app-settings.md#embedding-status--across-stories)
  (the aggregate that shares the helper)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Coverage: thorough, not exhaustive](../../../../testing.md#coverage-thorough-not-exhaustive)
  and [Selector strategy](../../../../testing.md#selector-strategy)
- [The `unit` Vitest project cannot render RN-Web component chrome → How to apply](../../../lessons-learned/unit-project-no-rn-web-chrome.md#how-to-apply)
- The milestone's [C7](../milestone.md#c7--embedder-state-removal-and-the-probe)
  (the removal mark and "handle as an embedder error"),
  [C11](../milestone.md#c11--shared-files) (locale keys) and R9 under
  [Open questions](../milestone.md#open-questions) (only an
  OpenAI-compatible provider embeds, so every native type reads
  `provider-cannot-embed`)

## Scope: in

### The story-embedder health helper (shared with 7.8)

`lib/embedder/story-embedder-health.ts`, exported through
`lib/embedder/index.ts`, with its test file beside it. Pure and
synchronous: no disk, IPC or network. Slice 7.8 landed this section
first, with its tests. This slice verifies it rather than rebuilding
it, and changes one thing: the reason text also reads a failed
listing.

- **`resolveStoryEmbedderHealth(settings, installed, providers)`.** It
  takes the story's embedder settings (`embeddingBackend`,
  `embedding_model_id`, `embedding_provider_id`, `effectiveDim`), the
  installed listing or `null`, and the provider values. It returns
  `loading`, `healthy`, or `broken` with one of canon's eight reasons,
  `model-files-missing` carrying `missingFiles` and `corruptMeta`.
- **Local stories.** A blank model id is `no-model` at once, since no
  listing changes that. Otherwise a `null` listing is `loading`, so the
  tab never flashes a false "model removed". With a listing, the reason
  is the resolver's (`no-model`, `model-not-installed`,
  `model-files-missing`, `missing-local-integration`), through
  `resolveEmbedderConfig` as 7.5 leaves it, with `opts.installedLocal`.
- **Provider stories** are never `loading`. The resolver's `no-provider`
  and `no-model` come first; then the provider checks canon names:
  `provider-missing` (the id is absent from the providers),
  `provider-cannot-embed` (`providerTypeSupportsEmbedding`, so every
  native type under R9) and `provider-missing-endpoint`
  (`providerHasEmbeddingEndpoint`).
- **One provider check.** Slice 7.5 landed it as `providerEmbeddingBlock`
  in `lib/embedder/provider-support.ts`, exported through the barrel. It
  takes a provider, or `undefined`, and returns `null` when the provider
  can embed, else `no-provider` (no provider), `provider-cannot-embed`
  or `provider-missing-endpoint`. The gate (`lib/embedder/gate.ts`),
  `checkSwapTarget` (`lib/embedder-swap/swap-preflight.ts`), the health
  helper and the panel's candidate filter already call it, each finding
  the provider by id itself; the helper reads an absent provider as
  `provider-missing` before it calls. This slice adds no function and
  moves no call site (planning's D1).
- **The model label**, `storyEmbedderModelLabel`, used by the banner's
  headline, the re-index confirm and the swap candidates: a local catalog
  model's `displayName`, any other id raw (a non-catalog local model and
  every provider model alike, even one whose id is in the catalog), and
  `null` for a blank id. This is the rule 7.8's aggregate already writes
  for its rows.
- **The reason text**, `storyEmbedderReasonText`. One function turns a
  result, whether a switch is pending and whether the installed
  listing failed into the banner's reason line, so this block and 7.8's
  aggregate read the same words. The aggregate passes the stored marker;
  this block passes the marker or a running re-index, since a staging
  run's marker reaches the stores only after the engine settles
  (`lib/embedder-swap/app-deps.ts:672-675`).
  Each of the eight reasons has its own line; `model-files-missing`
  names the files, or reads as a damaged install when `corruptMeta`.
  `loading` has none, unless the listing failed: then it reads that the
  install couldn't be checked. A `healthy` story with stale rows gets
  one of two
  lines in place of the `Embed failures — retrying automatically.`
  Story Settings shows today,
  which is wrong for most such rows: a stale flag before a sync is the
  normal dirty state (retrieval.md), the drain warms only the open branch
  of the open story (`lib/embedder-swap/app-deps.ts:908-914`), and turns
  are refused while a switch is pending (`lib/actions/turns/submit-turn.ts:123`,
  `lib/actions/turns/regenerate-turn.ts:151`). Settled at Slice 7.8's
  planning (its D2), whose PR made the canon edit:
  - no switch pending or running: `They embed before their branch's next turn.`
  - a switch pending: `They embed once the switch finishes or is cancelled.`
- The reason keys stay where 7.5 leaves them, under
  `storySettings:memory.reason`, and the keys this slice adds go beside
  them. `modelMissing`, which today covers both a blank id and a gone
  model, splits so `no-model` reads as no model configured. The reason
  text calls `t()` from `lib/embedder`, as
  `lib/stores/stories/view-model.ts` does from `lib/`, so 7.8's panel in
  `components/compounds/` imports nothing from
  `components/story-settings/`.

### The view-model

`resolveStoryEmbedderDisplay`, pure, in
`components/story-settings/embedder-display.ts`. It takes the settings,
the installed listing or `null`, the providers and the platform key, and
returns, per
[story-settings.md → Embedder](../../../../ui/screens/story-settings/story-settings.md#embedder):

- **Backend:** `local` or `provider`, from `settings.embeddingBackend`.
- **Model identity**, six forms: a local catalog model's `displayName`
  with the raw id when the two differ; a local non-catalog or unknown id
  raw alone; a provider's `displayName` with the raw id; muted
  `Removed provider` with the raw id when the provider id names no
  provider; muted `No provider configured` with the raw id when the
  provider id is blank (canon has no form for it; the schema doesn't
  require the id, `lib/db/stories/story-config-schema.ts:146`); muted
  `No model configured` for a blank model id.
- **Execution provider**, local stories only. The story's install is
  found by the resolver's rule (exact id, or sanitized folder name for a
  `corruptMeta` entry), through 7.5's matcher if it exports one. Its
  `runtimeEp` carries the execution provider and where it was chosen,
  the catalog's default or the user (C7). The line shows the EP that
  runs: a `runtimeEp` whose EP the platform's table lacks (a folder
  copied from another device) reads as absent, by the rule of 7.8's
  `effectiveExecutionProvider` and as
  [model-management.md → Execution providers per platform](../../../../memory/model-management.md#execution-providers-per-platform)
  has every reader do (planning's D2):
  - `runtimeEp` with `source: 'catalog'`: `<ep> (catalog default)`;
  - `runtimeEp` with `source: 'user'`: `<ep> (override)` on a catalog
    model, `<ep> (set by you)` on any other. Canon's
    `(selected at import)` turns false once 7.8's picker changes an
    imported model's EP, and both write `source: 'user'`;
  - no `runtimeEp`, or a foreign one, a catalog model and a known
    platform: the catalog's `default_ep[platform]` with
    `(catalog default)`;
  - no `runtimeEp`, or a foreign one, an installed non-catalog model:
    `cpu (default)`;
  - omitted while the listing is `null`, for a non-catalog model not
    installed, and when the platform key is unknown; hidden for a
    provider story.
- **The platform key, shared with 7.8.** `embedderPlatformKey`, in
  `lib/embedder/platform-key.ts` and exported through the barrel, maps
  the renderer's runtime to the catalog's `default_ep` keys
  (`android`, `ios`, `linux`, `macos`, `windows`), or `null`.
  `Platform.OS` on native; on web, where `Platform.OS` is `web` on
  desktop too, `window.native?.platform` (`types/native.d.ts:6`, a
  `NodeJS.Platform`) with `linux` as is, `darwin` to `macos` and `win32`
  to `windows`; anything else `null`. It takes both as defaulted
  arguments, as `lib/recovery/database-file.ts:13` does, so its test
  needs no mock. 7.8's per-platform EP table and its picker read the
  same key, so the Story Settings line and the Embedding models picker
  can't disagree about a platform. Electron main keeps its own
  `process.platform` reading, since it can't import `lib/`.
- **Effective dim**, provider stories with a non-null `effectiveDim`
  only: `<N> dim (truncated from <native> dim, Matryoshka)` when
  `resolveModelCapabilities` (C2) gives an `embeddingDim` above
  `effectiveDim`, else `<N> dim (Matryoshka)`, with canon's
  locked-at-creation hint. Absent on a local story whatever its settings
  hold.
- **`modelLabel`**, from the helper's label function.

### The block

`components/story-settings/memory-panel.tsx`. The panel stays outside
`useStorySettingsSection`, keeps its injectable `listInstalled` seam, and
reads the installed listing from 7.5's shared state.

- **Display fields.** The backend badge (monospace), the identity, the
  execution-provider line and the effective-dim row render from the
  view-model. The `Current model:` line (`:337-339`) and the
  unconditional count line (`:331`) go.
- **The banner**, between the fields and the action row, rendered only
  when the story has stale rows or its health is `broken`; it carries
  the testID `embedder-status`, since an absence assertion on text alone
  would pass after a key rename:
  - stale rows: `N rows pending re-embed under <modelLabel>.` (plural
    forms; `N rows pending re-embed.` when the label is `null`), then
    the helper's reason line, none while `loading`;
  - no stale rows and `broken`: `Current embedder unavailable.` and the
    reason line;
  - no `Switch embedder` inside it.
- **The count** stays `embeddingStatusStore.staleTotalFor(s, storyId)`,
  refreshed on mount as today. Until this story's count lands it reads
  zero, so the banner may appear after the tab opens but never shows a
  count that isn't this story's.
- **A failed listing.** A listing that fails gives the helper `null` too
  (`hooks/use-installed-models.ts:36`), which would hold a local story at
  `loading`, and `Re-index this story now` disabled, for good. When the
  installed state is an error and no newer scan is in flight, the block
  says so: the banner's reason line, when it shows, is the shared
  reason text's listing-failed line, and `Re-index this story now`'s
  reason says the listing failed in place of the loading one. The
  helper still never reads a failure as "not installed". Leaving the
  Memory tab and coming back rescans, and so retries
  ([Open questions](#open-questions) → **Reselecting Story Settings ·
  Memory doesn't rescan the installed models**).
- **`Switch embedder`.** Disabled during in-flight generation (the
  `disabled` prop the route passes), while a re-index runs
  (`progress != null`) and while a switch marker is stored; enabled when
  the embedder is broken. Each disabled state carries its
  `disabledReason`: the route's for generation, `memory.busy` for a
  running re-index, `memory.swapPending` for a stored marker. The
  `swapPending` helper line under the button (`:351-355`) goes; canon
  carries it in the reasons and the pending-swap card.
- **`Re-index this story now`.** Disabled in the same three states, and
  while the health is `broken`, `loading` or the listing failed. The
  broken reason steers to `Switch embedder`
  (`Current embedder unavailable — use Switch embedder.`, the
  wireframe's); the loading reason says the embedder is being checked.
  The reasons apply in the order generation, running re-index, stored
  marker, broken, listing failed, loading.
- **The re-index confirm.** `ReindexConfirmDialog` gets `modelLabel`
  (`:372` passes the raw id today), and its start button takes the same
  broken and loading disable, so a confirm left open while the listing
  turns broken can't start a re-index.
- **The swap candidates' labels.** `SwapDialog`'s candidates
  (`:119-156`) take their `label` from the helper's label function, for
  a local and a provider target alike; the provider candidate keeps its
  provider as `sourceLabel`. Which candidates are offered is 7.5's.
- **Engine failures as embedder errors (C7).** `useSwapResumeActions`'
  `report` (`hooks/use-swap-resume-actions.ts:33-46`) toasts
  `actionFailed` for everything but `SwapBusyError` today. A
  `SwapConfigError` from a re-index toasts the reason copy for its
  `reason` (the shared reason text). One from starting or resuming a
  switch toasts one target line,
  `The model you picked can't be used right now. Check it in App Settings · Embedding models.`,
  since those resolve the switch's target, not the story's current model
  (settled at planning). An `EmbedderInitError` toasts that the embedder
  couldn't start, with its message kept in the log. A re-index or switch
  started while 7.5's removal mark is set fails one of these two ways
  (the live resolver reads the model as not installed, or the runtime
  refuses with `EmbedderInitError`), and the banner turns `broken` when
  7.5's state refreshes after the delete. `report` is shared with the
  story-open resume prompt, which gets the same mapping.
- The `memory-panel` testID and the `storySettings:memory.switchEmbedder`
  and `storySettings:memory.reindexNow` keys stay: the E2E locators read
  them (`e2e/locators/story-settings.ts:22,43-50`).
- Locale keys this slice stops reading (`memory.currentModel`,
  `memory.reason.retrying`, `memory.reason.modelMissing` and the two
  `memory.staleCount` plural forms) are removed when `grep` finds no
  other reader; keys another slice added are not renamed (C11). The
  one exception is Slice 7.8's `settings:embedding.status.listingFailed`,
  whose words move into the shared reason text, so the aggregate and
  this block read one key.

### With Slice 7.8

The pair covers four exports under the names above:
`resolveStoryEmbedderHealth`, `storyEmbedderModelLabel`,
`storyEmbedderReasonText` and `embedderPlatformKey`.

- Slice 7.8 landed first and defined all four, with the behaviour
  above: its aggregate already imports the health function, the label
  and the reason text, and its EP table, its picker and the native
  runtime read `embedderPlatformKey`. This slice verifies that
  (criterion 21) and changes one thing on this side: the reason text
  takes the failed listing, and the aggregate's own listing-failed line
  moves onto it.

### With Slice 7.12

- Both edit `memory-panel.tsx` and `memory-panel.stories.tsx`: 7.12 the
  swap picker's probe gate (`handleTargetSelected`, `SwapDialog`'s
  probing and error states, an injectable probe), this slice the block
  around it. If 7.12 has landed, this slice rebases onto the gate and
  7.12's plays still pass.

### Canon edits its PR makes

- [story-settings.md → Embedder](../../../../ui/screens/story-settings/story-settings.md#embedder):
  - `<ep> (set by you)` for a non-catalog model's user-set EP, in place
    of `(selected at import)`;
  - `modelLabel`'s rule (a local catalog model's display name, else the
    raw id) and its use in the swap candidates;
  - a blank model id reads `no-model` without waiting for the listing;
  - the `No provider configured` identity form;
  - the failed-listing state;
  - the helper by name, shared with the aggregate.
- [model-management.md → Settings · Memory tab — resolution surface](../../../../memory/model-management.md#settings--memory-tab--resolution-surface):
  the recoverable-on-its-own paragraph says that rows on a healthy
  embedder wait for their branch's next sync, or for a pending switch,
  and that the banner says which.
- `docs/ui/screens/story-settings/story-settings.html`: the
  effective-dim row's text, which reads
  `1024 dim · truncated from 3072 native` where the md reads
  `<N> dim (truncated from <native> dim, Matryoshka)`.
- The comment over `REASON_KEY` (`memory-panel.tsx:57-58`) goes with the
  map.

## Scope: out

- The swap picker's probe gate, `SwapDialog`'s probing and error states,
  the Matryoshka and input-window editors, the batch limit and App
  Settings · Memory's default-embedder card with its effective-dim row:
  [Slice 7.12](./12-provider-embedding-embedder-block.md).
- `InstalledModelInfo`, the scanners, the resolver's local reasons and
  the live wrapper, the shared installed-models state, the ready-only
  filter on the swap candidates, the pending-swap card with its
  pre-flight and `lastErrorByStory`, removal and its mark (R21):
  [Slice 7.5](./05-local-embedder-health.md). This slice reads them.
- The cross-story aggregate, its per-story count and its rows; the
  execution-provider picker and `runtime.json` writes; the per-story
  stale-count store (`lib/stores/ui/embedding-status.ts`):
  [Slice 7.8](./08-local-embedder-install.md).
- Which stories the aggregate lists (7.8's Open question 1).
- A per-story execution-provider override: parked, as canon has it.
- The rest of Story Settings · Memory (the classifier panel, the
  retrieval budgets' headroom, the probe section) and Story Defaults'
  Memory tab: Milestones 7c and 7b.
- An E2E spec for the block: it renders pure logic over a listing 7.5's
  specs already drive through the seam (see Tests).

## Acceptance criteria

Expectations below are literal values, never derived from the constant or
catalog entry under test.

**The health helper.** `lib/embedder/story-embedder-health.test.ts`.
Criteria 1 to 4 landed with Slice 7.8's tests, bar criterion 3's
failed-listing case, which this slice adds; the rest it verifies by
running them (planning's D1):

1. Local: a set model id with a `null` listing is `loading`; a blank id
   with a `null` listing is `broken` `no-model`; a ready install is
   `healthy`; an id absent from the listing is `model-not-installed`; an
   install missing `tokenizer.json` is `model-files-missing` carrying
   `['tokenizer.json']`; a `corruptMeta` entry matched by folder name is
   `model-files-missing` with `corruptMeta: true`; a catalog id without
   an integration row (a fixture) is `missing-local-integration`.
2. Provider: a blank provider id is `no-provider`; a blank model id is
   `no-model`; an id absent from the providers is `provider-missing`; an
   Anthropic provider is `provider-cannot-embed`; an OpenAI-compatible
   provider without an endpoint is `provider-missing-endpoint`; a
   complete one is `healthy`; none of these is `loading` with a `null`
   listing.
3. The reason text gives each of the eight reasons its own literal line;
   `model-files-missing` names `tokenizer.json`, and with `corruptMeta`
   reads as damaged; `healthy` gives the next-turn line, and with a
   switch pending the switch line; `loading` gives none, and with the
   installed listing failed gives
   `Couldn't check whether this embedding model is installed.`
4. The label: `Xenova/all-MiniLM-L6-v2` on the local backend gives
   `MiniLM-L6 (lightweight)`; a non-catalog local id and the same catalog
   id on the provider backend give the raw id; a blank id gives `null`.
5. One provider check, Slice 7.5's `providerEmbeddingBlock` (D1).
   `grep -rnE "providerTypeSupportsEmbedding\(|providerHasEmbeddingEndpoint\(" lib components hooks app --include=*.ts --include=*.tsx | grep -vE "\.(test|stories)\."`
   prints no line from `lib/embedder/gate.ts`,
   `lib/embedder/story-embedder-health.ts`, any file under
   `lib/embedder-swap/`, or `components/story-settings/memory-panel.tsx`:
   the gate, the helper, 7.5's pre-flight and the candidate filter all
   reach the checks through the one function. Every line it does print
   is `lib/embedder/provider-support.ts` itself, the transport's own
   guard (`lib/ai/embedding.ts:16,31` today), or a type-only filter on a
   picker or a card section that another slice owns.
   `lib/embedder/gate.test.ts` passes with the gate's reasons unchanged.

**The view-model and the platform key.**
`components/story-settings/embedder-display.test.ts` and
`lib/embedder/platform-key.test.ts`:

6. The six identity forms, each as literal text.
7. The execution-provider line: `cpu (catalog default)` from a
   `catalog`-sourced `runtimeEp`; `nnapi (override)` for a catalog model
   with a `user` one; `nnapi (set by you)` for a non-catalog model with a
   `user` one; the catalog's `default_ep` for the platform when there is
   no `runtimeEp`, checked against a fixture catalog entry whose
   per-platform values differ (the shipped entries are all `cpu`, which
   would pass a wrong key); `cpu (default)` for an installed non-catalog
   model without `runtimeEp`; no line with a `null` listing, for a
   non-catalog model not installed, with an unknown platform, and on a
   provider story. A `user` `runtimeEp` naming an EP the platform's
   table lacks reads as absent (D2): a catalog model reads the fixture
   entry's `default_ep` for the platform with `(catalog default)`,
   checked on a platform whose value isn't `cpu`, and a non-catalog
   model reads `cpu (default)`.
8. `embedderPlatformKey`: `web` with `darwin` gives `macos`, with
   `win32` gives `windows` and with `linux` gives `linux`; `android`
   gives `android`; `web` without a bridge gives `null`. The renderer
   maps the platform in one place:
   `grep -rnE "'(win32|darwin)'" lib components hooks app --include=*.ts --include=*.tsx | grep -vE "\.(test|stories)\." | grep -v about-tab-panel.tsx`
   prints only `lib/embedder/platform-key.ts`. The last filter drops
   `components/app-settings/panels/about-tab-panel.tsx`, whose
   `OS_NAME_KEYS` are Slice 7.10's display names for the About tab's
   OS line, not a catalog key (D1).
9. Effective dim: 512 over a probed native 1536 reads
   `512 dim (truncated from 1536 dim, Matryoshka)`, the native read from
   the provider's cached models through `resolveModelCapabilities`;
   native unknown and native 512 read `512 dim (Matryoshka)`; a local
   story whose settings hold `effectiveDim: 512` has no row.

**The block.** `components/story-settings/memory-panel.stories.tsx`,
plays run by
`pnpm exec vitest run --project storybook components/story-settings/memory-panel.stories.tsx`:

10. A healthy local story at zero stale rows renders no `embedder-status`
    element, no `0 rows pending re-embed.` and no `Current model:` text;
    it shows `MiniLM-L6 (lightweight)`, `Xenova/all-MiniLM-L6-v2`, the
    `local` badge and `cpu (catalog default)`, and both actions are
    enabled.
11. A provider story whose provider is gone, at zero stale rows, shows
    `Current embedder unavailable.` with the `provider-missing` line;
    `Re-index this story now` is disabled with the reason naming
    `Switch embedder`; `Switch embedder` is enabled.
12. A healthy local story with 12 stale rows shows
    `12 rows pending re-embed under MiniLM-L6 (lightweight).` and the
    next-turn line, and `Re-index this story now` is enabled.
13. With the listing held and 12 stale rows, the headline shows with no
    reason line and no not-installed copy, and `Re-index this story now`
    is disabled with the loading reason; releasing the listing shows the
    next-turn line and enables it.
14. With the listing rejecting, `Re-index this story now` is disabled
    with the listing-failed reason, and with stale rows the banner's
    reason line says the same; no not-installed copy appears.
15. An install missing `tokenizer.json` names it in the banner.
16. With a switch marker stored, both actions are disabled with the
    `swapPending` reason as their accessible description, the
    `swapPending` text no longer renders as a line, and 4 stale rows read
    with the switch line. With a re-index in progress and no marker in
    the settings yet, the stale rows read with the switch line too.
17. The re-index confirm names `MiniLM-L6 (lightweight)`, not the raw id.
18. A provider story with `effectiveDim: 512` on a model probed at 1536
    shows the truncation row and no execution-provider line.
19. A re-index whose engine call rejects with `SwapConfigError` reason
    `model-not-installed` toasts that reason's line; one rejecting with
    `EmbedderInitError` toasts the embedder-couldn't-start copy; one
    rejecting with a plain `Error` still toasts `actionFailed`.
20. A local swap candidate for a catalog model reads its display name,
    and the app-default provider candidate reads its raw id with the
    provider as source. Today's inline lookup
    (`memory-panel.tsx:133,152`) gives the same labels, so this play
    alone can't tell the candidates moved. A mutation proves they did:
    with `storyEmbedderModelLabel` changed to return the raw id for every
    model (copied aside, restored with `cp`), the local-candidate play
    fails. On today's code it would stay green.

**Shared work.**

21. Slice 7.8 landed first (D1), so this slice verifies its side:
    `grep -rnE "(function|const) (resolveStoryEmbedderHealth|storyEmbedderModelLabel|storyEmbedderReasonText|embedderPlatformKey)\b" lib components hooks`
    finds one definition of each, in the two files named under
    Metadata; 7.8's aggregate imports the first three and its EP table
    and picker import `embedderPlatformKey`; criterion 8's grep still
    prints only `lib/embedder/platform-key.ts`.
22. If 7.12 has landed: its `components/embedder/swap-dialog.stories.tsx`
    plays and its probe-gate plays in `memory-panel.stories.tsx` pass on
    this slice's panel.

**Regression and gates.**

23. `e2e/tests/embedder-swap.spec.ts`, `e2e/tests/embedder-drain.spec.ts`,
    `e2e/tests/retrieval-embed-failure.spec.ts`,
    `e2e/tests/embedding-upgrade-prompt.spec.ts` and 7.5's
    `e2e/tests/embedder-health.spec.ts` pass unchanged, each named by its
    full file name after `pnpm test:e2e --` (the filter matches the
    absolute path, so a bare `embedder` would match a worktree named
    after this slice and run the whole suite).
24. The canon edits under Scope: in are in the PR's diff, and
    `pnpm lint:docs` passes.
25. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`,
    `pnpm compiler:check` and `pnpm exec vitest run --project unit` pass,
    and the storybook project passes over the changed stories.
26. Manual, recorded in Implementation notes: on the desktop dev app
    (`pnpm desktop`, driven through the electron-app MCP), the hero
    story's Memory tab shows no banner and `cpu (catalog default)`; with
    the model's `tokenizer.json` deleted and the app relaunched, the
    banner names the file and `Re-index this story now` is disabled. An
    Android check on the slot AVD of the same two states is optional and
    never blocks.

## Tests

- **Unit, `--project unit`.** The health helper, the label and reason
  text and `embedderPlatformKey` (Slice 7.8's tests, run as they are,
  with the reason text's failed-listing case added), the
  execution-provider resolver and the view-model. These carry the slice's
  logic; the view-model takes the platform key and the listing as
  arguments, so no test mocks `react-native` or the store.
- **Storybook, browser project.** The block's states above, each a story
  with a play, built on the panel's `listInstalled` seam and the stores
  the existing stories already seed (`embeddingStatusStore`,
  `appSettingsStore`, `embedderSwapStore`). Existing stories whose
  assertions read the removed lines (`ReasonRetrying`,
  `SwapPendingMarker`, the `reason.modelMissing` and
  `reason.providerUnconfigured` checks) change with them.
- **E2E.** None new. The block is rendering over pure logic, which
  Storybook and unit own; the one seam, the listing reaching the
  renderer with `missingFiles` and `runtimeEp`, is 7.5's
  `embedder-health.spec.ts`, which already opens this tab on a damaged
  install. The specs in criterion 23 guard the panel's mount, its swap
  flows and the upgrade prompt's hand-off.
- **Mutation check**, recorded in Implementation notes (copy aside,
  mutate, run, restore with `cp`): the hidden-when-healthy condition;
  the `null` listing reading `loading` and not `broken`; the blank-id
  check ahead of it; the broken and loading clauses of
  `Re-index this story now`'s disable; the catalog check that picks
  `(override)` over `(set by you)`; the `>` in the effective-dim row;
  the `darwin` mapping; the candidates' use of `storyEmbedderModelLabel`
  (criterion 20).

## Open questions

Each has a default this doc builds on. Slice planning confirms it, and a
change amends the scope above.

- **The healthy-config copy.** Settled at Slice 7.8's planning (its
  D2): the two lines under the reason text, which 7.8's aggregate
  shows and whose canon edit 7.8's PR made.
- **An EP from another device.** 7.8 runs the platform's default when
  `runtime.json` names an EP its per-platform table doesn't hold (a
  folder copied from another machine), while canon's derivation shows
  the file's value. Resolved at planning (D2): the line shows what
  runs. A foreign `runtimeEp` reads as absent, so a catalog model shows
  its `default_ep[platform]` with `(catalog default)` and any other
  installed model `cpu (default)`; the PR's canon edit says so in
  story-settings.md.
- **The provider model label.** Settled at planning: the raw model id,
  as Slice 7.8's rows write it. A story on a provider's copy of a
  catalog model then reads like the local copy in the banner; the
  identity row above names the provider. The alternative names the
  provider in the label too, at the cost of the swap candidates, which
  already carry it as their source.
- **The listing-failed state.** Settled at planning: a reason line and
  a disabled reason, no retry button, since leaving the tab and coming
  back retries (the next question). The listing has failed when the store
  reads an error and no newer scan is in flight, Slice 7.8's rule. The
  banner's line is the shared reason text's, under
  `storySettings:memory.reason.listingFailed` with Slice 7.8's words,
  and the aggregate moves onto it; `Re-index this story now` has its
  own reason, which says to leave the tab and come back. Local stories only.
  At zero stale rows a failed listing shows no banner, and the re-index
  reason is the only signal. Canon has no copy for it; the canon edit
  adds it.
- **Reselecting Story Settings · Memory doesn't rescan the installed
  models.** The story settings shell renders every tab's panel at once
  and only hides the inactive ones
  (`components/shells/settings-shell.tsx:99`), so
  `useInstalledModels`'s mount-time scan runs once per screen, and the
  listing-failed default above doesn't retry on a reselect. A change
  made on disk outside the app (desktop users can edit userData) shows
  only after another rescan; the Android device check saw a deleted
  `tokenizer.json` still read "retrying" until App Settings · Embedding
  models rescanned. Found at Slice 7.5's review (2026-12-05) and moved
  here from triage. Settled at planning: the route passes whether
  Memory is the shown tab, and each time it is shown again the panel
  rescans (the mount scan covers the first show). The store keeps its
  state while the scan runs, so nothing flashes, and a failed listing
  retries this way.

## Implementation notes

Shipped as one PR. Planning found 7.8's half of the pair already
landed, so this slice extends its helpers rather than adding them.

### Developer decisions

- **The one provider check (D1).** 7.5's `providerEmbeddingBlock` in
  `lib/embedder/provider-support.ts` is the check: the gate,
  `checkSwapTarget`, the health helper and the swap candidates'
  filter already called it, so no `checkEmbeddingProvider` was added.
  Criterion 5 keeps the caller grep, and criterion 8's grep excludes
  the About tab's OS display names. Criteria 1–4 and 21 were met by
  7.8's helpers and tests and were verified, not rebuilt.
- **An EP from another device (D2).** Settled at planning under
  [Open questions](#open-questions) → **An EP from another device**.
  The line shows what runs. `resolveExecutionProvider` in
  `lib/embedder/execution-providers.ts` filters `runtimeEp` through
  the platform's table and returns where the EP came from, and
  `effectiveExecutionProvider` delegates to it. A foreign or
  sourceless `runtimeEp` reads as absent: a catalog model shows its
  `default_ep[platform]` with `(catalog default)`, and any other
  installed model `cpu (default)`.
- **A refused switch's toast (D3).** Only a re-index resolves the
  story's current model; starting or resuming a switch resolves its
  target (`lib/embedder-swap/app-deps.ts`). So a `SwapConfigError`
  from a re-index toasts the story's reason line, and one from a
  switch start or Resume toasts
  `The model you picked can't be used right now. Check it in App Settings · Embedding models.`
  `report` maps its typed op to the subject.

### Implementer choices

- **The failed listing (IC2).** Settled at planning under
  [Open questions](#open-questions) → **The listing-failed state**.
  "Failed" is the store's `error` with no newer refresh in flight
  (`useInstalledModels().listingFailed`, 7.8's rule); a retry in
  flight reads as checking. The banner's line folds into
  `storyEmbedderReasonText` as `listingFailed`, read only while health
  is `loading`, under `storySettings:memory.reason.listingFailed`.
  App Settings' aggregate reads it too, with the same in-flight rule
  (IC10: it had read any `error` as failed), and
  `settings:embedding.status.listingFailed` is gone. At zero stale
  rows a failed listing shows no banner, and the re-index reason is
  the only signal.
- **Rescan on reselect (IC3).** Settled at planning under
  [Open questions](#open-questions) → **Reselecting Story Settings ·
  Memory doesn't rescan the installed models**. The route passes
  `active` to `MemoryPanel`. Each change from hidden to shown after
  mount calls `useInstalledModels`' non-coalesced `refresh`, which is
  also the failed listing's retry. The re-index reason's wording is the
  coordinator's provisional answer (A), since this wording holds on every
  layout; the open alternative (B) lets a press on the already-selected
  row rescan, through a selection nonce from the route.
- **`SwapConfigError` carries the resolver failure (IC4).** It holds
  `failure` beside `reason`, so `report`'s toast for
  `model-files-missing` names the files through the shared reason
  text. `engineFailureNotice` in
  `components/embedder/engine-failure-copy.ts` maps engine failures
  for `report`, which the story-open resume prompt shares.
- **Criterion 16's accessible description.** RN-Web drops
  `accessibilityHint`, so on web a disabled button's reason is the
  `title` of `Button`'s tooltip wrapper; the plays read that, as
  `button.stories.tsx` does.
- **Panel seams (IC9).** `MemoryPanel` takes `platformKey` (default
  `embedderPlatformKey()`), `reindexNow` (default `reindexStoryNow`)
  and `startSwap` (default `startStorySwap`), so stories render the EP
  line on web and inject engine failures.

### Mutation checks

Each check copied the file aside, mutated it, ran the tests and
restored it with `cp`. The named test failed while mutated and passed
once restored.

| Mutation                                                                    | File                                            | Failed                                                                         |
| --------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------ |
| The banner's hidden-when-healthy condition                                  | `components/story-settings/embedder-status.ts`  | `on a healthy embedder at zero stale rows`                                     |
| A `null` listing no longer reads `loading`                                  | `lib/embedder/story-embedder-health.ts`         | `waits for the listing when a model id is set`                                 |
| The blank-id check moved after the listing check                            | `lib/embedder/story-embedder-health.ts`         | `reads a blank model id "" as no-model without the listing`                    |
| The `broken` clause of the re-index disable removed                         | `components/story-settings/embedder-status.ts`  | `keeps Switch embedder enabled on a broken embedder and steers re-index to it` |
| The `loading` clause of the re-index disable removed                        | `components/story-settings/embedder-status.ts`  | `disables re-index while the embedder is checked`                              |
| The catalog check that picks `(override)` over `(set by you)`               | `components/story-settings/embedder-display.ts` | `reads a user-set EP on a catalog model as an override`                        |
| `>` as `>=` in the effective-dim comparison                                 | `components/story-settings/embedder-display.ts` | `reads plain Matryoshka when the native dim equals the effective dim`          |
| The `darwin` → `macos` mapping                                              | `lib/embedder/platform-key.ts`                  | `maps the desktop bridge platform darwin to macos`                             |
| `storyEmbedderModelLabel` returns the raw id for every model (criterion 20) | `lib/embedder/story-embedder-health.ts`         | story `Candidates Read The Model Label`                                        |
| `listingFailed` without the in-flight rule                                  | `hooks/use-installed-models.ts`                 | `reads a failed listing as failed only while no newer scan is in flight`       |
| The reselect effect refreshes whenever `active` is true                     | `components/story-settings/memory-panel.tsx`    | story `Reselecting The Tab Rescans`                                            |
| The reselect effect never refreshes                                         | `components/story-settings/memory-panel.tsx`    | story `Reselecting The Tab Rescans`                                            |

### Records

- **Desktop check (criterion 26).** On dev slot 2, after
  `pnpm db:seed`, the hero story's Memory tab first showed
  `27 rows pending re-embed under MiniLM-L6 (lightweight).` with the
  next-turn line, `cpu (catalog default)` and both actions enabled:
  the seed marks every row stale, and opening the story drained only
  its main branch. After `br_hero_fork` was opened and drained, the tab
  showed no banner, `cpu (catalog default)` and re-index enabled. With
  the MiniLM folder's `tokenizer.json` deleted and the app relaunched,
  the banner read `Current embedder unavailable.` with
  `The current embedding model is missing files: tokenizer.json.`, and
  `Re-index this story now` was disabled. The reselect step ran
  without a relaunch: with the file restored, Generation then Memory
  removed the banner and enabled re-index, and with it deleted again
  the same reselect brought the banner back naming `tokenizer.json`.
  The Android check was not run (optional).
- **E2E regression (criterion 23).** The five specs passed, 15 tests:
  `embedder-swap` 1, `embedder-drain` 4, `retrieval-embed-failure` 2,
  `embedding-upgrade-prompt` 3, `embedder-health` 5.
- **Criterion 22.** 7.12 had not landed, so it did not apply.
