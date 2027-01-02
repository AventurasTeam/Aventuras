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

- **App Settings · Memory can't store a native effective-dim default
  on phone.** An absent `default_story_settings.effectiveDim` means the
  platform suggestion
  ([`app-settings.md → Memory`](./ui/screens/app-settings/app-settings.md#memory),
  [`wizard.md → Memory cost — Matryoshka effective dim`](./ui/screens/wizard/wizard.md#memory-cost--matryoshka-effective-dim)),
  and on phone the suggestion is a rung. So a `Native` pick on the
  Memory card's effective-dim row removes the key, the phone wizard
  pre-selects the rung anyway, and the row then shows the suggestion.
  Desktop is unaffected, and each story can still pick native in the
  wizard. Accepted at Slice 7.12's planning (2026-12-16, its D3).
  **Settled by** an explicit stored value for native in
  `default_story_settings`, a data-model change for a design session. Routed from triage 2026-12-20: Milestone 7c's Slice 7c.9 mounts the card unedited, so no planned slice takes it, and Android is a v1 target. Sketch: an explicit native marker in `default_story_settings` only, read before the platform suggestion.

- **A provider story's vector family can still go partly stale after a
  dimension change.** Since the 2026-12-20 triage pass,
  `resolveStoryEmbedder` (`lib/pipeline/definitions/blocking-embed.ts`)
  refuses a turn whose provider dimension (cached or probed) names a
  vec family the story's vectors aren't in, as an embedder failure that
  names re-index. The drain worker resolves without that check, so
  after a `Clear model cache` and a re-probe at another size it can
  write stale rows at the new dimension; once that family holds any
  rows, the resolve check passes and retrieval reads a partly filled
  family. Story Settings · Memory meanwhile reads healthy while turns
  fail (unverified). The check also costs every provider turn and close
  a branches query, a table listing and a `LIMIT 1` per vec family
  table. Sketch: the drain's resolve applies the same family check
  (async, or a cached `storyVectorDims` invalidated on a probe record),
  and Memory's health reads it too. Raised by the same pass's swap
  work, reasoned from the code.

## UX

- **Any throw from boot sends the app to the settings-reset screen.**
  `lib/boot/use-bootstrap.ts:25-27` maps every `runBootstrap` rejection
  to `config-corrupt`, so a bug in boot code outside settings
  (`registerAllDomains`, the pipeline registrations, `wireDrainWorker`
  in `lib/boot/bootstrap.ts`) shows the recovery screen, whose Reset
  erases providers and keys and then reports `ready` for a boot that
  never finished. The settings hydrate and crash recovery catch their
  own errors, so no user action is known to trigger it. Older than
  Slice 7.4, which only made Reset report its outcome. Found at Slice
  7.4's review (2026-12-06). **Settled by** a separate boot-failure
  phase (a retry, not a reset) for throws that aren't the settings
  read. Routed from triage 2026-12-20, needed for v1 with no milestone owning boot. The throw is also silent: `useBootstrap` logs nothing, and a log there would be dropped anyway, since diagnostics read as off until the settings load. Sketch: a boot-failed phase with Retry (safe, since crash recovery and the catalog refresh run once per runtime) and an always-recorded `bootstrap.failed`.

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
  Story Settings · Memory is a second surface (Slice 7c.8, 2027-01-01).
  Entered cold it builds the encoder too. Its headroom estimate took 251
  ms at the median on the emulator for an open chapter of 278 entries
  (in Node two thirds of that is one unbroken stretch). It counts a row whose
  bytes pass its type's budget again each time the tab shows or a run
  ends, also where the row fits: on the desktop, 59 to 102 ms for 200
  lore rows of 594 tokens, 208 to 332 ms for 1,500 happenings under a
  budget of 300. The ranker counts the same rows on every turn with the
  same uncached `countTokens` (`lib/retrieval/run.ts`), so counts kept by
  a row's text would serve both. And as a turn ends with the tab shown,
  the new entry and the settle start an estimate each, the first of them
  for nothing.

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

- **Reader prose never uses the theme's reading font.** Nothing
  outside `components/foundations/` reads `--font-reading`
  (`components/compounds/entry-card.tsx`, `rich-entry-content.tsx`), so
  Fallen Down's bundled VT323 and Parchment's pinned serif never show.
  Found planning Milestone 7's Slice 7.9, which adds the reading size
  and owns no font work.
- **A malformed appearance value resets everything.**
  [`theming.md`](./ui/foundations/theming.md) says a malformed
  appearance blob falls back to defaults. In code the whole config parse
  fails, boot goes to the recovery screen, and its one action resets
  every setting (`lib/stores/app-settings/app-settings.ts`). A `.catch`
  on the schema isn't enough: the boot normalize only adds keys, so the
  bad field would stay stored. Found planning Milestone 7's Slice 7.9.
  Since that slice, `readerFontScale` is a four-key enum, which adds a
  path (a downgrade from a build with a fifth key), and
  [`typography.md → Persistence`](./ui/foundations/typography.md#persistence)
  promises `'md'` for a malformed value. A per-field `.catch('md')`
  flips the schema test's `rejects a readerFontScale` cases and the
  0026 migration test's starting precondition, which the fix updates
  with it.
- **Nothing binds the status-bar style.** Onboarding's Mobile
  expression section cites the status-bar rule in `platform.md`, and
  nothing in `app/`, `components/` or `lib/` uses `StatusBar`. App-wide;
  found planning Milestone 7's Slice 7.13. Seen again at 7.13's manual
  Android run (2026-12-19) on the slot AVD: the clock and icons are white
  on the light wizard and story-list pages, with `app.json:9`
  `userInterfaceStyle: automatic`.
- **The theme audit doesn't run the accent derivation.**
  `color.md → Theme audit utility` says `pnpm themes:audit` runs
  `deriveAccent` over the curated palette; `scripts/themes-audit.ts`
  doesn't. Slice 7.9 builds the derivation and tests it; the script's
  sweep was left out of that slice for size.
- **`Theme` has no line-height multiplier.** Canon's reading-size calc
  names `--leading-reading-multiplier`, and `lib/themes/types.ts` has
  no `leadingMultiplier`. Harmless while every theme ships 1.0.
- **A general dependency upgrade.** The app is on Expo SDK 55 with
  React Native 0.83.6. Checked on npm on 2026-12-16: SDK 56 ships RN
  0.85.3, SDK 57 RN 0.86.3, SDK 58 (the latest, 58.1.3) RN 0.88.2, and
  SDK 59 (next) RN 0.89.1. Reaching RN 0.88 drops
  `patches/react-native.patch`, since RN 0.88.2's `TextInput.js`
  carries its fix
  ([lessons-learned](./implementation/lessons-learned/rn-textinput-unmount-keeps-focus.md)).
  `patches/@react-native__virtualized-lists.patch` holds three changes.
  Its cap on `pendingScrollUpdateCount` is upstream's 5cb65244d, in RN
  0.88.2. Its refresh of `firstVisibleItemKey` at an equal item count
  isn't upstream, so keep it. Upstream's own fix there, a0a458582 (on
  main as of 0.89.1), left a full buffer blank in our list: drop it if
  the upgrade brings it, or replace it after a check. Its fallback in
  `elementsThatOverlapOffsets` gives a window edge that falls between
  two rows the lower one; without it the list mounts every row up to
  that end and keeps them. Upstream lacks it: on 2026-12-26 the function
  was unchanged on main, in 0.88.2 and in 0.89.1. Keep it until upstream
  fixes that. `components/diagnostics/row-list.native.window.test.tsx`
  covers all three.
  The upgrade also redoes or drops the other local patches (`expo`,
  `@gorhom/bottom-sheet`, `@huggingface/transformers`, `js-tiktoken`,
  `onnxruntime-react-native`, `@openrouter/ai-sdk-provider`,
  `react-native-reanimated-dnd`), rebuilds the dev clients, and
  re-checks expo-router's double decode of link params, which the
  Settings route works around by reading `useRoute().params`
  ([Slice 7.7's Q57](./implementation/milestones/07-providers-app-settings-onboarding/slices/07-model-lists-capability-editors.md#developer-decisions)).
  Raised 2026-12-16 with the React Native patch. After a React Native
  bump, re-run the phone Sheet section-refresh device check (the
  picker's `↻` lands that section's header at the top, its first row
  below): `sectionAnchorTarget` in
  `components/ui/searchable-overlay-list.tsx` mirrors RN's section-list
  flattening and cell keys, and logs
  `app.sheet_section_anchor_fallback` once it sees them disagree.

  Two things on the list patch. The hub's list also aims its window
  through the refresh at an equal count (`useDrawnRows` in
  `components/diagnostics/row-list.native.tsx`), so without it the
  reader's place goes again. And the fallback answers in a wide gap too,
  the one a very tall row leaves as it closes over rows that had
  unmounted below it: the view then fills one row a frame, on the
  emulator in 0.28 s for a call's body of six views on a tablet, where
  upstream takes 0.19.

## Tuning and play testing

v1 work held for the end of the cycle, once every base system is
online and real stories exist to measure against: the polish era of
the roadmap's
[sequencing thesis](./implementation/roadmap.md#sequencing-thesis).
Unlike [parked-until-signal](./parked.md#parked-until-signal) items,
these will be done; they wait because tuning earlier tunes against
systems still changing. Their instruments land first: the per-turn
token breakdown (landed) and the [memory probe](./memory/probe.md)
(landed).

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
  with the memory probe as the instrument, within
  [what a capture can answer](./memory/probe.md#edits-a-capture-cant-answer-exactly).

  Tuning a 41-chapter story with Simulate raised three things to settle
  before or during that pass. No screen says what an edit costs in tokens:
  `Selected` shows the new total alone, and the captured one only after
  `Done`, which drops the edits. Opening another capture drops them too, so
  an edit tried on several, as the panel advises, is typed again each time.
  The diff line counts over all five types and nothing says in which tab
  the rows are; an edit of one query weight marked 617 of about 850 rows
  changed, so `Changes only` filters little there, though the rows seated
  and dropped come near its top.

  The per-type budgets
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
  refuses a prompt over a known window rather than sending it, the
  [truncation cross-check](./architecture.md#truncation-cross-check)
  flags a server that cut one, and Story Settings'
  [window headroom accounting](./memory/retrieval.md#structural-floor-takes-budget-first)
  surfaces remaining tokens before a turn runs; runtime keeps budgets
  literal, so a story whose prompt outgrows the window stops its turns
  where the window is known or the server rejects the prompt, and is
  cut silently, with a warning toast, where neither holds. The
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

- **The name-match bands.** When a new row shares a name with a stored
  one, the cosine of their two descriptions is read against two fixed
  bands, `τ_high` at 0.75 and `τ_low` at 0.5
  ([`classifier.md → Disambiguation on new-character mentions`](./memory/classifier.md#disambiguation-on-new-character-mentions)).
  They help decide whether a character or a faction a pass creates is
  absorbed into the stored row, created with a flag or created plain, and
  whether a new item is flagged
  ([`piggyback.md → Matching before creating`](./memory/piggyback.md#matching-before-creating)).
  Both are starting guesses, hardcoded in `lib/classifier/reconcile.ts`.
  Too low, and a second person of one name is absorbed into the first,
  which nothing splits apart again; too high, and the user reviews flags
  for rows that were plainly one. **Settled by** played stories: pairs of
  rows sharing a name, each marked as one being or two, show where the
  two groups' scores separate.
  [Collision review](./ui/screens/world/world.md#collision-review-and-entity-merge)
  marks some of them for free, but only flagged pairs reach it, so a
  wrong absorb and a duplicate created unflagged have to be looked for.
  Each embedder spreads cosines differently (the entry above), so the
  answer may be a pair of bands per embedder. Raised 2026-12-31 by Slice
  7c.6's planning.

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
  but every active/staged entity's keywords (plus mentioned retired
  ones) render in each periodic pass's Known entities and in the
  close's upkeep rows, so a list that only grows grows those prompts. Chapter metadata caps its browse keywords at 8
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
  - the profile switches on a few models: whether a list of 14 tools
    costs a weak model what fewer tools are said to save, and whether a
    single conversation does better anywhere, for which `pnpm probe:close`
    first needs a way to set the two switches, step numbers that
    restart with each task under `single`, and a bar that doesn't read a
    step cut twice and then reset as a task that held
    (`scripts/close-probe-bar.ts`). Of 81 chat templates rendered offline
    on 2027-01-01, one (K2-Horizon) refuses an assistant turn with no
    reasoning: a step that calls a tool without thinking fails the close
    there under either shape, and under `single` so does a task's last
    reply;
  - templates that print the system half only when the last message is a
    user's (Mistral 7B v0.3, Mistral Nemo, vLLM's `mistral_parallel`):
    from a task's second step on, under either shape, the chapter's turns
    are gone from what the model reads, so it edits rows without them and
    nothing says so. Found in the same offline renders, never run on a
    server;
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
    truncate the echoed value. `tool-step.ts` words the same issues in
    `invalidCalls[].detail`, logged as `memory.close_tool_call_invalid`:
    without the value, but still one per bad entry, with no bound.
  - **Repair string-encoded lists before validation.** The dev model
    sends lists as JSON strings (a traits list arriving as one quoted
    string of an array) and has looped on it: the first probe's run 7
    Identity resent it seven times. The SDK doesn't reject such a call
    outright. `ai` 7's `parseToolCall`
    (`node_modules/ai/dist/default-stop-condition-*.js`) calls
    `generateText`'s `repairToolCall` on an invalid input and
    re-validates what it returns; `null` keeps today's invalid call.
    `tool-step.ts` passes none. A deterministic repair, JSON-parsing a
    string where the schema expects an array, needs no model call.
    Write the hook against the SDK's exported `ToolCallRepairFunction`
    type and read only `toolCall.input`, a `LanguageModelV4ToolCall`,
    not `instructions`. The option's old `experimental_repairToolCall`
    name and the function's `system` field remain only as deprecated
    aliases. Read from `ai` 7's type definitions, not run.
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

- **M7.5 — The classifier's tuning signal is `unresolvedRefs`, not
  `window_head_fallback`.**
  [Slice 3.3](./implementation/milestones/03-memory-floor/slices/03-classifier.md) called
  head-fallback warnings dominating the log the trigger for the M7.5 prompt
  tuning pass. The first real-provider run says otherwise: against a local
  4B-class Q4 model the pass logged 7 and 19 `classifier.unresolved_refs`
  against a single `classifier.window_head_fallback`. The model invents its
  own handles rather than reusing the `[c1]` placeholders the prompt hands
  it, so the refs it emits point at nothing. These are refs to entities that
  already exist, so the reserved `new:` namespace does not cover them.
  Consequence: the graph gains happenings with sound titles, descriptions
  and resolved story-time anchors, but almost no edges — involvements
  and awareness are what get dropped. **Caveat: two runs, one model.** Enough
  to redirect what M7.5 measures, not to set a threshold — and small-model
  placeholder compliance may not generalise to the frontier models the
  tuning pass will target. Route into the M7.5 slice's Open questions once
  that milestone is authored; it has no owner today. Surfaced by the Slice
  3.3 real-provider smoke (2026-07-31), reproducible via
  `e2e/tests/classifier-real-provider.smoke.spec.ts`.
