# Implementation triage

Inbox for cross-cutting deferrals surfaced during implementation that
have **no single downstream slice to own them** — the items that would
otherwise be dropped straight into [`followups.md`](../followups.md) or
[`parked.md`](../parked.md) and lost.

Drop them here first. This file is a **queue, not a ledger**: an item
living here means "not yet triaged," not "deferred forever." Triage
happens as a separate pass — each item is read, then routed to its real
home (a specific slice's Open questions, the active
[`followups.md`](../followups.md) ledger, [`parked.md`](../parked.md), a
canonical spec change) or deleted if it dissolves on inspection. Keep
the queue short; a growing inbox is the signal to triage.

A deferral that a **specific downstream slice** will own does not belong
here — it goes straight into that slice's Open questions, where the
slice-planning gate forces its resolution before that slice is planned.

## Inbox

- **Nothing is exhaustive over run kinds.** Give the pipeline a new kind:
  everything compiles, and five places do the wrong thing. The reader's
  pill reads as generating narrative (`PILL_PHASE_BY_RUN_KIND` in
  `components/reader/generation-phase.ts`), or for a kind that isn't
  interruptible doesn't show at all, its Cancel included (`pillRunOf` falls
  back on `selectBannerRun`); Story Settings' always reads as generating
  narrative (`storySettingsGenerationPhase` in
  `components/story-settings/generation-run.ts`); a disabled control's
  tooltip names no run (`generationGateReason`, the same file); the banner
  stays hidden (`bannerLabel` in
  `components/compounds/use-memory-run-banner.ts`, and for a kind that
  isn't interruptible `selectBannerRun` before it); and a start it refuses
  reads as one that failed (`RUN_BLOCKERS` in
  `components/reader/system-entry-actions.tsx`). `RunState.kind` is
  `string`, and `RUN_BLOCKERS` is a plain set. Found at Slice 7c.7's review
  (2027-01-01). **Settled by** a closed kind type on `RunState`, or for the
  pill's map alone
  `satisfies Record<Exclude<BlockingKind, 'per-turn' | 'suggestion-refresh' | 'translation-retry'>, GenerationPhase>`,
  which was tried: it compiles, and goes red for a missing kind.

- **The open threads in a close's prompt change order after a restart.**
  Create thread Zeta, then Alpha, close a chapter, restart the app and
  regenerate the chapter's summary: the prompt can list Alpha first. Only
  the order of its lines changes. `loadOpenStory` reads `threads` with no
  `ORDER BY` (`lib/actions/stories/operational.ts`), so they come back by
  id, which is random, while the session's store lists a new thread last.
  Ran at Slice 7c.7's review, with ids that sort the other way round
  (2027-01-01). A close's boundary call and a pass read the same store.
  **Settled by** ordering that read by `createdAt`, then `id`. It changes
  what a pass and a close send, so check the prompt cache's prefix.

- **A reload of the open story can leave a chapter's old text in memory.**
  `loadAndPublish` (`lib/actions/stories/operational.ts`) reads the
  branch's rows, then fills the stores. A chapter write that commits in
  between is in the database and not on the card until the story is opened
  again; only the settings are taken from the later of the two. The one
  reload of an open branch found is the one after a delete or a re-run
  whose store sync failed, so it takes that failure and a press inside one
  read. Ran at Slice 7c.7's review with a summary regeneration, by calling
  the actions (2027-01-01). The lead is a second way in: the Actions menu
  sets one on a story whose branch is still loading, and a write landing
  between the read and the fill leaves the old lead in the entities store
  until the next load. Until then a sent turn's two entries disagree: the
  user's is stamped with the new lead, and the reply is written for the
  old one and stamped with it. The lead check and the user's stamp read
  the database; the prompt, the retrieval and the reply's stamp read the
  store. Ran at Slice 7c.2's reviews (2027-01-02), by calling the actions.
  **Settled by** filling the stores from a read that no write has landed
  since.

- **On another story's Story Settings the banner names the open story's
  chapter.** With story A open, regenerate its chapter 1's summary, then go
  to App Settings → Embedding models and open story B's settings from its
  row: the banner under B's name reads `Regenerating chapter 1 summary…`,
  which is A's chapter, and the disabled controls say
  `Generation is in flight. Cancel to edit.`, which names no run. A pass's
  and a close's banner shows there too, without a number. The banner reads
  the open story (`useMemoryRunBanner`), while the gate looks for a run of
  the screen's story and finds none (`useStoryGenerationGate`). Seen in the
  app at Slice 7c.7's review (2027-01-01). **Settled by** the banner naming
  the story when it isn't the screen's, and the gate naming the run.

- **The leave dialog outlives the run it asks about.** Leave the story
  during a run, and let the run end while the dialog is up: it still says
  "Leaving will cancel the in-flight generation and revert any changes",
  beside the toast that the run is done, and `Cancel & leave` reverts
  nothing. `useStoryLeaveGuard` (`hooks/use-story-leave-guard.ts`) holds
  the leave until it is answered and doesn't look at the run again. Seen at
  Slice 7c.7's review with a summary regeneration (2027-01-01); the dialog
  is older. **Settled by** re-reading whether a run is in flight while the
  dialog is up.

- **A reply that misses its schema gives a reason nobody can read.** Have
  the model answer a structured call with prose, or without a required
  field, until the retries run out: the failure's detail is the
  `ZodError`'s message, pretty-printed JSON that opens with `[`
  (`callWithRetry` in `lib/ai/transport/call-with-retry.ts`). Two toasts
  leave their reason out for it, a summary regeneration's and a close
  re-run's, since `components/chapters/failure-reason.ts` shows no line
  without a letter or digit; a filtered reply that is whole but misses the
  schema still ends in `content filter stopped the reply: [`. The whole
  detail is in the log (`pipeline.phase_failed`) and the Diagnostics Hub,
  with diagnostics on. The fixture `title: Invalid string` in
  `lib/pipeline/definitions/chapter-close-metadata-call.test.ts` is a
  shape the parser never gives. Found at Slice 7c.7's reviews (2027-01-01).
  **Settled by** wording the issues where the detail is made, such as
  `summary: expected a string`, for every structured call.

- **A provider's error opens with an SDK class name, and a plain-text body
  is lost.** Let a provider answer 400 with a JSON error: a summary
  regeneration's toast reads `(APICallError: upstream connect error: …)`.
  With a plain-text body it reads `(APICallError: Bad Request)`, and the
  provider's own text shows only in the Hub's call log, with diagnostics
  on. A timeout reads `(lore-mgmt: timeout after 300000ms)`, the agent's
  id and milliseconds. `labelOf`
  (`lib/ai/transport/classify-provider-error.ts`) puts the error's name
  before the SDK's message, which for a body it can't parse is the status
  text; `providerMessage` beside it does read the body. Seen on desktop
  with the mock at Slice 7c.7's smoke (2027-01-01). **Settled by** the
  provider's message alone, the body's text included, and a timeout in
  words.

- **A new toast lands under the older ones.** On the Chapter Timeline edit
  a closed chapter's title, then press `Regenerate summary`, `Save` and
  `Regenerate`: the run's toast lands under `Chapter saved`.
  [`toast.md → Queue`](../ui/patterns/toast.md#queue) has the newest on
  top; `Toaster` (`components/ui/toast.tsx`) draws the queue oldest first.
  Seen at Slice 7c.7's smoke (2027-01-01). **Settled by** drawing it the
  other way round.

- **Two confirms can open on the Chapter Timeline at once.** On the latest
  chapter's card press `Delete…` and, before its confirm shows,
  `Regenerate summary` or `Re-run close…`; or `Re-run close…` and then
  `Regenerate summary`. `Delete…` and `Re-run close…` read a preview before
  they open, and nothing drops that read. It takes two presses inside one
  database read, and nothing is written without a confirm. Once the delete
  is confirmed, the regenerate confirm stays open for the deleted chapter,
  and `Regenerate` there starts a run that fails (`chapter … not found`)
  and writes nothing. Both reproduced at Slice 7c.7's reviews
  (2027-01-01); the pair without the regeneration is older. **Settled by**
  one owner of the card's confirm.

- **On a phone, focus is lost after a dirty card's confirm is cancelled.**
  At phone width edit a closed chapter's title, then press `⋯`,
  `Regenerate summary`, `Save` and `Cancel`: focus is on the page, not on
  the `⋯` button, where
  [`overlays.md → Close focus`](../ui/patterns/overlays.md#close-focus)
  wants it. From a clean card it does return there. Read once in the
  desktop app at 390 px at Slice 7c.7's smoke (2027-01-01); `Delete…` goes
  the same way by reading. **Settled by** handing the leave dialog's opener
  on to what opens after it.

- **Four controls in the reader disable without a reason.** A Send drops a
  system entry before its run starts, so the four don't show under one
  run. Send a turn: the suggestion strip's ⟳ is disabled with no tooltip,
  and so is the `Retry` in the strip of a refresh that failed before it.
  With a system entry on screen that has a fix button, start a run that
  keeps the entry, such as a summary regeneration or a suggestion refresh:
  its `Dismiss` and its fix button are disabled with no tooltip either.
  [`principles.md → Affordance loci`](../ui/principles.md#affordance-loci)
  gives every control the gate covers the run's. `Send`, the entry actions
  and a system entry's `Retry` have it. `Dismiss` was read from the page
  under a summary regeneration at Slice 7c.7's smoke, the rest in the code
  (2027-01-01). **Settled by** passing them the reason the others take.

- **The Chapter Timeline's phone text describes confirms it doesn't have.**
  [`chapter-timeline.md → Mobile expression`](../ui/screens/chapter-timeline/chapter-timeline.md#mobile-expression)
  says that the actions that confirm keep their confirmation inside the
  `⋯` Sheet. The app closes the Sheet and opens a centred dialog, as
  [`alert-dialog.md → Modal-on-every-tier`](../ui/patterns/alert-dialog.md#modal-on-every-tier)
  says. Found at Slice 7c.7's smoke (2027-01-01). **Settled by** correcting
  that sentence.

- **Ending a run from a banner or a pill is written out three times:**
  interrupt what is `interruptible`, else wait for the run's end with a
  cancel. It is in `components/compounds/use-memory-run-banner.ts`,
  `components/reader/send-run.ts` and
  `components/story-settings/generation-run.ts`. Found at Slice 7c.7's
  reviews (2027-01-01). **Settled by** one `cancelRun(run)` beside the two
  functions it picks from, in `lib/stores/generation/generation.ts`.

- **The tests of two confirm hooks can't see a stale callback.** Drop the
  effect that refreshes `latest` from
  `components/chapters/use-chapter-delete-confirm.ts` or
  `use-close-rerun-confirm.ts`: every test of theirs still passes. Found at
  Slice 7c.7's reviews (2027-01-01). **Settled by** a case for each that
  passes changed callbacks through a rerender, as
  `use-chapter-regenerate-confirm.test.tsx` has one.

- **No test holds the progress setters' lint in two places.** The lint
  keeps `setCloseProgress` and `setMetadataProgress` out of
  `lib/embedder-swap/` and the settings-save files, but dropping
  `CLOSE_PROGRESS_MUTATORS` from either block of `eslint.config.js` leaves
  `generation-mutators-lint.test.ts` green. Found at Slice 7c.7's task
  reviews (2027-01-01). **Settled by** a case
  for each, and a name for the list that isn't a close's alone.

- **The embedding upgrade prompt's `Upgrade` stacks two dialogs over an
  unsaved Story Settings tab.** Steps, with an installed app default
  embedder other than the story's: story list, a story's `⋯ → Edit
info`; edit the title before the "newer model" prompt comes up; press
  `Upgrade`. The unsaved-changes prompt and the swap dialog are up
  together, and after Cancel the swap dialog stays open over About, whose
  edit is kept. Nothing is lost; the swap dialog's own Cancel closes it.
  `onUpgrade` (`components/embedder/embedding-upgrade-host.tsx`)
  navigates and calls `openEmbedderSwapDialog` in one press, and the
  dialog lives in the Memory panel, which stays mounted while hidden.
  Since Slice 7c.1 the link waits behind the guard; the dialog doesn't.
  Seen on the desktop build (2027-01-01). **Settled by** the swap dialog
  opening only once Memory is shown, and the unsaved prompt's Cancel
  dropping the request, once Slices 7c.3 and 7c.8 are on `main`, which
  edit the same branch of the route.
- **No E2E test sends a link over an unsaved Story Settings tab.** The
  unit harness holds it (`use-story-settings-tabs.test.tsx`), and a
  throwaway run over the real router passed for Save, Discard and Cancel
  at Slice 7c.1's close (2027-01-01).
  `e2e/tests/embedding-upgrade-prompt.spec.ts` has the setup. The prompt's
  focus trap takes typed keys, so the edit goes in as the field's own
  `input` event, and the save bar is found by testID, since a modal hides
  it from role queries. No test covers the Advanced tab's counts after
  another screen covered it either (the reader pushed over it, a turn, Back:
  the route's `isFocused` half of `advancedShown`). **Settled by** both
  walks, the first best with the entry above.
- **After a Story Settings save whose re-read failed, the leave dialog can
  hold a leave with nothing unsaved.** Steps, on Memory: save one knob;
  while the save is out, change another and put it back, then press a tab;
  the stories' re-read fails. The tab shows the saved values and reads
  clean, yet the switch waits, Save is disabled and the dialog says "This
  screen is out of date, so the last change can't be saved from here."
  (`common:unsavedChanges.screenStale`). Nothing is lost, and Discard goes
  on. The session core keeps such a leave because App Settings' screen
  can't tell
  ([`save-sessions.md → Navigate-away guard`](../ui/patterns/save-sessions.md#navigate-away-guard--global-intercept));
  Story Settings' can, About included since Slice 7c.1. Found at 7c.1's review
  (2027-01-01). **Settled by** the core waiting for the sections to publish
  again, as after a good save, on a surface whose save hands over what it
  wrote.
- **On a phone the status pill covers the end of the breadcrumb.** With a
  Story Settings tab open at 360 and 400 px, `Memory incomplete` lies over
  the tab's name (`Abou`, `Advan`) and the story's title shrinks to
  nothing. `components/compounds/breadcrumb.tsx` gives every segment but
  the first `shrink-0`. Seen on the emulator and in a narrow desktop
  window (2027-01-01); 7c.1 didn't change the top bar. Canon has the pill
  give way on a phone: a label the bar has no room for "ends in an
  ellipsis"
  ([`generation-status-pill.md → Tier-aware render`](../ui/patterns/generation-status-pill.md#tier-aware-render)).
  Canon covers a cut title too: a sub-screen breadcrumb truncates head-first,
  and a cut current segment gets tap-to-reveal
  ([`navigation.md → Title truncation on phone`](../ui/foundations/mobile/navigation.md#title-truncation-on-phone)).
  **Settled by** whichever of the two is wrong, the pill's width or the
  breadcrumb's.
- **The draft-only comparison of a Models row isn't pinned.**
  `ROW_RULES.same` (`components/story-settings/models-panel.tsx`) compares
  an edit's draft and leaves its baseline out. Comparing the whole row
  leaves both "Follows The Story Again" plays green, since `savesSame`
  drops the edit instead; only those two were run. Found at 7c.1's reviews
  (2027-01-01). **Settled by** a case that tells the two apart, or the
  simpler comparison.
- **The `save_blocked` log's payload isn't tested for a draft refused
  before the commit.** It logs the section's id
  (`components/settings/save-session-core.tsx`), and with the payload empty
  every session test passes; the refusal a stale reference causes is
  tested. Older than Slice 7c.1,
  found at its final review (2027-01-01). **Settled by** one assertion in
  the core's test.
- **Two tests that can fail under load alone.**
  `lib/actions/stories/duplicate-story.test.ts`, "picks the copy's current
  branch over more branches than an SQL function takes arguments", once
  ran past its 5 s limit in a whole-project run, and
  `components/reader/worldtime-edit-sheet.stories.tsx`, "Backdrop Closes
  Untouched", once found `pointer-events: none` on the scrim it presses
  (`components/ui/sheet-scrim-probe.ts`). Both passed alone and on a rerun
  (2027-01-01). **Settled by** a longer limit for the first, and a wait on
  the scrim for the second.
- **An edit and a fold in the same instant leave a phone's tab list over an
  unsaved settings tab.** Steps, on Story Settings and App Settings alike:
  the wide layout shows the first tab without selecting it; a key lands in
  one of its fields and the layout turns phone in one React batch. The
  section reports the edit one render after the tab was gone, so
  `usePinDirtyTab` (`components/settings/use-pin-dirty-tab.ts`) has nothing
  left to select, and the list shows with no save bar. Nothing is lost: the
  next press on a tab asks, and Save writes the edit. An edit first and the
  fold after works. A folding phone is where a resize happens in use; seen
  in a unit harness only (CodeRabbit on #1103, 2027-01-01). The helper's
  test "does nothing when the layout turned phone a render before the
  session turns dirty" pins today's answer. For Story Settings it is new:
  before 7c.1 its bar stood below the phone's list too. **Settled by** selecting the
  unsaved section's own tab, in the helper, for both surfaces.
- **A star or archive written during a Story Settings save could show its
  older value.** When such a save lands and the stories' re-read fails, the
  story's row takes the columns the save wrote
  (`lib/actions/stories/update-story-settings.ts`), over a star written
  between the commit and that re-read. The database stays right, and the
  next good read corrects the row. Not reachable today: outside the save
  only `setStoryFavorite` and `setStoryArchived` write those columns, both
  from the library, and every way there from Story Settings waits while a
  save is out. A star or archive written from anywhere else would make it
  reachable. Raised by 7c.1's reviews and CodeRabbit on #1103
  (2027-01-01). **Settled by** the action's own read taking the columns
  and `updated_at` beside the settings, and the row taking those whenever
  that read succeeds.
- **Small things beside Slice 7c.1's code** (2027-01-01): text values in
  a `FormRow` without padding sit about 6 px above their labels in two
  columns (`components/story-settings/embedder-display-fields.tsx`; Story
  Settings' Advanced and App Settings' About panels pad theirs); the raw viewer's `LongName` story
  has no play (`components/compounds/json-viewer.stories.tsx`); two
  comments call the store current after a save whose settings can't be
  read, which isn't so when the re-read failed
  (`components/settings/save-session-core.tsx`,
  `components/story-settings/save-session.test.tsx`); and
  [`tech-stack.md`](../tech-stack.md)'s list of what TanStack Query caches
  leaves out the Diagnostics Hub's and the probe's reads, the collision
  modal's lead stamps, the close modal's entry times, the close review and
  the Advanced tab's branch line. Found at Slice 7c.2's reviews
  (2027-01-02), it also leaves out that slice's two reads, a branch's lead
  and characters (`hooks/use-branch-lead.ts`) and the count of a story's
  other branches without a lead
  (`components/story-settings/use-leadless-branch-count.ts`).
- **Seven reads log a failure unless it was aborted, each in its own
  copy.** `readOrLog` in `components/story-settings/use-branch-line.ts`,
  and the same few lines in six reads under `components/diagnostics/`
  (`delta-log/use-delta-log-count.ts`, `probe/use-capture-totals.ts`,
  `probe/use-capture-list.ts`, `probe/use-opened-capture.ts`,
  `inspector/use-turn-deltas.ts`, `turn-boundaries-query.ts`). Smaller:
  the Advanced tab's `timeLabel` formats a time as `closedAtLabel` does
  (`components/chapters/chapter-copy.ts`). Found at Slice 7c.1's review
  (2027-01-01). **Settled by** one helper that takes the read and its log
  line, and one date label in `lib/i18n`.
- **Two options of the settings save session no longer choose anything.**
  `singleDirtyTab` and `resetOnStaleStore`
  (`components/settings/save-session-core.tsx`) are on for App Settings
  and, since Slice 7c.1, for Story Settings, the only two surfaces that
  create a session; the core's own tests still run without them. Left as
  options because 7c.1 ruled out core changes. **Settled by** making both
  the core's one behaviour.
- **A local embed that never settles keeps its model in use.**
  `withLocalModelHold` (`lib/embedder/local/removal-mark.ts`) holds a
  model until the call itself settles, even when its caller has stopped
  waiting, so after a hung embed `Remove…` is refused for that model until
  the app restarts. Read in the code, not seen: no such hang is known.
  Found at Slice 7c.6's final review (2027-01-01); the slice bounds the
  wait and leaves the hold as it was. **Settled by** a hold that a stuck
  call can't keep, or by accepting it.

- **A suggestion category's row doesn't fit a narrow desktop window.** At
  390 px on web the label field is squeezed to 26 px, and the colour
  swatches run past the card's right edge, under the delete icon.
  `SuggestionCategoriesEditor`
  (`components/compounds/suggestion-categories-editor.tsx`) picks its row
  by platform (`Platform.OS !== 'web'`), not by width, so a desktop
  window at phone width, which the app allows down to 360 px, gets the
  wide row; a phone gets its own. Story Settings · Generation has shown it
  since it first mounted the editor, and App Settings · Composer mounts it
  too.
  Seen in Storybook at Slice 7c.9's planning (2027-01-01). **Settled by**
  choosing the row by the container's width.

- **A close whose steps were all cut off can still say the model may not
  support tool calling.** A step whose reply is cut off or filtered twice
  ends `stopped` with no calls, and `runCloseTask`
  (`lib/pipeline/definitions/close-agent/run-task.ts`) returns there,
  before `noteToolCall`, having counted the step as sent. When every step
  of a close ends so, its Review shows the no-tool note beside
  `Stopped early`, and can blame a model that did call a tool in the cut
  reply. Found at Slice 7c.9 (2027-01-02), and run at its final review: a
  close at a cap of 0 with one lore row and a cut-off step recorded
  `stopped: [cut-off]` with `noToolCalls: true`. **Settled by** the note
  needing a reply that came back whole, with
  [chapter-close.md → Tool calling](../memory/chapter-close.md#tool-calling)
  saying so.

- **The no-tool note can say a close wrote only the chapter when it wrote
  more.** `review.noToolCalls` (`locales/en/chapters.json`) reads "this
  close wrote only the chapter itself". A code step writes outside any
  task: `normalizeStackablesStep`
  (`lib/pipeline/definitions/close-agent/close-stackables.ts`) folds
  characters' stackables before the first task. When it changed a row and
  the model then answered every step in plain text, the note still shows.
  Read in the code, not run. Found at Slice 7c.9 (2027-01-02). **Settled
  by** a note that claims only what the tasks did.

- **Small things beside Slice 7c.9's code.** `suggestionCount` in
  `lib/db/stories/story-config-schema.ts` has no `.int()`, so 2.5 parses.
  `fullChapterHint` in `locales/en/story-settings.json` prints its token
  count with no number format: `24000`, on a tab whose budgets' line reads
  `5,500 tokens`. The default-embedder card's heading
  (`components/compounds/embedder-default-card.tsx`) is level 2 and
  smaller among the Memory tab's level 3 headings, so a screen reader puts
  App-wide limits under it. A Memory knob takes a whole number the schema
  refuses, past 9,007,199,254,740,991 (`isCount` in
  `components/story-settings/memory-knobs.ts`), so Save is offered and then
  fails with no field named, on Story Settings as well. A comment in
  `components/story-settings/suggestion-categories-draft.ts` says a story
  with no categories still emits suggestions; `settingsAllowEmission`
  refuses it. At phone width the save bar
  (`components/compounds/save-bar.tsx`) cuts its list of unsaved fields to
  an ellipsis (seen at 390 px on web). And
  `lib/stores/__tests__/saved-settings-lint.test.ts`, "flags
  storiesStore.applySaved outside its save", once ran past its 5 s limit
  under load and passes alone. Found at Slice 7c.9 (2027-01-02).
  **Settled by** `.int()`, `{{tokens, number}}`, a level 3 heading,
  `Number.isSafeInteger`, a true comment, a save bar that keeps the list
  readable at that width, and a longer limit for the lint test.

- **A space typed after a category's name can undo a saved rename, after a
  Save whose re-read failed.** In App Settings · Composer rename Action to
  Hit and Save; the write lands, its re-read fails, and the toast asks for
  a restart. Instead, type a space after the Action still shown, which
  counts as no edit, go to Memory, change a knob and Save. That re-read
  works, and the space now reads as an unsaved edit of a hidden tab: the
  next Save writes Action over Hit, and a dev build stops with "dirty at
  once". `useHeldEditsCore` (`components/settings/use-held-edits.ts`)
  drops an edit that saves the same once the stored value under it moves,
  but not while a Save is out, and by then it has taken the moved value for
  the one it knew. The rule came with Story Settings' panels (#1074), which
  share the hook. Found by a random run at Slice 7c.9's review
  (2027-01-02). **Settled by** the hook telling an edit made before the
  Save from a value put back while it is out, which it must keep.

- **Deleting a suggestion category by keyboard drops the focus.** On web,
  press Enter on a row's trash button and again on `Delete`: the button
  goes with its row, focus falls to the page, and the next Tab starts from
  the top of the screen. A screen reader loses its place too. Cancel returns
  to the trash button as it should. Story Settings · Generation has had it
  since it first asked; App Settings · Composer has the same confirm. Ran in
  Storybook at Slice 7c.9's review (2027-01-02).
  [`overlays.md → Close focus`](../ui/patterns/overlays.md#close-focus)
  allows nowhere as the last resort, so canon isn't broken. **Settled by**
  `returnFocusTo` naming the editor's `+ Add category`, which
  `SuggestionCategoriesEditor` would hand out.

- **On Android the keyboard covers the wizard's last step.** Open step 5 on
  a phone and tap `Description`: the keyboard covers the field, and dragging
  the step doesn't bring it up, nor the `Open Memory settings` button of a
  failed Finish below it, until the keyboard is closed.
  [`wizard.md → Mobile expression`](../ui/screens/wizard/wizard.md#mobile-expression)
  says the step reflows above the keyboard. Seen once on a slot's emulator
  (a dev client built 2026-12-17) at Slice 7c.9's review (2027-01-02); the
  cause wasn't looked into, and the wizard's layout isn't this slice's.
  **Settled by** a look on a phone with a current build, then a fix or a
  corrected canon line.

- **Slice 7c.9 left three pieces written twice.** `planPatch`
  (`lib/actions/settings/story-defaults.ts`) repeats the patch rules of
  `checkedPatch` and `withPatch` (`element-patch.ts`, beside it). The two
  confirms of `components/app-settings/default-categories-section.tsx`
  are near copies of Authoring aids'
  (`components/story-settings/authoring-aids-panel.tsx`); for the delete
  one, `components/compounds/delete-confirm-dialog.tsx` lacks only a
  `testID`, though Authoring aids' also disables its button during a run,
  and the reset confirms aren't destructive, so it doesn't fit them. The
  over-window tag and sentence of
  `components/app-settings/story-defaults-budgets-summary.tsx` copy
  `HeadroomWarning` (`components/story-settings/memory-headroom.tsx`).
  Found at Slice 7c.9 (2027-01-02). **Settled by** one patch check, a
  confirm both panels share, and an exported `HeadroomWarning`.

- **A lesson says a class on `Animated.View` does nothing; a phone draws
  one.** [`nativewind-classname-on-animated-view.md`](./lessons-learned/nativewind-classname-on-animated-view.md)
  has NativeWind drop `className` on any Reanimated view, on web and
  native. `PhoneList` in
  `components/compounds/suggestion-categories-editor.tsx` puts its box's
  border and corners on an `Animated.View`; the slot's emulator draws
  them, and they go once the classes do (Slice 7c.9, 2027-01-02). Canon
  repeats the lesson
  ([`accordion.md → Card vs strip`](../ui/patterns/accordion.md#card-vs-strip--composition)),
  and so do comments in `components/ui/accordion.tsx`,
  `components/ui/keyboard-inset-column.native.tsx`,
  `components/reader/rail/rail-column.tsx`,
  `components/diagnostics/pulse-dot.native.tsx` and
  `components/diagnostics/delta-log/focus-tint.native.tsx` with its test.
  `components/diagnostics/probe/sections/score-table.native.tsx` says the
  same of React Native's own `Animated`.
  Why it works there wasn't looked into. **Settled by** finding that out
  and correcting the lesson and each of those places.

- **The review window's phone story can miss the touch floor by a rounding
  step.** `Phone390Sheet`
  (`components/chapters/review-window.stories.tsx`) measures its links'
  heights before it waits for the Sheet to settle. While the Sheet slides
  in, a link can sit past 1,024 px at a fractional position, where a
  32-bit float steps by 1/8192, and its height reads 43.99988, not 44.
  Failed once in CI at Slice 7c.9's review (2027-01-02); it passed in
  every local run. **Settled by** measuring after `settledTop`.

- **A settings landing can scroll after the user has moved on.** Two
  causes, neither seen in use. (1) On native `PaneScroller`'s
  `scrollIntoView` (`components/shells/settings-shell.tsx`) measures the
  pane and then the target, each asynchronously, and asks nobody before it
  scrolls. A touch ends the default embedder's landing, and one in those
  few milliseconds still gets the jump. On the slot's emulator a drag right
  after that landing wasn't pulled back. (2) The Providers and Profiles
  landings (`runLanding` in `components/app-settings/providers-panel.tsx`,
  `landOnCard` in `profiles-panel.tsx`) listen for no input at all: only a
  newer link or leaving the tab stops them. They wait for the card first,
  so a scroll meanwhile is pulled back to the target, on web too. Story
  Settings · Models' slot link and the Assignments row scroll through the
  same handle. Found in review at Slice 7c.9 (2027-01-02), by reading.
  **Settled by** one way for a landing to hear that the user moved on, as
  `use-embedder-landing.ts` has, and its abort signal handed to
  `scrollIntoView` and checked in both callbacks, with a native test that
  delays the measuring.

- **A content edit moves a cut-off turn to "fell back" in the piggyback
  record.** The edit removes `metadata.cutOff`
  (`lib/actions/story-entries/operational.ts`), and the record reads a
  turn as cut off from that mark or `stateReport.blockCutOff` alone
  (`lib/piggyback/record.ts`). So a turn whose prose was cut, and which
  so brought no block, counts as fell back once edited, as if the model
  couldn't write it. Canon has both rules
  ([data-model.md → Entry metadata shape](../data-model.md#entry-metadata-shape),
  [classifier.md → Piggyback record](../memory/classifier.md#piggyback-record))
  and doesn't say how they meet. Found at Slice 7c.3 (2027-01-01).
  **Settled by** canon accepting it, or the report keeping the cut where
  an edit doesn't reach.

- **`Run classifier now` waiting on a Save that ends unreadable starts
  over the old settings.** `commitSession`
  (`lib/actions/stories/update-story-settings.ts`) throws on a stored
  blob that fails the schema before it publishes to the open story, while
  the save session counts that Save as committed and runs the queued
  leave (`components/settings/save-session-core.tsx`). The pass then
  reads the open story's settings from before the Save,
  `Create mentioned places` among them. It needs a blob that goes bad
  while the tab is open. Found at Slice 7c.3 (2027-01-01). **Settled
  by** the start refusing while the story's settings are flagged
  unreadable, or the session telling a queued leave how its Save ended.

- **`story-settings.html` lags the Memory tab's spec.**
  [`story-settings.html`](../ui/screens/story-settings/story-settings.html)
  counts the classifier cadence in turns, where the spec and the field
  count entries. Its Prompt context has one `recent buffer` row and no
  protected buffer row, which
  [story-settings.md → Prompt context](../ui/screens/story-settings/story-settings.md#prompt-context)
  specifies beside the partial chapter buffer. Found at Slice 7c.3
  (2027-01-01). The same rows of
  [`app-settings.html`](../ui/screens/app-settings/app-settings.html)
  are redrawn, to copy from. **Settled by** redrawing them.

- **Fourteen hook and component tests wait a fixed 20 or 30 ms for a
  read.** `settle`, `flush` or `idle` is such a timer in
  `components/history/` (`history-tab`, `use-diff-outcomes`),
  `components/story-settings/probe-section`, and
  `components/diagnostics/` (`read-since`; `use-turn-deltas` under
  `inspector/`; `delta-log-arrival` and
  `use-delta-log-count` under `delta-log/`; `capture-header`,
  `probe-badge`, `use-capture-list`, `use-capture-totals`,
  `use-missing-capture`, `use-opened-capture` and `use-probe-arrival`
  under `probe/`). A
  stalled run can pass it before TanStack sets its zero timer: an
  expected change then fails, and a "nothing changed" check can't fail.
  The same wait failed one of the classifier panel's hook tests under
  load. Found at Slice 7c.3 (2027-01-01). **Settled by** waiting on the
  state where a change is expected, and on timer order where none is, as
  `components/story-settings/use-branch-read.test.tsx` does.

- **Four small pieces are written by hand in several places.** A guarded
  JSON read (`CASE WHEN json_valid(…) THEN json_extract(…) END`) in
  `lib/piggyback/record.ts`, `lib/db/story-entries/lead-stamps.ts` and
  `lib/embedder-swap/app-deps.ts`, where `lib/db/readable-json.ts` could
  hold it; an E2E read of a story's stored settings in about a dozen
  specs; the `tablet640` viewport in `close-chapter-modal.stories.tsx`
  and `piggyback-record.stories.tsx`, where `.storybook/preview.tsx` has
  `phone360`; and the setup of the four branch-read hook tests in
  `components/story-settings/`. None misbehaves. Found at Slice 7c.3's
  review (2027-01-01). **Settled by** one helper for each.

- **A reply can stream below the fold for a reader at the bottom.** A new
  stream is judged by `lastDistance`, the last scroll event's reading,
  not live geometry (`onStreamUpdate`, `lib/reader-scroll/arbiter.ts`),
  against "At bottom → engaged"
  ([reader-composer.md → Autoscroll](../ui/screens/reader-composer/reader-composer.md#autoscroll)).
  Two E2E runs with the code instrumented: in every missed turn the live
  distance as the card mounted was 80 px, within the tolerance, and
  `lastDistance` was 142 px, so the stream started disengaged. Judging
  by live geometry is not a safe fix: turns that were followed read 80
  to 286 px live at the mount. Nor does 142 px always cause a miss: 4 of
  7 turns that started disengaged at it were still followed. Found at
  Slice 7c.3 (2027-01-01). **Settled by** judging a stream by where the
  reader stood before the turn's own rows, or canon accepting the miss.

- **Two tests can't see what they name.**
  `lib/pipeline/definitions/generation-context.test.ts`, "reads no
  entities from a roster another branch publishes during the buffer
  reads", also passes when the builder reads the roster before the entry
  reads: `openStory()` loads an empty `b1` roster, so both orders give
  `[]`. `lib/ai/prompt-sections.test.ts`, "counts every history piece
  directly without a price, and when it sits in the system half", also
  passes with that condition removed from `pricesHistory`, since its
  fixture's user half holds no history. Both by mutation, at Slice 7c.8's
  task reviews (2027-01-01). **Settled by** a `b1` roster with a row in
  it, and a user half with history.

- **An Android build writes into pnpm's shared store.**
  `@react-native-community/slider` 5.1.2 ships files under
  `android/build/generated/`. Gradle's codegen overwrites them in place,
  and they are hard links into the store, so every other worktree's copy
  changes with them, and the next `pnpm install --offline` anywhere fails
  with `ERR_PNPM_NO_OFFLINE_TARBALL`. A plain
  `pnpm install --frozen-lockfile` fetches the package again, which mends
  the store. Seen at Slice 7c.8's emulator check (2027-01-01). **Settled
  by** a line in `dev-environment.md`, or by copying instead of linking:
  for this package alone with the pnpmfile hook `importPackage`, since
  `packageImportMethod` covers the whole install.

- **The structural floor is composed twice.** `readStructuralFloor`
  (`lib/retrieval/floor-read.ts`) repeats about ten lines of
  `runRetrieval`'s (`lib/retrieval/run.ts`), and `floor-read.test.ts`
  holds the two equal. Slice 7c.8 kept the copy to stay off lines that
  Slice 7b.2 was changing, but 7b.2 was on `main` already. One shared
  function, tried at the slice's review (2027-01-01), is nine lines
  shorter with every test of both passing. `row-costs.ts` and `run.ts`
  also each group awareness rows by happening and build the name map.
  **Settled by** sharing the three.

- **At a large font scale a field's own text is cut on Android.** At 2.0
  on the emulator, every number field on Story Settings · Memory shows
  the lower half of its value; at 1.3 it is whole. The control's height
  is fixed (`h-control-*`, `components/ui/input.tsx`). Parked as
  [The Delta log filter's placeholder is cut at large font scale](../parked.md#the-delta-log-filters-placeholder-is-cut-at-large-font-scale)
  with "seen again" as its signal, so that has come, and for every
  `Input`, not one placeholder. Seen at Slice 7c.8's review
  (2027-01-01). **Settled by** a height that grows with the text.
- **The include check counts an include inside `{% comment %}` as real, so a commented-out include can stop a pack loading.**
  `extractIncludes` (`lib/prompts/validate-includes.ts`) matches include
  tags with a regex over the raw source. For
  `{% comment %}{% include 'ghost' %}{% endcomment %}`, which renders as
  nothing, `validatePackIncludes` reports a `missing-macro` and
  `loadPack` throws `PackLoadError`; the same happens inside
  `{% raw %}`. The regex predates Slice 7c.4, but macro sources are
  checked only since then, so a macro whose header comment shows how to
  include it now counts as an include cycle. Confirmed with scratch
  scripts on LiquidJS 10.27.0. No bundled source has an include in
  either block, and the bundled pack's own test names one. Found at Slice
  7c.4's final review (2027-01-01). **Settled by** the include check
  reading the parsed tags, or the regex skipping comment and raw blocks.
- **LiquidJS silently drops a filter on a `when` or a `cycle` value,
  and a second word after a value, and no check says so.**
  `{% when w | upcase %}` and `{% cycle 'a' | upcase, 'b' %}` render
  as if the filter weren't there, an unknown name raises nothing, and
  a `when` also loses the comma-separated values after it
  (`{% when 'q' | upcase, w %}` never matches `w`).
  `{{ name upcase }}`, a filter without its pipe, prints `name`, and
  `{% assign x = a b %}` and `{% if a b %}` read `a` alone. The
  bundled pack's own test reports the filters LiquidJS drops from a
  `for` or an include (`unreadTagText`), but none of these leaves
  unread text to find. Confirmed with a scratch script on LiquidJS
  10.27.0; the bundled sources have none. Found at Slice 7c.4's
  reviews (2027-01-01). **Settled by** a check of the tags' and
  outputs' markup, or by a LiquidJS that throws.
- **No test holds the `by_kind` and `recent` filters to their names.**
  `registerFilters` (`lib/prompts/filters.ts:54`) registers both for
  pack authors, but no bundled source and no test renders through
  either, so unregistering `recent` or wiring `by_kind` to another
  function leaves every prompt test green. They predate Slice 7c.4.
  Found at its closing review (2027-01-01). **Settled by** one engine
  test that renders through each filter in architecture.md's Custom
  filters list that is registered.
- **A new prompt variable or close template trips hand-kept test lists
  that don't say what to do.** Adding a close task's template fails
  `system-half-stability.test.ts` with an assertion that `closeTurns`
  shouldn't be there, whose answer is to add it to
  `CLOSE_TASK_TEMPLATES`, then to a context, a second list of the
  templates, two of variables and three counts in the same file. A new
  generation variable fails that file until two contexts hold it with
  different values, `never-switched.test.ts` until its contexts hold
  it at all, and `templateContextMap.test.ts` on a count. And nothing
  asks for a case in `never-switched.test.ts` or
  `lead-switched.test.ts`, where a close template that skips the lead
  rules passes. Tried with a made-up variable and template at Slice
  7c.4's closing review (2027-01-01); the lists are older. **Settled
  by** deriving the lists from `TEMPLATE_IDS` as the parity tests do,
  or failure messages that name the list.

- **`ColorPicker`'s custom-colour popover outlives its tab.** Every Story
  Settings tab stays mounted while hidden, and nothing tells the picker
  (`components/ui/color-picker.tsx`) that its host has hidden: on web its
  popover is uncontrolled, and on a phone the Sheet's open state is the
  picker's own. A tab change that presses nothing outside it, as a link
  arriving does, leaves it over the next tab, where `Apply` edits the
  hidden one. It holds for a suggestion category on Generation and the
  accent on About; App Settings' Appearance and, for a category, its
  Composer tab use the same picker. Since
  Slice 7c.2 the Generation tab closes everything else it opened. Read
  from the code at that slice's planning (2027-01-01), not run. **Settled
  by** a prop that closes the picker, passed by all four hosts. Not by
  `disabled`: a run holds an open popover without closing it, which
  `authoring-aids-panel.stories.tsx` pins.

- **Three hooks set a lead.** `useLeadWrite`
  (`components/entity/use-lead-write.ts`), the peek's `useSetLead`
  (`components/reader/peek/use-set-lead.ts`) and World's `onSetLead`
  (`app/world/[branchId].tsx`) each call `setBranchLead`, toast a refusal
  through `leadRejectionText` and log a failure under a kind of its own.
  Only the first two ignore a second press while one is out, only the
  first refreshes the lead query and says whether the write landed, and
  only World toasts a success. Slice 7c.2 left the older two alone as out
  of scope (2027-01-01). **Settled by** all three on `useLeadWrite`, the
  success toast staying with the caller.

- **Enter in World's placement picker can take a choice over the place
  typed.** `components/world/detail/placement-field.tsx:155-175` lists
  `Top level`, and `Unknown` while it is offered, ahead of the places
  under a search too, and the list highlights its first row on every
  non-empty query (`components/ui/use-searchable-list.ts:56-61`). For a
  place whose name shares text with either label, such as `Hilltop` typed
  as `top`, `Enter` takes the choice. `EntityPicker`'s none row goes last
  while a search is active for the same reason. Read in the code, not
  run. Found at Slice 7c.2's reviews (2027-01-02). **Settled by** the
  choices going last while anything is typed.

- **The placement picker writes `EntityPickerRow` out again.** Its place
  row (`components/world/detail/placement-field.tsx:92-104`, with
  `StatusTag` at `:43-51`) repeats the markup of `EntityPickerRow`
  (`components/compounds/entity-picker.tsx:59-86`), which is exported
  since Slice 7c.2. Found at Slice 7c.2's reviews (2027-01-02). **Settled
  by** the place row rendering `EntityPickerRow`.

- **A picker field's accessible name leaves out its placeholder.**
  `components/compounds/picker-field.tsx:67-68` names the trigger by its
  label alone unless a value is shown, and that name replaces the text
  inside (`:83`, `:100-106`). So a screen reader hears only the field's
  label while the field shows its placeholder: on the Generation tab's
  lead field, `No lead` or `Reading this branch's characters…`. Read in
  the code, not heard. Found at Slice 7c.2's reviews (2027-01-02).
  **Settled by** the name taking the placeholder while there is no value.

- **Authoring aids' two confirms don't pass `busy`.** A run that starts
  while the category delete or the reset confirm is up disables its
  action (`components/story-settings/authoring-aids-panel.tsx:285`,
  `:312`), and neither `AlertDialogContent` (`:269`, `:296`) passes
  `busy`, against
  [`alert-dialog.md → Busy`](../ui/patterns/alert-dialog.md#busy). That
  page's "Used by" leaves out the wizard's replace confirm
  (`components/wizard/step-world.tsx:252-277`) and the
  definitional-change dialog
  (`components/story-settings/definitional-change-dialog.tsx`), among
  others. Read in the code, not run. Found at Slice 7c.2's reviews
  (2027-01-02). **Settled by** `busy={disabled}` on the two, unless Slice
  7c.9's entry above makes one shared confirm of them first, and the list
  brought up to date.

- **The embedder's nine settings keys stand in two lists.**
  `EMBEDDER_KEYS` (`lib/actions/stories/update-story-settings.ts:91`) is
  typed so that a new `embedding_swap_*` key must join it.
  `ENGINE_OWNED_KEYS` (`lib/actions/stories/reset-settings.ts:28`) holds
  the same nine as a plain set and would miss one without a word. Nothing
  is lost today: a reset writes only the keys it builds, and it builds no
  swap key. Found at Slice 7c.2's reviews (2027-01-02). **Settled by** one
  exported list that both read, the typed one.

- **The lead field loses keyboard focus after a `Try again` that works.**
  While the read has failed, `LeadField`
  (`components/story-settings/lead-field.tsx:43-55`) draws the message and
  the button in the field's place, so once the read is back the pressed
  button is gone and, on web, the focus with it: the next `Tab` starts
  from the top of the page. Read in the code, not run. Found at Slice
  7c.2's reviews (2027-01-02). **Settled by** `useReclaimLostFocus`
  (`components/ui/focus-hand-off.ts`) on a region that stays mounted
  around both.

- **A second pick in the lead field while a write is out is dropped
  without a word.** The field is dimmed then, not disabled, so that it
  keeps the focus the closing list hands back
  (`components/story-settings/lead-field.tsx:64-66`), and it can still be
  opened. A pick closes the list and `useLeadWrite`
  (`components/entity/use-lead-write.ts:54`) ignores it, with no toast.
  Only a slow write leaves the time for it. Read in the code, not run.
  Found at Slice 7c.2's reviews (2027-01-02). **Settled by** the list not
  opening while the field is dimmed, or the last pick being written once
  the first has landed.

- **The preset replace confirm stands twice.** The wizard's
  (`components/wizard/step-world.tsx:104-112`, `:252-277`) and the
  Generation tab's (`ReplaceConfirm` and `replaceTitle` in
  `components/story-settings/generation-panel.tsx:416-467`) have the same
  copy, the same title for each field and the same plain confirm button;
  only the tab's holds during a run. The tab's file is over 500 lines.
  When to ask differs between the two and stays with each. Found at Slice
  7c.2's reviews (2027-01-02). **Settled by** one confirm beside
  `PresetBrowser` in `components/compounds/`, used by both.

- **The searchable list's "Used by" leaves out five consumers.**
  [`searchable-overlay-list.md`](../ui/patterns/searchable-overlay-list.md)
  names four, and these use it too: `calendar-picker.tsx`,
  `entity-picker.tsx`, `entry-ref-picker.tsx` and `preset-browser.tsx` in
  `components/compounds/`, and World's `placement-field.tsx`. The page's
  closing sentence on the calendar picker says it isn't a consumer. Found
  at Slice 7c.2's review (2027-01-02). **Settled by** the five bullets and
  that sentence put right.

- **After a mode switch, older turns are read by the new mode.** Both
  classifiers and the chapter close read every turn of the user's by the
  story's mode
  ([`classifier.md → What the classifier reads`](../memory/classifier.md#what-the-classifier-reads)),
  and since Slice 7c.2 a story's mode can change. A turn sent in
  adventure and not yet classified at the switch goes to the next pass
  with creative's rule, under which one that reads as prose is classified
  like the narration, so a failed attempt can be recorded as a fact; a
  close reads the whole chapter that way. Nothing on a turn says which
  mode it was sent in, where the lead has a stamp. The prompts were seen
  at that slice's review (2027-01-02), with no model run on them.
  **Settled by** a mode stamp beside the lead's, read by all three, or by
  canon accepting it. It changes what a pass and a close send.

- **A hidden composer mode comes back armed.** Pick `Say` in adventure,
  save creative on Story Settings · Generation, type a direction in the
  reader, switch back to adventure: the picker shows `Say` again and Send
  wraps the direction as speech. `Composer`
  (`components/reader/composer.tsx`) resets the mode only while the lead
  is missing, for this same reason. Turning Composer modes off and on did
  it before the mode could change. Run on the component at Slice 7c.2's
  review (2027-01-02). **Settled by** the same reset while the story hides
  the picker, and not on `modesEnabled` alone: that is false too while the
  reader loads a branch, where the picked mode should stay.

- **A save trims the text under the caret.** On Story Settings ·
  Generation, `Fog. `, Ctrl+S, `Then` gives `Fog.Then`; a space typed
  while the save is out goes when it lands, and a caret in the middle of
  text that ends in a line break jumps to its end. About fills its fields
  from the trimmed row in the same way, and a story pins it on each tab.
  Run on Generation at Slice 7c.2's review (2027-01-02). **Settled by** a
  reset after a save that keeps an edit `savesSame` already reads as
  clean, in `useHeldEditsCore` (`components/settings/use-held-edits.ts`),
  which other tabs share, and the same for About: tried on Generation,
  every case passed but the story that pins the trimmed field.

- **A definition saved over settings that aren't JSON can miss its
  flag.** When the save's re-read of the stories fails,
  `readStoredConfig` (`lib/actions/stories/update-story-settings.ts`)
  reads `settings` through the column's own mapper, which throws on such
  text, so the save reports a stale store and sets no `settings-corrupt`.
  The definition still reaches the story. It takes settings damaged under
  an open screen and a failed read at once. Run at Slice 7c.2's review
  (2027-01-02); the read is older. **Settled by** `readableJson` with a
  `'{}'` fallback, as the stories store reads the column.

- **The composer still sends the user to World for a lead.** On a branch
  that needs one it says "Set one in World."
  ([`principles.md → Composer mode`](../ui/principles.md#composer-mode--send-time-transform-narration-aware)),
  and since Slice 7c.2 `Set lead character…` is in that screen's own
  Actions menu, and nearer. Found at that slice's review (2027-01-02).
  **Settled by** the line naming the menu while the branch has a
  character, and World when it has none.

- **The embedder landing's story failed once in a loaded run.**
  `LinkWhileOpenLands`
  (`components/app-settings/story-defaults-embedder-landing.stories.tsx`)
  found the embedder's heading still in the pane right after it had
  scrolled the pane to its top (`expectAtTop`, `:151`), in a sixth of the
  stories run at a load of about 28 on 24 cores; the file passed three
  times alone. `expectAtTop` waits for the top's heading and then checks
  the other at once. Not looked into further: nothing in Slice 7c.2
  touches it. Seen at that slice's review (2027-01-02). **Settled by**
  waiting for both, unless a landing that scrolls again after the press
  is the cause.
