---
summary:
  'Store each style review on the narration it ran after and read it from the current path, so
  reviews roll back and branch with entries and a failure never replaces guidance.'
tags: [persistence]
scope: [src/lib/services/ai/generation, src/lib/services/generation]
---

# Style reviews live on entries and are read from the path

## Context and Problem Statement

The Style Reviewer kept one review per story, with a counter towards the next one, in
`stories.style_review_state`. After a branch switch, a rollback or a deletion, the narrator went on
receiving guidance about narration no longer on its path; turns on one branch counted towards the
next review on another; and a failed review replaced the last good one, so a failing provider left
the narrator with no guidance at all. Where should a review live so that it follows the story's
history as entries do?

## Considered Options

- One row per review on the narration it ran after, read from the current path
- One review per story, anchored on the newest entry it read
- One review per story that keeps the ids of every narration it read
- Records in `story_world_state_changes`, beside State Tracking's changes
- Plain-text guidance, with no stored structure

## Decision Outcome

Chosen option: "One row per review on the narration it ran after, read from the current path",
because the entry already carries everything a review must follow: branches inherit it, and
regenerate, revert and range deletion remove it.

- **Storage.** `story_style_reviews` (migration 049) is shaped like `story_time_anchors`: one row
  per entry (`UNIQUE entry_id`), `ON DELETE CASCADE` on the entry and the story, owned by the story.
  The entry is the newest narration on the path when the review starts. A failed review is a row
  with no phrases and a failure message. Every row is kept until its entry goes.
- **Selection** (`styleReviewSelection.ts`). The narrator gets the newest review on the path that
  did not fail, unless more than `max(triggerInterval, recentEntriesCount / 2)` narrations follow
  it. The `max` keeps a long trigger interval from expiring guidance before the next review is due.
- **Scheduling.** A review is due when the narrations on the path since its newest review, failed or
  not, reach the trigger interval. Only a new turn starts one: regenerate, retry and a branch switch
  never do, and one never starts while another for the same story is running.
- **Failures.** A failed review restarts the count, so a failing provider is not called every turn,
  but never replaces guidance; a reply whose phrases all fail validation is a failure, not clean
  prose. So is a reply cut off at the output token limit, whatever it holds: its missing tail would
  be read as the whole review. A valid reply that lists no phrases is a clean review: the model
  found nothing to report, so it replaces the earlier guidance with none.
- **Reply shape.** The model is asked only for what cannot be derived: `severity` follows from
  `frequency` and is computed for the narrator block, since models contradicted their own counts.
  `alternatives` and `overallAssessment` may be empty; the block leaves either out when empty.
- **Strict out, lenient in.** Strict structured output requires every key, so the schema sent keeps
  them all required, and the descriptions say where an empty value is a valid answer. On the way
  back, a preprocess on those fields reads `null` or a missing key as empty and a count in quotes as
  the number, and rounds a count to a whole number of at least 1, since the narrator is shown it. It
  changes nothing in the JSON Schema sent, so it never weakens the request. `phrase` gets none:
  empty, it means nothing.
- **Failures are named for what went wrong**: the reply was empty, could not be read as JSON, did
  not match the review format (with the first field at fault), or was cut off at the output token
  limit.
- **Transport.** Story files (format 1.12.0) and sync carry the reviews; import binds each to its
  entry's new id and drops one whose entry is not imported.
- **Sync.** The table is left out of edit counting, as `story_world_state_changes` is in
  [sync.md](../architecture/sync.md): it is always written beside something counted, here the
  narration the review ran after.

### Consequences

- Good, because a review never reaches the narrator on a path it was not written for, and a branch
  forked after a review inherits it without bookkeeping.
- Good, because the count cannot leak between branches and a regenerate costs no review.
- Bad, because regenerating the narration a review ran after deletes that review: the narrator falls
  back to the one before, about one interval older.
- Bad, because the cascade is safe only while no path deletes an entry and re-inserts it under the
  same id, as for time anchors. Checkpoint restoration, the one such path, is unreachable.
- Bad, because rows accumulate, about one per interval; pruning would have to know which branches
  can still reach a row, since an older review on a parent is the fallback for every child.
- Bad, because migration 049 drops `stories.style_review_state` without carrying the stored review
  over: each story goes without guidance until its next scheduled review.
- Bad, because a review that finishes after its story was synced does not mark the story changed, so
  it reaches the other device only with the next counted edit. Counting it would make every review a
  sync edit on both devices. The gap closes by itself: the next narration on the first device is
  counted, and the other device, lacking the review, runs its own when its next turn is due.

## More Information

Rejected options:

- **One review per story, anchored on one entry**: regenerating the anchored narration lost the
  newest review and, with a count read from the path, started a full review of `recentEntriesCount`
  narrations that would not reuse the prompt cache.
- **Keeping every reviewed narration's id**: overlapping windows (32 entries every 6 turns) store
  each id about five times, for a fallback the previous review already gives.
- **`story_world_state_changes`**: it is gated on State Tracking, which is off by default and writes
  nothing while off, and its rows are world edits a revert replays.
- **Plain text**: it loses the formatter's control over what the narrator reads and the schema check
  on the reply, and it fixes the guidance's wording in prompt packs that never update.
