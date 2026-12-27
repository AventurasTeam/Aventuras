# Milestones

Per-milestone implementation work. Each milestone lives in its own
directory (`NN-name/`) with a `milestone.md` definition and a
`slices/` subdirectory holding per-slice docs. See
[../conventions.md](../conventions.md) for authoring conventions.

## Defined milestones

- [Milestone 1 — Spine](./01-spine/milestone.md). Walking
  skeleton across all architectural layers; ends with one
  stub-LLM pipeline run completing end-to-end.
- [Milestone 1.5 — Data foundation](./01b-data-foundation/milestone.md).
  Full relational schema + typed working-set stores + Tier-1 CRUD
  action arms, landed up front so feature milestones build against a
  complete substrate and parallelize. Inserted between M1 and M2; not
  a renumber (M2–M9 stay provisional roadmap entries).
- [Milestone 2 — First user loop](./02-first-user-loop/milestone.md).
  Smallest end-to-end story loop with a real provider: OAI-compat
  provider + resolution chain, minimum-viable wizard, story list,
  reader-composer minimum, Liquid engine + bundled pack, end-to-end
  wiring; ten slices, eight day-one startable.
- [Milestone 3 — Memory floor](./03-memory-floor/milestone.md).
  Memory pipeline online: embedder substrate + vec0 tables +
  creation hard gate, piggyback layer, periodic classifier,
  retrieval + ranker, dev probe, full wizard World / Cast steps,
  suggestions, worldTime editing, batched undo, regenerate;
  fourteen slices, five day-one startable.
- [Milestone 4 — World + Plot read surfaces](./04-world-plot-read-surfaces/milestone.md).
  Memory-pipeline output becomes browsable and correctable: World panel
  (shell, per-kind detail, lore, History, delete, collision review), Plot
  panel, reader Browse rail and peek drawer, Story Settings basic surface,
  per-row `.avts` import and export; nine slices, three day-one
  startable.
- [Milestone 5 — Chapters + chapter-close](./05-chapters-chapter-close/milestone.md).
  Chapters become real: one LLM close, started at the token threshold or
  at an entry the user picks, with its seven-task agent, phase 0 catch-up
  and reversal as one action; reader chapters, Chapter Timeline, the
  review window, and chapter delete that keeps the entries; thirteen
  slices, four day-one startable.
- [Milestone 6 — Branches + diff cache](./06-branches-diff-cache/milestone.md).
  Branches work: a copy substrate under story duplicate and fork, the
  fork proven equal to a copy rolled back, the navigator with switching,
  rename and delete, one redo stack and one lead per branch, and
  History's before-and-after prose from the diff cache; ten slices,
  four day-one startable.
- [Milestone 7 — Providers, App Settings and onboarding](./07-providers-app-settings-onboarding/milestone.md).
  Any provider works and a new user sets one up from first launch: AI
  SDK v7 with seven provider types, App Settings as a real edit surface
  (providers and their model lists, profiles and assignments, embedding
  models, appearance, language, diagnostics switches), local and
  provider embedders finished, and onboarding with the story list's
  banner. Cut from the roadmap's M7 entry with M7b and M7c; sixteen
  slices, four day-one startable.
- [Milestone 7b — Diagnostics Hub and memory probe](./07b-diagnostics-hub-probe/milestone.md).
  See what the app did: the sinks brought up to canon (a call buffer
  that never locks, an anchor and summary per run, Electron main's
  log, a failed write's table and constraint), the probe capture's new
  format with a simulator engine, change prose for all twelve
  delta-logged tables, the hub with its Call log, Logs, delta log and
  per-turn inspector, and the memory probe's screens: its tab and capture
  list, inspect, the ways in from the reader and from settings, and
  simulate. Cut from the roadmap's M7 entry; ten slices, six planned at
  promotion with three day-one startable, and the probe's four planned in
  a second pass.
- [Milestone 7c — Story Settings, Story Defaults and the memory engine](./07c-story-settings-memory-engine/milestone.md).
  Every story setting is real: Story Settings on per-tab saves with its
  Generation tab, lead field and Advanced tab; the Memory tab's
  classifier panel, piggyback record and window headroom; App Settings'
  Story Defaults; and behind them a close's conversation and tool
  switches, the lore cap as a setting, a periodic pass that fits its
  model's window, a bundled-pack guard in CI and `Regenerate summary`.
  Cut from the roadmap's M7 entry; nine slices, seven day-one startable.
