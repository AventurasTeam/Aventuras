# Milestone 7 canon batch

Lands the twenty-six rulings Milestone 7's promotion made
([Milestone 7 → Open questions](../implementation/milestones/07-providers-app-settings-onboarding/milestone.md#open-questions),
"Canon batch") in canon, with Milestone 7c's R1
([Milestone 7c → Open questions](../implementation/milestones/07c-story-settings-memory-engine/milestone.md#open-questions)),
which extends R4 and edits the same three foundation docs.

The batch runs as six clusters, grouped by the docs they edit, one
commit each. Each ruling's contract text (C1 to C10) is checked against
canon and `lib/` before it lands, since the milestone marks much of it
unaudited.

| Order | Cluster                             | Rulings                                    |
| ----- | ----------------------------------- | ------------------------------------------ |
| 1     | C — save scope                      | R4, Milestone 7c's R1                      |
| 2     | A — wire layer and providers        | R1, R7, R16, R18, R19; R9 and R10's parked |
| 3     | B — model settings and the pipeline | R2, R3, R8, R26                            |
| 4     | D — a run's settings and leaving    | R5                                         |
| 5     | E — App Settings screen             | R9 to R13, R15, R17, R20 to R25            |
| 6     | F — onboarding                      | R6, R8's seeding, R11, R14, R22            |

## Cluster C — save scope

### Design

**Settings surfaces save per tab.** Story Settings and App Settings
stop treating the whole surface as one session. One tab can be dirty at
a time, and a save commits the shown tab's fields only, so a save never
writes a field on a tab the user isn't looking at, and the phone needs
no bar on the tab list.

- **Every tab change while dirty raises the navigate-away guard:** a
  rail press, the phone's back to the tab list, a breadcrumb's settings
  segment, a status-pill jump, and a link that arrives while the screen
  is open (a reader fix link to `tab=profiles`, say). The guard is the
  standard Save, Discard or Cancel; the change runs once the session is
  clean.
- **A tab is a form tab or an instant tab.** A form tab rides the
  session. An instant tab's controls write at once and it never shows a
  bar.
- **A form tab may hold write-at-once controls.** They write at once
  and never count toward the bar: on Providers and Profiles, adding,
  deleting behind a confirm, favourites, custom model ids, the window
  and Matryoshka popovers, refresh, `Test`, `Set as default` and reset;
  Memory's embedder card; Story Settings' Embedder block, which canon
  already places outside the session.
- **A section reads stored values for what another tab owns.** With
  one tab dirty that is what the other tabs' drafts hold anyway.

**App Settings' tabs.** Form tabs: Providers, Profiles, Memory,
Composer. Instant tabs: Embedding models, Appearance, Language, Data,
About, Diagnostics. Memory and Composer as form tabs is Milestone 7c's
C4 and R6; canon states the v1 end state, not Milestone 7's interim
one, where those two are instant until Slice 7c.9. Two App
Settings-specific rules from Milestone 7's C3:

- **A draft that names a provider or profile no longer stored is
  invalid**, so a save can't write the reference back. Deleting a
  provider discards its card's draft.
- **A card's refresh waits for a save** while its key, endpoint or
  custom headers are dirty: refresh fetches with stored values, `Test`
  with the typed ones.

**Phone.** The bar sits on the tab's own pane, at its bottom edge, and
the collapse to the tab list is guarded, as World's and Plot's per-row
sessions already are. The bar's keyboard rules are unchanged. A reflow
into the phone tier while a tab is dirty (a Fold folded, a window
narrowed) shows that tab's pane, not the list, so a dirty tab never
sits behind the list with no bar.

**Story Settings' Save session paragraph** also loses "under one
`action_id`": `save-sessions.md` already says settings saves are direct
writes with no delta.

**Out of this cluster.** The rails' contents (R12 and Milestone 7c's
rail change) land in cluster E, so App Settings' Mobile expression
keeps its stale tab list until then. Story Settings' Retrieval budgets
text reads other tabs' drafts; under per-tab saves those equal the
stored values, so it is redundant, not wrong, and 7c.8's PR rewrites it
as Milestone 7c's R1 says. The lead writing at once is Milestone 7c's
R2, not in this batch.

### Adversarial notes

- **Load-bearing:** every tab-change path goes through the guard. A
  path that bypasses it leaves two tabs dirty. The canon text names the
  paths and says "every tab change", so a new path inherits the rule.
- **The definitional-change modal** stacks one bullet per dirty flagged
  field. Every flagged field left after the Pack tab's removal is on
  Generation, so the stacking still holds.
- **Generation's draft-`mode` reads** (the composer gates,
  `Reset to mode defaults`) are same-tab reads.
- **Inbound references** to the two foundation sections were read; none
  but those edited here describe a surface-wide session. No heading
  renames.

### Integration plan

**Canonical files:**

- `docs/ui/patterns/save-sessions.md`
  - Session semantics: the "Tab switching is within session" bullet
    becomes the per-tab rule, the form and instant tab kinds, and the
    write-at-once controls.
  - Save bar → Visual → Positioning: the phone clause about a
    surface-wide session's bar goes; every session's bar sits on its
    own pane and the collapse is guarded.
  - Where applied: Story Settings and App Settings read "one session
    per tab".
- `docs/ui/foundations/mobile/collapse.md` → Two-pane navigation
  surfaces: the guard bullet covers Settings as World and Plot; a
  bullet for the dirty reflow.
- `docs/ui/foundations/mobile/touch.md` → Save bar on phone: the first
  bullet's surface-wide clause goes.
- `docs/ui/screens/story-settings/story-settings.md`
  - Save session: the boundary is the shown tab; one write, no
    `action_id`.
  - Mobile expression: the lifted save-bar bullet becomes the per-tab
    bar with a guarded collapse.
- `docs/ui/screens/app-settings/app-settings.md` → Save session: per
  tab, the form and instant tab lists, the stale-reference and refresh
  rules.

**Wireframes:**

- `story-settings.html`: the phone list state hides the pane, bar
  included; the lift comment goes.
- `app-settings.html`: the same, and the `dirty` toggle shows the bar
  on form tabs only.

**Renames:** none. **Patterns adopted on a new surface:** none.
**Followups resolved:** none whole; the Milestone 7 canon-batch item
stays until the last cluster lands. **Followups introduced:** none.
**Intentional repeated prose:** the App Settings form and instant tab
lists appear only in `app-settings.md`; the pattern doc names the kinds
without listing tabs.

**Drift-pass additions (applied):** the World and Plot wireframes lose
the same phone list-state lift; `touch.md`'s section intro no longer
argues for it; Story Settings says every tab is a form tab; the lore
cap rides Memory's session; the guard's "Selection change" category
names a settings tab switch; both wireframes mark one tab dirty, not
the surface; `calendars.md` stops saying the bar hides under the
keyboard; both followups entries say what has landed. The two Save
session paragraphs were trimmed to what differs from the pattern.

## Cluster A — wire layer and providers

### Cluster A design

**Providers (R1, R16).** Seven types on the AI SDK's v7 line, ported
from the v1 app's provider code, one package per type and
`@ai-sdk/openai-compatible` for NanoGPT, NIM and OpenAI-compatible.
Per-type behaviour: `<think>` extraction on NIM and OpenAI-compatible,
OpenRouter's attribution headers, Google's safety settings at
`BLOCK_NONE`, OpenAI's Responses API with `store: false`. A provider's
`customHeaders` go on every call over the app's fixed headers. Not
ported: the zero-usage response patch and the always-on JSON repair in
the model chain. `tech-stack.md` item 5 is rewritten whole, since it
also still called providers per-story settings; its structured-output
line moves to R2's terms (prompt by default, native on request), with
R2's full treatment left to cluster B. The parked v7 entry goes: the
work is scheduled (Slice 7.1, which also re-checks the raw-usage
shape the entry warned about).

**Desktop CORS (R7).** Provider calls run in the renderer; Electron
main's one `onHeadersReceived` listener replaces every response's CORS
headers with one set. Lands in `tech-stack.md`'s Desktop bullet, the
only place canon describes the desktop transport. Slice 7.2's first
task proves it; a failed proof reopens the milestone and rewrites this.

**Detection (R16, R18).** A per-type source table. The generic
OpenAI-compatible read keeps `max_model_len` then `meta.n_ctx` and
keeps refusing `context_length`, which local servers use for the
trained maximum; only the OpenRouter and NanoGPT fetchers read it,
where hosted catalogs mean the served limit. Fetchers are chosen by
provider type, so a local server never meets those reads. The cache
holds detected values only, keeping four keys across a same-endpoint
refresh that publishes none (`contextWindow`, `toolCalling`,
`embedding`, `embeddingDim`).

**Storage (R16, R18, R19).** `customHeaders` joins the provider shape:
names non-empty and unique ignoring case, saved whole. The
`taggedBlockReliable` override goes. The cached
`maxInputTokens` goes too: in code the cache schema is its only home
today, with no writer; once C2 adds the override map and C1 makes the
cache detected-only it is dead, so canon keeps only
`capabilityOverrides[modelId].maxInputTokens`.

**Redaction (C2, for R16 and R5).** The secret set only grows during
an app session, so a run on its snapshot keeps a replaced key hidden;
every call handed a provider value registers it first. A custom
header's value is hidden by the header's name, and joins the
value-matching set only at 20 characters or more. Google's catalog
fetch and `Test` put the key in the URL; its generation calls send
`x-goog-api-key` (checked against the SDK's docs). R5's part lands
here so the section changes once.

### Cluster A adversarial notes

- **`context_length`** is the load-bearing hazard: read on a local
  server it would take a trained maximum for the window. The read is
  per type, and canon says so.
- **A short custom-header value** in the value-matching set would blank
  that word across diagnostics; the 20-character floor plus by-name
  hiding covers it.
- **R7 is unproven** until Slice 7.2's first task. Writing the ruling
  now costs nothing extra if the proof fails, since that reopens the
  milestone and canon gets rewritten either way.

### Cluster A integration plan

- `docs/tech-stack.md`: the Desktop bullet (R7), the installed-items
  line, item 4's structured-output bullet, item 5 rewritten.
- `docs/parked.md`: "AI SDK v7 migration" removed (no inbound refs).
- `docs/architecture.md` → Detection: per-type table, the
  `context_length` rule, detected-only cache, overrides without
  `taggedBlockReliable` or the legacy-rows sentence.
- `docs/data-model.md` → App settings storage: `customHeaders`, the
  detection comments, the cached `maxInputTokens` and the
  `taggedBlockReliable` override removed.
- `docs/memory/retrieval.md` → Capability flags — provider-side: the
  same two removals and the legacy-read clause.
- `docs/observability.md` → Header redaction (the growing set,
  registration, custom headers by name) and Privacy (Google's query
  key; the replaced set-function name).

**Renames:** none. **Patterns adopted:** none. **Followups resolved:**
none whole. **Followups introduced:** none. **Left for cluster E:**
`memory/retrieval.md`'s paragraph on setting the window and tokenizer
"on the embedder tab in M7.1" (R10).

**Drift-pass additions (applied):** the CORS listener moves from
"Currently installed" into item 5, since it isn't built yet, and the
installed-items line stays on what `package.json` holds (Slice 7.1
moves it); OpenAI's `store: false` is listed as new, not a v1 port;
the secret set's description names call-registered values;
`diagnostics.md`'s URL column stops saying URLs are never redacted;
`customHeaders` names must be valid HTTP header names; the
canon-batch followup names what has landed. Left to their owners:
`parked.md`'s stale OpenRouter cache note (Slice 7.6) and
`followups.md`'s "v6 to v7 upgrade is wanted" sentence (Slice 7.1).

## Cluster B — model settings and the pipeline

### Cluster B design

**Reasoning (R3).** An effort level replaces the thinking budget:
unset (the provider's default, no field sent), then `none` to `max`; a
stored `none` is sent. A model whose `reasoning` capability resolves
`false` gets no reasoning field whatever is stored, so a hidden level
never goes out. The capability hint counts reasoning as carried when a
level went out, `none` included, and matches `effort`.

**Structured output (R2).** Two options: `In the prompt` (`auto`) and
`Native` (`force-on`); a stored `force-off` behaves as `auto`. `Native`
sends the native format whatever the detected capability says, so
detection informs the badge, never the path. `architecture.md`'s
promise that `auto` would follow detection once it landed goes.

**The unset profile and provider defaults (R8, with R20's and R25's
data-model half).** `modelRef` is optional; the narrative profile
always exists, unset until a model is picked; the first provider added
becomes the default. A profile without a model fails
`no-model-selected` at pre-flight, which the reader shows with
`Fix profile`. The reader's provider-missing rows take the code's
`Fix default`, kept by C6 (`Fix profile` was proposed at review; the
cluster was approved as written), and the row for a per-agent default the resolver no
longer has goes. The seed derives `RoleDefaults` from `ModelSettings`;
no default provider takes the no-defaults path; a default model absent
from a fetched list seeds unset, and an empty list is unknown.

**Embedding models stay out of generation pickers (R26).** A model
whose merged `embedding` capability is `true` comes in marked
`offered: false`: listed nowhere, still read by the trigger, so a
stored value shows plainly; a custom-add id goes through; an
`embedding: false` override brings it back.

### Cluster B adversarial notes

- **Load-bearing:** "a model flagged off sends nothing". Without it a
  hidden level would go out, and the hint would read it as carried.
  Pattern, data model and the hint's rule all state it.
- **A stale `force-off`** from before R2 must not silently mean
  something new: it behaves as `auto`, which it already did on the
  prompt path, so no stored value changes behaviour.
- **`Fix default`** names nothing on the Profiles tab it lands on; kept
  as ruled.
- **Wire facts left to Slice 7.6:** what budget Anthropic and Google
  derive from a level, which moves the sent `max_tokens`
  (`generation-pipeline.md → Cut-off replies` and `parked.md`'s "A
  window cut with thinking on" still speak of a thinking budget).

### Cluster B integration plan

- `docs/ui/patterns/model-settings.md` → Fields: reasoning, structured
  output.
- `docs/data-model.md` → App settings storage: `ModelSettings`
  (`reasoning`, `structuredOutput`), profiles (`modelRef` optional, the
  narrative profile), the default provider, `RoleDefaults`, reset
  semantics; the embedder note's "thinking".
- `docs/architecture.md` → Structured output.
- `docs/generation-pipeline.md` → Config pre-flight validation
  (`no-model-selected`) and Fatal error categories (carried reasoning,
  `effort`, the hint copy).
- `docs/ui/screens/app-settings/app-settings.md` → Override semantic.
- `docs/ui/screens/story-settings/story-settings.md` → An override row.
- `docs/ui/screens/reader-composer/reader-composer.md` → Transient
  pipeline failures: the new row, `Fix default`, the removed row.
- `docs/testing.md` → Mock LLM and Known limitations: force-on sends
  the schema.
- `docs/ui/patterns/provider-model-picker.md` → API, Sections + rows,
  Edge states.

**Renames:** the `thinking` field becomes `reasoning`, swept through
canon and the App Settings, Story Settings and reader wireframes.
**Patterns adopted:** none new. **Followups:** none resolved whole or
introduced. **Left for cluster E:** App Settings' Reset Profiles,
Narrative profile and Per-profile error sections (R8, R20, R25).

**Drift-pass additions (applied):** the rename reached
`app-settings.md`'s OpenAI-compatible variations and Narrative
profile, `model-management.md`, `patterns/README.md`, `forms.md`'s
segment example, the hint type's `effort` and Cut-off replies'
"reasoning setting"; the App Settings Profiles panel (reasoning row,
two structured-output options; the `wizard-assist` row stays Slice
7.11's), Story Settings' override row and the reader's hint copy in
the wireframes; the reader's no-model row reads "pre-flight or
resolver-time" and joins the suggestion strip's config failures; New
agent profiles join pre-flight's list; the fix-routing sentence loses
"default". The model-settings pattern and the data-model comment
point at architecture for the structured-output mechanism instead of
restating it. Left for cluster E: `app-settings.md → Default provider`
(the first provider added becomes the default).

## Cluster D — a run's settings and leaving a story

### Cluster D design

**A run reads its snapshot (R5, C4).** `driveRun`'s pre-flight
snapshot rides the run's `PhaseContext`; every phase and the model
lookup read their app settings there, and each run in a chain takes
its own. Story settings stay read from the open story, safe because
Story Settings keeps its run gate. An App Settings edit during a run reaches the next run,
so App Settings stays editable during generation; Story Settings keeps
its run gate. Two reads stay live, with their reasons: the diagnostics
gate, and provider embeds, which would otherwise split one story's
embeds across two provider values.

**Leaving means leaving the stack.** App Settings and the Diagnostics
Hub open above a story, so reaching them (Actions menu, a fix link,
`Set window`) never raises the story-leave prompt, and Back returns to
the story. An exit from them that leaves the stack guards itself.

**The Data tab is gated during a run.** Found while applying R5:
`parked.md → Backup / export consistency` called a backup from App
Settings safe because reaching App Settings left the story through the
abort-confirm. With R5 it doesn't, so a Milestone 9.3 backup could
capture a half-written turn and a restore could replace the database
under a live transaction. The developer chose to gate them: `Full
backup`, `Restore` and `Export all stories` disable while a run is in
flight. A run exists only while its story is open, so this arises
only on App Settings opened over a story.

### Cluster D adversarial notes

- **Load-bearing:** every phase reads the snapshot. One read left on
  the live store lets a mid-run edit change the run's later phases.
  C4's order rule (snapshot and leave rule in one slice) carries it.
- **A story route pushed above App Settings or the hub** would let a
  second Back leave unguarded (C4). Nothing does that today; the hub's
  jump to an entry (Milestone 7b) must guard itself. An implementation
  contract, left in C4.
- **A key replaced mid-run** is still sent by that run; cluster A's
  grow-only secret set keeps it hidden.

### Cluster D integration plan

- `docs/generation-pipeline.md` → Transaction lifecycle: new "A run's
  settings".
- `docs/ui/principles.md` → Edit restrictions: What's gated (app
  settings out; the Data actions in), What's not gated (App Settings;
  in-story navigation), and Affordance loci's story-leave modal.
- `docs/architecture.md` → Truncation cross-check and
  `docs/ui/patterns/toast.md`: `Set window` passes the unsaved-edit
  guard only.
- `docs/ui/screens/app-settings/app-settings.md`: new "During a run";
  the Data tab's line.
- `docs/parked.md` → Backup / export consistency: the gate replaces
  the "leaving the story" reasoning.

**Renames:** none; new anchor `#a-runs-settings`. **Patterns adopted:**
none. **Followups:** none resolved or introduced. **Left to Slice
7.15:** the component-inventory rows and the code comments it lists.

**Drift-pass additions (applied):** the snapshot text now says only
app settings move to it (story settings stay on the open story, under
Story Settings' gate); `principles.md`'s intro and its disabled-controls
rule no longer cover App Settings' settings; the Data gate follows the
story's edit gate (a run, a queued Send, a reversal's sweep), and its
tooltip drops `Cancel to edit.` on App Settings, which shows no pill
(rule in `principles.md`, the pill doc's reason updated); App
Settings' intro names its in-story ways in; `parked.md`'s deep-link
example and backup entry no longer assume settings leave the story.
R5's amendment is recorded in Milestone 7's Open questions and
overview, Slice 7.15 and the roadmap's M9.3 line.

## Cluster E1 — the App Settings shell and app-level tabs

### Cluster E1 design

**The rail (R12).** The v1 rail is GENERATION (Providers, Profiles,
Embedding models), STORY DEFAULTS (Memory, Translation, Calendar,
Composer), APP (Appearance, Language, Data, About, Diagnostics). A tab
or row whose pipeline isn't built yet is hidden, not disabled:
Translation (its tab and the `translation` row) and the `retrieval`
row until a pipeline reads them, the Calendar tab until eras (M8.3).
Story Settings' override picker hides the same two slots, but a stored
override keeps its row so it can be cleared. Story Settings' Pack tab
leaves the rail, and its spec moves verbatim into its existing parked
entry; the `activePackId` flagged field and the Pack warn-box are
Milestone 7c's R6 batch.

**The banner's host (R13).** The story list alone hosts the three
banner variants; App Settings shows profile errors on its cards.
"Per-profile error states + global banner" becomes "Per-profile error
states", inbound references swept. The no-embedder variant fires
exactly when story creation would refuse, and routes to the Memory
tab's card (R24's control).

**Language (R11, R22).** The stored code is applied, seeded once from
the OS locale (English when unsupported, no stored `System`); a change
in App Settings shows at the next start, and the desktop menu follows
then too. Onboarding's at-once half is cluster F's.

**Diagnostics (R15).** The performance-stats and raw-settings-export
pane leaves v1, since an export carries keys in plain text; a parked
entry records what a return needs.

### Cluster E1 adversarial notes

- **"Hidden, not disabled" vs a stored override:** hiding stored rows
  too would strand a story's existing `translation` override with no
  way to clear it; canon keeps the row.
- **The heading rename** had inbound references in two canon docs and
  three slice docs, all swept with their labels.

### Cluster E1 integration plan

- `docs/ui/screens/app-settings/app-settings.md`: intro's banner line,
  Layout (diagram, tab count, the hidden-tab rule), Assignments,
  Per-profile error states (renamed, banner out), Language,
  Diagnostics (pane out), Mobile expression; `app-settings.html`'s
  banner and its toggle out, rail hints for M8 and M8.3.
- `docs/ui/screens/story-settings/story-settings.md`: Layout,
  Two sections, Settings section list, the Pack tab section out,
  Agent overrides, the broken-catalog line, Tab-level warn-box's link,
  Mobile expression; `story-settings.html`'s Pack rail item and panel
  out, rail hints.
- `docs/ui/screens/story-list/story-list.md` → Banner.
- `docs/ui/patterns/banners.md` → Variants.
- `docs/parked.md`: the Pack tab's spec into its entry; a new entry
  for the raw-settings export.

**Renames:** `Per-profile error states + global banner` →
`Per-profile error states`. **Followups:** none resolved whole; one
parked entry added.

**Drift-pass additions (applied):** the "global banner" wording went
from `toast.md`, `collapse.md`, `architecture.md`, the picker pattern
and App Settings' deletion note; an override on a model missing from a
fetched list now surfaces on its own row, never a banner
(`generation-pipeline.md`, `data-model.md`, `reader-composer.md`),
since the story list's banner counts profiles only. Wireframes caught
up: App Settings' hidden Assignments rows (with the `wizard-assist`
row canon lists), Diagnostics without stats or export and with the
probe as copy plus a link, Language's next-start note; Story Settings'
override hint; the story list's three banners with `banners.md`'s
copy. Also: `parked.md`'s Pack runtime-variables note, `principles.md`'s
knob list, "Keys" as Providers, GENERATION's line, `tech-stack.md`'s
language line, and the followup scoped to R11 and R22's App Settings
half. App Settings' Layout now points at Story Settings for the
stored-override rule instead of restating it.

## Cluster E2 — models, embedders and profiles

### Cluster E2 design

**Providers (R9, R10, R23).** Only OpenAI-compatible embeds, so every
other type's Embedding head reads `Embedding models · none` with an
empty state, never hidden. Embedding rows carry an input-window chip
writing `capabilityOverrides[modelId].maxInputTokens`, the user's
figure only, never showing the assumed 8,192 as the endpoint's. The
`×` sits on custom ids alone, since a refresh lists a listed model
again; a removed id's favorite and overrides stay.

**Profiles (R8, R20, R25).** The first provider added becomes the
default; the narrative profile always exists and shows
`No model selected` until a model is picked. A reset with no default
provider takes the no-defaults path; a recommended model absent from a
fetched list seeds unset; an empty list seeds as written. The card's
and the picker's not-in-catalog marks need a fetched list.

**Embedders (R17, R21, R24).** The execution-provider picker shows
only where the runtime offers more than one; a provider embedder with
no known dimension at run time is probed once. `Remove` is refused
while the model is in use (a run, drain or swap of a story using it,
or any call on it), the check and the removal mark in one step. One
control picks the default embedder: Memory's card.

**Story Defaults (Milestone 7c's R6.5).** Memory and Composer save
through their tab's session; the embedder card writes at once; the
lore cap reads "Applies from the next chapter close."

### Cluster E2 adversarial notes

- **The fetched-list test** must exclude custom ids and probe-only
  entries, or a probe on an empty cache marks every other model
  missing; data-model holds it, the card, reset and picker cite it.
- **Remove vs an admitted embed:** the user-visible rule is canon; the
  one-step check and mark is C7's implementation contract, stated
  here only as far as its effect (an embed after the mark fails as an
  embedder error).

### Cluster E2 integration plan

- `docs/ui/screens/app-settings/app-settings.md`: Models split,
  Context window (the input-window chip), Provider list (`×`),
  Default provider, Narrative profile, Reset Profiles, Per-profile
  error states, Installed local models, STORY DEFAULTS and its Memory
  lore-cap copy; `app-settings.html` to match.
- `docs/ui/patterns/provider-model-picker.md` → Trigger and Broken
  favorite: the fetched-list condition.
- `docs/memory/model-management.md` → Removal, Embedder config.
- `docs/memory/retrieval.md` → Capability flags — provider-side: the
  run-time probe, the window by hand, the tokenizer parked.

**Renames:** none. **Followups:** none resolved whole; both canon-batch
entries updated.

**Drift-pass additions (applied):** R9's sweep reached `retrieval.md`'s
provider-endpoint line, `data-model.md`'s embedding-provider comment
and the batch-limit line; R17's single-EP rule reached the import and
download dialogs; the run-time probe covers untruncated configs only,
after an endpoint change or `Clear model cache`; a custom id the
catalog also lists keeps its `×`; the Memory card is App Settings' one
default-embedder control, onboarding's Step 4 setting it once. R21's
refusal copy is in `model-management.md → Removal` (approved: a story's
title and what it is running, up to three titles then `+<K> more`, or
"in use by a test"). Duplicates trimmed to pointers: R21 in App
Settings, the fetched-list rule in Reset and the picker, the first
provider as default, the Story Defaults save note. The wireframe's
input chips carry their states, with a legend.

## Cluster F — onboarding

### Cluster F design

**The flow (R6).** Four steps on every path: Step 3's `Next` fetches
the model list and writes nothing (a native type's failure stays on
Step 3 with `Retry`; an OpenAI-compatible fetch advances whatever its
outcome). Nothing past Step 1 is written until the exit, one action:
`Finish` on Step 4 writes the provider, the seed and the embedder and
stamps; a skip from Step 4 (or the advanced-setup link) the same
without the embedder; an earlier skip the stamp alone. Closing the app
mid-wizard is not a skip: the wizard opens again, as it does after a
full settings reset. `Finish` lands on Providers (an
OpenAI-compatible server with no usable model), Profiles (the
narrative profile left without a model) or the story list; a skip
always lands on the story list. A ready curated install skips the
download; one OpenAI-compatible model goes to the narrative profile.

**The rest.** Path B only for an OpenAI-compatible pick, probed before
anything is written (R9); seeding from `PROVIDER_DEFAULTS`, unset where
the type has no entry or the model is absent (R8); Step 1's language
seeded from the OS and applied at once (R11, R22); a `System` theme
entry, the default, with live OS following still parked (R14).

**`Fix profile` (R8 amended).** The developer took the `Fix profile`
label for provider-missing over the code's `Fix default`: the fix
re-picks the profile's model and no default is involved. Like every
`Fix profile` it follows a story override of the slot. Recorded in
Milestone 7's R8 and C6, and Slices 7.4, 7.7, 7.11 and 7.14.

### Cluster F adversarial notes

- **Close-mid-wizard is load-bearing:** before, a close was a skip, so
  nothing could half-write; now the exit must be the only writer past
  Step 1, or a reopened wizard would meet a stored provider. Canon
  says the exit is one action.
- **`Finish` landing vs the banner:** a `Finish` on Profiles can leave
  the narrative profile unset, so the story list's banner fires when
  the user goes there; correct, not a double nag.

### Cluster F integration plan

- `docs/ui/screens/onboarding/onboarding.md`: Layout, Cross-cutting
  decisions, Step 1, Step 2's footer link, Step 3, Step 4 (Paths A and
  B, Skip on Step 4, new Where Finish lands), Skip behavior, What gets
  seeded silently, Data-model touchpoints; `onboarding.html` to match.
- `docs/memory/model-management.md` → Onboarding: rewritten as
  pointers to `onboarding.md`, the advanced link a skip to Embedding
  models.
- `docs/ui/screens/app-settings/app-settings.md` → Onboarding
  adjacency: the reset exception. `docs/data-model.md`: the stamp's
  comment.
- `docs/ui/screens/reader-composer/reader-composer.md`: the two
  provider-missing rows read `Fix profile`.
- `docs/followups.md`: the Milestone 7 canon-batch entry removed,
  resolved; Milestone 7's Open questions mark the batch landed.

**Renames:** none; new anchor `#where-finish-lands`.

**Drift-pass additions (applied):** a skip from Steps 1-3 writes Step
1's current values (I had written "if its `Next` wrote them", which
would have dropped an applied language); the `Finish` toast is back on
the story-list landing. **R6 amended (developer's ruling A):** the
one-model OpenAI-compatible path also seeds a `Default` agent profile
on that model with every registry agent assigned, since otherwise the
unassigned agents fire the profile-errors banner and the first close
fails on `lore-mgmt`; recorded in Milestone 7's R6 and C10 and Slice
7.13. Also: the exit's write set, the reset exception and "no resume"
each stated once with pointers; `model-management.md`'s onboarding
section down to pointers; the full settings reset linked to
`architecture.md`, which now says it reopens the wizard; Step 4's intro
and Path B's example; the open question's lean; App Settings' provider
list and Onboarding adjacency; the onboarding wireframe's detail map
and intro; App Settings' theme shows `System`; the download trigger's
ready-install skip; the curated-install pointer in `model-management.md`;
Milestones 7b's C8 and 7c's C9 no longer wait on this batch; Slice
7.14's canon list and its label check.
