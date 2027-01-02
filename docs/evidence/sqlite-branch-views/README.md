# Working out what a branch sees in SQL: the forms that were tried

Evidence for [data-work-in-sql](../../decisions/2026-12-31-data-work-in-sql.md). It keeps the forms
that lost too, so the comparison can be run again.

Checked on 2027-01-01, Windows only, against SQLite 3.54.1 (`libsqlite3-sys` 0.40.0). Raw output:
[results.txt](./results.txt).

A run on 2026-12-28, before the chosen view had `depth`, gave the same picture with one exception.
The view that walks the parents per entry took 2 to 9 seconds on a common word then, and under 50 ms
now. The cause isn't known. It's still slower than the chosen view.

## Running it

From the repository root. It takes a bit over a minute, reads the app's real migrations from
`src-tauri/migrations`, and doesn't need the spike branch or the app's database.

```powershell
cargo test --release --manifest-path docs/evidence/sqlite-branch-views/verify/Cargo.toml --target-dir src-tauri/target/sqlite-check-constraints -- --nocapture --test-threads=1
```

- [branch_forms.rs](./verify/tests/branch_forms.rs) checks every form against a port of the app's
  logic on 383 generated branch views, then times them.
- [variables.rs](./verify/tests/variables.rs) checks how many variables a statement takes.

## The forms

The word searches run on a cut-down search schema, since the app has no word index yet. The fixture
has one chunk per entry and 50 stories. The measured branch sees 4,250 entries, and the common word
is in all of them. Times are in ms. Where there are two, the library has 250 and then 2,250
branches; otherwise more branches made no difference.

| Form                                                   | Rare word   | Common word   | Load the branch |
| ------------------------------------------------------ | ----------- | ------------- | --------------- |
| Recursion written into the query, joined               | 0.6         | 8             | 4               |
| The same set through `id IN (…)`                       | 69–71       | 6,400–6,500   | —               |
| JSON id list, `id IN (SELECT value FROM json_each(?))` | 67–69       | 6,400–6,500   | —               |
| Plain recursive view                                   | 2–3 / 23–26 | 10–11 / 27–35 | 6 / 29          |
| View that walks the parents per entry                  | 36–39       | 44–47         | 35–36           |
| View over a stored table of lines                      | 0.4–0.7     | 7–10          | 5–6             |
| `json_each` view without `DISTINCT`                    | 1–1.4       | 75–79         | 66–69           |
| **The chosen view, `CROSS JOIN`**                      | 0.5–0.7     | 18–20         | 2               |
| The chosen view, plain `JOIN`                          | 154–157     | 9,300         | 2               |

## What it shows

- **SQLite doesn't push a `WHERE` into a recursive query.** The plain recursive view works out every
  branch in the library, then filters, so it slows down as the library grows.
- **`json_each` gets around that.** A table-valued function takes its argument from an outer row, so
  the recursion inside the argument runs only for the branch rows that the filter kept.
- **`DISTINCT` stops a second problem.** Without it, SQLite merges the view into the caller's join
  and repeats the walk for each matching row.
- **The planner can still pick a bad order.** With a plain `JOIN` it starts from the branch's
  entries and checks each one against the word index. `CROSS JOIN` makes it start from the words.
- **`id IN (…)` has the same kind of trap here.** SQLite appears to go through the whole id list for
  every matching chunk. An id list on a fuller search schema didn't do this, so it depends on the
  schema and on how the query is written.

## Variables

- One statement takes 32,766 variables. One more fails with `too many SQL variables`. The 999 in
  some `database.ts` comments was the default before SQLite 3.32.
- A JSON list is one variable. A plain lookup of 3,000 ids takes 2 ms, 32,767 take 12 ms, and
  200,000 (7.8 MB) take 93 ms. The next limit is SQLite's 1 GB cap on a value.

## Not covered

- Other platforms, phones included.
- Searching by meaning, or a search schema with more than one chunk per entry.
- A custom SQL function. It was considered and not built.
