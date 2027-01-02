# Chapter-close pipeline

When the open region crosses the per-story
[`chapterTokenThreshold`](./cadence.md#user-tunable-knobs) (default
24k) AND `chapterAutoClose=true`, OR when the user manually triggers
chapter close at any time, the chapter-close pipeline fires.
[`data-model.md → Chapters / memory system`](../data-model.md#chapters--memory-system)
remains canonical for the trigger and atomic-commit shape; this
section details the phases.

Phases 1–4 commit under one chapter-close `action_id` for atomic
rollback; a single CTRL-Z reverses the entire close. Phase 0 is **not**
in that batch — the passes it chains hold their own `action_id`s with
`source = periodic_classifier` (see
[Phase 0](#phase-0--catch-up-passes)).

An auto close chains after the turn that crosses the threshold, behind
that turn's pass when one is due, and holds the user-edit gate. A head
reversal (regenerate, swipe, an edit of the head turn, CTRL-Z of the
turn, rollback) and Cancel interrupt it, as they interrupt a pass: the
close is cancelled, its writes reversed, and it runs before the next
turn instead, with a toast saying so
([`classifier.md → Pipeline framing`](./classifier.md#pipeline-framing)).

The lore-management agent runs phases 3 and 4 as ordered tasks, each a
native tool-calling conversation: it reads the world through tools and
emits its writes as tool calls, which land as they run. A write refused
is handed back to the agent, which corrects or drops it, rather than
failing the close ([The agent](#the-agent)). What it writes beyond
phases 2–4's columns is the
[authorship contract](../data-model.md#authorship-contract)'s
chapter-close rows; see [3f — world upkeep](#3f--world-upkeep).

| Phase                     | Mode      | Drives                                                                                                           |
| ------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------- |
| **0. Catch-up passes**    | Both      | Bring periodic classifier current to chapter boundary                                                            |
| **1. Boundary selection** | Auto only | LLM picks a natural ending entry within the open region                                                          |
| **2. Chapter metadata**   | Both      | LLM emits title / summary / theme / keywords for the `chapters` row                                              |
| **3. Lore management**    | Both      | Lore, identity compaction, stackable normalization, awareness pin tuning, happenings consolidation, world upkeep |
| **4. Lifecycle review**   | Both      | Demote `active → retired` on chapter-scope evidence                                                              |

## The agent

Code holds the plan and the model does one task at a time. A multi-step
loop uses the provider's native tool calling, which models' chat
templates render their own way and models are trained on; the boundary
and metadata calls stay single structured replies.

### Run order

1. The catch-up passes ([Phase 0](#phase-0--catch-up-passes)).
2. Boundary selection, on an auto close.
3. Metadata, which writes the `chapters` row and each entry's
   `chapter_id`.
4. Stackable normalization, in code.
5. The Happenings task, once the range embed and clustering, in code,
   have found its clusters ([3e](#3e--happenings-consolidation)).
6. For each [part](#parts) of the chapter, the Lore, Identity, Threads,
   Upkeep and Lifecycle tasks.
7. The Awareness task.
8. The `retrieval_count` reset, in code, then `close_report`
   ([Review](#review)).

Embedding isn't a close step: writes flag rows stale, and the sync stage
before the next turn's retrieval embeds them
([`retrieval.md → Compute lifecycle`](./retrieval.md#compute-lifecycle)).
The one exception is 3e's clustering, which embeds first.

| Task       | Sub-jobs                                  | Reads the prose | Starts with                                                                                                                                                                                                                                    | Tools                                                                                              |
| ---------- | ----------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Happenings | [3e](#3e--happenings-consolidation)       | No              | The clusters code found, each row with its cast and who knows it                                                                                                                                                                               | `read_row`, `read_turns`, `merge_happenings`                                                       |
| Lore       | [3a](#3a--lore-creation)                  | Yes             | Lore titles, and the writes so far                                                                                                                                                                                                             | `read_row`, `create_lore`, `update_lore`                                                           |
| Identity   | [3b](#3b--identity-compaction)            | Yes             | Slow fields of the entities the part touches                                                                                                                                                                                                   | `search_world`, `read_row`, `update_character`, `update_faction`                                   |
| Threads    | [3f](#3f--world-upkeep)                   | Yes             | Open threads                                                                                                                                                                                                                                   | `read_row`, `update_thread`, `merge_threads`                                                       |
| Upkeep     | [3f](#3f--world-upkeep)                   | Yes             | Rows the part names, by name or keyword, that aren't in its scene or retired; places and items in its scene, not retired, with no keywords or a blank description; its happenings not yet common knowledge                                     | `search_world`, `read_row`, `update_place`, `update_item`, `set_keywords`, `mark_common_knowledge` |
| Lifecycle  | [Phase 4](#phase-4--lifecycle-review), 3f | Yes             | Active characters and items in the part's scene; active characters, items and factions it names, by name or keyword, and the active factions of the characters it holds; less characters a reply past the part has in its scene. Never a place | `search_world`, `read_row`, `retire_entity`, `flag_duplicate`                                      |
| Awareness  | [3d](#3d--awareness-pin-tuning)           | No              | The chapter's rows, the high-frequency set and the chapter's summary                                                                                                                                                                           | `read_turns`, `set_pin`                                                                            |

Happenings runs first so later tasks read the merged rows, and Awareness
last, once the merges and the chapter's other judgment are done. A task
with nothing to start from makes no call. Tuning can move a job between
tasks; the bound to keep is six tools a task.

### Conversations

By default (`split`), each task is its own conversation (`single` shares
one per part across its prose tasks, below). The system half holds the
instructions every task shares, including that this is an automated
system no one answers, and for a prose task the chapter or part (the
Happenings and Awareness tasks, which don't read the prose, hold the
instructions alone); the user half holds the
task's instructions, its starting rows and a code-built list of the
writes so far. Nothing task-specific goes in the system half: a prompt
is reused up to its first difference, so that would cost the chapter's
cache at every task. Holding the chapter there is the one exception to
the [stable system half](../architecture.md#system-and-user-halves): a
close's is stable across a part's tasks, not across the story. Each
task's user half names the branch's lead by handle and name, as a
pass's prompt does
([`classifier.md → What the classifier reads`](./classifier.md#what-the-classifier-reads)),
so "I" and "you" in the turns have a referent. The shared instructions
stay free of it, so the Happenings and Awareness tasks keep a system
half stable across the story. Where the lead changes, counting from the
lead the task names, a turn in the part carries a lead mark with its
handle; a close keeps one id map, so the handle, and the half's bytes
with it, hold across a part's tasks. On a template that puts the tools first (GLM, Qwen,
MiMo and Kimi among those checked) a task's own tool list already costs
it, which the switches below trade against.

A task ends when a reply finishes normally with no tool call; under
`single`, the next non-empty prose task in that part arrives as a user
message (barring an empty finish, below). The model's own message goes back
as the provider SDK returned it, keeping its reasoning and calls, so the
reasoning goes back on every step with no per-model logic. A step's
answers, the SDK's and the loop's, go back as one tool message in the
order of the calls, since a provider's chat template may label a result
by its tool alone.

Two switches on the agent profile, under a "Chapter close" label, choose
the shape (resolved once per close from `lore-mgmt`'s profile or story
override):

- **`closeConversation`**: `split` (default), a conversation per task,
  or `single`, one conversation per [part](#parts) across that part's
  five prose tasks (`Lore`, `Identity`, `Threads`, `Upkeep`,
  `Lifecycle`), which share the same prose-bearing system half.
  `Happenings` and `Awareness` hold no prose in their system half and
  always run in their own conversations. A single conversation needs a
  large window, and keeps only the model's memory of what it read: split
  sends fewer input tokens under any pricing.
- **`closeTools`**: `separate` (default), each task's own tools, or
  `shared`, the 14-tool union of the per-part prose tasks' tools (in
  canonical task order, first-seen deduplicated) on every prose task,
  which keeps the chapter cached on tools-first templates at some cost
  to a weak model. `Happenings` (3 tools) and `Awareness` (2 tools)
  always keep their own tool lists so non-prose tools (`read_turns`,
  `merge_happenings`, `set_pin`) are never offered to prose tasks.
  Disabled under `single` (where effective tool mode is always `shared`:
  a list that changed mid-conversation would invalidate everything after
  it). Code dispatches only the active task's own tools and refuses any
  outside-task tool call with the active task's allowed tool names; the
  refusal consumes the step and counts as a tool call (`noToolCalls`
  clears), logs `memory.close_tool_outside_task` (`debug`), and stays
  out of `close_report.calls` (it is a tool-scope slip, not a proposed
  write for Review).

**`single` conversation lifecycle and window overflow.** Under `single`,
each part opens one conversation shared across its non-empty prose tasks
(a task with nothing to start from appends nothing). Each task renders
its existing template unchanged — `# Writes so far` stays present so
writes from `Happenings`, earlier parts, and pre-reset steps stay
visible. On normal finish (a reply with no tool calls), the final
assistant message appends to the conversation so the next task's user
message follows an assistant turn. An empty finish clears the
conversation instead: a last reply with no text that isn't blank,
reasoning alone and no message at all included, since a template that
strips earlier turns' reasoning would leave an empty assistant turn.
Text up to a `</think>` is reasoning too, as a server with no reasoning
parser sends it. If a custom prompt pack renders a different system half
for one prose task than the active part conversation's, the conversation
resets before that task so its system half takes effect.

When a task runs on a conversation carrying earlier tasks' history,
outgrowing the window resets the conversation rather than failing or
stopping the task. Two things count: a context-window overflow (from the
pre-send check or a server 4xx), and a reply cut off at the window
(`cause: 'window'`), again on its one retry. A cut of any other cause
stops the task, carried history or not. What a reset does depends on the
step:

- **At task start (step 1, carried history):** the conversation resets to
  the task's own prompt and step 1 retries immediately without spending
  a step. Only if the prompt still overflows on that fresh step 1 does
  it fail the close (matching `split`); a second cut stops the task as
  `cut-off`.
- **Mid-task (step `s > 1`, carried history):** `start` re-runs against
  current SQLite state (reflecting writes landed in steps `1..s-1`). If
  nothing remains to start from, the task finishes cleanly and the
  conversation clears. Otherwise the task re-renders with updated
  `# Writes so far`, resets its conversation, and continues at the same
  step `s` within its remaining 64-step budget. A task resets at most
  once: if the fresh conversation still outgrows the window on a later
  call, the task stops early as `window`, or as `cut-off` for a cut
  reply (keeping what landed), and the conversation clears for the next
  task.
- **After any early stop (`budget`, `cut-off`, or a fresh-conversation
  `window`):** the task records its stop in `close_report.stopped` as in
  `split`, and the conversation clears before the next task so no
  dangling `tool` or `user` turn leaks across tasks.

Transparent conversation resets log `memory.close_conversation_reset`
(`debug`), naming the task that starts fresh, and do not appear in
`close_report.stopped` or the Review window. The clear after an early
stop or an empty finish logs as `prior-stop` or `empty-finish` when the
part's next prose task starts, and not at all when none does.

**Read check under `single`.** Every task starts with a fresh read set
seeded only from its own starting rows: reads and creates never carry
across tasks even inside one `single` conversation, because each task's
`read_row` exposes disjoint writable fields on the same entity. On a
mid-task conversation reset, the read set discards earlier `read_row`
and create entries and re-seeds solely from the fresh start's rows, so a
row counts as read if and only if all of the active task's writable
fields for it are present in the active conversation. Chapter-wide short
handles (`CloseIds`) never reset.

A story's `lore-mgmt` override carries the two switches itself, copied
from the assigned profile when the override was made; narrative and
other agent overrides omit them
([`story-settings.md → An override row`](../ui/screens/story-settings/story-settings.md#an-override-row)).

### Parts

A prose task reads at most half the model's window at a time, or 32k
tokens when the window is unknown. A longer chapter is cut into parts
between turns: a player's turn stays with the reply after it, since the
reply decides what the turn did, so no part ends on one. A turn over
the limit is a part alone, sent whole: a reply with the player's turn
before it, or an entry on its own such as the opening. Each part runs
the prose tasks in turn, which keeps its cache warm; under `single`,
each part is one conversation. Chapter-wide limits hold across parts,
and each part sees the writes so far. A part's writes cite only
its own turns: a turn of another part is refused as one outside the
chapter is, since the part never showed it. A part leaves alone what a
later part's turns wrote
([Tools and writes](#tools-and-writes)).

On a long chapter no single call sees the whole arc, and a rule refined
under another name in a later part can land as a second lore row, which
the review shows. Only chapters too big to send whole pay this.

### Tools and writes

- **`search_world`** matches names and keywords and returns ids with a
  line each, for what code can't pick out, such as "the capital". It
  answers at most 20 matches, best first (an exact name or keyword before
  a partial one), with a count of those omitted.
- **`read_row`** returns the fields the task may write. A row a task
  starts with counts as read when the start shows every field the
  task's tools write on it, and so does a row it creates. Lore's start
  shows titles alone, so a lore row takes a `read_row` before
  `update_lore`.
- **`read_turns`** is for the two tasks without the prose. It returns
  any turn of the branch up to the end entry, `system` rows aside, as
  the prompt shows it, lead marks included, at most ten a call, and names the rest as
  unread: a high-frequency awareness row can come from any chapter.
  Citations stay inside the chapter. A turn of an earlier chapter is
  readable once a listed row's learned-at turn names it, which gives
  it a handle. An answer's marks count from the lead the task names
  over the answer's own turns in position order, a mark naming its
  character by handle, and an answer holding a marked turn opens with
  a note on reading them: a mark says who "I" and "you" are from its
  turn to the next mark, over the task's lead line, and the turns
  before the first mark were written under the lead the task names,
  or with none when it names none. An answer with no marked turn has
  no note.

Every write carries `turns`, the cited turn ids, and `why`, one sentence
the review shows. The latest cited turn anchors the write's
[user precedence](./cadence.md#user-edits-and-classifier-writes). Row ids
are the prompt's short ids, as in a pass; a placeholder in a text field
is named before it lands
([`classifier.md → ID handling in classifier output`](./classifier.md#id-handling-in-classifier-output)).
A turn id names no row, so a text field the close stores that holds one
of its turns is refused, and so is a `traits`, `drives` or `agenda` list
with an entry that does, and a keyword it adds holding any id it shows:
a stored `t3` would name another turn in a later prompt, a stored row
id another row. Turns are cited in `turns`; a `why` only the review shows keeps them as written.
A keyword it adds over 120 characters is refused the same way
([`retrieval.md → Keywords schema`](./retrieval.md#keywords-schema)).

A write returns one of three results:

- `ok`, with the new id on a create. A value already stored is `ok` too,
  with nothing written: the model isn't wrong, and nothing was lost.
- `rejected`, with the reason and what to do: the row wasn't read, it
  cites nothing or a turn outside the chapter or its [part](#parts),
  it's over the lore cap or over a soft cap and longer than the stored
  list ([3b](#3b--identity-compaction)), it removes a keyword the user
  added, it breaks a rule of its sub-job, or the row moved or went
  since the task read it, saying where it went.
- `skipped`, when the field stands and a retry won't help: the user wrote
  it after the cited prose, or a later turn did, or it is a pin the user
  ever set ([3d](#3d--awareness-pin-tuning),
  [3e](#3e--happenings-consolidation)).

**A close leaves alone what later turns wrote.** A close runs after the
turns past its chapter but anchors before them, so it skips a field one
of them wrote, whichever writer it was, and a merge touching a row they
touched is `skipped` whole. A rollback's undo would otherwise write over
the close, and older chapter evidence over a newer fact. Those turns
fall in the next chapter, whose close reviews the same rows. A
[part](#parts)'s task leaves alone what a later part's turns wrote on
the same grounds: they are newer evidence than any turn it read, and
the later part's tasks read them. It gives up an earlier part
correcting a wrong later write, which stays until the user or a later
close fixes it. A row a later part's turn created counts as written in
every field, so an earlier part writes nothing to it, and detail only
the earlier part's turns hold is lost to the close.

A write counts as a later turn's when it anchors past the task's last
turn, the end entry for the last part and a chapter-wide task, or has
no anchor and belongs to a turn past it. A `retrieval_count` bump
doesn't count, or most merges of recently retrieved rows would be
refused. The reset is exempt too: a count is a frequency signal, and
the edge a stale one leaves is recorded in
[3d](#3d--awareness-pin-tuning). A `chapter_close` delta doesn't count
either, so this close's earlier writes, which anchor on the end entry,
never read as a later part's, and work a divider-only removal kept
([Deleting a chapter](#deleting-a-chapter)) doesn't read as a later
turn's when the chapter closes again.

A step's calls run in order, and each lands all or nothing on failure.
Precedence doesn't fail a call: when some of its fields are protected,
or one of its writes is refused and another lands, what can land does,
and the result is `ok` naming the fields that didn't, each with its
reason. When nothing lands, the result is `rejected` with the first
refusal's reason, else `skipped` with the first protection's, and a
field lost for another reason is still named with its own. A merge is
the exception and skips whole ([3e](#3e--happenings-consolidation)).

### When a task stops

A task's budget is 64 steps per part, raised from 24 after the dev model
went one call per step through Upkeep's 43 rows. Each step's output is
bounded by the max output of the profile or the story's override, else
16,384 tokens, raised from 8,000 after a seven-task measure's 342
finished steps and 8 attempts cut off there (a cut reply is not a step);
a model can reason through its whole limit and never reply. The default
goes out as it is, and so does
[the boundary call's](#phase-1--boundary-selection): a model whose output
cap sits below it gets a 4xx on every call, which reads as an unknown
failure and isn't retried, and a server that counts `max_tokens` against
the window (vLLM) refuses a call whose prompt plus it exceeds the
window. That refusal reads as an overflow (its "maximum context length"
wording is among the overflow keywords; that wording is the server's
known behaviour, not checked live) and becomes a context-window error:
on the boundary call or a task's first step on a fresh conversation it
fails the close, and on a later step on a fresh conversation it stops
the task as `window`, which the review reads as "outgrew the context
window" (under `single` with carried history, the conversation resets
once first; see [Conversations](#conversations)). It isn't confined to small windows: any
call whose prompt passes the window less 16,384 is refused (49,152 on a
65,536 window), which a late step under the 64-step budget can reach,
and a window under roughly 47k refuses even a full part's first step.
The remedy for both cases is the profile's max output, or the story's
override, set to what the model and server accept
([`model-settings.md`](../ui/patterns/model-settings.md)); clamping a
default to the window is
[parked](../parked.md#clamp-a-default-max-output-to-the-window). Each attempt of a close's boundary, metadata, summary-regen, or tool-step
call takes the per-attempt timeout rule (profile/override `timeout` when
set, else 300 s per attempt, retrying once on a provider timeout with a
fresh attempt window; see
[`generation-pipeline.md → Two retry tiers`](../generation-pipeline.md#two-retry-tiers-both-at-phase-level)),
and a step's one retry after a cut-off or a filter stop starts a fresh
`callWithRetry` run whose attempts each get the full per-attempt bound:
the cut attempt is the one most likely to have spent the first bound,
and a second cut at most stops the task, where a timeout fails the
close.

Three things stop a task early. It keeps what landed and the review says
so:

- It reaches its budget.
- Its conversation outgrows the window partway through on a fresh
  conversation. A task's first call on a fresh conversation not fitting
  is a failed call instead (under `single` with carried history, the
  conversation resets once first; see [Conversations](#conversations)).
- A reply is cut off or stopped by a filter, and again on its one
  retry. Neither counts as a finished task, whatever it holds. (Under
  `single` with carried history, a cut at the window resets the
  conversation once first; see [Conversations](#conversations).)

The step budget is one for every task, shared alike, and it is what ends
a task stuck in a loop: a refused call spends a step like any other.
Ending a task after consecutive refused steps is
[parked](../parked.md#stop-a-task-that-makes-no-progress).

### Logs and anchors

Phases 1–4 share one `action_id` and `source = chapter_close`, and every
delta anchors on the chapter's end entry. A rollback past that entry
spares the close, and one into the chapter takes all of it, its
`chapter_id` stamps included
([`data-model.md → Survival anchor`](../data-model.md#survival-anchor)).
A close writes no story entries.

### Tool calling

`toolCalling` is a capability flag
([`data-model.md → App settings storage`](../data-model.md#app-settings-storage)),
detected where a catalog publishes it: on the same normalized endpoint,
a fetch that publishes it replaces the stored detected value on each
refresh and one that doesn't keeps it; editing the provider's endpoint
or running `Clear model cache` wipes `cachedModels` and `cachedAt`
together. Which catalogs publish it, and in which field, is in
[`architecture.md → Detection`](../architecture.md#detection). A user's
own setting lives in `capabilityOverrides[modelId].toolCalling` beside
`contextWindowOverrides` (explicit `false` disables a detected-on flag;
deleting the key inherits detection again), so it survives refreshes,
endpoint edits, and cache clears and applies to `customModelIds` as
well. A close runs unless the
flag is off, since many servers publish nothing about tools. Off stops
the close at pre-flight, which surfaces as any close's pre-flight
failure does: the system entry when it fails a Send, the system entry
and a toast when it fails the close modal's confirm, a toast otherwise
([`generation-pipeline.md → Config pre-flight validation`](../generation-pipeline.md#config-pre-flight-validation)).
App Settings warns on the `lore-mgmt` assignment long before that. A
close on a model that takes the tool list and answers in plain text
finishes every task with no writes; the review says no task called a
tool. That note needs a reply that came back whole. A close whose tasks
had nothing to start from sends no step, and one whose every step
outgrew the window or came back cut off or filtered lists those stops
instead; neither review says anything of the model.

## What chapter-close no longer owns

Per the cadence stratification, two responsibilities moved out:

- **Staged-entity promotion** — moved to the periodic classifier.
  Mid-chapter introduction is normal narrative pacing; chapter
  boundaries are the wrong cadence.
- **Per-turn state mutations** — entirely piggyback's territory.
  Chapter-close never touches `visual.*`, `current_location_id`,
  inventory, `worldTime`, etc.

Awareness compaction also reshapes: was eager
"summarization-and-delete" of low-salience awareness rows; is now
**enforced at write time** via a `UNIQUE(branch_id, character_id, happening_id)`
constraint on `happening_awareness` plus upsert semantics in the
classifier and user-edit paths. Embedding-driven retrieval lets the
bench grow without performance pressure, and duplicates can't
accumulate in the first place. The
[Multi-axis salience parked entry](../parked.md#multi-axis-salience)
flagged the cost of eager summarization losing detail; upsert is the
cleaner shape than chapter-close sweeps.

## Phase 0 — catch-up passes

Before lore-mgmt and dedup phases run, the periodic classifier must
be current with the chapter boundary. Otherwise lore-mgmt operates
on a partial happening graph (recent turns un-classified) and dedup
can't find rows the classifier hasn't written yet.

**Phase 0 is a chain of ordinary passes.** Whatever starts a close —
a turn crossing the threshold, the user's manual close, a close owed
at the next Send, a close entry's `Retry` — starts a pass first when
entries are unprocessed, whether or not the cadence is due, with the
close still owed. A pass's `chainsTo` returns another pass while a
close is owed and entries remain unprocessed, and the close once none
do ([`classifier.md → Pipeline framing`](./classifier.md#pipeline-framing)).
A [re-run](#re-running-a-close) catches up the same way, through its
chapter's end only.
A close the threshold owes keeps no record; only a manual close
records its end entry.
Each pass covers one window, up to
`classifierWindowMaxEntries` entries, so a backlog takes several, each
holding the gate. Nothing is ever in flight to drain: the passes and
the close run one after another under the gate.

**Phase-0 writes stay off the chapter-close batch.** Each pass carries
its own `periodic_classifier` `action_id` and per-fact provenance
(`deltas.entry_id`) like any pass — never the phases-1–4 chapter-close
`action_id`. So CTRL-Z of the close (an `action_id`-group reversal of
phases 1–4) leaves phase-0's facts about the surviving, now-un-chaptered
turns intact, and a later deep rollback into the chapter spares them by
the survival-anchor predicate (see
[`data-model.md → Entry mutability & rollback → Survival anchor`](../data-model.md#survival-anchor)).

**A failed pass stops the chain.** The close doesn't run over
unclassified prose: the pass runs before the next turn like any failed
pass
([`classifier.md → Failure policy`](./classifier.md#failure-policy)),
and the close, still owed, follows it.

## Phase 1 — boundary selection

**Auto mode only.** Manual user-triggered chapter close skips this
phase; the user-supplied entry is the boundary.

The boundary selection agent reads the candidates' first and last
sentences and the active threads, and picks a natural ending — scene
transition, time skip, arc-beat resolution, or narrative pause.

**Candidates.** Code offers the turns where the chapter would hold
between half and one and a half thresholds, never the newest reply. The
lower limit stops an early pick making a tiny chapter that closes again
on the next turn; the upper limit closes a story that turns auto-close
on late in sensible sizes, one per turn. The newest reply stays out
because regenerating it, the commonest reversal, would reverse the
whole close.

A chapter ends only on an `ai_reply`, so a candidate is a reply. A
`system` entry deletes with no delta and would strand the anchor, the
`opening` is the rollback floor, and a `user_action` splits a turn. With
no candidate, the latest reply in the open region before the head is the
end, with no model call, else the head if it's a reply. With one, that
candidate is the end, with no call either: every usable answer would name
it, so a call could only fail the close. A region with no
reply owes no close
([`generation-pipeline.md → chainsTo on predecessor`](../generation-pipeline.md#chainsto-on-predecessor)).

**Prompt context:**

- The candidates by position, each by its opening and closing sentences
  (compact representation; entries have no title, and full prose would
  blow context on long open regions). A sentence over the cap keeps its
  start when it opens the reply and its end when it closes it, since the
  end is where the turn stops.
- The range every candidate keeps the chapter within, half to one and
  a half thresholds, stated as a range so the count favours none of
  them (a running total beside the target read as "end now" on the dev
  model).
- The branch's active threads.

**Output (structured):**

```
{
  end_entry_id: string,
  rationale: string  // one sentence explaining the choice
}
```

**Validation.** `end_entry_id` must be a candidate's turn handle (`t1`,
`t2`…), which code resolves to its entry. Invalid output triggers the
standard `callWithRetry` same-prompt retry (per
[`generation-pipeline.md → Error, cancel, and retry`](../generation-pipeline.md#error-cancel-and-retry)).
An unusable reply across the retry budget, or one cut off at its output
bound, ends the chapter on the latest candidate: the newest reply whose
chapter would hold at most one and a half thresholds. That loses
nothing and keeps the upper bound on a region that grew past it, as one
does when auto-close is turned on late or the threshold lowered; in the
usual case, a region that just crossed the threshold, it is the reply
the no-candidate fallback would take. The call sends a 16,384-token max
output when its settings set none (raised from 8,000, which cut off 3
of 10 picks on the dev model), so a reasoning spiral costs one
bounded reply
([`generation-pipeline.md → Cut-off replies`](../generation-pipeline.md#cut-off-replies)).
A provider failure is a failed call. (Prompts aren't generated on the
fly — the retry contract is "same prompt, sampling variance catches
transient malformed output.")

The chapter `start_entry_id` is automatically the entry after the
previous chapter's `end_entry_id` (or position 1 if first chapter).

## Phase 2 — chapter metadata

The metadata agent reads the closed range and emits structured
metadata for the `chapters` row. A chapter in several [parts](#parts)
takes one call per part for its summary and a last call that merges
them.

**Prompt context:**

- The closed range's entries (the chapter's content), or a part's
  (below).
- The previous chapter's summary, if any, for narrative continuity.
- The open threads: titles and statuses of threads that are pending or
  active. The status tells the model which one the story follows and
  which it knows of but doesn't pursue yet.
- The story's mode, since the user's turns are read by it
  ([`ui/principles.md → Mode`](../ui/principles.md#1-mode--users-relationship-to-the-story)).
- The branch's lead by name and the narration, in the user half, so the
  model knows whose "I" and "you" the turns narrate; where the lead
  changes, a turn carries a lead mark
  ([`architecture.md → System and user halves`](../architecture.md#system-and-user-halves)).

A part's call reads its own part's entries, with the mode, the lead and
the narration. The merge reads no turns: only the part summaries in
order, the previous chapter's summary and the open threads, and no mode,
lead or narration.

**The summary is told in the third person**, naming each character as
the prose does, the lead included, never "I" or "you" outside quoted
speech, whatever the narration's person. Later prompts recall it under
whatever lead the story has then, so it can't lean on who "I" was. A
part's summary and the merge follow the same rule.

**Output (structured):**

```
{
  title: string,        // user-editable; LLM-suggested
  summary: string,      // 2-4 sentences distilling chapter content
  theme: string,        // short thematic tag — "betrayal" / "first contact" / etc.
  keywords: string[]    // 3-8 keywords for browse/navigation
}
```

The `keywords` here are **chapter-level browse keywords**, distinct
from `lore.keywords` retrieval keywords. Not load-bearing for v1
retrieval — embedding similarity over candidates is the retrieval
signal. They surface in the Chapter Timeline.

**Failure mode:** a call that still fails after its retries, parse
failures included, fails the close ([Failure modes](#failure-modes-and-atomic-rollback)).
The chapter's summary feeds retrieval, so a placeholder would be a quiet
loss. A create or stamp that doesn't land fails the close too: the
create and the stamps land as one group, and a chapter row must sit
over a fully stamped range.

Re-running metadata alone on an existing closed chapter is owned by
[`chapter-summary-regen`](#regenerating-a-chapter-summary), which reuses
this phase's part cutting, prompt templates, and structured schema.

## Phase 3 — lore management

The substantive phase: six sub-jobs, run as the [tasks](#the-agent)
above. Each task starts from its rows and reads the rest through tools,
seeing a field's current value before it writes it
([`data-model.md → Authorship contract`](../data-model.md#authorship-contract)):

- Closed range entries (the chapter's content), or a [part](#parts)'s
  for a task that runs per part.
- The branch's lead by handle and name.
- Existing lore rows — titles, bodies on request.
- The entities the part touches, with their state, and the rest of
  the world on request: places, items and factions off the scene.
- Happenings and awareness rows in the range, threads, and the
  high-frequency awareness set (3d).

### 3a — lore creation

**Conservative bias** — old apps erred proactive and produced lore
spam. The criterion for emitting a new lore row:

> The chapter explicitly **establishes** a definitional world-rule,
> magic system, religion, faction-charter, cosmology, or IP-specific
> terminology. "Establishes" means the prose explains how something
> _works_ or _is_, not just _mentions_ it.

| Prose                                                                                                                                                     | Lore? | Why                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------- |
| "Aria visited the temple of Vael."                                                                                                                        | No    | Visit is an event (happening), not a world-rule.  |
| "The temple of Vael is a relic of the Eldritch covenants, where blood-bound priests once communed with the Forgotten Hour through ritual exsanguination." | Yes   | Definitional explanation of a religious practice. |
| "The Aetherium was acting up again."                                                                                                                      | No    | Mention without explanation.                      |
| "The Aetherium runs on the kinetic resonance of crystalline lattices; without daily harmonic tuning by the keepers, the entire grid faults within hours." | Yes   | Definitional mechanism explanation.               |

**Output per lore creation:**

```
{
  title: string,
  body: string,        // classifier-authored; user can edit
  category: string,    // freeform: "magic-system" / "religion" / etc.
  keywords: string[],  // initial keyword set for retrieval (user can edit)
  priority: 0,         // the user's default too, so AI lore never outranks the user's
  injection_mode: 'auto'   // default; user can change
}
```

**Discipline at the prompt level:**

- **Hard cap of 3 lore creates per chapter** by default, tunable
  app-wide via `app_settings.close_lore_create_cap` (`closeLoreCreateCap`,
  integer `0..20`, default `3`, surfaced under App Settings → Memory →
  App-wide limits). Prevents runaway generation when a chapter happens
  to introduce many world details. Each close snapshots the cap at
  close start so mid-close edits do not shift the bound across parts.
  When set to `0`, automatic lore creation is disabled while
  `update_lore` remains active: if the branch has no existing lore
  rows, `3a` skips cleanly (`startLore` returns `null`, saving an LLM
  call); if the branch has at least one lore row, `3a` runs with
  `create_lore` omitted from its tool list and
  `closeLoreLimits: { creates: 0, left: 0 }`. A call to the omitted tool
  is an unknown one, which the SDK answers itself, so `planCreateLore`'s
  `lore-cap` refusal is then a backstop such a close never reaches.
  Under `shared` tools the union omits `create_lore` too, so every prose
  task is offered 13 tools.
- **Cited evidence required.** Each lore create must include a
  one-sentence justification citing the prose passage that
  established the rule. If the agent can't cite, it shouldn't
  create. An uncited create is rejected and handed back.
- **A body, always.** A lore row without one exports a file its own
  import refuses.
- **A bounded body.** A body grows by at most 1,200 characters over the
  body as it stood before the close, across all the close's calls and
  parts, so a create's is at most 1,200 characters: the length a pass
  clamps a new row's description to
  ([`retrieval.md → What gets embedded per type`](./retrieval.md#what-gets-embedded-per-type)).
  A longer one is refused with its length, never cut, so a runaway
  loop can't land and a user's long body stays editable.
- **Existing rows too.** When the chapter establishes more about a
  rule a lore row already holds, the agent extends or corrects that
  row's body and keywords instead of creating a second, the user's
  rows included, under the precedence the citation anchors. A create
  whose title a lore row already holds, or a retitle to one, trimmed
  and case-folded, is refused, naming that row; an update's other
  fields still land.

### 3b — identity compaction

For each entity active in the chapter, the agent reviews their
identity arrays — `traits`, `drives`, `agenda` (faction-only) — the
periodic classifier first wrote when it created them,
against soft caps from
[`data-model.md → Soft caps`](../data-model.md#soft-caps--compaction-discipline)
(`traits ≤ 8`, `drives ≤ 6`, `agenda ≤ 4`).

**What the task starts with.** The characters the part's turns list in
their scene data, whatever their status, and the factions of a starting
character (`faction_id`) or named in the part's turns by name or keyword. A
character the prose only mentions is left to `search_world`.

**Operations the agent may make.** It sends each list whole
(`traits: [...]`) and code checks the soft caps, so it never plans these
one by one. A list over its soft cap is refused only when it is also
longer than the stored list, so a row already over its cap, from a user
edit or an import, can shrink, or swap entries at the same length:

| Op          | Trigger                                                                                              | Discipline                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **Add**     | Chapter prose evidences a new trait/drive/agenda                                                     | Subject to soft cap; if at cap, must replace not append        |
| **Replace** | Adding past soft cap, OR new entry supersedes old (e.g. drive resolved)                              | Drop one to make room; cite which                              |
| **Dedup**   | Two entries are synonyms ("brave" + "courageous")                                                    | Merge to one; pick the more general or more evidenced spelling |
| **Prune**   | Chapter explicitly contradicts an existing entry (e.g. "former alcoholic" 10 chapters past sobriety) | Remove only when contradiction is unambiguous                  |

**Discipline:** don't churn stable identity. "Brave" doesn't get
removed because the chapter happened not to show bravery; it gets
removed only when the chapter explicitly contradicts it. An empty list
reads as left out, so the close can't prune a list's last entry.

**Beyond the arrays.** A character's `voice` and a faction's `standing`
are rewritten whole when the chapter shows them changed, and an
entity's `description` when the chapter materially changes who or what
it is (the stable boy who became the king's champion), never for
detail the state slots already carry. A blank `description`, `voice` or
`standing` may be filled when the cited turns show it, and from then on
follows the same rules.

**Cited evidence:** like lore creation, each write requires prose
citation, and the latest entry it cites anchors the write's user
precedence: a user edit made after that prose stands
([`cadence.md → User edits and classifier writes`](./cadence.md#user-edits-and-classifier-writes)).
An uncited write is rejected and handed back.

### 3c — stackable normalization

Across every character's `state.stackables` record on the branch, code
folds variant spellings of one fungible onto one key, per
[`data-model.md → Soft caps`](../data-model.md#soft-caps--compaction-discipline):

- Each key folds as the stackable writers fold one, by case and
  spacing, counts summed: `Gold` and `gold` become `gold`.
- A plural then folds onto a singular some record on the branch holds.
  The key's last word tries `-ies` to `-y`, then `-es`, then `-s` but
  never `-ss`, and the first form a record holds wins: `arrows` joins
  `arrow` when someone holds `arrow`, and `glass` alone stays. The
  `-es` ending folds onto its stem only when the stem ends in s, x, z,
  ch, sh or o, so `torches` joins `torch` and `capes` never reads as
  `cap`. One step only, and a key another key folds onto stays put:
  `{ buses, bus, bu }` becomes `{ bus, bu }`. A singular ending in
  `s` also folds onto a held key one `s` shorter, `{ bus, bu }`
  becoming `{ bu }`: a false fold, accepted as rare. The endings are
  English, so in a story in another language most plurals stay apart.
- A record the user wrote after the end entry, or a later turn wrote,
  is left whole: folding some of its keys would bring an old spelling
  back beside the user's. A record whose folded form would break the
  schema's bound on a stackables key, which lowercasing can lengthen
  past 40 characters, is left as stored, and so is one holding a
  `__proto__` key before or after folding, which an undo can't restore.

Every record that changes lands in one group anchored on the end entry,
and its undo yields whole to a later write of the record
([`generation-pipeline.md → Reverse-replay`](../generation-pipeline.md#reverse-replay)).
Abbreviations and synonyms, such as `gp` or `coin` beside `gold`, are
beyond it: LLM-driven semantic merging is parked; if real usage shows
the algorithmic floor isn't enough, escalate.

### 3d — awareness pin tuning

The agent reviews awareness rows from two sources:

- **Closed-chapter rows** — awareness extracted during the just-closed
  range. Standard review.
- **High-frequency rows from across the story** — awareness rows
  from any chapter whose `retrieval_count`, the retrievals since the
  last close, puts them among the top N. Surfaces rows that the
  classifier originally severity-judged conservatively but that
  retrieval has been picking up consistently.

The agent does **not** see individual `retrieval_count` values —
just membership in the high-frequency set ("these rows have been
coming up a lot lately"). Removes the temptation to anchor on numeric
ranking; keeps the judgment narrative ("are these still load-bearing
for the current arc?") rather than data-analytical.

**Operations:**

- **Bump up** (toward 1) — for closed-chapter rows that turned out
  structurally load-bearing for chapter themes, OR for high-frequency
  rows the agent confirms are still load-bearing.
- **Bump down** (toward 0) — for closed-chapter rows that the
  classifier severity-judged high but turned out incidental.

`set_pin` writes `decay_resistance` alone, on a listed row by its
handle. Its bounds hold from the pin the Awareness start showed:

- A close raises a pin by at most 0.2 over that pin, and refuses a
  bigger raise as `pin-raise-too-large`. Within one close a pin moves
  freely between its floor and that ceiling, so a row can be tried
  again.
- A row listed only for its frequency has the shown pin as its floor,
  by the one-way rule below; this chapter's rows may go down to 0.
- A pin the user ever set is left as they set it: `skipped`, raise or
  lower, whatever turn the call cites, since a pin is the user's
  preference, not a fact about the prose. A row the user created counts
  as one whose pin they set, except a row a World
  [merge](../ui/screens/world/world.md#merge) moved to the kept
  character: the merge re-creates it as the user's, but its pin keeps
  the owner it had on the moved character, so a pin a pass or a close
  set stays theirs to tune. A pin the user set on a row the merge drops,
  because the kept character already knows the happening, carries to
  the kept row when that row's pin isn't the user's
  ([`world.md → Reversibility`](../ui/screens/world/world.md#reversibility)).
  Other fields give way only to a user edit after the cited turn
  ([Tools and writes](#tools-and-writes)).

**One-way frequency signal.** The frequency-driven candidate set
only triggers consider-bump decisions, never demote-on-frequency.
Demoting "frequent but irrelevant" rows revives the feedback-loop
concern (rows that fall out of retrieval get demoted, fall out
more, eventually invisible). User-driven demotion is the explicit
path; frequency-driven auto-demotion is not a v1 feature.

**Selection mechanism for high-frequency set:** **per-chapter
counter, reset at chapter close after phase 3d commits**. Counts
accumulate during a chapter via ranker-side increments (each
injected row gets its `retrieval_count` bumped, delta-logged under
the turn's `action_id` for rollback correctness). At chapter close,
the top 20 by the counts accumulated since the last close form the set,
a constant tuning will move; the agent reviews them. After the
Awareness task, the last one, all counts reset to 0, whether or not the
task stopped early: the reset is a delta per row under the
chapter-close `action_id`, all landing as one group that
[History](../ui/screens/world/world.md#history-tab) doesn't show.

The counter covers every turn up to the close, not up to the chapter's
end. A close runs after the turns past its end (an auto close never ends
on the newest reply, [Phase 1](#phase-1--boundary-selection)), so their
retrievals count toward this close's set, and the next chapter's
counting starts at the close, not at its first turn. Bounding it at the
end would make the reset carry each row's later bumps across the close;
a few turns' frequency signal landing one chapter early isn't worth
that.

The counter stays exact across a close's reversals, since an undo
treats it as a counter: a bump's undo subtracts it, and the reset's
undo gives back the prior count plus the bumps after it that survive
([`generation-pipeline.md → Reverse-replay`](../generation-pipeline.md#reverse-replay)).
Rolling back turns past the chapter's end that ran before the close
(the close stands) leaves the reset's 0, and CTRL-Z of the close gives
a merge's kept row ([3e](#3e--happenings-consolidation)'s survivor) its
count from before the merge plus the bumps logged since.

**Why per-chapter reset, not lifetime accumulation.** Lifetime
counts create a Matthew-effect feedback loop — early-popular rows
ossify in the top-N because their accumulated count can't be caught
by late-emerging rows, even when the late ones are more relevant
to the current arc. Per-chapter reset breaks this: each chapter's
top-N reflects that chapter's retrieval activity. A row that's
_genuinely_ load-bearing across many chapters keeps re-entering
top-N at each chapter close (accumulating bumps over time, drifting
toward dr=1.0); a transiently-hot row gets bumped once and then
falls out as the arc moves on.

The agent self-regulates within each chapter close — it sees the
row's current `decay_resistance`, so a row already at dr=0.9 with
high frequency doesn't get re-bumped unnecessarily.

Conservative bias on closed-chapter rows — don't touch most.
Only adjust when chapter context makes the original
`decay_resistance` clearly wrong.

**The start.** Rows list under their happening, each with its
character, `decay_resistance`, source, the turn it was learned at and
the list it came from; a row in both lists shows as a closed-chapter
row. The high-frequency set is every row with a count above 0, highest
first, ties by id, at most 20, read after the Happenings task so a
merge's summed counts count. It leaves out a row a later turn created,
learned after the chapter's end, and a row whose pin is the user's by
the rule above (one they ever set, or a row they created, a moved row
keeping its pin's owner), since `set_pin` skips both; the next rows by count
take their places. It keeps the rows of retired characters. Both lists
leave out the rows of a common-knowledge happening, where a pin reaches
nothing. The chapter's summary comes with the lists. The chapter's rows
are not bounded; the size the start reaches on the dataset chapter is
measured in
[`followups.md → Tuning and play testing`](../followups.md#tuning-and-play-testing).

### 3e — happenings consolidation

Happenings can drift toward over-granularity at scale (3-6k
happenings over 60 chapters projected per
[`retrieval.md → Scale assumptions`](./retrieval.md#scale-assumptions)).
Sub-job 3e identifies clusters that should merge.

**Candidate identification (algorithmic, no LLM):**

The close first embeds the happenings in its range: the catch-up passes'
rows have no vectors until the next sync stage, and only a re-run of the
close revisits a closed range, so their duplicates would otherwise stay.
The embed takes the 300 s bound per-turn retrieval's embeds take, and an
embedder failure, the bound's expiry included, fails the close; a local
embed has to answer the bound for that
([model-management.md → Removal](./model-management.md#removal)). It then
clusters happenings within the closed chapter range by:

- Embedding similarity ≥ 0.80 (cosine).
- `happening_involvements` overlap ≥ 50%: the characters two rows
  share, over the smaller cast.
- `occurred_at_entry_id` proximity: anchors at most 3 entries apart by
  position, counting the range's entries other than `system` rows.

All three criteria must hold between every two rows of a cluster, so
no chain drifts. A row with no character among its involvements, or no
`occurred_at_entry_id`, clusters with nothing. Clusters form by
strongest-pair-first complete linkage: every pair meeting all three
criteria is considered in descending cosine, ties by anchor then id,
and the clusters holding a pair's two rows merge only when every cross
pair meets all three too. Each row ends in at most one cluster, with no
size limit; a cluster of ≥ 2 rows is passed to the LLM for judgment.
The start shows each row with its cast and who knows it (a
common-knowledge row reads as known by every character), and the prompt
keeps apart happenings whose merge would tell someone something new.

**LLM judgment per cluster:**

| Decision                 | When                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| **Merge into composite** | Same cast + close time + complementary semantics (sequential phases, one builds on the other, parallel aspects of one event)      |
| **Keep distinct**        | Antonymous narrative meaning ("Aria swore the oath" + "Aria broke it"), different awareness implications, distinct material beats |
| **Delete redundant**     | Same event extracted twice with different framings; keep the more detailed, delete the duplicate                                  |

**Lean toward merge** on tight clusters. Cost asymmetry: under-merging
carries duplication that compounds at scale; over-merging
loses some temporal precision but composite descriptions preserve
the substantive facts. The aggressive-merge default is right at v1's
projected volumes.

`merge_happenings` covers the first and the last: a delete of a redundant
row is a merge that keeps the kept row's text. Keep distinct is no call.

**Mechanical merge:**

- `description` — composite, LLM-authored ("X happened, then Y"), in
  the third person, by the summaries' wording of the rule
  ([Phase 2](#phase-2--chapter-metadata)) rather than the pass's
  ([`classifier.md`](./classifier.md#what-the-classifier-writes)).
- `title` — pick the more general, or LLM-authored composite. Both
  texts are cut to the bounds the app's writers keep, never refused.
- `occurred_at_entry_id` — earliest of the cluster by entry position (the
  later events' precise timing is lost; acceptable v1 trade). Of the time
  pair the merge sends only `occurred_at_entry_id`, and only when it
  moves: every clustered row has an anchor, so `temporal` stays null.
- `common_knowledge` — kept when any merged row has it: dropping it
  would hide a happening from everyone it reached.
- `category` and `icon` — the kept row's stand.
- Involvements carry over to the kept row, one per involved entity; one
  the user removed from the kept row after the cited prose stays removed.
- Awareness rows merge per-character via the
  `UNIQUE(branch_id, character_id, happening_id)` upsert: max
  `decay_resistance`, earliest `learned_at_entry_id` (by entry position,
  a missing anchor losing to any), summed `retrieval_count`, and the
  source strings joined with `; `, each once in the order first seen,
  the kept row's first. The first source stands whole and a later one
  joins only if the joined text stays within 120 characters, else it is
  skipped and the next is tried, so no stored source is ever cut. A
  user-written row's values stand when the user wrote them after the
  cited prose, and a pin the user ever set stands whatever turn is
  cited, as in [3d](#3d--awareness-pin-tuning): the kept row's isn't
  sent, and an absorbed row's protects the merge (below).
- Deleted rows are delta-logged for rollback.

**A merge lands whole, once per row.** Code checks user precedence on
every row of a merge before any of it lands, so a merge can't delete a
row while its composite is skipped: one protected row skips the whole
merge, as does a row a later turn touched. An absorbed row is protected
by a user edit of it or its link rows, a link row the user deleted
after the prose included, and by a pin the user ever set on one of its
awareness rows, whatever turn is cited: merged, the pin would move to a
row the close writes, which `set_pin` no longer reads as theirs, or give
way to the kept row's higher pin. The kept row is protected only by a
user edit of a field the merge writes, since its other fields lose
nothing to a merge. A merge can't absorb a row this close already
wrote, since redo refuses an update and a delete of one row in one
group, and CTRL-Z of the close would then be refused for good. The
agent merges everything in one call instead of in a chain.

**Conservative override:** when the LLM is uncertain about cluster
membership, default to keep-distinct.

### 3f — world upkeep

The rest of what the chapter shows about the world, which no faster
writer could see whole. Each write cites its evidence, under the same
conservative bias as the sub-jobs above:

- **Descriptions** rewritten on a material change (3b).
- **Off-scene conditions.** A place's or an item's `condition` when
  the chapter shows it changed while the scene was elsewhere ("news
  came that the capital burned"); the per-turn writer keeps the ones
  it showed.
- **Keywords.** New aliases the chapter used, including the first
  ones for places and items the per-turn writer created bare; removal
  of a keyword an AI added that no longer fits, never one the user
  added, and never one a live collision flag's pair rests on, since
  that would end a question the user hasn't answered.
- **Places.** A place's parent when the chapter places or moves it,
  and the top-level mark for an unplaced place nothing could contain
  ([`data-model.md → LocationState shape`](../data-model.md#locationstate-shape)).
- **Threads**, as their own task. Duplicates merged, descriptions brought
  up to date, and a thread resolved or failed when the chapter settles it
  or leaves it plainly abandoned, through `setThreadStatus` with the
  latest cited turn. When the latest cited turn precedes the thread's
  opening, a status's `resolved_at_entry_id` takes the opening, as a
  pass's closing turn does
  ([`classifier.md → Threads`](./classifier.md#threads)); precedence still
  reads the cited turn. An active thread costs every turn's prompt
  until it closes ([`classifier.md → Threads`](./classifier.md#threads)).
  A merge follows 3e's rules: nothing links to a thread, so it is an
  update and a delete. The merge writes only the kept row's title and
  description; its status, entry refs, category, icon and injection mode
  stand. Absorbing an `active`
  thread is refused unless the kept row is `active` too, since the kept
  row would drop the thread from the narrator's prompt with no write
  saying so. The refusal says to keep an active one, then settle it with
  `update_thread` if the chapter resolved or failed it. Absorbing a
  thread whose injection mode is `always` or `disabled` is refused
  unless the kept row has the same mode, since the kept row's mode would
  undo the user's setting with no write saying so, and only the user
  writes it
  ([`data-model.md → Authorship contract`](../data-model.md#authorship-contract)).
  An `auto` thread may join a row of either mode. The refusal says to
  keep that thread instead, or to leave the threads apart. Every
  refusal's answer names each keep that would land; when none would, the
  refusal says to leave the threads apart. The Threads start shows a
  mode the user set beside each thread's status, as `read_row` shows it.
- **`common_knowledge`** on a happening the chapter shows has spread
  to everyone: news is a chapter-scale judgment. A wrong flag makes
  every character aware, so the bar is explicit spread in the prose.
- **Collision flags**, in the Lifecycle task. A flag on a row the agent
  judges a duplicate of another ("the hooded stranger" and Kael), for
  the user to merge. Its reason is `duplicate`, which holds while the
  partner exists, whatever the names, since the pair is usually no
  namesake pair
  ([`world.md → Surfacing`](../ui/screens/world/world.md#surfacing)).
  When either row already holds a live flag naming the other, the close
  re-marks that flag `duplicate` on the row that holds it, both rows'
  flags in one write when each names the other, so every resolve dialog
  gives the close's verdict. A flag already `duplicate` stays as it is,
  and each row's precedence guards its own flag. Otherwise the flag goes on whichever row of the pair
  is free: the row the call flags (its `id`), or, when that row's live flag names
  a third row, its partner. It is refused when both rows' live flags
  name other rows or the user already resolved the pair, or each close
  could ask the same question. A user edit that cleared the pair's flag
  resolved it, and records the partner under `$resolvedPair`, which a
  reversal rewriting the edit's prior flag leaves standing
  ([`data-model.md → Entry mutability & rollback`](../data-model.md#entry-mutability--rollback)). The agent never merges.

## Phase 4 — lifecycle review

The agent reviews the characters, items and factions each part's
start holds ([Run order](#run-order)) and considers retirement on
chapter-scope evidence:

- **Auto-retire** when the chapter contains explicit hard-finality
  signal that the periodic classifier may have missed on single-line
  ambiguity (a death scene the classifier read as injury, the
  chapter-scope context confirms otherwise). Never a location: only
  the user retires a place
  ([`data-model.md → LocationState shape`](../data-model.md#locationstate-shape)).
- **Surface for user review** when a character's `lastSeenAt` is
  far back AND prose doesn't explicitly justify keeping them
  active. Doesn't auto-mutate; surfaces in the World panel as
  "stale active" via derived `lastSeenAt + worldTime` arithmetic
  (no schema column needed in v1).

Conservative bias: prefer surfacing over auto-retire on weak signal.
The only auto-retire path is hard-finality signal that the periodic
classifier should have caught but didn't. A death the narration reports
as fact counts even off the scene, since the start reaches a
character the part's prose names; one a character only suspects or hears as rumour does not.
`retire_entity` is refused for a character a reply past the part has in
its scene, a later part's replies included: the evidence the part cites
is older
([Tools and writes](#tools-and-writes)). A user's turn carries the scene
it follows forward, so it doesn't count: reading it would refuse every
character who dies at a part's end.

## Failure modes and atomic rollback

The chapter-close transaction holds the gate per
[`generation-pipeline.md → Transaction lifecycle`](../generation-pipeline.md#transaction-lifecycle).
User edits are blocked.

**A close must succeed before the next turn.** A call that still fails
after its retries fails the whole close: everything reverses and the
close runs again before the next turn, as a failed pass does
([`classifier.md → Failure policy`](./classifier.md#failure-policy)).
Each close reads only its own chapter, so a skipped task would never
come back. Send owes a close whenever one is owed by the settings or a
pending manual close, read at Send, so a failure, an interrupt, a crash
and a restart end the same way, and every Send is a fresh attempt. A
manual close isn't persisted: a restart drops it, and so does a reversal
that removes its end entry or closes it into a chapter.

| Phase                      | Failure mode                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **0** (catch-up passes)    | The failed pass stops the chain; it runs before the next turn, and the close follows it.                                                                                             |
| **1** (boundary selection) | `callWithRetry` same-prompt retry; an unusable or cut-off reply ends on the latest candidate. No call with a single candidate (the end), or none (the latest reply before the head). |
| **2** (metadata)           | A failed call fails the close, and so does a create or stamp that doesn't land.                                                                                                      |
| **3** (lore-mgmt)          | A refused write goes back to the task; a failed call, an embedder failure included, fails the close, as does a code step's refused group.                                            |
| **4** (lifecycle review)   | As phase 3.                                                                                                                                                                          |

These don't fail a close:

- A write refused or skipped, or a malformed tool call, which goes back
  to the task.
- A task with no writes.
- A task that [stops early](#when-a-task-stops).

**The cost.** A failure at the last task discards the earlier work, and
a cause that isn't transient stops the branch's turns until it's fixed.
Resuming from the failed task would keep a failed run's writes and split
the reversal group, so a close doesn't.

**User abort** at any phase, Cancel or a head reversal: the
orchestrator reverse-replays the `action_id`'s deltas and exits. UI
returns to pre-chapter-close state, and the close runs before the next
turn instead, with a toast. Same path as any in-flight pipeline
abort.

**Crash recovery** during chapter-close is the same as any
in-flight transaction — see
[`generation-pipeline.md → Crash recovery via pipeline_runs marker table`](../generation-pipeline.md#crash-recovery-via-pipeline_runs-marker-table).
A reversal that can't commit holds nothing back: each of a close's writes
is cited and stands alone, so until a later boot reverses it what's left
is a partial close, and the next pass reading it is benign.

**Accepted residue.** Four narrow cases leave state that no code
repairs, though a restart ends the fourth's overlap. Each needs a close
that ends on the newest reply or a failed transaction, the last only the
failed transaction. A manual close can end there; an automatic one does
only when the open region holds a single reply
([Phase 1](#phase-1--boundary-selection)), which a low threshold makes
routine:

- A redo under a manual close at the head can leave duplicates in its
  closed range, which [3e](#3e--happenings-consolidation) never revisits.
- An edit of the head entry under a committed close keeps the writes the
  close derived from the replaced prose.
- A reversal of an earlier close, under a later closed chapter, whose
  commit fails and that a later boot completes, leaves the entries
  before that closed chapter unstamped.
  The next close starts its range at the first of them, so its chapter
  spans the closed one after it, and two chapters overlap.
- A close stopped before its stamps whose own reversal fails keeps its
  chapter row until a boot reverses it, while a close is still owed. The
  next Send, a close-failure entry's Retry or the turn's chain closes the
  same entries again at once, so two chapters cover them until a
  restart, and a gap in the numbering follows.

## Review

A close changes rows the user wrote or relies on, with no suggestion
queue, so the user reviews it after the fact. `chapters.close_report`
holds what the deltas don't: the close's `action_id`, each tool call's
task, rows, `why`, `turns` and result, each landed write's new value,
the writes that didn't land, and any task that stopped early. A merge
names the row that survived. It's written last, in the close's group.

A delta holds only the prior value, so old values come from the deltas
under that `action_id` and new ones from the report, cut to a bound; the
row itself has the full text. A restated value wrote nothing, so the
report holds no value for it and the review leaves it out. The review
also leaves out stamps, `retrieval_count` resets and stackable
normalization, which is code with no `why`, and a spelling cleanup. The
surface is
[`chapter-timeline.md → Review window`](../ui/screens/chapter-timeline/chapter-timeline.md#review-window).

A write counts as not applied when it was refused or skipped and the
same task didn't later land the same tool on the same row and field,
which would make it a slip the model corrected. It's judged per field,
so a partly landed call appears under both changes and not applied. The
report keeps the proposed value, cut to a bound, and its reason, so the
user can apply it by hand. A refusal that proposed no value, such as a
write to a row the task hadn't read, counts as corrected once that task
later lands the same tool on a row the two calls share, or lands that
tool at all if the refusal named no row. That can hide a slip the model
never retried behind a landing for something else, but such a slip held
nothing to apply. A duplicate flag or a merge proposes its rows
together, so it counts as corrected only when that task later lands the
same tool over the same rows, in any order. Another pair or set that
shares a row leaves it listed, and a merge retried without one of its
rows appears under both. One that named a single row, such as a flag
naming one row twice, proposed no pair, so a shared row corrects it. A
field one call landed on one row and lost on another counts as landed:
it appears once, as a change, and only the model's tool result names
the loss.

A refused create mints an id no retry shares, so it counts as corrected
once the same task lands a create with the same title, trimmed and
case-folded. A create refused for its title itself, blank or holding a
turn handle, matches no retry's title, so it stays listed beside the
retry that landed, as a merge retried without a row does. Every
refusal's reason is recorded as a stable key, which
the review shows as a sentence of its own; the model's tool result
keeps the instruction it acts on, with the short ids and turn handles
that mean something only inside the close.

## Manual user-triggered close

User can manually trigger chapter close at any time, regardless of
threshold. The user picks the end among the open region's replies
(Phase 1 skipped), the newest included: that's often where the user
means the chapter to stop, and regenerating it confirms first that the close
is reversed, to run again only when one is next due or the user starts it
([`reader-composer.md → Regenerate confirmation`](../ui/screens/reader-composer/reader-composer.md#regenerate-confirmation)).
Phases 0, 2-4 run normally, under the same gate and interrupt rule as an
auto close.

UX surface: four triggers open one
[chapter-close modal](../ui/screens/chapter-timeline/chapter-timeline.md#chapter-close-modal):
the Actions menu's `Close chapter…`, the reader popover's
`Close chapter manually`, the Timeline's in-progress card's
`Close chapter…`, and `Close chapter here` on a reply in the open
region, which opens it with that entry picked as the end. The modal's
confirm pre-flights the chapter-close pipeline with the picked entry as
the boundary. A failure starts nothing and owes nothing: it raises the
system entry with a toast beside it, since the confirm can come from a
screen where the entry is out of view
([`generation-pipeline.md → Config pre-flight validation`](../generation-pipeline.md#config-pre-flight-validation)).
It does drop a pick an earlier failed close left owed, since the
confirmed end replaces it: the next Send owes no manual close, though
one the threshold owes still runs. The entry keeps the confirmed end
entry, so its `Retry` re-runs that close, pre-flighting again.

When `chapterAutoClose = false` AND the threshold is crossed, the UI
shows `Ready to close`, a text label in the reader popover's progress
row and on the Timeline's in-progress card, while the region holds a
reply to end on, but doesn't auto-fire. User confirms the close
manually.

## Deleting a chapter

Deleting a chapter undoes what its close did and leaves every entry in
place. It isn't a rollback. It's CTRL-Z of the close, still available
after later turns, and only for the latest chapter, since an earlier gap
would strand entries before a closed one. The surface is
[`chapter-timeline.md → Delete a chapter`](../ui/screens/chapter-timeline/chapter-timeline.md#delete-a-chapter).
Neither mode can be undone.

- **Delete the chapter.** The chapter's close groups reverse, the
  `chapter_close` groups that wrote its row: the close's and each
  [re-run](#re-running-a-close)'s. Stamps clear, merged rows come back,
  and lore it created goes, even a row the user edited since, as any
  machine create does.
- **Remove the divider only.** The chapter row, its report and its stamps
  reverse, and everything else the close did stays. Those deltas stay in
  the log, anchored on the end entry, so a rollback into the range still
  takes them, and with no later turn the next CTRL-Z reverses them. The
  review goes with the row; each row's History keeps the writes.

**Later writes win.** A field, a list term or a count keeps its value
when anything logged after the close wrote it, whichever writer, as in
every reversal; a `retrieval_count` bump makes no other field yield
([`generation-pipeline.md → Reverse-replay`](../generation-pipeline.md#reverse-replay)).
A normalized stackable record a later write touched stays normalized,
since undoing it could double-count.

The later write's own undo then holds the value from before the close,
not the close's: the delete rewrites it, so rolling that turn back
after a delete restores what preceded the close.

**What follows.** The chapter's tokens return to the open region. With a
manual close pending, the next Send runs it, whatever the region's size
or the auto-close setting. Otherwise, with auto-close on and the region
at the threshold, the next Send closes again, which re-derives the
memory the delete removed. Under it, a close waits for the region to
grow. With auto-close off the chapter stays open, and "Ready to close"
shows once the threshold is met. A threshold changed first simply
applies. After a divider-only removal the same close runs on top of the
kept work, at full cost.

**Prose stays.** Turns since the chapter stay as written and can still
reflect what the close added. Full coherence is a rollback to the
chapter's last entry, then a delete.

## Re-running a close

When a close's output is poor overall, the user runs its lore work
again, and CTRL-Z trades a worse second run back for the first while
the re-run is the latest action and nothing has rolled back a turn
under it: after a turn or an edit, CTRL-Z reaches it only through them,
and after such a rollback it undoes the close altogether. A re-run reverses what the chapter's
close did to the world and runs phases 3 and 4 again. The chapter row,
its end, stamps, title and summary stay: metadata is
[`Regenerate summary`](#regenerating-a-chapter-summary)'s
([`chapter-timeline.md → Regenerate summary`](../ui/screens/chapter-timeline/chapter-timeline.md#regenerate-summary)).
Like a delete, it takes only the latest chapter, since later closes
build on an earlier one's merges, and only one a close wrote. It runs
on the `lore-mgmt` assignment or the story's override, as a close does.
The surface is
[`chapter-timeline.md → Re-run a close`](../ui/screens/chapter-timeline/chapter-timeline.md#re-run-a-close).

**Before the next turn.** A re-run runs on a chapter no turn has
followed since its latest close or re-run, and never while a close is
owed. When turns have followed, the user picks between two paths before
the re-run starts:

- **Re-run on new branch (non-destructive).** Keeps the played turns on
  the current branch (`parent`), forks `parent` at `N` — the
  highest-position non-system entry strictly before `B`, the earliest
  turn with an entry written after that close (a reply regenerated since
  taking its player's action with it) — auto-named `Ch. <seq> re-run`,
  switches `stories.current_branch_id` to the new branch in the fork's
  own transaction, and starts the
  re-run there for the same `chapterId`. For an auto-close or head
  manual close `N` is `chapter.end_entry_id`; for an earlier manual
  close with pre-close open-region turns before `B`, `N` is the last
  pre-close open-region entry, so the fork's state matches what in-place
  rollback leaves and any prior re-run's journal sits below `L(B)` and
  survives intact (Case 3 of
  [`data-model.md → Branch model`](../data-model.md#branch-model)).
  Every start refusal — pre-flight, chapter still the latest with a
  close, counts, no close owed on the post-fork region, plus fork's own
  refusals (idle gate, no pending embedder swap, no unfinished run the
  copy would carry) — is checked on `parent` before the fork
  commits. Fork+switch and re-run are two actions: if the re-run is
  cancelled, fails, or crashes, the new branch stays with its copied
  prior close restored via the journal, ready to retry with zero turns
  after it or be deleted later. If step 1 (fork+switch) commits and
  step 2 (re-hydrating or starting the re-run) then fails unexpectedly,
  the UI still routes onto the new branch's reader so route and
  `stories.current_branch_id` stay in sync, and toasts a retry prompt.
  If the story's screens can't be replaced at all, the pointer goes back
  to `parent` instead, so the two still agree: the new branch stays,
  nothing starts, and the toast says to switch to it before retrying.
- **Roll back & re-run (in place, destructive).** Rolls the post-close
  turns back first: every turn from `B` onward, using the reader's
  rollback with its counts. That rollback can't be undone, so the turns
  stay gone even if the re-run then fails or is cancelled. Every refusal
  is checked before it commits — the manual close's start refusals
  first: pre-flight, the chapter still the latest with a close, the
  counts, a close owed on the region the rollback leaves, and a branch
  held until a restart (below). When an entry through the chapter's end
  is unprocessed, so the chain will open with a catch-up pass, the
  memory pass's pre-flight runs too, and its failure refuses with the
  memory pass's own settings copy. Then the rollback commits and the
  re-run starts, two actions.

Under either path, no turn sits after the close once the re-run begins:
nothing the reversal yields to comes from a turn, and the re-run reads
the turns past the chapter's end as its close did.

**One group, journaled.** The re-run reverses the chapter's lore work,
then writes its own under one group. The lore work is every delta
in the chapter's close groups except those on `chapters` and
`story_entries`, the opposite of a divider-only removal's seed. It
reverses as a delete does, pruning, and later writes win. Before it
applies, the re-run journals the before-image of everything it touches
([`generation-pipeline.md → Reverse-replay`](../generation-pipeline.md#reverse-replay)),
and reversing the re-run's group, by CTRL-Z, Cancel, a failure or crash
recovery, writes the journal back after the re-run's own writes reverse
(even before it has any),
restoring the close, its deltas and report included. CTRL-Z of a re-run
can't be redone, and clears its branch's redo stack: re-running is the way back.
The journal is exact only while nothing else touched what it covers, so
a rollback or regenerate of a turn between the chapter's end and the
re-run drops it, and so does a sweep that takes a delta of the re-run
outside `chapters` and `story_entries`, or its last remaining delta,
or a check that finds the group broken or a foreign delta above the
floor, the highest position the reversal left. Without it, reversing the re-run undoes the
chapter's close altogether, as a delete does, and says the close before
it couldn't be restored. Every delta of the re-run
anchors on the end entry and is `chapter_close`, so a rollback into the
chapter takes all of it, and the journal with it; a divider-only
removal leaves the re-run's lore deltas and their journal, unless it
takes the group's last delta, as when the re-run wrote only its report.

**Run order.**

1. Catch-up passes while an entry through the chapter's end is
   unprocessed, as in [Phase 0](#phase-0--catch-up-passes), which
   happens after an edit of the chapter's last turn while it's the
   head. The re-run chains nothing.
2. The reversal, as one write, with its journal.
3. Steps 4 to 8 of the [run order](#run-order), with parts cut from the
   chapter's entries for the current model and Awareness reading the
   chapter's existing summary.

The report is an update of the chapter row, with the re-run's
`action_id`. The group holds only the re-run's own writes, so the
[review](#review) shows its changes against the chapter before any
close, as a close's review does.

**Nothing is owed after it**, since the close it replaces stands:

| Outcome                         | Result                                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| Commits                         | Its report replaces the close's; CTRL-Z brings the close back, else undoes it            |
| Cancel, or a head reversal      | The group reverses and the journal restores the close; nothing deferred                  |
| A call that fails after retries | The same, and the toast gives the reason when it has words                               |
| A catch-up pass fails           | The chain ends as a failed pass's does, and the re-run doesn't run                       |
| Any of these whose undo fails   | Nothing is undone; the branch is held until a restart, whose recovery restores the close |
| Crash                           | Boot recovery reverses the group and restores the journal, else undoes the close         |

**A re-run whose own undo fails.** A Cancel, a failed call or a head
reversal that interrupts it reverses the re-run's group and writes the
journal back in one transaction. When that transaction fails without
committing, the re-run's writes, its journal and its open marker stay
for boot recovery, which finishes the reversal. Any write to the branch
before then could break that: a delta above the journal's floor turns
the write-back into an undone close, and a CTRL-Z, a later close, a
delete or another re-run in between leaves the next boot undoing a
close the user kept, or writing a deleted one's lore back. So the branch is held until the app restarts: every write
on it refuses, turns, CTRL-Z and redo, rollbacks, edits, closes,
deletes and re-runs alike, its controls saying a restart restores the
chapter's close, and the re-run's notice says the same instead of
calling the close as it was. The hold is in memory, so the restart that
runs boot recovery drops it
([`generation-pipeline.md → Recovery-failure policy`](../generation-pipeline.md#recovery-failure-policy)).

**Head reversals.** Regenerate interrupts a running close with no
confirm because nothing of it has committed; if it commits as the
interrupt lands, the regenerate refuses and confirms on the fresh counts
([`reader-composer.md → Regenerate confirmation`](../ui/screens/reader-composer/reader-composer.md#regenerate-confirmation)).
Under a re-run the close
it replaces has, and once the reversal commits its lore sits in the
journal, where no confirm can count it. So a head reversal reaching
that chapter, a rollback into it or a regenerate of its end reply after
a manual close on the latest reply, is held until the re-run ends, as
under a Send's owed work: Cancel stops the re-run first.
CTRL-Z is refused while a re-run runs, its target being the close or an
edit, never a turn; Cancel stops it.

On the same model a re-run is mostly a reroll.
[Steering a re-run](../parked.md#steering-a-re-run),
[re-running one task](../parked.md#re-running-one-close-task)
and [comparing runs or trading one back later](../parked.md#comparing-close-runs-and-trading-one-back-later)
are parked.

## Regenerating a chapter summary

Re-runs only [Phase 2's metadata generation](#phase-2--chapter-metadata)
(`title`, `summary`, `theme`, `keywords`) for any existing closed chapter
on the branch, without running catch-up passes, touching lore or world
state, or modifying `close_report`, `token_count`, `closed_at`, or entry
`chapter_id` stamps. The surface is
[`chapter-timeline.md → Regenerate summary`](../ui/screens/chapter-timeline/chapter-timeline.md#regenerate-summary).

**Pipeline contract.** Registered as its own v1 pipeline kind,
`chapter-summary-regen`
([`generation-pipeline.md → V1 declarations`](../generation-pipeline.md#v1-declarations)),
with caller input `{ chapterId: string }`, `affordance: 'pill-and-banner'`,
`gateBehavior: 'hard-gate'`, and no `interruptible`, `runSlot`, or
`chainsTo`:

- **Model target & pre-flight.** Resolves `{ target: 'lore-mgmt' }` (same
  assignment and story override as Phase 2), **without**
  `requires: 'toolCalling'` — metadata generation is structured output,
  not a tool-calling loop. A pre-flight failure starts nothing, owes
  nothing, and toasts the config issue (no reader system entry).
- **Concurrency.** Mutually exclusive (`blockedBy`) with every other
  mutating pipeline on the branch (`per-turn`, `periodic-classifier`,
  `chapter-close`, `chapter-summary-regen`, and
  `suggestion-refresh`). Not `interruptible`, so head reversals wait
  until it finishes or the user cancels it. Unlike
  [Re-running a close](#re-running-a-close), an owed close on the open
  region does not block regenerating metadata on an already-closed
  chapter.
- **Cancel & failure.** Cancel aborts cleanly, reverse-replays any
  uncommitted writes under the run's `action_id`, and defers nothing to
  the next turn. A provider, timeout, parse, cut-off, or context-window
  failure after retries fails the run the same way — reverse-replaying
  partial writes, deferring nothing, and toasting the reason when it has
  words (no reader system entry).

**Inputs and chapters closed in parts.**

1. After taking the gate, the run's one phase (`chapter-metadata`) reads the target
   `chapters` row and its non-`system` entries (`start_entry_id`..`end_entry_id`)
   from SQLite; a missing chapter or empty range fails `phase-logic`.
2. `previousChapterSummary` is the `summary` of the immediately preceding
   closed chapter (`MAX(sequence_number) < target.sequence_number`), or
   `null` for Chapter 1. `threads` holds the branch's current open
   (`pending` / `active`) threads; `mode`, `narration`, `lead`, and
   character names come from the open story and branch stores, with
   `buildChapterContext` walking each entry's persisted lead stamp for
   historical lead marks.
3. Chapters do not persist original part cuts. Like a close re-run,
   `chapter-summary-regen` cuts the chapter's entries dynamically against
   the current `lore-mgmt` model's `generationWindow()` via
   [Parts](#parts) (at most half the window per part, or 32k when
   unknown): one `chapter-metadata` call when it fits in a single part,
   or one `chapter-metadata-part` call per part followed by one
   `chapter-metadata-merge` call when split into `N > 1` parts, polling
   `abortSignal` before each call and emitting
   `metadata_progress` events (`{ part, total, stage: 'part' | 'merge' }`)
   for the banner.

**Writes, delta source, and undo/redo.**

- **Delta source:** `source = 'lore_agent'` (not `chapter_close`, so
  chapter-delete and close-re-run group queries never conflate a summary
  refresh with a close or close re-run).
- **Survival anchor:** `deltas.entry_id = chapter.end_entry_id` on
  `updateChapter`, so rolling back
  to or after `end_entry_id` spares the regenerated summary while rolling
  back into the chapter sweeps both the chapter row and its regenerated
  summary deltas together. A rollback that also sweeps a Timeline save
  from beneath a spared regeneration leaves the regenerated text and
  undoes the save's keywords term by term
  ([`generation-pipeline.md → Reverse-replay`](../generation-pipeline.md#reverse-replay)).
- **No-op guard & embedding staleness:** If the normalized
  `{ title, summary, theme, keywords }` match the stored row verbatim,
  no delta is emitted. Otherwise
  `updateChapter` lands under the run's `action_id` and flips
  `chapters.embedding_stale = 1` when `summary` or `theme` changed (pre-retrieval
  sync re-embeds before the next turn).
- **Undo & redo:** One atomic `action_id` (`updateChapter`). Reader CTRL-Z treats it as an **unseen** undo target
  (`regenerating chapter N's summary`) with full CTRL-Shift-Z redo
  ([`reader-composer.md → Undo and redo`](../ui/screens/reader-composer/reader-composer.md#undo-and-redo)).
  Prior user edits overwritten by a confirmed regeneration are restored
  on CTRL-Z.
- **Delete, re-run close & crash recovery:** Deleting the latest chapter
  prunes any later `updateChapter` deltas on that chapter via row closure
  without inflating close-write impact counts; re-running the latest
  chapter's close leaves the regenerated metadata intact and regenerating
  after a re-run never drops the re-run's reversal journal; a mid-run
  crash reverse-replays the `action_id` on boot via `pipeline_runs`
  ([`generation-pipeline.md → Recovery modal`](../generation-pipeline.md#recovery-modal)).
