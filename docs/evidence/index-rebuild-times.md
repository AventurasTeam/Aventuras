# How long indexes take to rebuild

SQLite can't rename an index, so giving one a new name means building it again. These timings
decided which indexes migration 051 left alone, and show what its other changes were worth. They
back [uniform-schema-prefixes](../decisions/2026-12-29-uniform-schema-prefixes.md).

## Method

Measured on 2026-12-29 on a Windows desktop, with SQLite 3.54.1 as the app bundles it, except the
deletions, which used 3.53.4. No phone was tested.

The database was synthetic, about 10 GB, with migrations up to 050 applied. It had 1,000 stories,
10,000 branches, 200,000 story entries, 300,000 world state changes, 20,000 characters (2,000 of
them with a 500 KB portrait), 8,000 images of 500 KB, and 500 checkpoints and 1,000 world state
snapshots of 2 MB. The sizes of those large values are close to the averages in one real database.
For the second and third tables below, 200 of the stories also had a 2 MB retry state.

"Nothing cached" means Windows had just dropped the file's cached pages.

## Rebuilding each index as it was

Each index was dropped and built again in its own transaction. These are the slowest of the 40 on
renamed tables, from the second of two passes:

| Index                             | Nothing cached | Cached   |
| --------------------------------- | -------------- | -------- |
| `idx_embedded_images_in_progress` | 4,851 ms       | 2,890 ms |
| `idx_characters_branch`           | 1,166 ms       | 511 ms   |
| `idx_checkpoints_created`         | 816 ms         | 724 ms   |
| `idx_wsc_entry`                   | 809 ms         | 263 ms   |
| `idx_wsc_story_seq`               | 428 ms         | 267 ms   |
| All 40                            | 10,321 ms      | 5,685 ms |

In the first pass, `idx_checkpoints_created` took 12,354 ms with nothing cached. That was right
after the database was filled and didn't happen again. The other times were similar.

The top three each cover a column stored after a large value: an image's `status` after the picture,
a character's `branch_id` after the portrait, and a checkpoint's `created_at` after its snapshots.
SQLite keeps a large value in a chain of extra pages and has to follow the whole chain to reach what
comes after it. A NULL, a 0 or a 1 is kept in the row's header, so a row with one of those costs
almost nothing. That includes every character on the main branch, whose `branch_id` is NULL.

Migration 051 leaves the first and third alone. It rebuilds the second anyway, because its columns
changed.

## Migration 051

The whole migration took 5.8 s and 7.7 s in two passes with nothing cached. Its slowest indexes:

| Index                        | Nothing cached | Cached |
| ---------------------------- | -------------- | ------ |
| `ix_story_characters_branch` | 1,082 ms       | 502 ms |
| `ix_story_entries_branch`    | 1,071 ms       | 682 ms |
| `ix_story_entries_position`  | 1,041 ms       | 648 ms |
| `ix_stories_pack`            | 356 ms         | 304 ms |
| `ix_story_characters_story`  | 351 ms         | 21 ms  |

One change came after this run: `ix_story_world_state_changes_branch` has the same columns in
another order.

## Deleting, before and after 051

SQLite looks for the rows that point at a row it's deleting. Thirteen foreign keys had no index to
find them with, so it read whole tables or indexes instead.

| Deleting                 | Before   | After  |
| ------------------------ | -------- | ------ |
| A branch                 | 2,366 ms | 9 ms   |
| 13 entries of one branch | 377 ms   | 2.5 ms |
| A checkpoint             | 14 ms    | 14 ms  |
