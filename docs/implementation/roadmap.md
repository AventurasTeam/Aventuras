# Roadmap

Planned milestone arc for Aventuras v2 from Milestone 2 through the
v1 ship gate. **This is provisional.** Per
[`conventions.md → When milestones change`](./conventions.md#when-milestones-change),
the _goal_ of a milestone is stable once a `milestone.md` is
authored — but a roadmap entry is the **pre-author** state: each
entry is a working hypothesis about what that milestone will be,
not a commitment to its goal. Roadmap entries can be edited,
re-sequenced, split, or merged freely until they're promoted to a
defined `milestone.md`.

## How to read this doc

- **Defined milestones** with full `milestone.md` files live under
  [`milestones/`](./milestones/README.md). Defined today: M1 (Spine),
  [M1.5 — Data foundation](./milestones/01b-data-foundation/milestone.md)
  (inserted between M1 and M2; no renumber),
  [M2 — First user loop](./milestones/02-first-user-loop/milestone.md),
  [M3 — Memory floor](./milestones/03-memory-floor/milestone.md),
  [M4 — World + Plot read surfaces](./milestones/04-world-plot-read-surfaces/milestone.md),
  [M5 — Chapters + chapter-close](./milestones/05-chapters-chapter-close/milestone.md),
  [M6 — Branches + diff cache](./milestones/06-branches-diff-cache/milestone.md),
  [M7 — Providers, App Settings and onboarding](./milestones/07-providers-app-settings-onboarding/milestone.md),
  [M7b — Diagnostics Hub and memory probe](./milestones/07b-diagnostics-hub-probe/milestone.md)
  (cut from the M7 entry), and
  [M7c — Story Settings, Story Defaults and the memory engine](./milestones/07c-story-settings-memory-engine/milestone.md)
  (cut from the M7 entry).
  M1.5 front-loads
  the full relational schema, typed working-set stores, and Tier-1 CRUD
  arms, so the planned milestones below **no longer carry their own
  schema-landing slices** — they consume the M1.5 substrate and build
  feature behavior on top. Three deliberate M1.5 exclusions remain
  downstream work: the vec0 `embeddings` virtual tables (M3.1 — the one
  schema-landing job left in v1), mutators on the config tables
  (stories / branches / app_settings writes, landing with the wizard
  and settings UI), and the `story_entries` delete / content-update
  arms (M2.2).
- **Planned milestones** below are roadmap entries: a one-paragraph
  goal sketch, a likely slice list (titles only, no contracts),
  notes on what gates the milestone and what's intentionally out of
  scope, a parallel-paths sketch, and **slice-authoring notes** —
  parallelism hazards and split candidates recorded here to be
  resolved when the milestone is promoted.
- When a milestone is ready to author, its roadmap entry is
  **promoted**: a `milestones/NN-name/milestone.md` is written, and
  the roadmap entry shrinks to a one-line pointer at the section
  header.

## Sequencing thesis

After M1 (Spine), the largest open question is **whether the base
systems (real-provider integration, memory pipeline, retrieval,
chapter-close, branches) work as their specs describe** when wired
against real story data. Validation, not tuning — prompt + ranker
tuning belongs in a polish era after every base system is online,
and the rich tuning surfaces (memory probe in particular) ship
alongside diagnostics in M7 rather than mid-build. The roadmap is
therefore ordered to build the smallest feasible end-to-end story
loop first (M2), then layer the memory pipeline against real story
data for correctness (M3–M5), then branches (M6), then
settings + diagnostics + onboarding + the rich memory-probe surface
(M7), then translation + vault parent shell (M8), then the ship
gate (M9).

Three consequences worth naming up front:

- **M2 ships a deliberately degraded experience.** No memory, no
  awareness graph, no chapter close — just "send recent entries as
  context." Stories made in M2 are short-and-incoherent by design.
  The point is to validate the loop, not the storytelling.
- **Large UI screens ship incrementally across milestones.** The
  wizard, reader-composer, world panel, plot panel, app settings,
  story settings, and memory probe each span 2–4 milestones rather
  than landing in one shot. See
  [Surfaces that ship incrementally](#surfaces-that-ship-incrementally)
  for the per-screen breakdown.
- **Each milestone applies the visual identity foundations to its
  own surfaces as it ships them** — no batched "VI audit" milestone
  at the end. Foundations are shipped (per
  [`ui/foundations/sessions.md`](../ui/foundations/sessions.md));
  the per-surface work is small enough to fit inside each
  milestone's UI slices.
- **Each milestone ships Storybook stories alongside the compounds
  it introduces.** Same convention as VI application — story
  authorship lives in the slice that adds the compound, not a
  batched end-of-v1 pass. M9.1 is a CI gate that catches gaps,
  not the place stories are written.

## Multi-contributor model

Roadmap assumes 2–3 contributors with **one milestone in flight as
the validation focus at a time** (per
[Project · Implementation vocabulary](./conventions.md#hierarchy)).
Each milestone is sized to have at least two parallel slice paths
after an initial gate slice — same shape as M1. With the data layer
front-loaded in M1.5, that gate slice is now per-milestone wiring
(provider, route, contract), not a schema-landing slice; the tables
and CRUD the milestone needs already exist (the narrow exceptions
are named above).

**Bounded cross-milestone look-ahead is allowed.** The M1.5
substrate decouples more work than a strict one-milestone rule
assumes. A slice from a later milestone may start early when both
hold:

- it depends only on the M1.5 substrate plus already-**merged**
  milestones — nothing in flight; and
- the shapes it builds against are frozen spec (data model,
  screen docs), not implementation-discovered behavior.

Read-heavy UI qualifies most often: the DB can be seeded with mock
rows conforming to frozen shapes, so surfaces like the M4 world /
plot panels can be built before their real-data producers exist.
Two costs to weigh per pick: review focus fragments, and
settings / UX surfaces for not-yet-implemented subsystems carry
rework risk where implementation refines the spec (the M7 embedder
tab is the canonical example — it waits for M3.1; the appearance
tab has no such exposure). Look-ahead changes when work _starts_,
not when milestones _close_: a milestone's definition of done still
gates on its prerequisites' real data even where its surfaces were
built early against seeds, and the
[sequencing thesis](#sequencing-thesis) validation order is
unchanged. Milestone authoring (solo-owner work per
[conventions](./conventions.md#authorship)) overlaps the prior
milestone's tail freely.

Standing look-ahead candidates, by in-flight milestone: during M2 —
M3.1 (embedder infra, independent of the M2 loop), M3.6's editor
build (once M2.3's wizard shell merges), M4 read surfaces on seeded
rows, M7's appearance tab and M7.3 diagnostics screen (M1-era
substrate; turn-capture shape extends later); during M7 — M8.3
vault shell; during M8 — M9.1 and M9.3.

---

## Planned milestones

### M2 — First user loop

**Promoted** — defined in
[`milestones/02-first-user-loop/`](./milestones/02-first-user-loop/milestone.md)
(milestone + ten slice docs).

---

### M3 — Memory floor

**Promoted** — defined in
[`milestones/03-memory-floor/`](./milestones/03-memory-floor/milestone.md)
(milestone + fourteen slice docs).

---

### M4 — World + Plot read surfaces

**Promoted** — defined in
[`milestones/04-world-plot-read-surfaces/`](./milestones/04-world-plot-read-surfaces/milestone.md)
(milestone + nine slice docs).

---

### M5 — Chapters + chapter-close

**Promoted** — defined in
[`milestones/05-chapters-chapter-close/`](./milestones/05-chapters-chapter-close/milestone.md)
(milestone + fourteen slice docs).

---

### M6 — Branches + diff cache

**Promoted** — defined in
[`milestones/06-branches-diff-cache/`](./milestones/06-branches-diff-cache/milestone.md)
(milestone + ten slice docs).

---

### M7 — App settings + diagnostics + onboarding

**Promoted** — defined in
[`milestones/07-providers-app-settings-onboarding/`](./milestones/07-providers-app-settings-onboarding/milestone.md)
(milestone + sixteen slice docs), as **Providers, App Settings and
onboarding**. The entry this replaced was three milestones' work and was
cut at promotion (2026-12-02): that milestone,
[M7b](#m7b--diagnostics-hub--memory-probe) and
[M7c](#m7c--story-settings--story-defaults--memory-engine), each since
promoted.

The sketch ids older docs cite map as follows. M7.1 (App Settings) is
Milestone 7, except its Story Defaults tabs, which are M7c's. M7.2
(Story Settings) is M7c, except its embedder block and its Models
override form, which Milestone 7 builds, and its Calendar tab and era
flips, which moved to M8.3. M7.3 (Diagnostics) and M7.5 (memory probe)
are M7b. M7.4 (onboarding) is Milestone 7's Slice 7.13. M7.6 is
Milestone 7.

Moved out of all three by a ruling at promotion: era flips and both
Calendar tabs to [M8.3](#m8--translation--vault-parent-shell), since no
calendar with eras exists before it; both Translation settings forms to
M8; Story Settings' Pack tab to [`parked.md`](../parked.md); native
provider embeddings and tokenizer assignment for a provider embedder to
`parked.md`; the classifier's tuning signal and thresholds to
[`followups.md`](../followups.md#tuning-and-play-testing).

---

### M7b — Diagnostics Hub + memory probe

**Promoted** — defined in
[`milestones/07b-diagnostics-hub-probe/`](./milestones/07b-diagnostics-hub-probe/milestone.md)
(milestone + ten slice docs), as **Diagnostics Hub and memory probe**:
the capture engine, the probe capture's format with its simulator
engine, change prose for all twelve delta-logged tables, the hub with
its Call log, Logs, delta log and per-turn inspector, and the probe's
screens: its tab and capture list, inspect, the ways in from the reader
and from settings, and simulate.

The probe's screens were planned in a second pass (2026-12-27), after
their design landed 2026-12-22. It cut the two slices first named into
four, Slices 7b.7 to 7b.10
([The probe's screen slices](./milestones/07b-diagnostics-hub-probe/milestone.md#the-probes-screen-slices)).
Every bullet this entry carried is in a slice doc of that milestone: the
redundancy rendering and the floor rows' grouping in Slice 7b.8, the
Probe section's gate reader in 7b.7 and the activation link in 7b.9.

---

### M7c — Story Settings + Story Defaults + memory engine

**Promoted** — defined in
[`milestones/07c-story-settings-memory-engine/`](./milestones/07c-story-settings-memory-engine/milestone.md)
(milestone + nine slice docs), as **Story Settings, Story Defaults and
the memory engine**: Story Settings on per-tab saves with its Generation
tab, lead field and Advanced tab; the Memory tab's classifier panel,
piggyback record and window headroom; App Settings' Story Defaults; a
close's conversation and tool switches with the lore cap as a setting;
a periodic pass that fits its model's window; a bundled-pack guard in
CI; and `Regenerate summary`.

Changed at promotion (2026-12-03), each a ruling in that milestone
doc's Open questions: the story-wide redo clear this entry carried is
dropped, since the one redo a definition save can contradict leaves a
branch without a lead, which its next turn refuses; the lead writes at once, outside the save; and Story
Settings saves per tab, as App Settings does. Moved out: the
`display-translation` phase of `chapter-summary-regen` and Story
Settings' `translation` rail entry, both to
[M8](#m8--translation--vault-parent-shell).

---

### M8 — Translation + vault parent shell

**Goal.** Translation pipeline runs (per-turn
user-action-translation and display-translation per
[`architecture.md → Translation`](../architecture.md#user-action-translation-pre-narrative)).
Story settings exposes the translation controls. Vault parent
shell ships (calendars already shipped per
[`docs/ui/screens/vault/calendars/calendars.md`](../ui/screens/vault/calendars/calendars.md));
vault navigation surfaces from the story list.

**Why now.** Translation is critical-path for multilingual users
but additive for English-only users — fits well as a late v1
milestone. Vault parent shell is a small wrapping job around the
already-shipped calendar editor.

**Likely slices.**

- M8.1 — Translation pipeline: user-action-translation phase,
  display-translation lookup against the M1.5 substrate — the
  `translations` table, its CRUD arms, and the indexed store with
  its synchronous `getTranslation` selector all landed in the
  M1.5 content slice; the reactive subscription was explicitly
  deferred to M8 and lands in M8.2.
  `translation-retry` pipeline declaration (separate v1 pipeline
  kind with `hard-gate` concurrency per
  [`generation-pipeline.md → V1 declarations`](../generation-pipeline.md#v1-declarations))
  lands alongside.
  Its run records its turn capture summary, the `translation-retry`
  variant with the target's table and id, through the record call
  Milestone 7b's Slice 7b.1 builds
  ([`observability.md → turnCaptureSink`](../observability.md#turncapturesink));
  the per-turn inspector then names what the retry targeted.
  Settle that variant's shape first: it carries one `targetTable` and
  `targetId`, while the `translations` table keys its target by
  `target_kind` (`'story_entry'`, not `'story_entries'`), and the retry
  runs over the whole outstanding-miss set
  ([`architecture.md → Graceful degradation contract`](../architecture.md#graceful-degradation-contract)),
  so one target may not describe it.
  Milestone 7c's Slice 7c.7 ships `chapter-summary-regen` with its
  `chapter-metadata` phase alone; its second phase, `display-translation`
  over the regenerated title and summary
  ([`chapter-close.md → Regenerating a chapter summary`](../memory/chapter-close.md#regenerating-a-chapter-summary)),
  lands here with the phase itself.
  Slice-authoring note: two policies pick the run the pill names. The
  reader's pill and its Cancel (`cancelPillRun`) use `pillRunOf` in
  `components/reader/send-run.ts`: `findSendRun`, an allowlist of
  per-turn and Send's deferred pass, then the branch's pass or close
  (`selectMemoryRun`). World, Plot and Story Settings pick theirs by
  interruptibility and gate in `pillRun`
  (`components/story-settings/generation-run.ts`, private to that
  file), through `useStoryGenerationGate`, which returns the pill's run
  kind and a bound `cancelPillRun`. The reader uses `pillRun` too, for
  its gate tooltip: `selectStorySettingsGenerationRunKind` reads it
  across the story, not the branch, and feeds `generationGateReason`.
  The two agree for today's kinds, but `translation-retry` is
  hard-gate, non-interruptible and not a turn, so it would get a Cancel
  on World and Plot and none in the reader, while the reader's tooltip,
  through `pillRun`, still says to cancel it. This slice must export a
  branch-scoped `pillRun` and have the reader's pill, its Cancel and
  its gate tooltip all use it; `findSendRun` stays for the composer's
  Send and Cancel.
- M8.2 — Translation UI: the reactive `useTranslation`
  subscription over the M1.5 store (render reactivity was scoped
  out of the content slice to land with this display-translation
  reader), language picker in story settings (the `translation` tab
  id returns to Story Settings' tab list, which Milestone 7c's Slice
  7c.1 removed it from until this tab exists),
  graceful degradation contract per
  [`architecture.md`](../architecture.md); miss-toast +
  sticky generation-status-pill surface for user-driven retry
  (invokes the `translation-retry` pipeline from M8.1).
- M8.3 — Vault parent shell: vault home navigation, vault entry
  point from story list, vault chrome. Vault calendar editor
  adds `displayFormat` preview-on-save plus a render-time
  fallback (raw integer + warning chip on template throw), and
  a "this story's origin needs re-confirmation" affordance
  when a tier add / remove invalidates an in-use
  `worldTimeOrigin`, per
  [`calendar-systems/spec.md → Adversarial check`](../calendar-systems/spec.md#adversarial-check).
- M8.4 — Translation-aware retrieval / classifier-on-translation
  edge cases per
  [`memory/edge-cases.md`](../memory/edge-cases.md).

**Parallel paths.** {M8.1} || {M8.2-bulk} || {M8.3} — M8.2's
reactive `useTranslation` subscription and language picker sit over
the M1.5 store and story settings, not the pipeline; only its
miss-toast and sticky retry pill (which invoke `translation-retry`)
wait on M8.1. M8.4 follows M8.1, parallel with M8.3.

Carried deferrals, routed out of [`triage.md`](./triage.md)
2026-08-18, verified against the code first. Resolve with the slice
each names.

- **M8.1 — `abortRun` reverse-replays every delta under a run's `actionId`,
  which would reverse a `suggestion-refresh` run's already-committed
  stage-1 emission.**
  [`reader-composer.md → Next-turn suggestions`](../ui/screens/reader-composer/reader-composer.md#next-turn-suggestions)'s
  "Re-roll cancel during translation stage" edge case states that on a
  translation-stage cancel "the stage-1 emission has already
  committed" — but `abortRun` (`lib/pipeline/runtime/orchestrator.ts`)
  doesn't distinguish committed-and-chained-forward deltas from
  in-flight ones; it reverses everything tagged with the run's
  `actionId`. Unobservable today because `suggestionTranslationPhase`
  (`lib/pipeline/definitions/suggestion-refresh.ts`) is a synchronous
  no-op — there's no window between stage 1 committing and stage 2
  finishing for a cancel to land in. Becomes real once the M8.1
  translation call replaces that no-op. Surfaced by M3.7a Task 7
  (2026-07-25).
- **M8.1 — Translation writers take no key lock, and several delete
  paths leave translations behind.** No `translations` key exists in
  `row-locks.ts`, and `LOCK_KEY` is null for all three translation
  actions (`lib/actions/delta/apply-delta-action.ts`), so once a writer
  exists, a translation written between a cascade's read of a row's
  translations and the cascade's commit would orphan, and could collide
  with `translations_natural_uniq` on undo. `createTranslation`'s
  live-target check (`missingRef` in
  `lib/actions/translations/register.ts`) has the mirror race: it reads
  the target, the write commits later, and a concurrent delete of the
  target could land between them. One per-branch `translations` key
  closes both, taken by the translation writers, by every delete of a
  translatable target (lore, thread, chapter and story-entry deletes
  take no key today; `register-happenings.ts` already notes translations
  aren't locked), and by `deltaLockKeys` for those tables. Cascade
  coverage is also incomplete: `deleteStoryEntry` leaves the entry's
  translations behind. A reversal's closure takes a removed row's
  translations, but a pair the planner deletes that the closure did not
  remove keeps them: a kept create whose user view was later cleared
  (`userKeptRows` in `lib/actions/delta/row-closure.ts` leaves the
  planner's still-non-null check to the planner), or an update's undo
  that leaves the pair no view. Latent until this slice ships the first
  writer, and maybe after: canon's translation writers run hard-gate,
  which blocks user deletes and reversals while they run, so check
  whether M8.1 adds a writer outside one. Surfaced by 4.2b planning
  (2026-09-28); the live-target race and the reversal half were raised
  in the reversal-integrity PR's review (2026-10-05) and merged here.
- **M8.1 — A rewritten field keeps its old translation.**
  [`architecture.md → display-translation`](../architecture.md#display-translation-post-narrative)
  translates entity names and state fields "as they're created or
  modified", but its
  [graceful degradation contract](../architecture.md#graceful-degradation-contract)
  looks up the existing row and skips the tuple when one is present, so
  a field rewritten after its first translation would keep the old one.
  The AI writer map added writers that rewrite translatable fields: a
  pass's rename (`name`, `renameEntity`) and a faction's standing
  (`state.standing`, `setFactionStanding`), and the per-turn writer's
  conditions (`state.condition`, `updateEntityCondition`), beside its
  earlier visual changes. This slice decides how a modified field's
  translation is replaced (invalidated by the write, or keyed on the
  source text, as suggestion chips are) and fixes the canon to match.
  No translation phase runs before this slice, so nothing is stale yet.
  Raised by the AI writer map's planning (2026-10-22).
- **M8.2 — A translation subscriber can read the old index after a
  hydrate or patch.** `translationsStore.hydrate` and `patch`
  (`lib/stores/translations/translations.ts`) call the factory's, whose
  `setState` notifies subscribers before `rebuildIndex()` runs, and the
  rebuild notifies nothing. A selector that calls `getTranslation` sees
  the new loaded branch with the old index: after a hydrate for another
  branch it can return the old branch's text, and a key only the new
  branch holds reads as a miss until the next change (probed with a
  jsdom hook test, 2026-11-23). Nothing calls `getTranslation` from a
  render today; this slice's reactive `useTranslation` is its first
  subscriber, so it builds the index before the notify, or derives it
  from the rows' identity. It predates Slice 6.2. Found by Slice 6.2's
  slice review (2026-11-23).
- **M8.3 — The wizard's era picker and its Finish-time flip are
  unbuilt.** [`wizard.md → Calendar swap inside wizard`](../ui/screens/wizard/wizard.md#calendar-swap-inside-wizard)
  promises an era selector when the picked calendar has eras, and Finish
  writes the chosen era's `branch_era_flips` row at `at_worldtime = 0`
  ([`→ What Finish does`](../ui/screens/wizard/wizard.md#what-finish-does--atomic-commit)).
  Today `step-calendar.tsx` renders an `EraStub` ("coming soon") and
  Finish writes no flip; unreachable while `earth-gregorian`, with
  `eras: null`, is the only calendar the wizard offers, which this slice
  changes. Routed 2026-10-24 by the triage pass.
- **M8.3 — `getCalendar` consults only code builtins, never the
  `vault_calendars` table.** The registry holds only
  `earth-gregorian`, so a story configured with a `vault_calendars`
  row falls through to the default: it renders Gregorian dates
  regardless of the calendar it was configured with, and because the
  write path gates on `getCalendar` rather than `resolveCalendar`, the
  world-time editor refuses to open at all. The seed pointed at the
  vault-only `cal_default` row until 2026-08-22, which blocked that
  editor on every seeded story; it now uses the builtin, so the
  registry-hit path is exercised and a user-authored calendar would be
  silently ignored only once the vault can hold one. Decide whether
  resolution is meant to be registry-only, DB-backed, or
  registry-with-DB-overlay. Raised 2026-08-15 by the
  Slice 3.8 Task 6 implementation. Extended by the Slice 3.12 split
  (2026-08-19): the fallback now backs a **write path**, not just
  rendering — the world-time edit form's tiers and inverse conversion
  come from the fallback calendar, so on a non-builtin id a user
  edits Minute/Second fields the story's calendar does not have and
  Gregorian-rollover seconds are written into `metadata.worldTime`,
  silently re-meaning if the real calendar ever resolves. Two facts
  for whoever picks it up: no shipped path produces a non-builtin id
  today (the wizard offers builtins only, and the seed now does too),
  and DB-backing is not a lookup change — the seeded `cal_default`
  definition does not match `calendarSystemSchema`, so the persisted shape has to be designed
  first, and every registry consumer is synchronous (two `useMemo`s
  and the wizard), so an async or store-backed registry ripples. The
  reader-versus-prompt disagreement half was fixed in
  [Slice 3.12a](./milestones/03-memory-floor/slices/12a-runtime-integrity.md):
  the context builder now resolves through `resolveCalendar`, so a
  non-builtin id describes the same fallback calendar to the model
  that the reader already shows. That makes this item's stakes
  concrete rather than hypothetical — the seeded story's prompt now
  carries a Gregorian calendar section for a 360-day calendar, and
  it starts describing the real one the moment the registry consults
  `vault_calendars`. The tier fields
  (`components/wizard/tier-tuple-input.tsx`) take digits alone since
  2026-12-30: a calendar whose tier starts below 0, which the schema
  allows, couldn't be typed there.
- **M8.3 — `import-dialog.stories.tsx` now imports the World and Plot import
  configs.** (2026-10-08) When M8.3 / M9.4 add more host stories, consider
  domain-owned `world-import.stories.tsx` / `plot-import.stories.tsx` next
  to the configs' tests instead of growing a compound's stories. Found in
  Slice 4.6 review. M8.3's vault calendars are the first likely new host;
  no canon rule bans a compound's stories importing domain configs, and
  this is the only compound story that does. Routed from triage
  2026-10-09.
- **M8.1 — A close's display translation.** Step 9 of
  [`chapter-close.md → Run order`](../memory/chapter-close.md#run-order)
  has no slot until the translation pipeline exists, and M5 ships none.
  M8.1 adds the step and M8.2 shows it. Moved here at M5's promotion (2026-11-01).
- **M8.1 — The close's round-trip snapshot leaves out translations.**
  `WORLD_TABLES` in `lib/pipeline/__tests__/close-round-trip.test.ts`
  compares no `translations`, though a thread's and a happening's are
  link rows their deletes carry in the undo payload and the merge cases
  delete both; the unlisted-table guard sees only tables with deltas, so
  a lost translation restore would pass. Not live while
  `createTranslation` has no caller outside tests. With the first
  translation writer: add `translations` to `WORLD_TABLES` and seed one
  on a merged thread and happening. Raised in 5.5b's review; routed from
  triage 2026-11-14, whose pass dropped the entry's vector-row half (a
  reversed row comes back stale and is embedded again by design).
- **M8.1 — `user-action-translation` recounts `content_tokens`.** It
  rewrites `content`, and M5 stores each entry's token count beside it
  ([Slice 5.1](./milestones/05-chapters-chapter-close/slices/01-token-measure.md)),
  so the chapter threshold would read the old text. Raised 2026-11-01
  by the M5 promotion.

- **M8.3 — Era flips and both Calendar tabs.** Moved here by the
  Milestone 7 promotion (2026-12-02): the only registered calendar is
  Earth Gregorian with `eras: null`, every flip surface hides without
  eras, and the first calendar with eras is this slice's. What moved:
  Story Settings' Calendar tab (picker, summary, the era-flips list
  with orphan handling, the swap-warning dialog) and App Settings ·
  Story Defaults' Calendar tab (the `default_calendar_id` picker into
  the registry; settled 2026-12-01: it stays nullable, `null` meaning
  follow the built-in default, resolved the same way in App Settings,
  the wizard and the vault's default badge); the reader's era
  affordances (time-chip popover, per-entry icon, Actions menu entry,
  flip-era modal), paired with the era-flips list (the
  `branch_era_flips` table and its CRUD landed in M1.5). Nothing
  dispatches a flip yet, and the readers that would show its era
  hard-code none: generation's `eraName` (`per-turn-retrieval.ts`)
  reads `null`, and the four `formatWorldTime` callers pass no flips,
  so the flip writer wires them. Any flow here that batches multiple
  `at_worldtime` updates into one action must handle the
  non-`DEFERRABLE` `uniqueIndex(branch_id, at_worldtime)` (migration
  `0003`): batched reverse-replay can transiently violate uniqueness
  mid-undo even when the final state is valid, so it needs
  deferred-constraint handling or per-row sequencing (single-action
  writes today are collision-free). Milestone 7c removes the `calendar`
  rail entry from Story Settings meanwhile; this slice brings it back.
- **M8.3 — A flip-era action gives a reply seven actions, which don't fit
  a narrow phone.** `EntryCard` counts the head's clearance for seven, and
  below 360 px it closes the head up, but at comfortable density seven
  actions cover the globe in a reader under 344 px even so (under 388
  without closing up). Unreachable until the reader passes `onFlipEra`.
  The slice decides what gives. Found at Slice 7b.9 (2026-12-28); worked
  out in the 2026-12-29 triage pass.
- **M7.2 — The era-name input must snap a typed variant at Flip.**
  Its canonical casing
  ([`reader-composer.md`](../ui/screens/reader-composer/reader-composer.md))
  applies only to a committed pick: `Autocomplete` re-cases a suggestion
  the user picks, and Flip submits whatever is typed, so `reiwa` typed
  and flipped stays `reiwa`. Export the canonical match from
  `components/ui/autocomplete.tsx` and call it at submit rather than
  on blur, which would race the Flip click. Raised by 4.2b; routed from
  triage 2026-10-04.
- **M7.2 — The dev seed flips eras on a calendar without eras.**
  `heroEraFlips` in `lib/db/devtools/seed-dataset.ts` writes
  `branch_era_flips` rows for the hero story, whose calendar defines no
  eras. Nothing reads a flip yet, so they are inert; once the flip
  writer wires `eraName`, the seeded story would show eras its calendar
  can't hold. Reseed it with an eras calendar or drop the rows. Raised
  by the 2026-10-24 triage pass's verification; filed by its slice
  review.
- **M8.2 — Both Translation settings forms.** Moved here by the
  Milestone 7 promotion (2026-12-02): App Settings · Story Defaults ·
  Translation and Story Settings · Translation. Milestone 7 hides the
  `translation` tab on both settings screens and the `translation` row
  in Assignments and in the story override picker until this pipeline
  reads them (its R12); this slice brings them back. The `retrieval`
  row is hidden the same way and has no pipeline reading it yet.
- **M8.3 — `Return to Library` has no milestone.** Canon lists it first in the
  Actions menu's `APP` group
  ([actions-menu.md → Curated core](../ui/patterns/actions-menu.md#curated-core)),
  and the story-leave modal names it as the exit from App Settings or
  the hub that guards itself
  ([principles.md → Affordance loci](../ui/principles.md#affordance-loci)).
  No milestone or slice builds it: Milestone 7b's Slice 7b.4 lists it as
  out of scope. Since Slice 7.15 the menu's `beforeLeaveStory` prop and
  each in-story route's `guardLeave` stay wired for it, and no entry
  calls them (2026-12-14). App Settings, canon's named case, passes
  `beforeLeaveStory={null}` (`app/settings/index.tsx`), so the kept
  wiring doesn't reach that case at all. Until it's built, App Settings
  with diagnostics off opens an empty Actions menu, on "No actions
  match." with nothing typed: `Open App Settings` is absent on its own
  surface and the hub entry with the gate off, where
  [actions-menu.md → Surface coverage](../ui/patterns/actions-menu.md#surface-coverage)
  has `Return to Library` as that menu's one entry. **Settled by**
  routing it to a milestone, or removing the prop until the entry is
  built. Routed here by the developer from the triage inbox (2026-12-20): the vault parent shell is the next app-level surface with the same exit. The Actions menu's `beforeLeaveStory` prop stays wired until the entry is built.

**Gates.** M7 (settings surfaces translation toggles).

**Scope: out.** Outage-mode fallback (parked); translation-miss
persistence table (parked); user-controllable narrative language
(parked); translation wizard (parked); vault import/export at
vault level (parked).

---

### M9 — Storybook + per-surface visual polish + ship gate

**Goal.** Every shipped UI compound has a Storybook story; every
shipped screen has had its per-surface visual identity audit
(replace remaining "deferred to visual identity" notes with final
glyphs / spacing / accents). Full backup + export round-trips
work. v1 ships.

**Why now.** Storybook feature components were gated on visual
identity foundations landing; that gate is met as of 2026-05-01
per
[`ui/foundations/sessions.md`](../ui/foundations/sessions.md).
The per-surface VI audit can only happen once the surface exists.
Backup + export round-trip is the highest-value ship-blocker that
isn't a per-feature concern.

**Likely slices.**

- M9.1 — Storybook story-coverage CI gate (asserts every
  compound has a story). Stories themselves ship per-compound
  inside the milestone that introduces each compound; this slice
  catches gaps + lands the gate.
- M9.2 — Per-surface visual identity audit: each screen reviewed
  against shipped foundations (`ui/foundations/`); final glyph
  picks, spacing finalization, accent application, monochrome
  wireframe holes filled.
- M9.3 — Backup pipeline: `VACUUM INTO` snapshot + failsafe JSON
  dump + restore + App Settings Data tab wiring (including the
  key-leak `AlertDialog` moved here from M7.6, and the actions'
  disable while a story under App Settings is generating, per
  [`app-settings.md → During a run`](../ui/screens/app-settings/app-settings.md#during-a-run)). Asset trash-can sweep
  - orphan GC boot-time
    passes per
    [`data-model.md → Assets`](../data-model.md#assets-images--future-media)
    (prevents disk leaks from rolled-back / branch-deleted asset
    rows). First sub-design pass: backup / export packaging shape
    (JSON sidecar location, asset base64-inline vs sidecar) per
    [`parked.md → Backup / export packaging shape`](../parked.md#backup--export-packaging-shape).
    Slice-authoring note: when refcount-driven trashing lands (here
    or an M4 precursor), it must hook the **story-delete cascade
    path** — M2.4's `deleteStory` bulk-removes `entry_assets`
    junction rows without trashing the now-orphaned `assets`, and
    `stories.cover_asset_id` needs clearing on story delete — not
    just the standalone entry/branch delete arms, or deleting a
    story with attached assets or a cover leaks blobs (surfaced by
    Slice 2.4; no live impact before stories carry assets). The count
    spans every story, `entry_assets` rows and `cover_asset_id` both,
    since a story duplicate (M6.6) shares its source's assets: a delete
    that trashes on its own story's count alone would trash an image the
    copy still shows
    ([`data-model.md → Assets`](../data-model.md#assets-images--future-media)).
    The branch-delete arm is this slice's too: Slice 6.6's branch delete
    removes the branch's `entry_assets` rows and trashes nothing (the M6
    promotion, 2026-11-22: nothing writes `assets` yet, so nothing could
    leak before this lands).
- M9.4 — Per-story export `.avts` envelope; per-story import
  `.avts` (story list `[Import story…]` affordance routes through
  the `ImportDialog` compound, built in foundations and first
  wired at M4.6); cross-version
  resilience. Bulk-import embed batching with progress UI for
  `.avts` import and DB-migration paths per
  [`memory/retrieval.md → Compute lifecycle`](../memory/retrieval.md#compute-lifecycle)
  (naive 100k rows would take ~16 min). The envelope carries each
  chapter's `close_report`: M5 names the column in the export manifest
  and exports nothing.
- M9.5 — Cross-platform parity smoke (Linux desktop + Android),
  performance budget audit,
  accessibility audit
  ([`accessibility skill`](./conventions.md) checks).
- M9.6 — v1 ship: changelog, release notes, distribution
  packaging; **app icon + splash screen** replacing Expo
  placeholders (per
  [`tech-stack.md → Pre-launch polish`](../tech-stack.md)).

**Parallel paths.** {M9.1} || {M9.2} || {M9.3, M9.4} || {M9.5};
M9.6 gates on all. M9.3 → M9.4 stays sequenced: the packaging-shape
sub-design pass in M9.3 decides asset handling the `.avts` envelope
inherits.

**Slice-authoring notes.** M9.2 shards naturally per screen-group —
author it as 2–3 slices so the audit spreads across contributors
instead of serializing on one.

Carried deferrals, routed out of [`triage.md`](./triage.md)
(2026-08-18, 2026-09-13 and 2026-09-23), verified against the code first. Several
are a11y-contract rather than visual, so M9.2's audit has to widen
past glyphs and spacing to own them — or they need a slice of their
own.

- **M9.1 — The component inventory is missing about 70 shipped
  components.** `docs/ui/component-inventory.md` has no rows for
  `components/story-settings/` or `components/embedder/`, and a
  name-match sweep on 2026-09-23 found most of `reader/` (7 of 7),
  `wizard/` (23 of 23) and `story/` (6 of 7) absent too, plus four
  `plot/` pieces, about seven `compounds/`, two `shells/` and two `ui/`
  (`Banner`, `KeyboardInsetColumn`). Shipped rows are added by hand when
  a component ships, so these are the ones that skipped the step.
  Backfill in one pass, and consider an inventory-versus-filesystem
  check beside this milestone's story-coverage gate so the list stays
  whole. Raised 2026-09-14 by Slice 4.4; widened 2026-09-23. Still missing at Milestone 7's close (2026-12-20, folded in from the triage inbox): `EmbeddingModelsPanel`, `EmbedderDefaultCard`, `RemoveLocalModelDialog` and `ExpandableRow` in `components/compounds/`, beside `DialogKeyboardFrame`, `SceneEditForm`, `WorldTimeEditForm`, `RichEntryContent`, `ActionsMenuRow` and most of Milestone 7's domain compounds (App Settings panels, onboarding steps, embedder dialogs, Story Settings panels).
- **M9.2 — `disabledReason` never reaches the accessibility tree on web.**
  `Button`, `SwitchRow`, `swap-dialog`'s `CandidateRow` and
  `ColorPicker` all pass the reason to `accessibilityHint`, which RN
  Web drops outright — probed in Chromium, a disabled `Button` carries
  no `title`, `aria-describedby` or `aria-label` of its own. The web
  tooltip works (the `ReasonTooltip` ancestor is reachable by
  hit-test from every point on the control, verified), but an ancestor
  `title` is not a dependable accessible-description source, so screen
  reader users get "dimmed and unavailable" with no reason. Button's
  own prop doc claims both channels; on web only the tooltip half is
  true. RN Web does forward `aria-describedby` (verified), so the fix
  is a visually-hidden reason node plus `useId` in the shared wrapper —
  modest, but it needs a hidden-text primitive the repo lacks and it
  changes a shared UI contract, so it wants a design pass rather than a
  drive-by. Cross-cutting: every `disabledReason` consumer, present and
  future. Predates M3.7b; surfaced by the M3.7b review (2026-08-01).
  On native the reason shows nowhere, `ReasonTooltip` being a no-op there,
  unless a host writes a visible line under the button, as `ReasonButton`
  does at eight call sites in six files; the same pass decides whether every disabled button shows one
  ([Slice 5.10 → Implementation notes](./milestones/05-chapters-chapter-close/slices/10-two-starts.md#implementation-notes)).
  The same pass owns focus: RN Web maps `disabled` to the native
  attribute, so a control that disables under focus drops it to
  `<body>` (`Button`'s `loading`, History's `Load more`;
  [lesson](./lessons-learned/rnweb-disabled-under-focus-blurs.md)). A
  focusable `aria-disabled` control without native `disabled` would
  keep focus and carry the reason, but contradicts
  [`color.md → Disabled`](../ui/foundations/color.md#disabled)
  ("disabled controls aren't focusable"), so it's a developer call.
  Widened from triage 2026-10-09. Run-locked text fields fare worse:
  World's and Plot's `Input` and `Textarea` fields
  (`components/world/detail/fields.tsx`, `awareness-editor.tsx:148`)
  and the Chapter Timeline card's take the gate reason only as a bare
  `accessibilityHint`, with no `ReasonTooltip`, so on web it reaches
  neither a tooltip nor the accessibility tree. Widened from triage
  2026-11-07, raised by Slice 5.7's doc review. The reader's `Deep` box
  (`components/reader/deep-check.tsx`) loses more than a reason: what it is
  for is a hint too, so while it is live a screen reader on desktop hears
  the one word (Slice 7b.9's review, 2026-12-28). Four more controls
  hand-roll a web `title` behind a conditional wrapper, which remounts
  the control as the reason appears, and give native no reason at all:
  the toolbar's search `Input` (`components/compounds/toolbar.tsx`),
  two in `components/compounds/calendar-picker.tsx` (the `Edit in Vault`
  `TextLink` and the wrapper around its select), and the import
  dialog's clipboard `SourceButton`, which takes a reason but doesn't
  pass it to `Button`. The Actions menu's rows show the native line
  (`components/compounds/actions-menu-row.tsx`). Widened from triage
  2026-11-21. The Timeline's delete confirm and the reader's rollback
  confirm show no native line either, though the re-run confirm on the
  same flow does; about 26 plain `Button` sites with a reason render
  natively (counted 2026-11-22). Inside the reader's DOM component
  (`components/reader/reader-document.tsx`, `'use dom'`) Android runs
  RN Web, so the entry card's reasons reach neither a hint nor a line
  there, and `ReasonButton`, which draws its line only off web, can't
  help. Widened from triage 2026-11-22, raised by Slice 5.13's
  reviews. Story Settings · Memory's embedder actions (Slice 7.16) rely
  on their disabled reasons, and with a failed listing at zero stale
  rows the re-index reason is canon's only signal, so on native nothing
  visible says why `Re-index this story now` is disabled (only a
  screen reader's hint), and on web only the tooltip; its plays assert
  the tooltip `title`, as `button.stories.tsx` does. Widened from
  Slice 7.16's review (2026-12-15). Folded in from the triage inbox (2026-12-20): the swap dialog's candidate disabled by a failed probe (PR #888) and `ProviderModelPicker`'s trigger carry their reasons the same way. RN Web 0.21.2 forwards `aria-describedby` but not `aria-description`, so the described-by route is the one that can work.
- **M9.2 — Emoji stand in for icons across the app; sweep and replace.**
  User-facing chrome carries literal emoji and glyphs where the
  design system has an icon primitive — `✨` prefixes every AI-assist
  heading and several trigger labels, `⭐ Set as lead` and the
  `▼ More options` / `▼ Visual` disclosures are specced as glyphs in
  `wizard.md`, and arrows like `→` are baked into locale strings
  (`common:calendarPicker.manageInVault`, and entries across
  `settings`, `embedder`, `landing`, `reader`). Emoji render
  inconsistently across platforms and font stacks, cannot be themed
  or sized with the rest of the chrome, and land inside translatable
  strings where they are not translatable content. Sweep `components/`,
  `app/`, and `locales/` together: replace with `Icon`/`IconAction`
  where the glyph is decoration or an affordance, keep it only where
  it is genuinely textual. Canon in `wizard.md` specifies some of
  these as glyphs, so amending the doc is part of the work rather
  than a follow-on. Raised 2026-08-11.
- **M9.2 — `Select`'s dropdown trigger drops the current value from its
  accessible name once `label` is set.** `@rn-primitives/select`
  forces `role="button"` on the web trigger, overriding Radix's
  `combobox`, so the element carries no value semantic at all — the
  selected option reaches assistive tech only as the trigger's text
  content. Adding `aria-label` (the fix for triggers that renamed
  themselves on every pick) then suppresses that content: the month
  picker in `tier-tuple-input.tsx` announces "Month, button,
  collapsed" and never "January". Neither state is complete —
  before the label there was a value and no field identity, after it
  there is identity and no value. Reviewed and deliberately kept as
  identity-only: the value is one open away (Radix renders options
  with `role="option"` / `aria-selected` and focuses the selected one),
  while identity is unrecoverable because `FormRow` renders its label
  as plain `Text` with no `htmlFor` / `aria-labelledby`. The real fix
  is a `combobox` role on the trigger, where content is read as the
  value beside the label. Plausible-but-unverified path: the web build
  destructures `role: _role` out of the trigger's props and hardcodes
  `role='button'`, so a `patches/` one-liner deleting that destructure
  would let a caller-supplied `role="combobox"` through — nobody has
  applied or tested it. Applies to every `dropdown`-mode `Select` that
  carries a `label`. Raised 2026-08-13. The Diagnostics Hub's closed tab
  Select says "Diagnostics tab" while it shows "Call log", so voice
  control by the visible text fails too; `MultiSelect`'s trigger names
  both (`Source: 3 of 8`). Heard with TalkBack at Slice 7b.4's review
  (2026-12-24): the tab Select reads "Diagnostics tab, Combo Box".
- **M9.2 — Select's radio groups don't follow the keyboard on web.**
  `components/ui/select.tsx` builds its segment and radio-row branches on
  `@rn-primitives/radio-group`, whose web side relies on Radix's roving
  focus. RN-Web drops the `data-radix-collection-item` attribute Radix
  finds its items by. Probed on the collision dialog's mode picker (a
  segment): the group is a stray tab stop and an arrow key moves focus
  without checking anything. The radio-row branch uses the same
  primitive and wasn't probed. 4.2c's collision dialog handles Space,
  the arrows and the single tab stop itself for its stacked radios.
  Found in 4.2c's slice review (2026-10-07). The mechanism was verified
  from library source on 2026-10-09: with the attribute gone, Radix's
  collection sorts every item at index -1 and falls back to insertion
  order, which re-shuffles on each render, so arrow targets come out in
  arbitrary order, and the root's roving `tabIndex` is the stray stop.
  The symptom is unreconciled: by that trace an arrow-driven focus still
  checks the radio (Radix's `onFocus` clicks it, and RN-Web's responder
  turns the click into `onPress`). Untested candidate fix:
  `dataSet={{ radixCollectionItem: '' }}` on each item, which RN-Web
  writes as the attribute; if it holds, the collision dialog's own
  roving focus can go. Every segment and radio-row `Select` is affected.
  Routed from triage 2026-10-09.
- **M9.2 — In-flow listboxes have no roving focus.** Two pickers render
  their options in the page rather than in an overlay with a search
  field: `ProviderInlinePicker`
  (`components/compounds/provider-model-picker.tsx`, the composer's
  `Under:`) and the close modal's end picker
  (`components/chapters/close-chapter-modal-view.tsx`). Every option is
  its own tab stop in both. The provider picker takes no arrow keys and
  ignores Space (RN-Web presses on Space only for `<button>` and
  `role="button"`); the end picker handles the arrows, Home, End and
  Space itself. `SearchableOverlayList` is no model for them: its search
  input keeps focus and points at rows through `aria-activedescendant`.
  The in-repo roving shape is `useChoiceKeys` in
  `components/compounds/collision-resolve-dialog.tsx` (one tab stop on
  the selection, arrows, Space), which the radio-group entry above also
  wants, so one roving-focus hook would serve all three. `docs/ui` has
  no keyboard rule for an in-flow listbox; the pass writes one. Routed
  from triage 2026-11-21, raised in 5.10's PR 2 review.
  `MultiSelect`'s rows belong here too: each is its own tab stop and
  handles Space alone, where
  [`multi-select.md`](../ui/patterns/multi-select.md)
  says the arrow keys move the row focus. Found by reading in the
  2026-12-29 triage pass.
- **M9.2 — Focus-ring canon drift.** Routed from triage 2026-10-09,
  corrected 2026-12-24.
  [`color.md → Focus`](../ui/foundations/color.md#focus) draws a 2px
  solid ring with no offset, inset on a list row, and no usage under
  `components/` has an offset. What still differs:
  - Two other lines of `color.md` keep the offset it once had:
    [Non-text contrast](../ui/foundations/color.md#non-text-contrast-wcag-1411)
    leaves the ring × accent pair out of the audit because of a
    "positive `outline-offset`", and `focusRing`'s derivation speaks of a
    "2px offset recipe". Correct both, and decide whether the pair needs
    an audit now that the ring touches the fill. Found in Slice 7b.4
    (2026-12-23).
  - `Region` and `StatusRow` in
    `components/world/overview/overview-parts.tsx` have no focus ring.
    They carry no `outline-none`, so they likely show the browser's
    default outline: off-token rather than absent (not checked in a
    browser). Raised in 4.5b's review, 2026-10-09.
  - The form controls use shadcn's 3px half-alpha ring (switch,
    checkbox, `Select`'s segment and radio rows, step frame, picker
    field, input, textarea, tag input). Unify them with the recipe.
  - On a Diagnostics Hub row that is open, the ring sits on the header's
    `--tint-hover` over `--bg-raised` and falls under the 3:1 floor:
    2.76:1 in default-dark, and hovered 2.18:1 there and 2.89:1 in
    catppuccin-latte. Computed from the theme registry at Slice 7b.4's
    review (2026-12-24).
- **M9.2 — `ImporterMenu` is a Popover on phone.** (2026-09-11)
  [`world.md → Mobile expression`](../ui/screens/world/world.md#mobile-expression)
  wants a short Sheet on phone but it's a Popover at every size. The
  surface binding it cites has no `ImporterMenu` row, so that sentence
  is the only canon. Slice 4.6 was to re-plumb the menu to host
  `ImportDialog`; a Sheet there makes it the third caller of the phone
  wrap, which is the extraction trigger in
  [the parked tier-wrap entry](../parked.md#duplicated-desktop-popover--phone-sheet-tier-wrap).
  The controlled-open seam drives the trigger ref, so a Sheet needs it
  re-plumbed. Moved from Slice 4.6's Open questions (2026-10-07): 4.6
  did not touch `components/compounds/importer-menu.tsx`. Verified
  2026-10-09: the third-caller claim doesn't hold, since `OverflowMenu`
  already splits Popover and Sheet by tier with its trigger inside the
  Sheet's root and no wrapping View, so the parked trigger isn't
  reached; model the Sheet on `OverflowMenu`. `From JSON file…` opens
  `ImportDialog` in the same press, the native Dialog-under-Sheet case
  in M9.5 above, so this lands after that fix. Decided 2026-10-09
  (developer): build the Sheet per canon, in the World / Plot shard,
  with the shared row below. Routed from triage 2026-10-09.
- **M9.2 — `Popover` has no controlled `open`, so its controlled consumers each
  sync it by hand.** `@rn-primitives/popover`'s Root takes only
  `onOpenChange`, so `ImporterMenu`
  (`components/compounds/importer-menu.tsx:78-83`) and Slice 7.4's add
  picker (`components/app-settings/add-provider.tsx`) each drive the
  popover from their `open` prop through the trigger ref's `open()` and
  `close()`, with their own echo handling. A third controlled menu
  would copy it again. Found by Slice 7.4's review simplifier
  (2026-12-06). **Settled by** a controlled `open` on
  `components/ui/popover.tsx`'s `Popover`, then dropping both copies. Routed from the triage inbox (2026-12-20) beside the `ImporterMenu` bullet above, which re-plumbs the same seam. A third shape exists: `SearchableOverlayList`'s `PopoverControlledBridge` drives the root context directly. On native the Portal renders nothing until the trigger is measured, so a shared controlled `open` must go through the trigger handle. No user-visible bug.
- **M9.2 — Three hand-copied menu-item rows.** (2026-09-22)
  `ImporterMenuItem` (`components/compounds/importer-menu.tsx`),
  `OverflowMenu`'s `MenuItem` (`components/compounds/overflow-menu.tsx`),
  and the cast-list inline row (`components/wizard/cast-list.tsx`) each
  reimplement the same pressable-row shape. Their disabled naming was
  aligned to `label, reason` on 2026-09-23, but the shapes still
  differ: only the first two have a disabled state. `StoryCard`'s own
  row, a fourth, went when its `⋯` moved onto `OverflowMenu`
  (2026-11-26). Extracting one shared
  `MenuItem` belongs with the `ImporterMenu` Sheet above. The rows' role
  stays with
  [Nested dialog roles in Popover](../parked.md#nested-dialog-roles-in-popover).
  Moved from Slice 4.6's Open questions (2026-10-07). More drift,
  verified 2026-10-09: only `ImporterMenuItem` has the pointer-events
  disabled guard, only `OverflowMenu`'s row shows its reason inline on
  native (`ReasonTooltip` does nothing there), and destructive styling
  and `description` each live in one row. So on an Android phone a
  disabled World or Plot `[+]` row shows no reason. Routed from triage
  2026-10-09.
- **M9.2 — Two save-confirm dialogs repeat one shell.** `RowConfirmDialog`
  (`components/compounds/row-save-session-chrome.tsx`) and Story
  Settings' `DefinitionalChangeDialog`
  (`components/story-settings/definitional-change-dialog.tsx`) build
  the same AlertDialog: a dismiss that cancels unless the write is
  running, Cancel disabled while saving, a plain confirm button rather
  than `AlertDialogAction` so it doesn't also fire a cancel, and the
  bullets inside the description so screen readers announce them. A
  compound in `components/compounds/` taking the title, lines, items
  as `ReactNode`, confirm label, `saving` and `onAnswer` would serve
  both; it simplifies anything only once Story Settings adopts it.
  `delete-confirm-dialog.tsx` shares only the bullet rendering. Raised
  2026-10-15 by the retired and disabled places slice review's
  simplifier pass. Routed from triage 2026-10-25.
- **M9.2 — Five dialogs write out the same inline status and alert lines.**
  The blocked or refused line (`role="status"`) and the failed line
  (`role="alert"`, `accessibilityLiveRegion="assertive"`, `text-danger`)
  repeat in `branch-delete-confirm.tsx`, `duplicate-story-dialog.tsx`,
  `branch-create-modal.tsx`, `scene-edit-form.tsx` and
  `world-time-edit-form.tsx`. A shared compound in
  `components/compounds/` would keep their roles and live regions in
  step; it touches files outside any one slice. Found by Slice 6.6's
  slice review (2026-11-26).
  Narrower than filed, verified on routing: only `branch-delete-confirm`
  and `duplicate-story-dialog` match. `branch-create-modal` puts its
  blocked line and its failed line in one assertive `role="alert"`, the
  blocked one muted, where the other two give a blocked reason
  `role="status"`; that disagreement needs a call before a compound
  can serve all three. `scene-edit-form` and `world-time-edit-form` are
  inline forms with alert lines only, at `xs`. Routed from triage
  2026-11-26.
  Widened from triage 2026-12-20: on Android these lines don't announce
  at all. Twelve status and alert regions sit on a layout-only `View`
  with no `collapsable={false}`, which Fabric flattens away (see
  [Android flattens a live region off a layout-only `View`](./lessons-learned/android-flattens-live-regions.md)):
  `remove-local-model` (2), `scene-edit-form`, `world-time-edit-form` (2),
  `swap-preflight-notice` (2), `branch-create-modal`,
  `branch-delete-confirm` (2) and `duplicate-story-dialog` (2), by the
  pass's scan of the code (not run under TalkBack). They also mount
  together with their text,
  which announces nothing even on a kept view, so the shared compound
  wants one always-mounted region whose text changes. The memory banner's
  and save bar's regions were fixed in the same pass.
  Widened again from triage 2026-12-29: an emptied list isn't announced
  either. When a search or a filter hides every row, the line that says
  so has no live region: `ModuleList` (World, Plot and the reader's rail),
  the story list, the History tabs, the Providers model list,
  `EmptyState`, `FilterEmptyState` in the hub, `SearchableOverlayList`'s
  empty line and the model picker's. The same always-mounted region
  serves them. It must not wrap `FilterEmptyState`'s buttons, which an
  atomic region would read out too. Found at Slice 7b.4's review
  (2026-12-24), by reading.
- **M9.2 — `Toolbar.Search` names its input by the placeholder alone.** On
  web that is its accessible name and stays one once text is typed. On
  Android the placeholder is only a hint, with no `content-desc`; it stays
  on the node after typing, and whether TalkBack still speaks it then is
  the open question. A label with the same words could make it say them
  twice. Found at Slice 7b.4's Android check (2026-12-24). **Settled by** a
  TalkBack listen on a toolbar's search with text in it: spoken, and there
  is nothing to do; silent, and the input in
  `components/compounds/toolbar.tsx` takes
  `accessibilityLabel={placeholder}`. Routed from triage 2026-12-29.
- **M9.2 — `PlacementPicker` copies `EntityPicker`'s row markup.**
  `PlacementPicker` (`components/world/detail/placement-field.tsx`)
  copies `EntityPicker`'s row markup; sharing it means exporting a row
  component from `components/compounds/entity-picker.tsx`. Raised
  2026-10-24 by the AI writer map's slice review. Routed from triage
  2026-10-25.
- **M9.2 — Link-shaped actions disagree on focus ring and tap floor.**
  Links draw `TextLink` or `InlineLink` (`components/ui/`). Three actions
  drawn like links are left: `TextToggle`
  (`components/compounds/entry-card-system.tsx`), a toggle with its ring
  on the inner text and its phone floor in padding cancelled by margins;
  `Set as lead` (`components/reader/peek/peek-head.tsx`), a
  dashed-underlined button with its own ring, `hitSlop` and, on phone,
  the head's height; and the reply's token count (`TokenText`,
  `components/compounds/entry-card-tokens.tsx`), a dotted-underlined
  toggle with its ring on the inner text and no phone floor. Sharing a
  primitive would change behaviour rather than dedupe, so it wants a
  call on one variant or two.

- **M9.2 — On web a click on plain text in a dialog strands Page Down.**
  Radix makes the content of a Dialog, an AlertDialog and a right-hand
  Sheet focusable, so a click on text inside gives it the focus, and
  Page Down and the arrow keys no longer reach a scroller within it. The
  onboarding card and the Diagnostics Hub have a cure of their own
  (`components/ui/focus-hand-off.ts`: focusable only while it holds the
  focus), which doesn't carry over: Radix's focus trap sets and relies
  on that box. In those two, the keys still do nothing between a lost
  focus and the next press. Measured on a static page in Chromium, not in a screen of
  the app. Found in the 2026-12-29 triage pass.

- **M9.2 — The web Dialog and AlertDialog never animate their close.**
  Both primitives carry `animate-fade-in` and nothing on exit, while
  [`motion.md`](../ui/foundations/motion.md) gives modal open-close
  `--duration-slow`; a modal vanishes in one frame on web at every
  close. A host that unmounts its dialog when it closes (the review
  window) would also need to stay mounted through the exit. Read, not
  run. Raised in the 2026-11-14 triage pass.

- **M9.2 — `ListRow`'s `aria-label` hides its channel content.** The
  row's `aria-label` replaces its child content, so status, lead and
  in-scene never reach screen readers. Only part of that is the label:
  the lead and status tags are text it hides, but in-scene and
  recently-classified are text-less visuals (an `aria-hidden` stripe
  and a tint), so dropping the label would not surface them. They need
  the hidden-text primitive the `disabledReason` entry above is
  missing. Dropping the label also breaks the E2E row locators, which
  match it as the exact accessible name. `ListRow` is pan-domain and
  canon never says what a row announces, so this wants a
  shared-contract design pass. Raised 2026-09-11 by Slice 4.1. Plot's
  rows add the same two classes: the when-marker and a thread's status
  and category are text `Tag`s the label hides, and a happening's ⊙
  common-knowledge glyph is text-less, so it joins in-scene and
  recently-classified in needing the hidden-text primitive. The row's
  `description` line (a happening's category, a lore excerpt) is not
  hidden: it rides beside the name as the row's description, through
  `describedBy` (`components/ui/accessible-description.ts`). Widened
  2026-09-22 by Slice 4.3. A selected row says nothing either:
  `aria-selected` on the row's `role="button"` is invalid ARIA on web
  (`components/compounds/list-row.tsx`, and the phone rail's categories
  in `components/reader/rail/rail-sheet-categories.tsx`), while native maps
  it to `accessibilityState.selected`. RN Web forwards `aria-current` and
  `aria-pressed`; `Chip` already uses the latter. The ⊙ glyph has had a
  label since 4.5b (`plot:commonKnowledgeMarker`, used by the peek), ready
  for the hidden-text primitive. Widened from triage 2026-10-09.
- **M9.3 — Picking System over an unregistered stored theme id writes
  nothing.** `ThemePicker` shows System for a `themeId` the registry
  lacks (`components/compounds/theme-picker.tsx`), and `Select` drops a
  pick equal to the displayed value (`changesOnly`,
  `components/ui/select-pick.ts`), so the unknown id stays stored.
  Nothing visible changes today: the root provider resolves an unknown
  id to the OS scheme's theme, as it does `'system'`
  ([`theming.md → Persistence`](../ui/foundations/theming.md#persistence)).
  The stored id matters only if a later build registers it, reachable
  by a restore from a newer build or a theme removed from the registry.
  Raised by review on Slice 7.9's PR (2026-12-13). **Settled by**
  `Select` taking a separate repeat-detection value, which
  `ThemePicker` sets to the stored id, or the picker writing `'system'`
  when the stored id is unregistered (never a silent write on mount). Routed from the triage inbox (2026-12-20): a restore from a newer build is how an unregistered id gets stored, so the fix belongs with restore.
- **M9.4 — A failed desktop save of an `.avts` file goes unreported.**
  On desktop and web, `saveJsonFile` (`lib/avts/save-file.ts`;
  `saveAvtsFile` is its typed wrapper) hands the file over as an anchor
  download and resolves at the hand-off. Electron then shows its own
  Save dialog, and `electron/` has no `will-download` listener, so a
  download interrupted after that dialog (an unwritable folder, a full
  disk) reaches neither a toast nor `app.row_export_failed`. A probe
  capture's export saves the same way, so the gap covers it too. The
  story export reuses this path with much larger files. Fix: a
  main-process `will-download` watcher reports an interrupted download
  to the renderer over a new `native:` channel, and the renderer toasts
  and logs the export's own kind (`app.row_export_failed`, or
  `app.probe_capture_export_failed` for a capture); the renderer
  download and the E2E's own `will-download` capture keep working.
  Cost: main, preload and both bridge-type copies, plus one renderer
  listener. Not verified: whether Electron shows any UI of its own for
  an interrupted download. Raised by Slice 4.6's review (2026-10-08);
  the developer accepted the gap until this slice.
- **M9.4 — Importing a story that is still on the machine collides on
  `branches.id`.**
  [`data-model.md → Backup & export format`](../data-model.md#backup--export-format)
  imports story-internal ids verbatim, `branch_id` included, but
  `branches.id` is a single-column primary key across every story
  (`lib/db/stories/stories.table.ts:39`). Re-importing your own export
  while the original exists, or receiving a shared story back, fails on
  that key. Import has to mint fresh story and branch ids and remap
  `branch_id` and `parent_branch_id`, the rule story duplicate takes
  (M6); row ids can stay verbatim under the composite keys. Not
  verified: whether `stories.id` is meant to import verbatim too, which
  canon doesn't say. Raised by the M6 readiness check (2026-11-21).
- **M9.5 — No navigation landmark anywhere.** No `navigation` landmark
  role exists in the app. Breadcrumb is the natural first one, but
  World renders two (the top-bar title and the sub-header), so a role
  on the primitive gives two identically named landmarks: each
  instance needs its own name, or only one takes the role. RN spells
  it `role="navigation"`, which renders a `<nav>` on web and does
  nothing on Android.
  [`mobile/platform.md → Accessibility`](../ui/foundations/mobile/platform.md#accessibility)
  already leaves landmark structure to the per-screen passes. Raised
  2026-09-11 by Slice 4.1.
- **M9.5 — Titles outside Story Settings aren't headings, and no rule
  sets their level.** Story Settings' panel and section titles became
  `Heading` level 3 on 2026-09-23 — a stand-in level, since the screen
  title above them is not a heading either. Elsewhere titles are plain
  `Text`: the screen titles in `app/settings/index.tsx`, `app/index.tsx`
  and `app/diagnostics/index.tsx`, `EmbedderDefaultCard`, `StoryList`,
  `SuggestionStrip`, `SettingsRecoveryScreen`, `WorldDetailPlaceholder`,
  and the Story Settings shell's rail group headers.
  [`mobile/platform.md → Accessibility`](../ui/foundations/mobile/platform.md#accessibility)
  says headings get the `header` role but no doc says which level a
  screen, panel or section title takes; settle that with the landmark
  entry above, then sweep. Raised 2026-09-14 for Story Settings;
  widened 2026-09-23.
- **M9.5 — Dialog titles aren't headings, and a dialog with no
  description warns.** `components/ui/dialog.tsx`'s `DialogTitle` has no
  heading semantics on web: rn-primitives renders `Title` as `Text`
  through `asChild`, and `AlertDialogTitle` is the same; `ReviewWindow`
  works around it locally. Settle the level with
  [Titles outside Story Settings](#m9--storybook--per-surface-visual-polish--ship-gate)
  above. Separately, a `DialogContent` with no `DialogDescription` raises
  Radix's "Missing `Description`" warning, ungated by `NODE_ENV`: the
  review window, the import and embedder-download dialogs, and the
  world-time and scene dialogs in `entry-card`, all above phone width
  (the review window's phone Sheet holds no Radix). The close modal
  renders its description only once its start query has loaded
  (`close-chapter-modal-view.tsx`), and Radix checks once at mount, so
  a cold open likely warns too (inferred, not run). Radix's opt-out,
  `aria-describedby={undefined}` on its Content, can't be reached:
  rn-primitives' web `Content` hands Radix's element only its focus and
  dismiss props. The choice is a real description per dialog or a
  hidden empty one. Raised in 5.11's review; routed from triage
  2026-11-14, whose pass fixed the same entry's raw × label. New
  instance (2026-11-26): the story list's Duplicate dialog
  (`components/story/duplicate-story-dialog.tsx`) warns on every open. New instance (2026-12-20, folded in from the triage inbox): `components/compounds/curated-model-picker.tsx` (Slice 7.8) renders no `DialogDescription` either.
- **M9.5 — `BranchDeleteConfirm`'s accessible description may run its lines
  together.** `components/reader/branch-delete-confirm.tsx:71-72` builds
  the AlertDialog's description from separate `Text` children, the
  second prefixed with `\n\n`, and Testing Library's accessible
  description joins such children with no space: seen on Slice 7.11's
  profile delete confirm, built from this template ("…profile.This
  can't be undone."). The branch confirm's plays match each line with
  `stringContaining` (`components/reader/branch-delete-confirm.stories.tsx:50-51`),
  so they pass either way. What a real screen reader says is
  unverified. Slice 7.11's two dialogs that copied the template now pass
  one joined string. Pre-existing. Found at Slice 7.11's review
  (2026-12-17). **Settled by** a screen-reader check on web and
  Android, then one joined string here too, or the template kept if
  readers pause between the lines. Routed from the triage inbox (2026-12-20) to the accessibility audit, with a correction: the run-together comes from `dom-accessibility-api`, which Testing Library uses (it trims each element's text and joins inline children with nothing between), so it says nothing about Chrome or TalkBack; RN Web's Text is `pre-wrap` and native Text keeps its newlines. The template is in seven dialogs (rollback, story-config recovery, close re-run, chapter delete, remove local model, re-index confirm, branch delete); one screen-reader check over it settles them all.
- **M9.5 — A removable `Tag`'s × likely misses the phone tap floor on
  Android.** [`chips.md → Tag`](../ui/patterns/chips.md#tag--pill-labeled-content)
  promises the × its own 44 px target. It is a 20 px circle with
  `hitSlop={8}`, 36 px on paper, and its parent is the bordered pill
  (about 22 px tall); React Native never lets slop reach past the
  parent's bounds, so on Android the target is probably the pill's
  height. Needs a device check first. If the clip is real, the call is
  taller removable Tags on phone (the wizard's cast and lore tag
  fields) or a lower promise in chips.md. Pressable pill bodies took
  `IconAction`'s visible + 2 × slop rule in the same pass, equally
  unverified on a device. Raised 2026-09-11 by Slice 4.1; split
  2026-09-13. Every other slop consumer shares the question —
  `Stepper`'s − / + and `ScreenShell`'s Back and Actions are
  `IconAction`s, and interactive `Chip` took 4 px a side on
  2026-09-23 — so check them in the same device pass. React Native
  0.83's Fabric unions a child's slop into an overflow-visible
  parent's `overflowInset`, which suggests the clip may not happen;
  if the device agrees, the "never lets slop reach past the parent"
  claim here and in `chips.md → Tag` is wrong.
- **M9.5 — `touch.md` says horizontal hit slop never overlaps in `gap-2`
  rows; `IconAction` can.** `docs/ui/foundations/mobile/touch.md:199-201`
  says horizontal slop stays bounded so adjacent controls in `gap-2`
  rows never overlap, but `components/ui/hit-slop.ts:17-35` gives
  `IconAction` sm and md 10 and 8 px of horizontal slop, more than half
  of `gap-2` (8 px). On native the gap is narrower still: NativeWind's
  rem is 14 px there, so `gap-2` is 7 dp and two neighbouring 4 dp chip
  slops overlap by 1 dp; the arithmetic in `hit-slop.ts:9-10` assumes a
  16 px rem. Slice 7.7 widened its own model row's `×` gap after an
  Android tap on a chip's edge removed the row. Found at Slice 7.7's
  review (2026-12-16). **Settled by** shrinking the slop, widening the
  gaps, or rewording the doc to what the code does. Routed from the triage inbox (2026-12-20) to the slop device pass above. Two more, tried on the emulator (2026-12-29): the Delta log's scope segment and its `Time` sort stand 7 dp apart and each reaches 4 dp out, so a tap 3 dp under the segment opens the sort. The tightest pair found: `components/reader/branch-navigator.tsx` puts Rename beside the destructive Delete at `gap-1` (3.5 dp on native) with 10 dp of side slop each. EntryCard's clusters render in RN-Web, which drops slop.
- **M9.5 — `IconAction`s in the reader document sit under the phone
  tap floor.** `IconAction` reaches 44 px through `hitSlop`, which
  RN-Web drops outright, so inside the reader document (Electron, and
  the Android WebView) an `EntryCard` icon button is only its visible
  box: about 22 px at compact density, measured in Storybook. That
  covers the action cluster's edit, regenerate, branch and delete
  buttons and a system entry's two copy buttons. No device check is
  needed, unlike the `Tag` item above. The card's text buttons
  (`Show all`, `Details`, the cut-off notice's fix) already pad to the
  floor on phone with margins that cancel the padding. Raised
  2026-10-27 by the held-text slice review.
- **M9.5 — `ListRow` and `Button` `sm` sit under the phone tap floor.**
  [`touch.md → Touch-target floor on phone`](../ui/foundations/mobile/touch.md#touch-target-floor-on-phone)
  pins a 44 px `min-height` on "any tappable list row", but
  `components/compounds/list-row.tsx` sets only `py-row-y-md` — no
  phone floor, where `OverflowMenu`, the cast list and `Select`'s
  phone rows each add `min-h-control-lg` on phone. `Button` `sm` is
  `h-control-sm`, 40 px at `regular`, with no slop. Measure a
  single-line World and Plot row on a phone before choosing a fix.
  Raised 2026-09-19 by Slice 4.4; split 2026-09-23.
  The same family, routed from triage 2026-11-26: **`Input` has no 44 px
  phone floor at `size="sm"`.** [`touch.md → Touch-target floor on phone`](../ui/foundations/mobile/touch.md#touch-target-floor-on-phone)
  floors phone form inputs at 44 px, through `--control-h-md` and a
  defensive floor at the input wrapper; `components/ui/input.tsx` maps
  `sm` to `h-control-sm`, under 44 px at the compact and regular
  densities, with no floor. The branch rename input was its only
  production `size="sm"` use and now sets its own 44 px floor on phone.
  Pre-existing substrate. Found in Slice 6.4's reviews (2026-11-24).
  Verified on routing: the defensive floor touch.md promises at the input
  wrapper doesn't exist at any size, so `md` and TagInput drop to 40 px
  under a compact density override, reachable since Slice 7.9 wired the
  density setting.
- **M9.5 — `FormRow`'s error line is announced to no one.**
  `components/compounds/form-row.tsx` renders a validation error as
  plain `text-xs text-danger` text below the control: no live region, and
  no `aria-describedby` or `aria-invalid` tying it to the control, so a
  screen reader meets it only by reading on. Canon's forms pattern says
  nothing either way. Whether each error is announced, tied to its
  control, or both, is the audit's call. Read from the code; raised by
  the 2026-11-26 triage pass. The probe's values panel
  (`components/diagnostics/probe/simulate/values-panel.tsx`) builds its
  rows by hand beside `FormRow`, and there too the range line beside a bad
  value is neither tied to its input nor announced. The input itself has
  `aria-invalid`, on web alone: React Native reads it nowhere, so TalkBack
  gets no invalid state. It sets its own 44 px floor on phone.
- **M9.5 — A phone Sheet opened over the reader's inline editor lands
  under its keyboard.** Canon says a sheet opened over an open keyboard
  dismisses it first
  ([`overlays.md`](../ui/patterns/overlays.md#sheet--keyboard-handling)),
  and `components/ui/sheet.tsx:390-399` does so through
  `dismissKeyboard()` before `present()`. On the slot AVD (Android 16),
  with an entry's inline editor holding the keyboard, tapping the
  branch chip opened the navigator Sheet under it: its rows sat under
  the keyboard and a tap landed on a key, until Back hid it. With the
  composer's keyboard up the same tap dismissed it as canon says.
  Inferred, not probed: the dismiss doesn't reach the input method of
  the reader's WebView document, so any phone Sheet opened from the
  reader during an inline edit (the chapter chip's too) would do the
  same. Found in Slice 6.4's device pass (2026-11-24).
  The mechanism, verified in code on routing: `dismissKeyboard`
  (`lib/keyboard/dismiss.ts`) calls react-native-keyboard-controller's
  `KeyboardController.dismiss()`, which acts only on the last focused
  native `EditText`; a WebView never sets it, so the call is a no-op and
  the sheet presents after the 400 ms deadline, over the keyboard (a tap
  on a key types into the open draft). A likely fix blurs the DOM editor
  first: a `blurEditor` on `ReaderDocumentRef`, registered as a keyboard
  releaser that `dismissKeyboard` calls. That the DOM blur hides the IME
  is inferred, so it needs the slot AVD. Routed from triage 2026-11-26,
  since only a device can check a fix.
- **M9.5 — Native initial-scroll-to-value has three residual gaps.**
  `SearchableOverlayList` (`components/ui/searchable-overlay-list.tsx`)
  holds its scroll-to-selection anchor until the user drags the list or
  types, as
  [its pattern doc](../ui/patterns/searchable-overlay-list.md) says. A
  wheel or trackpad scroll (DeX, ChromeOS) or a TalkBack scroll action
  never fires `onScrollBeginDrag` — React Native's `ReactScrollView`
  scrolls those without it — so the anchor survives and snaps the list
  back at the next viewport-height change, a keyboard show / hide or a
  resize. A close-then-reopen inside gorhom's dismiss animation carries
  the old anchor over only when the value was cleared or moved to an
  unlisted id in that window; otherwise the next open overwrites it.
  (That window may be gone: since 2026-11-22 the Sheet holds a reopen
  until the earlier dismiss has ended. Unchecked; noted by the
  2026-11-26 triage pass.) On
  a phone sheet with sticky section headers (`ProviderModelPicker`
  only), the target lands one header height, about 24 px, below centre:
  `VirtualizedSectionList` adds the header's height to `viewOffset`.
  Each fix is 5–15 lines; no Storybook play (web) or desktop E2E can
  reach them, so they want a device pass. Raised 2026-09-22 by Slice
  4.3; corrected 2026-09-23.
- **M9.5 — A phone Sheet row anchor can land off by a stale header metric.**
  `initialScrollRowId` on the phone Sheet
  (`SheetNativeList` in `components/ui/searchable-overlay-list.tsx`)
  still goes through `scrollToLocation`, whose sticky-header offset
  reads a header metric that can go stale after an index shift; the
  section anchor now lands from the cells' own layouts instead. Low
  impact on a fresh open. Found at Slice 7.14's device check
  (2026-12-18). **Settled by** the row anchor landing from the cells'
  layouts as the section anchor does. Routed from the triage inbox (2026-12-20): it is the same `scrollToLocation` path as the third gap above, so landing the row anchor from the cells' layouts closes both.
- **M9.5 — `SheetNativeList` carries the phone Sheet's whole scroll-anchor
  machinery inline.** `components/ui/searchable-overlay-list.tsx`
  passed 2,100 lines, about 250 of them Slice 7.14's section landing
  (`LayoutReportingCell`, the measured landing, the fallback warning),
  reworked across several device rounds. Splitting it isn't a safe
  behaviour-preserving change while no automated test runs the native
  Sheet's list. Found at Slice 7.14's review (2026-12-19). **Settled
  by** extracting the anchor logic into its own module once the native
  path has a test harness or a device check to hold it. Routed from the triage inbox (2026-12-20), with a correction: `searchable-overlay-list.sheet-anchor.native.test.tsx` (Slice 7.14) drives the section anchor through a fake `BottomSheetSectionList`, but nothing runs the row anchor or the real list, so the extraction belongs with the row-anchor fix above and its device check.
- **M9.5 — Native tablet pickers' popovers render screen-wide, not under
  their field.** Seen on `EntityPicker` at tablet tier (`wm density 200`
  on the phone AVD): the popover starts at x=0 and covers the list pane.
  Anchoring is not the cause — the rn-primitives native `Portal` renders
  nothing until the trigger is measured. The likely cause is width:
  native `matchTriggerWidth` sets only `minWidth`, so the auto-width
  content grows to its `w-full` rows and search input, which resolve
  against the window, and rn-primitives then clamps `left` to 0. If so,
  every `matchTriggerWidth` consumer shows it on native tablet
  (`EntityPicker`, `EntryRefPicker`, `ProviderModelPicker`,
  `CalendarPicker`) while fixed-width menus (`ActionsMenu`,
  `PresetBrowser`) don't; comparing the two on the AVD settles it. The
  fix is likely a `width` equal to the measured trigger floored as on
  web, about three lines. Cosmetic: the phone Sheet and desktop are
  correct. Raised 2026-09-22 by Slice 4.3; reframed 2026-09-23.
- **M9.5 — A tablet Select's popover ignores the keyboard.**
  `components/ui/select.tsx:250-262` sizes and places the native
  popover against the window and safe-area insets, and rn-primitives
  positions it against the screen, so in a dialog whose field holds the
  keyboard (Duplicate story's Name, the tablet Edit-time dialog's Year)
  its options can land under the keyboard. Not reproduced on the slot
  AVD at tablet density with a three-option list. Older than Slice 7.8,
  whose `zIndex` 60 is what makes these popovers visible inside
  dialogs. Found at Slice 7.8's review (2026-12-07). **Settled by**
  sizing against the keyboard, or closing it as the phone sheet does. Routed from the triage inbox (2026-12-20) beside the tablet popover pass above. Of the two settles, closing the keyboard detaches the popover: the dialog's keyboard frame grows back as the keyboard hides, moving the trigger after it was measured, so sizing against the keyboard is the safe one. `SearchableOverlayList`'s tablet popovers likely share it.
- **M9.5 — A bottom `Sheet` closed or unmounted while it is still
  presenting can stay mounted.** Probed in the Storybook browser runner
  on 2026-09-23. After a normal close the primitive's content leaves the DOM about
  690 ms later, when gorhom's dismiss animation ends. (A close sent
  before gorhom finished presenting was dropped, and one sent before it
  mounted blocked the next open; since 2026-10-09 the primitive holds
  such a close until the sheet settles, and since 2026-11-22 a reopen
  sent while it dismisses waits for the exit.) But
  `OverflowMenu`'s phone sheet kept its rows mounted and on screen for
  3 s after both an item pick and a disable-close, three runs of three,
  while its trigger reported `aria-expanded="false"`. `sheet.tsx`
  defers `present()` a tick and calls `dismiss()` only once it has
  presented, so a `dismiss()` landing mid-present-animation is the
  likely gap; plays assert dismissal through the trigger's
  `aria-expanded` meanwhile. Check a narrow Electron window and Android
  first — a menu sheet left on screen after picking an item would be
  user-visible. Raised 2026-09-22 by Slice 4.3; probed 2026-09-23.
  A host that unmounts before the opening slide has started, in the
  first tens of milliseconds, leaves the Sheet up too: `sheet.tsx`
  dismisses nothing on unmount, so this holds for every consumer. In the
  Diagnostics Hub it takes a row leaving the list right after the tap
  that opened its Sheet. Timed on web, where a close 100 to 400 ms into
  the slide worked; native not tried. Found in Slice 7b.4 (2026-12-24).
  **Settled by** `sheet.tsx` taking down a modal that unmounts before it
  has animated.
- **M9.5 — Native tablet pickers render every row unvirtualized.**
  `SearchableOverlayList` sends its dialog shape to the inline native
  list off phone (`RowList variant={isPhone ? 'sheet' : 'inline'}`), a
  plain gesture-handler `ScrollView`. On an Android tablet or an
  unfolded Fold, `EntryRefPicker` then mounts every entry on the branch,
  `ProviderModelPicker` every model of every catalog (hundreds on
  OpenRouter) and loses its sticky provider headers, and `EntityPicker`
  every entity — on each open. The popover is portaled to the root
  `PortalHost`, so the nesting reason that keeps the inline combobox off
  `SectionList` doesn't hold, and
  [the pattern's implementation notes](../ui/patterns/searchable-overlay-list.md#implementation-notes)
  expect `SectionList` there. Porting it means porting the
  initial-scroll anchor too, roughly 40–80 lines. Not measured: profile
  an open on a mid-range tablet first. Raised 2026-09-22 by Slice 4.3;
  widened 2026-09-23.
- **M9.5 — The retrieval pass has never been measured on mobile.** Every
  figure in
  [`retrieval.md → Per-turn cost budget`](../memory/retrieval.md#per-turn-cost-budget)
  is desktop. The only mobile evidence is the PoC's per-query KNN
  numbers, which predate the shipped pass — that PoC issued three KNN
  queries against one family, where the pass issues fifteen across five
  plus a by-id vector fetch. The ranker alone has run there: Slice 7b.8
  timed a deep replay, all five types over 1,070 rows at 768
  dimensions, at 3.7 to 4.0 s on the Android 16 emulator. That was with
  `mmrRank` still proving both lengths in each pair, two thirds of a
  pair's work; it proves each once since the 2026-12-29 triage pass. A
  few seconds don't dominate a narrative call measured in tens of
  seconds, but they aren't small, a phone's figure is unknown, and the
  rest of the pass, its KNN queries and its reads, has never run on a
  device. None of it can be settled from a desktop runner. `bench/retrieval-cost.test.ts`
  is the harness to port. Owner is whoever does Android bring-up;
  desktop is v1 prod alongside it. Re-derived from the M3.4 MMR entry
  (2026-08-08), whose desktop half is now canon.

- **M9.5 — Reversal selection decodes every delete payload.**
  `loadHeldRows` in `lib/actions/delta/held-rows.ts` filters on
  `op = 'delete'` and JSON-decodes every delete payload each time a
  reversal set is selected: every CTRL-Z, redo, prose edit, rollback
  and its preview, abort and boot recovery. The only `deltas` indexes
  are `(branch_id, log_position)` and
  `(branch_id, target_id, log_position)` (`lib/db/system/system.table.ts`,
  migration `0001_striped_prism.sql`), and the log grows every turn
  (awareness bumps add update deltas). Not measured. A fix is a partial
  `(branch_id, log_position) WHERE op = 'delete'` index, measured on
  `pnpm bench:undo`. The reads by `action_id` (an abort's and boot
  recovery's group, CTRL-Z's head group, a re-run's journal group) scan
  without an index too, but cost 1.7 ms at 60k deltas on that bench
  (2026-11-22), and `deltas` takes no `action_id` index: settled by the
  2026-11-07 triage pass and again at Slice 5.13's planning. That pass
  also cut CTRL-Z's whole-log read, 187 ms at 60k, to its head group.
  Raised in the reversal-integrity PR's review (2026-10-05).
- **M9.5 — SQLite never gathers table statistics.** Nothing runs `ANALYZE` or
  `PRAGMA optimize` (`lib/db`, `electron/`), so the planner picks
  indexes without statistics. Measured while planning 4.2c's History
  link-row union: on a 30k-delta branch (node:sqlite, desktop) a
  History chunk takes about 9 ms because the union's OR keeps SQLite off
  `deltas_chain_idx`, and about 2 ms after `ANALYZE`. That's accepted
  for 4.2c. Running `PRAGMA optimize` at boot or on close is
  cross-cutting (desktop main process and the mobile expo-sqlite
  connection), so it's routed here rather than into the slice. Revisit
  if History or another log-shaped query feels slow on a long story,
  Android first. Found during 4.2c planning (2026-10-06). Once the
  History tab reused its link-end scan (#581), this is most of what is
  left: on a 30k-delta branch whose tab row has only old deltas, a
  first chunk or search keystroke still takes about 9 ms while the
  next chunk takes under 1 ms (`pnpm bench:history`). Re-measured
  2026-10-09 (Node 24.14, SQLite 3.51.2): first chunk 7.5–9.7 ms, search
  8.1–8.9 ms, next chunk under 1 ms. Plain `PRAGMA optimize` doesn't
  deliver the gain: its approximate statistics underestimate how many
  rows share a branch on `deltas_chain_idx`, and the chunk stays at
  8.5 ms. `PRAGMA optimize=0x10002` or a full `ANALYZE` brings it to
  about 1.2 ms, on a single-branch fixture. Two queries are written
  around the missing statistics (`lib/history/link-ends.ts`,
  `lib/retrieval/source-rows.ts`) and need their plans re-checked once
  statistics exist. Measure on one bench with the reversal-selection
  entry above, whose index migration shifts the same `deltas` plans.
  Routed from triage 2026-10-09.
- **M9.5 — The unfinished-run reads scan `pipeline_runs` whole.** The table
  has no index on `branch_id` (`lib/db/system/system.table.ts`), and
  nothing prunes finished rows short of a story delete, so it grows with
  every turn. `readUnfinishedRuns` (`lib/actions/delta/unfinished-runs.ts`)
  scans it per branch, the duplicate's check runs it twice per copied
  branch, and the duplicate's in-batch guard scans it once more. On a
  synthetic table the scan took 0.24 ms at 10k rows and 3.8 ms at 100k,
  so it passes 1 ms around 25–30k rows. A partial index on
  `pipeline_runs(branch_id) WHERE finished_at IS NULL` would make each
  read an index probe; it's a schema change, so it waits for an owner.
  Found during Slice 6.6.
  Re-measured with `pnpm bench:scan` (2026-11-27): 0.35 / 1.18 / 2.33 ms
  at 10k / 50k / 100k rows as shipped, 0.05–0.09 ms with that partial
  index, on a branch holding 1 / 3 / 5 unfinished runs. The duplicate's
  check reads once per branch, not twice; and the re-run journal's update
  by `action_id` (`lib/actions/delta/rerun-journal.ts`) is another
  whole-table scan the index doesn't help. Routed from triage 2026-11-26.
- **M9.5 — A vec0 read outside KNN scans the whole table.**
  `vectorsByIdQuery` (`lib/db/embeddings/knn.ts`) and the vector
  deletes (`deleteVecOps`, `deleteVecIdsOps`, `deleteBranchVecOps` in
  `lib/db/embeddings/ops.ts`) filter on `branch_id`, `model_id` and `id`;
  vec0 pushes none of them down outside a KNN match, so each scans every
  row at that dimension, every story's and every fork's copy. With the
  read branch held at 3,000 rows, 100 ids take 8.8 / 27.5 / 100.3 ms over
  3k / 15k / 60k rows, while one `pk =` read takes 0.01 ms
  (`pnpm bench:scan`, 2026-11-26). A read by `pk` would need every row in
  today's `pk` shape: rows from before the model joined it hold
  `branchId:id`. Forks add to the cost as well as the disk
  ([vec0 copy-on-fork storage](../parked.md#vec0-copy-on-fork-storage-optimization)).
  Raised by the 2026-11-26 triage pass.
- **M9.5 — `useRailData` runs in the uncompiled reader route.** The route
  re-renders on lore, thread, happening and chapter writes. Unmeasured.
  Options: each connected rail component calls `useRailData` itself,
  memoized, or a `useReaderRail(branchId)` hook. Raised in 4.5a review,
  2026-10-07. Verified 2026-10-09: the React Compiler bails on the route
  (listed in `scripts/compiler-bailouts.baseline.json` since 2026-09-24)
  over two `try … finally` blocks, and with those removed still bails
  on value blocks inside a try. A third option: a small provider that
  calls `useRailData` and wraps the shell's children, so its re-renders
  reach context consumers only; calling the hook in each consumer
  doubles the work on desktop, where the rail column and the peek both
  mount. Profile a classifier burst first. Routed from triage
  2026-10-09.
- **M9.5 — Route re-renders under a close.** A close's stamps and tool
  writes reach the reader route, on top of the classifier burst the item
  above profiles. Unmeasured, so a full close joins that profile.
  Moved here at M5's promotion (2026-11-01).
- **M9.5 — `useRowSignals` returns new `rowTints` and `inScene` identities on
  unrelated writes.** `hooks/use-row-signals.ts:107-131` changes them on lore,
  thread and entry writes, so rail lists re-render through a classifier
  burst; keep the old value when the contents are equal. Raised in 4.5a
  review, 2026-10-07. Verified 2026-10-09: `rowTints` is `useRailData`'s
  name for `recentlyClassified.rows`, rebuilt on any lore, thread,
  happening or entity write on any branch; `inScene` on entry and entity
  writes. `useRailData`'s own arrays change on the same writes, so this
  spares row-level re-renders only. One budget with the entry above.
  Routed from triage 2026-10-09.
- **M9.5 — A toast fired under a modal Sheet may be hidden from assistive
  tech.** (2026-10-09) Radix's `hideOthers` marks everything outside a
  modal Sheet `aria-hidden`, and the `Toaster` renders in-tree
  (`app/_layout.tsx:107`, `components/ui/toast.tsx:196`), so a toast
  fired while the peek drawer or another modal Sheet is open may sit
  under the scrim and go unannounced; the peek's `Set as lead` refusal
  toast is a new instance. Raised in 4.5b's review, 2026-10-09. Verified
  statically the same day, and wider: the `Toaster` renders nothing while
  empty and puts `aria-live` on each toast, so a Radix modal (Dialog,
  AlertDialog or right Sheet) that opens with no toast showing hides the
  app root, and a toast mounted after inherits it. An always-rendered,
  empty live region would be spared by `hideOthers`. The observation in
  [`parked.md → Why one role locator matched both Discard buttons behind an AlertDialog`](../parked.md#why-one-role-locator-matched-both-discard-buttons-behind-an-alertdialog)
  contradicts this; a browser probe (2026-10-21) sided with
  `hideOthers`: it marks the app root `aria-hidden` while a Radix
  dialog is open, a toast that exists before it runs stays announced,
  one mounted after is hidden, and on screen the toast sits under the
  scrim either way, since RN-Web's `z-index: 0` stacking contexts trap
  the `Toaster`. New instances: the rollback and regenerate
  `counts-changed` refusal toast, the deferral toast an interrupt fires
  before a refusal, and the deferral toast during Story-leave
  Cancel & leave while its confirm spins. The same trap contradicts
  [`toast.md → Z-index`](../ui/patterns/toast.md#z-index), which puts
  the `Toaster` (`z-[100]` in `components/ui/toast.tsx`) above Sheet and
  AlertDialog. Routed from triage 2026-10-09. A further instance
  (2026-11-26): the branch delete confirm lifts its overlay to zIndex
  110 over an open Popover (`AlertDialogContent`'s `aboveOpenPopover`),
  above the `Toaster`'s 100 even as `toast.md` has it.
- **M9.5 — A Dialog opened as a bottom Sheet closes may sit under its scrim.** On
  native, gorhom's sheets render above the app's `PortalHost`, and since 4.5a
  a closing Sheet's scrim keeps catching touches until its animation ends
  (gorhom's backdrop turns `pointerEvents` off only at index -1). A host that
  closes a Sheet and opens a Dialog in one press, like the phone
  `OverflowMenu`, would show the Dialog under the fading scrim for about
  250 ms and lose a tap in that window. Inferred from the code, not observed
  on a device. Raised in 4.5a's slice review, 2026-10-07. Wider, verified
  statically 2026-10-09: on native any Dialog opened over an open bottom
  Sheet renders under it, though
  [`layout.md → Stacking`](../ui/foundations/mobile/layout.md#stacking)
  allows a modal over a Sheet. A shipped instance is World and Plot's
  phone `⋯` → Delete, which closes the menu Sheet and opens the delete
  AlertDialog in one press. Observe it on a device first; deferring the
  action to the Sheet's `onDismiss` is the likelier fix, since lifting the
  `PortalHost` above gorhom would put Select's phone sheet under any
  Dialog. Routed from triage 2026-10-09. The editor sheets'
  unsaved-changes guard avoids the question through a second host,
  `ABOVE_SHEETS_PORTAL_HOST`, mounted after gorhom's provider. Re-read
  while building it, also statically: the Dialog and AlertDialog
  overlays carry `z-50`, and every layer between them and gorhom's
  sheet views is a fragment, so on native the zIndex may already draw
  them over an unindexed sheet. The device check decides between the
  two readings.
- **M9.5 — Narrative reflow on Browse rail toggle jumps the reading position.**
  Measured by hand on desktop at a 1050 px window, hero story scrolled to
  about 45% (`scrollTop` 3548, unchanged by the toggle): the narrative
  scroller's width goes 739 px to 1007 px as the rail collapses, and the
  paragraph at the top of the viewport moves +72 px on expand and -72 px on
  collapse, so the reader loses a few lines of place. The Android tablet
  expand shows the same. Canon's anchor rule
  ([`reader-composer.md → Anchor preservation under shifts`](../ui/screens/reader-composer/reader-composer.md#anchor-preservation-under-shifts))
  names no rail-toggle scenario. Raised in 4.5a, 2026-10-07. Decided
  2026-10-09 (developer): compensate, and canon now names width reflow as
  its fourth, compensated scenario. Any width change does it: resize, a
  Fold unfold, orientation. The jump grows with the text above the
  viewport. The anchor rule can't catch it: it runs on commits, and a
  resize makes none. The rule's anchor is the topmost in-viewport row
  ([`reader-document.md → Entry list`](../ui/patterns/reader-document.md#entry-list-fully-rendered-flow-layout));
  this holds that anchor across the change, through the rail's width
  animation, with a resize observer as the trigger. Routed from triage
  2026-10-09.
  A reader font size change does the same, from Slice 7.9 on: every row
  above the viewport rewraps when App Settings changes the scale over an
  open story, and no commit reaches the surface (the scale is a CSS
  variable, and `ReaderSurface` never receives `readerFontScale`), so a
  trigger keyed on width alone misses it. Found at Slice 7.9's review (2026-12-13), read
  from the code, not measured.
- **M9.5 — The probe's sections leave a type's table no room on a short
  phone or window.** Simulating at 360 × 592 (360 × 640 less the system
  bars), a type approximate for its keyword seats has 0 px of table,
  against 49 in inspect, so an Entities or Lore budget edit can't be read
  there; at font scale 1.3 one with its keyword matches open shows none
  either, not even the header. With the settings line open and seven or
  more changes, a type's section keeps 58 dp at 360 × 640.
  `tableMinimum` gives the table what is left, which can be nothing, where
  [`memory-probe.md`](../ui/screens/memory-probe/memory-probe.md) promises
  rows as long as there is room for more than the header. Measured at
  Slice 7b.10 and its review (2026-12-29). A short desktop window gets
  there too: it stops at 480 px high (`minHeight` in `electron/main.ts`,
  which also keeps it out of a quarter of a 1080p screen at 125 or 150 %
  scale), and its page is no taller. In inspect a table had 74 px at 960 × 516,
  its header and a row and a half, so none is left by some 440, and
  simulating takes more. Page zoom (the View menu) takes more still: 5 px
  at 1280 × 772 zoomed to 173 % (Slice 7b.8's review, 2026-12-28, in
  Chromium, the zoom emulated). **Settled by** the section scrolling whole
  below a height, the table keeping its first rows. That nests a
  virtualized list in a scroller, so it needs a device at 360 × 640, font
  scale 1.0 and 1.3, and a desktop window at its lowest. Routed from
  triage 2026-12-29.
- **M9.5 — The reader's text jumps for some frames as `Updating memory…`
  goes, on Android.** The banner takes 52 dp above the reader's native
  view (136 px on the emulator). When it leaves, the view grows at once,
  but the page lays itself out for the new height some frames later, in
  its own process, with a gap under the text meanwhile. The page can't
  follow in the same frame. Filmed on the emulator at Slice 7b.9's load
  test (2026-12-28), older than that slice. **Settled by** keeping the
  view's height constant: the banner overlays the reader document, which
  pads its own top by the banner's height, passed as a prop, so one layout
  in one process moves the text and its bottom pin together. It touches
  `ScreenShell` on all five surfaces, the bridge contract and the scroll
  arbiter, and is judged by filming a pass that ends, pinned to the
  bottom and scrolled up. Routed from triage 2026-12-29.
- **M9.5 — A press on the reader's probe action can block for half a
  second in a very long story, on Android.** The probe tab's list, hidden
  behind the capture that opens, reads every branch of the story in the
  hub's first render, and reads are synchronous there. By estimate that
  block passes 500 ms near 10,000 entries in a story. The lookup of the
  pressed entry no longer adds to it. Reading only once the list shows
  isn't free: the opened capture's header takes its tag and its entry link
  from the same facts, so both would come later still. Found at Slice
  7b.9's load test (2026-12-28). **Settled by** a phone measurement on a
  long story first, then a lighter read for the header alone. Routed from
  triage 2026-12-29.
- **M9.5 — Suggestion categories can't be reordered with TalkBack.** On
  phone the drag handle in
  `components/compounds/suggestion-categories-editor.tsx` has a role and a
  label on a layout-only `View`, which Android flattens away, and dragging
  is the only way to reorder there: no `Move up` or `Move down` exists.
  Read in the 2026-12-29 triage pass, not run under TalkBack. **Settled
  by** a TalkBack check, then move actions beside the handle.
- **M9.5 — Bottom Sheets on web move no focus in and return none on close.**
  [`layout.md → Sheet`](../ui/foundations/mobile/layout.md#sheet) says sheets
  trap Tab focus; the primitive neither focuses into the Sheet nor restores
  focus to the trigger. Raised in 4.5a review, 2026-10-07. Verified
  2026-10-09; the fuller canon is
  [`overlays.md → Sheet — ARIA contract`](../ui/patterns/overlays.md#sheet--aria-contract)
  (focus moves in on open and back on close). The bottom path passes
  neither autofocus hook, gorhom has none, and nothing sets `aria-modal`,
  so the page behind stays tabbable. Reached on web at phone tier: a
  narrow desktop window, or the web build. One item with the next
  entry,
  and with the native side in
  [`parked.md → Android bottom sheets are not dialogs for TalkBack`](../parked.md#android-bottom-sheets-are-not-dialogs-for-talkback).
  Routed from triage 2026-10-09.
- **M9.5 — Trigger-less overlay focus return isn't where canon says.**
  (2026-10-09)
  [`overlays.md → Sheet — ARIA contract`](../ui/patterns/overlays.md#sheet--aria-contract)
  (lines 353-358) says a Sheet opened without a trigger returns focus to
  the element focused before the open, "per rn-primitives / Radix
  convention", but Radix's modal Dialog only returns focus to a
  registered trigger (`@radix-ui/react-dialog` `dist/index.mjs:146-149`),
  so every right-anchored Sheet opened through `open` drops focus to
  `<body>` on close. 4.5b's `PeekDrawer` implements the return locally
  (`onOpenAutoFocus` remembers, `onCloseAutoFocus` restores unless it
  routed away); it belongs in `RightSheetContent`
  (`components/ui/sheet.tsx:413`). Related: `demoteRadixDialog`
  (`sheet.tsx:403`) leaves Radix's FocusScope fallback on the
  role-stripped, unnamed wrapper; the bottom Sheet's focus on web is its
  own entry above, "Bottom Sheets on web move no focus in and return
  none on close"; and 4.5a's list and categories swaps drop focus, as
  does the phone row-to-peek swap on web (Chromium blurs the row when its
  layer turns `visibility: hidden`) and the way back, since `←`
  unmounts with the peek level it sits in.
  Known residual in the peek: after a successful `Set as lead` the lead
  row re-parents into `ModuleList`'s pinned slot, so the remembered node
  is disconnected and the next close drops focus to `<body>`; canon
  carves this out ("unless the row has moved"). Fix by
  re-finding the row by id (`ModuleList`'s `focusRef`), or at primitive
  level as above. Raised in 4.5b's review, 2026-10-09. Verified the same
  day, with one shipped instance the entry misses: `JSONViewer`, the row
  detail's "View JSON" Sheet, is right-anchored and trigger-less, so
  closing it on desktop drops focus to `<body>` today. In the Diagnostics
  Hub's delta log that viewer is every row's main press, so a keyboard
  user loses their place in the list each time (probed 2026-12-25). Trigger-less
  `Dialog` and `AlertDialog` take the same Radix path (inferred, not
  run). Routed from triage 2026-10-09. The trigger-less `AlertDialog`s
  are `RollbackConfirmModal` (`components/reader/rollback-confirm.tsx`),
  `components/story/crash-recovery-modal.tsx`,
  `components/story/story-config-recovery-dialog.tsx`, the wizard's
  dialogs (`ai-assist-discard-dialog.tsx`, `step-world.tsx`) and
  `ChapterDeleteConfirm`, so after Cancel or a confirm focus lands on
  `<body>`. The same remember-and-restore fits
  `components/ui/alert-dialog.tsx`: remember the focused element when
  the content opens and, when no trigger takes focus back, restore it on
  close if it's still connected, else hand focus to a stable container.
  Raised by CodeRabbit on PR #742 (Slice 5.12). The commit banner adds
  two more (5.11): its `Review` and `×` clear the close result, the
  banner renders nothing, and the focused button unmounts; the review
  window it opens has no registered trigger, so closing that drops focus
  to `<body>` too. The memory banner's run-state `Cancel` does the same.
  Read, not run; routed from triage 2026-11-14.
- **M9.6 — Open-source credits in App Settings · About, with the
  third-party licence notices.** The packaged app bundles code from
  about 873 production packages (`pnpm licenses list --prod --json`
  reports them, under 23 licences), many under MIT, BSD or Apache terms
  that require their notices to ship with it. Slice 7.10 ships About
  with the version, OS, licence and repository only
  ([`app-settings.md → APP · About`](../ui/screens/app-settings/app-settings.md#app--about)):
  a direct-dependency list would meet no notice obligation, and this
  slice's packaging work would replace a generator written then. Land
  the credits in About beside the notices the packaging settles.
  Routed from Slice 7.10's planning (2026-12-13).

**Gates.** M8 (every user-facing surface must exist before the
visual audit, and translation must round-trip cleanly through
backup / export).

**Scope: out.** Image generation, prompt-pack editor, FTS5
upgrade, asset gallery, all post-v1 confirmed work — those are
explicit post-v1 milestones not in this roadmap.

---

## Cross-milestone notes

### Surfaces that ship incrementally

Large UI screens land across multiple milestones rather than
shipping all at once. Each milestone implements only the slice of
the screen its goal requires; later milestones extend.

- **Wizard** ([wizard.md](../ui/screens/wizard/wizard.md)).
  - **M2.3** — Step 1 (definition + model + pack picks); step 2
    (calendar picker against bundled-only registry); step 5
    (opening generation); auto-save + draft persistence.
  - **M3.6** — Step 3 (lore editor) + step 4 (full bespoke cast
    editor — all 4 per-kind editors with disclosures, status /
    lead / staged logic, pick-from-cast pickers); refine /
    regenerate on opening.
  - **M7** — Provider plurality in the model picker, and Step 5's
    effective dimension seeded from the default (Slices 7.14 and 7.12).
    Pack selection is parked with the Pack tab.
  - **M8.3** — Step 2 picker gains vault-imported calendars once
    the registry merges `vault_calendars` rows, a registry-side
    extension. The first calendar with eras arrives with them, so the
    wizard's era picker and the Finish-time flip it promises land here
    too (see the M8.3 open item below).
- **Reader-composer**
  ([reader-composer.md](../ui/screens/reader-composer/reader-composer.md)).
  - **M2.5** — Entry list (load-older pagination +
    scroll-anchoring on prepend), composer, trigger generation,
    basic edit / delete entry actions, rollback-confirm modal
    compound (single-entry cascade), markdown rendering pipeline,
    Harper.js spellcheck, CTRL-Z basic single-action undo.
  - **M3** — Regenerate affordance on entries (M3.10; the earlier
    "refine on entries" phrase was dropped at promotion — canon
    defines refine only on the wizard opening); next-turn
    suggestions panel between AI replies and the composer (M3.7);
    per-entry worldTime click-to-edit + monotonicity flag (M3.8);
    CTRL-Z action-batched extension across classifier writes
    (M3.9).
  - **M4.5a / M4.5b** — Browse rail (collapsed strip, phone Browse
    chip, rail-as-Sheet) and peek drawer. The earlier "awareness chips
    on entries" phrase was dropped at promotion — no canonical doc
    specs it.
  - **M5** — Chapter chip and popover, inline breaks and jump to
    entry (5.3), the close modal and `Close chapter here` (5.10), the
    review window (5.11), and chapter copy in the rollback and
    regenerate confirms (5.12).
  - **M6.4 / M6.5 / M6.6** — Branch chip and navigator with switching,
    rename and `Browse branches…` (6.4); `⎇ Branch from this entry`, the
    creation modal and `Re-run on new branch` (6.5); branch delete (6.6).
    The refused turn on a branch with no lead (6.8).
  - **M7c** — `Set lead character…` in the Actions menu on every
    in-story surface (7c.2); the two classifier failure toasts without
    their promise (7c.3); the pill and banner for a summary
    regeneration (7c.7).
  - **M8.3** — Era-flip reader affordances (time-chip popover,
    per-entry icon, Actions menu entry, flip-era modal), moved from
    M7.2 at Milestone 7's promotion.
- **World panel** ([world.md](../ui/screens/world/world.md)).
  - **M4.1 / M4.2a–c** — Full v1 scope: shell and list pane (4.1),
    per-kind detail panes (4.2a), lore detail, History and delete
    (4.2b), collision review (4.2c) — except the Assets tab and
    portrait slot, placeholders until the asset gallery pass.
  - **M6.7 / M6.8** — History's before-and-after prose from the diff
    cache (6.7); `Set as lead` on the branch, the lead deletable, and a
    merge that keeps a stamped character's row (6.8).
  - **M7b** — History's prose never shows two sides that read alike,
    and stored terms are normalized as they are written (7b.3).
- **Plot panel** ([plot.md](../ui/screens/plot/plot.md)).
  - **M4.3** — Plot panel shell + threads tab + happenings tab +
    happening awareness tab. Threads come from the periodic
    classifier and the user; M5's chapter close consolidates them.
  - **M6.7** — History's before-and-after prose on threads and
    happenings.
  - **M7b** — As World's: no clause for two sides that read alike
    (7b.3).
- **App settings**
  ([app-settings.md](../ui/screens/app-settings/app-settings.md)).
  - **M3.1** — Embedder integration with minimal app-settings
    embedder surface (gate-required for story creation).
  - **M7** — Providers, Profiles with Assignments, Embedding models,
    Appearance, Language, Data, About, the Diagnostics tab, and the
    Memory tab's default-embedder card. M2.1 ships OAI-compat-only
    config as part of provider abstraction, no dedicated settings
    surface yet.
  - **M7c** — Story Defaults: the Memory mirror and Composer with
    Suggestion categories.
  - **M8** — Story Defaults · Translation. **M8.3** — Story Defaults ·
    Calendar.
- **Story settings**
  ([story-settings.md](../ui/screens/story-settings/story-settings.md)).
  - **M4.4** — Basic surface: Models tab (narrative and story-agent
    overrides), About tab, Authoring aids completion, Memory knobs,
    story-open upgrade prompt.
  - **M7** — The Models tab's override form and the Memory tab's
    embedder block (Slices 7.14 and 7.16).
  - **M7c** — Per-tab saves and the rail without Pack, Calendar and
    Translation (7c.1); the Generation tab with the lead (7c.2); the
    classifier panel and piggyback record (7c.3); memory headroom
    (7c.8); **Advanced** (7c.1).
  - **M8** — Translation. **M8.3** — Calendar and the era-flip
    surfaces. The Pack tab is parked; the entry's "awareness" tab
    never existed in canon.
- **Memory probe**
  ([memory-probe.md](../ui/screens/memory-probe/memory-probe.md)).
  - **M3.5** — Minimal developer-only inspector (logs / impl
    debug).
  - **M7b** — The capture's format and the simulator engine (Slice
    7b.2); the rich user-facing surface in Slices 7b.7 to 7b.10, as the
    Diagnostics Hub's first tab.
- **Diagnostics Hub**
  ([diagnostics.md](../ui/screens/diagnostics/diagnostics.md)).
  - **M1.7b** — The route as a stub, behind the Actions menu's entry.
  - **M7b** — The shell with Call log and Logs (7b.4), the delta log
    (7b.5) and the per-turn inspector (7b.6); the Memory probe tab with
    its capture list (7b.7), its sections and simulator after it.

When a milestone is promoted to a full `milestone.md`, that doc
owns the precise slice-of-screen contract; this table is
indicative only.

### Subsystems that ship incrementally

Some subsystems thread through multiple milestones — partial
runtimes land early to support the first consumer, then extend as
later consumers arrive. Tracking them here keeps slice
descriptions scannable while making the cross-cutting wiring
explicit.

- **Calendar system**
  ([`calendar-systems/spec.md`](../calendar-systems/spec.md),
  [`patterns/calendar-picker.md`](../ui/patterns/calendar-picker.md)).
  - **M2.3** — Calendar registry (built-ins from code only;
    no `vault_calendars` merging yet); calendar-picker primitive;
    bundled calendar definitions in code. `lib/calendar/`
    arithmetic substrate (`worldTimeToTuple`, era arithmetic,
    per-year cumulative-day cache) scaffolds here per
    [`spec.md → Rendering pipeline`](../calendar-systems/spec.md#rendering-pipeline).
  - **M2.5** — Renderer (`worldTime + worldTimeOrigin → tier-tuple
→ Liquid render`) for reader chrome. Exercised meaningfully
    only after M3.3 begins writing non-zero `worldTime` values.
  - **M3.2** — the per-turn piggyback / fallback-classifier layer
    writes `metadata.worldTime` on each new entry (entry metadata
    is per-turn-owned per the cadence write-set table; an earlier
    M3.3 attribution was corrected at M3 promotion); first
    non-zero worldTime values flow through the renderer.
  - **M2.3** — Wizard's calendar-summary preview samples the
    renderer to show how dates will format (`computeSampleRender`);
    M3.6a confirmed it needed no further work.
  - **M5.7** — Chapter timeline time column consumes the renderer.
  - **M8.3** — App settings calendar tab (`default_calendar_id`
    picker into the registry) and Story settings calendar tab (picker,
    summary, era-flips list, swap-warning UX), both moved from M7 at
    its promotion: no calendar with eras exists before this slice.
  - **M8.3** — `vault_calendars` CRUD + vault calendar editor (the
    table landed in M1.5; its `CalendarSystem` Zod ships with
    `lib/calendar`); registry init extends to merge bundled +
    `vault_calendars` rows.
- **Pack-template / Liquid engine**
  ([`architecture.md → Prompt templates`](../architecture.md#prompt-templates-and-authoring)).
  - **M2.6** — Engine lands: minimal Liquid runtime + macro
    resolver + variable binding, the bundled pack, the
    include-compatibility validator. First renders: the wizard's
    opening generation (M2.3) and the per-turn pipeline call
    (M2.7).
  - **M3.4** — Memory templates extend the engine to inject
    retrieved bundles (entities / lore / happenings) into
    rendered context.
  - **M5** — Chapter-close templates render against
    chapter-scoped context.
  - **M7c** — The bundled pack guard (Slice 7c.4), per the 2026-11-30
    design
    ([`2026-11-30-template-context-map-and-validator.md`](../explorations/2026-11-30-template-context-map-and-validator.md)):
    the exact per-template variable map, `validatePackIncludes` over
    macro→macro edges (`staticContent` → `staticContent` only; `G` →
    `G | staticContent`) with `include-cycle`, and
    `validatePackVariables` over per-template variable reads and
    filters, with CI holding the bundled pack to zero issues.
  - **Parked** (was M7.2) — Pack tab in story settings edits live
    packs
    (runtime validation surface partial — full pack-format editor
    parked post-v1 per
    [`parked.md`](../parked.md#prompt-pack-editor-desktop-spec--mobile-retrofit)).
    Live packs are the first user-authored macros; what parks with
    them is the validator's custom pack-variables option and any
    screen that shows its warnings. Pack selection also lands
    here as a separate render argument, never encoded in the template
    id (a closed static union — see
    [`architecture.md`](../architecture.md#template-and-macro-id-space)).
- **Observability sinks beyond the logger**
  ([`observability.md`](../observability.md)).
  - **M1.3 / M1.4 / M1.5a** — `logger`, `httpCallSink` (fully
    implemented with value-matching header redaction at sink
    boundary against `app_settings.providers` known keys; no
    denylist), `turnCaptureSink` land and accept their first
    emissions during the stub-LLM smoke. Redaction vitest suite
    (raw / prefixed / query-string / short-key cases) lands with
    the sink in M1.4.
  - **M2.1 / M2.7** — Real OAI-compat provider HTTP traffic flows
    through `httpCallSink` (extends the M1.4 redaction suite with
    OAI-compat scenarios); real per-turn captures populate via
    `turnCaptureSink`.
  - **M3 / M5** — Per-pipeline-kind turn-capture shape extends
    for memory + chapter-close pipelines (classifier / retrieval
    / chapter-close phases each contribute capture content). Each
    capture carries the `kind` + `anchorEntryId` turn-grouping
    stamp per
    [`observability.md → turnCaptureSink`](../observability.md#turncapturesink),
    set generically by the orchestrator.
  - **M7 / M7b** — Settings-side controls land in Milestone 7's
    diagnostics tab (master + `debug_level_enabled` toggles,
    Actions-menu `Open Diagnostics Hub` entry) per
    [`observability.md → UI placement`](../observability.md#ui-placement);
    diagnostics screen consumes `logEntries`, `httpCallSink`
    history, run timeline in M7b, and the per-turn inspector
    consumes `turnCaptures` grouped by turn.
  - **M7c** — Two run summaries: the periodic pass's moves to after
    its prompt fit (7c.6), and `chapter-summary-regen` records its own
    (7c.7).
  - **M7b** — Memory probe consumes its own entry-keyed
    `probe_captures` (per [`probe.md`](../memory/probe.md)), **not**
    `turnCaptureSink` — the turn-grouped per-turn inspector that
    consumes `turnCaptureSink` is the M7b Diagnostics Hub surface.
- **Undo / rollback system**
  ([`data-model.md → Entry mutability & rollback`](../data-model.md#entry-mutability--rollback)).
  - **M2.5** — Rollback-confirm modal compound (single-entry
    cascade preview); CTRL-Z basic single-action undo + redo
    stack.
  - **M3.9** — CTRL-Z action-batched extension: prose-turn undo
    reverses the positional suffix from the turn's start, skipping
    `periodic_classifier` deltas (survival-anchor-gated).
  - **M5.12** — No new rollback surface: the modal already spans
    closed chapters, so rollback and regenerate gain chapter copy and
    honest counts. Chapter delete isn't a rollback, and keeps the
    chapter's entries
    ([`chapter-close.md → Deleting a chapter`](../memory/chapter-close.md#deleting-a-chapter)).
  - **M6.2** — One redo stack per branch: undo on a branch, look at
    another, and Redo is still there on return; a fork leaves the
    parent's.
- **Import / `ImportDialog` compound**
  ([`patterns/import-dialog.md`](../ui/patterns/import-dialog.md)).
  Design pass landed 2026-05-26
  ([exploration record](../explorations/2026-05-26-import-dialog.md));
  the compound itself is already built (foundations, with
  stories). Consumers wire it:
  - **M4.6** — First consumer: World / Plot per-row entity / lore /
    thread / happening import and export, the per-row `.avts`
    envelope kinds. The picker and file-system modules are already
    installed and imported by the dialog; what the slice adds on
    native is `expo-sharing` for export, with its dev-client
    rebuild.
  - **M8.3** — Vault calendars import.
  - **M9.4** — Story `.avts` import on the story list.

When a milestone is promoted to a full `milestone.md`, that doc
owns the precise per-slice extension; this table is indicative
only.

### Milestones that may merge or split

- **M3 + M4 did not merge** — M3 was authored standalone
  (2026-07-20). The mid-correctness-check inspection need is served
  by M3.5's developer probe and by building M4 read surfaces early
  against seeded rows per the look-ahead rule; M4 remains a
  separate roadmap entry.
- **M7 split into three** at its promotion (2026-12-02): M7
  (providers, App Settings, onboarding), authored, and the roadmap
  entries M7b (Diagnostics Hub and memory probe, authored the same day
  with its probe screens left for a design session, and planned as four
  slices on 2026-12-27) and M7c
  (Story Settings, Story Defaults and the memory engine, authored
  2026-12-03). The single entry
  came to 29 slices by the layout chosen, against M5's 14 and M6's 10;
  as authored the three hold 16, 10 and 9.
  No later milestone is renumbered, as with M1.5.
- **M9 might split** if Storybook + per-surface audit + backup +
  ship gate are too much for one milestone. Natural split: M9a
  (Storybook + VI audit) → M9b (backup + ship).

### What this roadmap does not commit to

- Specific slice contracts (interfaces, types, behavioral
  boundaries) — those land in each milestone's authored
  `milestone.md`.
- Slice ordering inside a milestone beyond the gate-then-parallel
  shape sketched here.
- Definition-of-done specifics per milestone — those are also
  milestone-level decisions.
- Calendar / timeline commitments — sequencing only.

### What's intentionally out of v1

Everything in
[`parked.md → Post-v1 confirmed`](../parked.md#post-v1-confirmed)
and
[`parked.md → Parked until signal`](../parked.md#parked-until-signal)
is out of v1 by default. If a roadmap milestone needs an item
currently parked, that item moves to
[`followups.md`](../followups.md) and the milestone's authored
`milestone.md` reflects the inclusion.
