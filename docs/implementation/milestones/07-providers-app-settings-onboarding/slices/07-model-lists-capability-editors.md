# Slice 7.7 — Model lists, capability editors and Set window

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** [Slice 7.4](./04-app-settings-shell-session.md) (the
  shell, the Providers session and the provider cards this slice fills,
  and the link parameters it consumes once, a link arriving while App
  Settings is open included: C3, C6's first row) and
  [Slice 7.15](./15-run-settings-leave-rule.md) (the leave rule every
  `Set window` push relies on: C4); through 7.4,
  [Slice 7.3](./03-settings-write-layer.md) (every writer this slice
  calls and the override merge: C2) and
  [Slice 7.2](./02-provider-catalogs-cors.md) (the cached list and its
  refresh: C1).
- **Blocks:** [Slice 7.11](./11-profiles-model-settings-form.md) (its
  window line links to this slice's editor, C6's second row) and
  [Slice 7.12](./12-provider-embedding-embedder-block.md) (its Matryoshka
  popover and input-window chip sit on this slice's Embedding rows and
  reuse its row editor); through 7.11,
  [Slice 7.14](./14-story-overrides-fix-actions.md) (C9).
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md):
  `lib/db/story-entries/entry-metadata.ts`, where this slice adds
  `modelRef` to the `cutOff` and `systemFailure` arms and 7c.3 adds
  `blockCutOff` inside `stateReport`, and `per-turn.ts`, where this
  slice's cut-off mark sits near the narrative report 7c.3 writes its
  in-block mark into. With
  [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md):
  `per-turn.ts`, whose `blockedBy` literal 7c.7 widens. The second to
  land keeps the other's lines (the last paragraph of Acceptance
  criteria). Milestone 7c's
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
  follows this slice and uses its `Set window` builder.

## Goal

Each provider card lists its text and embedding models, with the
capability badges and the window chip a user edits, and every window
failure offers `Set window`, which lands on that model's window editor.
This delivers the Text and Embedding sections with favourites,
`View all`, search and filters; the badge click cycle; the window chip
and its editor; custom model ids and their remove; the persisted model
a failure names (C9); `Set window` on the reader's entries and notices,
the suggestion strip and the truncation toast; and the two Providers
landings of C6.

## Background

A model's capabilities come from two places: what the catalog detected,
in `cachedModels[].capabilities`, and what the user set, in
`capabilityOverrides[modelId]`, which C2's merge lays over it. A badge
click writes only the override, an explicit `false` included, and
deleting the key hands the flag back to detection. A model's window is
the user's figure, else the detected one, else unknown; the chip shows
which, and its editor is the one place to set, clear or drop a stale
figure. Every write here is immediate (R4, C3): none enters the
Providers tab's Save. `Set window` reaches App Settings without leaving
the story (R5, C4), and a failure carries the provider and model that
failed (C9), so the link lands on the right row after a restart or a
reassignment. Only OpenAI-compatible providers embed in v1 (R9), so a
native card's Embedding section reads `none`.

## Required reading

- [`app-settings.md → Provider list`](../../../../ui/screens/app-settings/app-settings.md#provider-list),
  [`Models — split by capability`](../../../../ui/screens/app-settings/app-settings.md#models--split-by-capability),
  [`Context window`](../../../../ui/screens/app-settings/app-settings.md#context-window)
  (its **Deep-link routing** paragraph is this slice's landing),
  [`Override semantic — trust-the-user`](../../../../ui/screens/app-settings/app-settings.md#override-semantic--trust-the-user),
  [`Model fetching strategy`](../../../../ui/screens/app-settings/app-settings.md#model-fetching-strategy),
  [`OpenAI-compatible — variations`](../../../../ui/screens/app-settings/app-settings.md#openai-compatible--variations)
  and
  [`Mobile expression`](../../../../ui/screens/app-settings/app-settings.md#mobile-expression);
  the wireframe [`app-settings.html`](../../../../ui/screens/app-settings/app-settings.html)
  (Providers panel: the model sections, the window popover, the
  Matryoshka popover 7.12 builds)
- [`data-model.md → App settings storage`](../../../../data-model.md#app-settings-storage)
  (the provider shape, `capabilityOverrides`, `customModelIds` and
  `favoriteModelIds`) and
  [`Entry metadata shape`](../../../../data-model.md#entry-metadata-shape)
  (`cutOff.modelRef`, `systemFailure.modelRef`, **Cut-off mark**)
- [`architecture.md → Model context window`](../../../../architecture.md#model-context-window),
  [`The window figure`](../../../../architecture.md#the-window-figure),
  [`Detection`](../../../../architecture.md#detection) and
  [`Truncation cross-check`](../../../../architecture.md#truncation-cross-check)
- [`generation-pipeline.md → Fatal error categories`](../../../../generation-pipeline.md#fatal-error-categories)
  (`context-window`, `reply-cut-off`) and
  [`Cut-off replies`](../../../../generation-pipeline.md#cut-off-replies)
- [`reader-composer.md → Transient pipeline failures`](../../../../ui/screens/reader-composer/reader-composer.md#transient-pipeline-failures--system-entries-in-chat)
  and [`Next-turn suggestions`](../../../../ui/screens/reader-composer/reader-composer.md#next-turn-suggestions)
  (the strip's `error` state);
  [`entry-card.md → Cut-off notice`](../../../../ui/patterns/entry-card.md#cut-off-notice);
  [`reader-document.md → Bridge contract`](../../../../ui/patterns/reader-document.md#bridge-contract)
- [`lists.md → Large lists — virtualization rule`](../../../../ui/patterns/lists.md#large-lists--virtualization-rule);
  [`overlays.md → Popover — API surface`](../../../../ui/patterns/overlays.md#popover--api-surface)
  and [`Sheet — API surface`](../../../../ui/patterns/overlays.md#sheet--api-surface);
  [`layout.md → Surface bindings`](../../../../ui/foundations/mobile/layout.md#surface-bindings--existing-app-surfaces);
  [`touch.md → Touch-target floor on phone`](../../../../ui/foundations/mobile/touch.md#touch-target-floor-on-phone)
- [`toast.md → Action button`](../../../../ui/patterns/toast.md#action-button)
  (the truncation toast's `Set window`)
- [`code-conventions.md → Action layer`](../../../../code-conventions.md#action-layer),
  [`Syncing a store after a write`](../../../../code-conventions.md#syncing-a-store-after-a-write),
  [`i18n discipline`](../../../../code-conventions.md#i18n-discipline) and
  [`Testing discipline`](../../../../code-conventions.md#testing-discipline)
- [`testing.md → Coverage`](../../../../testing.md#coverage-thorough-not-exhaustive),
  [`Fixture + seed contract`](../../../../testing.md#fixture--seed-contract),
  [`Mock LLM`](../../../../testing.md#mock-llm),
  [`Tier 1 — assert in the database`](../../../../testing.md#tier-1--assert-in-the-database)
  and
  [`Tier 2 — role + accessible name`](../../../../testing.md#tier-2--role--accessible-name-resolved-through-i18n)
- The milestone's contracts it consumes:
  [C1](../milestone.md#c1--the-wire-table-model-lists-and-test) (cached
  models hold detected values only),
  [C2](../milestone.md#c2--settings-writes),
  [C3](../milestone.md#c3--the-app-settings-shell-and-its-save-session)
  (its link-while-open rule among them) and
  [C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
  (7.15's); those it provides:
  [C6](../milestone.md#c6--settings-deep-links)'s second and third rows
  and [C9](../milestone.md#c9--which-model-a-failure-names); those it
  follows: [C11](../milestone.md#c11--shared-files) and
  [C12](../milestone.md#c12--canon-and-flips); the
  [Definition of done](../milestone.md#definition-of-done) (Fix links
  land); and R4, R5, R9, R10, R16, R18 and R23 under
  [Open questions](../milestone.md#open-questions)
- Lessons:
  [The expo-dom bridge keeps neither identity nor rejections](../../../lessons-learned/expo-dom-bridge-identity-and-rejections.md),
  [A portaled overlay keeps rendering over the screen you pushed](../../../lessons-learned/portaled-overlay-outlives-screen-focus.md),
  [rn-primitives' native Portal drops custom contexts](../../../lessons-learned/rn-primitives-portal-context.md),
  [gorhom drops a present sent while its modal dismisses](../../../lessons-learned/gorhom-present-during-dismiss.md),
  [Native overlay content drops out of Android's accessibility tree](../../../lessons-learned/native-overlay-content-a11y-tree.md),
  [`asChild` slot props need rest-spreading](../../../lessons-learned/aschild-slot-props.md)
  and
  [Storybook viewport → `useTier` is asynchronous](../../../lessons-learned/storybook-viewport-usetier-async.md)

## Scope: in

The whole slice starts once 7.4 and 7.15 have merged: the cards are
7.4's and the leave rule (C4) is 7.15's. The tasks resting on R9 (the
native card's Embedding section), R18 (the badge set) and R23 (the
remove on custom ids only) also wait for the canon batch (C12). R5,
which `Set window`'s unguarded push rests on, gated 7.15's leave rule
already.

New UI goes in `components/app-settings/`, beside 7.4's provider card
and C6's `settings-links.ts`, which 7.4 creates there. This slice fills
the Providers panel's content and edits no route file and no registry
entry (C11).

### First task: an inline virtualized list on Android

Before any other task, prove on an Android dev client (the slot AVD) that
a `View all` list of 340 models renders windowed inside the Providers
pane. The pane is a `ScrollView` today (`components/shells/settings-shell.tsx:100-106`),
and `SearchableOverlayList`'s inline native list renders every row in a
plain `ScrollView` because a same-direction parent breaks
`VirtualizedList` windowing (`components/ui/searchable-overlay-list.tsx:384-386`).
No native list in the app windows inside a scroll pane yet. Two routes:

- a list of bounded height with its own scroll, nested in the pane;
- the Providers panel rendering as one list that owns the pane's scroll,
  the cards and sections as its items.

The task passes when, with 340 models in a provider's data, the mounted
row count stays bounded (under 60, read from a dev log or a uiautomator
dump), both the list and the pane scroll by touch, a programmatic scroll
to row 300 shows that row, and the window editor's Sheet opens from it.
The web side uses `@tanstack/react-virtual`, as
`SearchableOverlayList` does (`searchable-overlay-list.tsx:856`). The
route and the measurement go in Implementation notes. If only the second
route works, it changes 7.4's shell (a panel owning the pane's scroll,
for example through a registry flag that renders the panel bare): that
goes to the developer before any other task starts.

The 340 models come from a dev fixture (a seeded provider with 340
`cachedModels`, or OpenRouter's public catalog), not from a test.

### Model sections

Each provider card gains two collapsible sections, **Text models** and
**Embedding models**, collapsed by default, inside the card 7.4 builds.

- **Which section.** A model belongs to Embedding when its resolved
  `embedding` capability (C2's merge, `resolveModelCapabilities`) is
  `true`, else to Text. The rows are the provider's `cachedModels` and
  its `customModelIds`, one row per id: an id the catalog lists and the
  user also added shows once, as the listed row.
- **Native cards (R9).** On a provider whose type fails
  `providerTypeSupportsEmbedding` (`lib/embedder/provider-support.ts:5-9`),
  the Embedding head reads `Embedding models · none` and its body is an
  empty state saying this provider type doesn't embed in this version.
  Embedding-classified models on such a card show in neither section.
  The section is never hidden.
- **Head row.** The section's name, its count, the cache age from
  `cachedAt` (through `relativeTimeLabel`), or `not fetched` when C10's
  fetched-list predicate, which 7.3 exports, says no fetched list is
  stored (so custom ids alone, or a cache holding only a probe's entry,
  read `not fetched`), and the refresh control 7.4 builds, placed on
  each head. It
  keeps 7.4's rule: disabled while the card's key, endpoint or custom
  headers are dirty (C3), and while a refresh runs, on both heads.
- **A head's refresh result.** `refreshProviderCatalog(providerId, ctx)`
  has three results (C1), and the heads handle each: ok, with a count,
  and the heads read the stored list and its age; a failure, with its
  kind, shown as 7.4's control shows it, the stored list kept;
  `{ ok: false, kind: 'superseded' }`, when the provider was deleted or
  its endpoint changed while the fetch ran, which wrote nothing and
  shows nothing: no failure line, no toast, no count. The heads then
  read the store as it stands, so an endpoint change reads
  `not fetched` from the wipe, and a result that settles after its card
  has unmounted is dropped. One pure mapper takes the result to what the
  head shows.
- **Favourites and `View all`.** A section holding at most 10 models (a
  named constant) lists them all inline with no `View all`. Above that it
  lists its favourites, then `View all N models →`, which opens the
  section's full list with a search input and filter chips, and
  `↑ Collapse`. Favourites lead the full list. A favourite whose id is no
  longer listed or custom is not shown.
- **Search and filters.** Search matches a case-insensitive substring of
  the model id. Text's chips are `🧠 reasoning`, `⚙ structured` and
  `★ favorites only`; Embedding's is `★ favorites only`. Capability
  chips filter on the resolved value, so an override of `false` hides a
  detected-on model.
- **Virtualization.** The full list is the first task's list. Below the
  rule's 100 rows a plain list is allowed
  ([`lists.md → Threshold`](../../../../ui/patterns/lists.md#threshold)).
- **Embedding rows** carry the favourite star, the id and, on a custom
  id, the remove, and leave a slot after the id for the editors 7.12
  adds (the `🪆` badge and the input-window chip, R10).

### Rows: the favourite star and the badges

- **Favourite star** (☆ / ★) on every row writes through C2's favourite
  writer, by id in SQL.
- **Badges on Text rows**, in this order: `🧠` reasoning, `⚙` structured
  output, `🔧` tool calling. Nothing else: `taggedBlockReliable` has left
  the schema (R18) and is never shown. Each badge is a pressable chip.
- **The click cycle**, a pure function of the detected value (in
  `cachedModels`) and the stored override (in `capabilityOverrides`),
  writing through C2's override writer, which prunes an emptied
  per-model object:
  - `reasoning` and `structuredOutput` (two states): the click flips the
    effective value; the next value is stored only when it differs from
    detection (an absent detection counts as off), else the key is
    deleted.
  - `toolCalling` (three states): detected absent cycles unknown (no
    key), then `true`, then `false`, then unknown; detected `true`
    toggles detected-on and `false`; detected `false` toggles
    detected-off and `true`.
  - A stored override equal to detection (detection changed after it was
    written) is still the user's: the click goes to the opposite value.
- **Five visual states:** detected-on (filled), set on by the user
  (filled, marked), off (outline), set off by the user (outline,
  marked), and, for `toolCalling` only, unknown (dashed outline). Any
  stored override reads as marked. Each badge's accessible name says the
  capability and its state; its desktop tooltip says the same, and on
  phone it reaches the 44 px floor by hit slop.
- **One write at a time.** A badge and a star ignore presses while their
  own write is in flight, so a second press never computes from the
  store as it stood before the first landed.

### The window chip and its editor

- **The chip**, after the badges on every Text row, listed or custom,
  reads `generationWindow` (`lib/ai/context-window.ts:42-55`):
  configured (filled, marked), detected (filled), unknown (outline,
  `ctx ?`). Its label is compact: a figure that is a whole multiple of
  1,024 reads in binary thousands, any other in decimal, and a million
  reads `M` (65,536 reads `64k`, 200,000 `200k`, 131,072 `128k`,
  1,048,576 and 1,000,000 `1M`, 900 `900`).
- **The editor** is a Popover anchored on the chip on desktop and
  tablet, a bottom Sheet on phone (`useTier()`), as one row-editor
  component that takes a title, a body and its actions, so 7.12 mounts
  its Matryoshka and input-window editors in it. The window body holds
  the number input (placeholder the detected figure when there is one),
  `Server reports <N>` when detected, and canon's note on what lowering
  the figure caps.
- **Save** writes `contextWindowOverrides[modelId]` through C2's window
  writer. It is disabled while the input is empty, unchanged, or not a
  positive safe integer (the schema's `int().positive()`,
  `lib/db/app-settings/app-settings-schema.ts:73`).
- **The secondary action** follows the state: `Reset to detected` when
  an override sits over a detected figure, and `Clear` when it sits over
  none (both delete the override key); `Clear detected` when only a
  detected figure exists (C2's `Clear detected`, deleting
  `cachedModels[i].capabilities.contextWindow`); none when the window is
  unknown.
- The editor commits on its own: nothing it does enters the Providers
  session or dirties its save bar (C3).
- Scrolling the list while the editor is open never leaves it detached
  from its row: it closes, or follows the row. A rejected write keeps the
  editor open with an inline error.

### Custom ids and their remove

- **`+ Add custom model id`**, below each section's list (and inside
  `View all`), on OpenAI-compatible and native cards alike; a native
  card's Embedding section has none. An inline input with its own state,
  trimmed, refusing an empty id and an id already shown in that section.
- **Its section.** The row lands in the section the id was added in.
  An id added under Embedding is written with
  `capabilityOverrides[id].embedding = true` in one write, C2's form for
  it, whatever detection says. An id added under Text goes through C2's
  custom-id writer alone, unless it resolves to embedding (C2's merge,
  so an override left from an earlier add counts): then C2's override
  writer first makes it resolve to text, deleting the key where
  detection says text and setting `false` where it says embedding, and
  the id is added after it. C2 pins the one write for Embedding only; in
  this order a failed second write leaves no row in the wrong section (a
  listed id already sits in Text, an unlisted one shows nothing yet, and
  adding it again finishes). This is also how a user moves a listed
  model the id pattern misclassified (Open questions).
- **The remove (`×`) sits on custom ids only (R23)**: every row whose id
  is in `customModelIds`, and no other. It removes the id there through
  C2's custom-id writer, and writes nothing else. The id's favourite and
  overrides stay: they are keyed by model id and outlive the list by
  design, as on an endpoint wipe, and a favourite whose id is neither
  listed nor custom isn't shown. A row with a cached entry stays after
  the remove, now without `×` (settled at milestone planning): for good
  when the catalog lists the id, and until the next refresh when only a
  probe stored it (C2's refresh keeps a custom id's stored entry, and
  the dimension probe stores one,
  `lib/actions/settings/providers.ts:68-92`). See Open questions for the
  second case.

### The Providers landings (C6's second and third rows)

The shell consumes the link's parameters once (C3, C6); this slice reads
them on Providers.

- **Link builders.** Both builders join 7.4's
  `components/app-settings/settings-links.ts` (C6), with each id passed
  through `encodeURIComponent`, since model ids hold `/`, `:` and more:
  `/settings?tab=providers&providerId=<id>&modelId=<id>&edit=window` and
  `/settings?tab=providers&providerId=<id>&highlight=custom-id`. Every
  emitter imports them and writes no link by hand: this slice's reader
  surfaces and toast, 7.11 and 7.14 the first, 7.13 the second. The
  parameter reader beside them learns `providerId`, `modelId`, `edit`
  and `highlight`.
- **`edit=window`**, resolved by a pure function over the stored
  providers into canon's three outcomes:
  - the provider exists and the model is a Text row (listed or custom):
    expand the card and Text models, open `View all` when the row isn't
    shown without it, scroll to the row and open its editor (the Sheet on
    phone);
  - the provider exists and the model isn't a Text row (not listed, not
    custom, or classified as embedding): expand the card and show an
    informational toast naming the model and the provider;
  - the provider is gone: stay on Providers with an informational toast.
- **`highlight=custom-id`**: expand the card and Text models, scroll to
  `+ Add custom model id` and highlight it until the user acts on it or
  leaves the tab; a provider that is gone takes the third outcome above.
- A link missing `modelId`, or naming an `edit` or `highlight` value
  this slice doesn't know, lands on Providers and does nothing else, with
  no error (C6).
- **A link that arrives while App Settings is open** (the truncation
  toast's `Set window` fired over App Settings, 7.11's window line on
  Profiles, a second `Set window`) comes through the same consumed
  parameters: 7.4's shell reacts to the change and runs the tab-switch
  guard before handing them over (C3). The landing therefore runs on
  each set of parameters the shell hands over, not once at mount: an
  editor already open closes, and the new target's outcome applies.

### The model a failure names (C9)

- **Schema** (`lib/db/story-entries/entry-metadata.ts`): `systemFailure`
  (`:197-216`) gains `modelRef?: { providerId, modelId }`. The `cutOff`
  arm for `max-output` and `window` (`:74-92`) gains the same optional
  `modelRef`, and keeps tolerating `fromOverride` on a `window` row
  written before this slice; the arms stay strict.
- **`failureMetaOf`** (`components/reader/system-entry-actions.tsx:179-195`),
  the one builder behind the turn, pass and close entries, writes
  `modelRef` from the error's `providerId` and `modelId` on
  `context-window` and on `reply-cut-off` of every cause, and on no
  other kind.
- **`cutOffMark`** (`lib/pipeline/definitions/per-turn.ts:122-144`)
  writes `modelRef` on a `window` mark and drops `fromOverride` there; a
  `max-output` or `unknown` mark keeps `fromOverride` and takes no
  `modelRef`.
- **The dev seed's window refusal** (`LEDGER_REFUSAL`,
  `lib/db/devtools/seed-dataset.ts:1996`) gains the `modelRef` the
  writer would write (`prov_local`, `seed/narrative`), since it mirrors
  the writer.

### `Set window` on every surface canon names

Each push goes without the story-leave guard, under 7.15's leave rule
(C4), and, inside the reader, through `guardEdit` as the other fix
actions do. The files this part edits are shared, and the second to land
rebases (C11): the reader's system-entry copy and actions (7.3 adds the
`no-model-selected` kind, 7.4 retargets the config fix links, 7.15
takes the guard off the pushes, 7.14 lands the fixes), the reader
document's prop types and `app/reader-composer/[branchId].tsx` (7.8,
7.9, 7.10, 7.14, 7.15), `lib/boot/bootstrap.ts` (7.2, 7.3, 7.4, 7.10,
7.12) and `app/_layout.tsx` (7.9, 7.10, 7.13).

- **The target.** One function picks the link: the persisted `modelRef`;
  else, on an entry written before this slice, the failing slot's current
  model (`resolveModel(profileFixSlot(failure), …)` over the app settings
  and the open story's overrides); else the bare
  `/settings?tab=providers`.
- **System entries.** `useSystemEntryActions` (`system-entry-actions.tsx:597`)
  offers `Set window` on a `context-window` entry and on a
  `reply-cut-off` entry whose cause is `window`, on turn, pass and close
  entries alike (`Set window` · `Retry` · `Dismiss`). A `max-output` or
  `unknown` cut keeps `Fix profile`. The comment at `:613` goes.
- **The cut-off notice.** A `window` notice gets `Set window` routed per
  entry from `cutOff.modelRef`, else the current narrative model, else
  the bare route. Today one host action serves every row's notice
  (`onFixCutOff: () => Promise<void>`,
  `components/reader/reader-document-types.ts:138`; the notice is built
  at `components/reader/reader-surface.tsx:273-282`), so the document
  gains an entry-scoped handler and its label, both across the reader
  document's bridge: the handler settles and never rejects.
- **The suggestion strip.** A `context-window` error, or a
  `reply-cut-off` whose cause is `window`, keeps `Retry` and gains
  `Set window` beside it, routed from the in-memory error's ids. Today
  the strip's fix replaces `Retry`
  (`components/reader/suggestion-strip.tsx:221-238`), so it gains a
  second slot for an action shown beside `Retry`.
- **The truncation toast.** The notice (`lib/boot/bootstrap.ts:49-59`)
  names the provider's display name, falling back to the model alone
  when the provider is missing or its name is blank, and gains a
  `Set window` action. `lib/boot` imports no router: the action calls a
  handler the app root (`app/_layout.tsx`) registers, which runs the
  focused route's guard and navigate
  (`chapterOverlaysStore.currentSurface()`,
  `lib/stores/ui/chapter-overlays.ts:187-194`) and else pushes. With no
  handler registered the toast carries no action. The comment at
  `bootstrap.ts:47-48` goes.

### Canon, inventory and comments

The PR makes these canon edits, and the wireframe edits that go with
them in the same commit:

- [`lists.md → Virtual list`](../../../../ui/patterns/lists.md#virtual-list-windowing--bounded-but-large-catalogs):
  the `View all` list is on App Settings · Providers, not Profiles.
- [`app-settings.md → Models — split by capability`](../../../../ui/screens/app-settings/app-settings.md#models--split-by-capability):
  how a custom id lands in the section it was added in (the Embedding
  add's override in one write, C2; the Text add's), and the per-section
  refresh as the Open question settles it.
- [`component-inventory.md`](../../../../ui/component-inventory.md):
  a shipped row for each compound this slice ships, and the
  virtualization note if the first task builds a reusable virtual list.

Not this PR's: the rulings' own edits land in the canon batch before
the tasks they gate (C12). That covers R5's
[`architecture.md → Truncation cross-check`](../../../../architecture.md#truncation-cross-check)
and truncation bullet in [`toast.md`](../../../../ui/patterns/toast.md)
(`Set window` runs the focused screen's unsaved-edit guard only), R9's
`none` paragraph in `Models — split by capability`, and R23's `×` in
[`app-settings.md → Provider list`](../../../../ui/screens/app-settings/app-settings.md#provider-list).
If the batch has missed one when this slice starts, the PR makes it.

## Scope: out

- The shell, the Providers session, the card itself (name, key, `Test`,
  endpoint, custom headers), the `⋯` menu's Rename, `Set as default` and
  `Clear model cache`, the refresh control and its dirty rule, the add
  step, and the consume-once parameter mechanism with its reaction to a
  link arriving while App Settings is open:
  [Slice 7.4](./04-app-settings-shell-session.md). This slice places the
  refresh on the section heads and reads the parameters it is handed.
- Every writer, the override merge, the endpoint wipe and the
  truncation dedupe's per-provider clear:
  [Slice 7.3](./03-settings-write-layer.md). This slice calls them.
- Provider deletion whole: `inspectProviderDeletion`, `deleteProvider`,
  `Remove` on the card's `⋯` menu with its blocker and impact dialogs, a
  deleted provider's unsaved edits leaving the Providers session, and
  the deletion half of the Definition of done's "One tab, one save"
  E2E: [Slice 7.14](./14-story-overrides-fix-actions.md).
- The run's settings snapshot, the leave rule (the routes joining
  the pop check's step-past set, the guard taken off the existing fix actions) and
  `Open App Settings`: [Slice 7.15](./15-run-settings-leave-rule.md).
  This slice's pushes rely on the rule and add no guard plumbing.
- A remove on listed rows, and a writer that drops one cached entry:
  none (R23).
- The catalog fetchers, detection and the launch refresh:
  [Slice 7.2](./02-provider-catalogs-cors.md).
- The `🪆` badge and its Matryoshka popover, the embedding input-window
  chip (R10), `Probe now` and the `Embedding batch limit` field:
  [Slice 7.12](./12-provider-embedding-embedder-block.md), on this
  slice's Embedding rows and row editor.
- The model settings form and its window line under max output (which
  emits C6's second row through this slice's builder), Profiles and the
  Profiles landings: [Slice 7.11](./11-profiles-model-settings-form.md).
- `Fix profile` (a missing provider's included, R8's amendment),
  `Assign profile` and `Fix story override` landings, and the model picker's fixes: its section
  refresh and that refresh's results, its `Wrench` glyph for structured
  output (canon's ⚙ is structured and 🔧 is tool
  calling, which this slice's badges follow), and keeping a model that
  resolves as embedding-only through C2's merge out of a generation
  slot's picker (R26):
  [Slice 7.14](./14-story-overrides-fix-actions.md).
- Story Settings · Memory's `Set window` on its headroom line, which
  doesn't exist yet: Milestone 7c (window-level headroom accounting).
- Wizard-assist's window failure: canon gives it no `Set window`.
- Embedding through a native provider type: parked (R9).
- Hidden models: not ported (R16 names what is).
- The profile error states and the story list's banner that a deleted
  provider surfaces: [Slice 7.11](./11-profiles-model-settings-form.md)
  and [Slice 7.13](./13-onboarding-banners.md).

## Acceptance criteria

**First task.**

- Implementation notes record the route, the Android dev client run on
  the slot AVD, the mounted row count with 340 models, and that a scroll
  to row 300 shows the row and opens the Sheet.

**Sections and rows.**

- `components/app-settings/model-sections.test.ts`, over the pure
  section builder:
  - on an OpenAI-compatible provider, a listed id with a detected
    `embedding: true` is in Embedding; with an override of `false` it is
    in Text; a custom id with an override of `true` is in Embedding;
  - on a native provider, an embedding-classified id is in neither
    section, and the Embedding section reports `none` and offers no
    `+ Add custom model id`;
  - an id both listed and custom yields one row;
  - a section of 10 lists every row with no `View all`; one of 11 lists
    its favourites and offers `View all 11 models`, favourites first in
    the full list; a favourite id that is neither listed nor custom
    yields no row;
  - search `QWEN` matches `qwen2.5:32b`; the `🧠` chip hides a model
    whose detected `true` has an override of `false`, and shows a custom
    id whose override is `true`;
  - a listed row carries no remove; a custom row carries one, a custom
    id the catalog also lists included (R23);
  - the head reads `not fetched` for a provider with custom ids only and
    for one whose cache holds only a probe's entry with no `cachedAt`,
    and the age once C10's predicate finds a fetched list;
  - the head's result mapper: ok shows no failure line; each failure
    kind shows its line; `{ ok: false, kind: 'superseded' }` shows no
    line, no toast and no count (C1).
- `components/app-settings/capability-badge.test.ts`, the click cycle as
  a table, one row per case, each asserting the write (set `true`, set
  `false`, delete):
  - two states, detected absent: no key → `true`; `true` → delete;
  - two states, detected `true`: no key → `false`; `false` → delete;
    `true` → `false`;
  - two states, detected `false`: no key → `true`; `true` → delete;
    `false` → `true`;
  - `toolCalling`, detected absent: no key → `true` → `false` → delete;
  - `toolCalling`, detected `true`: no key → `false`; `false` → delete;
    `true` → `false`;
  - `toolCalling`, detected `false`: no key → `true`; `true` → delete;
    `false` → `true`;
  - and the visual state per (detected, override) pair, the dashed
    unknown only on `toolCalling`.
- `components/app-settings/model-list.stories.tsx`, plays:
  - a Text row shows exactly three badges, `🧠`, `⚙` and `🔧`, by
    accessible name;
  - a badge press fires one write and ignores a second press until the
    write settles;
  - a 340-model `View all` on web mounts fewer than 60 rows;
  - at a 360 px viewport the longest fixture id truncates and the star,
    the badges, the chip and, on a custom row, `×` stay visible;
  - with a stubbed refresh, a head's refresh disables both heads while
    it runs; resolving `superseded` after the stored provider's endpoint
    changed leaves no failure line or toast and the heads reading
    `not fetched`; resolving a failure shows its kind with the list
    kept.

**The window chip and its editor.**

- `components/app-settings/window-chip.test.ts`: the labels in Scope
  (65,536 `64k`, 200,000 `200k`, 131,072 `128k`, 1,048,576 `1M`,
  1,000,000 `1M`, 900 `900`); the input accepts `32768` and refuses `''`,
  `0`, `-1`, `1.5`, `abc` and `2 ** 53`; the secondary action is
  `Reset to detected`, `Clear`, `Clear detected` or none for the four
  states.
- `components/app-settings/window-editor.stories.tsx`, plays: Save
  fires the window writer with the typed figure; each secondary action
  fires its writer; a rejecting writer keeps the editor open with the
  inline error; a phone-viewport story renders the Sheet.

**Custom ids and their remove.**

- `components/app-settings/model-sections.test.ts`, over the pure add
  and remove planners:
  - adding an id under Embedding plans one write, the id with
    `embedding: true`, whether detection says text or embedding;
  - adding under Text plans the id alone when it resolves to text; when
    detection says embedding, the override `false` and then the id, in
    that order; when only a leftover override `true` makes it resolve to
    embedding, the key's removal and then the id;
  - an empty or blank id, and an id already shown in that section, plan
    nothing;
  - removing a custom id plans the custom-id removal alone: no favourite
    or override write.
- `e2e/tests/provider-models.spec.ts` (below) asserts the writes in the
  DB.

**Landings.**

- `components/app-settings/settings-links.test.ts`: each builder
  round-trips a model id holding `/`, `:`, `?`, `&`, `#`, `%` and a space
  through the URL and the module's parameter reader unchanged.
- `rg -F -e "edit=window" -e "highlight=custom-id" app components lib --glob '!components/app-settings/settings-links.ts' --glob '!*.test.*' --glob '!*.stories.*'`
  returns nothing: no emitter writes either link by hand (C6).
- `components/app-settings/providers-landing.test.ts`: a listed Text id
  opens the editor; a custom Text id opens it; a favourite opens it
  without `View all`, a non-favourite in a section above 10 with it; an
  Embedding-classified id and an unknown id take the toast outcome; a
  missing provider takes the gone outcome; `edit=window` without
  `modelId`, and an unknown `highlight`, do nothing; `highlight=custom-id`
  on a missing provider takes the gone outcome.
- `components/app-settings/model-list.stories.tsx`, plays on the
  Providers panel given a landing: `edit=window` on a non-favourite in a
  section of 340 expands the card and Text models, opens `View all`,
  shows the row and opens its editor; `highlight=custom-id` expands Text
  models and marks `+ Add custom model id` as highlighted until the input
  takes focus; with the panel mounted and one model's editor open from a
  landing, a second `edit=window` landing for another model closes the
  first editor and opens the second's (C3's link while open).

**C9.**

- `lib/db/story-entries/entry-metadata.test.ts`: `systemFailure` with
  `modelRef` parses; a `window` mark with `modelRef` parses; a `window`
  mark with `fromOverride: true` and no `modelRef` still parses; an
  unknown key on the `cutOff` arm still fails.
- `components/reader/system-entry-actions.test.tsx`: the turn, pass and
  close builders write `modelRef` on `context-window` and on each
  `reply-cut-off` cause, and none on `provider`, `config-resolver` or
  `embedder`.
- `lib/pipeline/definitions/per-turn.test.ts`: a `window` cut written
  under a story override has `modelRef` and no `fromOverride`; a
  `max-output` cut under one keeps `fromOverride: true` and has no
  `modelRef`.

**`Set window`.**

- `components/reader/system-entry-actions.test.tsx`:
  - `Set window` on a turn's, a pass's and a close's `context-window`
    entry and on each one's `window` cut; `Fix profile` stays on a
    `max-output` cut. The tests named "offers Retry and no fix action on
    a close window entry" and "offers no fix action for a cut-off at the
    window" flip.
  - The target: an entry with `modelRef` pushes its encoded link; one
    without, whose slot resolves, pushes the slot's current model,
    following the story's override when the slot has one; one whose slot
    doesn't resolve pushes `/settings?tab=providers`. None of them
    passes through the story-leave guard.
- `components/reader/reader-surface.stories.tsx`, play: a `window`
  notice shows `Set window` and calls the entry-scoped handler with its
  entry id; a `max-output` notice still shows `Fix profile`.
- `components/reader/suggestion-strip.stories.tsx`, play: a window error
  shows `Retry` and `Set window` side by side; a config failure still
  shows its fix in place of `Retry`.
- `lib/boot/bootstrap.test.ts` (`ensureTruncationNotice`): the toast
  names the provider's display name; a blank or missing provider falls
  back to the model alone; with a handler registered the action calls it
  with the provider and model ids; with none the toast has no action.
  The test that pins `with no action` (`:582-589`) flips, and its
  comment goes.
- `e2e/tests/context-window.spec.ts`, extended:
  - the refusal test's entry shows `Set window`; it opens App Settings on
    the window editor for `seed/narrative` with no leave modal; a figure
    saved there is in `contextWindowOverrides` (DB); Back returns to the
    reader with the entry still shown;
  - the under-reported test's toast names `Local (seed)` and carries
    `Set window`, which opens the same editor.

**The E2E spec.** `e2e/tests/provider-models.spec.ts`, on the dataset
seed's OpenAI-compatible provider (`prov_local`):

- a `🔧` press on `seed/narrative` writes
  `capabilityOverrides['seed/narrative'].toolCalling` per the cycle;
- the star on `seed/narrative` removes it from `favoriteModelIds`, and a
  second press puts it back;
- the window editor's Save writes `contextWindowOverrides`, and its
  `Clear` deletes the key;
- a custom id added under Text is in `customModelIds`, and its `×`
  removes it;
- a custom id added under Embedding models is in `customModelIds` with
  `capabilityOverrides[<id>].embedding` `true`, and its row shows under
  Embedding models.

**Canon and comments.**

- The canon edits in Scope are in the PR; `pnpm lint:docs` passes.
- `rg -F "waits on App Settings' window editor" lib/boot` and
  `rg -F "None for context-window" components/reader` return nothing
  (today they hit `bootstrap.ts:48`, `bootstrap.test.ts:583` and
  `system-entry-actions.tsx:613`).

**Gates.** `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
`pnpm typecheck` and `tsc -p electron/tsconfig.json`, and
`pnpm vitest run --project unit` pass; the changed stories pass in the
browser project.

**With Milestone 7b** ([Milestone 7b →
C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)). If
[Slice
7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md) has
landed: `app/_layout.tsx` still mounts the main-log bridge and sets the
native body ceiling, and `per-turn.ts` still declares its anchor mode
beside this slice's cut-off mark.

**With Milestone 7c** ([Milestone 7c →
C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
If [Slice
7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
has landed: `entry-metadata.ts` keeps `blockCutOff` in `stateReport`
beside this slice's `modelRef` in the `cutOff` and `systemFailure`
arms; `per-turn.ts`'s narrative report keeps passing `blockCutOff: true`
on an in-block cut (`:466-475` today) beside this slice's `modelRef` on
a `window` mark in `cutOffMark`; and 7c.3's `blockCutOff` tests pass. If
[Slice
7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
has landed: `per-turn.ts` keeps `chapter-summary-regen` in its
`blockedBy` (`:612` today), and `per-turn.test.ts` its assertion of
that array.

## Tests

- **Vitest, unit project:** the pure functions behind the sections, the
  head's refresh-result mapper (C1's three results), the badge cycle and
  its states, the chip label and the editor's validation
  and actions, the custom-id add and remove planners, the link builders,
  the landing resolver; `failureMetaOf`, `cutOffMark`, the metadata
  schema and the `Set window` target; the toast's notice.
- **Storybook plays:** the model list (badges, writes in flight,
  virtualization on web, phone width, a head refresh's results with
  `superseded` among them, the landings, a second landing while
  mounted), the window editor (Popover and Sheet), the reader
  surface's notice and the suggestion strip's window error.
- **E2E (desktop):** `provider-models.spec.ts` for the writes, asserted
  in the DB first; `context-window.spec.ts` for `Set window` from the
  reader and the toast, across 7.15's leave rule (C4).
- **Manual, Android (slot AVD):** the first task; the window editor's
  Sheet; a refusal raised by setting a small window in the editor, then
  `Set window` from its entry through the reader document's bridge,
  raising the figure, Back, and `Retry`. Fold-only steps are optional and
  never block.

## Open questions

None open. The per-section refresh, moving a model into Text, the
probe-only row after its remove and the editor's anchor in a
virtualized list are settled under
[Implementation notes](#implementation-notes).

## Implementation notes

Shipped as one PR, about 75 non-docs files, under CodeRabbit's cap.

### First task

Route 1: a bounded-height list with its own scroll, nested in the
settings pane's `ScrollView`. On the slot AVD (`Aventuras_Slot_1`,
Android 16, dev client) with OpenRouter's public catalog of 469 models,
22 rows were mounted at rest, 44 after list swipes and 43 after a
programmatic scroll to row 300, which showed the row centred; the list
and the pane both scrolled by touch, and a Sheet opened from row 300.
RN logs its nested-VirtualizedList dev error once per launch, as
expected under route 1. Re-checked at the end of the slice with the
real section and editor: row 300's window chip opened the editor as a
bottom Sheet.

The planned native fallback for a far `scrollToIndex` (jump to the
estimated offset, retry five times) did not reach row 300: without
`getItemLayout`, FlatList caps its tail spacer at the highest measured
cell, so each retry renders about one more viewport. The developer
chose a uniform row height (below).

### Developer decisions

- **The native list scrolls by one measured row height (Q1).** The
  native model list gives FlatList `getItemLayout` with one uniform row
  height, measured from the first rendered row (the estimate until
  then), so `scrollToIndex` is exact and instant. Model rows stay
  single-line by design, 7.12's Embedding-row `🪆` badge and
  input-window chip included; [Slice
  7.12](./12-provider-embedding-embedder-block.md) says so. A scroll
  asked for before the first row has measured is held, by row key, and
  re-issued once it has. The list holds model rows alone, with no
  header or footer rows inside it: `getItemLayout` gives every item
  that one height.
- **One refresh per provider (D1).** One `/models` call returns both
  categories and C2 stores a whole fetch, so 7.4's
  `Models · <age> · ⟳` row stays the card's one refresh and the section
  heads show name and count. The Acceptance criterion "a head's refresh
  disables both heads" is 7.4's shared-row plays plus one play that a
  `superseded` refresh after an endpoint wipe leaves the sections
  reading the store. The two other head criteria, the head reading
  `not fetched` or the age and the head's result mapper, are 7.4's
  row as well: `provider-card.stories.tsx`'s
  `ProbedEntryReadsNotFetched` and its refresh-line plays
  (`RefreshFailureNamesItsKind`, `RefreshSupersededShowsNoLine`).
  Canon and the wireframe say so.
- **Moving a model into Text (D2).** Kept: a Text add of an id that
  resolves as embedding first writes the override that makes it
  resolve as text, then adds the id.
- **Removing a custom id drops its unlisted cached entry (D3).**
  `removeCustomModelId` also drops the id's `cachedModels` entry when
  it carries no `listed` flag, in the same statement; a listed entry
  stays, and so do its favourite and overrides. This replaces Scope's
  "writes nothing else" and Scope: out's "a writer that drops one
  cached entry: none". Residual, accepted: a dimension probe in flight
  when the remove lands appends the entry back.
- **How a consumed link reaches its panel (D4, a C11 deviation).**
  `useAppSettingsTabs` hands each applied link to the panels as
  `linkRequest: { seq, link }` in panel data; 7.11's `slot` /
  `profileId` landings read the same request with no further route
  edit.
- **The route reads its link keys decoded once (Q2).** expo-router
  stores route params decoded once and `useLocalSearchParams` decodes
  them again, so a model id holding `%` and two hex digits landed as a
  different id. The Settings route reads the link keys from React
  Navigation's `useRoute().params`; the builders stay plain
  `encodeURIComponent`. This is a second edit to the route beyond
  D4's, for that one purpose. External `aventuras://` links decode a
  third time, which is in the [triage inbox](../../../triage.md).
- **The cut-off notice's bridge shape (D5).** Canon's
  ([reader-document.md → Bridge contract](../../../../ui/patterns/reader-document.md#bridge-contract)),
  not this doc's: the
  document calls `onSetWindow(cutOff.modelRef)` and renders `Set
window` with its own `t()`; no label prop. The Acceptance criterion's
  "calls the entry-scoped handler with its entry id" became "with the
  entry's `modelRef`". On native an absent `modelRef` crosses expo-dom's
  bridge as `null`, which `setWindowHref` accepts.
- **A double press as the rows move (R12).** For the developer's
  200 ms after one of a section's own row writes (`×`, the star, a
  badge) changes its shown rows' ids or order, those controls in that
  section drop presses, so a double-click's second click can't act on
  the row that moved under it. A refresh or probe landing alone opens
  no window; the window chip and the add control stay out of it. The
  window covers a native double tap, which ignoring a web
  double-click's second click would not.
- **`Set window` over a busy story (Q3, Q58, Q61).** The developer
  had every path pinned with a run in flight. The truncation toast's
  `Set window` and a window cut-off notice's are pressed while a held
  run keeps the story busy, and neither asks to leave. The refusal
  entry's is disabled then: every run on a story holds the edit gate,
  which gates the entry's fix, so no busy press reaches a leave guard.
- **The closing Android pass (Q4).** The live refusal and the streamed
  reply after `Retry` were not run on the AVD: the seeded story's local
  embedder isn't installed there, and installing it needs the
  developer's licence acceptance. `Set window` on the seeded refusal
  opened the editor Sheet with no leave prompt, a raised figure saved
  and Back returned to the entry; the desktop E2E covers the full flow.

### Implementer choices

- **The pane scroll handle (I2).** `SettingsShell` provides
  `SettingsPaneScrollContext` (`scrollIntoView`) per pane; 7.11's
  scrolled-into-view landings can reuse it.
- **The chip label (I3).** Decimal first (a whole multiple of 1,000),
  then binary (a whole multiple of 1,024), else decimal. This corrects
  the chip sentence in Scope, which would label 128,000 (125 × 1,024)
  `125k` beside `Server reports 128,000`.
- **The editor in a virtualized list (I5).** It closes when the user
  scrolls its list (never on a programmatic scroll) and when the shown
  rows' ids or order change.
- **`View all` replaces the inline favourites while open.** The full
  list leads with the favourites, so no model renders twice; canon's
  `Provider list` and the wireframe say so.
- **A landing closes every open editor,** the user's own included, and
  on phone opens the next Sheet only after the first one's exit.
- **The window editor holds open while a write runs.** `RowEditor`
  takes `holdOpen`, which makes the Sheet and the Popover refuse an
  outside dismissal; a write that fails after the editor closed anyway
  toasts. 7.12's editors mount in `RowEditor` and can reuse it.
- **The row's `×` keeps its hit slop off the window chip.** NativeWind's
  rem is 14 px on native, so the `×` sits `ml-2` past `gap-2`, clear of
  the chip's slop.
