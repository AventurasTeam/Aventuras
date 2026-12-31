---
summary:
  'Show what one narration was given from its own record, never from current data or another turn;
  controls that act on the story now appear only for the current turn.'
tags: []
scope: [src/lib/components/debug, src/lib/services/responseContext]
---

# The Narrative Context window shows one narration's own record

## Context and Problem Statement

The window showing what the narrator was given read the last retrieval from memory and the style
review from the last saved narration. While a turn ran, after a failed one and after a branch
switch, those belonged to different turns, and no earlier narration's context could be opened. Each
narration already stores its retrieved rows and its review status, but not the injected text. What
should the window show, and for which narration?

## Considered Options

- The last turn only, from memory (the status quo)
- One narration at a time, from its own record, with the injected text kept for the session
- The same, with the injected text stored on every narration
- The same, with an old narration's text rebuilt from the current lorebook and world state

## Decision Outcome

Chosen option: "One narration at a time, from its own record, with the injected text kept for the
session", because it answers for any narration without growing the story.

- **The record.** A turn's record is keyed by its narration ID, which exists before streaming starts
  and which the saved narration keeps. The session's latest `RETAINED_TURNS` are kept, the same
  number as activity reports but independent of them: a turn has a record with activity reporting
  off too. A turn that is abandoned costs no earlier narration its record. For a narration without
  one, the window shows the rows and review status in the narration's metadata and says the text was
  not kept.
- **No substitutes.** A turn still retrieving, one that retrieved nothing and one with nothing
  recorded are each reported as such. None falls back to another narration.
- **Controls.** The row controls, Duplicates and Run lore management act on the story as it is now:

  | The window shows                              | Controls        |
  | --------------------------------------------- | --------------- |
  | The turn in progress                          | shown, disabled |
  | The latest narration, while a turn is running | shown, disabled |
  | The latest narration, with no turn running    | shown, enabled  |
  | An older narration                            | not shown       |

  They are disabled rather than hidden during a turn, with a visible line saying why: hidden, they
  would be nowhere in the app for that time. A lorebook row whose entry no longer exists has only a
  question mark that says so. An import points the recorded rows at the imported entries, so a story
  imported before it did shows the question mark until its next response.

- **A row keeps its history.** It shows what the response was given even after a control changed the
  entry, so the control says what it did, and a question mark that repeats it takes its place. Which
  one a row has follows the present state (the entry's mode, or whether its carry-over is still
  held), not whether the control was pressed: an edit in the Lorebook counts the same.

### Consequences

- Good, because an old narration still shows what was included and why after its entries are edited,
  renamed or deleted.
- Bad, because the exact text is gone after a restart, and for all but the most recent turns.
- Known limitation: on a new branch, no lorebook row of the narration it starts from has its
  controls, until the branch has a response of its own. Creating a branch copies each entry under a
  new ID, and nothing on the copy names the original. The row says it can't be matched in this
  branch, not that the entry is gone. Closing it means storing the source ID on the copy: a name
  stops matching as soon as either branch renames the entry.
- Known limitation, only with the experimental Lightweight Branches on: a lorebook row can lose its
  controls although its entry still exists. Editing an inherited entry replaces it with an override
  under a new ID, whose `overridesId` names the original entry. `liveLorebookEntry` follows one such
  edit. When the recorded entry was itself an override, edited again on a further branch, nothing
  links the two. It takes branches without their own full copy of the entries (`snapshotComplete`
  unset), and the next response records the new ID. Recording the original ID in the retrieval
  snapshot would close it. Not tested in the running app.
- Known limitation: the window can show a block the narrator never received. The record is made when
  retrieval completes, before the prompt is rendered, so a pack or custom system prompt that leaves
  out the variable carrying the world state, lorebook or memory still gets that text listed as
  injected. The intended fix is the one the style review uses
  ([packs-word-the-style-review](2026-12-22-packs-word-the-style-review.md)): check the prompts
  before the turn and skip the retrieval for a block they don't reference, so there is no text to
  show and no request is spent on it.

## More Information

- **Storing the text** would add several KB per narration to the database, exports and sync.
- **Rebuilding it** could show text the narrator never saw: the lorebook and world state hold only
  their present state.
