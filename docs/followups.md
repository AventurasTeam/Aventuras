# Follow-ups

Top-level ledger of **active** outstanding items — design questions
or work the current milestone (v1) needs answered, or that block
other v1 work. Resolved items are **removed** (not crossed out); the
commit that resolves an item carries the resolution narrative. v1 work
held for the end of the cycle sits under
[Tuning and play testing](#tuning-and-play-testing).

Items confirmed for a future milestone or parked indefinitely
pending signal live in [`parked.md`](./parked.md). Movement between
the two files is normal as scope clarifies; see
[`conventions.md → Followups vs parked`](./conventions.md#followups-vs-parked)
for the placement rule.

## Data-model

- **Window-level token accounting and classifier prompt budget (M7.2).**
  [`retrieval.md → Structural floor takes budget first`](./memory/retrieval.md#structural-floor-takes-budget-first)
  wants floor, overhead reservation, and retrieval budgets derived from
  the per-model context window, while Story Settings currently exposes
  five plain number inputs with no link to the window and retrieval runs
  before Liquid renders prompt scaffolding. Beside it, the periodic
  classifier's entity, happening, and relationship lists grow unbounded
  beyond `classifierWindowMaxEntries`
  ([`architecture.md → Settings`](./architecture.md#settings-strict-types-defaults-at-load),
  [`classifier.md → Failure policy`](./memory/classifier.md#failure-policy)).
  Design the window-derived retrieval budget contract, pre-assembly
  overhead estimation, and classifier prompt budget ahead of M7
  planning. Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **`Regenerate summary` pipeline and lifecycle contract (M7.2).**
  [`chapter-timeline.md → Per-card actions`](./ui/screens/chapter-timeline/chapter-timeline.md#per-card-actions)
  names `Regenerate summary` (shipped disabled in Slice 5.7), but canon
  defines no pipeline kind, concurrency gate (the Edit restrictions list
  omits it while the wireframe draws it live mid-run), cancel behavior,
  toast, delta source, undo/redo semantics, or behavior for chapters
  closed in parts. Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Chapter-close `single` conversation and `shared` tools drivers
  (M7.1).** `closeConversation` and `closeTools`
  ([`chapter-close.md → Conversations`](./memory/chapter-close.md#conversations))
  sit on `ModelSettings` and surface in M7.1's profile editor and story
  overrides, but M5 ran `split` and `separate` only. Settle what the
  `single` driver does when it outgrows the context window and how the
  read check after that behaves. Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Non-embedder retrieval failure capture taxonomy (M7.3 / M7.5).**
  `runRetrieval` captures only `VectorInvariantError` because
  `failure_reason` is coupled to `EmbedderErrorKind` (the IPC envelope
  tag), so SQLite, vec0, IPC, and ranker faults rethrow before capture
  ([`probe.md`](./memory/probe.md)). Design a separate capture-failure
  taxonomy threaded through `RetrievalPartial` plus capture-then-rethrow
  semantics. Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Electron main-process unhandled-rejection and IPC observability emit
  path (M7.3).** Main owns SQLite and the local embedder, has no
  `process.on('unhandledRejection')`, and cannot write to the renderer's
  diagnostics store directly. Design the main-to-renderer IPC emit
  contract anticipated by
  [`observability.md → Cross-platform`](./observability.md#cross-platform).
  Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Provider detected-value staleness, explicit-`false` overrides, and
  failure-entry model target (M7.1).** Three coupled provider-metadata
  contracts before M7.1's providers tab: settle when endpoint edits or
  catalog refreshes drop cached detected `n_ctx` and `toolCalling: false`
  ([`architecture.md → The window figure`](./architecture.md#the-window-figure));
  canonize storing explicit `false` when disabling a detected capability
  flag so refreshes do not re-enable it; and extend
  [`data-model.md → Entry metadata shape`](./data-model.md#entry-metadata-shape)
  to persist the model target on failure entries and cut-off marks so
  `Set window` works across turn, pass, and close failures and the
  [truncation toast](./architecture.md#truncation-cross-check) names the
  provider. Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Pass vs attempt timeouts, reconcile embed timeout, and per-provider
  embed token budget (M7.1).** Today a classifier or close pass arms its
  whole-pass timeout with the same value as each attempt's timeout, so
  timeout retries never run; reconcile's description embeds have no
  timeout ([`classifier.md → Failure policy`](./memory/classifier.md#failure-policy));
  and provider embed batches split at 2,048 rows with no per-provider
  token budget. Design the timeout hierarchy and per-provider embed
  token limit. Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Matryoshka user-assertion contract and dim ladder (M7.1).** MRL
  support cannot be safely probed over OpenAI-compatible endpoints.
  Design the manual override and user-supplied dim-ladder contract
  (replacing the hardcoded `[512, 1024, 2048]` fallback) and whether a
  rank-preservation sweep sits beside it as user-facing evidence
  ([`retrieval.md → Capability flags`](./memory/retrieval.md#capability-flags--provider-side)).
  Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Local embedder custom-import manifest, missing-files health, and
  custom-model dim source (M7.1).**
  [`model-management.md → Custom file import`](./memory/model-management.md#custom-file-import)
  specifies three files while desktop's transformers.js requires
  `config.json` (native may not); `resolveEmbedderConfig` never checks
  on-disk files
  ([`model-management.md → Removal`](./memory/model-management.md#removal)),
  allowing the non-dismissible swap-resume dialog to trap the user with
  no failure reason; and `InstalledModelInfo` carries no dim for custom
  imports. Settle the manifest, health pre-flight, and dim-source
  contracts. Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Memory Probe `structural_floor` source field and `CAPTURE_VERSION`
  bump (M7.5).** `structural_floor` rows carry only
  `{ target_kind, target_id, tokens }`, so the Selected tab cannot split
  "Their factions" and "Held and loose items" from in-scene entities
  ([`memory-probe.md → Selected tab`](./ui/screens/memory-probe/memory-probe.md#selected-tab)).
  Spec the `source` field and `CAPTURE_VERSION` bump. Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Per-template vs per-group `required` variables in
  `templateContextMap` (M7.2).** `templateContextMap.ts` currently
  declares `required` per group, falsely promising `entries`, `mode`,
  `lead`, and `narration` to chapter-close tasks and metadata merge
  templates that never receive them. Settle the registry shape before
  M7.2's Pack tab exposes it
  ([`architecture.md → Variable registry`](./architecture.md#variable-registry-for-the-prompt-editor)).
  Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

## UX

- **Diagnostics delta log: remaining tables' diff prose and `All
branches` duplicate-id shape (M7.3).** Specify diff-cache prose for
  tables only Diagnostics lists (`story_entries` including whole-prose
  edits, `chapters`, `translations`, `branch_era_flips`,
  `entry_assets`) plus sideless prose for `character_relationships`
  ([`architecture.md → Delta history diff resolution`](./architecture.md#delta-history-diff-resolution),
  [`world.md → Change prose`](./ui/screens/world/world.md#change-prose));
  and specify row identity and branch attribution in `All branches`
  scope, where copied pre-fork deltas share a `delta.id`
  ([`diagnostics.md → Tab 5`](./ui/screens/diagnostics/diagnostics.md#tab-5--delta-log)).
  Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Diagnostics `HTTP_CALLS_CAP` sizing and close turn-capture anchor
  (M7.3).** Decide `HTTP_CALLS_CAP` (currently 200 vs 168 calls per
  part on a 7-task close) against the memory ceiling and define the
  close capture's `beginTurn` anchor and `ch. 3` run summary shape for
  [`diagnostics.md`](./ui/screens/diagnostics/diagnostics.md). Lifted
  from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Provider deletion impact on story model overrides (M7.1).** Decide
  whether the provider-deletion confirm-with-impact dialog counts
  stories whose overrides name the deleted provider (canon currently
  says it does not:
  [`app-settings.md → Provider menu`](./ui/screens/app-settings/app-settings.md#provider-menu-),
  [`story-settings.md → Models tab`](./ui/screens/story-settings/story-settings.md#models-tab--overrides-only)).
  Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Accent override `--landed-tint-share` mix space and derivation
  (M7.1).** Gamma-encoded vs linear RGB mixing each fail the OKLab ΔE
  4.7 floor on opposite modes (light vs dark). Settle the mix space in
  [`color.md → Accent-derivation algorithm`](./ui/foundations/color.md#accent-derivation-algorithm)
  and JS derivation of `--landed-tint-share`
  ([`tokens.md → Color slots`](./ui/foundations/tokens.md#color-slots)).
  Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Story Settings → Memory embedder block vs canon (M7.2).**
  Reconcile the shipped `MemoryPanel` (unconditional stale count, raw
  model id, `Reindex now`) against
  [`story-settings.md → Memory tab`](./ui/screens/story-settings/story-settings.md#memory-tab)
  (gated Embedding status section, rich display fields, no `Reindex
now`). Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **Memory Probe Queries-tab redundancy threshold and out-of-range
  rendering (M7.5).** Settle the warn threshold left unset in
  [`memory-probe.md → Queries tab`](./ui/screens/memory-probe/memory-probe.md#queries-tab)
  and the rendering rule for out-of-range `redundancy` / `redundancy_k`
  values. Lifted from
  [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  2026-11-26.

- **M7.1 / M7.2 small settings and UX rulings.** Eight quick
  single-decision items to settle before M7 promotion:
  - Compact-density 44 px phone touch floor on `Chip` and `IconAction`
    ([`touch.md`](./ui/foundations/mobile/touch.md)).
  - App Settings `default_calendar_id`: seed a built-in default vs
    require an explicit pick.
  - Independent date-time format setting vs parking it
    ([`calendar-systems/spec.md`](./calendar-systems/spec.md)).
  - App Settings key and placement for the chapter-close lore cap of 3
    ([`chapter-close.md → 3a`](./memory/chapter-close.md#3a--lore-creation)).
  - App Settings Data tab backup/restore invocation seam vs stubbing
    ahead of M9.3.
  - Story Settings mode switch: whether switching mode re-seeds
    composer defaults such as wrap POV
    ([`story-settings.md → Generation tab`](./ui/screens/story-settings/story-settings.md#generation-tab--definitional-fields--authoring-aids)).
  - Classifier status block and close-failure toast wording ("It runs
    again before your next turn") plus unifying prefixed vs bare
    `lastError`
    ([`classifier.md → Status block`](./memory/classifier.md#status-block)).
  - `ProviderModelPicker` broken-state scroll wording ("scoped to" vs
    scrolled or filtered)
    ([`provider-model-picker.md → Trigger`](./ui/patterns/provider-model-picker.md#trigger)).
    Lifted from
    [`roadmap.md`](./implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
    2026-11-26.

- **Measure the encoder build and a CJK count on a phone.** Slice 5.1
  measured the build on an x86_64 emulator's debug build, 942 to 1,325 ms
  during the open
  ([Slice 5.1 → Implementation notes](./implementation/milestones/05-chapters-chapter-close/slices/01-token-measure.md#implementation-notes)).
  A tap during it is queued, not lost: in three cold opens a Back tap ran
  23 ms after the build ended, so it waits out what's left of it. Text
  entry during the build is untested. On the same device a count of
  40,000 characters took 35 ms of English, 591 ms of Chinese and 2,088 ms
  of Japanese, on the JS thread, and the prompt is counted on every model
  call. A real phone on a release build is unmeasured.
  [Slice 5.5b's per-step measure](./implementation/milestones/05-chapters-chapter-close/slices/05b-identity-threads.md#per-step-count-measure),
  pending on the Fold's release build, times a close's per-step counts
  there in English and Japanese, which answers part of it, not the build.
  Raised 2026-11-01
  by Slice 5.1, moved here 2026-11-02 by its closing review, which added
  the tap and CJK numbers.

- **TalkBack can't reach the reader document on Android.** On the
  Fold's release build with Samsung TalkBack, swiping skips from the
  reader's top bar to the composer, and touching the story text plays
  only TalkBack's "nothing here" sound, so a screen-reader user can't
  read the story. The rows are in the accessibility tree: a compressed
  `uiautomator dump`, which keeps only nodes important for
  accessibility, holds all 138 text nodes of a 50-row slice. The
  document is `react-native-webview` 13.16.0 under expo-dom, mounted
  with `scrollEnabled: false` and scrolling in its own DOM scroller; the
  jump veil renders nothing while idle, so it doesn't cover it. It
  worked on this device on 2026-07-19
  ([`reader-document.md → Validation record`](./ui/patterns/reader-document.md#validation-record),
  item 9: traversal walked from the chrome into the surface, and
  explore-by-touch worked), so this is a regression since. The mount's
  props, `expo`, `react-native` and `react-native-webview` are the same
  as then. Cause not found. Last seen working at `ae316a2e9` (#371);
  seen failing on a release build of `bc1785a78`, on the sliding reader
  window's branch (#752). Check `f5366181b`, that branch's base on main,
  first: if it fails there too, #752 isn't the cause. #752 doesn't
  change the mount or the WebView's props (read from its diff). Not
  tried with Google's TalkBack or on an emulator. Once TalkBack reaches the
  document, check that its linear navigation extends the slice at the
  bottom shimmer, which that PR's acceptance asked for and couldn't run.
  Raised 2026-11-16 by its Fold session (developer decision).

- **A store change's host cost grows with the loaded window.**
  The reader's document renders a capped slice, but the host still works
  over the whole loaded window on every store change: the route,
  `useBranchWorldTime`, `useStoryPlace` and `useRowSignals` each copy,
  filter and sort the entries store. A fresh open loads about 50 rows; a
  far jump or reading back grows the window, and it stays grown until
  the reader reopens. On the Fold's release build with
  `pnpm db:seed:long`, a reply's end held the host for two changes (the
  saved row replacing the stream card, then the next update) with
  nothing emitted in between: about 1.1 to 1.2 s each on the 60-chapter
  window grown to its first row (7,943 rows), about 0.4 s at 20 chapters
  (2,659 rows), about 0.2 s on a fresh window at 60 chapters. The
  streamed text itself painted with no gap over 160 ms at either size.
  The split of that time between the four copies and the rest of the
  host's work isn't profiled. A chapter close writes its stamps as one
  group, whose store patches go out in one synchronous loop, so it should
  cost about one change; if the time is paid per store write rather than
  per render, a close on that window pays it about 133 times. Owed closes
  run before a turn, so a long story reaches this without a manual close.
  **Revisit signal:** the first close measured on a grown window
  ([Slice 5.10's grown-window close measure](./implementation/milestones/05-chapters-chapter-close/slices/10-two-starts.md#grown-window-close-measure)),
  a user noticing the pause, or a story long enough for it to pass about
  2 s. Routed from the sliding reader window's Fold measure, 2026-11-16
  (developer decision).

  The revisit signal fired at that measure on 2026-11-18. One close on
  the 60-chapter window grown to its first row, on the Fold's release
  build (`470e8956b` with the measure's temporary marks), held the JS
  thread 1,290.5 and 1,133.8 ms in two runs against 5.2's 500 ms bar,
  the close taking 1,799.0 and 1,436.3 ms; the reader document's longest
  paint gap was 77 and 50 ms. Logcat places each stall between the
  metadata call's reply and the agent's first tool call, where the close
  writes its row and stamps as one group: about one change, as estimated
  above, not 133. A close on a fresh window wasn't measured. Moved here
  from `parked.md` by the developer, 2026-11-18, with no fix in Slice
  5.10.

## Tuning and play testing

v1 work held for the end of the cycle, once every base system is
online and real stories exist to measure against: the polish era of
the roadmap's
[sequencing thesis](./implementation/roadmap.md#sequencing-thesis).
Unlike [parked-until-signal](./parked.md#parked-until-signal) items,
these will be done; they wait because tuning earlier tunes against
systems still changing. Their instruments land first: the
[memory probe](./memory/probe.md) (M7.5) and the per-turn token
breakdown under [UX](#ux).

- **Play-check entity state in prompts.** Entity state reaches every
  generation prompt
  ([`architecture.md → Entity state on the template surface`](./architecture.md#entity-state-on-the-template-surface)),
  and nobody has played it. Four assumptions ride on the model: the
  writer restates a visual category rather than appending to it, keeps
  to the word bound
  ([`piggyback.md → Trailing block format`](./memory/piggyback.md#trailing-block-format)),
  isn't pulled into bringing on stage the characters whose full rows
  sit elsewhere, and, in the fallback, doesn't read a character the turn
  names as present
  ([`piggyback.md → Fallback classifier context`](./memory/piggyback.md#fallback-classifier-context)).
  The visual-cut warning measures the first two; only play shows the
  last two. The shortfall warning measures one more: that the writer
  moves no more of a stackable than its payer holds. Raised 2026-10-19
  by the entity-state implementation. The AI writer map adds more
  riding on the models: the per-turn writer writes a condition only
  when the prose changes it, puts `top` only where nothing could
  contain a place, and puts an item down only when it stays there at
  the turn's end, since a drop records where the item ends up; a pass
  tells a reveal from an alias and a return from a memory.

  A pass's parse rate under the larger schema held on the seed
  (2026-10-26, a local Gemma 4 26B A4B on `br_hero_main`: 20 of 20
  first-attempt parses with mentioned places off, 19 of 20 with them
  on, the miss a JSON syntax slip a parse retry recovered), but a
  played story's longer replies are untested. That run's probe still
  read a reply the server cut off and `jsonrepair` closed as a parse,
  which setting no max output made unlikely, not impossible; the
  probe now counts cut-offs, so a re-run tells them apart. A pass
  whose reply won't parse fails a Send rather than costing memory, so play re-runs
  `pnpm probe:classifier` on a played branch, with `PROBE_MAX_OUTPUT`
  at the classifier profile's max output
  ([`testing.md → Real-provider checks`](./testing.md#real-provider-checks)),
  and splitting the pass into two calls is the remedy if the rate
  falls. A parse proves only the reply's shape, so play also checks
  that replies fill the schema's new fields.

- **Retrieval tuning.** The ranker's defaults are starting guesses:
  decay rates (`λ_type`), MMR diversity (`λ_div`), the similarity
  thresholds, `kw_boost`, `τ_revive` and the per-query weights,
  calibrated against the
  [scale-assumed pool sizes](./memory/retrieval.md#scale-assumptions)
  with the memory probe as the instrument. The per-type budgets
  (`stories.settings.retrievalBudgets`, entities 1200) are
  placeholders, expected to rise severalfold. Entity rows now carry
  their state
  ([`retrieval.md → Token estimation`](./memory/retrieval.md#token-estimation)),
  so at the default a fully described character can outgrow the whole
  entity budget, which budget fill skips permanently
  ([`retrieval.md → Budget-fill termination`](./memory/retrieval.md#budget-fill-termination)):
  the characters a user invested in most become the ones retrieval
  can't seat. The budgets can rise now that the
  [context window check](./architecture.md#model-context-window)
  refuses a prompt over a known window rather than sending it, and the
  [truncation cross-check](./architecture.md#truncation-cross-check)
  flags a server that cut one; until the
  [window-relative accounting](./memory/retrieval.md#structural-floor-takes-budget-first)
  fits a prompt to the window, a story whose prompt outgrows it stops
  its turns where the window is known or the server rejects the prompt,
  and is cut silently, with a warning toast, where neither holds. The
  [Tier-2 knob surface](./parked.md#tier-2-retrieval-ranker-knob-tuning-surface)
  waits on these defaults settling. Raised 2026-10-19 by the
  entity-state design (the budgets).

- **Decay against the chapter-match boost.** The ×1.3
  [chapter-match boost](./memory/retrieval.md#chapter-match-boost-on-happenings)
  multiplies a score after decay, so it can't seat an old row: on the
  default ranker an unpinned happening alone in its pool seats through
  a matched chapter up to 9 chapters old at similarity 0.3, 13 at 0.4
  and 16 at 0.5 (5, 9 and 13 without the boost). Past that only the
  [high-similarity bypass](./memory/retrieval.md#high-similarity-bypass--revival-of-decayed-memories)
  at 0.85 revives it. That is canon working as written on guessed `λ`
  values; play tells whether a matched chapter should reach further, by
  boosting before decay or by a larger factor. Raised 2026-11-13 by
  Slice 5.9's planning, when `chapters_old` came live.

- **A close's pin raise step.** The Awareness task raises a pin by at
  most 0.2 a close, never straight to 1
  ([3d](./memory/chapter-close.md#3d--awareness-pin-tuning)): the
  prompt asks for it and `set_pin` refuses a bigger raise. No later close
  can lower a frequent row's pin, so play tells whether 0.2 lets a
  load-bearing row climb fast enough while a one-chapter spike fades.
  Developer decision 2026-11-14, from 5.9's Awareness review.

- **3e's thresholds don't fit every embedder.** On the dataset chapter
  with `Xenova/all-MiniLM-L6-v2`, which
  [`retrieval.md`](./memory/retrieval.md) names the mobile default, 3e
  found 0 clusters: 36 happenings, 630 pairs, and a highest cosine of
  0.732, short of the 0.80 bar canon sets. The best pair inside the
  distance and cast gates reads 0.701. The Spy-glass (0.709) and
  Dr. Livesey (0.697) near-duplicates sit 6 entries apart, so the
  distance gate drops them too, and the next in-gate pair, 0.590, is
  likely distinct. So 3e doesn't fire on MiniLM today. One global cosine
  can't fit every embedder; a per-embedder threshold, for instance one
  the embedder's registry entry carries, is the likely shape. Play
  measures EmbeddingGemma on the same chapter and re-tunes both gates
  (cosine and distance) on real stories. One scratch probe with the
  cosine bar lowered to 0.55 found a single cluster, the two halves of
  Captain Smollett's cabin meeting (same cast and knowers, neither common
  knowledge); the dev model read both turns and merged them with a
  composite description, and the merge landed. So `merge_happenings` and
  the Happenings prompt work on the dev model, but the keep-apart rule
  for differing knowers has met no real case yet. Developer decision
  2026-11-14, from Slice 5.9's probes.

- **Which embedders are the floor and the standard.** The dev
  embedder, `Xenova/all-MiniLM-L6-v2`, is today's mobile default
  ([`model-management.md`](./memory/model-management.md)), and on it 3e
  finds no clusters (the entry above). The developer is considering
  treating that tier as the absolute floor, the way the dev model is
  the classifier's floor, with EmbeddingGemma as the standard, and
  possibly replacing MiniLM with another small embedder. Thresholds stay
  per embedder whichever way it goes, since each model spreads cosines
  differently, and the floor has to separate clear duplicates at some
  threshold or 3e stays off there. A first measure costs little: the
  dataset chapter's three near-duplicate pairs (the two halves of
  Captain Smollett's cabin meeting, the Spy-glass pair, Dr. Livesey) and
  the distinct pairs near them, embedded by EmbeddingGemma and two or
  three small candidates, show how cleanly each model separates them. A
  swap also re-embeds every story on the new model, and a larger model
  costs Android download size and memory. Raised 2026-11-14 by the
  developer, after Slice 5.9's 3e probes.

- **User threads never decay.** A thread the user created, or one the
  user resolved or failed, carries no `resolved_at_entry_id` and never
  decays: the [authorship contract](./data-model.md#authorship-contract)
  keeps entry refs AI-only. If real stories show such threads crowding
  retrieval, their age can come read-side from the delta log, from the
  entry at the user's status-change delta's `log_position` (a user's
  thread edit logs a null `entry_id` but a log position). That keeps
  the contract but costs a delta-log read per thread candidate per
  turn. The developer accepted the edge 2026-11-13.

- **Prompt tuning.** Once the prompt content pass has every input in
  the prompts, play tunes their wording for the writing itself: the
  narrator's narrative writing, prose and behaviors. The
  narrator's output-format line also left the end of the prompt for
  the system half, unmeasured; tuning checks where it reads best.
  Raised by the developer 2026-10-25, split from the prompt content
  pass. The lead marks' wording and the third-person rule for chapter
  summaries and happening descriptions are bundled defaults too
  ([`architecture.md → System and user halves`](./architecture.md#system-and-user-halves)):
  play checks the narrator never copies a mark into its prose, and
  whether other AI-written text (entity descriptions, traits, lore,
  threads) ever turns up in "I" and needs the same rule (added
  2026-11-17 by the lead-per-entry design). Read literally, the lead
  lines' clause "except where a turn names another" doesn't cover a
  mark that names no lead, a character since deleted or a run with no
  lead; the mark line says whose "I" it is from there, and play checks
  whether a model still credits those turns to today's lead (added
  2026-11-25 by Slice 6.9's review). Slice 6.9's probes left these
  unmeasured: the narrator's reading of the marks, the close's marks and
  its `read_turns` note, and the part and merge calls' summary rule; its
  `switch` window ran before the classifier's sentence took its final
  place. That placement costs one to three runs in twenty on five
  `learning` and two `recounted` checks, none at p below 0.5
  ([Slice 6.9's Implementation notes](./implementation/milestones/06-branches-diff-cache/slices/09-lead-in-prompts.md#implementation-notes);
  added 2026-11-26 by Slice 6.9's slice review).

  Two more placement questions wait on the same measurement: whether
  the wizard's shared macros split into an output contract and the
  grounding that changes as the user fills the wizard in, giving its
  templates a system half; and whether the blocks a user half keeps
  only because they point at its content by position (the ID
  instructions, the state and suggestion emission) move to the system
  half, caching about 1.5k tokens a turn but taking a format directive
  from the end of the prompt, where models follow it best. Play also
  checks the content pass's rules hold: the narrator keeps to the
  lead's attempt and to what each character knows, chips keep their
  voice, and the classifiers don't record a direction as something
  that happened. Added 2026-10-29 by the content pass's design. It
  also watches for the narrator writing a `<user_turn>` of its own,
  copying how its history marks the user's turns; if one shows, the
  reply is stripped of it or told not to (added 2026-10-30 by the
  content pass's implementation).

- **Which way piggyback defaults.** Piggyback is the user's switch and
  ships off
  ([`piggyback.md → When piggyback fires`](./memory/piggyback.md#when-piggyback-fires)),
  because nothing has measured it: the one data point, Gemma 4 E4B in
  April 2026, predates the block's transfers, drops, conditions, visual
  changes and creates, and the classifier probe's parse rates measure the
  fallback's JSON, not a tagged block at narrative temperature. Play
  turns piggyback on in played stories, on the dev model and a sample of
  hosted ones, and reads the
  [piggyback record](./memory/classifier.md#piggyback-record) for the
  parse rate, and whether it falls as a story's context fills. It also
  reads the prose under the fold, the
  [narrative-quality risk](./parked.md#narrative-quality-empirical-risk-under-suggestion-fold)
  parked until this signal. Then it sets the shipped default, and tunes
  the record's window of 20 turns. Raised 2026-11-17 by the
  piggyback-switch design.

- **How many keywords a row may hold.** A model's keyword lists have
  no count bound, only a term-length one
  ([`retrieval.md → Keywords schema`](./memory/retrieval.md#keywords-schema)):
  the classifier's creates and appends, and the close's `set_keywords`,
  `create_lore` and `update_lore`, land every term they send. Retrieval
  already bounds what keywords cost injection
  ([`Keyword injection budget`](./memory/retrieval.md#keyword-injection-budget)),
  but every entity's keywords render in each periodic pass's Known
  entities and in the close's upkeep rows, so a list that only grows
  grows those prompts. Chapter metadata caps its browse keywords at 8
  (`CHAPTER_KEYWORDS_MAX`). A starting guess to test is 50 terms a row,
  the classifier dropping the overflow and a close refusing a longer
  list only when it is longer than the stored one, as the soft caps do
  ([`data-model.md → Soft caps + compaction discipline`](./data-model.md#soft-caps--compaction-discipline)).
  Play on long stories shows whether lists grow that far. Split
  2026-11-15 from a triage entry raised in 5.8's reviews, whose length
  half landed; developer decision.

- **Judge the classifier's descriptions.** A happening's description
  is the story's memory of the scene, recalled later as fact, and the
  evaluation set's checks look for the facts a reply must hold but
  can't see one the prose never had. A judge reads every description
  against the turns instead: `pnpm judge:classifier` writes its blind
  input from probe runs, with the judge's instructions beside it
  ([`testing.md → Real-provider checks`](./testing.md#real-provider-checks)).
  On the evaluation set the prompt, judged before its last two changes,
  invented or got wrong 3 to 5 claims in 60 replies on the dev model,
  besides one misread no rule reached: "her cupbearer ran the same night" told as Tam Rook's death,
  which no other model sampled makes. The set's windows are four
  hand-written turns; a played story's windows run longer, recount more
  and carry a larger cast, so play judges the descriptions of passes
  over played branches. The probe's branch mode saves nothing yet, so
  judging a played branch first needs it to save the window's turns and
  each reply as read, as eval mode does. Whether a judge runs by hand,
  an agent given the instructions, or as a probe step calling a judge
  model is open. Raised 2026-10-29 by the classifier prompt's tuning.

- **Tune the close's agent.** Nothing has measured the agent at size.
  The design's tests used a chapter of about 100 words, five tools and
  three tasks; a real close has 24k tokens, seven tasks and up to six
  tools a task, and only played stories have such a chapter. Play tunes
  the task prompts on the dev model through `pnpm probe:close`, as the
  classifier's were through its probe. It also measures what the design
  left open:
  - whether the agent keeps to the rules at full size, and how many
    steps a task takes against its budget of 64;
  - reasoning spirals: one prompt shape sent the dev model through its
    whole output limit in 7 of 14 runs, with no known cause, so the 16k
    bound and the prompts both need a measure;
  - a rule refined in a later part, which landed as a second lore row in
    3 of 10 runs that dropped reasoning, and needs repeating with it;
  - the profile switches on a few models: whether a list of 17 tools
    costs a weak model what fewer tools are said to save, and whether a
    single conversation does better anywhere;
  - part size, half the window, and how a chapter cut in parts reads;
  - servers that take the tool list and ignore it;
  - the ledger's "Writes so far" lines, which name delta paths
    (`state.traits`, `state.parent_location_id`, in
    `close-agent/ledger.ts`) where the task templates name the tool's
    arguments (`traits`, `parent`), leaving the model to join the two;
    naming each by its argument is a per-tool map in `ledger.ts`
    (routed from triage 2026-11-14).

  Play tunes the metadata prompt too, outside the agent. It has four data
  points. Two are in
  [Slice 5.2's Implementation notes](./implementation/milestones/05-chapters-chapter-close/slices/02-first-chapter.md#implementation-notes):
  one dev-model close told its summary in the second person against
  first-person narration, and one of fifteen ran away to 39,689 output
  tokens with no max output set and failed (the developer keeps the
  profile without one). The second-person summary was judged against
  a rule that told the summary in the narration's person, with no lead
  or narration in the close's context; summaries are now told in the
  third person with both in context
  ([`chapter-close.md → Phase 2`](./memory/chapter-close.md#phase-2--chapter-metadata)),
  so play checks that rule holds instead. The third is
  [Slice 5.5b's per-step measure](./implementation/milestones/05-chapters-chapter-close/slices/05b-identity-threads.md#per-step-count-measure)
  (2026-11-09): a dev-route close on Gemma4-26B-A4B-QAT-MTP ran away to
  39,655 output tokens in the metadata call and failed. The fourth is
  [Slice 6.9's close probe](./implementation/milestones/06-branches-diff-cache/slices/09-lead-in-prompts.md#implementation-notes)
  (2026-11-25), on the dataset told in the first person: summaries in
  the first or second person went from 8 of 8 completed runs to 0 of 10
  once the lead, the narration and the third-person rule were in
  context, and two of the ten runs before ran away in the metadata call
  (39,642 output tokens) and failed.

  Raised 2026-10-31 by the chapter-close agent design.

- **The dataset chapter's bare profiles.** The Treasure Island seed's
  characters, as the classifier wrote them and before Slice 5.5b's
  refresh, are nearly bare: of 25, the most traits on a live one is 4,
  no live one holds a drive, only the retired Pew holds a `voice`, and 8
  have no description, Captain Smollett among them. The periodic
  classifier created 24 of them, so whether that is the book's shape, a first
  chapter that shows little of most of its cast, or the classifier
  writing thin first profiles is open. Play testing tells, on a played
  story's passes. Meanwhile a close is measured on the seed with
  [its test overlay](./testing.md#the-dataset-seed). Raised 2026-11-09
  by Slice 5.5b's planning.

- **World's "stale active" surface.**
  [`chapter-close.md → Phase 4`](./memory/chapter-close.md#phase-4--lifecycle-review)
  puts a character far past `lastSeenAt` in the World panel as "stale
  active", derived with no schema column. `world.md` has no such surface,
  "far back" needs played stories to define, and a close doesn't produce
  it. Moved out of M5 at its promotion, 2026-11-01.

- **A list joined with commas into one entry.** The close's Identity
  tools read a list leaked into one entry as the entries it holds: an
  entry that parses as a JSON string list (the shape the dev model leaked
  in 5.5b's measure, plus its backslash-escaped, bracketed,
  pretty-printed and trailing-comma variants) and a line-separated list.
  A list joined with plain commas or semicolons ("brave, honest, loyal,
  ...") still lands as one entry, as sent, so it passes the soft cap. It
  isn't split, because that would break legitimate entries like
  "quick-witted, if rash"
  ([the slice's note](./implementation/milestones/05-chapters-chapter-close/slices/05b-identity-threads.md#implementation-notes)).
  Watch for it in play testing, and decide on a rule (refusing an entry
  that reads as a list, for example) only if it shows up. Developer
  ruling, 2026-11-09. Review probes found one more shape the read
  misses: a single-quoted list (`['brave', 'wary']`) lands as one entry,
  as sent, so it passes the soft cap; split over lines, it lands each
  item with its quotes (`'brave'`, `'wary'`), counted right but quoted.
  Converting its quotes would break an apostrophe like "won't back
  down", so it's handled the same way: watched in play testing, with a
  rule only if it shows up.

- **The close's writes at the capability floor: invented facts, malformed
  batches, and sampling.** 5.5b's measure on the dev model (Gemma 4
  26B-A4B, ten closes of the Treasure Island chapter) held the bar, but
  its transcripts show work for prompt tuning, not a code fix:
  - Facts the cited turns don't show landed: Pew called "one-legged",
    Supervisor Dance given Dr. Livesey's "a gentleman and a
    magistrate", Billy Bones' drives replaced by one no turn shows, and
    "The August deadline" resolved or failed early in runs 3, 5 and 10.
  - Every Identity first step that skipped its thinking and sent a
    batch of calls had malformed arguments (6 of 6): lists sent as
    strings, `turns` padded with `true`, an escaped array landing as
    one entry.
  - The close's tool steps send no temperature, so the dev server
    samples at its 1.0 with no repeat penalty; all four replies cut
    off at the 8,000-token bound were loops or over-long deliberation.
    Whether sampling feeds these slips is measured under
    the invalid-call entry below, third part.

  The record and the saved conversations are the inputs; see 5.5b's
  measure record in its slice doc. Raised in 5.5b's measure.

- **The close's invalid tool calls: a bounded answer, a list repair, and
  sampling.** Code bounds and a measure, not prompt tuning. The
  developer, on Slice 5.10's run 2: "Let's keep it as A and fix this in a
  followup. The model was also called with temperature 1.0 so that is
  potentially a contributing factor to both." Three parts:
  - **Bound the answer past a size: a verbosity-versus-context
    trade-off.** The SDK answers an invalid tool call itself, and
    `stepMessages` in `close-agent/run-task.ts` hands that answer back
    to the model unchanged: the whole value and one schema issue per bad
    entry. The developer: "the error as it stands today is fine for most
    cases, except when goes wrong like this. So i guess it's a question
    between verbosity and context usage." Run 2 is the case that goes
    wrong: an Identity retry padded `turns` with 1,324 `true` entries,
    its answer came back as a 238,990-character tool result, the next
    step's prompt reached 116,118 tokens, llama.cpp refused it against a
    65,536 window, and the task stopped as `window`. Keep the answer as
    it is when it is small, and bound it only past a size: collapse
    identical issues into one line with their path range (for example
    `turns[6]` to `turns[1329]`: expected string, received boolean) and
    truncate the echoed value. `tool-step.ts` carries the same unbounded
    message in `invalidCalls[].detail`, logged as
    `memory.close_tool_call_invalid`.
  - **Repair string-encoded lists before validation.** The dev model
    sends lists as JSON strings (a traits list arriving as one quoted
    string of an array) and has looped on it: the first probe's run 7
    Identity resent it seven times. The SDK doesn't reject such a call
    outright. `ai` 6.0.193's `parseToolCall` (`node_modules/ai/dist/index.mjs`,
    from about line 3717) calls `generateText`'s `experimental_repairToolCall`
    on an invalid input and re-validates what it returns; `null` keeps
    today's invalid call. `tool-step.ts` passes none. A deterministic
    repair, JSON-parsing a string where the schema expects an array,
    needs no model call. Write the hook against the SDK's exported
    `ToolCallRepairFunction` type and read only `toolCall.input`, not
    `system`, so it ports to AI SDK v7 unchanged but for the option
    name: v7 (7.0.176) makes it stable as `repairToolCall`, keeps
    `experimental_repairToolCall` as a deprecated alias, renames
    `system` to `instructions`, and types the call as
    `LanguageModelV4ToolCall` (v6: `LanguageModelV3ToolCall`). That is
    checked from both versions' type definitions, not their runtime. The
    option is experimental in v6. A v6 to v7 upgrade is wanted at some
    point, outside this item.
  - **Sampling: a question to measure, not a fix.** The close's
    tool-step request sends no sampling parameters (run 2's Identity
    retry request carries only `model`, `max_tokens` 16,384 and
    `tool_choice` `auto`), so the router's server defaults applied. For
    `Gemma4-26B-A4B-QAT-MTP` those are `--temperature 1.0`, `--top-k 20`,
    `--top-p 0.95`, `--min-p 0` and `--repeat-penalty 1.0`; a repeat
    penalty of 1.0 multiplies by one in llama.cpp, so no repetition
    penalty was in effect. The developer names temperature 1.0 a
    possible contributor to both slips: the `true`-padded `turns` (run
    2's Pew call sent six handles, then `true` 1,324 times, and no
    `why`) and the string-encoded lists. A penalty above 1.0 would also
    weigh on the punctuation and handles a tool call repeats
    legitimately, so measure before changing anything. It refines
    the capability-floor entry's third bullet above.

  The record is
  [Slice 5.10's seven-task rerun](./implementation/milestones/05-chapters-chapter-close/slices/10-two-starts.md#seven-task-rerun-on-the-raised-budgets).
  Raised by Slice 5.10's measure, 2026-11-18.

- **Boundary mis-picks at scene breaks.** Boundary shows each candidate
  by its first and last sentences only, and Slice 5.10's runs on the
  dev model missed a scene break two ways. On the shipped prompt, two of
  ten picks took a turn that opens on a new scene (t16, a dated letter),
  one turn late, which puts the scene's first turn in the closing
  chapter. With a one-sentence guard against scene-opening turns (tried,
  then reverted), six of ten took a turn that holds the break inside it
  (t15, which crosses Part Two's opening time skip mid-turn and ends on
  the letter's lead-in colon), and the real break, t14, fell from three
  picks to two. A guard keyed on a turn's opening can't see a break
  inside a turn. The lever to try is candidate display: more of each
  turn, or a marked mid-turn break. The evidence so far is one chapter
  of one novel. The record is
  [Slice 5.10's boundary measure](./implementation/milestones/05-chapters-chapter-close/slices/10-two-starts.md#boundary-measure),
  and the guard's run is in its
  [Implementation notes](./implementation/milestones/05-chapters-chapter-close/slices/10-two-starts.md#implementation-notes).
  Raised by Slice 5.10's measure, 2026-11-18 (developer, "Q12: C").

- **Parked items play gives a signal for.** Each waits on evidence
  only play produces, so play checks them rather than letting the
  signal pass unseen:
  - [Narrative quality empirical risk under suggestion fold](./parked.md#narrative-quality-empirical-risk-under-suggestion-fold)
  - [Split the piggyback switch for `<suggestions>`](./parked.md#split-the-piggyback-switch-for-suggestions)
  - [Recency-bias diversity mitigation for suggestion category mix](./parked.md#recency-bias-diversity-mitigation-for-suggestion-category-mix)
  - [Multi-axis salience](./parked.md#multi-axis-salience)
  - [Prompt-cache optimization](./parked.md#prompt-cache-optimization)
  - [Calibrating the token estimate per model](./parked.md#calibrating-the-token-estimate-per-model)
  - [A limited narrator in second and third person](./parked.md#a-limited-narrator-in-second-and-third-person)
  - [A twin across a placement](./parked.md#a-twin-across-a-placement)
  - [Resuming a failed close](./parked.md#resuming-a-failed-close)
  - [A staged row has no retirement](./parked.md#a-staged-row-has-no-retirement)
  - [A term a surviving turn re-sent can be lost to a reversal](./parked.md#a-term-a-surviving-turn-re-sent-can-be-lost-to-a-reversal)

- **A close's later part can't undo an earlier part's one-way
  write.** On a chapter longer than half the window, each part's
  prose tasks read only that part's turns
  ([`chapter-close.md → Parts`](./memory/chapter-close.md#parts)),
  and nothing tells a task that later parts follow. A thread
  resolved, an entity retired or threads merged in an earlier part
  stay so for the rest of the close: no later part's task is shown
  the row again with a way back, though the review window lists the
  write and the user can undo it. Two candidate fixes, to judge on
  real long chapters: a part notice in the per-part system half
  ("these are turns t6–t12, part 2 of 3; later parts follow"), which
  stays stable across a part's tasks; or a reopen path, later parts
  seeing what this close resolved or retired with leave to set it
  back. The same long chapters should judge the starts' size: on the
  dataset chapter cut at a 40,000 window, part 1's Upkeep start held
  39 rows and 29 happenings and its Lifecycle start 29 rows (part 2:
  20 and 22), with no bound on either, and the close still ran without
  a window stop. The Awareness start, which has no parts, listed 72 rows
  in a 3334-token user half on the dataset chapter (Slice 5.9), with no
  bound either. The metadata merge grows with the part count too (about
  75 tokens a part summary over a 420-token base) with no size check or
  staged merge, so on a small window a very long chapter could fail the
  close at the merge after every part call ran; only near an 8k window
  and a chapter past about 420k tokens. Raised 2026-11-10 by 5.8's
  review; the merge size by its slice review.

  The same long chapters should judge a later part's create closing the
  row to an earlier part. A close's per-part task reads C12 past its
  part's last turn, and a create counts as writing every field, blank
  ones included (`wrotePath` in `lib/actions/delta/user-precedence.ts`,
  through `wroteField`). Upkeep shows a part every live row its prose
  names off the scene (`startUpkeep`), so an earlier part can name a row
  a later part's turn first created and write nothing to it: detail only
  the earlier part's turns hold is lost. Candidate fix: inside the
  later-turn check only, a later part's create counts only for the
  fields it set non-blank; `wroteField`'s create rule stays as it is for
  user precedence. It costs more than it reads: a create delta stores no
  undo payload, so "the fields it set" has to be rebuilt from later
  deltas or the current row. 5.8 records the limit
  ([`chapter-close.md → Tools and writes`](./memory/chapter-close.md#tools-and-writes)).
  Raised in 5.8's slice review, developer decision 2026-11-10; routed
  from triage 2026-11-14.
