# Milestone 7b canon batch

Lands the five rulings Milestone 7b's promotion made
([Milestone 7b → Open questions](../implementation/milestones/07b-diagnostics-hub-probe/milestone.md#open-questions),
"Rulings made at promotion") in canon, and brings the hub's wireframe
up to its doc, as
[C8](../implementation/milestones/07b-diagnostics-hub-probe/milestone.md#c8--canon)
asks. Two commits, grouped by what they describe. Each cluster's
wireframe catch-up rides with the canon it draws.

| Order | Cluster                  | Rulings    | Wireframe                                                                      |
| ----- | ------------------------ | ---------- | ------------------------------------------------------------------------------ |
| 1     | A — the hub's delta rows | R1, R2     | Delta log footer, `All branches` branch label, the inspector's Deltas rows     |
| 2     | B — what the sinks hold  | R3, R4, R5 | Call log body notes, the turn tree's run summaries, a main-process row in Logs |

## Cluster A — the hub's delta rows

### Cluster A design

**R1, names from the database per row branch.** Every delta row in the
hub, in both scopes, resolves its names from one read of its own branch
in the database: target names, the live names of entities, lore,
threads and happenings, entry and chapter labels, and the world-time
formatter with that branch's era flips. The hub never reads the
reader's working set, which holds one branch and would mark every
other branch's refs deleted. A ref the row's branch doesn't hold reads
`(deleted)`. The inspector's turn tree reads its entry labels the same
way, on the capture's branch, and an anchor that read doesn't find
labels the parent `entry (removed)`. World and Plot keep their rule:
their working set holds every row of the branch, so it answers the same
question without a read. Slice 7b.6's canon list claimed the turn
tree's sentence too; its item shrinks to the refinements it adds.

**R2, the row's footer and its entry link.** A hub delta row's press
opens the Raw JSON viewer. Its own controls sit in a footer line under
it, outside the row's button, per the
[DeltaLogRow footer](../ui/patterns/delta-log-row.md#footer): the turn
chip, the entry, and in the inspector the `↗`. The row passes
`entryId: null`, so the meta line drops the entry and the footer names
it. The entry is a link, `entry #47 →`, when a reader of the row's
branch is in the stack beneath the hub; a press dismisses down to that
reader and lands it on the entry. Otherwise it is plain text. The link
opens no story and resets no stack, and the hub has no leave guard of
its own; a World, Plot or Story Settings screen with unsaved edits in
between holds the dismiss through its own guard. In the inspector, a
Deltas row opens the same viewer at every tier, and its footer carries
the chip at turn-scope only, as Calls and Logs do.

### Cluster A adversarial pass

- **Load-bearing: a reader in the stack is on its story's current
  branch.** Verified: the reader's branch switch runs `switchBranch`
  with `useReplaceStoryStack` (`app/reader-composer/[branchId].tsx`), so
  no reader of an old branch stays beneath. The link therefore needs no
  current-branch test.
- **The same entry pressed twice.** Verified: the reader lands on a
  changed `entry` param and clears it, so a second press jumps again.
- **World's and Plot's rows.** Canon's Tab 5 and the parked
  cross-hub-out entry said they open the row's target in its detail
  pane; `delta-log-row.md → Click behavior` says they open the entry in
  the reader, which is what ships. The two stale passages are rewritten.
- **The inspector's Deltas rows** were drawn as an accordion in Detail-pane
  composition; C4 has every delta row open the viewer. Rewritten.
- **Assumed, not verified:** that a footer link's dismiss through a
  dirty World screen leaves the hub when the user discards. That is
  `useUnsavedChangesGuard`'s existing behaviour, which Slice 7b.5
  exercises.

### Cluster A integration plan

- `docs/ui/screens/diagnostics/diagnostics.md`:
  - Tab 2: the two-pane sketch, Turn tree (entry labels per capture
    branch), Detail-pane composition (Deltas rows aren't an accordion),
    Deltas (names per row branch; the footer; the press opens the
    viewer), Phone tier (Deltas rows keep Tab 5's shape).
  - Tab 5: Cross-tab nav (the chip sits in the footer).
  - Tab 5: Row identity and branch attribution (the resolution bullet
    covers every row and names its read), Row tap behavior (rewritten),
    Mobile expression (the footer line), Implementation notes (no
    nested chip).
- `docs/ui/screens/world/world.md` → Change prose, the ref bullet: the
  working-set sentence is World's and Plot's host; the hub reads its
  row's branch.
- `docs/architecture.md` → the walk paragraph's renderer sentence, the
  same split.
- `docs/ui/patterns/delta-log-row.md`: Used by (both hub entries), Meta
  line (the branch label's example; the entry ref), Footer (the hub
  uses it), Click behavior (the roadmap pointer replaced; the
  accessible-name example no longer shows a hub row with both a branch
  and an entry; the combined key stays, so the compound names any
  combination of its props).
- `docs/parked.md` → Diagnostics Delta log — cross-hub-out detail-pane
  navigation: rewritten, heading kept.
- `docs/ui/screens/diagnostics/diagnostics.html`: Delta log rows gain
  the footer; an `All branches` mode with branch labels, in which a
  fork's own rows and its copy of every older row show; the inspector's
  Deltas rows redrawn as DeltaLogRows with footers, and its Calls and
  Logs rows given the turn-scope chip canon already asked for. Sample
  entries follow `deltas.entry_id`: a fold's state write and an
  entity or lore edit carry none.
- Slice 7b.6's canon list: the turn-tree item keeps only its
  refinements.
- Ledgers stay true between the two commits: the 7b followup, C8 and
  Slice 7b.5's gate line record R1 and R2 as landed.
- No renames, no new pattern adoption (the hub already cites
  `delta-log-row.md`). The 7b followup closes with Cluster B.

## Cluster B — what the sinks hold

### Cluster B design

**R3, a failed write's fields.** `tableName`, `targetId` and
`constraintViolated` on an `action-layer` error describe a write the
database refused. The action layer's transaction rethrows a typed error
holding its prepared writes; the orchestrator asks the action port's
`describeWriteError`, which answers for that error alone. Table and
constraint come from SQLite's message, never the action's table, since
one delta runs several statements. The row is set only when exactly one
prepared write targets the parsed table, and the `deltas` log row isn't
a prepared write. The fields ride `pipeline.phase_exception`, and
`pipeline.run_aborted` unless the rollback's own error replaced the
failure. No screen gives them a place: the Logs tab shows them as
fields. The developer ruled to drop canon's "Diagnostics UI renders
structured fields" for both variants and file `phase-logic`'s unlogged
`subsystem` and `targetRef` to triage.

**R4, a streamed body on native.** The native fetch's response can't be
cloned, so a streamed call completes at its headers with
`bodyCaptured: false`, no response body, and time to headers as its
duration. Only the narrative call streams, so on a phone its reply,
piggyback block included, can't be inspected. Two additions, ruled by
the developer: a row with both body marks shows each slot's own note,
the request's evicted note and the response's not-captured note (C1
said the evicted note alone, which claimed a response body that never
existed); and the collapsed row's duration reads muted italic, named
`time to headers`, with the expansion reading `0.42s (to headers)`,
since every narrative call on a phone would otherwise read as fast.

**The selector strip's place.** Slice 7b.4 left one wireframe question
to this pass: the doc hid the story selector strip on phone only for
the app-global tabs, the wireframe on every tier, and hiding it above
the tabs moves the tab strip under the pointer on a switch. The
developer ruled it moves under the tab strip and shows on the three
story-anchored tabs only, at every tier.

**R5, what the call log holds.** Every request through the provider
transport: generation and agent calls, provider embeddings, catalog
fetches and `Test`. Embedder downloads and the Hugging Face metadata
requests stay out; their failures reach the Logs tab. The Source
filter lists the buffer's sources, one per provider, by name.

### Cluster B adversarial pass

- **Load-bearing: only the narrative call streams.** Verified:
  `streamText` is called only from `lib/pipeline/definitions/per-turn.ts`;
  every other caller uses the structured or text generate paths, which
  capture their bodies on native through the consume-and-rebuild branch
  of `lib/ai/transport/fetch.ts`.
- **The transport is the one sink writer.** Verified: `beginCall` is
  called only from `createFetchWithCapture`, and every caller passes
  `provider:<id>` (`lib/ai/providers.ts`, `lib/ai/catalog.ts`).
- **A per-slot note on a request that never had a body.** A `GET` or
  `HEAD` request carries none (`captureRequestBody`), so its request
  slot shows no note after eviction; the sink keeps one
  `bodiesEvicted` flag, so the method is what tells the slots apart.
- **The log kinds.** Verified: `pipeline.phase_exception` and
  `pipeline.run_aborted` exist (`lib/pipeline/runtime/orchestrator.ts`);
  observability's inventory lists the second only. Slice 7b.1 adds the
  write fields to that inventory, per its own canon list.
- **Assumed:** that SQLite's text is the same on desktop and Android;
  Slice 7b.1's first task captures both.
- **Assumed, not hit today:** a bodyless `POST`, or a response with an
  empty body, would show an evicted note for a body it never had, since
  the sink keeps one flag and only `GET` and `HEAD` are told apart. The
  provider transport's `POST`s always carry a body.
- **`subsystem` is live.** Two call sites set it and the reader reads
  it; what's missing is a log entry carrying it, which is what the
  triage line asks to settle.

### Cluster B integration plan

- `docs/generation-pipeline.md` → Fatal error categories: the
  `action-layer` type comments; a "failed write's fields" paragraph
  replacing the mapper sentence and the UI claim.
- `docs/observability.md` → `httpCallSink`: the intro (the provider
  transport, what stays out), `source`, `bodyCaptured` on the type and
  on `completeCall`; Streaming (the native path).
- `docs/ui/screens/diagnostics/diagnostics.md`:
  - Tab 2 → Detail-pane composition: the mobile exception to "already
    in Calls".
  - Tab 3 → Row shape (the muted duration), Row expansion (the
    not-captured state; per-slot evicted notes), Filters (Source).
- `docs/parked.md` → streamed response bodies on native: points at
  canon.
- `docs/implementation/triage.md`: `phase-logic`'s structured fields.
- `docs/ui/screens/diagnostics/diagnostics.html`: run summaries in the
  turn tree (`#44–47`, `ch. 3`, `ch. 3 · re-run`, `closing…`); a
  main-process row in Logs; Tab 3 modes for the evicted and
  not-captured expansions.
- Housekeeping: the 7b followup removed (resolved), the probe-design
  followup's pointer reworded; Milestone 7b's C1 (both marks), C8 and
  Open questions marked landed; Slices 7b.1 and 7b.4's gate lines, and
  7b.4's expansion bullets and checks 21 and 36 for the per-slot notes
  and the duration.
- No renames, no new pattern adoption.
