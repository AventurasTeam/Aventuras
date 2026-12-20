---
summary:
  'Migrations only go up. Don’t design, test or review for an older build opening a newer database.'
tags: [persistence]
scope: [src-tauri/migrations]
---

# The app doesn't support downgrades

## Context and Problem Statement

Reviews and agents keep asking what happens when an older build opens a database that a newer build
has migrated. Nothing written answers that, so each review answers it again. Should the app support
an older build running against a newer database?

## Considered Options

- Leave it unwritten and answer it in each review
- Migrations only go up, and an older build never has to open a newer database
- Write a down migration for every up migration
- Keep schema changes additive, and let the migrator skip migrations it doesn't know

## Decision Outcome

Chosen option: "Migrations only go up, and an older build never has to open a newer database",
because a migration can then drop or reshape anything without a path back for older builds. No down
migration has ever been written.

- A migration may drop, rename or reshape anything an older build relied on. It doesn't need a way
  for older builds to keep working.
- Don't add tests, guards or review findings for an older build opening a newer database.

### Consequences

- Good, because a migration can change the schema without keeping older builds working.
- Good, because reviews have a written answer.
- Bad, because every migration is one-way for the user's database: once a build applies it, no older
  build opens that database again. An older build stops on the startup error screen with sqlx's
  `VersionMissing` error, which sqlx raises before it applies anything. Installing a current build
  again fixes it, and no data is lost.

## Pros and Cons of the Options

### Write a down migration for every up migration

- Bad, because nothing would run them. The Tauri SQL plugin accepts `MigrationKind::Down` but only
  ever runs migrations up, so applying one takes code of our own.

### Keep schema changes additive

- Bad, because a bad table or column can never be removed, only worked around, and the schema keeps
  every leftover instead of being cleaned up.

## More Information

This covers the SQLite database only, not the files the app imports or sync between devices. Those
have their own version rules: `checkFormatVersion` for exchange files, `DIRECTORY_FORMAT_VERSION`
for pack directories, and `PROTOCOL_VERSION` for sync.
