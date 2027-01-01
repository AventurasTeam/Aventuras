# Parked

Items deferred beyond the current milestone (v1). Two flavors:

- **[Post-v1 confirmed](#post-v1-confirmed)** — work that will be
  addressed; just not in v1. Has a known landing window
  (post-MVP, when feature X ships, when component Y is built).
- **[Parked until signal](#parked-until-signal)** — speculative or
  "if real demand surfaces" items. May never be addressed; only
  revisited if testing or real use produces concrete signal.

The active ledger ([`followups.md`](./followups.md)) holds items
the current milestone needs. Movement between the two files is
normal as scope clarifies; see
[`conventions.md → Followups vs parked`](./conventions.md#followups-vs-parked)
for the placement rule.

Resolved items in either file are removed (not crossed out); the
commit that resolves an item carries the resolution narrative.

---

## Post-v1 confirmed

### Data-model (post-v1)

#### Drizzle schemas as source of truth for typed-enum unions

Several compound APIs duplicate enum unions from the data-model
spec by hand:

- `DeltaLogRow.source` mirrors `deltas.source` per the
  [DeltaLogRow pattern](./ui/patterns/delta-log-row.md#compound-api).
- `DeltaLogRow.op` mirrors `deltas.op`.
- `EntryCard.kind` mirrors `story_entries.kind` per the
  [EntryCard pattern](./ui/patterns/entry-card.md#compound-api).
- `StoryCard.story.mode` mirrors `stories.mode` per the
  [StoryCard pattern](./ui/patterns/story-card.md#compound-api).

Today each compound types its own union, manually kept in sync
with the data-model spec. Drift risk is small but real.

The fix lands once Drizzle's schema definitions exist (per
[Slice 1.2](./implementation/milestones/01-spine/slices/02-drizzle-schema.md))
with `text({ enum: [...] })` shapes on the four columns above
(`deltas.source`, `deltas.op`, `story_entries.kind`,
`stories.mode`). Compound APIs then derive via
`typeof schema.deltas.$inferSelect['source']` (or equivalent)
rather than re-typing the enum independently — eliminates the
duplication without changing compound shapes.

**Zod's scope is separate.** Zod (a v1 dependency) owns JSON column
contents (`entities.state`, `stories.settings`, `stories.definition`,
`app_settings` JSON — the last already wired via
`appSettingsConfigSchema`), runtime LLM-output validation, and
import / export validation — not the direct-DB column enums above. Adjacent design surfaces (the
[`ImportDialog` payload validation contract](./ui/patterns/import-dialog.md#stage-3--payload-zod-validate),
structured-output schemas) drive Zod's adoption when they ship.

#### Multi-version `undo_payload` apply-dispatcher

The deltas
[`encoding_version`](./data-model.md#diagram) column ships at v1
with every writer stamping `1` and every reader assuming v1
semantics — the column exists to enable a future dispatcher that
routes each delta through a version-appropriate apply path. The
dispatcher itself is post-v1 work, landing when a migration first
needs to change encoding rules (column rename, sub-field type
change, encoding-rule revision) on a column that already carries
v1 deltas.

Two consumers care:

- **CTRL-Z rollback** — reverse-replay over a chain that spans an
  encoding-rule change must apply each delta with its writer-era
  rules, not the current reader's.
- **Crash recovery startup pass** — an orphan written by an older
  app version, recovered after a migration that changed the
  referenced column shape, hits `DeltaReplayError` today and waits
  out the stuck-orphan state (per
  [`generation-pipeline.md → Recovery-failure policy`](./generation-pipeline.md#recovery-failure-policy)).
  The dispatcher resolves the stuck case.

Out of scope for v1: app version churn is single-developer-local
and migrations between v1 sub-releases don't touch delta-logged
column shapes. Lands at the first post-v1 migration that does.

#### Vault content storage pattern

When Vault gets wireframed (currently deferred per
[`ui/README.md`](./ui/README.md)), decide whether to unify all
content types under a polymorphic `vault_items` table with a `kind`
discriminator + JSON body, or keep per-type tables (`vault_calendars`,
future `vault_packs`, `vault_scenarios`, `vault_character_templates`,
etc.). Calendars set the per-type precedent in v1; the unification
question earns its weight when ≥2 content types ship and we can
validate against actual schema overlap.

#### Backup / export packaging shape

Two adjacent packaging questions deferred from
[`data-model.md → Backup & export format`](./data-model.md#backup--export-format)
to implementation time:

- **Full backup — failsafe JSON dump location.** The full backup
  produces a `.sqlite` snapshot via `VACUUM INTO` plus a failsafe
  JSON dump of each story. Bundling shape (single combined file
  vs adjacent sidecar files) is unspec'd; lands at backup
  implementation.
- **Per-story export — binary asset packaging.** `.avts` envelopes
  embed entry assets either base64-inline within the JSON or as
  sidecar files inside the envelope. Tradeoff: inline is simpler
  to parse but inflates JSON size on image-heavy stories; sidecar
  preserves binary efficiency but complicates the
  single-file-per-story mental model. Lands at export
  implementation.

Both questions live with the broader backup design pass — see
[Backup / export consistency](#backup--export-consistency) for the
gating concerns that share the same pass.

#### Tier-2 retrieval ranker-knob tuning surface

The ranker's scoring-math knobs — per-type decay rates `λ`, MMR
diversity `λ_div`, `kw_boost`, `min_score_threshold`, `τ_revive`,
`chapter_boost`, and the four query weights `w_action` / `w_digest` /
`w_summary` / `w_direct` — ship in v1 as hardcoded constants. Their starting
values live in prose under
[`retrieval.md → Tuning surface`](./memory/retrieval.md#tuning-surface),
calibrated against real story data by the empirical-tuning pass that
the [scale assumptions](./memory/retrieval.md#scale-assumptions)
describe. No persisted field or settings control exists for them in
v1, by design.

These are distinct from the **Tier-1** retrieval knobs (per-type
budgets, buffers, classifier cadence, embedding config), which v1
already exposes as editable fields on `stories.settings` seeded from
`app_settings.default_story_settings` per the copy-at-creation
pattern. Post-v1, the Tier-2 knobs adopt that same shape: an
app-level default plus per-story override, with optional named
presets (e.g. tight / loose / off) layered on top.

Lands post-v1, once the empirical-tuning pass has settled defaults
stable enough to be worth exposing — surfacing them earlier would
hand users knobs whose sane ranges aren't yet known. The work adds
the Tier-2 fields to the `StorySettings` schema and to
`app_settings.default_story_settings`, then builds the
App Settings → Memory → Advanced and per-story override controls the
[tuning surface](./memory/retrieval.md#tuning-surface) section
currently only gestures at.

### UX (post-v1)

#### Time-advance selection at user-entry submit

A user action can imply elapsed time ("I wait until nightfall") with
nowhere to record it. The classifier delta is defined as seconds since
the previous entry — which _is_ the user action — so the action's own
span is structurally outside it, and `submit-turn` inherits `worldTime`
unchanged. The `worldTime` edit affordance on `user_action` entries is
the hook canon named for closing this
([`data-model.md → In-world time tracking`](./data-model.md#in-world-time-tracking)),
but no edit can reach the generation it would need to influence: submit
writes the entry and dispatches the pipeline in the same action, so the
reply's base `worldTime` is already fixed by the time the entry is
editable at all. Editing it afterward corrects the record and nothing
else.

Closing it needs a composer-side control that sets the new entry's
`worldTime` at submit rather than editing it afterward — a tier-tuple
or preset-duration picker adjacent to send, writing the inherited base
plus the chosen advance in the same transaction. No structural
exception is required; the next AI reply's "delta added to previous
`worldTime`" rule picks the advanced base up naturally.

Deferred 2026-07-23 while the world-state-block edit surface was still
being settled; that pass shipped 2026-09-03 and kept the edit hook, so
this still lands as an addition rather than a re-derivation. It also
resolved the emitted delta's basis at prompt-build time, branching on
whether the tail user action advanced time — so the reply-side half of
the paragraph above is already built, and the composer control is what
stays unbuilt. The original deferral reason is spent; the entry is
parked on scope alone.

#### Prompt-pack editor (desktop spec + mobile retrofit)

The prompt-pack editor surface is post-v1. v1 ships without a
dedicated editor surface; users live with the bundled / vault
prompt packs and any small variable-tweak controls that surface
inside Story Settings.

When the editor lands post-v1 it needs both:

- **Desktop spec** — the editor itself: layout, panes, JSON / DSL
  shape, validation, save flow. Doesn't yet exist.
- **Mobile expression** — `## Mobile expression` section,
  viewport-toggle wireframe, tier reflow. Mechanical once the
  desktop design is settled, except for one substrate question:
  **CodeMirror fallback on RN.** CodeMirror doesn't run on React
  Native. Phone fallback is plain textarea; full editor on
  tablet + desktop only. How does the surface communicate the
  feature gap — graceful banner, tier-aware toolbar, partial
  hide?

**Macro parameters reach the author through the editor's completion.**
A macro carries only its id, group and source, so what an include has
to pass is written in code comments a pack author never sees. Direction
agreed 2027-01-01, for the editor's design pass to settle:

- **The docs live in the macro's source**, in a `{% doc %}` block with
  a description and `@param` lines (Shopify's LiquidDoc syntax). A
  custom pack is a full copy of the default, so a built-in macro is the
  author's to edit, and docs held in code by macro id would go stale at
  the first edit. Built-in and user-created macros work the same way.
  LiquidJS 10.27 has no `doc` tag, so the engine registers one, as it
  does `section`. The group stays a field beside the source, since
  `loadPack` reads it.
- **Completion and hover**: completing an include shows the macro's
  description and fills in its arguments; inside a macro, its declared
  parameters complete beside the group's variables. The phone's plain
  textarea has neither, so it needs a macro reference list.
- **A starter block for a new macro**, from what the macro reads less
  its group's variables. A parameter named like a context variable
  can't be found that way, so the author adds it.
- **The bundled macros get doc blocks**, with a test that each matches
  what its macro reads. Liquid comments that name app files
  (`macro_memory_blocks`) move to TypeScript comments, so a copied pack
  doesn't carry them.

Surfaced during the mobile retrofit of the settings surfaces
([exploration record](./explorations/2026-05-02-mobile-group-d-settings.md)).
The other three surfaces of that pass (story-settings, app-settings,
vault calendars) landed; this one was always pending its desktop
design and is now confirmed post-v1 in scope.

#### The seen-before-written set mirrors the bundled templates

`shownWithState` in `lib/pipeline/definitions/generation-context.ts`
builds the ids a per-turn condition may land on from the rows the
bundled per-turn and fallback templates render with their state. A
pack template that renders state for other rows, or hides it for
some, drifts from that set: a condition is refused for a row the
model was shown, or lands on one it wasn't. Gating the set's sources
on the template's `reads`, or deriving it from the rendered prompt,
would close it. Raised 2026-10-23 by the AI writer map's Task 12
review; filed by its slice review.

It lands with user-authored packs, the
[prompt-pack editor](#prompt-pack-editor-desktop-spec--mobile-retrofit)
above: the app ships only the bundled pack, so until then no template
can drift from the set. Routed from triage 2026-10-24.

#### Pack validation contract

The structural and static-analysis foundation — macro include
compatibility (including macro→macro chains and cycles via
`validatePackIncludes`), Liquid parse errors, per-template undeclared
variable reads against `TEMPLATE_VARIABLES`, and unknown filter names
against `engine.filters` (`validatePackVariables`) — is settled and built
in Milestone 7c as a guard on the bundled pack
([`architecture.md → Variable registry`](./architecture.md#variable-registry-for-the-prompt-editor),
[`2026-11-30-template-context-map-and-validator.md`](./explorations/2026-11-30-template-context-map-and-validator.md)).

What remains parked for the post-v1 pack-editor / custom-pack pass:

- **A pack's own declared variables** — the validator's option to
  accept variables a pack declares beside the registry's, which waits
  with the [Pack tab](#story-settings-pack-tab)'s pack variables.
- **What the bundled pack's own test holds for it alone** — in a
  user's pack nothing reports the reads the analysis misses, a group
  mismatch or most cycles behind an include the regex misses, or the
  tag text LiquidJS drops
  ([`architecture.md → Variable registry`](./architecture.md#variable-registry-for-the-prompt-editor)
  names each). `include-cycle` also lists every cycle, whose number
  grows exponentially in a pack of overlapping ones, so the list needs
  a cap before `loadPack` reads a pack it didn't ship.
- **When the full linter runs** — pack activation (story creation,
  story-settings swap, app start with active pack) vs live in the
  editor?
- **Additional author-contract lints** beyond `validatePackVariables`:
  - **Empty-bundle guards** — any `{% for x in retrieved* %}`
    has a sibling or wrapping `{% if size > 0 %}` (or
    equivalent guard). Catches the dangling-section-header
    bug from M10.
  - **Active+in-scene injection** — best-effort detection of
    templates that appear to apply `injection_mode` filtering
    to the active+in-scene iteration. Flag for the design
    pass; harder to mechanically detect than the empty-bundle
    case.
  - **System-half stability** — a template's system half that
    reads a variable changing per call
    ([`architecture.md → System and user halves`](./architecture.md#system-and-user-halves)).
    Needs the variable registry to tag each variable as stable
    or per-call.
  - **Section ids** — a `{% section %}` tag naming an id outside
    the vocabulary
    ([`architecture.md → Prompt sections`](./architecture.md#prompt-sections)),
    which counts as Other at runtime.
  - **Macro parameters** — a documented parameter the macro never
    reads, a read that is neither a parameter nor a group variable,
    and an include that leaves out a required parameter. The last
    needs the macro's
    [doc block](#prompt-pack-editor-desktop-spec--mobile-retrofit):
    `validatePackVariables` misses an omitted argument named like a
    context variable, so `macro_narrator_instructions` without `lead`
    would print the `lead` object.
- **What it surfaces — severity: warnings, not errors.** Non-structural
  issues (`validatePackVariables` and the lints above) surface as
  warnings in the editor; never blocks save or pack activation on
  user-authored packs (only structural include errors / id collisions
  fail `loadPack`). User freedom takes precedence — if a user
  deliberately breaks an invariant in their own pack, that's their call.
  The bundled pack is held to a higher bar via its own test suite
  (`validatePackVariables(bundledPack)` must return `[]`).

Owned by the first post-v1 pack design pass (editor or pack-format,
whichever lands first); cross-references the
[Prompt-pack editor entry](#prompt-pack-editor-desktop-spec--mobile-retrofit).

#### Bulk operations on entities

Bulk ops (multi-select, batch status change, batch tag, batch retire,
batch export) span World panel rows, story list cards, and possibly
Plot rows. v1 ships without any of it; principles records the shipped
invariant in
[`ui/principles.md → Bulk operations — deferred`](./ui/principles.md#bulk-operations--deferred).

Sub-questions parked for the dedicated design pass:

- How do batch ops group under `action_id` for single-press undo?
- Confirmation patterns — when, how loud, what counts shown?
- Cross-kind selection — does "retire all" make sense across mixed
  kinds (characters + items + factions)?
- Selection persistence across tab switches, filter changes,
  navigation away and back?
- Visual design of the selection bar — persistent vs contextual?

#### Cover display on story list cards

Story Settings · About exposes a cover image field, but the story
list card never displays it — we deliberately went text-first so
cards don't depend on covers. Open: where does a set cover surface?

Proposal to evaluate: when a cover is set, the 4px left accent strip
expands to a ~60px cover thumbnail block (uncovered stories keep the
thin strip). Asymmetric cards but clearly signals "this story has a
cover" vs "accent-only". Alternatives: subtle background image behind
text, or small corner thumbnail. Decide with visual identity pass.

#### Legacy `.avt` migration import

Old-app `.avt` files have a fundamentally different schema from the
v2 `.avts` format — not a clean format-version bump, a real
migration. Import path needs its own design pass: schema mapping
(old `characters` / `locations` / `lorebookEntries` → unified
`entities`), checkpoint translation (old per-checkpoint state → v2
delta log + branches), and surfaces (validation failures, partial
imports, conflict resolution). Defer the design until v2's import
flow is in place; piggyback on the file-import flow when ready.

#### JSON viewer — edit mode

The shared raw-JSON drawer (per principles) ships read-only in v1.
Edit mode would be raw JSON edit + zod-validate on save. Pending
its own design pass — needs careful UX around partial-edit failures
(field-level validation errors mapped back into the JSON) and the
"this is the only way to fix some shapes" power-user case vs the
"don't let users break their data" common case.

#### Image generation

Auto-generated images via an LLM-driven agent (portraits / scene
illustrations / etc.) — entire feature deferred. Implies:

- New agent (`imageGen`) joining the assignments list when the
  feature lands. Image-gen models have a different parameter shape
  from text profiles (size / quality / style / aspect ratio); they
  don't fit the `ModelProfile` shape and likely warrant their own
  dedicated configuration tab in App Settings.
- `stories.settings.models.imageGen?` field returns to the override
  list at that point.
- Per-story image-gen parameters (size / style / quality) join the
  override then, as a text model's settings did
  ([`story-settings.md → An override row`](./ui/screens/story-settings/story-settings.md#an-override-row)).

Asset gallery (uploaded images) and `entry_assets` table are in
scope; only the auto-generation pipeline is deferred. Decoupled
domains.

#### Character-side Awareness tab on World panel

The Plot panel surfaces awareness as a happening-detail tab (who
knows about this event). The reverse pivot — "what does character X
know" — should live as a new Awareness tab on the World panel for
character entities. Same `happening_awareness` data, queried from the
character end. Pending; add when the character-kind detail tabs get
their next pass.

#### Asset gallery

A per-story gallery of all images attached to entries
(`entry_assets` + `assets`) — browsable view, pick-from-asset
affordance for portrait fields and entity attachments, removal
flow. Decoupled from the deferred image-generation feature;
user-uploaded images are in v1 scope, only auto-generation is
deferred (see [Image generation](#image-generation)).

Surfaces TBD. Likely accessible from World panel · Assets tab
("Pick from gallery" button on entity attachments) and a Story
Settings → Assets sub-tab (browse + manage).

**Maybe-future:** a **global** gallery aggregating assets across
all stories (deduped naturally by `content_hash`). Useful when a
user wants to reuse an image they uploaded elsewhere without
re-uploading. Defer until per-story lands and demand is real.

#### Vault content types for genre / tone / setting templates

The bundled preset library for `definition.genre` and
`definition.tone` (preset+prose hybrid per
[`data-model.md → Story settings shape`](./data-model.md#story-settings-shape))
lives in code for v1, and `definition.setting` is freeform prose
only. Post-v1, user-authored presets for all three land in Vault as
new content types — parallel to user-authored calendars in
`vault_calendars` (per
[`data-model.md → Vault content storage`](./data-model.md#vault-content-storage)).

Each preset row carries `displayName`, optional `tagline`, and
`promptBody`. Per-type tables (`vault_genre_presets`,
`vault_tone_presets`, `vault_setting_templates`) follow the
per-type-not-polymorphic precedent calendars set; the unification
question revisits with multiple content types live (see
[Vault content storage pattern](#vault-content-storage-pattern)).

Built-in catalog stays in code for both v1 and post-v1; user
clones land in Vault. Selection at wizard time copies preset
content into the story (fire-and-forget) — no preset id stored,
no orphan handling.

**Setting templates note.** These are typically larger blobs than
genre/tone presets — possibly with subsections for world-rules /
atmosphere / key locations — though v1's freeform `setting: string`
shape covers the common case without forcing structure. The
sub-structure decision lands with this design pass.

#### Vault parent shell

The calendar editor is specified
([`docs/ui/screens/vault/calendars/calendars.md`](./ui/screens/vault/calendars/calendars.md))
and lands with M8.3's vault shell; no vault route has shipped yet.
What's still deferred:

- **Import/export at the Vault level** — round-tripping calendar
  packs (and future content types) as `.av*` files. Per-card import
  exists; the Vault-level "import many" / "export selected" surface
  doesn't.
- **Vault entry-point UI from app chrome** — how the user gets to
  Vault from outside an open story. Story list has the Vault icon
  slot pencilled in; behavior + placement aren't locked.
- **Design for non-calendar content types** — Vault home will
  eventually carry packs, presets, possibly templates. Each needs
  its own list/editor design once the content types are spec'd.
  Pending a second content type to validate the shell against.
- **Importing vault content into a story** — characters, lore,
  threads or happenings kept in the vault and brought into a story.
  The World and Plot `[+]` menus and the reader rail shipped a
  disabled `From Vault…` / `+ Import from Vault` placeholder for it;
  those were removed on 2026-10-09 (developer), since nothing in v1
  enables them. They return with the content type.

#### Universal import surface

The [Aventuras file format](./data-model.md#aventuras-file-format-avts)
envelope identifies its content via the `format` field. A
universal-import affordance — one file picker that accepts any
`.avts`, reads the format, and dispatches to the matching creation
flow — would be a convenience for the "I have this file, just
import it wherever it goes" case.

v1 ships only per-UI gated imports (each surface accepts only its
matching kind). Universal import is non-blocking since the per-UI
flows cover the common cases. Likely surface when designed: App
Settings → Data tab (alongside Full backup / Restore / Export all
stories), and possibly the global Actions menu. Pending its own
design pass.

#### Forward-compat field-loss UX advisory

[`ImportDialog`](./ui/patterns/import-dialog.md) currently
follows zod's default `.strip` behavior on the payload schema:
when a `formatVersion: "1.1"` file imports into a v1.0 app, any
unknown fields are silently dropped. The host receives a payload
typed to the v1.0 schema with the new-minor fields gone.

That matches the
[data-model forward-compat rule](./data-model.md#aventuras-file-format-avts)
(minor-newer fields validated against the schema and ignored if
zod doesn't recognize them), but it's silent — the user has no
signal that future-version content was lost on import. An
advisory ("This file has newer features that may not be
preserved.") with a payload-shape diff would give them that
signal.

Requires a "shape-diff" sub-pipeline (parsed vs schema-known
keys) that's a meaningful design pass on its own. Out of scope
for v1 because the app ships as `1.0` of every format — no
forward-version content exists yet.

#### Pre-import payload preview

Before
[`ImportDialog`](./ui/patterns/import-dialog.md) commits a
validated payload via `onValidated`, no preview surfaces. A
preview screen — "About to import: Story 'Foo' (15 entries, 3
branches, 8 entities, 12 happenings). Continue?" — would let the
user confirm scope before the action layer materializes rows.
Especially valuable for large story imports, where mistaking
which file is which is more costly.

Not in v1: the per-host route-on-success (vault → L2 detail;
story-list → reader; per-row → new row selected) already gives
the user immediate inspection. Lands if real-device data shows
users misimporting files often.

#### FTS5 upgrade for search

Search currently uses `LIKE` + `json_extract` / `json_each` against
SQLite. Fast enough for thousands of rows; large stories (tens of
thousands of entries + their delta log) eventually need FTS5
(SQLite's full-text-search virtual tables) to stay snappy.
Mirror searchable text into an FTS index, triggers keep it in
sync. Pending — revisit when a real story hits the wall.

#### Background-pipeline declarations

[`generation-pipeline.md → Pipeline declaration`](./generation-pipeline.md#pipeline-declaration)
defines the Pipeline shape every future background pipeline picks
values for at its own design pass — `gateBehavior`,
`concurrencyPolicy`, `affordance`. No v1 pipeline runs in the
background: the periodic classifier holds the gate (see
[`memory/classifier.md → Pipeline framing`](./memory/classifier.md#pipeline-framing)).
Future style-review or any agent that splits out of chapter-close is
a candidate. Each pipeline's design pass picks values with
reasoning; the framework doesn't prescribe defaults.

#### Smarter mid-pipeline data-error recovery

V1's `callWithRetry` helper retries the SAME prompt up to a budget
on both provider failures and parse failures (per
[`generation-pipeline.md → Error, cancel, and retry`](./generation-pipeline.md#error-cancel-and-retry)).
That's enough for most cases — LLM sampling variance produces
parseable output on retry surprisingly often. The future direction
makes retry strategies pluggable:

- Re-prompt with the failed response embedded ("previous response
  wasn't valid; here's what you sent, please retry following the
  schema...")
- Adjust call parameters per retry (lower temperature, system prompt
  nudge, switch to a sibling model with better structured-output
  reliability)
- Per-call-type strategies (classifier parses tolerate looser
  fallbacks; structured-tool calls need stricter; suggestion
  emission can ditch failures silently)
- Cross-attempt context (avoid the same failure mode twice)

Lands when v1 measurement shows where same-prompt retry isn't
enough. The `callWithRetry` shape doesn't foreclose the extension —
the retry strategy becomes a typed pluggable argument.

#### Streaming-aware retry / partial-content persistence

V1's streaming resilience is thin: a mid-stream provider error
returns fatal, reverse-replay runs, orphan placeholder gets dropped,
user re-prompts. Partial content is lost.

Future directions, materially harder than v1's same-prompt retry:

- **Resume from chunk N.** Some providers expose continuation
  endpoints; resume from the last received offset rather than
  re-streaming from scratch.
- **Accept-partial affordance.** Surface the partial content with
  a "keep this?" prompt; if accepted, commit as-is and the
  classifier picks up the broken-off scene normally.
- **Auto-retry-stream once before fatal.** A single retry attempt
  before declaring fatal might catch transient provider hiccups
  without losing all work.

Each option has UX and provider-coupling implications. Lands when
real user complaints surface; until then, v1's drop-and-re-prompt
behavior is acceptable.

#### Pack runtimeVariables surface

`packVariables.runtimeVariables` follows the same context-shape
pattern as static pack variables (per
[`architecture.md`](./architecture.md)) but is deferred until the
broader pack system lands. The static side waits with the parked
[Story Settings' Pack tab](#story-settings-pack-tab); the runtime-variable surface (variables
the user can adjust live across turns, or that derive from
in-story state) lands as a later-phase pack-system extension.
Adds a Pack tab section or sibling control set; design pass picks
the affordance shape once the static pack workflow has been used
in practice.

#### iOS bring-up: the probe's list jumps at a new sort or filter

The probe tab's list lets go of React Native's
`maintainVisibleContentPosition` in the commit of another sort or filter
(`useScrollAnchor`, `components/diagnostics/probe/probe-list-pane.tsx`).
Android forgets the card it was holding. iOS keeps it
(`RCTScrollViewComponentView.mm`): when the prop comes back, it moves the
list by that card's whole journey and then, within the threshold of the
top, slides back. So each new sort or filter would jump and slide.
Read, and run as a model, at Slice 7b.7's review (2026-12-27); iOS is
deferred past v1. **Settled by** keying the scroller by the arrangement
on iOS, so another sort mounts a list at its top with no old anchor, and
a look on the first iOS build. Routed from triage 2026-12-29.

#### iOS bring-up: a diagnostics list dragged off its top holds

A drag that ends without a glide leaves the list held, so new rows
arrive out of sight: `components/diagnostics/row-list.native.tsx` heals
this on Android alone. **Settled by** the same heal on iOS, checked on
the first iOS build: open the Logs tab, drag the list slowly down off
its top, lift without a flick, and let new rows arrive. Read, not run.
Routed from triage 2026-12-29.

### Deferred design sessions

#### Chunking long embedded text

The embedder truncates at the model's input window and tells nobody
but the log ([retrieval.md → What gets embedded per type](./memory/retrieval.md#what-gets-embedded-per-type)),
so a lore body past that ceiling is unretrievable and stays that way.

The **steering** half has shipped: embedded fields carry a token
counter against their model's own window, the embed path reports which
rows it truncated, and the app's own writers are clamped so they cannot
reach the ceiling, though a lore body a chapter close extends over
several chapters can pass it, as a user's can. What remains is
**chunking** — embedding long text at all, rather than only telling
the user it will not be.

Deferred on its own cost rather than on a dependency. The ranking
effects below land in the candidate layer for every document, short
ones included, so this wants a session of its own rather than a corner
of someone else's.

**Spine the session starts from:**

- **Chunking is a corpus change, not a query change.** The query stack
  is untouched — Q1 through Q4 embed the same texts and issue the same
  round trips. What moves is candidate identity: vec0 rows are keyed
  one per source row today, so a chunked corpus needs a collapse step
  from chunk hits back to a parent, scored by max over its chunks.
- **`KNN_K` and the redundancy metric are the real cost.** `KNN_K` is
  200 distinct rows per query today; over chunks it becomes 200
  fragments, and one long entry can occupy many of them. Chunks of a
  single parent are near-duplicates by construction, so `REDUNDANCY_K`
  and MMR would read one long document as a redundant cluster and
  diversify away from it — changing ranking for short documents too,
  which is the part least likely to land right first try.
- **The splitter joins the cache key.** `source_hash` goes per chunk,
  so retuning chunk size or overlap re-embeds the whole corpus. The
  swap engine's staging counts and the drain worker's batch size both
  assume rows track source rows.
- **Injection is untouched.** The seated row still carries its full
  text into the prompt, so chunking buys findability without moving
  the token budget.
- **A provider's chunk boundaries would land on a guess.** Local text
  is counted by the model's own tokenizer, so a splitter there knows
  exactly where a chunk ends. A provider has no tokenizer to load and
  falls back to `o200k_base`, which measured within 7% of
  EmbeddingGemma across Latin, Cyrillic, Arabic and Korean but 50% to
  64% under MiniLM-L6's WordPiece on Russian, Arabic and Korean — 132
  real tokens reported as 48. Splitting on that is the one part of
  chunking with no exact input, and the session has to decide whether
  a provider corpus is chunked conservatively or not at all until a
  tokenizer is assigned to it, which is itself parked
  ([Tokenizer assignment for a provider embedder](#tokenizer-assignment-for-a-provider-embedder)).

#### Reader-composer swipes — alternate takes per turn

A **swipe** keeps multiple AI generations for one turn and lets the
user move between them without losing earlier tries (the
character.ai / SillyTavern affordance). The non-obvious part here: a
generation is not just text — it writes the entry plus world state
(entity piggyback fields, happenings and awareness, translations,
`worldTime`, embeddings). **A swipe is a fork of world state, not a
text toggle** — switching takes changes what mutated and what
downstream retrieval sees. Feasibility is good and the effort
moderate; everything below rides primitives that already exist,
which is why this is a confirmed session rather than open research.

Deferred because reader-composer generation isn't wired yet (the
screen is a skeleton). Revisit when the per-turn pipeline and reader
are built.

**Spine the session starts from:**

- **Head-only.** Swipes apply to the latest AI reply only. Once the
  user takes the next turn, state and memory advance on top and the
  take is committed; swiping an older turn is just rollback. Matches
  the genre and the existing rollback model — not a compromise.
- **Reversal reuses the rollback boundary; no new primitive.**
  Regenerating or swiping the head reverses the contiguous delta
  suffix from the start of that turn — the positional rollback the
  [branch model](./data-model.md#branch-model) and
  [Entry mutability & rollback](./data-model.md#entry-mutability--rollback)
  already define (boundary is `min(log_position)` among the entry's
  deltas). A chapter close ending on that turn sits later in the same
  suffix and is swept automatically, and one ending earlier survives by
  its anchor — no enumerating `actionId` groups, no captured watermark;
  the rollback derivation already yields the boundary.
- **Storage: an `entry_swipes` table.** Persisted (survives reload
  and resurfaces when an entry becomes head again via rollback or
  branch), branch-scoped, empty when no swipes. Each take stores its
  entry content and metadata plus a snapshot of the touched rows'
  after-state (the `(target_table, target_id)` set from its delta
  range), captured at generation. Switching reverses the active take,
  restores the target's snapshot, and re-logs it as the active delta
  group. Embeddings are not stored in the snapshot.
- **Embeddings are free for swipes under sync-before-read.** Per the
  [sync-before-read contract](./memory/retrieval.md#compute-lifecycle),
  vec0 syncs only at retrieval. Because swipes are head-only and
  resolved before the next retrieval, discarded takes are never
  embedded: their created rows are deleted on reversal before any
  sync, and reverted description edits revalidate the existing vector
  (`embedding_stale` flips back to 0, no re-embed). Only the take live
  at the next turn's sync gets embedded. Exception: a take whose own
  cascade retrieved (a chapter-closing take runs a sync mid-take)
  does re-embed when swiped away — rare, bounded.
- **Destructive regenerate is the no-swipe sibling**, already
  specced — see
  [reader-composer → Regenerate confirmation](./ui/screens/reader-composer/reader-composer.md#regenerate-confirmation).
  Swipes make a chapter-closing regenerate reversible (the old take
  is retained), softening that confirm from data-loss to cost.

**Open questions for the session:**

- **Accept-and-continue.** When the user picks a take and takes the
  next turn, are the inactive takes dropped or archived? Pin the
  lifecycle.
- **Hand-edited takes.** The snapshot must read live content for
  edits to ride along per take; define edit-then-swipe behavior.
- **Chapter-closing takes** carry the heavier lore-agent cascade and
  the one embedding re-cost above; decide whether swiping across a
  chapter boundary is offered or gated.
- **Cost.** Each take is a full generation (model call plus
  classifier, not refunded by rewinding) — surface that N takes is N
  paid generations.
- **`entry_swipes` shape**, and whether takes carry across a branch
  fork or are pruned at the fork point.
- **Classifier concurrency** is resolved: prose reversals — including
  regenerate and swipe — interrupt an in-flight pass or close and
  defer it to the next turn (see
  [`generation-pipeline.md → Prose reversals and the interrupt`](./generation-pipeline.md#prose-reversals-and-the-interrupt)),
  so swipe inherits the contract for free. The residual log-position
  over-reversal is spared by the survival-anchor predicate (see
  [`data-model.md → Survival anchor`](./data-model.md#survival-anchor)).

---

## Parked until signal

### Data-model (parked)

#### A happening a deleted chapter brings back lacks a character merged since

A chapter's close merges happening A into B, with Wren in A. In World the
user merges Wren into her twin, then deletes the chapter. A returns
without the twin, both as involved and as aware; B keeps the twin. Run
on main and with the cure for links an undo leaves out (2026-12-30).
Undoing the merge of the two characters gives Wren back her part in A.

Running the close again leaves A beside B in Plot, as after a plain
delete: the merge deleted Wren, and the close's guard
(`userDeletedHappeningLink`) reads her part in A as a link the user took
off. They merge again only once the reply they come from is reworded.
Counting a merge otherwise needs the same marker as below, to tell it
from a delete.

No small addition reaches it, by reading: the log doesn't say which
character was kept, so a delete's payload would need a marker (a new
format); the twin's link needs a create of its own, and a reversal logs
no writes today; a re-run's journal can put a delta back but not take one
away. By estimate 80 to 120 lines.

**Revisit signal:** a user misses a character in a happening after a
chapter's delete (adding them there in Plot mends it), or a change to the
delta log's payload format for another reason.

#### A chapter update's undo payload keeps unchanged columns

`updateChapter` (`lib/actions/chapters/register.ts`) records every
column it names, where the lore, thread and happening handlers drop the
unchanged ones, because History and the Diagnostics Hub's delta log read
an undo payload's keys as the fields that changed. The delta log lists
chapter rows, and none misreads today: `saveChapter` names only columns
that changed (`lib/chapters/chapter-draft.ts`), and a close's report
phase names `closeReport` alone
(`lib/pipeline/definitions/chapter-close-report.ts`).
**Revisit signal:** an `updateChapter` caller that doesn't pre-diff.
Routed from triage 2026-11-07.

#### Per-field provenance metadata for `entities.state`

The [state-field shape](./data-model.md#world-state-storage) lands
in v1 without per-field provenance. Each typed slot stores its
value; nothing records _who_ wrote it (classifier vs user vs
wizard) or _when_ it was last touched. Two real costs:

- **Stale detection.** No way to surface "this character's
  `visual.attire` was last classifier-touched 12 turns ago — possibly
  stale" in the UI.
- **User-edit precedence.** A user manually edits Kael's
  `current_location_id` to "The Iron Tavern"; next turn's prose
  has Kael at the bridge. Without provenance, classifier
  unconditionally overwrites the user's edit. With provenance,
  classifier could honor user-asserted values until prose
  explicitly contradicts.

User-edit precedence over a pass's and a close's writes needs no
sidecar: it rides the delta log's order, for every field they update
([`memory/cadence.md → User edits and classifier writes`](./memory/cadence.md#user-edits-and-classifier-writes)).
What remains here is stale detection, and honoring a user's other
`entities.state` values until prose explicitly contradicts them. Ordering
alone can't do that for state: piggyback, its per-turn writer, always
reads the newest prose. Chapter close reads a whole chapter whose prose
can predate the user's edit, so each of its writes rests on the latest
entry it cites, and ordering covers it too
([`memory/cadence.md → User edits and classifier writes`](./memory/cadence.md#user-edits-and-classifier-writes)).

Sketch shape (v1.5):

```ts
type FieldMeta = {
  source: 'classifier' | 'user' | 'wizard'
  last_observed_entry: string  // entry id
  last_observed_worldTime: number
}
// Sparse sidecar map keyed by dotted path, only fields that have been touched
state._fieldMeta?: Record<string /* dotted path */, FieldMeta>
```

Open questions: storage cost (every classifier write maintains
metadata), UI surfacing (passive "last updated N turns ago"
tooltip vs active "stale fields" filter view), interaction with
chapter-close compaction (does compaction reset provenance to
"agent" or preserve original source?). Lands once v1 testing
surfaces real signal that the policy gap (manual-edit-vs-overwrite,
stale-tracking) bites.

#### Per-entity classifier-lock

Complementary to per-field provenance: a per-row, all-or-nothing,
opt-in `classifier_locked` boolean on `entities` (and on
`character_relationships` if applied there too) marks individual
rows the classifier may not touch. Classifier skips the row's UPSERT;
only user edits affect it.

Use case: "this character is my protagonist, I've spent time
authoring them precisely — don't let the per-turn classifier
rewrite their traits because the LLM described them in a slightly
different way."

Lands alongside or after the per-field provenance work above, once
real demand surfaces from users hand-curating specific entities.

#### Structural one-level containers on `ItemState`

[`data-model.md → World-state storage`](./data-model.md#world-state-storage)
ships v1 with descriptive-only containers — satchels and quivers
exist as ordinary item entities; their _contents_ live on the
holder (character.inventory + character.stackables). Structural
one-level containment was considered and deferred:

```ts
// v1.5 sketch — additive to existing ItemState
type ItemState = {
  at_location_id: EntityId | null
  condition?: string
  is_container?: boolean // default false
  contained_items?: EntityId[] // unique items only
  contained_stackables?: Record<string, number> // currencies / ammo
}
```

Convention: contained items can't themselves be containers
(recursion bound at one level). Container transfer cascades
contents (handing Kael's satchel to Aria moves contained_items

- contained_stackables along).

Open questions:

- **Cycle prevention** — app-layer; SQLite can't enforce that
  `contained_items` doesn't include the container itself
  transitively. Same family of bugs as `parent_location_id`.
- **Transfer cascade semantics** — when classifier processes
  "Kael handed Aria his satchel," it walks contents and
  re-parents them. UI should show this clearly (the contents
  visibly moving between holders, or just the container moving
  with a contents-attached badge).
- **UI tree depth** — character form gains a holder-tree
  rendering for contained items. Shape isn't drawn.

When v1.5 escalates: real signal that prose-driven satchel
handoff is unreliable (classifier consistently loses contents on
character-to-character transfer); strong RPG-style demand for
inventory-management UX; or testing surfaces "the AI keeps
forgetting the gold was in the chest, not on the floor."

#### `LocationState.stackables`

`CharacterState.stackables: Record<string, number>` covers
character-side fungibles in v1. Loose-fungibles-at-locations
("the chest at the Iron Tavern contains 200 gold") stay in prose;
when a character takes the gold, classifier creates the stack
reference on the character at that moment.

If real demand surfaces (looting scenes that need precise
location-side tracking; multi-character looting where prose-only
loses precision), add the same shape to `LocationState`:

```ts
type LocationState = {
  parent_location_id: EntityId | null
  condition?: string
  stackables?: Record<string, number> // NEW
}
```

Same cross-holder key-normalization concern as character
stackables (chapter-close lore-mgmt handles).

#### Named fungibles with descriptions

Stackables-as-string-keys covers the common fungible cases
(currencies, generic ammo, generic supplies) but can't carry
entity-level rich data. The "magical arrows blessed by Vael, +1
to hit, glow faintly in dark places" case has no place for the
description in v1.

Two routes when the case lands:

- **Unique item entity covering the whole batch.** "Quiver of
  Vael-blessed arrows" is one item entity with description; user
  treats it as a single named item that gets depleted. Classifier
  manages the batch level. Works for set-sized batches.
- **`entity_stacks` table.** Promoted shape — stackables become
  entities with their own row + description, plus a stack table:
  ```ts
  entity_stacks {
    item_id FK
    holder_kind: 'character' | 'location'
    holder_id: EntityId
    count: number
  }
  ```
  Symmetric for character + location holders. Loses the
  Record<string, number> simplicity for currencies and gains real
  entity-level data for named fungibles.

Decide route at design pass; lean unique-item-as-batch for
narrow cases, `entity_stacks` if/when broader stackable-with-description
demand emerges.

#### Token-trigger classifier cadence mode

`stories.settings.classifierCadence` ships v1 as a single number
(entries between periodic classifier runs). The original schema
was a discriminated union — `{ mode: 'turns' | 'token-trigger',
value: number }` — but the token-trigger variant was dropped from
v1 because the buffer-aware overlap UX
([`memory/cadence.md → User-tunable knobs`](./memory/cadence.md#user-tunable-knobs))
pairs cadence with `partialChapterBuffer`, which is entry-counted;
pairing those across two different units (turns vs tokens) is hard
to reason about and the indicator math gets noisy.

Real signal that token-trigger is wanted (long entries pushing
classifier work too far apart, or short entries running classifier
too aggressively) would justify reintroducing the union.
Reintroduction is additive — the schema goes from `number` to
`{ mode, value }`, the UI adds a mode picker. No data migration
beyond field-shape lifting.

#### Native `crypto.randomUUID` uses `Math.random`, not a CSPRNG

ULID was dropped, so every id flows through `generateId` →
`crypto.randomUUID`, and the `lib/polyfills` shim fills Hermes's
missing global `crypto` with a `Math.random`-backed v4 `randomUUID`
(native only; web, Electron, and Node keep their secure `crypto`).
Fine for these local, single-user primary keys — they need
uniqueness, not unpredictability. Revisit only if an id ever becomes
externally exposed or guessing-sensitive, or a real crypto need
appears (e.g. asset sha256 content-addressing): point the shim at
`expo-crypto`'s `randomUUID` — one file, one native dep, a
dev-client rebuild.

#### A delta whose target table left the registry cannot be reversed

`reverseReplayDeltas` resolves `deltas.target_table` through the
runtime registry and throws `unknown target_table` when it misses, so
an orphan written by a build that carried a domain the running build
does not is unreversible by any retry. For a pass's orphan, boot then
leaves its branch `running` indefinitely
(`resetStuckClassifierRunState`), so it takes no turns and no fork
leaves it behind: every Send fails with the recovery error
([`memory/classifier.md → Failure policy`](./memory/classifier.md#failure-policy)),
a fork whose copy would carry the orphan refuses, and one from before it
must reverse the orphan's deltas on the copy, which fails the same way
([`data-model.md → Branch model`](./data-model.md#branch-model)). Reaching it requires running a build older than its own
data — a downgrade, or a domain renamed without a migration. Not
corruption, and not otherwise reachable. Of the other reversal
failures, only the
[migration case](#multi-version-undo_payload-apply-dispatcher) and
[an integrity refusal](#a-boot-recovery-refused-as-an-integrity-error-never-settles)
outlive a boot; the rest are transient DB IO and self-heal on the next
boot.

The obvious remedy is wrong and is recorded here so it is not
re-proposed: deleting the orphaned rows would erase undo history,
since deltas **are** the undo stack (`undoLastAction` reads them
through `selectUndoTarget`), while leaving the writes they describe on
disk — the next ctrl-Z would then reverse an older action against a
state it never saw. A real fix needs the registry to carry retired
table descriptors, or the reversal to degrade to a row-level no-op.

Parked 2026-08-25 as a non-issue until a downgrade path exists; a
`pipeline.recovery_failed` log naming `unknown target_table` in the
field is the signal to revisit.

#### The classifier can read a window holding un-reversed writes

Boot holds a branch back from the cadence only when its own
`classifier_status` was left `running` and the pass's own orphan
didn't reverse (`resetStuckClassifierRunState`). Another kind's failed
reversal holds nothing, whatever the classifier's state — so the
cadence can fire over a window carrying those un-reversed writes. That
is chosen, not missed: holding on any kind's orphan would stop a
branch's turns, possibly for good, over a fault whose startup copy
promises no stop
([`generation-pipeline.md → Recovery-failure policy`](./generation-pipeline.md#recovery-failure-policy)).
The cost is that the next pass reads prose including the failed run's
leftover writes, which the turns since already build on.

Benign in every reachable case, which is why it is parked rather than
fixed:

- **On the boot path it needs the version skew above, or a close.** Every other
  reversal failure is transient and the next boot's retry clears it,
  or is
  [an integrity refusal](#a-boot-recovery-refused-as-an-integrity-error-never-settles),
  which boot meets only for a pass's or a close's orphan. A pass's
  branch it holds back. A close's it doesn't: each of a close's writes
  is cited and stands alone, so until a later boot reverses it a pass
  reads a partial close, which is benign
  ([`memory/chapter-close.md → Failure modes`](./memory/chapter-close.md#failure-modes-and-atomic-rollback)).
- **In-session it needs a later turn or Send.** A pass starts only
  from a turn's commit (per-turn's `chainsTo`) or before a turn at
  Send, when one is owed
  ([`memory/classifier.md → Failure policy`](./memory/classifier.md#failure-policy)),
  so the failed run itself does not start one.
- **What is stranded is not duplicate material.** A failed reversal
  leaves the aborted run's own entry and its piggyback facts on disk
  _and_ on screen — the patchers never ran either, so the store keeps
  the row too. The classifier then reading that prose is the ordinary
  piggyback/classifier division of labour over a turn that, to the
  user, happened. The real duplication case — the classifier re-reading
  the window its own interrupted pass half-wrote — is covered.

The obvious remedy is wrong and is recorded so it is not re-proposed:
a run-start gate goes through `checkConcurrencyContract`, which gates
**every** kind including `per-turn`, so it would block the user from
submitting a turn to protect a pass that isn't running. A correct version has
to be scoped to the kinds that re-derive from a window, and needs the
concurrency contract to learn about orphans.

Parked 2026-08-25 after the boot-recovery work closed the reachable
half; widened 2026-10-23, when the boot reset stopped holding a branch
on another kind's orphan. Duplicated happenings observed after a failed
reversal are the signal to revisit.

#### A boot recovery refused as an integrity error never settles

A pass or a close whose abort's own reversal fails leaves its writes
to boot recovery, and its gate lifts anyway (a close's re-run holds its
branch until the restart instead)
([`generation-pipeline.md → Recovery-failure policy`](./generation-pipeline.md#recovery-failure-policy)),
so the user can write to the branch before recovery runs; a boot whose
recovery failed leaves the same window until the next one. If the
latest scene names a character the pass created and the user deletes
it in World, the delete's tail-scene update still names it. Recovery
would prune that delete with the create it holds, so it refuses as
`write-back`
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)),
writes nothing, and leaves the marker open. Every boot refuses again
while that delete stays in the log: the "Recovery incomplete" modal
shows at each startup, without promising a retry, and for a pass,
boot leaves the branch `running` (`resetStuckClassifierRunState`), so
it takes no turns: every Send fails with the recovery error
([`memory/classifier.md → Failure policy`](./memory/classifier.md#failure-policy)).
Its prose and facts are intact, and a branch from an entry before the
orphan can continue, but v1 has no "drop orphan" affordance to clear
it. It takes two faults in one session: a database error during the
abort's reversal, then that delete.

The remedy is to settle such an orphan at recovery: on an integrity
refusal, close its `pipeline_runs` row as `failed` and keep its writes
as ordinary history, which CTRL-Z steps over as it does any pass.
The branch's turns resume, at a cost: the pass's partial facts stay, and
the next pass may derive some of them again, so duplicates are
possible.

Parked 2026-10-05 as too rare to trade for those duplicates; a user
report of a branch whose every Send fails with the recovery error, or a "Recovery
incomplete" modal that persists across restarts, is the signal to
revisit.

#### An abort waits on its phases, except a thrown parallel branch

`runPipeline` reverses a run only once `runPhases` returns, so a cancel
signals the phases to stop and then waits for them to return, and a
parallel group waits on every branch. One path does not wait: a branch
that **throws** (an `ActionRejectedError` out of `handleEvent`, say)
rejects `Promise.all` at once, and `abortRun` reverses and prunes while
a sibling can still emit `delta_emitted`. That write lands under the
run's `actionId` after the reversal read the log, survives the prune,
and reads as the next undo head.

Latent: no shipped pipeline declares a `parallel:` group, and cancel is
quick in practice because phases forward the abort signal to their LLM
calls.

The fix is to stop listening rather than wait: once a run aborts,
`handleEvent` drops further `delta_emitted`, and `abortRun` reverses as
soon as the writes already in flight settle, not when the phases
return. Two catches keep it from being a one-liner. A write in flight
must still finish before the reversal reads the log, or it escapes the
prune. And phases also write directly through `ctx.db` (classifier
status, for one), which dropping events does not stop, so each phase's
direct writes need auditing first.

Seen again 2026-10-05 in the reversal-integrity PR's review, which
found part of that fix in place: `handleEvent` dropped a `no-gate`
run's write once the run had left txState. That drop went with the
no-gate write phase when the periodic classifier became gated, and it
covered only `no-gate` runs, so the straggler above is unguarded.
Dropping from the abort on, as above, is the fix. Waiting for every
sibling to settle before the run aborts would also close it, but
contradicts the abort's "no drain" step in
[Run state transitions](./generation-pipeline.md#run-state-transitions),
so it needs a canon edit first.

Parked 2026-09-13 from the PR #513 review; the first pipeline that
declares a `parallel:` group, or a cancel that visibly lags, is the
signal to revisit. Seen again in 5.5a's review, shown by probe on both
write paths: a throw out of a group dispatch (`delta_group_emitted`)
rejects `Promise.all` the same way as `delta_emitted`'s; routed from
triage 2026-11-14.

#### A run that throws after its writes is unwound over them

The orchestrator unwinds a run whose drive throws
([Chained transition](./generation-pipeline.md#chained-transition--no-user-edit-window)):
the gate goes down and `run_complete` reports a failure, but the run's
writes and its open `pipeline_runs` marker stay on disk for the next
boot to reverse. A user who takes a turn in between builds on them,
and that boot then reverses the orphan from under the later turn,
which the recovery copy describes as the last AI response. A second
gap sits beside it: a throw after `finishRun` has swapped in a
successor leaves that successor registered and never driven, so the
gate holds until a restart. Probed in the 2026-10-24 triage pass's
slice review by dropping the registry inside a phase and by a throwing
`endTurn`.

Latent: no production code throws there. The event bus catches
listener throws, the logger doesn't throw, the registry is static and
`settleUserWrites` uses `allSettled`. `abortRun`'s uncommitted-reversal
path takes the same stance, leaving writes for boot. Calling `abortRun`
before unwinding would reverse the run while the app is open.

The signal is a production throw path into the unwind after a phase
has written, or one after a commit.

#### A store sync that fails after a committed reversal leaves stores stale

Every reversal commits its database writes first, then patches the
in-memory stores to match (`emitCommittedPatches`, and redo's own
loop). If a patch throws, the database is right but the stores are
not: the sync stops at the first failing patch, and the reader's
recovery reloads only `entriesStore` (`reload()` reads recent entries),
so rows the reversed action touched in other stores (entities, lore,
happenings) stay on screen until the story is reopened. A user cancel
is also relabelled: `abortRun` records `'aborted'` in
`pipeline_runs.outcome` inside the transaction, then reports
`'failed'` on the event bus and in logs, so the reader shows a failure
entry with Retry instead of handing the draft back. Retry is safe, as
the reversal already landed.

Unreachable today: patchers are Map updates plus a Zustand `setState`,
and each patched store guards its subscribers
([observability.md → Ingress](./observability.md#ingress)), so a
subscriber's throw, React's "Maximum update depth exceeded" included,
never reaches the patch. Only patch logic that throws would. Nothing
reads `pipeline_runs.outcome` either.

The fix is a branch-wide resync on any committed store-sync failure,
rehydrating every patched store for the loaded branch; a cancel can
then keep its `'aborted'` outcome. Relabelling the outcome alone is
the wrong remedy: the reader resyncs only on `'failed'`, so `'aborted'`
without the resync leaves the stale rows showing.

The reader's undo, redo and rollback say `Please try again.` on that
failure, as for any throw (`useReaderUndo`'s guard, the rollback's
`runAction`), though the reversal landed: trying again undoes or redoes
the next group back, which after a re-run's CTRL-Z is usually the close
it just restored. A re-run's undone close keeps its own warning. The
chapter delete, the re-run's shortcut, regenerate and the prose edit
already re-hydrate on that failure, so the branch-wide resync would
replace four per-caller copies. Folded in from triage 2026-11-22,
raised by Slice 5.13's reviews.

Parked 2026-09-13 from the PR #513 review; a delta-patched store
gaining patch logic that can throw (validation, a must-exist
invariant), or anything starting to read `pipeline_runs.outcome`, is
the signal to revisit.

#### A write that commits while a story opens is lost from its stores

`loadOpenStory` (`lib/actions/stories/operational.ts`) reads every
working-set table one after another, then hydrates them all together,
so a write committing in between is lost from the store, either way: if
the store already holds that branch, the write's patch applies and the
hydrate overwrites it; if not, the patch is dropped
(`lib/stores/factory/working-set-store.ts`, a branch the store doesn't
hold) and the hydrate brings the older rows. World and the other store
readers show the old row until the next open. The 2026-11-14 triage
pass found no writer that lands in that window today: leaving a story
cancels its runs and waits for idle, boot waits for crash recovery, a
reload ends every run, and M6.3's branch switch is settled to wait on
the gate. The one store guard that let the stale copy change a write,
`promoteStagedEntity`'s, went in the same pass. A deep link into
another story while one is busy skipped the story-leave guard; release
builds now drop external links, leaving it to dev builds
([Deep links via URL scheme](#deep-links-via-url-scheme)). A close's failed click
pre-flight writes its system entry through `raiseSystemEntry`, one more
patching writer.
**Revisit signal:** an open or re-hydrate path that can run while a
write on that branch commits. Raised in 5.5a's review; routed from
triage 2026-11-14.

#### The reversal closure doesn't follow ids inside JSON columns

`REF_COLUMNS` in `lib/actions/delta/live-refs.ts` registers link-table
columns and, inside JSON, only a place's `state.parent_location_id` and
a character's `state.faction_id`, which a reversal clears rather than
follows
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)),
so `selectReversalSet` in `lib/actions/delta/row-closure.ts` never
reaches the other ids held inside JSON: `entities.state`'s
`current_location_id`, `at_location_id`,
`lastSeenAt.locationId` and `lastSeenAt.entryId`, its `equipped_items`
and `inventory` arrays (all in
`lib/db/entities/entity-state-schema.ts`), and
`story_entries.metadata`'s `sceneEntities`, `currentLocationId` and
`injectedHappenings`. A reversal that removes an entity or a happening
could leave one of them naming it; the periodic classifier skips such
an id in all three.

Not reachable for `state`, verified by reading in the 2026-10-05
triage pass: the periodic classifier created only characters then
(`lib/classifier/plan.ts`), and no `state` field names a character;
CTRL-Z is newest-first, and rollback and regenerate windows take every
later write; prose-edit sweeps spare entity creates; and a pass's
abort runs under its gate. Inferred, not verified: in the
boot-recovery window after an abort's own reversal failed
([Recovery-failure policy](./generation-pipeline.md#recovery-failure-policy)),
a later turn's piggyback or a tail scene edit can name the pass's new
character in `sceneEntities`, and recovery then reverses the create
with no refusal. A dangling id never crashes, but the same state
renders more than one way: Overview's single-reference regions show
"Entity no longer exists" (`refTargets` in
`components/world/overview/overview-parts.tsx`) and the entity picker
shows "Missing entity". A dangling parent reads as unplaced on Overview,
whose "Part of" shows `Location unknown` (`realPlacementOf` in
`lib/world/placement.ts`), while the Connections parent picker still
shows "⚠ Missing entity" for it (`PlacementPicker` in
`components/world/detail/placement-field.tsx`); no writer leaves one
any more, since a delete and a reversal mark the place unplaced.
`namesId` in `lib/actions/delta/reverse-replay.ts` already
walks nested payloads, so the write-back refusal covers ids in
`state`.

The first revisit signal, a machine writer creating entities other
than characters, fired 2026-10-10, when the per-turn writer began creating
locations and items
([`piggyback.md → New locations and items`](./memory/piggyback.md#new-locations-and-items)),
whose ids land in `currentLocationId`, `sceneEntities`, characters'
`current_location_id`, `inventory` and `equipped_items`, and a child
location's `parent_location_id`. Re-checked by reading the reversal
canon, still not reachable: a create sits in its turn's action group,
so the reasons above hold for it, with a branch fork's reverse-apply
also taking every later write and an aborted turn having nothing after
it. The boot-recovery caveat above stands.

Re-checked 2026-10-16 for the places a pass creates from mentions
([`classifier.md → Mentioned places`](./memory/classifier.md#mentioned-places)),
by reading the reversal canon and code, and wrong for the parent: a
pass anchors each place on its own turn, so a child can sit on an
earlier turn than its parent, and a rollback or regenerate that removed
the parent's turn spared the child, left naming a parent that existed
nowhere. Since 2026-10-17 the reversal clears that parent instead, so
the child keeps its facts, unplaced since 2026-10-20.

Re-checked 2026-10-17 for the remaining fields, by reading the reversal
canon and code: still not reachable outside the boot-recovery window.
A pass writes none of them, only a new place's parent
(`lib/classifier/plan.ts`), and every other write naming a place lands
after its create, so after its parent's too. CTRL-Z reverses the
parent's create only once every later group but a pass's is undone, a
rollback or regenerate that removes the parent's turn takes every later
turn and every null-anchored edit after its target, a prose edit's
sweep spares entity creates of every kind (`isReversible` in
`lib/actions/story-entries/classifier-facts.ts`), and a pass's abort
runs inside its write lock, which it takes only when no turn is in
flight. In the boot-recovery window above, an entry's
`currentLocationId`, a character's `current_location_id` or
`lastSeenAt` and an item's `at_location_id` can still name a place
recovery removes. A user's move of another place under it is cleared
too, leaving that place unplaced
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
A move under it and back off it was not: the place stayed where the
user left it, but the later move's undo still named the removed place,
so a later CTRL-Z of that move wrote the dead id back (closed
2026-10-18, below). The `write-back` refusal checks only the groups of
the deletes recovery prunes.

Re-checked 2026-10-18 for the factions design
([`classifier.md → Factions`](./memory/classifier.md#factions)): a pass
now writes a character's `faction_id`, and a membership can sit on an
earlier turn than the faction it names, or name a faction the user
created whose create CTRL-Z then undoes. So `faction_id` joined the
registry beside a place's parent, cleared when a reversal removes its
faction, and an undo or a redo never leaves either reference naming a
row that doesn't exist, writing null instead
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
That also closes the place case above: a later CTRL-Z of a move under
a removed place and back off it writes null, not the dead id. Both
were implemented 2026-10-18. The fields left are the rest of the list
above, which no pass writes.

A fix adds these fields to the registry's JSON-path references, which
the closure reads through `json_extract`; the arrays need `json_each`.
Parked 2026-10-05, re-checked 2026-10-10, 2026-10-16, 2026-10-17 and
2026-10-18; the signal to revisit now is a machine writer of another of
these fields outside a turn.

The group runner's conflict check, the registry's second consumer, has
the same blind spot: `rowRefs` (`lib/actions/delta/live-refs.ts`)
covers link-row columns, a place's parent and a character's faction
but not the other ref fields inside an entity's `state` or an entry's
`metadata`, so `groupConflict` refuses a place written under a parent,
or a character given a faction, that the same group deletes, but can't
refuse a write through another field that names such a row. Planners
avoid it by discipline (4.2c's merge rewrites every ref to the loser
before deleting it, and the entity delete clears the tail's scene
fields); nothing checks it. Folded in from triage
2026-10-09.

Nor does the write path stop a dangling parent: the entity create and
update handler accepts a `parent_location_id` naming no row (cycle
check only, `lib/actions/entities/register.ts`). And the World resolve
dialog's `same-parent` line reads "Both are top-level places." for a
flagged row whose parent names no row (`sharedParentName` in
`components/world/use-collision-resolve.ts` returns undefined for root
and missing alike). Folded in from triage 2026-10-11.

#### An entry asset outlives a rewind of its entry

The manifest has a rewind remove a branch's `entry_assets` rows for
`B..head` ([Branch model](./data-model.md#branch-model)), but the
entry-assets registration (`lib/actions/entry-assets/register.ts`)
declares no link from `entry_id` to `story_entries`. A rollback or fork
removes an asset row only when the
[survival-anchor window](./data-model.md#survival-anchor) holds its
create. A create anchored on an entry before `B` that points the row
at an entry the window removes keeps the row, on the parent and on a
fork alike.
Nothing writes such a row: `createEntryAsset` has no production caller.
Slice 6.3's equivalence suite pins the window-created case only.
**Revisit signal:** the first production writer of `entry_assets`
(uploaded images, or image generation above). Found by Slice 6.3's
slice review (2026-11-24).

#### A kept create in a redo group fails redo with a raw SQLite error

When a user write keeps a machine create, the reversal re-owns the
create and leaves its row and delta in place
(`lib/actions/delta/reverse-replay.ts`). If that create is also in the
redo snapshot, `applyRedoLocked` (`lib/actions/delta/redo.ts`) INSERTs
the row `snapshotForRedo` captured, which never left, and hits a
primary-key error rather than a refusal; `refusingIntegrity` rethrows
it, the group stays on the stack, and every retry fails the same way.
Three shields keep it unreachable, verified by reading in the
2026-10-05 triage pass: CTRL-Z steps over periodic-classifier groups;
no non-periodic machine source creates relationships, the only table
with row-keeping columns; and a user's relationship writes carry no
entry, so a turn's CTRL-Z takes them with the turn rather than
counting them as keeping writes. A fix is a `kept-in-redo` refusal in
`buildUndoOps` when a re-owned create is also a redo row, plus a fifth
refused state in
[`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay).
Parked 2026-10-05; the signal to revisit is a non-periodic machine
source writing a table with row-keeping columns, or a user write to
one gaining an entry anchor.

#### A write grouped after its row's create reads the row as missing

Handlers read committed rows, so a row created earlier in the same
group reads as missing. `placeLocationHandler` takes no `GroupScope`
(`lib/actions/entities/state-patch-actions.ts`), and the
`partner-not-found` and each target's `... not found` refusals read the
same way. 5.5a marks all of them `gone`, so once the close's verdict
mapping reads marks the model would hear that a row it just created is
gone. The fix is reading the group's created rows through `GroupScope`,
not a mark special case. Nothing groups a create with such a write yet;
a close tool that does needs it. Wider than first raised (verified by
reading in the 2026-11-14 triage pass): any handler targeting a row
created earlier in the same group reads it as missing, and for
`updateEntity`, `updateLore`, `updateThread` and `updateHappening` that
rejects the whole group rather than marking the row gone. The same pass
gave `GroupScope.created` each created row, which a read-through would
start from. **Revisit signal:** a writer that groups a create with a
non-link write naming the created row. Raised in 5.5a's review; routed
from triage 2026-11-14.

#### Prompt-cache optimization

The [system and user halves](./architecture.md#system-and-user-halves)
cache only the system prefix, and only on the calls that recur at a
turn's pace. Beyond that:

- **The history.** With `fullChapterInBuffer` off, the window drops the
  oldest pair every turn
  ([`cadence.md → Composition rule`](./memory/cadence.md#composition-rule)),
  so nothing from the history on is reusable on any provider. Sliding
  in steps of several turns would hold the window's head still between
  steps, at the price of a window that varies by a step's worth of
  entries.
- **More Anthropic markers.** After the stable blocks of a user half;
  on the newest message of each step of an agentic tool loop, which
  resends the whole prompt every step and wants all of it cached; and a
  1-hour TTL for the periodic classifier, whose passes are often more
  than 5 minutes apart.
- **Other upstreams through OpenRouter.** The `openrouter` type marks
  the system prefix for a model id starting `anthropic/`, which its
  adapter sends on as `cache_control`
  ([System and user halves](./architecture.md#system-and-user-halves)).
  Another upstream behind OpenRouter that caches only at an explicit
  breakpoint gets no marker.
- **Measurement.** How each provider and server actually reuses a
  prefix. Legacy v1 found `llama-server` with a sliding-window model
  reusing nothing once a prompt diverged about 8k tokens before its
  end, so order alone may not serve every server.

Parked 2026-10-11; the signal is the prompt shapes settling, which the
prompt content pass began, with test data and per-provider measurements
to tune against.

#### A model whose chat template rejects the system role

Most calls now send a system message, from the template's system half
or, on the prompt-injection path, from the structured-output contract,
which adds one even when the system half is blank. Some older chat templates
refuse the role (Gemma 2's under `llama-server --jinja`, as recalled
rather than checked), which fails the call outright. Legacy v1 sent a
system message on every call without such reports. The fix would be a
model capability, detected and user-overridable like the others, that
folds the system half into the start of the user message. Parked
2026-10-11; the signal is a report of a model failing on the system
role.

#### A limited narrator in second and third person

Only first-person narration keeps to what the lead knows
([`principles.md → Narration`](./ui/principles.md#3-narration--the-prose-person-the-ai-writes-in)).
A limited narrator would keep second- and third-person narration
there too: a prompt variant of the standing instructions, chosen per
story, reading the happening rows that already name who knows each.
Should the prompt not hold the line, retrieval's scope can tighten to
the lead
([`retrieval.md → POV-awareness scope`](./memory/retrieval.md#pov-awareness-scope)).
Parked 2026-10-29 by the prompt content pass's design; the signal is
users asking for it, or play showing the omniscient narrator giving
away what the story should keep back.

#### Unicode case folding for names and terms

Names, keyword terms and stackable keys compare lowercased
(`normalizeTerm` in `lib/keyword-terms.ts`, `toLowerCase()`), not case
folded, so `Strauß` and `STRAUSS` don't match. Full folding needs a
fold table, since JavaScript has none built in, and would change stored
stackable keys and the namesake haystack together. Default folding
wouldn't match Turkish `İzmir` to `izmir` either; only a
Turkish-specific fold does. Parked 2026-10-24; the signal is a story
whose names or terms differ only by a folding pair and get treated as
different things.

#### A profile name differing only by non-ASCII case can land from a stale view

The write-time guard compares `lower(trim(name))` in
SQLite (`lib/actions/settings/profile-name-guard.ts`), and SQLite's
`lower()` folds ASCII case only, while the panel's check,
`sameProfileName` (`lib/ai/profile-names.ts:2`), folds with
JavaScript's Unicode `toLowerCase`. So `Éclair` beside `éclair` lands
only when the create or rename comes from a stale view of the
profiles: the current panel refuses it, and the guard refuses every
ASCII-case race. Kept as is by the developer (Q81: B). Found at Slice
7.11's PR review (2026-12-17). **Settled by** ICU in SQLite, or a
stored normalised name the guard compares, a profile schema change. **Revisit signal:** a profile schema change, which can add the normalised name the guard compares. Routed from triage 2026-12-20.

#### A skipped guarded catalog write can be toasted as saved

`storeModelCatalog` checks the endpoint against the store
(`lib/actions/settings/catalog-store.ts:147-151`), then writes through
a SQL `CASE` that skips when the row's endpoint differs (`:98`). A
session commit landing between the two skips the write. If the row's
read-back then fails and so does the store's re-read,
`readRowProvider` throws `AppSettingsStaleStoreError` (`:54`) without
knowing whether the write landed, as `lib/actions/settings/errors.ts:1-5`
documents, and App Settings' immediate-write helper
(`components/app-settings/immediate-write.ts:42-45`) shows
[C2](./implementation/milestones/07-providers-app-settings-onboarding/milestone.md#c2--settings-writes)'s
"saved, but the app's copy is stale" for a write that never landed. The window is a few milliseconds and
needs two failed reads. Found during Slice 7.4's CodeRabbit review
(2026-12-06). **Settled by** a C2 carve-out for guarded writers, or a
split of 7.3's error (`landed: 'yes' | 'unknown'`). The same guarded path serves `recordProviderEmbeddingDim`. **Revisit signal:** a real read failure on the settings row, which is the only way the window opens. Routed from triage 2026-12-20.

#### Calibrating the token estimate per model

The context window check compares an o200k estimate against the window
with no margin
([`architecture.md → The pre-send check`](./architecture.md#the-pre-send-check)),
and the estimate drifts by model and language: Gemma 4 counts English
6 to 7% higher than o200k and Japanese 25% lower. A Japanese story is
then refused up to a quarter before the real limit, and the only
workaround is a figure above the true window. A calibration would scale
the estimate per model by the ratio of reported to estimated input
tokens, which every call already logs at debug level; it needs a rule
for how many calls to trust and how fast the ratio moves. The same
ratios set the truncation cross-check's `0.5` threshold
([`architecture.md → Truncation cross-check`](./architecture.md#truncation-cross-check)),
a starting value that sits clear of the drift measured so far. A
probe of single paragraphs through the dev router's `/tokenize`
(Gemma 4, 2026-10-27) put Gemma's count over o200k's at 0.36 for
Amharic and 1.49 for Armenian, outside that margin either way: an
Amharic story would be refused well before its window and warned about
on every call, and an Armenian one cut by up to two-thirds without a
warning. The same probe read English at 0.98, not the 6 to 7% above;
whole prompts, where the English instructions weigh in, weren't
measured. Parked
2026-10-26; the signal is refusals near the window, a truncation
warning on a server that didn't truncate, or the logged ratios sitting
far from 1 for a model in use.

#### Overflow shapes beyond llama.cpp's and OpenAI's

**Overflow recognition misses shapes beyond llama.cpp's and OpenAI's.**
[`architecture.md → Recognizing an overflow rejection`](./architecture.md#recognizing-an-overflow-rejection)
is verified against those two servers only. Checked in SGLang's
source (`tokenizer_manager.py`), a server canon names under
[Detection](./architecture.md#detection): a prompt over its window
is a 400 reading "The input (N tokens) is longer than the model's
context length (M tokens).", which no canon keyword matches, so it
reads as a plain provider failure. A "context length" keyword would
catch it and LM Studio's wording, but may also catch a max-output
rejection phrased against the context length, whose remedy is a lower
max output, not a shorter prompt. Recalled by the context
window check's reviews and not checked against each server:
Anthropic rejects a prompt plus `max_tokens` with "input length and
`max_tokens` exceed context limit", and LM Studio says "context
length"; neither matches a canon keyword, so both read as a plain
provider failure. `@ai-sdk/anthropic` sends the model's whole max
output as `max_tokens` when the profile sets none, and Anthropic's
docs say models from Claude 4.5 accept such a request and stop at the
window (`model_context_window_exceeded`, read as a `length` cut-off),
so only earlier models reject it. Gemini's OpenAI-compatible endpoint may wrap its
error body in an array, which still matches by keyword but quotes the
whole JSON as the provider's message. An overflow sent inside the
stream after an HTTP 200 isn't recognized past the first chunk, where
`@ai-sdk/anthropic` rethrows an error as an `APICallError`:
`@ai-sdk/openai-compatible` hands over the chunk's error object, which
`ai` wraps in an `AI_StreamProviderError` (the server's message, type,
code and status), still not an `APICallError`, so the turn fails as a
provider `network` error, or,
reproduced through the real SDK, as a provider timeout when a stall
follows, because an expired stream fails as a timeout
([`generation-pipeline.md → Two retry tiers, both at phase level`](./generation-pipeline.md#two-retry-tiers-both-at-phase-level));
the servers above reject an overflow with a 400 before streaming.
Raised by the context window check.

A real server's overflow reading as a plain provider failure is the
signal to revisit; none we run sends these shapes.

#### Clamp a default max output to the window

**A call that falls back to a default max output is sent it unclamped.**
When the model's window is known, such a call (a close step, the
boundary call) would send the smaller of the default and the window
less the prompt estimate; a profile's own max output is never clamped.
Parked 2026-11-18 on the developer's call, "most likely a non-issue for
vast majority of users": the remedy stands in canon, the profile's max
output ([`chapter-close.md → When a task stops`](./memory/chapter-close.md#when-a-task-stops)).
A clamp would fix a server that counts `max_tokens` against the window
(vLLM), where a call whose prompt passes the window less 16,384 is
refused: a full part's first step on small windows (roughly under 47k
tokens), a late step on larger ones. It fixes the refused reservation
only: a reply longer than the room left is cut whatever `max_tokens`
says. It would not fix a model whose output cap sits between 8,000 and
16,383 tokens, which gets a 4xx whatever the window. The refusal is
recognized as an overflow by
[the overflow keywords](./architecture.md#recognizing-an-overflow-rejection)
(not checked live) and surfaces as a context-window failure. Its copy
(`closeContextWindow.provider` in `locales/en/reader.json`, and
"outgrew the context window" in `chapters.json`) names raising the
window or switching the agent, never max output, so a revisit should
also name that remedy. Raised by Slice 5.10's budget review.

A user on vLLM, or on a model with an output cap between 8,000 and
16,383 tokens, hitting the 4xx or the overflow refusal is the signal to
revisit.

#### Stop a task that makes no progress

**A task whose calls are all refused runs on to its step budget.** It
would end after k consecutive steps whose calls were all refused (an
unknown id, an invalid input), instead of spending the rest of its 64
steps resending them. Parked 2026-11-18 on the developer's call: one
64-step budget stands for every task, as committed, with no per-task
budgets, and the budget is what ends a stuck loop
([`chapter-close.md → When a task stops`](./memory/chapter-close.md#when-a-task-stops)).
A stop would save a stuck task's steps, tokens and wall time up to the
budget: the first probe's run 7 had Upkeep send `update_item` on an
invented id seven times (`id-unknown`) until its budget ran out. Raised
by Slice 5.10's measure and review.

A stuck task's steps, tokens or wall time showing up in play or a probe
is the signal to revisit.

#### A per-provider switch for stream usage

The Chat Completions types (OpenAI-compatible, NanoGPT, NVIDIA NIM,
OpenRouter) always ask for streamed usage through `stream_options`,
which the truncation cross-check needs
([`architecture.md → Truncation cross-check`](./architecture.md#truncation-cross-check)).
A server that rejected the field would fail every streamed call to it,
with no way for the user to turn it off, since custom JSON can't
replace a reserved key; none of the servers surveyed does. The fix is a boolean on the provider instance, on by default.
Parked 2026-10-26; the signal is a report of a server that rejects
`stream_options`.

#### OpenRouter's `anthropic/` ids get the converted schema under `force-on`

`generateStructured` converts the sent schema on every
strict wire, OpenRouter included (`sendsStrictSchema`,
`lib/ai/generate.ts`), so a `force-on` call on an `anthropic/` model
sends every property required and each optional one as an `anyOf`
with `null`. The converted fallback classifier and periodic-pass
schemas carry 18 to 39 union-typed properties, past the 16 Anthropic's
structured outputs document for a request; whether OpenRouter's
translation to Anthropic meets that limit is unverified. Found at Slice 7.6's final review (2026-12-13).
**Settled by** a `force-on` classifier call on an OpenRouter
`anthropic/` model, then sending that id the unconverted schema if it
is refused. Checked by the 2026-12-20 triage pass: the unconverted fallback classifier and periodic-pass schemas also carry 18 and 35 to 38 optional properties, past the 24 Anthropic documents, so sending that id the unconverted schema would fail the periodic pass too on any wire that forwards it to `output_config.format`; the direct Anthropic adapter routes such schemas to its JSON tool instead. **Revisit signal:** a refused `force-on` call on an OpenRouter `anthropic/` id, or a chance to probe one. Routed from triage 2026-12-20.

#### Google custom JSON aliases beyond Slice 7.11's reserved spellings stay unreserved

`GEMINI` in `lib/ai/custom-json.ts:43-53` reserves
`system_instruction`, `tool_config`,
`generationConfig.max_output_tokens` and `generation_config` whole,
but not `safety_settings`, while the app sends `safetySettings` on
every Google call (`lib/ai/provider-options.ts:36-41`; the adapter
places it at `node_modules/@ai-sdk/google/dist/index.js:3715`). The
snake_case twins nested inside `generationConfig` (`top_p`,
`thinking_config`, `response_json_schema`) go out beside the
adapter's `topP`, `thinkingConfig` and `responseJsonSchema`
(`index.js:3696-3711`). How Gemini treats the duplicate field is
unverified. Found at Slice 7.11's implementation (2026-12-16).
**Settled by** a probe of a duplicate field against Gemini, then
reserving the aliases or leaving them to the user. Narrowed by the 2026-12-20 triage pass: the app never sets `topP` or `topK`, so `top_p` can't collide (JSON drops the adapter's undefined); the twins that can are `safety_settings` (always) and `generationConfig.thinking_config`, `.response_json_schema` and `.response_mime_type` (when the app sends their camelCase form). Only a user typing snake_case into an advanced field meets it. **Revisit signal:** a Gemini probe of a duplicate field, or a user report; reserving those four paths loses nothing, since the camelCase spelling still works. Routed from triage 2026-12-20.

#### Pre-filling the embedder's window from the catalog

The embedder's `maxInputTokens` is user-supplied only
([`memory/retrieval.md → Capability flags — provider-side`](./memory/retrieval.md#capability-flags--provider-side)),
while the generation window is pre-filled from `max_model_len` and
`meta.n_ctx` where a server publishes them
([`architecture.md → Detection`](./architecture.md#detection)). For an
embedding model served by vLLM, `max_model_len` is its input limit, so
the same read could pre-fill the embedder's window; what llama.cpp's
`meta.n_ctx` means for an embedding model, whose batch size also bounds
an input, is unchecked. The catalog fetch already stores vLLM's
`max_model_len` as an embedding model's `contextWindow`, so the read a
pre-fill needs exists (the context window check, 2026-10-27). Parked 2026-10-26; the signal is users of
self-hosted embedders leaving the window unset and hitting the silent
truncation it warns about.

#### Two closes in one turn when auto-close is turned on late

A region far past the threshold, as turning auto-close on late or
lowering the threshold leaves one, owes a close at the next Send. Send
runs it before the turn, ending at most one and a half thresholds in,
and the region past that end can still owe one, so the turn's own chain
can close again after the reply
([`generation-pipeline.md → chainsTo on predecessor`](./generation-pipeline.md#chainsto-on-predecessor)).
Phase 1's bounds mean to close such a region one chapter a turn
([`memory/chapter-close.md → Phase 1`](./memory/chapter-close.md#phase-1--boundary-selection));
two in one turn doubles the wait and the memory banner. Unmeasured:
Slice 5.10's check didn't run, since `chapter-close-auto` seeds
auto-close on (its
[Implementation notes](./implementation/milestones/05-chapters-chapter-close/slices/10-two-starts.md#implementation-notes),
Monitor items, "Two closes in one turn"). **Revisit signal:** seeing it
in play, or a test that turns auto-close on late. Parked 2026-11-18
from the slice review (developer).

#### Recovery order after an orphan's failure on a re-run's branch

Boot recovery reverses orphans newest first and carries on past a
failure
([`generation-pipeline.md → Crash recovery`](./generation-pipeline.md#crash-recovery-via-pipeline_runs-marker-table)).
When a newer orphan's reversal fails without committing, two shapes on
its branch go wrong. An older re-run's write-back then finds the newer
orphan's delta above its floor, so it takes the fallback: its close is
undone and its journal deleted, and a later boot can't restore it. And
when the newer orphan is a re-run whose write-back failed, an older
pass's work sits in its journal, so the pass's recovery finds no delta
and deletes its marker; a later boot's write-back then revives that
pass's finished work with no marker left to reverse it. Both need a
transient failure on one boot. The fix: after a newer orphan's
uncommitted failure, defer the older orphans on its branch, or leave
their zero-delta markers open, until a later boot. It changes canon's
recovery loop, where one bad orphan can't block the rest. **Revisit
signal:** a recovery failure report on a re-run's chain. Parked
2026-11-21 from Slice 5.13's PR review (developer).

#### A re-run confirm's counts read before its shortcut

A re-run's confirm counts what the re-run reverses as it stands after
the rollback shortcut removes the turns since: its preview leaves out
the deltas the shortcut reverses, judges survivors, created lore and
ref clears as after them
([`chapter-timeline.md → Re-run a close`](./ui/screens/chapter-timeline/chapter-timeline.md#re-run-a-close)).
The rest of the re-run's reversal set is still selected against the
state before the shortcut, so the confirm can differ from what 5.12's
delete preview reads after the rollback when a turn since keeps,
references or deletes a row the close created: the closure's
by-reference removals and its user-kept rows, and copies held in a
turn's delete payload (a turn creates a character in a faction the
close created and a user edit deletes her: the confirm reads 3 changes,
the post-rollback delete preview 2). The cost line's token count also
reads the chapter's entries before a shortcut that removes its end
reply. Only the confirm's numbers diverge: the re-run itself runs on
the state the shortcut leaves. The structural fix computes the preview
on the post-shortcut state by construction, which needs a read inside a
transaction across the desktop IPC proxy and expo-sqlite; today
`runInTransaction` takes writes only. **Revisit signal:** a re-run
confirm's counts visibly differing from what the re-run did. Parked
2026-11-21 from Slice 5.13's Task 16 review (developer).

### Memory pipeline (parked)

#### Embedding through a native provider type

Only an OpenAI-compatible provider embeds in v1
(`lib/embedder/provider-support.ts`). The v1 app had no embedding
transport to port, and each native type (OpenAI, Google, and the
gateways that proxy them) has its own embeddings route, auth and batch
limits. Native provider cards read `Embedding models · none`, and
onboarding's provider-embedder group appears only for an
OpenAI-compatible pick. Parked at Milestone 7's promotion (2026-12-02,
its R9). **Revisit signal:** users asking to embed through a hosted
provider they already hold a key for, with no OpenAI-compatible route
to it.

#### Tokenizer assignment for a provider embedder

A provider embedder's tokenizer is unknown: the composer estimates its
input pressure with `o200k_base` and labels the figure inexact. Canon
planned a hand-set tokenizer per provider model, with no storage,
loader or screen designed. Milestone 7 ships the hand-set input window
(its R10) and parks the tokenizer with the chunking work that also
wants it. **Revisit signal:** the chunking design session, or a
provider corpus whose estimates are visibly wrong against its window.

#### Matryoshka rank-preservation sweep

OpenAI-compatible `/models` endpoints do not advertise Matryoshka
representation learning (MRL) support, and a naive `dimensions: N`
probe is a false-positive trap — any server that slices a non-MRL
vector passes while silently degrading retrieval quality. v1 therefore
ships manual user assertion only (the `🪆` Popover/Sheet on App
Settings → Providers → Embedding models; see
[`retrieval.md → Capability flags — provider-side`](./memory/retrieval.md#capability-flags--provider-side)
and
[`2026-11-30-matryoshka-assertion-and-dim-ladder.md`](./explorations/2026-11-30-matryoshka-assertion-and-dim-ladder.md)).

If built later, a rank-preservation sweep embeds a small fixed probe
corpus at native dimension and candidate truncation rungs, computes the
rank correlation of the pairwise similarity matrices at each rung
against native, and presents the scores beside the manual override as
advisory evidence (with optional one-click ladder fill) — never as an
automatic boolean gate. **Revisit signal:** users routinely adopting
self-hosted or uncatalogued MRL embedding models without clear
model-card dim ladders, or asking for in-app MRL verification before
truncating. Parked 2026-11-30 (developer decision).

#### A failed store refresh after a swap hides its marker from the guard

`isStorySwapPending` (`lib/embedder-swap/app-deps.ts`) reads the
in-process swap and the open story's settings as the store holds them.
After the engine runs, `syncStoresAfterEngine` refreshes the store and
only logs `embedder.swap_store_refresh_failed` when that fails, so a swap
that stopped staged or paused can keep its marker in the database while
the store's copy shows none. Send, regenerate, a close, a pass's `Retry`
and the drain's config all read that guard, so each would run as if no
swap owned the vector tables until the story reopens. Reasoned from the
code, not reproduced: it needs the settings read to fail right after the
engine wrote them. **Revisit signal:** `embedder.swap_store_refresh_failed`
in a diagnostics export. Raised by CodeRabbit on #715; routed from the
2026-11-07 triage pass.

#### The embedder drain can put off a run's idle note

`noteIdle` (`lib/embedder/drain.ts`) does nothing while a pass runs, and
the pass's row list predates the run's writes, so a row a run made stale
waits for the next `run_complete`, a story-open kick or an
embedder-recovery kick. It needs a whole run to start and finish inside
one drain await. Retrieval stays correct: the drain is warm cache only,
and the next turn's blocking sync stage embeds those rows. A fix would
keep a pending-idle flag apart from the kick's, so the backoff timer
stays. A late batch can't overwrite a newer embed: both its vector upsert
and its flag clear are source-guarded. **Revisit signal:** a measured
sync-stage cost on Android for the first turn after a quiet stretch.
Routed from triage 2026-11-07.

#### A damaged model folder whose derived id doesn't name it can't be removed

A hand-made folder whose name isn't lowercase, or holds an empty
segment (`foo--`, `a----b`), lists as a damaged install whose derived
id doesn't name its folder. Every bridge method keys on the model id,
so `Remove…` can't reach it: desktop and, since the 2026-12-20 triage
pass, Android refuse the case clash rather than delete another model's
folder, and an empty segment derives an id both refuse as a path.
Removing by the listed folder would settle it. Reachable only by
tampering with app storage, which the pass treated as trusted.
**Revisit signal:** a user reporting a damaged row they can't remove.
Routed from triage 2026-12-20; the case-clash half was fixed.

#### Send can start a turn on a branch that turns held after its check

`submitTurn` reads `owedWorkAtSend` (held first) and, with nothing owed,
goes to the turn through three awaits with no second read; owed work
re-checks the hold right before it starts. A live pass reads as not held
and per-turn's `blockedBy` refuses the turn, but a pass that ends held
(its cancel reversal failed) inside that window lets the turn run over
its unreversed writes, and boot later reverses that orphan under the
turn. `submitTurn` also writes its `user_action` without checking
`isUserEditBlocked`, so a Send past the UI during a live pass lands that
write before per-turn refuses and reverses it. The reader blocks Send
while a hard-gate run is live and nothing in it starts a pass mid-Send,
so only a caller past the UI reaches either. A re-check before
`startTurn` only narrows the window; the race-free point is a held read
in per-turn's first phase, after it reserves. **Revisit signal:** a
second Send caller, or a pass kind that can be live while Send is
enabled. Routed from triage 2026-11-07.

Subsystem-scoped deferrals for the memory pipeline (retrieval,
classifier cadence, chapter-close, embedding). All parked-until-signal
— v1 ships without them and they revisit only when real
usage produces concrete evidence the gap bites.

#### `runSyncStage`'s embed payload scales with the dirty set

`lib/retrieval/sync.ts` hands its entire revalidated dirty set to a
single `embedRows` → `embedLocal` → `ipcRenderer.invoke`. Slice 3.12a
chunked the work _inside_ Electron main at 16, which bounds ONNX
activation memory, but main still accumulates every resulting vector
before replying, so peak main-process memory and the structured-clone
payload both still scale with the dirty set (~1000 rows × 384 dims in
one message). `lib/embedder/drain.ts` and
`lib/embedder-swap/engine.ts` already pre-batch at 16, so they
are unaffected and the chunking is a no-op for them.

Streaming results back per chunk would bound both, but it breaks the
sync stage's no-partial-success contract — a half-synced index
silently mis-ranks or drops the un-embedded rows instead of reporting
anything — so it is a design decision, not a refactor. Signal: a real
story whose first sync after an import or a long offline stretch is
large enough that main's memory or the IPC payload actually bites.
Surfaced by Slice 3.12a Task 16/17 (2026-08-20).

#### vec0 copy-on-fork storage optimization

Each branch owns its own `*_vec` rows per the
[branch-copy manifest](./data-model.md#branch-model). At fork the
new branch duplicates every vector — 2x storage for the fork's
lineage. For typical story sizes (hundreds of rows × KB-scale per
vector) this is MB-scale and cheap.

If real users routinely make many short-lived exploratory branches
and total embeddings storage becomes a concern, evaluate a
content-hash-keyed vec0 schema: `(target_kind, target_id,
content_hash)` — vectors stored once per content version, branches
reference by hash, edits add a new row instead of overwriting.
Cost: every retrieval computes content_hash to pick the right row.
Signal: user complaints about disk usage from prolific branching,
or embedding storage exceeding narrative storage by orders of
magnitude on real stories.

#### Mode-3 (LLM-only retrieval)

Stripped from v1 — embedder is hard-required at story creation
per
[`memory/model-management.md → Onboarding`](./memory/model-management.md#onboarding).
Return depends on how embedder-driven retrieval performs in
practice; that's the signal that gates revisit.

The original spec (frozen here so a future revisit doesn't
reinvent it):

- Story-creation regime, no mid-story switching. Two regimes
  (embedding-driven vs LLM-only) produce different memory
  behavior — different cost-per-turn, different failure modes,
  different retrieval-quality curve on long stories. Switching
  mid-story would invalidate the prior memory model.
- A dedicated retrieval agent makes per-turn LLM calls to pick
  what to inject from the candidate pool. Slow, expensive, but
  works without embedding infrastructure.
- Set at story creation via `stories.settings.retrievalMode`
  (`'embedding' | 'llm-only'`), immutable thereafter. The
  `retrieval` agent slot in `stories.settings.models` is the
  model the LLM-only ranker uses.

Probe support also parked: Mode-3 stories don't have a numeric
ranker to inspect — probe surface would need a different
per-row body (LLM verdict + reasoning text instead of score
table). Different content, same outer shell. Returns alongside
Mode-3 itself if it ships.

#### Multi-axis salience

Single-number `decay_resistance` collapses orthogonal relevance
dimensions ("emotionally resonant" vs "plot-relevant" vs
"character-defining"). Real signal where retrieval misses
load-bearing facts in scene-mismatched contexts triggers the
design. Tracked alongside the v1 limitations in
[`memory/edge-cases.md → v1 limitations`](./memory/edge-cases.md#v1-limitations).

#### Pin contradiction reconciliation

Auto-detection that a `death` pin is invalidated by a later
"actually alive" reveal. v1 floor: manual unpin.

#### Spillover policy on per-type budgets

Hard partitions in v1; cross-type spillover when one type
underfills lands post-v1.

#### Polymorphic naming support

Schema-level support for two distinct entities with the same name
(without one being renamed).

#### Per-type query pools

Different queries per candidate type (e.g. lore retrieved against
thematic queries vs happenings against scene queries). v1 uses a
uniform query bundle.

#### Cutaway / multi-scene entries

Full structural support for meanwhile-style prose with multiple
scenes per entry. v1 ships single-scene-per-entry.

#### The pass lists the whole roster

A periodic pass lists every entity, place, relationship view and thread
on the branch; only its happenings are bounded
([`classifier.md → What the classifier reads`](./memory/classifier.md#what-the-classifier-reads)),
since happenings grow steadily in every story. These lists grow with a
story's breadth, which depends on the story. At a few hundred entities
and a large cast they may reach tens of thousands of tokens, an
estimate rather than a measurement. A pass blocks the story and must
succeed before its branch's next turn, so a prompt past the classifier
model's window stops the story's turns, until the user picks a model
with a larger window or raises a figure set too low.

Bounding them, to the window's cast and region, say, costs the rules
that need the whole roster: matching a new mention to a listed
character
([Disambiguation on new-character mentions](./memory/classifier.md#disambiguation-on-new-character-mentions)),
deduplicating mentioned places, the `name-taken` check on a rename,
and the prompt's rule that a relationship fact changes a listed view.
A pass can't link what it can't see, and may not update a field it
wasn't shown.

A design that shortened the prompt was settled and then withdrawn
before it was built: no description on a row the turns don't name, no
unmentioned retired rows, and a ladder of cuts down to the window. What
withdrew it was a test on one scene written to be hard, with one model
(a local Gemma 4 26B A4B) and ten replies per prompt. Four characters
the prose meant by their description were linked to their rows 36 times
of 40 with descriptions and never without. One named by surname alone
went from 9 of 10 to 3, and 8 of 10 short-prompt replies recorded the
scene's main event with nobody linked as its actor. It doesn't say how
often play meets such a scene.

If this comes up, try fewer turns per pass first: it drops nothing from
the lists, and the turns left over wait for the next pass. It can't
help a story whose lists alone outgrow the window. Measure a cut to the
characters on `crowd`, the classifier evaluation window
([`testing.md → Real-provider checks`](./testing.md#real-provider-checks))
that holds that scene, before building it. The other windows can't show
one: every character, faction and place they list is named in their
turns or in scene, so a cut to the ones that aren't leaves their prompts
unchanged. `crowd`'s own checks cover characters alone, so a cut to
another list needs a window of its own. **Revisit signal:** a played
story whose pass prompt nears the classifier's window, which the
[context window check](./architecture.md#model-context-window) reports
as a refusal where the window is known, and the classifier probe
(`probe:classifier`) shows as the prompt's size. Raised 2026-10-20 by
the AI writers design, parked 2026-10-27, settled 2026-11-27 and parked
again 2026-12-31.

#### A chapter close's Threads task lists every open thread

A chapter close's Threads task starts from every open thread on the
branch ([`chapter-close.md → Run order`](./memory/chapter-close.md#run-order)),
and a task's first call on a fresh conversation not fitting is a failed
call instead
([`chapter-close.md → When a task stops`](./memory/chapter-close.md#when-a-task-stops)).
Its signal is a Threads start nearing the `lore-mgmt` model's window,
which `probe:close`'s saved steps show, and past which the close
fails. Added 2026-11-09 from Slice 5.5b's review.

#### A pass stores a turn handle written into prose

[classifier.md's ID handling](./memory/classifier.md#id-handling-in-classifier-output)
names each id a pass's reply writes into prose before it lands, and
keeps a token that names nothing as written. A turn handle names no
row, so a reply that writes "as t3 shows" into a description stores
`t3`, which a later prompt reads as its own turn. Chapter close refuses
such a field
([`chapter-close.md → Tools and writes`](./memory/chapter-close.md#tools-and-writes));
the periodic classifier has no such check, and canon permits the token
(a test pins `[t2]` staying). It needs the model to slip: the pass's
prompt shows its turns as `t1…tN`. A first try, should it surface: one
line in the pass prompt, before a refusal or a strip. **Revisit
signal:** a probe or play transcript where a pass stores a turn handle
in a text field. Surfaced by 5.5a's review; routed from triage
2026-11-14.

#### A landed merge's link-row losses can't name their row

`settleLosses` (`lib/pipeline/definitions/close-agent/verdict.ts`) keys
a merge's losses by path across all its actions, as C4 states, so a
link loss drops from the ledger when another link on the same merge
lands that path, and two characters' losses on one path collapse into
one row. The review names no character for a link-row loss under the
kept happening (5.11's Developer decision 4 accepted the gap). The
model's answer names them all; only the ledger loses them. A probe with
Tobin's pin landing on keep and Wren's user-kept: the model was told
`notWritten: decayResistance (c1)`, `skippedFields` was empty, and Not
applied was `[]`. A fix gives `skippedFields` an optional row (the
stored schema is lenient, so old and new readers both parse, though it
changes C4's rules) and the lost value too, since the merge records
only the kept row's values. **Revisit signal:** merges (3e) firing in
play where the review misses a link-row loss. Raised in 5.11's review;
routed from triage 2026-11-14.

#### A folded stackable key can outgrow its schema bound

`foldStackableKey` lowercases, and some letters lengthen when lowercased
(`İ` becomes two code units; Devanagari nukta letters under NFC do
too), so a 40-character key can fold past the character schema's
40-character bound. `updateEntityStackables` doesn't check the schema,
so such a key lands, and every later `updateEntity` carrying that
character's `state` is refused until the key is shortened. 5.9's
normalization step skips a record that would fold past the bound. No
shipped writer reaches it today: every one, the per-turn transfer
writer included, stores keys already folded, which never lengthen when
folded again. **Revisit signal:** a stackables writer that stores a key
without folding it first. Raised in 5.9's Task 7 and Task 16 reviews;
routed from triage 2026-11-14.

#### Cross-chapter semantic dedup of happenings

Phase 3e
([`chapter-close.md → 3e happenings consolidation`](./memory/chapter-close.md#3e--happenings-consolidation))
handles the within-chapter case: it clusters happenings by similarity,
shared cast and nearness in time, the agent decides merge, keep
distinct or delete redundant, and awareness rows merge as a side
effect. A `temporal` happening has no position for the nearness test,
so 3e never clusters one; within a chapter, the pass listing the
happenings created from recent entries
([`classifier.md → What the classifier reads`](./memory/classifier.md#what-the-classifier-reads))
is what keeps a retelling from being extracted twice. Happenings that describe one event across chapters stay
distinct, since 3e reads the closed range only and Plot has no
happening merge.

The bounded Known happenings list adds a source of such duplicates: a
retelling of an older happening the pass doesn't list
([`classifier.md → What the classifier reads`](./memory/classifier.md#what-the-classifier-reads))
can be extracted as a new one.

Detecting duplicates at create, with embeddings, is the remedy to
weigh. Its compute is modest: on the Fold 7 PoC a vec0 query costs
about 11 ms at 1k vectors and 43 ms at 10k, and a single-shot local
embed about 30 ms
([`retrieval.md → Performance characteristics`](./memory/retrieval.md#performance-characteristics--poc-findings)),
so a pass's 3-10 new happenings cost about half a second on a
flagship; low-end devices are unmeasured. The hard part is the
decision: similarity alone can't tell "Aria swore the oath" from "Aria
broke it", which 3e settles with an LLM judgment, so a deciding check
needs another call in a pass the user waits on, or a review flag,
which happenings have no column for. The cheaper shape decides
nothing: it embeds the window's prose before the call and adds the
nearest older happenings to Known happenings, leaving the judgment to
the pass. Embedding during a pass has a precedent, the throwaway
embeddings of
[new-character disambiguation](./memory/classifier.md#disambiguation-on-new-character-mentions),
and with the embedder unavailable the check is skipped. Signal:
duplicate happenings in Plot in played stories.

#### Lore-mgmt cross-arc callback detection

Agent at chapter close identifies "this chapter calls back to
chapter 3" patterns and re-pins relevant old rows. Powerful but
expensive (agent needs wide context window) and hard to do reliably
(LLM judgment on cross-chapter relationships at scale). v1 relies
on the high-similarity bypass + retrieval-frequency feedback to
surface revivals organically. Lands if real signal shows callbacks
consistently miss.

#### Storage-tier triggers

Periodic stale pruning of cold awareness rows, per-character
awareness volume cap, retrieval-frequency-driven pruning. Not in
v1; levers if testing shows the awareness-graph long tail genuinely
bites.

#### Pre-blended query vector — escape hatch for high-dim provider on mobile

KNN scales linearly with dim and with query count, so a full
[query stack](./memory/retrieval.md#query-construction--the-query-stack)
costs up to six times a single-query pass. For users running heavy provider embeddings
(Qwen3-Embedding-8B at 4096-dim, OpenAI `text-embedding-3-large`)
on mobile, retrieval-pass cost grows into multi-second territory at
100k pools. Pre-blending the live query vectors before KNN is
mathematically rank-equivalent to weighted score-blend for
L2-normalized embeddings (with per-batch-constant scaling). Real
trade-offs:

- **Recall at top-K cutoff.** Score-blend retrieves top-K from each
  query separately; candidates that excel at one query but average
  poorly still enter the candidate pool. Pre-blend operates on a
  single top-K of the blended query — those "specialist" candidates
  can fall off entirely. Mitigated by raising K, but recall recovery
  isn't free.
- **Lost per-query debug visibility.** The empirical-tuning pass
  leans on the [memory probe](./memory/probe.md) to inspect
  per-query similarity contributions. Pre-blend collapses every
  live signal into one; "why was this row retrieved" gets murkier.
- **Forecloses non-linear blends.** Pre-blend can only express
  linear combinations of query vectors. Future levers like
  per-query thresholds, max-of-cosines, or harmonic mean become
  impossible without going back to score-blend.

Lands as a story-level toggle ("Use combined query — faster, less
precise") if cross-device data shows mid-range mobile users with
high-dim provider models hitting unworkable retrieval latency.

#### Early classifier trigger on new-entity introduction (`introducedNewRelevantEntity`)

Today a genuinely new character introduced only via prose (no
pre-staged entity, no explicit ID emission) has no structured
`entities` row until the periodic classifier's next scheduled pass —
up to `classifierCadence` turns later (the slow path in
[`edge-cases.md → Staged-entity promotion`](./memory/edge-cases.md#staged-entity-promotion)).
A proposed fix, raised during Slice 3.2 planning: let the tagged
trailing block emit a signal (`introducedNewRelevantEntity`) that
early-triggers the periodic classifier for that turn instead of
waiting for cadence.

Deliberately not built for v1: retrieval has nothing to miss until
the entity exists as a row, so the gap reads as mild inconsistency
(a named character with no data behind it) rather than a functional
bug, and not every character who appears deserves an entity — a
few turns' wait for the classifier to judge relevance is acceptable.
Building the trigger also pushes new judgment onto the narrative
model ("is this character relevant enough to flag") for a benefit
that hasn't shown up as a real problem yet.

Signal: user reports of noticeably stale or missing character data
in retrieval or the World panel for newly-introduced characters,
especially on stories running a high `classifierCadence`.

#### Cross-dim swap re-index E2E coverage

**A swap across dimension families has no E2E coverage.**
`e2e/tests/embedder-swap.spec.ts` drives same-model re-index, relabel and,
since the 2026-12-20 triage pass, a cross-model re-index onto the
harness's second model, an id-copy of MiniLM installed as a ready custom
model whose dim comes from its manifest. Both models are 384-dim, so a
swap that moves a story's vectors to another dim family (the delete of
the old family, the new family's tables) is uncovered: that needs the
768-dim catalog model (~330 MB) downloaded per CI run. Unit coverage:
the engine's cross-model and cross-dim matrix in
`lib/embedder-swap/engine.test.ts`. Revisit if a small second-dim
catalog model lands or CI caches grow acceptable. Surfaced by M3.1b
Task 12 (2026-07-24); narrowed by the 2026-12-20 triage pass.

#### A model swapped behind its id goes undetected

**Nothing notices a provider serving another model under the same
model id.** One model id is one vector space (the developer's ruling,
2026-12-20): stored vectors are told apart only by `model_id` and dim
family, and the drain and the blocking sync revalidate a flagged row
by its stored vector's `source_hash`
([Compute lifecycle](memory/retrieval.md#compute-lifecycle)). A
same-URL server swap, or a gateway routing by header to another model
of the same size, therefore mixes two models' vectors silently. A
successor of another size fails loudly instead: the embed's size check
and the run's dim-family check both refuse it. `Re-index this story
now` re-embeds every row and is the reset; a cancelled re-index leaves
its remaining rows on the old vectors, which revalidation reads as
fresh. Detecting the swap needs a model fingerprint, such as a fixed
probe text's vector compared with a stored one, which v1 doesn't keep.
Revisit on a report of retrieval quality dropping after a provider
change that kept the size, or when a provider exposes a model
revision. Surfaced by the 2026-12-20 triage pass and its stack's
review.

#### Staleness pill on non-open branches

**Staleness pill can stay lit for stale rows on non-open branches.**
The drain worker warms only the open branch while the pill's mount
refresh counts story-wide; a story with stale embeddable rows on a
non-open branch keeps a lit pill the drain never clears (the blocking
sync stage still covers correctness on read; `Re-index this story now`
clears it). Cosmetic-only; resolve if per-branch status or a
story-wide drain scope lands. Surfaced by M3.1b final review
(2026-07-25).

#### Per-row pin overrides in the probe simulator

A deep capture can answer "what if this row were pinned, or not": it
stores each row's age apart from its pin, so an overridden `pin_signal`
re-scores exactly
([`probe.md → Simulatable parameters`](./memory/probe.md#simulatable-parameters)).
v1 builds no control for it, since it needs one per table row rather than
one per value, and a lore row's priority is one edit away in World. The
simulator's edit is an object, so the field joins it without changing a
caller. Revisit if tuning keeps asking about single rows. Decided at the
probe's design session (2026-12-22).

#### Nothing decides when a degenerate retrieval query should be dropped

[`retrieval.md → Redundancy`](./memory/retrieval.md#redundancy--reporting-a-degenerate-query)
captures, per emitted Q4 query, the share of its own top-K the
structural floor had already seated — the measure that makes a useless
query distinguishable from a useful one, which is precisely what the
removed prose-extract slot could never report. It is deliberately
observability-only in v1: acting on it needs a threshold, and setting
one needs data that does not exist yet. The
[Tier-2 tuning surface](#tier-2-retrieval-ranker-knob-tuning-surface)
covers _exposing_ ranker knobs rather than the decision to drop a
query, so it sits beside this rather than owning it. Revisit once real
captures accumulate; the answer may be that no automatic drop is wanted
and the number stays diagnostic.

#### Undo and redo of a story entry's metadata skip its metadata lock

`withEntryMetadataLock` has four callers (scene fields, world time,
entity delete, 4.2c's merge); the undo and redo paths for an
`updateStoryEntryMetadata` delta (`lib/actions/story-entries/undo.ts`,
`lib/actions/delta/redo.ts`) take no lock. A CTRL-Z landing while a
scene edit, delete or merge sits between its tail read and its commit
could have its restore overwritten. Unverified: it needs two user
actions at once. Found in 4.2c's Task 8 review (2026-10-06). The fix
can't take the metadata lock inside the branch lock's exclusive hold:
the merge holds the tail's metadata lock while it waits for the shared
branch lock, so that order deadlocks. Take the metadata lock first, as
the four callers do (4.2c's slice review, 2026-10-07).

Narrower than that, verified by reading in the 2026-10-09 triage pass.
Undo and redo run inside `bracketProseReversal`, which raises the
reversal flag, settles tracked user writes and holds the branch lock
exclusive; only the metadata lock is skipped. The scene editor, the
world-time edit and the entity delete re-check the gate and register
their write with no await between, so a reversal refuses or outwaits
them. Only the collision merge reads the tail outside the branch lock,
and that path is unreachable: the resolve dialog is modal, and Reader
undo needs the Reader's focus.
The lock order now lives in `withTailMetadataLock`
(`lib/actions/story-entries/entry-metadata-lock.ts`). Parked
2026-10-09; the signal is a non-modal merge, or any surface where Reader
undo and a World write can run together.

#### Entity register writes the raw state, not the parsed one

`lib/actions/entities/register.ts` `safeParse`s the state on create and
update but writes the raw `row` / `patch.state`, so unknown state keys
would persist, and per-row export would carry them out. Found in Slice
4.6 review (2026-10-08).

No writer supplies unknown keys today, verified in the 2026-10-09
triage pass: the World pane builds state from known fields, the
classifier creates with no state, piggyback patches known keys only,
and `.avts` import goes through the pane draft after its own parse
strips them. `state-patch-actions.ts` merges without parsing at all. The
obvious fix, writing `parsed.data`, would silently drop a stackable
named `__proto__`, which the pane and piggyback store deliberately:
zod's record skips that key. Parked 2026-10-09; the signal is a writer
that can emit model-shaped state, such as an agentic classifier. Chapter
close's agent isn't one: its typed tools write named fields.

That stackable doesn't land today either. `encodeField` in
`lib/actions/delta/delta-encoding.ts` builds the undo payload by
assignment, so a changed, added or removed `__proto__` count encodes as
`{}` and `updateEntityStackables` refuses the write as a noop; the row
keeps its old stackables. A count that already exists still restores on
undo. The assignment stays on purpose: reversal rebuilds the payload by
assignment too, in `pruneUndoPartial` and in the record overlay of
`applyUndoPayload`, so a recorded `__proto__` key would land a write
its undo can't restore. A write that changes another key beside the
`__proto__` count still lands, and its undo leaves that count as
written. Keys named like other `Object.prototype` members, such as
`constructor`, encode as any key: `encodeField` tests membership with
`Object.hasOwn`. Chapter close's stackable normalization leaves a
record holding a `__proto__` key as stored
([`chapter-close.md → 3c`](./memory/chapter-close.md#3c--stackable-normalization)).
Found by the 2026-10-24 triage pass's slice review; the encoding dates
from #546. The same signal applies.

Two more facts, from 5.5a's review: `set.state` in `updateEntity` takes
the raw patch while `computeUndoPayload` walks only
`entityStateColumnSchema`, so a `state` key outside the schema lands
with no undo record and a reversal can't remove it; and when such a key
is the only change, nothing is written and the handler returns `no-op
entity patch`, marked `restated`, so a close tool's write of it reads
`ok` with nothing written and leaves no trace in the review. Routed from
triage 2026-11-14.

#### Merging any two rows of one kind

World merges two rows only inside the collision dialog, which pairs a
row with the partner a collision flag names. Duplicates no flag pairs,
such as two places both placed under the wrong parents, can only be
fixed by delete or rename. A merge of any two rows of one kind would
cover them. Split 2026-10-20 from "Placing a mentioned place later",
which unplaced places resolved
([`data-model.md → LocationState shape`](./data-model.md#locationstate-shape));
the signal is duplicates in real stories that no flag pairs.

#### Confirm-mode queue for chapter-close rewrites

Chapter close rewrites a description, and the other slow identity
fields, directly, as one of the close's undoable writes
([`data-model.md → Description vs state boundary`](./data-model.md#description-vs-state-boundary)).
A user who wants to approve each rewrite first would need a queue of
proposed rewrites with accept and reject in World, and a rule for what
a pending proposal means to the next close and to retrieval. Today a
user edit made after the cited prose stands, and CTRL-Z of the close
reverses all of it. Parked 2026-10-20 with the AI writer map; the
signal is users undoing whole closes to keep one description.

#### Resuming a failed close

A close that fails reverses whole and runs again from its first task
([`memory/chapter-close.md → Failure modes`](./memory/chapter-close.md#failure-modes-and-atomic-rollback)),
so a failure at the last task discards the earlier work, which can be
20 minutes or more on a local model. Resuming from the failed task would
keep a failed run's writes and persist its progress, which splits the
single reversal group a CTRL-Z relies on.

Parked 2026-10-31; the signal is play showing failures common enough
that the lost work matters.

#### Re-running one close task

A re-run reverses and repeats a chapter's whole lore work
([`memory/chapter-close.md → Re-running a close`](./memory/chapter-close.md#re-running-a-close)).
Re-running one task, Identity or Threads alone, would reverse only that
task's writes, but deltas carry no task, and tasks feed each other:
every later task reads Happenings' merges, and Threads, Upkeep and
Lifecycle read Identity's writes, within a part and across parts.

Parked 2026-11-13; the signal is whole re-runs used to fix one area.

#### Steering a re-run

On the same model a close's re-run is mostly a reroll, which can repeat
the first run's mistakes. A note from the user, or the first run's
report shown to the second, could steer it, at the cost of a prompt
section every task carries.

Parked 2026-11-13; the signal is re-runs that don't improve on the
first.

#### Comparing close runs and trading one back later

CTRL-Z trades a close's re-run back for the close it replaced only while
the re-run is the latest action; after a turn or an edit it reaches the
re-run only by undoing them, prose included, and after a rollback of a
turn under it the journal is gone. The first run's review
goes with it, so comparing the two takes an undo and a fresh look, and
a re-run can't be redone. A "previous run" view has a cheap path: the
first run's report sits in the undo payload of the re-run's report
update, and its deltas in the re-run's journal
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
A `Restore previous run` after later turns has none, since the journal
writes back exactly only while nothing but the re-run's own writes and
their undo has touched what it covers.

Parked 2026-11-13; the signal is users wanting to compare runs, or to
trade one back after playing on.

#### An unattributed pass fact can be lost to a reversal

A pass fact whose reply named no source turn falls back to the window
head as its survival anchor
([`memory/classifier.md → Provenance attribution`](./memory/classifier.md#provenance-attribution)),
so any reversal into the window reverses it. When its real source turn
sits below the reversal point, the watermark clamps to that point less
one ([`data-model.md → Survival anchor`](./data-model.md#survival-anchor)),
the source turn is never re-read, and the fact is lost. Since the AI
writer map, an unattributed thread a pass opens and closes is one such
fact. A candidate fix clamps the watermark to the window's start when a
fallback-anchored fact reverses, so the whole window is read again; the
cost is re-extracting the window's attributed facts too, duplicates
unless reconciliation catches them.

Parked 2026-10-24; the signal is the unattributed fallback
(`classifier.window_head_fallback`) firing often enough to measure.

#### A term a surviving turn re-sent can be lost to a reversal

An undo reverts only its own write, term by term
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)),
so a rollback that spares a later-logged keyword write of an earlier
turn keeps that write's terms. One case slips through. Turn 5's write
adds "the captain"; turn 3's pass, logged later, sends the same term,
and since the list already holds it, `appendEntityKeywords` refuses the
write as restated and logs nothing. A rollback to turn 4 undoes turn
5's add and removes the term, though turn 3 still supports it, and the
clamped watermark never re-reads turn 3
([`data-model.md → Survival anchor`](./data-model.md#survival-anchor)).
The fix logs a delta for a write that only confirms terms, recording
them under a `$` payload key so the undo of the write that added them
yields to it. That turns a restated keyword no-op into a write and
adds a delta per known mention per pass, and every reader of payload
keys has to skip it.

Parked 2026-11-15 by the undo-own-write design (developer decision);
the signal is a keyword of a surviving turn lost to a reversal.

#### A twin across a placement

Two new places with one name and declared parent map to the first
before any other match, even when a placement of a turn between them
moved the first one's row
([`memory/classifier.md → Mentioned places`](./memory/classifier.md#mentioned-places)):
a turn-1 "Cellar" under the Keep reuses and places the unplaced cellar,
a turn-2 placement moves it under the Inn, and a turn-3 "Cellar" under
the Keep, carrying "the vault", maps to it. That is a silent
mis-merge: the keyword lands on the moved row and the Keep's cellar is
never created, where successive passes would create it anew under the
Keep. A rename of a turn between them maps the same way, where they
would create it beside the renamed row, flagged. The developer kept the
twin rule as settled; a fix needs a twin
keyed on where the first one's row sits by then, which reopens the twin
of a create a takeover placed. Raised 2026-10-24 by the AI writer
map's slice review; parked 2026-10-30 by the planner's turn-order
design. The signal is play showing a place's keyword on a row the story
moved, or a place missing under the parent its prose gave it.

#### A staged row has no retirement

The classifier retires `active → retired` only
([`memory/classifier.md → What the classifier writes`](./memory/classifier.md#what-the-classifier-writes)),
so a retire of a staged row is dropped and logged
(`classifier.retire_dropped`). A staged character who dies in the prose
stays staged, and a later turn or pass that brings the row into the
scene, by finding the body say, promotes it to active with the death
lost. The fix is a `staged → retired` transition, which changes the
status rules and `retireEntity`'s `not-active` refusal. Raised
2026-10-30 by the review of per-row planning, whose queue gave one
reply the outcome two passes already had; parked the same day. The
signal is `classifier.retire_dropped` firing in play, or a dead
character reading as active.

#### A zero or NaN embedding is stored as it comes

`l2Normalize` (`lib/embedder/local/pooling.ts`) returns a zero vector
unchanged and turns NaN input into an all-NaN vector, and `embedTexts`
(`lib/embedder/service.ts`) stores either: nothing on the write path
enforces the unit norm `lib/retrieval/vector.ts` assumes it does. A
retrieval pass that scores such a row throws `VectorInvariantError`,
which the reader shows as an embedder failure with Switch embedder as
its fix, on every pass that meets the row. Reconciliation is safe:
`scoreDescriptions` (`lib/classifier/reconcile.ts`) reads a zero or
NaN vector as unscored. The fix is a write-side guard in `embedTexts`
that fails the embed on a vector it can't normalize instead of storing
it. Parked 2026-10-24; the signal is a provider returning zero or NaN
vectors.

#### A split or agentic classifier for local models

An optional toggle for running the periodic classifier on a local
model weaker than the one the prompt is tuned to: the pass's work is
split across several calls, so each holds fewer rules and asks for
less at once. Three shapes, none designed:

- **A split pass.** The reply's lists divided between calls in an
  order where each call's output feeds the next: new characters,
  factions, aliases and renames first, then the happenings with those
  newcomers listed, then relationships, memberships, threads and
  awareness. Each call's system half is its own cacheable prefix.
- **An agentic classifier.** The model is handed one task after
  another in a loop, each step's result in front of it for the next.
- **Piece-by-piece output.** One call, but the model reasons and
  emits one list at a time, so its reasoning on one list is done
  before the next begins, rather than one block of reasoning ahead of
  the whole reply.

Whatever the shape, the pass's contract holds: it writes once, after
the model is done, as one burst under its action id, and a pass that
fails or runs out its time writes nothing
([Pipeline framing](./memory/classifier.md#pipeline-framing),
[Failure policy](./memory/classifier.md#failure-policy)). Two findings
from the prompt's tuning bear on a split: written first in one reply,
the newCharacters list was sometimes left empty while the happenings
still referenced new handles, since the model finds who took part
while it works through the happenings; and a split multiplies the
time a pass takes, which on a slow local model meets the pass's
timeout sooner. The evaluation set
([`testing.md → Real-provider checks`](./testing.md#real-provider-checks))
is the measure: a split pass is worth having only if it beats the
single call on the same model.

Raised by the developer 2026-10-29, after sampling models on the final
prompt: Gemma 4 26B-A4B, the dev model, scored 0.92 on rule checks,
Qwen 3.8 flash-next at IQ3_XXS 0.88 with one call over the 600 s
timeout, and DeepSeek v4.1 flash, hosted, 0.99. The signal is a local
model the developer wants to support that scores well below the floor
on the evaluation set in one call, or can't finish a pass in time.

#### Classifier prompt structure the research favoured

Four changes to the periodic classifier prompt's structure, each
untested: each turn's prose inside its own delimiters, the reason
behind each rule that isn't obvious, a short worked example, and no
capitals for emphasis. A research pass found none with strong measured
support for a reasoning model of the dev model's size: worked examples
tend to hurt reasoning models, and formatting changes move results by
large amounts in no predictable direction. The two changes it ranked
first, the character rule in labelled parts and the new-entity lists
ahead of the happenings, each cost more than they bought on the dev
model and were reverted: labelled parts blanked an unnamed character's
name in 4 replies of 10, and the lists written first were sometimes
written empty.

Parked 2026-10-29, when the classifier prompt's tuning closed. The
signal is a misread the evaluation set
([`testing.md → Real-provider checks`](./testing.md#real-provider-checks))
shows on a model the app targets that a rule's wording doesn't reach,
such as where a turn's prose ends or which rule governs a list; each
change is measured on the set alone.

#### An empty prompt at `protectedBuffer` 0

A prompt takes `max(protectedBuffer, min(openCount, wanted))` entries
(`lib/retrieval/buffer.ts`), and the knob allows 0. So once a manual close
at the newest reply empties the open region, a read with no new entry
composes no prose at all, as
`lib/pipeline/definitions/generation-context.test.ts` pins for the
classifier. A suggestion refresh is that read; this is traced from the
code, not run. Signal: a story on a buffer of 0 reaches an empty prompt.
Parked at M5's promotion, 2026-11-01.

### UX (parked)

#### Story Settings' Pack tab

The tab that edits a story's live prompt pack is parked with the
[prompt-pack editor](#prompt-pack-editor-desktop-spec--mobile-retrofit):
without an editor there is one bundled pack and nothing to pick or
edit. Milestone 7c keeps the template registry and the pack validator
as a guard on the bundled pack, and removes the `pack` rail entry from
Story Settings. The validator's option for a pack's own declared
variables, and any screen that shows its warnings, wait with this tab. Parked at Milestone 7's promotion (2026-12-02).
**Revisit signal:** the pack editor's design session.

The tab's spec, moved here from `story-settings.md` by the Milestone 7
canon batch (2026-12-03):

Two sections:

1. **Active pack selector** — dropdown; changing warns about
   prompt-shape rewrite on next turn.
2. **Pack variables** — form controls rendered **dynamically** from
   the active pack's variable schema.

**Pack variables.** Packs declare a **variable schema** (names, types, defaults,
descriptions). The Pack tab renders form controls dynamically based
on the active pack's schema. Values are stored per-story.

Variable types the schema supports:

- Enum (rendered as dropdown or radio group)
- Number (rendered as input; range constraints optional)
- Boolean (rendered as toggle)
- String (rendered as input or textarea)

**Data model:**

```ts
stories.settings.packVariables: Record<string, unknown>
```

Keyed by variable name. Values typed per the active pack's schema
(zod-validated on load against the pack's declared shape).

**Pack-switch behavior** (deferred UX): changing the active pack
invalidates the current variable values. Options: reset to new pack's
defaults / map by name where types match / keep unmapped values
orphaned but accessible. Decide before pack switching ships.

Pack authoring (editing the templates + declaring variables) lives on
the dedicated Prompt / Pack Editor screen (inventory #12).

#### A raw-settings export and performance stats on Diagnostics

App Settings · Diagnostics once held a power-user pane of performance
stats and a raw-settings export. An export of `app_settings` carries
every provider key in plain text, so the pane left v1 at Milestone 7's
promotion (2026-12-02, its R15) rather than ship a key leak behind a
diagnostics switch. A return needs keys and custom-header values
redacted, as the diagnostics sinks already do. **Revisit signal:** a
support case that needs a user's settings to diagnose.

#### Independent real-world date-time format setting

Past a week, History rows, story cards, collision dialogs, and chapter
timestamps format real-world wall-clock dates (`createdAt`,
`lastOpenedAt`, `closedAt`) through `relativeTimeLabel`
(`lib/i18n/relative-time.ts`) and `relativeTime.dateWithYear` using
the UI locale's date/time string (`12 Apr, 14:33`, 24-hour clock in
`en`). Decoupling date order and 12/24-hour clock from the UI language
— so an English user can pick MDY/12h or DMY/24h without shipping
`en-US` and `en-GB` as separate languages — is parked. Real-world UI
timestamps are strictly separate from in-world story time
(`CalendarSystem.displayFormat` Liquid templates in
[`calendar-systems/spec.md`](./calendar-systems/spec.md#calendar-definition),
which format `worldTime` seconds relative to `worldTimeOrigin` and
must not be overloaded for wall-clock UI dates). **Revisit signal:**
additional UI locales shipping or real user feedback requesting
12-hour / MDY UI timestamps independent of UI language. Settled and
parked from M7.1 pre-planning on 2026-12-01.

#### A story whose open failed won't retry in the same session

After a story's open fails (a corrupt definition or settings), its card
keeps the failure for the session: a tap goes to the recovery dialog
rather than trying the open again, and the dialog has no Try again. A
definition repaired outside the app is only picked up after a restart.
Read from `app/index.tsx` and `components/story/story-list.tsx` by the
2026-11-26 triage pass, not run. Parked until a story repaired outside
the app becomes a flow worth supporting.

#### The memory banner may announce a close too often

The banner's label sits in a `role="status"` `aria-live="polite"`
region (`components/compounds/memory-run-banner.tsx`; on native,
Android only). A close changes it about `6 + 5 × parts` times, once per
step and task start (11 for a one-part chapter, unbounded in general),
seconds to minutes apart, as a sighted user sees it. Since the
2026-11-08 ruling that a before-turn close shows its progress, the
before-turn path announces each task too, where it used to change once.
Once Slice 5.5a emits task starts, a task with nothing to start from may
change the label twice in quick succession (inferred). Canon's a11y notes
don't say whether that rate is wanted. **Revisit signal:** a deliberate
a11y pass, or a report from real assistive-technology use. Routed from
triage 2026-11-07.

Evidence, from 5.11's review: the commit banner's done state is a
`role="status"` change too, and a Stack keeps lower screens' banners
mounted, so whether one change is announced once per mounted screen is
unchecked.

#### A Save of whitespace alone keeps the padding as the clean form

The chapter, lore and Plot drafts compare trimmed values, so a
padding-only edit builds no action and `commitRowSave` returns ok without
writing. The session then rebases onto the sent draft
(`hooks/use-row-save-session.ts`): the field keeps its padding as the
clean value, the Timeline toasts the save, and deleting the padding
marks the session dirty, while the store holds the trimmed value. Discard
restores the stored value, and a Save that also changes something
rebases onto the store's patch. Nothing stored is wrong. The fix is a
result-contract change, a no-write `ok` reaching the rebase, through
`commitRowSave`, the four save actions and the four sessions. **Revisit
signal:** a user noticing kept padding, or the next change to that
result contract. Routed from triage 2026-11-07.

#### A window cut with thinking on can read as max output

On an Anthropic model that takes a thinking budget, with a reasoning
level other than `none` set, `@ai-sdk/anthropic` sends `max_tokens` as
the profile's max output plus the budget; a model that takes an effort
sends the max output alone. A
structured or narrative reply cut at a full window between those two
figures reads as `max-output` against the profile's figure, so its
surface tells the user to raise the max output when the window is what
filled
([`generation-pipeline.md → Cut-off replies`](./generation-pipeline.md#cut-off-replies)).
Rare: the window has to be nearly full first. Reading the sent figure
back, as a tool step does, needs copy that names a figure the user
never set. **Revisit signal:** a report of the max-output remedy on a
window-bound cut, or the cut-off copy gaining a variant for the sent
figure. Routed from triage 2026-11-07.

#### The deferral toast can promise a close that never runs

An interrupt's toast, `Chapter close moved to your next turn.`, fires
as the close aborts, before the interrupting reversal's sweep. When
that reversal removes a manual close's end entry, the bracket drops the
pick once its sweep has ended; when it takes the open region back under the threshold, as CTRL-Z
of the turn that crossed it does, the next Send finds no close owed and
clears the record. Either way the close the toast named may not run, though the toast said
it would: a pick that is gone, or a region under the threshold, owes
nothing, while a threshold that still owes one, with auto-close on, runs
a close all the same
([`generation-pipeline.md → Prose reversals and the interrupt`](./generation-pipeline.md#prose-reversals-and-the-interrupt)).
The copy ships as canon has it. The options are a follow-up toast when
the record drops, or holding the deferral toast until the reversal's
bracket ends. (The close-failure toast previously shared this gap,
which closed on 2026-12-01 when it dropped the unconditional next-turn
promise in favor of `Chapter close failed.`) Raised 2026-11-07 by Slice
5.6's planning. Parked 2026-11-07; the signal is a tester expecting
that close.

Redo doesn't bring a dropped pick back either (Slice 5.10's planning,
2026-11-17). Take a manual pick ending on the head reply: CTRL-Z of that
turn during the close interrupts and defers it, and the bracket drops
the pick, since its end entry is gone. Redo restores the entry exactly
but not the pick, so at the next Send under the threshold nothing is
owed and Send clears the record: the close the user picked never runs,
though the prose is back. Accepted for the same reason: the deferral
toast tells the user, and CTRL-Z of the turn a pick ends on reads as a
change of mind. The signal is the same, and carrying the pick in the
undo group is the option if it fires.

#### A route mounted during a read starts the strip at 0

`useChapterProgress` holds its last read per hook, so World, Plot or
Story Settings mounting while a read runs show 0 until it lands, though
the hidden reader still holds the number. The window is the read's own
length, on the order of milliseconds, and it heals by itself. Slice
5.3's count labels make it readable. `useEntryIndex`'s
`seedFromLastRead` is the precedent if it ever shows. Raised 2026-11-02
by Slice 5.1's closing review. Parked 2026-11-04; the signal is the 0
showing in use.

#### Drag-and-drop file import for ImportDialog

[`ImportDialog`](./ui/patterns/import-dialog.md) ships v1 with
two input affordances: file picker button and clipboard read.
Drag-and-drop a file onto the dialog body (or onto the trigger
itself before opening) — common UX in many file-import surfaces —
isn't part of v1.

Web-only by nature (native doesn't have a drag-from-OS model);
adds a `<div onDragOver onDrop>` zone overlay or a full-Dialog
drop target plus visual affordance copy ("Drop file here"). Plus
extension-filter on drop, just like the picker's `accept`.

Lands if real-device usage data shows users dragging onto the
dialog and being surprised it doesn't work. Until then, the
file-picker button covers the case.

#### Display translation

v1 writes a story in its own language
([`architecture.md → Story language`](./architecture.md#story-language)).
The design that replaced, parked 2026-12-31, shows a story in a
**second** language: the stored text stays in one source language, every
prompt and memory layer reads only that, and the user reads translated
copies from the `translations` table, whose storage ships unused
([`data-model.md → Translation`](./data-model.md#translation)). Canon at
commit `502fa5200` holds it in full: `architecture.md` → Translation as a
pipeline concern, `story-settings.md` → Translation tab,
`generation-pipeline.md`'s `translation-retry`, and `roadmap.md`'s M8.1,
M8.2 and M8.4.

What it settled:

- **Translations are display-only.** They never reach a prompt, so
  switching the target language changes nothing the model saw.
- **`user-action-translation`** opens a turn: it turns what the user
  typed into the source language, which becomes the entry's `content`,
  and keeps the typed text as the translation. A failure fails the turn,
  since the prompts must stay in one language.
- **`display-translation`** closes a turn, a chapter close and a summary
  regeneration: it translates what the run wrote. Each field fails on its
  own, and one with no translation shows its source text.
- **`translation-retry`** is a user-started run over the missing fields,
  reached from a toast and the status pill.
- **The settings** are an enable toggle, one target language and a toggle
  per content type, per story, with app defaults.
- **The wizard** creates no story when the opening's translation fails.

**What has changed since.** The source was always English. It's now the
story's own language, so both phases translate from and to
`storyLanguage`, and nothing runs when it equals the target.

**To solve when it returns,** each found in the code as it stood then:

- `abortRun` reverses everything under a run's `actionId`, so cancelling
  a chip re-roll during its translation would take the finished chips
  with it.
- **Races.** Translation writers take no key lock, so one landing between
  a delete's read of a row's translations and its commit is orphaned, and
  `createTranslation` checks its target before the write commits, so a
  concurrent delete can slip between. One `translations` key per branch,
  taken by every writer and every delete of a target, closes both. They
  may never fire: the planned writers all ran hard-gate, which blocks
  user deletes and reversals.
- **Rows left behind,** which a lock doesn't fix. `deleteStoryEntry`
  leaves the entry's translations. So does an undo that deletes a
  relationship its closure didn't remove: one kept until its user view
  was later cleared, or one an update's undo leaves with no view.
- A rewritten field keeps its old translation: the phase skips a field
  that already has one. Invalidate on write, or key on the source text.
- `translationsStore` notifies before it rebuilds its index, so a
  subscriber can read the previous branch's text.
- The close's round-trip test doesn't compare `translations`.
- `user-action-translation` rewrites `content`, so it has to recount the
  entry's `content_tokens`.
- A retry's run summary needs its own shape: it covers many targets, and
  the table names them by `target_kind`.
- The reader and the other in-story screens pick the run their status
  pill names by two rules, `pillRunOf` (`components/reader/send-run.ts`)
  and `pillRun` (`components/story-settings/generation-run.ts`). They
  agree on a summary regeneration only because the reader's fallback,
  `selectBannerRun`, names its kind. Nothing names
  `translation-retry`, so a retry would get a Cancel on World and Plot
  and none in the reader: they need one branch-scoped pick.

Smaller pieces that wait with it:

- **Translation Wizard:** converts an existing story to a new target in
  one batch.
- **Outage fallback:** writes the typed text untranslated while the
  translation provider is down, and cleans up later, rather than failing
  the turn.
- **A table of failed translations,** if finding the missing ones with a
  join on story open proves slow.
- **Search over translated text,** since search reads stored text only.
- **A separate toggle for chips,** which followed the narrative's.

The signal is users asking to read a story in a language other than the
one it's written in. 0.x keeps English text and shows a translation, so
people moving from it may ask first. Another is a language that models
write poorly but translate into well.

#### Composer modes in other languages

`Do` / `Say` / `Think` build English sentences and conjugate English
verbs (`lib/composer-wrap`), so a story in another language has no mode
picker
([`principles.md → Composer mode`](./ui/principles.md#composer-mode--send-time-transform-narration-aware)).
Each language needs its own templates for the three modes in both
persons, and its own verb forms for the third, while a story's language
can be any text the user types. Asking the model to phrase the wrap
instead would cost a call before every turn. The signal is users of
adventure stories in other languages asking for the modes.

#### Reader font-size scaling generalized to all body prose

[`ui/foundations/typography.md → Reader font-size setting`](./ui/foundations/typography.md#reader-font-size-setting)
ships v1 with the user-orthogonal reader font-size axis scoped to
**reader entry text only** — the sites listed in
[`typography.md → Scope`](./ui/foundations/typography.md#scope). Body
prose elsewhere (lore detail panes, entity descriptions, peek drawer
prose, wizard prose) stays at locked
sizes regardless of the user setting. Generalization to all body
prose was considered and parked: scope-creep risks scaling things
the user didn't intend (a `1.4×` lore-detail-pane likely looks
worse than the default; short-form prose elsewhere doesn't share
the marathon-reading rationale that drives the reader's setting).

When real demand surfaces (users asking "the reader scaled but
my entity descriptions didn't"), the work is:

- Decide whether the existing setting generalizes (one axis,
  broader scope) or a new orthogonal axis lands (separate "UI
  prose scale").
- Decide which surfaces opt in — likely lore + entity + peek +
  wizard at minimum; story-list cards and chrome stay locked.
- Verify the multiplier doesn't break click-targets or visual
  hierarchy on short-form panes; surface UX testing needed.
- The CSS-variable cascade pattern is already established
  (per `typography.md`); generalizing scope is mostly a matter
  of adding `--reader-font-scale` references to the additional
  surfaces' size calcs.

Lands when user demand surfaces.

#### User-authored themes

The visual identity contract (per
[`ui/foundations/theming.md → Theme registry`](./ui/foundations/theming.md#theme-registry))
ships v1 with a curated theme gallery only — TS modules bundled
with the app. User-authored themes were considered and parked:
the intended landing is **raw CSS edit, no UI fanciness** — users
drop a `.css` file declaring the same `ColorToken` /
`FontToken` slot values into a known directory under the OS
app-data path; the registry parses + validates against the same
shape; malformed themes are skipped, not crashed on.

When real demand surfaces (users asking for personal palettes
post-launch; community sharing of theme files), the work is:

- Decide the exact OS app-data directory and how the registry
  watches/loads it.
- Validation + skip-on-malformed (skeleton in spec).
- App Settings · Appearance: surface "imported themes" alongside
  curated entries in the gallery; clearly distinguish source.
- Backup / export — story exports already don't carry user
  themes; the full DB backup carries `appearance.themeId` but
  not the theme CSS file. User-authored themes are
  device-portable only when manually copied.

No-UI-for-authoring is a deliberate scope choice — power-user
feature, not a v1 design surface. Parked-until-signal.

#### Per-story theme override

[`ui/foundations/theming.md → Persistence`](./ui/foundations/theming.md#persistence)
stores the active theme app-wide at
`app_settings.appearance.themeId`. Some users may want **per-story
theme override** for narrative immersion ("dark academia" theme
for one story, "cosmic horror" for another).

Adds one optional field:

```ts
stories.settings.themeId?: string   // override-at-render; absent = app default
```

Override-at-render pattern (per
[`ui/principles.md → Settings architecture`](./ui/principles.md#settings-architecture--split-by-location)),
matching how `stories.settings.models` works. Story Settings
gains an Appearance tab (or folds into an existing tab); App
Settings · Appearance picker becomes the global default.

Costs: per-story theme switching causes a brief theme-swap flash
on story navigation; a "this story uses X theme, override?"
status indicator may be needed; cross-story consistency in chrome
becomes optional. Speculative until users ask.

#### OS dark/light follow

The visual identity foundations ship explicit-pick only — user
selects one theme and that's what they get all day. Auto-following
OS preference (switch from light theme to dark theme when the
system goes dark) is not in v1. What v1 does ship is a
**resolve-time-only** OS read: `themeId: 'system'` (the first-launch
default) resolves against the OS scheme at boot and when the pick is
made (see
[`ui/foundations/theming.md → Persistence`](./ui/foundations/theming.md#persistence));
this entry covers live mid-session following with per-mode
preferred themes.

Rationale: previous version of the app didn't have it and users
didn't ask. The "Linux desktop required" project constraint plus
Expo's mobile target means OS-preference plumbing across macOS,
Windows-via-Electron, Linux, iOS, Android — each with quirks —
all to support a feature with no real demand signal.

If signal surfaces, the design adds:

- `app_settings.appearance.followOs?: boolean`,
  `preferredLightThemeId?: string`,
  `preferredDarkThemeId?: string`.
- Settings UI: toggle + paired light/dark picker shown when toggle
  on.
- Platform glue per target.
- Coexistence with explicit-pick: when `followOs` is on,
  `themeId` becomes derived; when off, `themeId` is the explicit
  pick.

Parked-until-signal.

#### Structurally-pinned indicator

[`ui/principles.md → Injection / retrieval rules for prompt context`](./ui/principles.md#injection--retrieval-rules-for-prompt-context)
records the structural invariant: active + in-scene entities are
ALWAYS injected, the dropdown only governs off-scene/inactive rows.
Open question: should the UI surface this — e.g., a small "pinned"
chip or icon adjacent to the mode dropdown when the row is
structurally injected — so users know the mode is moot for that
row, or is the dropdown's enabled/disabled state already enough
signal? Lands with the World panel · Overview detail design pass.

#### Encryption at rest for provider keys

Provider API keys live in SQLite (per data strategy). Encryption
mechanism deferred — not blocking v1 since this is a local app
with no network exposure of the DB. Lean: explore once a real
threat model surfaces (export-leak, multi-user shared machine, etc.).

v1 user-facing risk acknowledgment lands in the Full backup
AlertDialog — see
[`app-settings.md → APP · Data`](./ui/screens/app-settings/app-settings.md#app--data)
— since backup is the one user-initiated action that takes the
unencrypted keys outside the local-only threat model.

#### Story tags on library cards

Story-list cards currently omit tags entirely (per
[story-list.md → Story card](./ui/screens/story-list/story-list.md#story-card--text-first):
"tags still exist in data for search/filter; they're not primary
card content"). Reconsider: surface a small inline tag row with
overflow handling.

Sketch:

- Show 2-3 tags inline below description.
- Long tag text → ellipsis at chip width cap.
- Hidden tags collapse into a `+N` badge at the end.

Decisions to make: chip width cap, max visible count, what `+N`
expands to (tooltip listing? popover? inert?), interaction model
(do tag clicks filter the library?), behavior on empty (hide row
entirely vs show "no tags" placeholder).

Defer until visual identity lands or sooner if real demand
surfaces.

#### Regenerate-opening affordance — post-commit from reader chrome

The opening entry is permanent within its branch (block-delete per
the [opening invariants](./data-model.md#opening-entry)) but
editable. Wizard-time regeneration is shipped per
[wizard.md → Step 5](./ui/screens/wizard/wizard.md) (the `✨`
trigger + `Refine` / `Regenerate` actions on the opening preview).
What remains parked is the **post-commit regenerate from reader
chrome** path: surfaces an affordance on the opening entry in the
reader (a non-standard icon since regen is suppressed on opening
per its render contract). Heavier than the wizard surface — needs
a confirmation flow since the opening's text is the floor for the
entire branch. Defers until real demand surfaces post-launch.

#### Classifier-on-opening retrofit

The locked
[opening entry contract](./data-model.md#opening-entry) skips the
classifier on the opening for v1 — AI-generated openings inline
their own minimal scene metadata; user-written openings start with
empty metadata. If a future feature genuinely needs entry-1
metadata to be populated for user-written openings (e.g., chapter
timeline showing first-scene cast, awareness-graph queries that
include the opening), retrofit by running the classifier as a
separate scene-tagging pass against the opening prose — restricted
to populating `sceneEntities` / `currentLocationId` against the
wizard-curated cast (no entity creation). Add at the design pass
that surfaces the need.

#### Wizard-assist agent profile splitting

[`wizard-assist`](./data-model.md#app-settings-storage) is one
agent serving every AI call fired from the
[Story creation wizard](./ui/screens/wizard/wizard.md) — title-chip
generation (5 tokens, low-stakes) AND structured-output opening
prose with metadata refs (800 words, higher-stakes). One profile
backs both. If real signal post-launch shows quality varies
pathologically (small profile underdelivers on opening prose, or
expensive profile is wasteful for chip generation), split into
`wizard-assist-light` and `wizard-assist-prose`. The architecture
supports it; v1 ships single-agent.

#### Wizard concurrent-state prompt third button

The [story-list concurrent-state prompts](./ui/screens/story-list/story-list.md#unfinished-wizard-session-automatic-safety-net)
ship two-button (`Continue` / `Discard session & ...`). A third
button — `Save session as draft & continue with <target>` — would
let users preserve in-flight session state AND open the new target
in one click, instead of dismissing the prompt → save-as-draft
inside the wizard → re-trigger the click. Three buttons is
borderline busy on a fork-in-the-road decision; v1 floor is
two-button + destructive labeling. If users report losing work via
the destructive path, the third button lands.

#### Wizard step 3-4 long-list ergonomics

Three deferred ergonomics improvements for the wizard's lore list
(step 3) and cast list (step 4). All three trigger on the same
signal — real cast/lore counts producing friction in the
long-scroll layout — and are not orthogonal solutions (per-kind
tabs may obviate section-collapse, etc.), so they are likely
designed together at signal time:

- **Reorder.** Lists currently render insertion-ordered with no
  reorder UX. Drag-to-reorder within a wizard list would let users
  author a deliberate arrangement (lead character first, lore in
  narrative order, etc.). Skipped in v1 because reorder is fiddly
  to implement and the underlying data shape doesn't carry an
  order column. If shipped, requires an `order: number` field on
  `entities` / `lore` (or a story-scoped ordering JSON) and the
  drag affordance.
- **Section-collapse toggle.** At pathological row counts (20+
  per section) the step's scroll length grows. A section-collapse
  toggle (`▼ Initial lore (12 rows)` → click to collapse to a
  one-liner) would let users hide bulk while authoring other
  sections. v1 ships expanded-only.
- **Per-kind grouping or tabs in step 4.** Step 4's cast list is a
  single mixed list with kind icons (per
  [`patterns/entity.md`](./ui/patterns/entity.md)). At high counts
  (20+ entities, character-heavy), grouping by kind or tabbing
  (Characters | Locations | Items | Factions) might improve scan
  density. v1 ships flat mixed list.

Revisit when real cast/lore counts push beyond comfortable
mixed-list density.

#### Wizard-time pack selection

[`stories.settings.activePackId`](./data-model.md#story-settings-shape)
copies from `app_settings.default_story_settings` at wizard time
per the operational-config copy-at-creation rule. A power user
might want to pick a non-default pack at story creation rather
than post-creation in Story Settings. Adds a wizard-step affordance
or step-5 disclosure. Speculative; low priority pending real
signal.

#### Wizard session storage cleanup

The [Story creation wizard's](./ui/screens/wizard/wizard.md)
auto-save session persists in SQLite (Zustand persist) on the
first meaningful state change and survives across app restarts
indefinitely. Without a cleanup pass, sessions accrue when users
abandon them long-term (laptop in a drawer, install lingers).

Open sub-questions:

- TTL-based expiry (e.g., session older than 30 days auto-cleared
  on app boot)?
- App-boot age check + user-prompt-to-discard for very old
  sessions?
- Storage budget before triggering cleanup?

v1 ships with no cleanup, accepts storage drift. Lands when
session storage shows real accumulation in usage signal.

#### Calendar picker search-bar threshold

The [calendar picker pattern's](./ui/patterns/calendar-picker.md)
popover gains an inline search/filter bar at some option-count
threshold (rough lean: ≥ 8). Pick the actual number once we have
real preset catalogs to test against — speculative until the
catalog size is concrete enough to validate against. The picker's
open-shape question (Select-extension vs Picker-fork) was
resolved during the calendar-picker build pass — the picker builds on
[`SearchableOverlayList`](./ui/patterns/searchable-overlay-list.md)
via its `renderTrigger` / `renderRow` / `renderFooter` hooks.

#### Chip input vs comma-separated string

Several string-array fields surface as **chip inputs** across the
app — `entities.state.traits`, `drives`, `agenda`,
`visual.distinguishing`, `tags` (entities, lore, stories), and
the same fields surfaced inline in the
[wizard's step 4 cast editor](./ui/screens/wizard/wizard.md).
Chip inputs are richer (per-element delete affordances, validation
per chip, preview shape) but more expensive to implement and
arguably overkill for the underlying simple `string[]` shape. A
plain comma-separated single-line input may be cheaper to author,
simpler to implement, and adequate for the common case. Cross-cutting
reconsideration; affects entity / lore / wizard surfaces
uniformly. Defer until first chip-input component is implemented
and the per-feature cost is concrete.

#### Per-branch definition override

`stories.definition` is story-level — all branches share the same
genre / tone / setting / mode / narration. A user wanting a tonal
experiment across narrative paths uses a separate story today, not
a branch. If real demand for "this branch is comedic, the parent is
brooding" surfaces post-launch, the design space is per-branch
override of selected definition fields (probably a sparse JSON on
`branches` that overlays the story-level `definition`). Speculative;
low priority pending real signal.

#### Inline rename for era flips in Story Settings · Calendar

The era flips list in Story Settings (per
[era-flip design](./explorations/2026-04-28-era-flip-affordance.md))
ships v1 with delete-only per-row actions. Inline rename is the
natural extension if real demand surfaces — would let users fix
typos or re-canonicalize without delete + re-flip. Defer until
demand is real.

#### Scoped-gate UI design + structural writeSet

[`generation-pipeline.md → Concurrency model`](./generation-pipeline.md#concurrency-model)
names `'scoped-gate'` as one of three valid `gateBehavior` values —
gating only the pipeline's writeSet rather than the entire user
surface. v1 defers both the value itself AND the structural
`writeSet` field on Pipeline declarations; pipelines today claim
disjoint write sets via prose + narrow-action-function naming, not
typed declarations.

When scoped-gate lands, three things ship together:

- The `writeSet: readonly ActionKind[]` field on Pipeline (currently
  absent — see
  [`generation-pipeline.md → Narrow action functions over write-set declarations`](./generation-pipeline.md#narrow-action-functions-over-write-set-declarations))
- The orchestrator's gate derivation reads writeSet and gates user
  actions selectively (instead of the binary blocked / not-blocked)
- Surface-level affordance for the partial-gate case (which controls
  disable, what tooltip copy says, how the user disambiguates "this
  control is gated by pipeline X" from "this control is gated by
  per-turn pipeline")

Lands when the first pipeline declares `gateBehavior: 'scoped-gate'`.
Style-review's motivating use is `'no-gate'`, so this followup
isn't blocking style-review.

#### Scoped-gate read-tracking strategy

`readSet` is intentionally absent from the Pipeline declaration
shape because read-set is template-determined, pack-editable, and
dynamic — not code-declarable
(per [`architecture.md → The single-context principle`](./architecture.md#the-single-context-principle)).
A `'scoped-gate'` pipeline therefore prevents user mutations to its
writeSet but not to its (unbound) read-set; user edits during the
pipeline's run could create torn reads.

Two candidate strategies for when scoped-gate's design pass
addresses this:

- **Liquid AST analysis at template load.** Walk the parsed
  template, extract top-level variable references, take that as a
  conservative read-set superset. Re-runs whenever the template
  changes (pack edit, app update). Adds infra cost; doesn't catch
  filter-internal slicing but bounds the read surface usefully.
- **Hard-gate fallback for unbound templates.** Only allow
  `'scoped-gate'` when the pipeline's template + context group are
  simple enough to bound; everything else uses `'hard-gate'`.

Decision lands at scoped-gate's own design pass.

#### Multi-background-pipeline concurrency

Two future background pipelines running simultaneously
(style-review + standalone memory-compaction or similar). The
cascading `concurrencyPolicy` interactions when multiple background
pipelines overlap aren't covered in v1, which has no background
pipeline: the periodic classifier holds the gate. Owned by the first
design pass that introduces a second concurrent background pipeline.
Foundation in
[`memory/cadence.md → Concurrency`](./memory/cadence.md#concurrency).

#### Style-review pipeline

Mentioned in
[`generation-pipeline.md`](./generation-pipeline.md) as a future
consumer; its `gateBehavior` / `concurrencyPolicy` / phase list get
picked when style-review is designed.

#### Pack-defined pipeline kinds

`PipelineAction` is a closed TypeScript union (see
[`generation-pipeline.md → Action-layer integration`](./generation-pipeline.md#action-layer-integration)).
If packs ever ship code (today they're templates / macros only),
pack-defined pipeline kinds could declare new phases AND new action
kinds — which means the action layer's typed dispatch table can't
stay closed. Lands when (a) packs gain a code-shipping surface and
(b) a real consumer wants pack-defined pipeline behavior. Each is a
substantial design pass on its own; this entry exists so the
generation-pipeline framework's closed-PipelineAction-union choice
is revisitable.

#### Backup / export consistency

A backup run reads the entire story state. Per
[`ui/principles.md → Edit restrictions during in-flight generation`](./ui/principles.md#edit-restrictions-during-in-flight-generation),
story-level backup / export reachable from inside the story
(Actions menu, Story Settings) is gated and disabled during a
transaction; per-row export reads one committed row and stays live
([`What's not gated`](./ui/principles.md#whats-not-gated)). Backup
from App Settings → Data is gated too
([`app-settings.md → During a run`](./ui/screens/app-settings/app-settings.md#during-a-run)).

What's not yet specified: backup behavior when initiated from a
path that doesn't trigger either gate (a future programmatic
export, MCP exposure, scheduled backup). Such a path can capture
inconsistent state mid-pipeline. Two clean options for the backup
design pass to choose between:

- Block backup initiation while any transaction is in flight
  (uniform with other mutating actions).
- Snapshot story state at backup-start; backup operates on the
  snapshot regardless of in-flight pipeline.

Belongs to the backup design pass; this followup ensures the
question is asked before such a path lands.

#### Lore Assets

Entities have an Assets tab (per
[`world.md → Tabs — per-kind composition`](./ui/screens/world/world.md#tabs--per-kind-composition))
backed by `entry_assets`. Lore is text-shaped — magic-system
rules, religion descriptions, cosmology — and consumes prose at
retrieval, not visuals. But user-facing visual aids (cosmology
diagram, religion sigil, schematics for hard-SF systems) are
plausible reference material a worldbuilder might want to attach
per-entry.

The lore detail-pane composition (per
[`world.md → Lore — separate kind`](./ui/screens/world/world.md#lore--separate-kind))
deliberately excludes an Assets tab in v1. Schema today has no
asset-link from `lore`. If real demand surfaces — worldbuilders
asking to attach images per-entry — design needs:

- Schema link from `lore` to `entry_assets` (or a parallel table).
- Asset tab on the lore detail-pane shape (becomes
  `Body | Settings | Assets | History`).
- Lore peek body treatment for asset thumbnails (if any).

Distinct from the broader [Asset gallery](#asset-gallery)
post-v1 entry, which is the shared library surface; this is
per-entry attachment on lore specifically.

#### Haptic feedback on mobile actions

[`ui/foundations/mobile/platform.md`](./ui/foundations/mobile/platform.md)
explicitly scopes haptic feedback (iOS / Android haptic taps on
button press, sheet drag, save commit, error states) out of v1.
Could add subtle polish — sheet snap-to-position, action commit
confirmation, error vibration — but it's not foundational and adds
maintenance surface (haptic-strength preference, accessibility
opt-out, platform feel differences). RN supports haptics natively
via `expo-haptics`; the work is per-affordance: pick which actions
get which haptic style, calibrate intensity, validate on real
devices.

Lands when user testing surfaces a concrete request for haptic
feedback or signals that the silent default feels under-responsive.

#### Deep links via URL scheme

Mobile users currently reach the app's surfaces by launching it
and navigating in-app. Deep links (`aventuras://story/<id>` or
similar) would let external triggers — share sheets, notification
taps, calendar reminders — open a specific story / surface
directly. Scoped out of v1 per
[`ui/foundations/mobile/platform.md`](./ui/foundations/mobile/platform.md);
the local app has no immediate consumer beyond manual
sharing.

Lands if integrations surface real demand: e.g., a "share story
context" affordance that drops a deep link into iOS Messages /
Android Share, or a future calendar-reminder integration that
deep-links into the story.

The work itself is straightforward — Expo Router supports URL
schemes natively; route mapping plus a launch-time deep-link
handler. Schema cost is also small (URL templates per surface).
Held parked because v1 doesn't have a consumer that benefits.

**Release builds drop external links until then.** The scheme is
registered in every build, and a link pushed or swapped a route
without the story-leave guard seeing it, so a link that replaced a
busy story's route left it past the abort-confirm
([`ui/principles.md → Affordance loci`](./ui/principles.md#affordance-loci)) and opened the race in
[A write that commits while a story opens is lost from its stores](#a-write-that-commits-while-a-story-opens-is-lost-from-its-stores).
`app/+native-intent.ts` opens a release build's cold link at the story
list and ignores a warm one; dev builds keep links for the device
loop. When deep links land, an external link leaves a busy story
through the guard, like an in-app one. A link can also put two branches of
one story on the stack, which no screen does: a run on one of them can then
be left with no question. The guard takes the other branch's screen beneath
for one of the story's own, and World, Plot and Chapter Timeline know their
story only while their branch is the open one, so they don't ask (run by
model at Slice 7b.9's review, 2026-12-28). Sealed by the 2026-11-21 triage
pass.

**Back on a screen entered without the story list beneath it lands
with this.** Today the only such entry is a renderer reload, which
packaged builds no longer bind (dev keeps Electron's default menu, so
a dev reload still does it); an external `aventuras://` link does the
same on an Android dev build, the one kind that still honours it.
There, Back does nothing: the reader, World, Story Settings, App
Settings, Diagnostics and the wizard call `router.back()`, which
expo-router queues as a `GO_BACK` that the stack router drops at
index 0. Seen on a Galaxy Z Fold in Slice 5.3's phone pass
(2026-11-03), from a cold `aventuras://reader-composer/<branch>`.
When deep links land, choose between canon's empty-stack exit
confirm
([`ui/principles.md → Stack-aware Return`](./ui/principles.md#stack-aware-return))
and Expo's documented `unstable_settings = { initialRouteName: 'index' }`,
which seeds the story list under any deep-linked route. Moved here from
triage 2026-09-13.

**An external `aventuras://` deep link decodes its query values a third time.** `extractExactPathFromURL` in expo-router's
`build/fork/extractPathFromURL.js:99` decodes each `searchParams`
value (already decoded once by `URLSearchParams`) and re-joins the
pairs unencoded, so a value holding `&`, `=`, `#` or `%XX` splits the
query or lands as a different value. In-app `router.push` links don't
take that path; the App Settings route reads its link keys from the
route's own params to avoid the hook's second decode, but an external
link to a model id with those characters still arrives mangled. Found
at Slice 7.7's Task 3 review (2026-12-15). Dev builds only:
`lib/external-link.ts:6-12` drops external links in release, and for
the initial URL that redirect runs before path extraction
(`getLinkingConfig.js:68-72`). The decode has no try/catch, so a value
whose once-decoded form holds a lone `%` throws `URIError` instead of
arriving mangled. **Settled by** a deep-link entry that re-encodes
values before the path is extracted, a patch, or recording that no
external link carries such an id. Folded in from triage 2026-12-20: no app code produces an `aventuras://` link today.

#### Observability — file-based persistent logger

The [observability layer](./observability.md) ships in-memory
ring buffers for `httpCalls`, `logEntries`, and `turnCaptures`.
On app quit, these vaporize. A user / engineer who wants to
look at "what happened before the crash" or "what did the system
log during yesterday's session" has no recourse.

File-based logging adds a rotating log file (Electron: app data
dir; RN: sandbox storage) as a second sink alongside the
in-memory ring buffer. Same `logger` interface, same record
shape; the new sink writes to disk. Rotation policy (size-based?
time-based?), retention, redaction of sensitive payloads
(prompts, headers) all need design.

Held parked because v1 has no concrete consumer — the in-memory
ring buffer covers active debugging, and "post-crash forensics"
is speculative until users actually report needing it. Lands if
real signal surfaces.

#### Observability — manual export to JSON file

User affordance to save the current ring-buffer contents (full
buffer or a filtered subset) to a JSON file. For triage, bug
reports, "let me look at this later" workflows. Lives in the
Diagnostics Hub as an export button per-tab.

The feature owns its own redaction policy — API keys are already
redacted at sink-time, but the export's "what to include in the
prompt body" question (auto-truncate, opt-in for full bodies,
strip nothing) needs explicit design. Until that design exists,
the user can workaround by screenshotting the hub.

Held parked because v1 dev/power-user workflow stays in the live
hub. Lands when a "share my diagnostic state" use case becomes
concrete.

#### Observability — pin-to-keep per-row affordance

Per-row affordance on Call log / Logs / Per-turn inspector to
flag a single ring-buffer entry to survive FIFO eviction.
Bounded count (cap 20-50) of pinned entries lives in
`localStorage` or a tiny `pinned_diagnostics` table. Lightweight
selective persistence without committing to whole-stream archive.

Useful when investigating a hard-to-reproduce issue across
multiple sessions — pin the one anomalous turn, keep working,
return to it later. Held parked until the in-memory ring-buffer
model's limitations bite real workflows.

#### Observability — streamed response bodies on native

On Android a streamed call is captured at its headers, with no
response body, so the narrative reply with its piggyback block can't be
inspected on a phone
([`observability.md → Streaming`](./observability.md#streaming)).
Revisit if debugging a turn on a device, with no desktop to reproduce
it on, turns out to be common.

#### Observability — cross-window aggregator on Electron

Each Electron window has its own renderer with its own
`diagnosticsStore`. A user with multiple windows open sees per-window
state in each hub instance; window A doesn't show window
B's calls. Acceptable for v1 (multi-window is uncommon), but a
cross-window aggregator (combining per-window state into a
unified hub view via main-process IPC) is the natural extension.

Implementation cost is real: main-process recorder + IPC channel

- per-window store reconciliation. Held parked until multi-window
  debugging becomes a recurring friction.

#### Observability — `progressCall` for streaming live byte count

[`httpCallSink`](./observability.md#httpcallsink) currently
captures streamed responses as one transition at stream end (body
accumulated in the wrapper, `completeCall` fires once with the
final body). The UI shows "in-flight" throughout and resolves at
end.

A future `progressCall(id, { chunks, bytes })` API would let the
wrapper emit incremental progress to the sink, enabling a live
byte-counter or token-counter UI in the Call log row during
streaming. Useful for "is this stream actually progressing or
hung?" debugging.

Held parked because v1's binary in-flight / completed model is
sufficient for the most common debugging cases. Lands if "stream
appears hung" turns out to be a recurring v1 issue.

#### Observability — performance metrics dashboard tab

The [Per-turn inspector](./ui/screens/diagnostics/diagnostics.md#tab-2--per-turn-inspector)
surfaces per-turn performance (phase timing, call counts, token
usage on individual calls). A sibling tab aggregating across
turns — mean / p95 latency per phase, mean tokens-per-turn, plot
trends over the last N turns — is the natural next view.

Held parked because v1 single-turn inspection covers the
debugging case; aggregate analysis is the "I'm tuning
performance" workflow, which isn't a v1 motivator. Lands when
performance tuning becomes a focused workflow.

#### Structured filters on entity rows

Entity search in v1 is text-substring `LIKE` + `json_extract`
over a fixed per-kind scope (see
[`patterns/entity.md → Search scope`](./ui/patterns/entity.md#search-scope)).
Four trigger-distinct extensions wait for signal:

- **FK target name resolution.** Searching `Iron Tavern` doesn't
  currently match characters whose `state.current_location_id`
  resolves to a location named Iron Tavern. Add when
  narrative-relation queries become a real user motion (likely
  once stories cross a scale where memorizing character locations
  stops working).
- **`stackables` filtering.** Both text ("characters with gold")
  and numeric ("gold > 0") shapes are out. Structured-filter
  territory, not text scope. Lands at the first design pass that
  touches inventory-management UX (post-v1 RPG-flavored work).
- **Per-`visual.*` sub-field toggle.** `visual.*` participates in
  scope today with an acknowledged flooding risk on broad terms
  (`dark`, `red`). If real use flags flooding, add a per-sub-field
  toggle in the ⓘ popover or a kind-specific filter chip row.
  Lean: defer until signal exists; don't pre-build the guardrail.
- **Cross-field multi-word query language.** `hair:red AND
attire:cloak`-style queries. Significant scope; only earns its
  way in if simple substring stops covering use cases.

Lands as one design pass once two or more triggers fire
concurrently — they share enough query-layer machinery that
piecemeal work is wasteful.

#### Multi-device sync for power users

v1 ships single-device only — local SQLite is canonical and not
replicated. Power users with more than one device hit a friction
wall (laptop edits unreachable from phone, phone notes unreachable
from desktop). Speculative post-v1 feature: opt-in multi-device
mode pointing devices at a self-hosted always-on node (homelab
container, NAS, small VPS) reached over Tailscale or similar
private network. Default install stays single-device; multi-device
is a configuration the user opts into.

**Architectural fork.**

- **Local store with delta sync (preferred shape).** Devices keep
  their own local SQLite for offline reads and writes; deltas
  ship to the always-on node, which propagates to other devices.
  Offline editing on mobile is preserved. The sync engine is the
  hard problem. The existing [delta log](./data-model.md) is the
  natural transport unit — it's already designed to carry
  forward-replayable state changes.
- **Always-remote.** Device has no local DB; every read / write
  hits the homelab over the network. Trivially solves
  multi-device (one DB) but breaks offline-on-mobile, which is
  half the v1 value prop. Rejected unless real signal shows
  users would accept the trade.

**Open questions for the design pass.**

- **SQLite stack choice.** v1 uses `expo-sqlite`. The cleanest
  off-the-shelf path for "homelab DB plus device replicas" is
  libsql's `sqld` server with `@libsql/client`'s embedded-replica
  mode; Drizzle's `drizzle-orm/libsql/http` adapter supports it.
  Adopting that means swapping `expo-sqlite` for `@libsql/client`
  across both platforms, and libsql's RN / Expo support is less
  battle-tested. Worth a spike before committing. Alternative:
  keep `expo-sqlite`, build a thin custom sync service that
  ingests the delta log directly — more work, full control over
  conflict semantics.
- **Schema-migration coordination.** When device A updates the
  app and runs a local migration, device B (older version) and
  the homelab DB need a compatibility story. Workable patterns:
  forward-only delta versioning with N-to-N-1 replay, force-update
  gates on devices behind the homelab schema, or epoch-versioned
  schema with cross-boundary replay. Whichever lands constrains
  the sync protocol shape.
- **Conflict resolution semantics.** Single user across two
  devices has low conflict frequency, but concurrent edits (phone
  offline, desktop online, phone reconnects later) need a rule.
  Naive last-write-wins per row is the libsql-server default; the
  delta log plus domain-aware merge rules (entity-state field
  merging, awareness-link union) is the custom-service path's
  win.
- **Deployment friction.** "Deploy a container on your homelab"
  is heavier than it sounds — TLS / cert renewal, backups,
  recovery when the SSD dies. The design either ships a
  one-command deployment artifact (Docker image with sane
  defaults) or accepts this is a developer-only feature.

**Alternative shape — CR-SQLite peer-to-peer (no server).**
[CR-SQLite](https://github.com/vlcn-io/cr-sqlite) is a SQLite
extension adding CRDT semantics so two SQLite files converge
without a central authority. Two devices on the same LAN or both
on Tailscale could sync directly when both are online. Distinct
from the always-on-node path because P2P requires both devices
online simultaneously to merge — the homelab rendezvous is what
makes "edit on phone offline, read on desktop later" work without
ceremony. Constrains schema: every column is effectively a
registered CRDT type (LWW, counter, set), so the data-model needs
a per-column CRDT-shape audit before adoption. Drizzle support is
informal — community examples exist, no first-party adapter.
Lands as a separate "manual merge" affordance if signal surfaces
for users who want occasional cross-device sync without running a
server, or as a complement to the homelab path above (one option
for "I have always-on infra", one for "I don't").

Lands when real demand surfaces from users running the app across
multiple devices — not before. v1 single-device floor is the
right default for the assumed common case.

#### MultiSelect — searchable opt-in

The [MultiSelect pattern](./ui/patterns/multi-select.md) ships v1
without an inline search input inside its overlay. Today's first
consumer ([Diagnostics Logs Subsystem filter](./ui/screens/diagnostics/diagnostics.md#filters--toolbar-composition))
runs against 13 options, two short of the ~15 where typing-to-filter
earns its weight.

A `searchable: true` opt-in prop would compose
[`SearchableOverlayList`](./ui/patterns/searchable-overlay-list.md)
in `searchPlacement: 'within'` mode inside the overlay, gaining
type-to-filter on the option list. Re-evaluate when one of:

- The `LogSubsystem` union grows past ~15 entries (subsystem
  filtering becomes hard to scan).
- A downstream MultiSelect consumer surfaces with a larger
  enum (Tab 3 Call log `source` filter, for example, could exceed
  the threshold once multiple providers + embedders are listed).
- User feedback on existing consumers reports scanning friction.

The work itself is small — the substrate plumbing exists; the
opt-in adds the search input rendering + filter logic. Deferred
because the addition is cheap to do once needed, and adding it
preemptively pollutes the simple overlay shape.

#### Diagnostics cross-tab arrived state — visual-pulse on nudged chips

The [Logs cross-tab arrived state](./ui/screens/diagnostics/diagnostics.md#nudge-rule)
silently nudges multi-select filter values when an arrival's
`focusEntryId` would otherwise be hidden. The Turn Tag chip's
presence is the explicit indicator that filter state was modified;
the chip changes themselves are silent.

A visual pulse refinement — 1-1.5s ease-in-out background tint on
the specific chips / dropdown options that the nudge just added,
fading back to normal selected state — would give an observant
user explicit feedback that nudging happened. Considered for v1,
ruled marginal: the Tag chip already communicates "arrived via
nav," and adding a per-chip pulse increases motion chrome on a
power-user surface where users will trigger nav frequently.

Surface again if real-world feedback shows users losing track of
filter state changes across cross-tab arrivals (e.g., "wait, why
is `warn` selected? I had only `debug` enabled before").
Implementation: per-Chip / per-MultiSelect-option transient pulse
class, driven by a one-shot animation triggered when the option's
selection state changes via the nudge code path (distinguishable
from user-driven toggles).

#### Diagnostics Delta log — absolute date-range picker

The [Time range filter](./ui/screens/diagnostics/diagnostics.md#filters-delta-log)
ships v1 with relative preset windows only (`Last 5m / Last 15m /
Last 1h / Last 6h / Last 24h / All time`). Absolute date-range
picking (`From [date] To [date]`) was considered and parked —
power-user shape with low v1 demand for a self-inspecting
writing tool. Surface again if real users want to scope to
specific past sessions or windows that don't match the relative
presets (e.g., "show me the deltas from last week's writing
session").

The work: extend the Time range Select with a `Custom range…`
option that opens a date-range picker (composing a new
DateRangePicker primitive or reusing an existing one if one
lands). Two anchors needed (start + end timestamps); zone
defaults to local wall-clock-zone consistent with the relative
presets' "now" anchor.

#### Diagnostics Delta log — cross-hub-out detail-pane navigation

The [Tab 5 row-body tap](./ui/screens/diagnostics/diagnostics.md#row-tap-behavior)
opens the Raw JSON viewer Sheet (stays in hub, on the stored delta),
and the row's footer links back to its entry in a reader
beneath the hub. Nothing in the hub opens a row's target (the entity,
lore, thread or happening) in World or Plot. Outside it, World's and
Plot's own History rows open their entry in the reader, since the
target is already open there, and the chapter review window's rows
open their target. Tab 5 could add a "navigate to target home"
affordance, a third footer control after the actionId chip and the
entry link.

Cost: a third control in a footer that already holds two, on every
row. And opening World or Plot from the hub meets the questions the
entry link avoids by only returning to a reader beneath: opening a
story that isn't open (the hub opened from the Story List), and a
story surface stacked above the hub. Surface again if users
report needing to navigate from a diagnostics inspection to a target's
home surface frequently (currently they can search/list at the
target's home).

#### Diagnostics Call log — streaming partial-content visible during in-flight expand

The [Tab 3 in-flight expanded body](./ui/screens/diagnostics/diagnostics.md#row-expansion--tablet-call-log)
shows the request section + a `Waiting for response…` placeholder
in the response slot. For streaming responses (LLM responses
that arrive chunk by chunk), the user might want to see partial
chunks accumulate live during the in-flight period. v1 shows
the request only until the call resolves; partial-content
visibility is parked alongside the existing
[`progressCall`](#observability--progresscall-for-streaming-live-byte-count)
followup that proposes the upstream `httpCallSink` API extension
needed to surface streaming chunks to the recording layer.

Surface again if users report the in-flight expand being less
useful than expected (e.g., "I can't see what the model is
actually outputting until it's done"). Implementation depends
on the `progressCall` API landing first; rendering is small
once the data flows.

#### Diagnostics Per-turn inspector — force-cancel-turn affordance

The [Per-turn inspector](./ui/screens/diagnostics/diagnostics.md#tab-2--per-turn-inspector)
ships read-only in v1 — its detail pane inspects the selected
turn but offers no actions against it. The original sketch
deferred "edit-restrictions during in-flight" without naming the
edit; the candidate affordance is a `Cancel turn` button on the
detail-pane context header when the selected turn is in-flight,
terminating the orchestrator's pipeline mid-run.

Cost: requires orchestrator-side cancellation support (the
pipeline must accept an actionId-scoped cancel signal and unwind
partial state safely — currently turns run to completion or fail
on their own). Adds detail-pane chrome (the button + a
confirmation dialog "this will discard partial work for this
turn"). Read-only inspection is sufficient for v1's primary debug
workflow ("why did this turn fail?"); cancellation is a UX
convenience that the underlying pipeline doesn't yet support.

Surface again if users report wanting to abandon stuck/slow
in-flight turns from the hub instead of waiting for them to
fail naturally.

#### Diagnostics Per-turn inspector — list-pane free-text search + time range

The [Per-turn inspector list pane](./ui/screens/diagnostics/diagnostics.md#list-pane-filter-per-turn-inspector)
ships v1 with outcome chips (`completed / aborted / failed`) as
the sole filter dimension. Free-text search (substring match on
`actionId` / `outcomeReason` / target entry index) and time-range
presets (`Last 5m / 15m / 1h / All time`, mirroring Tab 5's
shape) were considered and parked.

The realistic v1 workflow ("show me my failed turns this
session") is well-served by outcome chips against a ~100-turn
buffer in reverse-chrono order. Free-text and time range add
chrome cost on the narrow list-pane (320–360px) and serve only
edge workflows (a user with hundreds of turns wanting to filter
to "yesterday's session").

Surface again if users report buffer scrolling fatigue or ask for
text/time search by name. Implementation would extend the
list-pane chip cluster's filter row with a [Toolbar.Search](./ui/patterns/toolbar.md)
slot above the chips and possibly a Time Select borrowing Tab 5's
preset shape.

#### Two-stage touch feedback (light hover + stronger press)

Some mobile apps (Discord noted) ship a two-stage feedback on
touch: a light "hover-like" highlight that fires on touch-down,
followed by a more prominent press highlight if the finger
lingers / commits. Distinct from RN's single-stage Pressable
model where `pressed=true` from touch-down through release at
one intensity.

Implementing it would require either:

- Two timed states inside Pressable (onPressIn → light tint;
  setTimeout → stronger tint), with cancel logic if released
  early.
- Or a custom press tracker via PanResponder / Gesture.LongPress
  that surfaces the intermediate phase.

Useful polish; not blocking v1. Surface again if a consumer ships
something where the distinction would matter (e.g., a
context-menu trigger where touch-down should feel different from
commit-press).

#### Toast — auto-timer pause on hover / touch

The Toast primitive ([`ui/patterns/toast.md`](./ui/patterns/toast.md))
auto-dismisses after per-severity durations (3s success / 5s info /
7s error) without pausing on user attention. A common refinement
holds the timer while the toast is hovered (web) or held under a
finger (native), resuming when the pointer / finger leaves.

Skipped for v1: the always-visible × close button gives users an
escape hatch on every toast, and the per-severity durations were
chosen to be readable without pause. If error toasts (7s) prove
too short in practice — e.g., users report missing the message
while skimming — implement as a per-toast `Date.now()` pause /
resume on the timer.

#### Filter chip pill→square wireframe consolidation

[`ui/patterns/chips.md`](./ui/patterns/chips.md) splits Chip
(square, toggleable filter / state) and Tag (pill, labeled content)
along corner radius as the visual fundamental. Two wireframes
drifted to pill on filter chips when they should match the square
Chip shape:

- `docs/ui/screens/story-list/story-list.html` — `.filter-chip`
  (All / Favorited / Archived) currently `border-radius: 999px`.
- `docs/ui/screens/vault/calendars/calendars.html` —
  `.filter-chip` (All / Built-in / Custom) currently `999px`.

Cosmetic consolidation pass — primitive ships independent of
wireframe state, and the wireframes still communicate the right UX
shape. Surface again when wireframes are next on the touch list
or when a visual-identity sweep ships.

#### `Save` pressed right after the last key saves without it

A key reaches the field at once and the host's text a render later, so a
`Save` tapped in between stores the text without the last key. Measured on
an Android emulator in the context-window editor, from key down to finger
down: held to four slow cores, 9 of 10 at 80 ms, 10 of 10 at 150 ms, 6 of
10 at 300 ms and none from 500 ms on; with all cores, 1 of 6 at 80 ms and
none at 150 ms. A finger that leaves the keyboard for a button is seldom
that fast. The tag field has a kin of it on a slow Android phone: `to`,
Enter and `s` within one render, before the clear reaches the field, give
the tags `to` and `tos`.

The rule that holds Enter back until the last key is answered
([lesson](./implementation/lessons-learned/portal-controlled-textinput-caret.md#a-submit-waits-for-the-last-key))
doesn't reach it: Enter comes through the field, which knows of the
unanswered key, while `Save` is a button beside it whose handler closes
over its render's text. What would cure it is a host that writes its draft
into a ref in the change handler and saves from there. `useRowEditorWrite`
keeps such a ref, `live`, and its editors don't save from it yet.

**Revisit signal:** a last character lost on a slow phone.

#### The hub's native row list: faults nobody has met in use

All in `components/diagnostics/row-list.native.tsx`, found at Slice
7b.4's to 7b.6's Android checks and reviews (2026-12-24 to 2026-12-26)
and in the triage pass of 2026-12-29:

- An arrival still looking for its row pulls the list back from a mouse
  wheel or a TalkBack scroll until it lands. A drag ends the search
  (`onScrollBeginDrag`), and neither of those sends a begin-drag. In a
  model of Android's scroll view the list went on past such a scroll.
  Ending the search on any scroll the list didn't make can't be told
  safely: `scrollToIndex` lands at an offset the list doesn't know, and
  Android's own clamps move it too, so a false end would break arrivals
  that work.
- At a list's very end a landing can leave the row in view about one row
  lower, 82 and 92 dp on the emulator, in 2 of 17 landings of ten or
  fewer in the inspector's pane; the next scroll mends it. Likely
  Android's: as measured rows shrink the content, its scroll view clamps
  the offset and the anchoring then moves it again. Not traced.
- With a hardware keyboard, a row focused far above the view could keep
  the list from coming to rest: FlatList keeps the rows around it
  mounted and sizes the gap below them from an average height. Read from
  source, not tried. The fix is a patch to `VirtualizedList`: start that
  gap at the end of the row above it.
- On a tablet, pressing a row under an open one several screens tall
  shows other rows for up to 0.7 s, then a blank list for 0.8 to 2 s,
  before the pressed row stands where it was. Seen in 4 of 4 recordings
  of a debug build on the emulator; a body shorter than two screens moves
  for one frame at most. Likely the correction comes once the list has
  already moved its window to the wrong rows. Not traced.
- While rows land in a burst at the top, a mouse wheel's or TalkBack's
  scroll away from it is pulled back until half a second passes with no
  new row: neither sends the begin-drag that ends the following.
- A drag that Android takes away inside the app, with no touch of the
  list after it, leaves the list where it stood: it stops showing new
  rows until the next touch at its top. JavaScript hears nothing of the
  cancel. A swipe up for Home, a cover and a new touch are handled.

Routed from triage 2026-12-29. **Revisit signal:** a look at the hub on
a release build on a tablet, someone using a mouse, a keyboard or
TalkBack on a deep arrival or a live log, or a React Native upgrade that
touches `MaintainVisibleScrollPositionHelper`.

#### Patching `@gorhom/bottom-sheet`'s deprecated `pointerEvents` prop

RN-Web keys its `props.pointerEvents` deprecation warning on the bare
string, so one vendor caller warns for the whole app: converting all
seventeen first-party sites left the console unchanged, because a
`BottomSheetModalProvider` is mounted globally in both
`app/_layout.tsx` and `.storybook/preview.tsx`.

Larger than it first looked. The prop form appears at five sites in
`lib/commonjs` — `BottomSheetHostingContainer.js`,
`bottomSheetBackground/BottomSheetBackgroundContainer.js`,
`BottomSheet.js`, `BottomSheetBackground.js`, `BottomSheetBackdrop.js`
— and again in `lib/module`, so a patch is roughly ten hunks against
compiled output that shifts on every version bump. That is a real
maintenance cost for a console warning with no behavioural effect.

Surface again if RN-Web actually removes the prop rather than warning
on it, at which point sheets break for real and the patch pays for
itself; or if the warning starts masking a first-party regression.

#### Toast — visibility-API tab pause (web)

The web Toast timer keeps running while the browser tab is hidden,
so a user returning to a tab after several minutes may find no
visible toasts even though they fired moments before the
backgrounding. The standard mitigation pauses the timer on
`document.visibilitychange` (hidden) and resumes on visible.

Skipped for v1: backgrounding mid-action is uncommon for the
documented call-sites (save success, onboarding completion, wizard
lead-unset). Surface again if users report missed toasts after
returning to a backgrounded tab.

#### Recency-bias diversity mitigation for suggestion category mix

v1 ships a prompt-level diversity nudge ("vary which categories you
draw from") in all three suggestion emission paths
([`explorations/2026-05-19-next-turn-suggestions.md`](./explorations/2026-05-19-next-turn-suggestions.md)).
If field evidence shows the model rut-defaulting through the nudge —
emitting the same one or two categories every turn regardless of
the enabled palette — the stronger mitigation is to pass the
previous entry's `nextTurnSuggestions.items[].categoryId` mix into
the emission prompt with "prefer categories other than these unless
none fit." Schema already supports it (prior-turn data lives on the
preceding entry's metadata). Surface when real signal emerges.

#### Split the piggyback switch for `<suggestions>`

One switch, the story's `piggybackMode`, moves both `<state>` and
`<suggestions>` onto the narrative call: a model that reliably emits
`<state>` is presumed to emit `<suggestions>` reliably too. If field
evidence shows a model reliable on `<state>` (structured extraction)
but unreliable on `<suggestions>` (creative prose in a tagged block —
potentially a different reliability axis), split the switch so
suggestions can stay with the classifier fold while state rides the
narrative. The [piggyback record](./memory/classifier.md#piggyback-record)
counts `<state>` only, so the signal comes from missing chips. Surface
on signal.

#### Re-roll cancel-and-restart on rapid double-click

The `suggestion-refresh` pipeline's concurrency policy self-blocks,
so a second refresh click while the first is still loading is a
no-op. If users find the no-op unintuitive — they want the latest
composer text to feed the in-flight re-roll without waiting — switch
to cancel-previous-and-restart semantics. Adds cancel + restart
machinery to the pipeline kind. Surface on signal.

#### Narrative quality empirical risk under suggestion fold

When `piggybackMode='on'`, the narrative model emits prose AND
`<state>` AND `<suggestions>` in one call. The design assumes
narrative quality is unaffected by the suggestion-fold. Plausible
empirical failure modes: shorter or shallower prose because the
model is "saving room" for the trailing block, mid-prose drift from
pre-composing distinct suggestion seeds, tagged-block leakage into
prose. If signal emerges in v1 rollout, fall back to suggestion-agent-always
(route on-turn emission through the dedicated
`models.suggestion` agent instead of the narrative trailing block,
regardless of `piggybackMode`). Monitor in field; act on signal.

#### Restore-draft mechanism for tap-after-typing on suggestion chips

When the user has typed unsaved content in the composer and taps a
suggestion chip, the chip text replaces the composer content and
the typed draft is lost — composer input isn't delta-logged, so
Cmd/Ctrl-Z does not recover it
([`explorations/2026-05-19-next-turn-suggestions.md`](./explorations/2026-05-19-next-turn-suggestions.md)).
v1 documents the wart explicitly. Mitigation options if real signal
surfaces: a Toast with "Restore draft" action firing on
tap-with-non-empty-composer, OR an AlertDialog "Replace your typed
text?" confirm gate. Toast is lighter-weight and uses the existing
[`patterns/toast.md`](./ui/patterns/toast.md) primitive; dialog is
more explicit. Surface on user reports.

A failed or cancelled turn's text shares the gap once it goes back to
the draft: a draft doesn't survive a restart, a branch switch,
another story opening over it, or a link that pops back past the
reader, as App Settings' to a Story Settings opened before it, nor a
reader closed under the dispatch
([`reader-composer.md → Custody of the turn's text`](./ui/screens/reader-composer/reader-composer.md#custody-of-the-turns-text)).
Persisting drafts closes both.

#### A turn started mid-refresh kills the re-roll with no user feedback

`GenerationStatusPill`'s `GenerationPhase` union
(`components/compounds/generation-status-pill.tsx`) includes
`refreshing-suggestions` alongside the per-turn phases, but the pill
only ever shows one `currentPhase`. `suggestion-refresh` declares
`yieldsTo: ['per-turn']`, so a starting turn aborts an in-flight
refresh and awaits its terminal rather than running beside it. The
reader cannot reach this today — the refresh holds the edit gate
(`hard-gate`), so Send is disabled while it runs — but any non-UI
writer, or a future path that starts a turn directly, gets a re-roll
that vanishes silently: no pill state, no strip error, the chips
simply never change. Recorded so a multi-slot pill redesign has the
scenario on record, and so the silent-abort gap is not rediscovered
as a bug. Surfaced by M3.7a Task 8, 2026-07-25; rewritten 2026-07-31
when the kind moved from `no-gate` to `hard-gate` and the original
stranding scenario became unreachable.

#### A native `Popover` would open behind a Dialog

`components/ui/popover.tsx` raises its overlay to 100 on web only; on
native it stays at 0, under a Dialog's 50, as the native `Select` did
before Slice 7.8 gave its layer 60. `SearchableOverlayList`'s native
popover has the same gap. No Popover or searchable picker opens inside a
Dialog today: every file that draws a Dialog was checked again on
2026-12-29. Found at Slice 7.8's review (2026-12-07), and held in the
triage inbox until now, because giving the native Popover the Select's
layer alone regresses: an AlertDialog opened from an open Popover lifts
itself above it on web only (`AlertDialogContent`'s
`aboveOpenPopover && Platform.OS === 'web'`, used by
`BranchDeleteConfirm`), so on a native tablet the branch navigator's
Popover would paint over the delete confirm. **Settled by** lifting the
Popover and `SearchableOverlayList`'s native popover together to the
Select's 60, dropping the web gate on that lift (above 60, under the
Toaster's 100), and a look on a tablet-size device. **Revisit signal:**
the first Popover or searchable picker opened inside a Dialog.

#### Nested dialog roles in Popover

Every `Popover` renders two nested `role="dialog"` elements on web. The
outer is Radix's own content element (`data-side`, `data-align`,
`data-state`), which sets the role itself and carries no accessible
name; the inner is the react-native-web `View` our props land on, which
takes `role` from `PopoverContent`'s `accessibilityRole` default and
carries the `aria-label`. The outer contains the inner. Confirmed by
probe, 2026-08-18.

Two consequences, differing in kind. Assistive technology meets an
unnamed dialog wrapping the named one on every open, for every Popover
consumer — that one is live, not conditional. Separately, an unfiltered
`getByRole('dialog')` resolves to two elements and trips Playwright's
strict mode and Testing Library's multiple-match error; that half is
latent, since all six dialog queries in the repo are name-filtered.

Neither obvious fix works. Dropping our `role` leaves the outer as the
only dialog and it has no name, so every name-filtered dialog query
breaks. The name cannot be moved onto the outer either: that element
belongs to `@rn-primitives/popover`, whose `Content` forwards only
positioning and callback props to Radix and spreads everything else
onto the inner `View`. Verified against 1.4.0, and 1.5.2 is
byte-identical, so a version bump does not close it.

That leaves a `patches/` change so the caller's a11y props reach
Radix's element, or a lighter web-only lift: the wrapper holds a ref to
the inner node, whose `parentElement` is Radix's element, so an effect
could carry the name up and drop the inner role. The lift is roughly
eight lines in one file and avoids a patch to re-verify on every bump,
but it assumes Radix's element is reliably the direct parent and must
be web-guarded, since native has no Radix wrapper and needs both
attributes to stay on our `View`. Neither option is verified. No
consumer passes `accessibilityRole="menu"`, so every Popover today is
the same dialog-on-dialog shape.

The four menu-shaped consumers, `ImporterMenu`, the wizard's add-cast
menu, the story card's overflow and `OverflowMenu` (Plot's detail
head), also put `menuitem` rows inside that dialog with no `menu`
owner. On phone `OverflowMenu` hosts them in a bottom `Sheet`, which
has also been a `dialog` since 2026-09-23.
That is deliberate: Popover has no arrow-key roving, and `role="menu"`
would switch screen readers into a navigation mode the container does
not honour. The fix is roving focus plus the role, or plain buttons in
place of the menu items.

The right-anchored `Sheet` had the same dialog-on-dialog shape, its
outer named by an sr-only Radix Title, and took the lift on 2026-09-24
(`demoteRadixDialog` in `components/ui/sheet.tsx`). It finds Radix's
element through the Title's id rather than `parentElement`, and a
story pins that re-rendering the sheet leaves the stripped attributes
stripped. Popover has no Title to anchor on, so its lift would still
rest on the parent assumption.

Parked as accepted for v1 rather than dissolved: the degradation is
real, but it costs announcement quality rather than function. Revisit
on a deliberate a11y pass, on any report from real assistive-technology
use, or the first time someone needs an unfiltered dialog query. Raised
2026-08-15 by the Slice 3.8 Task 5 and Task 7 reviews, diagnosed and
parked 2026-08-18.

#### Android bottom sheets are not dialogs for TalkBack

On Android a bottom `Sheet` is one TalkBack item, not a dialog.
gorhom 5.2.14 wraps all of a sheet's content in a view that is
`accessible` by default, and `BottomSheetContent`
(`components/ui/sheet.tsx`) overrides only its role and label.
Checked on the `Medium_Phone` emulator with TalkBack on, 2026-09-24:

- TalkBack's focus box covers the whole sheet as a single item.
- A sheet named by `ariaLabel` speaks only that label. Its own
  heading and plain text sit inside the item and are not separate
  stops; its inputs and buttons still are.
- A sheet named by `ariaLabelledBy` gets no label, so Android joins
  its plain text into one description. The JSON viewer reads "Raw
  JSON, ·, Mira (character), Edit raw — coming later", its header and
  footer run together. The JSON itself sits in its own scroll area
  and is not part of that item.
- While a sheet is open, the screen behind it stays in the
  accessibility tree, so TalkBack can walk out of the sheet into the
  page underneath. On web the same sheet has been a proper `dialog`
  since 2026-09-23.

`accessible={false}` alone is not the fix (tried, then reverted). The
container stops being a stop and its parts become reachable, but
React Native still attaches the joined description to it, so the
header would likely be read twice; and when the JSON viewer opened,
TalkBack's focus did not move into it at all. A labelled sheet keeps
its label that way, so the name is not what is lost. Setting
`accessible` only when the sheet has an `ariaLabel` fixes the JSON
viewer's joined item and nothing else.

What a sheet needs on Android is dialog behaviour: on open, focus
moves into the sheet and lands on its name or heading; the page
behind is hidden from TalkBack while it is open; and the content can
be walked item by item. The second part reaches past the primitive to
the app root.

Not verified: the order TalkBack actually reads in. adb could not
drive its navigation (keyboard shortcuts sent over adb did not move
its focus), so the stops above come from `uiautomator dump` and
TalkBack's focus box, not from hearing a swipe-through. A fix needs a
manual swipe check; adb-injected taps bypass TalkBack's gestures, so
swipe with the mouse in the emulator window instead.

Parked 2026-09-24 as degraded rather than broken: every control inside
a sheet stays reachable. Revisit on a deliberate a11y pass, on any
report from real TalkBack use, or when a phone sheet whose plain text
carries meaning ships. Raised 2026-09-24 by a code review of the
2026-09-23 triage-pass branch.

Since 4.5a (2026-10-07) every bottom Sheet has a scrim, gorhom's
`BottomSheetBackdrop`, rendered `accessible={false}`. It hides nothing
from TalkBack, so the page underneath, the reader's Browse chip
included, stays reachable while a sheet is open. Not checked with
TalkBack. The scrim also keeps gorhom's default accessibility hint
("Tap to close the bottom sheet") even when a pending edit blocks the
tap; `null` or `''` fall back to a template that reads "Tap to none
the Bottom Sheet" there, so only a non-empty string replaces it. That matters once the scrim joins the
accessibility tree as part of the dialog fix.

#### The native chapter list's pin doesn't follow a TalkBack scroll

In `components/reader/chapter-popover.tsx`, native unpins the list
only in `onScrollBeginDrag`. An accessibility scroll (TalkBack's
scroll actions start no drag) leaves the list pinned, so a later
`onContentSizeChange` or `onLayout` pulls it back to the last row: a
chapter closing while the list is open, range labels arriving after a
refetch, or a Sheet height drag. Raised 2026-11-03 by PR #698's
review.

Web's upward-offset rule may carry over to both native arms. The phone
Sheet holds a pinned list at its end until gorhom unlocks it, so the
list no longer snaps to the top before the unlock, and the tablet
Popover scrolls in gesture-handler's `ScrollView` with no Sheet lock.
Not tried. A fix must show on a device that a TalkBack scroll unpins
the list, that the phone Sheet still rises on its last rows, and that
a later content-size or layout change doesn't pull a TalkBack-scrolled
list back. Read from the code, not reproduced.

Parked 2026-11-05 as degraded rather than broken: the list stays
scrollable, and only a content or layout change while it is open pulls
it back. Revisit with
[Android bottom sheets are not dialogs for TalkBack](#android-bottom-sheets-are-not-dialogs-for-talkback),
on a deliberate a11y pass, or on any report from real TalkBack use.

#### Unset affordance for optional story-settings keys

**Story settings has no unset affordance for optional keys.**
`updateStorySettings` ignores `undefined`-valued patch keys, so an
explicit `undefined` reads as "leave untouched" rather than "clear
this key". The three optional fields in
[`stories.settings`](./data-model.md#story-settings-shape) —
`embedding_swap_target`, `embedding_provider_id`, `effectiveDim` —
therefore have no clear path through the action. Nothing reads or
writes them today, so nothing regresses; but
[Slice 3.1b](./implementation/milestones/03-memory-floor/slices/01b-embedder-lifecycle.md)
clears `embedding_swap_target` atomically at its swap phase-2 commit
and will need an explicit affordance (a `null` sentinel, or a
dedicated clear action). The shape is already specced:
[`retrieval.md → Model swap UX`](./memory/retrieval.md#model-swap-ux)
writes that commit as
`UPDATE stories SET settings = jsonb_remove(settings, '$.embedding_swap_target')`.
Suggested shape is a `StorySettingsPatch` type distinct from
`Partial<StorySettings>`, widening those three keys to `T | null`
with `null` meaning clear and `undefined` still meaning leave
untouched — deliberately left to 3.1b, which owns the semantics and
is the only consumer. Nullable fields are unaffected — the filter
drops only `undefined`, so `null` still writes. Resolved for the
swap flow 2026-07-24 by dedicated raw json ops in
`lib/db/stories/settings-ops.ts` (`json_set`/`json_remove`, committed
atomically with vec0 ops); the swap flow never routes through
`updateStorySettings`, so the `StorySettingsPatch` widening remains
unneeded until some other writer needs a clear affordance through the
action layer. Surfaced by M3.11 Task 1 (2026-07-22), scoped to 3.1b
2026-07-22.

#### Same-tab section rank in Story Settings

**Story Settings section `id` has no uniqueness guard, and same-tab
siblings tie on `order`.** The shared settings session
(`components/settings/save-session-snapshot.ts`, `railOrdered`) sorts
sections by tab order, tie-breaking on `id.localeCompare`. `order` now derives
from the route's tab map (`storySettingsTabOrder`), so a tab
insertion can no longer desync it — but two sections sharing a tab
still tie, and the tie-break is alphabetical by internal slug,
unrelated to on-screen position, so the save bar lists same-tab
siblings in the wrong order with nothing looking broken. Separately,
`id` uniqueness is an unstated invariant, and the two helpers
disagree about duplicates in a way that hides the symptom:
`upsertSection` matches with `findIndex`, so a second registrant
overwrites the first's slot rather than both surviving, while
`removeSection` filters _every_ match, so one section unmounting
takes its twin's dirty state with it. The result presents as "the
save bar forgot my edits", not as a visible duplicate. **Partly
closed by M3.11 review:** `attach`'s cleanup is now identity-checked,
so a twin unmounting no longer detaches the survivor's callbacks, and
`SectionDirtyState` carries `tab` rather than a raw `order`. The
`__DEV__` collision guard also landed: `attach` throws on a duplicate
`id` (2026-07-23, 281c9a2a). Since Slice 7.4's review the core sorts
by a section's optional `rank` before its id, and App Settings' provider
cards pass their position; what remains is Story Settings' sections,
which pass none (Slice 7c.2 ranks its definition section). Surfaced by M3.11 Task 4 review (2026-07-22),
narrowed 2026-07-22 and 2026-08-18.

#### Why one role locator matched both Discard buttons behind an AlertDialog

**Open question: why did a role locator match both Discard buttons
behind an open `AlertDialog`?** It read as the background not being
`aria-hidden`, contrary to the usual Radix `hideOthers`
assumption: an E2E locator scoped only by role matched both the
save bar's Discard button and the unsaved-changes dialog's Discard
button while the dialog was open — confirmed by an actual run
(`e2e/locators/story-settings.ts`). Fixed in the spec by scoping
through the dialog, but the root cause (portal nesting?) was never
investigated, and any future locator or a11y assumption about
background-hiding on this stack is unsafe. Surfaced by M3.7b
implementation (2026-07-31). A browser probe on 2026-10-21 found that
Radix's `hideOthers` does mark the app root `aria-hidden` while a
dialog is open, sparing an `aria-live` node that existed before it
opened, so the claim doesn't hold for the dialogs probed; why this
locator matched both stays uninvestigated.

#### BC-style origin era rendering

**A BC-style origin renders every non-opening entry in the wrong
era.** `formatWorldTime` short-circuits at `worldTime === 0` and
renders the origin tuple directly, which is the only path that can
express a year below a tier's `startValue`. One second later the
normal path takes over, and `tupleToBaseUnits` cannot represent
`year < 1` for `earth-gregorian` (its loop `for (v = 1; v < -43;
v++)` never runs), so the era is silently lost. Observed with origin
`{year: -43, month: 3, day: 15}`: `worldTime 0` renders
`"March 15, 44 BC 0:0"` and `worldTime 1` renders
`"March 15, 1 AD 0:0"` — a hard discontinuity one second past the
origin. The zero short-circuit is not the bug, it is the mask; the
real fix is in `tupleToBaseUnits` / `baseUnitsToTuple`, which have no
representation for values below a tier's `startValue`. Nothing in v1
ships a BC origin, and Slice 3.8 deliberately left the guard intact
rather than widening its scope. Raised 2026-08-15 by the Slice 3.8
calendar fix.

#### text-transparent on Text on Android

**`text-transparent` was never proven to apply to `Text` on Android.**
The composer's lint overlay stacks an invisible copy of the whole draft
over the input to carry underlines, and it was the codebase's only user
of `text-transparent`. On Android that copy painted, showing as doubled
glyphs. The overlay now renders only when lints exist, which is never
on native (harper needs WebAssembly, Hermes has none), so nothing
depends on the class there today and the visible bug is gone — but the
cause was not diagnosed on-device, only routed around. Anything that
later wants invisible native text (a native linter restoring this
overlay, a measurement mirror, a fade-through) must verify on hardware
that the class resolves rather than assuming parity with RN-Web, which
handles it correctly. Raised 2026-08-17.

#### Peek quick-edits

Pencil edits on single text fields in the reader's peek drawer,
committing immediately as one-field sessions — the exception
[`save-sessions.md → Quick-edit exception — peek drawer`](./ui/patterns/save-sessions.md#quick-edit-exception--peek-drawer),
[`collapse.md → Reader / composer`](./ui/foundations/mobile/collapse.md#reader--composer-narrative--rail--narrative--rail-strip)
and
[`entity.md → Entity surfacing`](./ui/patterns/entity.md#entity-surfacing--three-levels-same-data)
all spec, and
[`layout.md → Pre-foundations naming`](./ui/foundations/mobile/layout.md#pre-foundations-naming)
assumes. M4 ships the peek read-mostly with `Set as lead` as its only
inline write, following
[`reader-composer.md → State-field composition`](./ui/screens/reader-composer/reader-composer.md#state-field-composition--same-as-world-panel-overview);
the five docs disagree and want reconciling when this is picked up.
Parked until peek editing proves wanted over the `Open in World panel →`
escalation. Filed at M4 promotion (2026-09-10).

#### A relaunch kills a primary whose main thread stalls

The desktop single-instance lock is Chromium's process singleton: a
second launch asks the running instance to take over and, when no
answer comes in time, treats it as hung, kills it and starts fresh.
Seen in the PR #513 review with the failed-boot error box open, which
blocks main: the relaunch waited, then SIGKILLed the first process and
showed its own error box, all within 30 seconds.

Harmless there, since that process had already failed. In normal use
it needs main blocked for that long, and main shows no other
synchronous dialog. The realistic case is a very long migration at boot
on a large database, where a user relaunching an app that looks stuck
would kill it mid-migration. Desktop runs every pending migration in one
transaction, as Android does, so that kill costs the migration's time on
the next boot rather than a database that can't open.

Parked 2026-09-13; a migration or other main-thread stall long enough
to near the timeout is the signal to revisit.

#### Accordion measured-height animation on native

On native, `AccordionContent` mounts and unmounts outright, and the
sections below slide via `LinearTransition` on each `AccordionItem`.
Expand is revealed by a clip on the item's animated frame. Collapse
has no animation of its own: the content disappears and the space
closes. During expand, the item's divider and a card item's bottom
border sit outside the growing clip, so they stay hidden until the
200 ms transition ends.

Reanimated's documented accordion pattern fixes all three: keep the
content mounted, measure its natural height with `onLayout`, and
animate the wrapper's `height` with `withTiming` under
`overflow: hidden`. Layout then re-runs every frame, so dividers,
card borders and the sections below follow the animation without
`LinearTransition`. There is also no `exiting` to leave a ghost when
a host swaps lists.

Costs to weigh when it lands:

- Collapsed content stays mounted through the collapse. Unmount it
  from the timing callback, or Plot and World keep every collapsed
  group's rows alive.
- Every frame of the animation re-runs layout across long groups
  (Plot thread tiers, World lists). Measure on a mid-range Android
  device before adopting.
- Web is untouched: radix already animates height through
  `--radix-accordion-content-height`.

Parked 2026-09-23; device use showing the collapse reading as abrupt,
or the expand-time divider / card-border gap proving noticeable, is
the signal to revisit.

#### A dirty links array on Save overwrites concurrent link writes

`useRowSaveSession`'s same-row refresh (`hooks/use-row-save-session.ts`)
merges a store patch per top-level field, so a dirty `involvements` /
`awareness` array keeps the user's whole array rather than grafting the
patch in; the natural-key builder in `lib/plot/happening-draft.ts` then
reads that stale array as the truth and deletes or reverts the rows a
concurrent write added. It also re-creates a row a concurrent write
deleted, since a draft row whose id left the baseline reads as new.

Unreachable. Every writer that can link an existing happening holds
the gate, which blocks the Plot pane while it runs — the periodic
classifier, which links a character's awareness to a happening it
lists, and chapter-close, which rewrites links on existing happenings
([awareness pin tuning](./memory/chapter-close.md#3d--awareness-pin-tuning),
[happenings consolidation](./memory/chapter-close.md#3e--happenings-consolidation))
— and no pass starts from Plot or World, while the Actions menu's
close will, and leaving a dirty pane asks first. The fix is a
three-way merge: record each links field's baseline when it goes
dirty, then apply the user's diff onto the latest rows — about 60–100
lines across the hook and the draft builder. World's pane Save carried such a merge for keywords and
relationships until the gated classifier removed it on the same
reasoning, so a change to either premise needs both.

Parked 2026-09-23. Revisit when a `no-gate` writer links an existing
happening, or when a gated run becomes startable while a Plot or World
pane is dirty. M5.2's chapter close, startable from the Actions menu
on either surface, is the first candidate. Raised 2026-09-22 by
Slice 4.3.

#### Entry index cost on large rich stories (Android)

`readEntryIndex` (`lib/entry-refs/read.ts`) builds a plain-text
preview for every entry in the branch, and the Plot screen re-runs it
whenever a run settles or the tail moves (`hooks/use-entry-index.ts`).
A rich entry whose first 200 characters are mostly markup gets a
second, wider read; its leading style and script blocks are skipped
by index, and about 600 characters past them are stripped.

Measured 2026-09-24 on the x86_64 emulator (dev build, Hermes) with
1000 rich entries of about 7000 characters, each opening with a style
block of about 2700: one index read takes about 500 ms, down from
2.9 s before the preamble skip. Reading 8000 characters per row from
SQLite is about 50 ms of that. Hermes runs the stripper at roughly
250 ns per character, and no single regex dominates, so the cost is
the characters scanned. A mid-range phone is likely slower than the
emulator on a desktop CPU; that was not measured.

Two ways down, neither built. Cache each entry's preview across
refetches, so only new or changed entries pay (the first open still
does); `story_entries` has no updated-at column, so the cache key has
to come from the content. Or yield between chunks of rows, so the
read never blocks frames for its whole length.

Parked 2026-09-24; revisit when testing on real devices shows the Plot
screen stalling on a large rich story, or when the entry index gains a
consumer outside Plot.

#### Retired and staged characters in World's derived lists

World's Overview ("Characters here", Members) and Connections' Held by
list retired and staged characters with no status treatment. Canon is
silent there:
[`data-model.md → Character-to-character relationships`](./data-model.md#character-to-character-relationships)
asks the UI to dim or badge retired participants in relationships only
(the Relationships editor now does), and
[`world.md`](./ui/screens/world/world.md) gives these lists no status
rule. Filtering, dimming or badging each one is a product call, and
staged has no rule anywhere. The status pill tones in
[`entity.md → Entity row indicators`](./ui/patterns/entity.md#entity-row-indicators--four-orthogonal-channels)
are the treatment to reuse if badging wins.

Parked 2026-09-27 from triage; the signal is a retired character read
as present, or a staged one read as established.

#### Sentence composition in World's copy

`overview.lastSeen` ("last seen {{span}} ago") and `connections.ago`
("{{span}} ago in-world") splice a separately pluralised span
(`overview.span.*`, or `overview.spanFallback`'s
"{{count}} × {{tier}}" for a custom-calendar tier) into a sentence
frame, which breaks agreement in languages whose case depends on the
frame (German's "vor drei Tagen"). `overview.within` is a bare joiner
("in") between two names. Per-tier whole-sentence keys fix the first
two, keeping a fallback sentence for custom tiers — the tiers are the
story calendar's, which `Intl.RelativeTimeFormat` can't express — and a
key taking both names fixes the joiner.
[`code-conventions.md → i18n discipline`](./code-conventions.md#i18n-discipline)
requires `t()` but says nothing against composing fragments; add that
rule when this lands. Only `locales/en` ships.

Parked 2026-09-27 from triage; the signal is the first non-English
locale.

#### Zod's built-in issue messages are English

The per-row `.avts` import schemas (`lib/avts`) route only their own
issue messages through `t()`; Zod's built-in ones ("Invalid input:
expected string, received number") reach the import dialog's issue list
in English. When a second locale ships, switch Zod's locale with the app
language in `lib/i18n` (`z.config(z.locales.<lang>())`) rather than
schema by schema. Only `locales/en` ships today.

#### Main's English error sentences inside translated copy

Electron main's embedder refusals (`electron/embedder/imports.ts:166,170`,
"… is inside the embedders folder; pick files from elsewhere" and "…
is not a regular file"; `electron/embedder/service.ts:410`, "… is
running an embedder call. Try again in a moment.") reach the user as the
`{error}` of translated copy (`settings:embedding.pickFailed`,
`settings:embedding.remove.failed`), not as technical detail, so a
translated sentence would carry an English explanation. Main can't
reach `locales/`; a code that the renderer maps to a key would fix it.
Only `locales/en` ships.

Parked 2026-12-14 from Slice 7.10's review; the signal is the first
non-English locale.

#### A blank draft title is stored as English

`lib/actions/wizard/session.ts:61` saves a draft with no title as the
literal `'Untitled story'`, and the story card renders `story.title`
as stored (`components/story/story-card.tsx:164`), so the title stays
English under any UI language, and it isn't muted as
[`story-list.md → Draft visual treatment`](./ui/screens/story-list/story-list.md#draft-visual-treatment)
describes. Storing an empty title and rendering a translated, muted
placeholder fixes both. Only `locales/en` ships.

Parked 2026-12-14 from Slice 7.10's review; the signal is the first
non-English locale.

#### Seeded names in English

Data the app seeds is English: the profile names `Narrative` and
`Agent tasks` (`lib/db/app-settings/app-settings-defaults.ts:19`,
`lib/actions/settings/providers.ts:131,137`), the default suggestion
categories (`lib/db/stories/default-suggestion-categories.ts`), the
wizard presets' names and taglines (`lib/wizard/presets.ts`) and the
built-in calendar's names (`lib/calendar/builtins/earth-gregorian.ts`).
Some show inside translated copy (`components/story-settings/models-panel.tsx:51`).
A story in another language shows its chips under these English category
labels too, until the user renames them.
Whether each is chrome (translated at render from a key) or content
(the user's to rename) is a product call; the calendar's tier names are
already treated as content (`components/wizard/step-calendar.tsx:35`).
Only `locales/en` ships.

Parked 2026-12-14 from Slice 7.10's review; the signal is the first
non-English locale, or users renaming the categories in every story they
write in another language.

#### The context window's source as a translated fragment

`common:contextWindowSource.*` is a translated fragment slotted into
sentences; a language with grammatical gender can't agree it with
"window". i18next's `context` option would let each sentence carry its
own wording. Only `locales/en` ships; a second locale is the signal.

Raised in Slice 4.6 (2026-10-08); the signal is the first non-English
locale.

#### Category-label lowercasing

The list panes' search placeholder and empty-list title lowercase
the category label in code, in the app language
(`components/entity/world-list-copy.ts`,
`components/plot/plot-list-copy.ts`), so a translation whose nouns
keep their capital (German) can't opt out. A formatter in the
string itself (`{{category, lowercase}}`) would hand the choice to
translators. i18next ships no `lowercase` formatter, though, and
lowercasing fixes capitals but not case — many languages inflect
the noun after "No" or "Search". The label is surface-owned per
[Milestone 4's C2](./implementation/milestones/04-world-plot-read-surfaces/milestone.md#c2--per-kind-list-modules)
(World's `Locations`, the Browse rail's `Places`), so the rail
inherits the same lowercasing; the likelier fix is the surface
passing finished copy strings, as the rail already does for its
empty subtext. Only `en` ships today.

Raised 2026-09-11 in Slice 4.5a's open questions and parked in its
planning (2026-10-07); the signal is a second UI language shipping.

#### A localized macOS `Edit` menu may lose AppKit's own items

`electron/app-menu.ts:52-53` gives the `editMenu` role a label from
main's string table. AppKit adds Start Dictation and Emoji & Symbols
to the menu it finds by title, and under a non-English title it may
not find it. Unchecked: there is no macOS machine here, and only
English ships. Filed from Slice 7.10 (2026-12-14). **Settled by** a
macOS check once a second UI language ships. **Revisit signal:** a second UI language shipping while a macOS build is in testing. Routed from triage 2026-12-20.

#### Reader rejection copy always offers a retry

`reader:rollbackFailed`, `reader:editFailed` and
`reader:regenerateFailed` (`locales/en/reader.json`) end "Please try
again." for every rejection code, and CTRL-Z's
`reader:actions.undoFailed` / `redoFailed` do the same for an
`integrity` refusal, which canon notes refuses again on each retry.
Only regenerate's dispatch result maps codes to copy
(`REGENERATE_REJECTION_COPY` in `app/reader-composer/[branchId].tsx`).
Every rejection a retry can't clear is latent, verified in the
2026-10-05 triage pass: `not-found` and `not-tail-entry` sit behind
affordance gating, and `delta-failed` from an integrity refusal needs a
broken log once the rollback preview's race with a user reversal was
closed. The reachable rejections (`in-flight-gated`, the regenerate
gates) are transient, and "try again" is right for them. Two traps for
whoever maps the codes: `delta-failed` means a transient apply failure
on scene and world-time saves but an integrity refusal on edit and
rollback, and `reversalRefused` in
`lib/actions/story-entries/operational.ts` flattens the refusal kind,
so the code carries no persistent/transient split yet. Canon's copy
rule for an integrity refusal at boot recovery is to promise no retry
([`generation-pipeline.md → Recovery-failure policy`](./generation-pipeline.md#recovery-failure-policy)).
Parked 2026-10-05; the signal to revisit is a persistent reader
rejection becoming reachable.

#### Overlay-scrollbar presses breaking the autoscroll pin

[`reader-composer.md → Autoscroll`](./ui/screens/reader-composer/reader-composer.md#autoscroll)
has a press on the reader's scrollbar disengage the stream's bottom
pin, and `isScrollbarPress` (`lib/reader-scroll/scroll-gestures.ts`)
finds one as a press on the scroller itself past its `clientWidth`. An
overlay scrollbar, macOS's default, takes no width, so a press on its
thumb reads as a content press and the next chunk re-pins the reader
under the drag. A wheel or trackpad scroll still disengages, and Linux
and Windows draw classic scrollbars. Telling the thumb apart needs its
hit area, and a guessed edge band would also catch content presses
beside it, which nothing here can test without a macOS desktop. Parked
2026-10-25 from a review of the triage pass; the signal to revisit is a
macOS desktop build in testing.

#### Markdown in a quoted provider message

The provider's message is quoted in a window failure's entry content,
which renders through `marked`, so markdown in it (`*x*`, a `#` line)
changes the quote. It is sanitized, so not a security issue, and
Details keeps it verbatim. Escaping can't live in the shared copy
helper, as the wizard's copy goes through plain `t()`. A real
provider's message that reads wrong in the entry is the signal.

#### Continuing a cut-off reply

A narrative reply the server cut off in its prose commits with a notice
offering a profile fix or a regenerate
([`entry-card.md → Cut-off notice`](./ui/patterns/entry-card.md#cut-off-notice)),
not a way to finish it. A Continue action would generate more text onto
the same entry: a new kind of turn, with piggyback and suggestions run
over the joined text, the fallback reading which reply, and its own
regenerate and undo rules. Parked 2026-10-26 by the cut-off replies
design; the signal is users regenerating cut-off replies to finish them,
or asking to continue one.

#### Space on an entry's media controls

Slice 5.3's slice review, 2026-11-03, left Space on a `<button>` or
`<summary>` in entry HTML to the control; `<video controls>` and
`<audio controls>`, which the entry sanitizer allows, may take Space
too and weren't probed. Revisit when an entry with media controls is
reported, or when the sanitizer's allowlist changes. Routed from
triage 2026-11-05.

#### A regenerate drops World edits made after its reply

A direct World edit carries no entry, so a regenerate sweeps every one
made after the reply it replaces
([`data-model.md → Survival anchor`](./data-model.md#survival-anchor);
`resolveSweep` in `lib/actions/story-entries/operational.ts`), and a
regenerate of the last reply opens no confirm
([`reader-composer.md → Regenerate confirmation`](./ui/screens/reader-composer/reader-composer.md#regenerate-confirmation)).
Fixing a character's description, or switching the lead, then
regenerating the reply to see it take effect silently undoes the change
and regenerates without it. A fix belongs to regenerate, for every
edit, not to any one field: sparing user edits made after the reply,
or confirming when the sweep holds any. **Revisit signal:** a user
losing an edit this way, or play testing showing edit-then-regenerate
as a habit. Raised 2026-11-17 by the per-branch lead's design
(developer decision).

#### Open suggestions leave a small phone no reader

At 360 x 640 dp and a system font scale of 1.3 the three open
suggestions and the composer leave the reader 30 dp high, with no
keyboard in play. One press on the heading folds them, and the strip
folds itself only while the composer has the soft keyboard
([`reader-composer.md → Next-turn suggestions`](./ui/screens/reader-composer/reader-composer.md#next-turn-suggestions)).
That fold's rule is the room, so it could name a least height for the
reader too. Then the strip would start folded on such a phone, and
opening it would be the user's own choice. **Revisit signal:** a report
of a reader too small to read in, or a tester on such a phone.

#### A native tablet Select's list is as narrow as its trigger

A dropdown `Select` on a native tablet holds its list to the trigger's
width, so a longer option wraps. Web sizes the list to its rows
([`forms.md → Select primitive`](./ui/patterns/forms.md#select-primitive)).
**Revisit signal:** a tablet dropdown whose options wrap under its
trigger. Routed from triage 2026-12-29.

#### A fork made as the hub refreshes can stay unlisted

The Diagnostics Hub re-reads its story's branches when it is shown
again. A branch picked while that read is out drops it
(`pickBranchSelection`, `lib/stores/ui/diagnostics-hub-selection.ts`),
so a fork made since the last read is missing from the picker until the
next one. **Settled by** the pick starting the dropped refresh again.
Steps: fork a branch, return to the hub and pick another branch before
the list has updated. Read, not run. **Revisit signal:** a fork missing
from the hub's picker. Routed from triage 2026-12-29.

#### The Delta log filter's placeholder is cut at large font scale

At a system font scale of 1.8 the filter field's placeholder loses its
top on Android. Seen once, in passing, on the emulator: Diagnostics Hub,
Delta log tab. **Revisit signal:** seen again, or a pass over large
text. Routed from triage 2026-12-29.

### Code structure (parked)

#### The E2E embedder cache can rebuild under a parallel run

`ensureEmbedderModel` (`e2e/harness/embedder.ts`) deletes and rebuilds
`~/.cache/aventuras-e2e/embedders/<model>` when its marker is missing or
names another revision, and every spec that needs the model calls it. Two
suites starting together on a cold cache, as two worktrees can, rebuild
it under each other, and one can copy a half-written model into its run.
Branches with different catalog revisions would do it on every spec, but
the revision has never changed. Candidates: a directory per revision,
downloaded into a temp directory and renamed into place, or a lock around
the rebuild. **Revisit signal:** a catalog revision bump, or a flake
traced to the cache. Routed from triage 2026-11-07.

#### A signal sent to `scripts/e2e.ts` alone orphans the suite

The wrapper registers no signal handler, so a SIGTERM sent only to its
process (node, `tsx` or `pnpm`) leaves Playwright running the rest of the
suite unparented. GNU `timeout` signals the whole process group, which
reaches Playwright through all three relays (probed). Sketch: spawn
Playwright detached and relay SIGTERM, SIGHUP and SIGINT to its group.
**Revisit signal:** an orphaned run seen colliding with a later one.
Routed from triage 2026-11-07.

#### The Storybook project aborts on many-core machines

On a 24-core box (Slice 7.11's Task 6 debugging, 2026-12-16), with
`VITEST_PW_DEBUG=1` and `DEBUG=vitest:browser:pool`, Chromium refuses
a burst of requests with `net::ERR_INSUFFICIENT_RESOURCES`: module
scripts and the tester iframes' own navigations, across several
sessions within about 300 ms. A failed iframe navigation lands on a
cross-origin error page, so the orchestrator throws `Cannot connect to
the iframe … Received URL: unknown due to CORS`
(`node_modules/@vitest/browser/dist/client/__vitest_browser__/orchestrator-DM4mHHP0.js:170`),
which ends the run, and queued files never run. Reproduced on main
`d9486b402` (3 of 4 full runs failed, with 35, 95 and 121 refused
requests) and on the branch without its new stories (1 of 4). Failures
track fast runs (died 70-127 s in; passing runs took 144-217 s).
vitest opens `min(12, cpus - 1)` tester sessions
(`node_modules/vitest/dist/chunks/cli-api.Cjt90eJu.js:2392`): 12 here,
3 on CI's 4-vCPU runner, which was green then. `maxWorkers: 6`, Chromium's
`--disable-features=MojoIpcz` and `taskset -c 0-5` did not fix it (two
full runs still aborted). Unknown: which Chromium limit is hit, the
per-process 2700 outstanding-requests cap or a failed response-buffer
allocation. [The lesson on zero-failed-test files](./implementation/lessons-learned/storybook-load-flake-zero-failed-tests.md)
names a different cause, and this evidence does not settle the
mechanism. Pre-existing. Found at Slice 7.11's implementation
(2026-12-16). **Settled by** a fix to the session count or a retry for
the refused burst, and the lesson revisited against it. Measured in the 2026-12-20 triage pass on a quiet 24-core
machine: 8 of 11 whole-project runs aborted, at the default session
count (1 of 3), `--maxWorkers=4` (5 of 5) and `--maxWorkers=3` (2 of
3), so a session cap is not the fix; six chunks of about 33 files all
ran. The workaround is in
[the zero-failed-test lesson](./implementation/lessons-learned/storybook-load-flake-zero-failed-tests.md).
**Revisit signal:** a Vitest or Chromium release, or CI on a runner
with more cores showing the abort. Routed from triage 2026-12-20.

#### A serial run of the story files is not dependable

Under `--fileParallelism=false` every story file shares one page, and
some app-level DOM state survives the file that set it. Nothing runs
the suite serially, but "run the browser project sequentially" is
then not available as a debugging move, which is the move a
browser-project regression calls for. `Diagnostics On` in
`app-actions-menu-pure.stories.tsx` failed 2 of 2 (2026-08-24, a
leftover `data-density` on `<body>`); of three full serial runs a day
later (`edce17b8`, 96 files) one failed, in `Trigger Opens Overlay`
(`preset-browser.stories.tsx`), a story that has also failed once each
in two parallel runs (2026-10-07 and 2026-10-25) and passes alone.
`Diagnostics On` passed all three. No cause is confirmed: an overlay that
doesn't open points to leftover pointer-events or portal state, not to
`data-density`, which every file sets for itself in
`.storybook/preview.tsx`.
Since 2026-12-20 a nested `ThemeProvider` and `DensityProvider` hand
`data-theme`, `.dark` and `data-density` back on unmount, so a serial
run may behave differently now; none was tried since. **Settled by** a
serial run that names the state left behind. **Revisit signal:** a
browser-project regression that a parallel run cannot localise. Routed
from triage 2026-12-29.

#### The teardown spec's rejected-close hang has no cause yet

`teardown.spec.ts`'s "a rejected close still ends the app before its
userData goes" timed out at its 120 s twice on E2E shard 3/3 (run
`42462233487`, 2026-11-08, and run `42665576759`, 2026-11-09), the
worker's teardown then overrunning Playwright's 90 s; each retry passed
in about 4 s. It has not recurred in the 27 CI runs since. The
2026-11-14 triage pass bounded the two waits on that path that had no
limit (`closeApp`'s `main.exit` evaluate, which ran ahead of the kill
fallback, and the app window's load wait), which fit the overrun
without showing the cause. CI now keeps each failed attempt's
`test-results/`, its error context among them, but no trace:
Playwright's `use.trace` covers its own browser context, not an app
from `_electron.launch`, so tracing one means starting
`app.context().tracing` in the harness. **Revisit signal:** a third
hang. Routed from triage 2026-11-14.

#### Undo in the reader's undo/redo spec sometimes reverses nothing

`reader-undo-redo.spec.ts`'s "undo reverses the committed turn; redo
re-applies it" failed its first attempt three times on E2E shard 2/3
(run `42531873796` on main, 2026-11-08; `42799606042`, 2026-11-10;
`43561357510`, 2026-11-14): after the Undo row's click the reply count
stayed 1 for the 15 s poll, and each retry passed. A flaky attempt
fails no shard, so it showed only as "1 flaky". It didn't reproduce in
20 runs on the dev project and 10 on the packaged one (2026-11-14).
Unread: whether the undo was refused (its toast would say
`blockedWhileGenerating` or `nothingToUndo`) or the click missed the
row. **Revisit signal:** a fourth failure, now with its uploaded error
context. Raised in the 2026-11-14 triage pass, unverified.

#### The close's placement plan re-implements the place rules

The close places a row through `updateEntity`, not `placeLocation`, so
`close-agent/placement.ts`'s `planPlacement` re-implements
`placeLocationHandler`'s rule order (`state-patch-actions.ts`) and
copies its `branchPlaces` query, which `lib/pipeline` may not import
(only `@/lib/actions/types`). The two can drift. The refusal strings the
entry first named are already tied: each is a `CloseReasonKey`, so a
rename fails `tsc`. **Revisit signal:** a change to
`placeLocationHandler`'s rules; a parity test over both is the cheap
tie then. Raised in 5.8's task and slice reviews; routed from triage
2026-11-14.

#### Gated row fields are written out per surface

World's `components/world/detail/fields.tsx`, Plot's inline Controllers
and `ChapterCard` each wire a `Controller`, a `FormRow` and an input with
the run gate. World's and the card's text and list fields nearly match
(their gate shapes, row caps and hints differ); Plot's are mostly
selects, autocompletes and icon pickers, without that error display. No
remaining M5 slice adds a gated row field. **Revisit signal:** a fourth
surface with gated row fields. Routed from triage 2026-11-07.

#### An E2E spec reads the database file while the app writes it

`home.spec.ts` reads through `FixtureDb`, a second, read-only handle on
the running app's database, where `queryApp` would use the app's own
connection. A second handle meets the app's writer lock as `database is
locked` (busy timeout 0), so a read landing during a write can fail.
Inferred from the code; never seen. **Revisit signal:** a `database is
locked` failure in that spec. Raised in the 2026-11-07 triage pass,
unverified.

#### Test factories repeat per file

The `run()` and `entry()` factories repeat across `hooks` tests: the
terminal stub appears in 28 files, and more than 12 define their own
`entry`. Each needs a new home and a sweep of files on main. Raised
2026-11-02 by Slice 5.1's closing review. Counted 2026-11-04:
`terminal: Promise.resolve()` sits in 29 files, 5 of them in `hooks/`;
33 files define an `entry` factory. Counted again 2026-12-30: the
terminal stub is in 45 test files, 5 of them in `hooks/`.
`lib/db/__tests__/test-db.ts` is the precedent for a shared test helper.
Parked 2026-11-04; the signal is a slice that already touches most of
those sites.

The same family, routed from triage 2026-11-26: **Older test seeds skip the row types.** Some suites build seed rows
as untyped literals held together by `as const`, such as
`setup()` in `lib/actions/relationships/register.test.ts:35-44`.
Drizzle's `.values()` drops a key that isn't a column without an
error, so a misspelled column there quietly keeps its default, and a
fixture meant to differ doesn't. Typing the builder
(`NewEntity` and the like) makes the typo a compile error. Slice
6.10 typed its own `branch scope` builders; the older seeds are out
of its scope. Found by Slice 6.10's slice review (2026-11-24). Counted on
routing with the compiler API over 235 test files: 66 untyped seed sites
in 35 files reach `.values()` through a shape that escapes the check
(a `.map` to literals, or an untyped builder); none carries a non-column
key today, and a misspelled required column still fails, so only an
optional or defaulted one can slip. Same signal as above.

#### A fresh dev slot could install its embedder itself

Every seeded story (`pnpm db:seed`, `db:seed:long`, `db:seed:dataset`)
declares the local embedder `Xenova/all-MiniLM-L6-v2`, and nothing puts
the model into a slot's `userData/embedders/`, so a fresh slot fails
its first turn until it is installed from Settings or copied by hand
([`dev-environment.md → Slot-aware commands`](./dev-environment.md#slot-aware-commands)).
Candidate: seeding a slot, with no explicit path, copies the default
catalog model from `~/.cache/aventuras-e2e/embedders` when an E2E run
has filled it, or the worktree setup does. **Revisit signal:** the hand
step costing a worker a run. Routed from triage 2026-11-07.

#### Unit test fixtures repeat with no shared home

A `StoreChapter` factory is written out in nine files (seven tests and
two stories), the phase tests' `drain` generator loop in seven named
helpers and about 21 inline loops, and a `RunState` for `startRun` by
hand in 37 files (33 tests and four stories), so a shape change edits
every copy. `lib/pipeline/definitions/__tests__/phase-db.ts` could hold
`drain`; the two factories need a home stories can import too, which no
`__tests__` file is today. **Revisit signal:** the next `RunState` or
`StoreChapter` change that edits the copies, when consolidating costs
what the edit does. Routed from triage 2026-11-07. The 2026-11-14 pass
gave the close's test helpers one home each and found more not yet
counted here, unverified: `runDeltas` in about seven test files,
`idsWithTurns` and `START_CONFIG` in five or six, `seedCharacter` in
four, and several `apply` variants. Recounted 2026-11-22: a `RunState`
by hand in 45 test, story and fixture files, and a `StoreChapter`
literal in 13; the chapter overlay host's three suites share
`components/chapters/__tests__/overlay-host-fixture.tsx`.

The same family, routed from triage 2026-11-26: **The `branch scope` blocks repeat their helpers.** The chapters,
entry-assets, era-flips and translations register suites each define
near-identical `forked`, `<table>On`, `undoPayloadsOf` and `onFork`
helpers and the same payload-case shape; lore, threads and
happenings share a second pattern (`twoBranches`, `deltasOf`,
`TARGET_MISMATCH`). A shared test module beside
`lib/db/__tests__/two-branch.ts` could hold them, at the cost of
table-generic typing the per-suite readers don't need. Slice 6.10's
simplifier left them, since the move needs a new home. Found by
Slice 6.10's slice review (2026-11-24). Recounted on
routing: `twoBranches` sits in nine files, the one-line `deltasOf` in
seven identical copies (eleven more helpers share the name with other
signatures), `onFork` in eight of ten, and `TARGET_MISMATCH` in three.
Only `onFork`, `undoPayloadsOf`, `deltasOf` and `TARGET_MISMATCH` are
table-agnostic; a `lib/actions/delta/__tests__/branch-scope.ts` beside
`reverse-rows.ts` fits them better than `two-branch.ts`. Same signal.

Storybook plays repeat theirs as well: a `WAIT` timing constant in 48 story files and an `isDisabled` helper in eight (counted 2026-12-20, when the triage pass gave the onboarding steps' shared pieces one home and left these as repo-wide).

#### A create's payload admits the lead flag

`createEntity`'s
payload is `{ entry: NewEntity }`
(`lib/actions/entities/register.ts:93`), and since `entities.is_lead`
exists, `NewEntity` admits `isLead: 1`, which the handler refuses
only at runtime (`:227`, "a create never sets isLead"). The designed
shape is `NewEntity & { isLead?: 0 }`
([`code-conventions.md → Type design`](./code-conventions.md#type-design),
Known shape). Tightened in a scratch typecheck, it breaks 39 files:
two in production, `lib/world/entity-actions.ts` and
`lib/pipeline/definitions/per-turn-creates.ts`, and 37 test files and
fixtures that build create entries as `NewEntity`. An exported alias
such as `EntityCreate` for the fixtures is the likely route. The
payload line is older code. Found by Slice 6.8's slice review
(2026-11-25). Measured on
routing: with `EntityCreate = Omit<NewEntity, 'isLead'> & { isLead?: 0 }`,
39 files break, 36 still after retyping the three shared fixtures
(`two-branch.ts`, `fork-harness.ts`, `chapter-delete-fixture.ts`): two
production files and 34 tests, mostly per-file `NewEntity` builders under
`lib/actions/delta/` and the register and state-patch suites. The
runtime refusal is tested, and the state-patch path now types its
columns, so the gap is a compile-time one on the create path alone.
**Revisit signal:** a second create path that could set the flag, or a
sweep that retypes those builders anyway (see
[Unit test fixtures repeat with no shared home](#unit-test-fixtures-repeat-with-no-shared-home)).
Routed from triage 2026-11-26.

#### The mock LLM's token count has no run guard

`scripts/mock-llm/respond/wire.ts:49-53` keeps its own `countO200k`,
though its comment says it mirrors `countTokens`. On a fixture with a
run over 512 code points the two differ by a few tokens per cut, and the
mock pays the quadratic cost. No `e2e/` or mock fixture repeats 100
times or more, so nothing hits this today. Now that `lib/tokens` is a
leaf the mock could import `countTokens`, as
`scripts/mock-llm/control.ts` already value-imports `@/lib`, though
long-run counts would change and that wants an E2E run. Raised
2026-11-01 by Slice 5.1's review. Checked 2026-11-04: no fixture in
`e2e/`, `scripts/mock-llm` or `scripts/seed` holds a run over 512 code
points, and `scripts/seed/long-branch.ts` already imports `countTokens`.
Parked 2026-11-04; the signal is a fixture with such a run.

#### Typed PipelineInputMap via declaration merging

**A typed `PipelineInputMap` via declaration merging is the shape to
reach for once a second pipeline needs caller inputs.**
`suggestion-refresh` is the first pipeline kind to give a phase
a caller-supplied parameter (`refreshGuidance`), and
it rides the base `PhaseContext.inputs?: unknown`
(`lib/pipeline/types.ts`) narrowed by its own type guard
(`readRefreshInput` in `lib/pipeline/definitions/suggestion-refresh.ts`)
rather than a typed per-kind context. That's the right amount of
machinery for one consumer. `lib/actions/action-map.ts`'s
`PipelineActionMap` already establishes the declaration-merging idiom
this repo uses for the analogous per-domain-additive problem; a
`PipelineInputMap` keyed by pipeline kind is the natural generic seam
once a second pipeline kind needs its own caller inputs. Not needed
yet — recorded so the next consumer doesn't have to rediscover the
idiom. Surfaced by M3.7a Task 7 (2026-07-25).

#### Null-flattening asymmetry in the entity register

**`lib/actions/entities/register.ts` carries the same null-flattening
shape that produced this slice's undo defect, but lands on the safe
side of it.** Task 7 fixed a real bug in
`lib/actions/story-entries/register.ts`: a field-wise undo partial
can't express "this column was NULL," so reversing onto a NULL
`metadata` produced an unparseable blob. `entities/register.ts` has
the analogous shape for entity `state`, but its flattened default is
a schema-valid empty object rather than an invalid one, so undo there
restores an empty-but-parseable `state` rather than breaking the next
read — and a NULL `state` row is only reachable via legacy import or
a manual DB edit, not any path this slice touches. Deliberately left
alone; recorded so the asymmetry with `story_entries.metadata` is a
known, chosen difference rather than an oversight the next reader
"fixes" into inconsistency. Surfaced by M3.7a Task 7 (2026-07-25).

#### Duplicated desktop-Popover / phone-Sheet tier wrap

**The desktop-Popover / phone-Sheet tier wrap is written twice.**
`components/wizard/ai-assist.tsx` and
`components/ui/searchable-overlay-list.tsx` each carry the same
phone branch — a single `View` wrapping the trigger plus a
`Sheet`, with its own copy of the reasoning for why the wrap
exists (the `@rn-primitives/dialog` Root renders a real portaled
sibling while closed, so a Fragment leaks two layout children into
the consumer's row). Only the phone half is a genuine duplicate:
the desktop halves legitimately differ, because
`SearchableOverlayList` drives raw `PopoverPrimitive` for a
controlled-open bridge and trigger-width matching that the shared
`Popover` wrapper does not support, so unifying that half would
either bloat the wrapper or strip its escape hatches. The drift
cost is already demonstrated rather than hypothetical: the preset
browser's first commit diverged from the assist component's
already-correct trigger-labelling pattern and needed a follow-up
fix to re-derive it — it has since been rebuilt on
`SearchableOverlayList` and no longer carries a copy, which is why
this counts two rather than three. Extract a small shared
phone-wrap helper when a third caller appears, or the next time
both need the same change in lockstep — not before. Surfaced by
the Slice 3.6a Task 8 review (2026-08-10).

#### A nested theme provider mounted with its parent loses to it on web

A nested `ThemeProvider` mounted in the same commit as the root never
shows its theme on web: children's layout effects run first, so the
root writes `data-theme` last, and a root theme change while a nested
provider is mounted overwrites it the same way (`DensityProvider`
behaves the same by effect order, not probed). Only Storybook nests
one on web today: the dev entry-card document mounts no providers
inline on web since the 2026-12-20 triage pass, and the reader and
model-card documents nest only inside a WebView. That pass made a
nested provider hand `<html>` and `<body>` back, on unmount, to the
nearest provider above it that is still mounted. **Revisit signal:** a web screen that nests a theme or
density provider. Raised and routed by the 2026-12-20 triage pass.

#### Two small duplications Slice 7.14 left wait for a third caller

The guarded-provider expression in `createStoryWithBranch` and
`resetStorySettings` (`lib/actions/stories/`), about three lines; and
the four `*ProviderRemovedError` classes, which a shared base would let
`components/embedder/engine-failure-copy.ts` test once. Slice 7.14's
review simplifier left both for want of a shared home; the third
duplication it named, the story-slot string parsers, got one in the
2026-12-20 triage pass. **Revisit signal:** a third caller of either.
Routed from triage 2026-12-20.

#### Thread and happening update handlers record unchanged columns

**Thread and happening update handlers record every column named in
the patch, unlike the entity and lore handlers, which drop unchanged
ones.** Safe today because `threadPatch` and `happeningPatch`
pre-filter before the handler ever sees an unchanged column, but a
future writer that skips that pre-filter would make History list a
field that didn't change and feed the extra keys into user
precedence. A writer sending thread or happening patches not
pre-filtered against the row — a classifier status write, say — is
the signal to revisit. Surfaced by 4.2b planning (2026-09-28).

#### No lint rule catches a dropped `await`

`eslint.config.js` has no type-aware promise rules (`no-floating-promises`,
`return-await`), so a missing `await` passes lint repo-wide. Task 9's
review proved it on the export path, and a story now pins that one. Found
in Slice 4.6 review (2026-10-08).

Measured in the 2026-10-09 triage pass, with `projectService` and
`no-floating-promises` plus `no-misused-promises` over `lib`, `hooks`,
`components` and `app`. Full lint went from 21.7 s to 39.1 s, and a
single file from 0.76 s to 3.4 s, the per-commit cost in pre-commit.
Of 2,076 floating-promise hits, all but 5 were in stories and tests,
where Storybook's instrumented `expect` returns a thenable; the 5 in
production code were false positives or dev-only. The 9
`no-misused-promises` hits (the collision dialog's submit, the provider
setup form's custom-model add, and dev routes) were reviewed by hand:
each handler catches its own failure, so none can reject unhandled.
Declined by the developer on that cost for no real hit; `return-await`
was not probed. The signal to revisit is a shipped bug from a dropped
`await`.

#### Lint fences match syntax, not bindings

The store-mutator and `db` fences in `eslint.config.js` match what a
file writes, so a route around them still lints clean. The 2026-11-26
triage pass closed the aliased import and the copy into a variable
(`generationStore`, `db`, `expoDb`) and added a selector for a scoped read
handed `getLoadedBranch()` directly. Still open, as the worker that added
them reported (not re-probed): passing `generationStore` as an argument or
an object property, `export { generationStore as g }`, assigning it to a
variable declared earlier, copying `db` or `expoDb` into a variable, and,
for the scoped read, the loaded branch held in a variable first, `new`,
an optional call or a JSX prop. Closing them needs a rule that resolves
bindings through ESLint's scope manager, which needs no type information,
unlike the promise rules above. Parked 2026-11-26; the signal is a shipped
bug from a route around a fence.

#### A cached-rank merge in place of the count guard

`countTokens` cuts long runs because `js-tiktoken`'s merge is quadratic in
one regex word. Patching the merge to cache ranks would fix the cost at
its source. A scratch rewrite in Slice 5.1's closing review matched the
real token arrays on 1,500 fuzz cases, under Node: `x` × 4,000 took 14 ms
against 453 ms through the guard, emoji × 16,000 took 1.8 s against 8.5 s,
40,000 characters of unspaced Japanese or Chinese ran 3 to 4 times faster,
and the guard's drift went away. It stays superlinear, so a coarse cap
would remain, and the change would have to go into all three dist bundles
of `patches/js-tiktoken.patch`. The guard is a developer decision and it
works, so this waits. Parked 2026-11-02; the signal is a count that shows
as a stall on a phone, or a place where the guard's drift matters. An
x86_64 emulator's debug build already takes about 2 s on 40,000 characters
of Japanese, so the phone measure in `followups.md` is what decides this.

#### A setup factory for the periodic classifier spec

The periodic classifier specs (`e2e/tests/periodic-classifier.spec.ts`,
`-gated` and `-failures`) repeat one describe setup in each of their
twelve `beforeAll` blocks: seed, embedder, mock, endpoint, launch and
cadence. The overflow describe's `beforeAll` differs from the cut-off
one's by two lines. A factory would be a change to all three files,
and no defect sits behind the repetition.

A spec failure that had to be fixed in several of those blocks is the
signal to revisit.
