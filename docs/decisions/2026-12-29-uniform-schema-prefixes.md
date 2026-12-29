---
summary:
  'Prefix a table with its area: `story_`, `vault_`, `pack_` or `sync_`. App-wide tables get no
  prefix.'
tags: [persistence]
scope: [src-tauri/migrations]
---

# Tables are prefixed with the area they belong to

## Context and Problem Statement

Most table names didn't say what they belonged to, and some were easy to mix up. `entries` held the
lorebook, right beside `story_entries`, which holds the narration. How should tables be named so
that a name says which part of the app it belongs to?

## Considered Options

- Leave the names as they are, and only name new tables better
- Prefix each table with its area, and rename the existing ones to match
- One attached database file per area, each with its own schema name

## Decision Outcome

Chosen option: "Prefix each table with its area, and rename the existing ones to match", because the
name then answers the question wherever it shows up: in a query, a migration or an error message.

- **Prefixes.** `story_` for anything that belongs to one story, `vault_` for the Vault, `pack_` for
  the contents of a prompt pack, and `sync_` for device sync.
- **The table an area hangs off** is the plain plural: `stories` and `packs`.
- **App-wide tables** get no prefix: `settings` and `model_health_cache`.
- **Triggers and indexes keep their old names.**
  [Migration 050](../../src-tauri/migrations/050_prefix_table_names.sql) left them alone on purpose,
  so `sync_edit_chapters_del` is on `story_chapters`. Look them up by `tbl_name` in `sqlite_master`,
  not by a name built from the table's. New ones use the table's current name.
- **The TypeScript names didn't change.** `Entry` is a row of `story_lorebook_entries`, and
  `EmbeddedImage` one of `story_entry_images`.

### Consequences

- Good, because related tables sort together, and `story_lorebook_entries` can't be mistaken for
  `story_entries`.
- Bad, because the types and some triggers and indexes no longer match their table's name.
- Bad, because migrations before 050, and the tests pinned to them, use names that no longer exist.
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
