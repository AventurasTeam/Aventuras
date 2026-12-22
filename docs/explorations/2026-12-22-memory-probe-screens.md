# The memory probe's screens

Settles the design session
[Milestone 7b → Open questions](../implementation/milestones/07b-diagnostics-hub-probe/milestone.md#open-questions)
gates Slices 7b.7 and 7b.8 behind. The probe's screen doc
([`memory-probe.md`](../ui/screens/memory-probe/memory-probe.md)) and its
contract doc ([`probe.md`](../memory/probe.md)) disagreed, and both
described things the shipped ranker can't produce. Approved in
conversation 2026-12-22, section by section; the choices the developer
made are marked.

## What the code settled

Each of these was read in the code, not assumed.

- **A re-run of an old turn's retrieval can't be faithful, the newest
  turn included.** The pass reads the branch as it is now: the scene, the
  last summary and the emitted queries all come from the latest narrative
  entry (`readSceneSource`, `lib/pipeline/definitions/entry-reads.ts:50`).
  Once a reply lands, that entry is the reply, so a re-run answers for
  the next turn under the old turn's label.
- **A failed capture's turn is gone.** A failed retrieval fails the run,
  and the run's reversal takes the user's action with it
  (`submit-turn.ts`; `regenerate-turn.ts` converges to the same state).
  Unless that reversal itself fails, no entry in the reader leads to a
  failure capture, so the list has to.
- **`chapter_id` is always null.** The driving entry is an open-region
  row, and a chapter id is stamped on at a close.
- **Ranker values are constants** (`RANKER_DEFAULTS`,
  `lib/retrieval/constants.ts`). Only the five budgets are story
  settings. The deep panel still earns its place: the late-cycle
  [retrieval tuning](../followups.md#tuning-and-play-testing) names the
  probe as its instrument, and what it settles is changed in code.
- **The simulator reads nothing live.** It takes a decoded capture and an
  edit, so a capture from another branch simulates exactly as well.
- **A reply can be matched to its run exactly.** The reply's create delta
  carries the run's action id, only a reversal removes a delta, and a
  fork copies them with their action ids.
- **Four things the screen doc draws can't happen.** Diversity never drops
  a row, it lowers its score (`DropReason` has no such member). A pool row
  is never stale (`assembleCandidates` filters them and writes
  `embeddingStale = false`). A type never spends over its budget. And the
  ranker already divides by the sum of the present query weights
  (`blendSims`), so a panel needn't rebalance them.

## Decisions

### Where it lives (developer: the hub)

The probe is the [Diagnostics Hub](../ui/screens/diagnostics/diagnostics.md)'s
first tab. It has no top bar, breadcrumb or branch dropdown of its own:
the hub's story and branch selection drives it. An open capture is the
tab's pushed detail at every tier, so Back steps simulate, inspect, list
and then leaves the hub, and the top bar reads `Diagnostics · entry #46`.

**On phone a pushed detail hides the hub's tab picker and story row.**
The rule is the shell's, for every tab with a pushed detail, so the
per-turn inspector gets it too. Without it the probe would stack two
pickers and a story row above its own header, tab picker and table.

Rejected: a screen of its own inside the story. It gives the tables more
height and a direct Back to the reader, and costs a second route outside
the hub's one-route contract, a second branch picker, and a first hub tab
that only links elsewhere.

### What a capture stores

All of it joins Slice 7b.2's one format bump (version 8), which hasn't
started.

- **New capture fields:**
  - `action_id`, the run's;
  - `entry_number`, the position of the action the run answered,
    `action_excerpt`, its first 120 characters, and `chapter_number`, the
    chapter that was open. `chapter_id` goes;
  - `keywordRetrieval` in the params snapshot (mode, budget share, scan
    entries, cascade and its depth);
  - on a candidate row, an entity's `entity_kind` and `status`, a thread's
    `status`, and a chapter's `chapter_number`.
- **Two columns need no new field.** Lore's priority is the captured
  `pin_signal` times 100. A happening's age in chapters is
  `chapters_old`, which is what the decay reads; the chapter it happened
  in is not.
- **A `summary` column**, JSON, built from the payload in the writer so
  the two can't disagree: the format version, the entry and chapter
  numbers, the action's excerpt, per-type seated counts,
  tokens used and budgeted, rows skipped for budget, and the failure's
  stage and detail. The list reads it and never opens a payload. Today
  the list unpacks every payload, and a deep one is about 18 MB.
- **The table is recreated, not altered.** The bump makes every stored
  capture unreadable anyway, so the migration drops and recreates
  `probe_captures` empty, with `action_id` and `summary` as required
  columns and the payload last: SQLite reads a column behind a large
  payload by walking that payload's pages. `payload_size` goes with it.
  It holds the unpacked size, and the screens show the stored one,
  `length(payload)`, which SQLite answers from the row's header (0.2 ms
  over 100 rows of 4 MB, measured on desktop).

Alternatives rejected: unpacking every payload to draw the list (a list
of deep captures would be over a gigabyte of JSON); and joining live rows
for the missing columns, which would print today's status beside an old
turn's scores.

### The capture list

- **Scope.** The selected branch's captures. The cap and the storage
  total are the story's, and the status line says both.
- **Status line:** `Probe on · 47 of 100 captures · 12 on this branch ·
4.6 MB`. At the cap it adds that each new capture replaces the oldest.
  With the story's switch off it reads `Probe off for this story` and
  links to Story Settings.
- **Card:** `ch. 4 · entry #46 · 14:22 · light · 97 KB`, the action's
  first words, then the per-type counts and `tokens / budget` with the
  rows skipped for budget. A failed capture shows its reason, stage and
  detail in place of the last two.
- **`Not in the story now`** marks a capture whose reply no branch of the
  story holds: regenerated away, rolled back, or never landed. A running
  turn's capture carries no mark.
- **Filters** All, Failed, Deep. **Sort** newest, tokens used, rows
  skipped for budget, size.
- It follows new captures, deletions and reversals by itself; there is no
  Refresh.
- **An old-format or damaged capture** lists as unreadable, with Delete
  only. An old format shows from the summary's version; damage shows when
  it is opened.

### Ways in

- **The reader's probe action**, on either half of a turn, opens the
  capture whose `action_id` is the standing reply's, on any branch of the
  story, so a turn from before a fork opens its parent's capture and the
  hub moves to that branch. With no match the tab says `No capture for
this turn` and why that can be: the probe was off, the capture was
  replaced at the cap or deleted, or it failed to save. While the reply is
  still being written there is no standing reply to match, so the action
  opens the newest capture taken for that user action. It shows only
  while both switches are on.
- **The Deep checkbox** beside Send belongs to one branch. It clears when
  a deep capture of a successful retrieval is saved. A failed retrieval
  is always captured light and leaves the box ticked: a failed capture
  can't be simulated, so its vectors would be waste. A regenerate counts
  as the next turn.
- **Story Settings · Memory → Probe** holds the only switch, saved with
  the tab, with the stats, `Open probe`, `Clear all captures` and the
  failed-write notice, all of which act at once.
- **The hub's links to Story Settings** return to that story's Story
  Settings when it is already beneath the hub, and push it otherwise.
- **App Settings · Diagnostics** links to the story's Story Settings, as
  canon has it, and to nothing else.
- **Failed writes** are counted in memory per story since the last
  capture that saved: `The last 3 captures couldn't be saved. The Logs tab
has the errors.` It shows in the probe tab and in Story Settings, and a
  restart clears it.

### Inspect

- **Tabs:** Selected, Queries, Entities, Lore, Happenings, Threads,
  Chapter summaries. Selected is first and the default. Above three tabs,
  tablet and phone use the Select
  ([`tabs.md`](../ui/patterns/tabs.md)).
- **Header:** the card's pointer line, the entry link, the run's action
  chip into the per-turn inspector, `Simulate`, `Export`, `Delete`.
- **The entry link** follows the delta log's rule: a reader of the
  capture's branch is beneath the hub, else plain text. There are no World
  or Plot links on rows.
- **Settings drift** is one quiet line that opens to a table: budgets,
  buffer settings, keyword settings, embedding model, tokenizer, and the
  app's own ranker values where a build changed them. Hidden on a failed
  capture.
- **Funnel:** pool, kept by the pre-filter, above the threshold, seated.
  Tokens of budget, rows skipped for budget, and a stale count only when
  it isn't zero.
- **Results:** seated, cut before ranking, below threshold, over budget,
  too large for the budget. Filters: All, Seated, Dropped, Revived.
- **Queries** keep the redundancy rendering settled 2026-12-01. The
  histogram becomes one line in both modes, `Best match 0.91 · Aria`,
  read from the captured similarities.
- **Score tables put the outcome first:** name, result, score and rank,
  then the inputs that explain them. The name column stays put while the
  table scrolls sideways, so a phone shows the answer before any scroll.
- **Row detail** opens in a Sheet: the text the ranker priced (a row cut
  before ranking stored none, and says so) and its score worked step by
  step.
- **An open capture outlives its row.** One evicted while open stays
  readable; Back returns to a list without it.

### Simulate

- **It opens on the captured values**, so it starts with no differences.
  `Use current budgets` fills in the story's when they differ.
- **A light capture's panel** holds the five budgets and the threshold,
  and one line: the rest needs a deep capture. It draws no disabled
  inputs.
- **A deep capture's panel** adds the query weights, decay (entities,
  happenings, threads), pin boost (lore), keyword boost, chapter boost,
  revival threshold and diversity. Weights are relative and the panel
  never rebalances them.
- **A result the capture can't fully answer says so**, on the type's tab
  and above its table:
  - `Approximate`: the turn had keyword matches, whose seats depend on the
    budget; or the edit changes which chapters are selected, which decides
    the happenings' boost.
  - `Can't simulate`: the edit lifts a row the capture stored no text
    for. The other types' results stand.
- **Keyword seats mark fewer types.** With `cascade` captured, the other
  type is marked only when the cascade was on; Slice 7b.2's contract
  marked both because the capture couldn't say.
- **The hub writes nothing to the story (developer).** `Apply to story
settings` becomes a link to Story Settings · Memory. It could save five
  numbers the user can type there, it skipped the headroom warnings those
  fields get, and the screen's own hint says one turn isn't enough to act
  on. It also had a trap: the Memory tab saves its whole draft
  (`toMemoryKnobsPatch(draft)`), so a Story Settings open beneath the hub
  would have undone the applied budgets at its next save.

### Dropped and parked

- **Dropped:** re-capture and `Re-run retrieval to capture now`; saved
  snapshots; `Apply`; the lock on simulating another branch's capture and
  its branch-switch prompts; the 80 of 100 banner and the eviction toast.
- **Parked until signal:** per-row `pin_signal` overrides. The simulator's
  edit is an object and has room for them.

## Adversarial pass

- **Load-bearing assumption:** a capture's `action_id` equals the action
  id on its reply's create delta. Read in the code: the phase context and
  the delta write both take `run.actionId`
  (`orchestrator.ts:216`, `:289`).
- **First submission and regenerate differ.** A first submission's action
  id covers the user's action too, so after a regenerate a delta with that
  id still exists. The match is therefore against the reply's create
  delta, never "any delta with this action id".
- **The app switch off.** `probe.md` says captures stay inspectable then.
  With the hub as host they don't: the hub shows its master-off state.
  They are kept, and Story Settings still counts and clears them.
- **A pushed route from the hub.** Milestone 7's C4 already covers a
  story's Story Settings pushed above the hub, another story's included:
  it opens no story, so nothing prompts.
- **Reads per press.** The probe action reads the reply's create delta
  through the existing chain index and at most 100 capture rows.
- **Merge pair.** The two new candidate fields sit beside the row texts
  Slice 7c.8 edits in `assembleCandidates`. The two slices were described
  as touching no shared lines; now they are adjacent, and the second to
  land keeps both.
- **Not verified:**
  - the cost of a deep capture on a phone. It takes 0.3 to 0.7 s on
    desktop and blocks the app. Slice 7b.7 measures it on an Android
    release build before offering the checkbox there;
  - opening a deep capture on a phone (about 18 MB of JSON);
  - whether Slice 7b.2 now passes the 24 tasks its doc splits at. If it
    does, its own split holds: the format as one slice, the simulator as
    the other.

## Integration plan

One commit.

**Canon**

- `docs/ui/screens/memory-probe/memory-probe.md`: rewritten to the design
  above. Kept headings, since other docs link to them: `Queries tab`,
  `Selected tab`, `Capture cards`, `Failed retrieval capture`,
  `From reader-composer`. The Queries tab's classification rules and the
  Selected tab's floor grouping stay as they are, less the histogram and
  the World and Plot links.
- `docs/ui/screens/memory-probe/memory-probe.html`: replaced by the
  drafted wireframe.
- `docs/memory/probe.md`: Scope (the app switch closes the hub), When a
  capture is written, What gets captured (the new fields), Deep mode (the
  checkbox's scope), Capture format (the table), Simulatable parameters
  (what v1's screen offers), Branch fork and capture portability, Param
  drift, Embedding model swap, Failed captures (no re-capture; always
  light), Capture write failure, Schema delta.
- `docs/ui/screens/diagnostics/diagnostics.md`: Tab strip (the probe's
  badge: the selected branch's count, neutral), Tab 1, Mobile expression
  (the pushed-detail rule), Empty states; the relocation question closes.
  `diagnostics.html`: the probe tab's badge.
- `docs/ui/screens/reader-composer/reader-composer.md`: the probe action
  and the Deep checkbox. `reader-composer.html`: the checkbox, which it
  never drew.
- `docs/ui/screens/story-settings/story-settings.md` and `.html`: the
  Probe section.
- `docs/memory/retrieval.md`: the re-capture reader in Compute lifecycle
  goes.
- `docs/data-model.md`: `probe_captures` in the diagram.
- `docs/generation-pipeline.md`: unchanged; its two probe links hold.

**Patterns.** The probe stops using the Select primitive for a branch
dropdown but keeps it for sort, and newly uses Tabs, Sheet and Toolbar:
`tabs.md`, `overlays.md` and `toolbar.md` gain it in their Used by lists.
`alert-dialog.md`'s entry gains the per-capture delete and export
confirms.

**Milestone 7b**

- `milestone.md`: C2 (the phone rule, the probe's arrival), C5 (the added
  fields, the marks on keyword seats, the arm), C7 (the migration, the
  7c.8 pair), "The probe's screen slices" and the dependency graph (7b.7
  also follows 7b.5, for the entry link and the refresh hook), and the
  open question, which closes.
- Slice 7b.2: the fields, the table, the summary, the arm, the cascade
  rule, its criteria and scope-out list.
- Slice 7b.4: the phone rule. Slice 7b.5: the entry link's rule and its
  hook are exported for 7b.7.
- `milestones/07c-story-settings-memory-engine/`: the pair's wording in
  C8 and Slice 7c.8.

**Ledgers**

- `followups.md`: "The memory probe's screen design" goes. What remains,
  writing the two slice docs, is the roadmap's and the milestone's.
- `parked.md`: "Probe browse route decodes every payload" goes, resolved
  by the summary column. Per-row pin overrides arrive.
- `roadmap.md`: the M7b entry's "wait for one design session" and the
  chapter-pointer bullet.

**Renames.** `probe_captures.payload_size` and the payload's `chapter_id`
are removed; `summary`, `action_id`, `entry_number`, `chapter_number`,
`entity_kind` and `status` are added. No linked heading is renamed.

**Repeated on purpose.** The probe switch's help text appears in
`story-settings.md` and its wireframe.

## Changes from the drift review

Two reviews of the staged edits, approved by the developer 2026-12-22.
What they changed in the design, beyond wording:

- the action's first words are a capture field of their own, since a pass
  that fails in its first four stages stores no query to take them from;
- keyword matches count once in the Selected tab's total: a type's budget
  figure already includes them;
- Back steps simulate → inspect → list;
- the Deep checkbox stays off phones until its cost there is measured;
- a branch with no captures keeps the filter row, which holds the branch
  picker on phone;
- the probe switch is its own section of the Memory tab's save, not a key
  of the draft Story Defaults shares.
