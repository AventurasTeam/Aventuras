# Milestone 7c's canon rulings

Lands the rulings
[Milestone 7c → Open questions](../implementation/milestones/07c-story-settings-memory-engine/milestone.md#open-questions)
made at promotion and left for a canon pass: R2 to R5, and R6.1 to
R6.4, R6.7 and R6.8. R1 and R6.5 landed with Milestone 7's batch
(2026-12-03); R6.6 is Slice 7c.8's PR. Each ruling is already made;
this doc words its canon text, tests it against canon and the code, and
raises two places where the ruling's canon edit would make canon wrong.

## Layout

| Commit | Rulings                      | Docs                                                                                                                                                  |
| ------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | R2, R3, R5, R6.1, R6.3, R6.7 | `story-settings.md` and its wireframe, `classifier.md`, `principles.md`, `data-model.md`; the slice docs of 7c.1, 7c.2 and 7c.3; the ledgers          |
| B      | R4, R6.2, R6.4, R6.8         | `architecture.md`, `parked.md`, `chapter-close.md`, `principles.md`, `app-settings.md` and its wireframe; the slice docs of 7c.4, 7c.7, 7c.9; ledgers |

A is the Story Settings screen and the classifier panel it hosts; B is
prompts, the pipeline and Story Defaults. Each commit leaves the
ledgers true for what it landed.

## Decisions for the developer

Both approved as recommended (2026-12-04).

### D1 — R6.7's trigger for the story-content warn-box

R6.7 shows both Generation-tab warn-boxes once the story has a turn,
because under canon's triggers ("when narrative exists", "once any
entry has been written") both show on a story that has only its
opening. That reason holds for the flagged-fields box: it says a save
asks first, and on a story with no turn the confirm never fires
([When the story is empty](../ui/screens/story-settings/story-settings.md#when-the-story-is-empty)),
so the box would say something false.

It doesn't hold for the story-content box. Its second sentence, "They
replace the current text — undo doesn't reach story settings", is the
screen's only no-undo disclosure, and
[`data-model.md → Entry mutability & rollback`](../data-model.md#entry-mutability--rollback)
requires one wherever a field holds prose the user would have to
retype. The wizard writes genre, tone and setting prose before any
turn, so an edit there before the first turn overwrites it with no way
back, and under R6.7 nothing says so.

- **Recommended: split the triggers.** The flagged-fields box shows
  once the story has a turn, as R6.7 rules. The story-content box shows
  whenever the definition fields do, first turn or not.
- As ruled: both once the story has a turn. Then the data-model
  disclosure rule needs an exception for a story with no turn.

### D2 — R6.4: mark the regeneration's translation phase, or remove it

R6.4 ships `chapter-summary-regen` with its metadata phase and has M8
add display translation. Its canon list says to change the three places
that name the second phase. M8 is a v1 milestone, and canon is the v1
spec: once M8 ships, the run has both phases. Removing the phase from
canon would make canon describe less than v1, and M8 would have to put
it back. The close has the same staging already: its step 9, "Display
translation of what the close changed"
([`chapter-close.md → Run order`](../memory/chapter-close.md#run-order)),
shipped in M5 without the phase, and canon left it unmarked.

- **Recommended: mark it.** One sentence in
  [`architecture.md → Translation as a pipeline concern`](../architecture.md#translation-as-a-pipeline-concern)
  says both phases arrive with M8, and that until then a run that would
  translate, the close and the summary regeneration included, ends
  without the phase. `principles.md` and `chapter-close.md`'s
  regeneration section mark the second phase as arriving with
  translation, as `story-settings.md` marks the Translation tab
  "hidden until translation ships (M8)". `architecture.md`'s reuse
  line stays: it is true of v1.
- Remove the phase from all three, as the ruling's list reads; M8's
  roadmap entry already carries putting it back.
- Leave canon as it is and rely on Slice 7c.7's Scope: out and M8's
  roadmap entry, as the close did.

## Cluster A — design

### R2, the lead writes at once

- **`story-settings.md` → Orthogonal axes, the lead bullet.** The field
  writes when picked, outside the save, as `Set as lead` does: the same
  logged change, undoable from the reader. Its hint says the lead is per
  branch, that a change applies at once and that the reader's undo
  reverses it. `No lead` is offered where
  the stored definition needs no lead. Under the field, while the draft
  needs a lead and the branch has none, a line says so. A save is
  refused only when its mode or narration change is what makes the story
  need a lead and the current branch has none; a story that already
  needed one saves, and the branch's next turn refuses instead.
- **The narration bullet** loses "an inline lead-required prompt before
  save can succeed" and points at the lead field's line.
- **Save session:** the lead joins the Embedder block as writing at
  once, outside the session.
- **Flagged fields → Not flagged:** `lead` writes outside the save, so
  no save carries it.
- **`data-model.md` → The lead:** "a Story Settings save checks the
  current branch" becomes "a Story Settings save that makes the story
  need a lead checks the current branch".
- **`principles.md` → Mode, lead, and narration:** the "checked where a
  branch acts" list narrows the same way; the Story Settings entry
  point says the field writes when picked, as the other three do.
- **Wireframe:** the lead hint gains "applies at once, outside Save".

### R3, no story-wide redo clear

`data-model.md` → Entry mutability & rollback: "a story-level write a
redo could contradict every branch of its story's" goes. In its place
the paragraph says a story-level write clears no stack, and why: the
one redo a definition save can contradict leaves a branch without the
lead a new mode or narration needs, a state
[The lead](../data-model.md#the-lead) already handles (the turn refuses
and says why). Deleting the clause outright would leave nothing to stop
a later writer from adding the clear back. The roadmap already dropped
its bullet at promotion. The code has no story-wide clear today; every
clear is on one branch (`lib/actions/delta/`, `undo.ts`,
`regenerate-turn.ts`).

### R5, the status block shows what is stored

`classifier.md` → Status block. The stored status holds a state, the
last success time, the last error and the watermark
(`lib/db/world-json-types.ts:3-8`), and nothing per pass, so:

- **Idle:** the last run's time, the entry it read through and how many
  entries wait past it, e.g. `Last run 2 h ago, through entry #47. 3
entries waiting.` A part with nothing stored is left out, and the
  count when none wait; with nothing stored, `No memory update has run
on this branch yet.`
- **Running:** `Updating memory…`, the pill's own words, with no figure.
- **Held:** unchanged.
- **Failed:** unchanged, less `View error details`: the stored error is
  the line's reason, and nothing else is stored to open. With no stored
  error the line reads `⚠ Last run failed.`
- **A status that can't be read** shows a muted line saying so; before
  the first read the block shows nothing (Slice 7c.3's two extra
  states).

`story-settings.md` → Classifier's status bullet names the idle line's
parts. The wireframe's idle, running and failed lines follow, and a demo
tab shows the never-run idle line.

### R6.1, the Advanced tab

- **Section split:** story id, created and updated times, the current
  branch's name with its entry and chapter counts, the branch count, and
  `View raw settings JSON`, which shows the story's settings and
  definition with Copy. Per-story export is the story list card's
  `⋯ → Export`, not this tab's.
- **Mobile expression:** the Diagnostics row holds the one button.
- **Screen-specific open questions:** "Advanced tab depth" loses the
  export.
- **Wireframe:** the export chip goes; an updated row joins; the tab's
  subtitle drops "raw exports".

### R6.3, `Run classifier now`

`classifier.md` → Manual override: enabled in idle and failed, and when
the status can't be read (a failed read mustn't strand the manual
retry, and the pass refuses a held branch itself). Disabled with its
reason while a run is in flight, while the branch is held, and when the
story isn't open on that branch (`runClassifierNow` runs on the open
story's branch only, `lib/actions/classifier/run-now.ts:17-18`).
Disabled with no reason before the status's first read lands. A press
the pass refuses at its start, as a pending embedder swap is
(`run-now.ts:19-20`), toasts why. `story-settings.md` → Classifier
follows in one line; the wireframe's hint names the three disabled
cases.

### R6.7, the two warn-boxes

As D1 settles. With the recommendation:

- **Story content:** the box sits above Story content and shows
  whenever the definition fields do; its copy is unchanged. A sentence
  says why it shows before the first turn: the wizard already wrote the
  prose.
- **Modal-flagged fields:** the box at the tab's top shows once the
  story has a turn, the confirm's own rule, and says a save that changes
  mode, narration or wrap POV asks first.
- **`principles.md` → No-modal-on-edit rule:** "a soft warn-box at the
  top of the Generation tab" becomes "above the Generation tab's Story
  content".
- **Wireframe:** the top box takes the `.md` copy and hides in the "no
  turn yet" state; the story-content box takes the `.md` copy. The
  review bar's `has entries | story empty` becomes
  `has a turn | no turn yet`, canon's meaning of empty.

## Cluster A — adversarial pass

- **R2's two refusals.** A story stored adventure on a branch with no
  lead: a genre edit saves, a narration change from first to second
  saves, and the next turn refuses. The inline line shows in both cases
  and the bar's reason in neither. That is C2's rule, and Slice 7c.2's
  tests 7 and 8 pin it. Verified against the slice doc, not code (not
  built).
- **R2 and the other-branches line.** The confirm's "2 other branches
  have no lead" line counts the branches "besides the current one, whose
  lead the save already checks". The line shows only when the save
  makes the story need a lead, and that is exactly when the save checks
  the current branch. Still true; no edit.
- **R3, other story-level writes.** The calendar swap (M8.3) is the
  other definition write a per-branch redo could meet: a redone era flip
  on the old calendar. Canon already treats it as a state,
  [Orphan flips](../ui/screens/story-settings/story-settings.md#orphan-flips-after-calendar-swap).
  Settings saves change no branch row. Nothing else needs the clear.
- **R5's idle line.** `processedThrough` is a position, and
  `formatEntryRef` takes a position (`lib/entry-refs/format.ts:4`), so
  `entry #47` is the same label the reader uses. A fork keeps a clamped
  watermark and resets the rest of the status (`data-model.md`, the
  fork's `classifier_status`), so its idle line drops the time part; a
  duplicate copies the status verbatim and names the source's last run.
  Both stay true under "a part with nothing stored is left out" (the
  drift pass corrected this item). A new story's first turn leaves no
  time and no watermark but entries waiting, so the never-run line
  keeps the count.
- **R6.3 and the swap.** A pending embedder swap refuses the press but
  doesn't disable the button. The panel would need the swap state to
  disable it; the toast names the remedy. Left as a refusal; the text
  says so.
- **R6.1's raw view.** It shows `{ settings, definition }` from the
  stories row. Provider keys live in `app_settings`, not in a story
  (Slice 7c.1 checked `app-settings-schema.ts:62`), so the view shows
  nothing secret. Assumed beyond that check: no future story setting
  holds a secret.
- **R6.7 with the recommendation.** On a draft story the definition
  fields render disabled; the story-content box shows over disabled
  fields. Harmless but noisy, so the box shows on every story but a
  draft. A run in flight disables the fields but doesn't hide the box.
  Worded that way.
- **Missed by the rulings' canon lists:** the narration bullet (R2),
  the Save session paragraph's write-at-once list (R2), Flagged fields'
  `lead` line (R2), and `principles.md`'s Story Settings entry point
  (R2). Each is in the design above.

## Cluster B — design

### R4, four macros change group

- **`architecture.md` → Macros, the example list** gains
  `macro_memory_blocks` (the pinned and retrieved memory sections, read
  from the group's variables) and the three emissions (the piggyback
  state block, and the tagged and JSON suggestion instructions), each
  `generationContext`.
- **`architecture.md` → System and user halves** (not in R4's list) says
  the narrator and suggestion-voice macros read only their parameters
  "as the memory blocks macro does, so each is `staticContent`". The
  memory blocks macro reads `structuralPinnedEntities`,
  `retrievedEntities` and more (`lib/prompts/bundled/memory-blocks.ts:11`),
  so the comparison is false today and stays false after R4. The clause
  goes; the sentence adds that the emissions which include the voice
  read the group's variables and are `generationContext`.

### R6.2, the validator's parked parts

- **`architecture.md` → Variable registry, `validatePackVariables`:**
  "(plus any custom pack-declared variables)" goes, and "user-authored
  packs surface issues as non-blocking warnings" becomes: nothing else
  calls it in v1. With one bundled pack there is no user pack to warn
  about; the option for a pack's own declared variables and any screen
  that shows the warnings wait with Story Settings' Pack tab.
- **`parked.md` → Pack validation contract:** the settled foundation is
  built (Milestone 7c), and the parked list gains the pack-declared
  variables option. **Story Settings' Pack tab:** the validator's
  option and its warnings screen wait with the tab.

### R6.4, the regeneration's translation phase

As D2 settles. With the recommendation:

- **`architecture.md` → Translation as a pipeline concern:** one
  sentence that both phases arrive with M8, and that a run that would
  translate before then (the close, the summary regeneration) ends
  without it.
- **`principles.md`**, the summary regeneration bullet:
  `(chapter-metadata → display-translation)` reads `chapter-metadata`,
  then `display-translation` once translation ships (M8).
- **`chapter-close.md` → Regenerating a chapter summary**, step 4: the
  phase arrives with translation (M8). The writes bullets already say
  "any" and "optional" translations and stay.

### R6.8, Keyword retrieval in the Story Defaults mirror

- **`app-settings.md` → Memory:** the mirrored list gains Keyword
  retrieval, with no intentional difference.
- **Wireframe** (the ruling's list leaves it out; wireframes land with
  their canon): a `Story Defaults · Keyword retrieval` block between
  Retrieval budgets and Embedder.

## Cluster B — adversarial pass

- **R4, include legality after the move.** `memory_blocks` includes
  `macro_entity_state` (`generationContext`), illegal for a
  `staticContent` macro today and legal after. The suggestion emissions
  include `macro_suggestion_voice` (`staticContent`), legal from any
  group. Every template including the four is a `generationContext`
  template (Slice 7c.4, `templateContextMap.ts:852-856`). Verified in
  the code for `memory_blocks` and the emissions' sources; the template
  list is the slice doc's.
- **R4, `macro_classifier_mode_rule` and `macro_story_entry`.** Both
  stay `staticContent`; neither is in canon's example list, and R4
  doesn't touch them. Not checked whether they read context variables:
  Slice 7c.4's zero-issue check will find one that does.
- **R6.2, the template count.** "All 28 templates" matches
  `lib/prompts/ids.ts` (28 template ids).
- **R6.4, M8's entry.** The roadmap's M8 entry carries the second phase
  (`roadmap.md:332-333`), so either D2 option leaves a home for it.
- **R6.8, Story Defaults' allow-list.** Whether
  `default_story_settings` admits `keywordRetrieval` is Slice 7c.9's
  data-model edit; this pass changes the screen doc only.

## Integration plan

### Commit A

- `docs/ui/screens/story-settings/story-settings.md`: Section split
  (R6.1); Orthogonal axes, lead and narration bullets (R2); Story
  content and Modal-flagged fields (R6.7); Classifier, status and Run
  now bullets (R5, R6.3); Flagged fields' `lead` line (R2); Save session
  (R2); Mobile expression's Diagnostics row (R6.1); Screen-specific open
  questions (R6.1).
- `docs/ui/screens/story-settings/story-settings.html`: the lead hint;
  the two warn-boxes and the review bar's turn toggle; the status
  block's lines and a never-run tab; Run now's hint; the Advanced
  panel and its subtitle.
- `docs/memory/classifier.md`: Status block (R5), Manual override
  (R6.3).
- `docs/ui/principles.md`: Mode, lead, and narration (R2); No-modal-on-
  edit rule (R6.7).
- `docs/data-model.md`: The lead (R2); Entry mutability & rollback (R3).
- Ledgers: `followups.md`'s 7c entry lists what's left;
  milestone C9 and Open questions mark A's rulings landed; the "Gated
  by C9" lines and the canon-text open questions of 7c.1, 7c.2 and 7c.3.

### Commit B

- `docs/architecture.md`: Macros example list and System and user
  halves (R4); Variable registry (R6.2); Translation as a pipeline
  concern (R6.4, per D2).
- `docs/parked.md`: Pack validation contract, Story Settings' Pack tab
  (R6.2).
- `docs/ui/principles.md` and `docs/memory/chapter-close.md`: the
  regeneration's second phase (R6.4, per D2).
- `docs/ui/screens/app-settings/app-settings.md` → Memory and its
  wireframe (R6.8).
- Ledgers: `followups.md`'s 7c entry removed; milestone C9 and Open
  questions; the gate lines of 7c.4, 7c.7 and 7c.9, and 7c.9's
  wireframe note.

### Renames, patterns, followups

- **Renames:** none. No heading changes.
- **Patterns adopted:** none new.
- **Followups resolved:** `followups.md` → UX, "Milestone 7c's canon
  rulings" (removed in B).
- **Followups introduced:** none.
- **Intentional repeats:** the R5 lines appear in `classifier.md` (the
  spec) and in short form in `story-settings.md` → Classifier, as both
  already do.
