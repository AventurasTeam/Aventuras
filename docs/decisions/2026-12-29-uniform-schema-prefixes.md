---
summary: 'Prefix schema objects uniformly: tables and views by area, everything else by kind.'
tags: [persistence]
scope: [src-tauri/migrations]
---

# Schema objects are prefixed uniformly

## Context and Problem Statement

Most table names didn't say what they belonged to, and some were easy to mix up. `entries` held the
lorebook, right beside `story_entries`, which holds the narration. Indexes and triggers used the
same names, sometimes shortened to something like `idx_wsc_entry`. How should things in the schema
be named so that a name says what it is and which part of the app it belongs to?

## Considered Options

- Leave the names as they are, and only name new tables better
- Prefix every schema object uniformly, and rename the existing ones to match
- One attached database file per area, each with its own schema name

## Decision Outcome

Chosen option: "Prefix every schema object uniformly, and rename the existing ones to match",
because the name then answers the question wherever it shows up: in a query, a migration or an error
message.

The prefixes below are the ones in use today. Reuse one where it fits. A new area or kind gets its
own, added here.

- **Tables and views** start with their area: `story_` for anything that belongs to one story,
  `vault_` for the Vault, `pack_` for the contents of a prompt pack, and `sync_` for device sync.
  - The table an area hangs off is the plain plural: `stories` and `packs`.
  - App-wide tables have no area, so they get no prefix: `settings` and `model_health_cache`.
- **Indexes** are named `ix_<table>_<what>`, or `ux_` for a unique one, with an `f` in front if it's
  filtered: `ix_story_chapters_branch`, `fix_stories_current_branch`, `fux_sync_device_self`.
- **Triggers** start with what they do, then the table: `sync_edit_story_chapters_del`. The
  `wsc_mark_*_gone` triggers don't name a table.
- **Foreign keys and `CHECK` constraints** get a name when they're created, `fk_<table>_<what>` or
  `ck_<table>_<what>`, because SQLite can only drop one by its name. The ones made before this rule
  don't have names.
- **Columns** aren't prefixed. The table already says what they belong to.
- **Renaming a table leaves its indexes and triggers with their old names.** SQLite can't rename
  either, so the migration has to drop and recreate them, as
  [migration 051](../../src-tauri/migrations/051_rework_indexes_and_triggers.sql) did.
- **Two indexes keep their old names,** because rebuilding them is slow:
  `idx_embedded_images_in_progress` and `idx_checkpoints_created`. SQLite has to read through the
  pictures or snapshots in the table to rebuild one, which took 5.7 s for the two on a 10 GB test
  database ([timings](../evidence/index-rebuild-times.md)). If a later schema change has to rebuild
  those tables anyway, revisit the names then.
- **The TypeScript names didn't change.** `Entry` is a row of `story_lorebook_entries`, and
  `EmbeddedImage` one of `story_entry_images`.

### Consequences

- Good, because related tables sort together, and `story_lorebook_entries` can't be mistaken for
  `story_entries`.
- Bad, because the types and two of the indexes no longer match their table's name.
- Bad, because migrations before 051, and the tests pinned to them, use names that no longer exist.
- Migration 050 also drops `templates`, which can't be undone. Nothing has used it since prompt
  packs replaced it, and it only ever held the app's own built-in templates.

## Pros and Cons of the Options

### Leave the names as they are, and only name new tables better

- Good, because there's no migration to run and no code to change.
- Bad, because the confusing names stay for good, and they annoy whoever reads the schema every
  time. Better names on new tables would only make the old ones stand out more.

### One attached database file per area

- Bad, because foreign keys and triggers can't cross files, so deleting a story couldn't cascade and
  an edit couldn't be counted for sync.
