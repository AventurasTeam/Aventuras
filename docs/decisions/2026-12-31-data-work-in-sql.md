---
summary:
  'Filter, join, sort, count and merge stored data in SQL where possible, not in code after loading
  it.'
tags: [persistence]
scope: [src-tauri/migrations, src/lib/services, src/lib/stores]
---

# SQL does the work on stored data

## Context and Problem Statement

A lot of the app's work on stored data was done in TypeScript: load the rows, then loop over them to
filter, sort, merge or count. The clearest case was branches. A branch sees its own entries, plus
what it inherits from each ancestor up to the fork. That rule was written out separately for loading
entries, counting them, chapters, world state and change history. Counting loaded every entry to do
it. Search needs the same rule inside its queries, where TypeScript can't help. Where should this
work happen?

## Considered Options

- Keep doing it in TypeScript
- Do it in SQL where possible
- Do it in SQL, and store the results that are slow to work out, kept up to date by triggers

## Decision Outcome

Chosen option: "Do it in SQL where possible", because the database already has the data and the
indexes, and then TypeScript, Rust and any later query can share one copy of each rule.

- Put a rule that more than one query needs in a view. Keep the rest in the query, where changing it
  doesn't take a migration.
- Building a structure from rows the app already has is fine in code, such as the tree in the branch
  panel. So is combining things that were loaded separately because other features need them that
  way.
- Check the query plan, or time it on a long story, when a query joins a view. SQLite can pick an
  order that takes seconds.

### The branch views

[Migration 052](../../src-tauri/migrations/052_branch_views.sql) has the rule for what a branch
sees.

- `story_branch_line` has a row for each branch that a view sees into, with the last position it
  sees there and its `depth`: 0 for the branch itself, then up through its ancestors to main.
  `story_branch_entries` has a row for each entry and branch that sees it. Chapters, world state and
  change history join `story_branch_line`.
- Main is a NULL branch, so filter with `view_branch_id IS ?`. `=` never matches it.
- **An entry that a branch forks from can't be deleted.** The story store refuses first, with a
  message for the reader, and a trigger refuses in the database in case a delete gets past it.
- A fork entry can still be missing, from an import that named one it didn't contain, or a database
  from before the store checked every delete. That branch sees all of its parent, and positions can
  repeat. Sort by `position, depth DESC` so the ancestor's entry goes first. The views don't sort,
  because SQLite doesn't promise to keep a view's order in the query that reads it.
- **Keep `json_each` and `DISTINCT` in `story_branch_line`.** Both look like they could go.
  - SQLite doesn't push a `WHERE` into a recursive query, so a plain recursive view walks every
    branch in the library and then filters. As an argument of `json_each`, the walk only runs for
    the branches the filter kept.
  - Without `DISTINCT`, SQLite merges the view into the caller's query and repeats the walk for each
    matching row.
- **Use `CROSS JOIN` to join the views to a word search.** With a plain `JOIN`, SQLite started from
  the branch's entries and took seconds on a common word. `CROSS JOIN` makes it start from the
  words.

### Consequences

- Good, because counting, sorting and merging no longer load rows only to throw them away.
- Good, because a bug in the app can't delete a fork entry and leave its branch without one.
- Bad, because changing a rule that's in a view takes a migration.
- Bad, because a migration that drops and renames `story_branches`, `stories` or `story_entries`
  fails while the views exist (`error in view story_branch_line`). It has to drop both views first
  and create them again after. Adding a column is fine.

## Pros and Cons of the Options

### Keep doing it in TypeScript

- Good, because nothing changes.
- Bad, because every search would have to send the branch path or every visible id, and each new
  query would need its own copy of the rule.

### Store the results, kept up to date by triggers

- Good, because a stored table of what each branch sees was the fastest to search.
- Bad, because a missed trigger would show the wrong entries without any error.

## More Information

The forms that were tried for the branch views, with timings and a project that runs them again, are
in [sqlite-branch-views](../evidence/sqlite-branch-views).
