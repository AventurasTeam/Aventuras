# Slice 7.4 — App Settings shell, save session and provider cards

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** [Slice 7.2](./02-provider-catalogs-cors.md)
  (`testProvider`, `BUILT_PROVIDER_TYPES`, the catalog fetch and
  `refreshProviderCatalog`,
  [C1](../milestone.md#c1--the-wire-table-model-lists-and-test)) and
  [Slice 7.3](./03-settings-write-layer.md) (`commitAppSettingsOps` and
  its operations, the set-and-remove patch writers, add provider,
  `Clear model cache` and the guarded catalog-store writer,
  [C2](../milestone.md#c2--settings-writes)).
- **Blocks:** [Slice 7.7](./07-model-lists-capability-editors.md) and
  [Slice 7.11](./11-profiles-model-settings-form.md); the landing of
  [Slice 7.6](./06-provider-adapters.md), [Slice 7.9](./09-appearance.md)
  and [Slice 7.10](./10-language-data-about-diagnostics.md);
  [Slice 7.12](./12-provider-embedding-embedder-block.md) through 7.7,
  and [Slice 7.13](./13-onboarding-banners.md) and
  [Slice 7.14](./14-story-overrides-fix-actions.md) through those.
  Milestone 7c consumes C3; its Slice 7c.1, after 7.14, moves Story
  Settings to per-tab saves on what this slice leaves (criteria 25 to
  27).
- **Shares a file with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  `app/story-settings/[storyId].tsx` with
  [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md):
  this slice edits the route's shell import and props, and 7c.3 its
  Memory branch, where it passes `recordSlot` and `statusSlot` to the
  knobs panel. The second to land keeps the other's lines (criterion
  28).
- **Pairs with:** [Slice 7.15](./15-run-settings-leave-rule.md), no
  edge: both edit the reader's fix actions, 7.4 their target and 7.15
  their guard; the second to land rebases
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Contracts:** provides
  [C3](../milestone.md#c3--the-app-settings-shell-and-its-save-session)
  and [C6](../milestone.md#c6--settings-deep-links)'s first row; consumes
  C1 and C2; follows [C11](../milestone.md#c11--shared-files) and
  [C12](../milestone.md#c12--canon-and-flips).
- **Gated by C12:** R4 (the session), R12 (the rail) and R20 (the
  default on first add) govern this slice, and C12 lists none of it as
  startable before the canon batch. It also waits for 7.2 and 7.3 to
  land.
- **Size:** 16-18 tasks after the split that made Slice 7.15: the shell
  6, the session 4, the cards 5, the interim picker and its links 1, the
  E2E spec 1.

## Goal

App Settings becomes a guarded edit surface on the canon rail, proven by
managing providers. This slice delivers the tab registry and the shell
every later tab mounts in, shared with Story Settings; one save session
per form tab committing C2's operations; the provider cards (add, key,
`Test`, endpoint, custom headers, the `⋯` menu, refresh); and the
interim model picker moved to Profiles, with the links that reached it.
Opening App Settings over a running story without leaving it is
[Slice 7.15](./15-run-settings-leave-rule.md)'s.

## Background

App Settings today is a route with an inline tab switch that renders only
the active panel and opens on Diagnostics on desktop
(`app/settings/index.tsx:64,141-171`), reads its `tab` parameter once
(`:55-57`), and has no save session; its Providers tab is an interim
form bound to the first provider
(`components/compounds/provider-setup-form.tsx:15,20`). Story Settings
owns the only surface-wide session
(`components/story-settings/save-session.tsx`) and a shell that is
generic but for its name (`components/shells/story-settings-shell.tsx`).
R4 gives App Settings one session per tab, and R12 sets its rail. Canon
predates R4, R12 and R20; where the two disagree, the ruling stands.

## Required reading

- [milestone.md → C3](../milestone.md#c3--the-app-settings-shell-and-its-save-session),
  [C6](../milestone.md#c6--settings-deep-links),
  [C2](../milestone.md#c2--settings-writes) (the operations, the save
  outcomes, the immediate writers, the narrow provider patch, the
  stale-reference refusal, the guarded writers' result),
  [C1](../milestone.md#c1--the-wire-table-model-lists-and-test)
  (`testProvider`, `BUILT_PROVIDER_TYPES`, `refreshProviderCatalog`),
  [C10](../milestone.md#c10--provider-defaults) (what counts as a
  fetched list), [C11](../milestone.md#c11--shared-files) and
  [C12](../milestone.md#c12--canon-and-flips)
- [milestone.md → Dependency graph](../milestone.md#dependency-graph)
  (the 7.4 ┄ 7.15 pair)
- [milestone.md → Open questions](../milestone.md#open-questions): R4,
  R12, R13 and R20, and the "Unaudited" item, which names C3's shared
  shell, its link-while-open rule and the retargeted fix links
- [app-settings.md → Layout](../../../../ui/screens/app-settings/app-settings.md#layout),
  [Section split](../../../../ui/screens/app-settings/app-settings.md#section-split),
  [Save session](../../../../ui/screens/app-settings/app-settings.md#save-session)
  (R4 replaces its one surface-wide session),
  [GENERATION · Providers](../../../../ui/screens/app-settings/app-settings.md#generation--providers),
  [Provider list](../../../../ui/screens/app-settings/app-settings.md#provider-list),
  [OpenAI-compatible — variations](../../../../ui/screens/app-settings/app-settings.md#openai-compatible--variations),
  [Model fetching strategy](../../../../ui/screens/app-settings/app-settings.md#model-fetching-strategy),
  [Provider menu (⋯)](../../../../ui/screens/app-settings/app-settings.md#provider-menu-),
  [Default provider](../../../../ui/screens/app-settings/app-settings.md#default-provider),
  [Top-bar](../../../../ui/screens/app-settings/app-settings.md#top-bar)
  and [Mobile expression](../../../../ui/screens/app-settings/app-settings.md#mobile-expression)
- [save-sessions.md → Session semantics](../../../../ui/patterns/save-sessions.md#session-semantics),
  [Visual](../../../../ui/patterns/save-sessions.md#visual),
  [Invalid draft](../../../../ui/patterns/save-sessions.md#invalid-draft),
  [Navigate-away guard](../../../../ui/patterns/save-sessions.md#navigate-away-guard--global-intercept)
  and [Where applied](../../../../ui/patterns/save-sessions.md#where-applied)
  (R4's per-tab variant)
- [story-settings.md → Mobile expression](../../../../ui/screens/story-settings/story-settings.md#mobile-expression)
  (the phone rows App Settings copies)
- [collapse.md → Two-pane navigation surfaces](../../../../ui/foundations/mobile/collapse.md#two-pane-navigation-surfaces-world-plot-settings),
  [touch.md → Save bar on phone](../../../../ui/foundations/mobile/touch.md#save-bar-on-phone)
  and [Touch-target floor on phone](../../../../ui/foundations/mobile/touch.md#touch-target-floor-on-phone)
- [principles.md → Settings icon scope](../../../../ui/principles.md#settings-icon-scope)
  and [Stack-aware Return](../../../../ui/principles.md#stack-aware-return)
- [architecture.md → Settings: strict types, defaults at load](../../../../architecture.md#settings-strict-types-defaults-at-load)
  (the recovery screen)
- [data-model.md → App settings storage](../../../../data-model.md#app-settings-storage)
- [testing.md → Fixture + seed contract](../../../../testing.md#fixture--seed-contract)
  and [Selector strategy](../../../../testing.md#selector-strategy)
- [code-conventions.md → Forms](../../../../code-conventions.md#forms)
  and [i18n discipline](../../../../code-conventions.md#i18n-discipline)
- [A portaled overlay keeps rendering over the screen you pushed → How to apply](../../../lessons-learned/portaled-overlay-outlives-screen-focus.md#how-to-apply)
  (App Settings sits over a reader)
- [Input adornment DOM identity](../../../lessons-learned/input-adornment-dom-identity.md#input-adornment-dom-identity--always-render-toggle-visibility)
  (the key field's `Edit` and `Test`)

## Scope: in

### First task

The per-tab session committing provider field edits through
`commitAppSettingsOps`, end to end on one field: a provider card's key,
edited, saved through the session, lands in SQLite, the store
rehydrates, the bar clears, and `Discard` restores the stored value. It
settles the session question below before the rest of the slice builds
on it.

### The save session (C3)

- **One session per form tab (R4).** The form tabs are Providers and
  Profiles. One tab can be dirty at a time. Switching tabs, leaving the
  surface, or a link that lands on another tab while the current one is
  dirty raises the navigate-away guard (Save / Discard / Cancel); Cancel
  keeps the tab and drops the switch or the link. Instant tabs never
  register a section.
- **The API mirrors Story Settings'.** A section registers its id, its
  tab, its dirty field labels, an invalid reason and a reset, as
  `useStorySettingsSection` does
  (`components/story-settings/save-session.tsx:576-623`), and returns
  C2's operations where Story Settings' returns a story patch (`:36-40`).
  The session commits the active tab's dirty sections as one
  `commitAppSettingsOps(ops, ctx)` call, in rail order. A dev check
  refuses two sections that set the same key on one element, as
  `reportKeyCollision` does (`:114-134`). No operation adds or removes an
  array element (R4).
- **Generalize, or a second session.** Decided by the first task and
  recorded in Implementation notes; see [Open questions](#open-questions)
  for the default. Either way the navigate-away guard, the window-close
  guard and the save outcomes behave as Story Settings' do.
- **Save outcomes.** `noop`, `busy`, `invalid`, `committed` (with
  `stillDirty` and `storeStale`) and `rejected`, as
  `save-session.tsx:47-55`. C2's typed "committed, store stale" error
  (`AppSettingsStaleStoreError` in 7.3's doc) is `committed` with
  `storeStale`, never a failed save. C2's stale-reference error
  (`AppSettingsStaleReferenceError`, below) is `invalid`. A saved toast,
  a stale toast and a failed toast, each logged. The immediate writes
  share the stale toast (below).
- **A draft that names something gone is invalid.** A dirty draft for a
  provider no longer stored keeps the tab dirty with an invalid reason
  naming it: Save and `Cmd/Ctrl-S` refuse, Discard clears it. It never
  commits and never drops out silently. 7.4 has no delete (7.14 adds
  it), so the test removes the provider from the store under the draft;
  7.11 uses the same path for profiles and assignments.
- **The same refusal, found at commit.** `commitAppSettingsOps` throws
  `AppSettingsStaleReferenceError`, naming the missing ids, when a
  delete lands between the store read the check used and the commit,
  and C2's JS step throws the same error when the store doesn't hold an
  element. Either way nothing is written, and 7.3 reloads the store
  before it throws (C2). The session reports `invalid`, not `rejected`:
  it is the condition the check above catches, found late, and the
  batch rolled back whole, so nothing is on disk. So it behaves as that
  check's refusal does: the tab stays dirty, no failed toast, a waiting
  leave stays queued with Discard and Cancel open, and the block is
  logged as a warning, as Story Settings logs a blocked save
  (`save-session.tsx:281-287`). The reason the bar shows is the
  section's own, which it publishes from the reloaded store; the session
  adds no second wording for it. From then on the check above refuses a
  Save before any SQL runs. Any other throw stays `rejected`.
- **Discard by provider (C3).** The session exposes a discard of one
  provider's sections by its id, callable from outside the tab's own
  Discard, and every section on a card registers with its provider's
  id. Slice 7.14's provider deletion calls it for the card it removes,
  so a deleted card's draft doesn't hold the tab's Save hostage; Slice
  7.12's batch-limit section registers the same way. Criterion 5 holds
  it.
- **More than one section per card.** A card's fields are one section;
  7.12 adds the embedding batch limit as its own field on the same card
  (C3). Disjoint keys on one provider are two operations in one commit.
- **Guards.** Tab switch; `←` Return; Android back, intercepted on every
  tier as Story Settings does (`app/story-settings/[storyId].tsx:227-229`);
  the mouse's Back; the Actions menu's jumps through `beforeNavigate`;
  window close and reload through `useUnsavedChangesGuard`, which joins a
  dirty Story Settings pushed under it rather than replacing it
  (`hooks/use-unsaved-changes-guard.ts:34-38`). App Settings registers
  its leave guard with `useOverlaySurface` as Story Settings does
  (`[storyId].tsx:155`): once 7.15 lets a run continue under App
  Settings, a run can end, and the chapter overlays show, while App
  Settings is focused.
- **The bar.** Story Settings' `SaveBar` and `UnsavedChangesDialog`, with
  `Cmd/Ctrl-S`. On desktop and tablet it sits in the detail pane below
  the panel's scroller. On phone it sits on the tab's own pushed screen
  (R4) and rides above the keyboard; collapsing a dirty tab back to the
  list raises the guard, so the bar is never shown over the list.
  Story Settings' bar stays below both panes on phone until Milestone
  7c ([The shell](#the-shell-c3-c6), below).
- **A tab shown by default is selected once it is dirty.** On desktop
  and tablet the default tab shows with none selected. When a session
  turns dirty on a tab shown that way, that tab is selected, so a window
  narrowed past the phone breakpoint, or a folded device, shows the tab
  with its bar rather than the tab list over a dirty tab with no bar,
  which the rule above forbids. This is the rule Milestone 7c's
  [Slice 7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md)
  builds for Story Settings; if this slice generalizes the session, it
  lives in the shared code.
- **The carried phone save-bar lift.** Not needed (C3). With the shell
  shared rather than copied, no second copy of Story Settings' lift
  exists, and under R4 the bar never has to survive the list state.
  Recorded in Implementation notes; the carried roadmap item closes with
  this slice.

### The shell (C3, C6)

- **One shell for both settings surfaces.** `StorySettingsShell` is
  generic over its tab ids and panel data and keeps every panel mounted
  (`components/shells/story-settings-shell.tsx:19-44,100-116`). Rename it
  to a shared settings shell (`git mv`, inbound references in the same
  commit) and mount App Settings in it; no copy. Its testID and rail
  width constant go generic.
- **Story Settings keeps its phone bar below both panes**, until
  Milestone 7c's
  [Slice 7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md).
  Story Settings' session spans every tab until then, and its collapse
  to the tab list stays unguarded, so a dirty session must stay
  saveable from the list: the shell renders the bar below both panes on
  phone today (`components/shells/story-settings-shell.tsx:114,128`).
  The shared shell keeps that placement behind a switch only Story
  Settings selects, a prop whose name is the plan's (for example
  `barBelowPanes`), and App Settings, which doesn't select it, gets the
  bar on the tab's pane. 7c.1 stops selecting the switch and removes it
  with its branch.
- **The rail (R12).** Three groups: Providers, Profiles, Embedding
  models; Memory; Appearance, Language, Data, About, Diagnostics. Nine
  tabs. `translation` leaves the id list; `composer` stays in it and out
  of the rail until Milestone 7c mounts it. No global error banner (R13).
- **The tab registry.** The inline switch
  (`app/settings/index.tsx:146-168`) becomes a registry module, for
  example `components/app-settings/tabs.ts`: one entry per tab with its
  id, its rail group, `form` or `instant`, its panel, and an optional
  secondary line for its phone row (C3). Adding an id there registers it
  for the rail, the deep-link accept list and the label lookup, as
  `components/story-settings/tabs.ts:1-18` does for Story Settings.
  Every existing tab body moves into a panel module the registry names,
  the Diagnostics panel's store reads, setters and dev-routes button
  included (`app/settings/index.tsx:59-60,147-160`).
- **7.4 registers all nine tabs (C3)**, each with a panel, a placeholder
  where a later slice builds the body. Each later slice replaces its
  tab's panel (7.9 Appearance's; 7.10 Language's, Data's, About's and
  Diagnostics'; 7.11 Profiles') or edits a panel's content (7.5, 7.7,
  7.8, 7.12), and none edits the route (C11).
- **Panels in 7.4.** Providers: the cards below. Profiles: the interim
  picker below. Embedding models: `EmbeddingModelsPanel`. Memory:
  `EmbedderDefaultCard`, its `Manage` switching to Embedding models.
  Diagnostics: today's panel and dev-routes button. Appearance, Language,
  Data and About: today's "coming soon" placeholder.
- **Panels stay mounted**, as the shared shell already does: a Cancel in
  the guard keeps the tab with its draft, and Memory's and Embedding
  models' own state survives a tab switch.
- **Default tab.** `providers` on desktop and tablet; phone opens on the
  tab list. A bare `/settings` does the same.
- **Deep links.** The shell reads `tab` and `add` whenever the route's
  parameters change, as Story Settings' `syncTabParam` follows `?tab=`
  (`components/story-settings/tabs.ts:39-50`), applies them once, and
  clears the consumed ones so a re-render, a back navigation or a remount
  doesn't reapply them. `add=1` with `tab=providers` opens the
  `+ Add provider` picker (C6's first row). An unknown tab value or
  parameter is ignored without an error. Links that work today keep
  working: `tab=memory`, `tab=embedding-models` and `tab=providers`
  (`components/wizard/embedder-gate-blocked.tsx:22-24`, `app/index.tsx:281`).
  This slice creates `components/app-settings/settings-links.ts` (C6):
  the parameter reader, the builder for the first row's `add=1` link,
  and a builder for a bare tab link, typed to the registry's ids, which
  the retargeted `tab=profiles` pushes below use. Later rows of C6 add
  their parameters and builders there, and an emitter imports a builder
  rather than writing a link by hand.
- **A link arriving while App Settings is open (C3).** Today the route
  reads `tab` once (`app/settings/index.tsx:55-57`), and
  `useSurfaceNavigate` reuses a screen already in the stack and only sets
  the link's parameters on it (`hooks/use-surface-navigate.ts:62-67`).
  The shell reacts to every parameter change, not only the first: when
  the link lands on another tab while the current one is dirty it runs
  the tab-switch guard, and then consumes the parameters whatever the
  answer, so Cancel drops the link for good and doesn't raise the guard
  again on the next render. Clearing consumed parameters is also what
  lets the same link arriving twice apply twice. 7.7's `Set window`
  landing relies on this.
- **Phone rows.** On phone the rail's rows ride the 44 px floor, with a
  sentence-case 16 px label, a chevron-right at the row's end, no
  selected bar, and sentence-case caption group separators, per
  story-settings.md's mobile expression. They live in the shared shell,
  so Story Settings' phone rows get them too, which its canon already
  asks for. A row whose registry entry carries a secondary line shows it
  under the label. Appearance's entry carries the name of the theme in
  effect, as canon draws it (`Appearance → <theme name>`): the theme
  `useTheme()` resolves, so the default stored `themeId: 'system'`
  (`lib/db/app-settings/app-settings-defaults.ts:27`) shows the theme
  the OS scheme picked, never "system". It reads the theme's `name`;
  7.9 later routes it through its display-name helper. No other entry
  carries one in this slice.
- **The recovery screen's Reset.** Its button is a bare `void onReset()`
  (`components/shells/settings-recovery-screen.tsx:43`) and
  `resetSettings` doesn't catch (`lib/boot/use-bootstrap.ts:33-36`).
  Pending: the button disables and shows progress while the reset runs.
  Error: a reset that throws, or one that leaves the settings still
  unreadable, shows an error line and re-enables the button. The throw
  is logged.

### Provider cards

- **The list.** One collapsible card per stored provider, in stored
  order. The header carries the display name, a type badge and
  `⭐ default` on the default provider. With no provider, an empty state
  pointing at `+ Add provider`.
- **A card's draft survives collapsing it.** The draft lives at the card,
  above its collapsible body and its two disclosures, since a collapsed
  accordion body unmounts.
- **`+ Add provider ▾`** lists `BUILT_PROVIDER_TYPES` (C1) and nothing
  else, so 7.6's widening to seven reaches it with no edit here. Adding
  is immediate (R4): a native type is created at once; OpenAI-compatible
  first asks for its endpoint in a small dialog (required, an
  `http://` or `https://` URL), then is created. Both go through C2's add
  writer, which makes the first provider added the default when none is
  set (R20). The new card opens expanded. Nothing joins the session.
- **Default display names.** The type's name, then `(2)`, `(3)` and on,
  skipping names in use (app-settings.md → Provider list). A pure
  function in `lib/`, unit-tested.
- **Session fields (C3).**
  - Display name; a blank one is invalid.
  - API key, masked with its last characters showing, with `Edit` and
    `Remove`. `Remove` empties the key in the draft. An empty key saves
    on every type, as the schema's plain-string `apiKey` allows; a native
    provider without one fails `Test` with `auth`.
  - `Test` runs `testProvider` (C1) on the stored provider overlaid with
    the draft's key, endpoint and custom headers, and shows a result line
    for `ok` and for each failure kind (`auth`, `network`, `timeout`,
    `empty`, `http`). It aborts when the card unmounts.
  - Endpoint: inline and required for OpenAI-compatible, a collapsed
    `Endpoint override` on every native type, NVIDIA NIM included.
    Clearing a native override removes the `endpoint` field (C2's remove
    half); a value must be an `http://` or `https://` URL.
  - Custom headers: a collapsed disclosure holding a JSON object of
    header names to string values, as the wireframe draws it
    (`app-settings.html:551-554`). Invalid JSON, a non-string value, a
    blank name, a name that isn't an HTTP token, a name a browser
    request drops (`Cookie`, `User-Agent`, `Proxy-…`; Slice 7.3's R2:
    a), or two names equal but for case are invalid (C2's
    `customHeaders` shape). Saved whole (C2).
  - The draft maps to one provider patch, within C2's narrow patch:
    changed keys set, cleared optional keys removed, unchanged keys
    absent. A pure function, unit-tested.
- **The `⋯` menu.** `Rename` expands the card and focuses the display
  name, which is a session field. `Set as default` writes at once through
  `setDefaultProvider` and is absent on the default. `Clear model cache`
  writes at once through C2's writer, with no confirm. `Remove` is
  7.14's, added to this menu.
- **Refresh (C3).** The card's models head row shows how many models are
  cached and when the list was last fetched (`cachedAt`); with no
  fetched list by C10's predicate (7.3's export: `cachedAt` set and at
  least one cached entry flagged `listed`, so custom ids alone or a
  probe's entry don't count) it says the
  list hasn't been fetched. Beside it sits a refresh control
  that runs `refreshProviderCatalog` (C1), which fetches with the stored
  provider and stores through C2's guarded catalog-store writer. It is
  disabled, with a reason, while the card's key, endpoint or custom
  headers are dirty, and while a refresh runs. It has three results
  (C1): ok with a count, which updates the head row; a failure with its
  kind, which shows a line on the card naming the kind and keeps the
  stored list; and `{ ok: false, kind: 'superseded' }`, when the
  provider was deleted or its endpoint changed while the fetch ran.
  `superseded` wrote nothing and is not a failure: the card shows no
  error line and no toast for it, since it already shows the newer
  state, and the control simply re-enables. 7.7 builds the model lists
  under this row and moves the control onto its section heads.
- **Immediate writes** (add, `Set as default`, `Clear model cache`,
  refresh) go through one helper that toasts the outcome and logs it. A
  writer's `AppSettingsStaleStoreError` means the write landed and only
  the re-read failed (C2), so it shows the session's stale toast ("saved,
  but the app's copy is stale"), never a failure: a user told an add
  failed adds again and gets two providers. Any other throw shows the
  failure toast. A `superseded` refresh is not a failure. They never
  touch a dirty draft.

### The interim picker (C3)

- `components/compounds/provider-setup-form.tsx` is cut to its assignment
  half: a `ProviderModelPicker` over every stored provider's cached and
  custom ids, de-duplicated, a custom id added through C2's SQL-side
  writer (`addCustomModelId` in 7.3's doc), and `quickWireModel` on
  confirm. Its display name, endpoint, key and `Fetch models` controls
  go, since the cards replace them. It keeps its file and export names,
  so 7.11 removes it where C12 and its own doc look for it, and it mounts
  on the Profiles tab.
- **The picker stops writing the default provider (C3).**
  `quickWireModel` drops its `defaultProviderId` write
  (`lib/actions/settings/providers.ts:156`), which would silently
  override `Set as default` once several providers exist. R20's add rule
  and `Set as default` own the default. Its test
  (`lib/actions/settings/providers.test.ts:46-51`) stops expecting the
  write and proves its absence instead, since after 7.3 the first
  provider added is the default anyway.
- **Links that reached the interim form follow it (C3).** The reader's
  config fixes (`Assign profile`, `Fix profile`, the code's
  `Fix default` (relabelled `Fix profile` by R8's amendment), and
  7.3's `no-model-selected`) push `/settings?tab=profiles` instead of
  `tab=providers` (`components/reader/system-entry-actions.tsx:132`),
  and the wizard's `Set up in Settings` pushes `/settings?tab=profiles`
  instead of a bare `/settings` (`app/wizard.tsx:397-402`). Both build
  it with `settings-links.ts`' tab builder, not by hand (C6). Without
  this they land on cards with no assignment control. 7.15 takes the
  story-leave guard off the same pushes (`system-entry-actions.tsx:533,592`);
  whichever of the two lands second rebases onto the other's change and
  keeps both. 7.14 later adds `slot` to the reader's links and gives the
  wizard's link `slot=wizard-assist` or `add=1` (C6).

### Flips (C12)

- `setDefaultProvider` gains its caller (`Set as default`).
- `components/reader/system-entry-actions.test.tsx`: each expectation of
  `/settings?tab=providers` (`:1239,1274,1339,1534,1627,1877`) becomes
  `/settings?tab=profiles`.
- `lib/actions/settings/providers.test.ts`: `quickWireModel` no longer
  sets the default.
- `components/compounds/provider-setup-form.stories.tsx`: the cut form.

### Stories and inventory

- Stories, at desktop, `tablet` and `phone390`: a native card and an
  OpenAI-compatible card, collapsed and expanded; a dirty card; each
  `Test` result; refresh disabled while the key, the endpoint or the
  custom headers are dirty; a refresh failure, and a `superseded`
  refresh showing no error line; a card's draft kept across collapse and
  re-expand;
  each invalid draft's reason; the add picker and the endpoint dialog;
  the shared shell's phone rows at 44 px or more, Appearance's with its
  secondary line under a named theme, so the story doesn't hang on the
  OS scheme; the recovery screen pending and failed. Story Settings'
  shell story reads its groups from `STORY_SETTINGS_TAB_GROUPS`, not a
  list of its own, so Milestone 7c's Slice 7c.1 changes the rail with
  no edit there.
- `docs/ui/component-inventory.md`: shipped rows for the provider card
  and the add step, and for the shared settings shell.

### Canon edits its PR makes

- `collapse.md → Two-pane navigation surfaces` and
  `touch.md → Save bar on phone`: App Settings' per-tab session guards
  the collapse back to the list; the bar riding below the list stays
  Story Settings'. R4's canon list names both; if the canon batch makes
  these edits, this item is done. After Milestone 7c's Slice 7c.1,
  Milestone 7c's R1 changes that too: Story Settings' bar sits on the
  tab's pane and its collapse is guarded.
- `app-settings.md → Mobile expression`: its tab list follows R12, if
  the canon batch's Layout and Section split edits left it.
- `app-settings.md`'s opening list: App Settings contributes nothing to
  the Actions menu's contextual zone (actions-menu.md has it empty for
  v1); the hub entry sits in `APP`, beside the `Open App Settings` entry
  7.15 adds.
- `app-settings.md → Screen-specific open questions`: the "Custom
  OpenAI-compatible endpoint UX" question goes; the endpoint is inline
  per Provider list.
- Comments that this slice makes wrong: `quickWireModel`'s note that
  the interim form owns one provider and sets the default
  (`lib/actions/settings/providers.ts:129-132`), and the route's
  comments that move with the tab bodies.
- `roadmap.md`: the carried "App Settings' phone save bar should come
  from `MasterDetailLayout`" item goes, if the promotion left it there.

### Device check

On the slot AVD, never blocking: the tab list's rows, Appearance's
secondary line, a tab's pushed screen with its bar above the keyboard,
and Android back from a dirty tab raising the guard.

## Scope: out

- A run's settings snapshot, the leave rule (the pop check's
  step-past set, the hub entry, the story-leave guard taken off the reader's fix pushes),
  `Open App Settings` in the Actions menu, the decision that a run's
  embeds stay on live settings, the E2E opening App Settings over a
  running turn and the `periodic-classifier-gated.spec.ts` flip
  ([Slice 7.15](./15-run-settings-leave-rule.md), C4).
- Model lists, badges, the window chip and popover, favourites, custom
  ids on the card, the per-row remove on custom ids (R23), `Set window`
  and `highlight=custom-id`
  ([Slice 7.7](./07-model-lists-capability-editors.md)).
- Provider `Remove` in the `⋯` menu, `inspectProviderDeletion`,
  `deleteProvider`, the blocker and impact dialogs, a deleted provider's
  unsaved edits leaving the Providers session, and the deletion half of
  the Definition of done's E2E
  ([Slice 7.14](./14-story-overrides-fix-actions.md)).
- Profiles' cards, Assignments, the model settings form, the `slot` and
  `profileId` landings, and removing the interim picker,
  `quickWireModel` and `setAssignments`
  ([Slice 7.11](./11-profiles-model-settings-form.md)).
- The fixes landing on the failing slot or profile, a missing
  provider's fix pushing the failing slot, the wizard's `slot=wizard-assist` and
  `add=1` links, the model picker's fixes, and keeping embedding-only
  models out of generation pickers (R26), which the interim picker
  doesn't do ([Slice 7.14](./14-story-overrides-fix-actions.md)).
- The Appearance, Language, Data and About bodies, how a theme's name is
  read once themes gain `nameKey` and `System`, the Language row's
  secondary line (`Language → <code>`), `useDiagnosticsGate` and the
  Diagnostics tab's rebuild ([Slice 7.9](./09-appearance.md),
  [Slice 7.10](./10-language-data-about-diagnostics.md)).
- The embedding batch limit field and the default-embedder card's
  rework ([Slice 7.12](./12-provider-embedding-embedder-block.md)).
- The Embedding models rows losing `Set as default` (R24), the
  ready-only filters, and refusing to remove a local embedder in use,
  which 7.15's leave rule makes reachable (R21)
  ([Slice 7.5](./05-local-embedder-health.md)).
- `testProvider`, the fetchers, `refreshProviderCatalog`, the launch
  refresh and widening `BUILT_PROVIDER_TYPES`
  ([Slice 7.2](./02-provider-catalogs-cors.md),
  [Slice 7.6](./06-provider-adapters.md)); sending custom headers on any
  call (7.2, 7.6, 7.12).
- The writers, the endpoint wipe and its normalization, the
  stale-reference refusal, the first provider made default, and the
  redaction set's growth and header values
  ([Slice 7.3](./03-settings-write-layer.md)). 7.4 calls them.
- Onboarding, its emitting of the `add=1` link, and the story list's
  banner ([Slice 7.13](./13-onboarding-banners.md)).
- Story Defaults in Memory, the Composer tab, and Story Settings' own
  save scope (Milestone 7c). Story Settings keeps its surface-wide
  session until Milestone 7c's Slice 7c.1 (its R1), and its run gate.
- The Diagnostics Hub's content and its own Actions menu (Milestone 7b).
- A global error banner on App Settings (R13).
- An automatic refresh after a saved endpoint change: canon names the
  launch refresh and the manual one.

## Acceptance criteria

Session:

1. A provider key edited through the session commits one
   `commitAppSettingsOps` call that lands in SQLite and rehydrates the
   store; `Discard` restores the stored value; neither touches another
   provider (a vitest against `createTestDb`, for example
   `components/app-settings/save-session.test.tsx`).
2. Switching tabs, `←`, Android back and an Actions-menu jump while dirty
   each queue behind the guard; Save proceeds after a clean commit,
   Discard after reset, Cancel drops the intent (same file).
3. Each save outcome: `noop` with nothing dirty, `busy` during a commit,
   `invalid` with a reason, `committed` with `storeStale` on C2's typed
   error and a toast saying the save landed, `rejected` on any other
   throw with the failed toast (same file).
4. With a provider's draft dirty, removing that provider from the store
   leaves the tab dirty and invalid with a reason naming it; Save
   refuses; Discard clears it. With the provider's row removed in SQL
   after the store was read and the store left holding it, Save gets
   `AppSettingsStaleReferenceError` from the real commit and reports
   `invalid`: no failed toast, the row set unchanged, the tab still
   dirty, the bar showing the section's own reason (the one the first
   path shows, read from the reloaded store), and a leave queued behind
   the Save still waiting, then proceeding on Discard. A second Save is
   then refused by the session's check with no `commitAppSettingsOps`
   call, so no SQL runs. Mapping the error to `rejected` turns the test
   red, shown by a mutation check recorded in the PR (same file).
5. Discard by provider id: with two cards dirty, one of them holding
   two sections keyed to its provider (standing in for 7.12's batch
   limit), discarding that provider's id resets both its sections and
   leaves the other card dirty; when the discarded card was the only
   invalid one, Save then commits the other card's draft; discarding an
   id with no sections changes nothing (same file).
6. Two sections setting the same key on one provider throw in dev; two
   with disjoint keys commit as two operations (same file).
7. If the session is generalized,
   `components/story-settings/save-session.test.tsx` and
   `save-session-state.test.ts` pass with only import edits.
8. The App Settings route registers its session's leave request with
   `useOverlaySurface` and passes it to the Actions menu as
   `beforeNavigate` (review check against the diff).

Shell:

9. The registry yields nine rail tabs in R12's three groups and order,
   each with a panel, no `translation`, `composer` among the ids and
   outside the rail, ids unique; Providers and Profiles are form tabs
   and the rest instant; Memory's panel is `EmbedderDefaultCard`,
   Embedding models' `EmbeddingModelsPanel`; in this slice Appearance's
   entry alone carries a secondary line; `providers` is the desktop
   default (a vitest beside the registry, for example
   `components/app-settings/tabs.test.ts`).
10. `components/app-settings/settings-links.ts` exists with the
    parameter reader, the `add=1` builder and the tab builder. The
    reader applies `tab` and `add=1` once, ignores an unknown tab and an
    unknown parameter without throwing, and lands `memory`,
    `embedding-models` and `providers`; the `add=1` builder yields
    `/settings?tab=providers&add=1` and the tab builder
    `/settings?tab=profiles`, which the reader reads back to the same
    tab (`components/app-settings/settings-links.test.ts`).
11. With the screen mounted and Providers dirty, a `tab=profiles`
    parameter arriving raises the guard; Cancel keeps Providers with its
    draft and the parameter is consumed, so the next render raises
    nothing; the same link arriving again raises the guard again;
    Discard lands on Profiles; with nothing dirty the link switches at
    once (same file, the shell's link handler driven with the session).
12. `app/settings/index.tsx` imports no tab body: every panel comes from
    the registry (review check against the diff).
13. On phone the shared shell's rail rows measure at least 44 px high
    and show a chevron, Appearance's row shows the named theme the story
    sets under its label, and every panel stays mounted across a tab
    switch, in App Settings' and Story Settings' shell stories (a play
    per surface). With the stored `themeId` `system`, the line names the
    theme in effect, not "system" (a play, or a vitest on the line's
    hook).
14. The recovery screen's Reset disables while pending, shows the error
    line and re-enables after a rejected reset and after one resolving
    still unreadable (`settings-recovery-screen.stories.tsx` plays).

Provider cards:

15. Default display names: the type's name, then `(2)`, skipping a name
    already in use (a vitest in `lib/`).
16. The draft-to-patch mapping: unchanged keys absent, a cleared native
    endpoint removed, an OpenAI-compatible endpoint never removed,
    custom headers replaced whole, no key outside C2's narrow patch;
    each invalid draft (blank name, missing or non-URL endpoint, each
    custom header fault) yields its reason (a vitest beside the card,
    for example `components/app-settings/provider-card-draft.test.ts`).
17. The add picker lists exactly `BUILT_PROVIDER_TYPES`; OpenAI-compatible
    asks for its endpoint and refuses a non-URL; the endpoint is inline
    on an OpenAI-compatible card and a collapsed override on a native
    one, NVIDIA NIM's included; `Test` shows the line for each result
    kind; refresh is disabled with its reason while the key, the
    endpoint or the custom headers are dirty; a refresh failure shows its
    kind's line, and a `superseded` refresh shows no error line and no
    toast and re-enables the control; a card with only a probed entry
    and no `cachedAt` reads as not fetched; `Rename` expands the card
    and focuses the name; `Set as default` is absent on the default; a
    card's draft survives collapse and re-expand (card stories with
    plays).
18. An immediate write that throws `AppSettingsStaleStoreError` shows
    the stale toast and no failure toast; one that throws anything else
    shows the failure toast; each is logged (a vitest on the helper the
    immediate writes share, for example
    `components/app-settings/immediate-write.test.ts`). Add,
    `Set as default`, `Clear model cache` and refresh all go through it
    (review check against the diff).
19. Through the UI, on the seeded database: editing the seeded provider's
    key and opening Profiles raises the unsaved dialog; Discard leaves the
    row's `api_key` unchanged and the field showing it; a reload from
    main with the key dirty is held behind the same dialog; editing it
    again and saving writes the new key; adding an OpenAI-compatible
    provider writes its row with no Save and no save bar showing;
    `Set as default` on it moves `default_provider_id`, and
    `Clear model cache` on the seeded provider empties its cached models
    and removes its `cachedAt`, each with no Save and no confirm
    (`e2e/tests/app-settings-providers.spec.ts`).

Interim picker and links:

20. The Profiles tab shows the interim picker over every stored
    provider's models, a custom id added once shows once, and a pick
    wires the profiles through `quickWireModel`
    (`components/compounds/provider-setup-form.stories.tsx`).
21. With two providers stored and the first the default, a
    `quickWireModel` pick on the second leaves `defaultProviderId` on the
    first (`lib/actions/settings/providers.test.ts`); the test fails
    with the write put back, shown by a mutation check recorded in the
    PR (copy aside, restore by copy).
22. The reader's App Settings fixes push `/settings?tab=profiles`, built
    by `settings-links.ts`; the override fix still navigates in-story.
    If 7.15 has landed, the push stays unguarded as 7.15 left it; if it
    hasn't, it still goes through the story-leave guard
    (`components/reader/system-entry-actions.test.tsx`).
23. The wizard's `Set up in Settings` opens App Settings on Profiles
    (observable in the dev app, noted in the PR), its link built by
    `settings-links.ts` (review check against the diff).

Gates:

24. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` and `tsc -p electron/tsconfig.json`,
    `pnpm test:run`, `pnpm test:e2e` and `pnpm lint:docs` pass.

For Milestone 7c ([Milestone 7c →
C9](../../07c-story-settings-memory-engine/milestone.md#c9--canon)),
which lands its Story Settings change on top of this slice:

25. On desktop with no tab selected and Providers shown by default, a
    Providers draft turning dirty selects Providers; narrowed to the
    phone breakpoint, the screen then shows Providers with its bar, not
    the tab list (a vitest on the session and the shell's selection, or
    a shell story play that resizes).
26. On phone, Story Settings' shell story shows a supplied bar below
    both panes with no tab open, through the switch only Story Settings
    selects, and App Settings' shows it on the tab's pane alone (a play
    per surface). Story Settings' shell story reads its groups from
    `STORY_SETTINGS_TAB_GROUPS` (review check against the diff).
27. Implementation notes record, for Milestone 7c's
    [Slice 7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md),
    whose first task reads them: whether the session was generalized or
    a second one built; the name of the shell's switch for Story
    Settings' phone bar; where any shared tab-switch guard lives; and
    where criterion 25's rule lives (review check).
28. If [Slice
    7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
    has landed ([Milestone 7c →
    C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)):
    when this slice changes the Story Settings route's shell import and
    props, the route's Memory branch keeps passing `recordSlot` and
    `statusSlot` to the knobs panel, and 7c.3's tests and stories pass
    unedited.

## Tests

- **Unit (vitest, `--project unit`).** The session against
  `createTestDb` with C2's real commit: per-tab rule, outcomes, the
  invalid-when-gone path, `AppSettingsStaleReferenceError` reported as
  `invalid` with the section's own reason and the second Save refused
  before any SQL, with its mutation check, discard by provider id,
  collisions. The registry; `settings-links.ts`' reader and builders;
  the link-while-open handling. The display-name, draft-to-patch and
  validation functions. The immediate-write helper's toasts.
  `quickWireModel` leaving the default, with its mutation check.
  `system-entry-actions.test.tsx` updated. Mutation checks copy the file
  aside and restore it by copy, never `git stash`.
- **Storybook.** The card, the add step, the shared shell's phone rows,
  the recovery screen and the interim picker, with plays, at the three
  tiers. Plays run in the `storybook` project under `pnpm test:run`,
  several times slower on CI than locally.
- **E2E (desktop).** `e2e/tests/app-settings-providers.spec.ts` on a
  seeded launch; assertions read the database first, then role and name
  through i18n, and a `testID` only as a card's scope anchor. A renderer
  edit needs `pnpm build:web` before a run means anything.
- **Device.** The slot AVD check under Scope: in, recorded in the PR,
  never blocking.

## Open questions

None open. Generalizing the session (path A), custom header values in
clear (D2) and refusing an unsendable key (D3) are answered under
[Implementation notes](#implementation-notes). A panel that owns the
pane's scroll is
[Slice 7.7](./07-model-lists-capability-editors.md)'s first task, and
which of two same-named headers wins on the wire is
[Slice 7.6](./06-provider-adapters.md)'s custom-headers scope.

## Implementation notes

**For Milestone 7c's Slice 7c.1 (criterion 27).**

- **The session was generalized (path A).** `createSaveSession` in
  `components/settings/save-session-core.tsx` is the surface-agnostic
  core: sections, the intent queue, the commit, reset after save and
  leave resolution, parameterized by a section's contribution, a merge,
  an error classifier, the tab order and a log prefix, with the confirm
  optional. Its snapshot helpers are in
  `components/settings/save-session-snapshot.ts`. Story Settings'
  `components/story-settings/save-session.tsx` and
  `save-session-state.ts` wrap it and keep every export, signature, log
  kind and wiring message, `getColumnPatch` and the `confirm` outcome
  included; their tests pass with one import edit, the `vi.mock`
  specifier retargeted to the snapshot module.
  `components/app-settings/save-session.tsx` is App Settings' instance.
- **The per-tab rule is the core's `singleDirtyTab`**, a dev check that
  every dirty section sits on one tab, off by default; App Settings
  turns it on with `resetOnStaleStore`, which resets the drafts on a
  stale-store save so a tab switch the save released leaves nothing
  dirty behind. 7c.1 turns `singleDirtyTab` on for Story Settings. The
  two options can disagree (the check on, the drafts kept: the next
  tab to turn dirty throws in dev), which 7c.1's Open questions carry.
- **The merge order changed for Story Settings.** The core hands
  `merge` its parts by tab order, then a section's `rank` (absent reads
  as 0), then id, where Story Settings' session used mount order. The
  two differ only when two sections set one key, which dev refuses and
  production logs; Story Settings' collision message still says "mount
  order".
- **For Slice 7c.2 (its criterion 52).** The rank is in the core
  (`railOrdered` in `components/settings/save-session-snapshot.ts`,
  `rank?` on a section's registration and dirty state); 7c.2 types it
  on Story Settings' wrapper registration. The definition channel goes
  in Story Settings' contribution and its `merge`
  (`components/story-settings/save-session.tsx`), since the core never
  reads a contribution; the confirm note goes beside `flaggedFields` in
  the core's section state and snapshot, where the confirm already
  lives. The core's stale-reference path returns the published reason,
  never the error's, which 7c.2's Open questions carry.
- **The switch is `barBelowPanes`**, on `SettingsShell`
  (`components/shells/settings-shell.tsx`, `StorySettingsShell` renamed
  with `git mv`). Story Settings' route alone passes it, and on phone
  the bar then sits below both panes; without it every tier shows the
  bar in the detail pane, below the panel's scroller. 7c.1 stops
  passing it and removes the branch.
- **No shared tab-switch guard.** App Settings guards its switches in
  its own hook, `components/app-settings/use-app-settings-tabs.ts`
  (`requestTab`, beside the link handling that shares its queue), so
  7c.1's `requestTab` calls the session's leave request directly
  (`useStorySettingsSaveSession().requestLeave`).
- **Criterion 25's rule is `usePinDirtyTab`**, in
  `components/settings/use-pin-dirty-tab.ts`: when the session turns
  dirty with no tab selected, it selects the tab shown by default.
  7c.1's tab hook can call it as App Settings' does.
- **The carried phone save-bar lift wasn't needed (C3).** With one
  shell and a save covering one tab, the bar never has to survive the
  list state; the roadmap no longer carries the item.

**Developer decisions.**

- **Provider drafts live above the cards (D1, a deviation).**
  [Provider cards](#provider-cards) said a card's draft lives at the
  card. The Providers panel holds each card's draft keyed by provider
  id (`components/app-settings/use-provider-drafts.ts`) and registers
  one section per provider, so a section outlives its card: a provider
  that leaves the store while its draft is dirty keeps the tab dirty
  and invalid, its reason naming the provider by the last display name
  the draft saw, and Discard clears it; a clean draft for a gone
  provider is dropped. Cards are controlled, which is also what keeps a
  draft across a collapse. A card-local draft would unmount with its
  provider and drop silently, since 7.3 reloads the store before it
  throws the stale-reference error.
  [Slice 7.12](./12-provider-embedding-embedder-block.md)'s batch-limit
  section is held the same way, keyed to its provider.
- **Custom header values show in clear (D2, Open question 2).** The
  disclosure is the wireframe's plain JSON textarea. It is collapsed by
  default, so opening it is the reveal, and captured calls already
  redact header values by name.
- **A key that can't go on the wire is refused (D3, Open question 5).**
  `providerInstanceSchema.apiKey` takes the rule 7.3's D1 set for
  header values, printable ASCII and tab with edge spaces allowed,
  through the same regex, as
  [`data-model.md → App settings storage`](../../../../data-model.md#app-settings-storage)
  says; the card's key field refuses first, with its own message. The
  rule also refuses U+0080 to U+00FF, which fetch would send and a
  server would refuse as `auth`. No migration: only a dev database
  could hold such a key, and its boot parse would fail. **For
  [Slice 7.13](./13-onboarding-banners.md):** its Step 3 key field
  refuses such a key with the same message, rather than meeting the
  parse error at Finish, since its insert parses through
  `addProviderOps`.

**Settled during planning and execution.**

- **The provider card is an Accordion item, canon over the plan.** The
  plan hand-rolled the card's collapse;
  [accordion.md → Card vs strip](../../../../ui/patterns/accordion.md#card-vs-strip--composition)
  lists App Settings' provider list among the Accordion's card-style
  users, so the card is an `AccordionItem`
  (`components/app-settings/provider-card.tsx`) inside the Providers
  panel's `Accordion type="multiple"`, whose `value` the panel holds.
  `Rename` adds the card's id to `value` and bumps a focus request
  for the name field; the `⋯` menu is the trigger's sibling, since the
  trigger is a button on web. A collapsed body unmounts. Later slices
  that touch the card build on this: 7.7 moves refresh onto section
  heads, 7.12 adds a batch-limit field, and 7.14 adds `Remove` to the
  menu.
- **Per-tab saving is the guard's, not a commit filter.** Panels stay
  mounted, and every tab change while dirty goes through `requestTab`
  and the session's leave request, Memory's `Manage` and an arriving
  link included, so only the shown tab can be dirty. The session
  commits every dirty section, and a dev check refuses dirty sections
  on two tabs. A later slice that switches tabs from a panel calls
  `requestTab`; the tab hook returns no unguarded select.
- **A late stale reference is `invalid`.**
  `AppSettingsStaleReferenceError` from the commit maps to
  `{ status: 'invalid' }`, with the section's reason once it has
  republished it from the reloaded store, and is logged as a blocked
  save: no failed toast, the tab still dirty, a queued leave still
  waiting. `SaveOutcome`'s `invalid.reason` became optional for it.
- **Links consume their parameters.** App Settings reads `tab` and
  `add` on every change, applies them once and clears them with
  `navigation.setParams`, so a consumed `?tab=` leaves the URL on web,
  and `embedder-health.spec.ts` asserts the selected tab instead. A
  `tab=composer` link is ignored until Milestone 7c mounts its panel:
  the accept list is the nine rail tabs.
- **Provider type names are locale keys**
  (`settings:providers.types.<type>`, all seven), so 7.6's widening
  needs no locale edit; `defaultProviderDisplayName` in `lib/ai` takes
  the translated name and the names in use.
- **`Test`** is disabled, with its reason, while the draft's key,
  endpoint or custom headers are invalid; a new `Test`, a change to one
  of those fields and unmount abort the running one and clear its line.
- **Immediate writes** (add, `Set as default`, `Clear model cache`,
  refresh) go through `runImmediateWrite`
  (`components/app-settings/immediate-write.ts`), which toasts a stale
  or failed write and logs every outcome; a success shows on the card,
  with no toast.
- **The key field** shows eight dots and the key's last three
  characters for a key of 12 characters or more, dots alone below that;
  `Edit` replaces the key and `Remove` empties it. An empty key reads
  `(empty — not required)` on OpenAI-compatible and `(not set)` on a
  native type.
- **Custom headers:** empty text and `{}` remove `customHeaders`, and
  the card's validation mirrors the schema through the predicates
  `lib/db` now exports (`isHeaderToken`, `isSendableHeaderValue`,
  `isDroppedHeaderName`).
- **Open questions 3 and 4 stay with their slices.** No bare-panel flag
  was built (7.7's to take to the developer), and no custom header name
  is refused beyond the schema's rules; which wins on the wire is 7.6's.
- **A section whose ops diff the live store passes its draft for the
  after-commit check** (`getDraftSnapshot`). The commit rehydrates the
  store before that check, so a live diff comes back empty. A section
  that compares its draft with the store then reads clean (under the
  tests, before the check runs), so a queued Save-and-leave proceeds;
  the failure is that the held draft is
  never reset and resurfaces stale, dirty with its old value, after a
  later store change. Story Settings' sections leave it out and behave
  as before.
- **A stale-store save resets App Settings' drafts** (the core's
  `resetOnStaleStore`, on for App Settings only). The write is on disk;
  kept drafts behind a tab switch the save released would leave a
  second dirty tab. Story Settings keeps its drafts on that outcome, as
  before. Its bar's reason for a card's fault names the card
  (`<name>: <reason>`), since two cards can be dirty at once.
- **A section's patch carries no `undefined` value.** The session's
  collision check counts every key of a patch's `set` as written, while
  C2's apply skips a key whose value is `undefined`, so such a key could
  refuse a save in dev as a false collision. No 7.4 section builds one;
  [Slice 7.11](./11-profiles-model-settings-form.md)'s profile sections
  and [Slice 7.12](./12-provider-embedding-embedder-block.md)'s
  batch-limit section omit an unchanged key rather than set it to
  `undefined`.
- **The reader's fix constant is `PROFILE_SETTINGS_ROUTE`**, renamed
  with its target; Slice 7.15 edits the same two push lines' guard.
- **Mutation checks**, each on a copy restored by `cp`, with the red
  runs in the PR: the core's own churning-section test goes red with
  the publish effect's serialized-key guard removed, and a reach probe
  shows Story Settings' retargeted `vi.mock` wraps the `upsertSection`
  the core calls (Story Settings' own churning test can't fail: its
  section never re-renders on a session change, as at this slice's
  start); mapping the stale-reference outcome to `rejected`, in the
  classifier and in the core, turns criterion 4's late-reference test
  in `components/app-settings/save-session.test.tsx` red; putting
  `quickWireModel`'s `defaultProviderId` write back turns criterion
  21's test in `lib/actions/settings/providers.test.ts` red.
- **Criterion 23** was observed on the desktop dev app: with the
  wizard-assist target unassigned, the wizard's `Set up in Settings`
  opened App Settings on Profiles.

**Settled at the slice review.**

- **An App Settings section must pass `getDraftSnapshot`**, and the
  session API offers `discardProvider(id)` alone: the core's
  `discardOwner` keys owners as `provider:<id>` and is off both
  wrappers' APIs, so Slice 7.14's deletion calls `discardProvider`.
- **Cards rank in the bar.** Each provider section passes its card's
  position as its `rank`, so with two cards dirty the bar lists their
  fields, and shows the one reason it picks, in card order, a gone
  provider's draft after the cards.
- **The endpoint check** (`isHttpUrl` in
  `components/app-settings/provider-card-draft.ts`, behind the card and
  the add dialog) also refuses a query or a fragment, which the request
  builder would join its path into, and a host fetch's URL parser
  refuses (a forbidden code point, a numeric last label that isn't a
  dotted quad, a zero-led octet the parser would read as octal).
  Slice 7.13's Step 3 endpoint field takes the same check (its Open
  questions).
- **A card's field order follows its type**: an OpenAI-compatible card
  shows the endpoint above the key, so its bar labels and its first
  fault put the endpoint first.
- **Lines that announce sit in standing live regions**: the card's
  Test line (polite) and refresh failure line (assertive), and the
  recovery screen's reset-failed line (assertive), each mounted before
  its text with `collapsable={false}`; TalkBack on the slot AVD spoke
  the Test and refresh lines, and stayed silent with the Test region's
  `collapsable={false}` removed
  ([Android flattens a live region off a layout-only `View`](../../../lessons-learned/android-flattens-live-regions.md)).
- **The add picker takes one pick per opening**, since a closing Sheet's
  rows still take presses on phone, and the endpoint dialog stays busy
  until the add lands, keeping the endpoint when it fails.
