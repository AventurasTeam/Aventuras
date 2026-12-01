# Change prose identical-sides collisions and term-list write normalization

- **Date:** 2026-12-01
- **Status:** Integrated (2026-12-01)
- **Trigger:** Roadmap M7.3 item routed from the 2026-11-26 triage pass (`Change prose can show two sides that read identically`).
- **Scope:** Canonical contract for display-side collision prevention in `lib/history/diff-prose.ts` (term-list truncation, whitespace/NFC equivalence, namesake row refs) and write-boundary term-list hygiene. Docs-only integration ahead of M7.3 implementation.

---

## Problem

Slice 6.7 shipped `lib/history/diff-prose.ts` literally to `world.md → Change prose`, leaving three classes where a real delta renders two visually identical sides:

1. **Term-list & free-text display collisions (`diff-prose.ts`):**
   - `cutTerm` (`:217-223`) collapses whitespace (`oneLine`) and keeps only a 40-code-point **head** + `…`. A tail edit past char 40 of a long `agenda`/`traits`/`drives` item renders `Agenda: added "Seize control of the harbor district…", removed "Seize control of the harbor district…"`.
   - `termChanges` marks `'respelled'` on strict `now !== spelling`, so a normalized-list (`tags`, `keywords`) change differing only in internal whitespace (`"iron  pact"` → `"iron pact"`) or NFD vs NFC (`"Eldra\u0301"` → `"Eldrá"`) renders `Tags: respelled "iron pact" as "iron pact"` / `Tags: respelled "Eldrá" as "Eldrá"`.
   - `textChange` (`:136-146`) runs `oneLine` without `.normalize('NFC')`, so an NFD↔NFC free-text edit renders `"Eldrá" → "Eldrá"`.
2. **Exact-list write-side normalization (`traits`, `drives`, `agenda`, and `dedupeTerms`):**
   - `entities/register.ts:391-399` registers `traits`, `drives`, `agenda` with `match: 'exact'` in `termLists` (`tags`/`keywords` use `match: 'normalized'`).
   - Meanwhile `lib/world/draft-text.ts:1-3` (`cleanList`) only `.trim()`s, and `lib/keyword-terms.ts:22-35` (`dedupeTerms`, used by classifier, chapter close, and keyword drafts) stores `term.trim()` rather than `oneLine(term).normalize('NFC')`. Uncollapsed internal spaces and NFD strings therefore enter SQLite on both exact and normalized lists, producing `'brave  heart'` vs `'brave heart'` pairs in exact lists (`Traits: added "brave heart", removed "brave heart"`).
3. **Namesake row refs (`rowRefChange`, `refListChange`, `placementChange`, `collisionChange`, `lastSeenChange`):**
   - Refs compare by ID and render by name (`refName`), while Collision Review's **Keep as distinct** intentionally keeps two live entities with the same name. Swapping between two live namesakes renders `Faction: Iron Pact → Iron Pact` or `Carried: added Rope, removed Rope`; swapping between two deleted namesakes renders `Iron Pact (deleted) → Iron Pact (deleted)`.

---

## Decisions

### 1. Write-boundary term normalization without changing reverse-replay `match`

- **Keep `termLists` `match: 'exact'` for `traits`, `drives`, `agenda`** (`lib/actions/entities/register.ts:394-398`). Changing `match` to `'normalized'` would alter `undoTermChange` set-keying on existing historical deltas that contain case variants.
- **Normalize stored spellings at the write/input boundary** with a shared `cleanTerm(s) = oneLine(s).normalize('NFC')` (dropping empty strings):
  - `dedupeTerms` (`lib/keyword-terms.ts`) stores `cleanTerm(t)` instead of `t.trim()` while continuing to dedupe by `normalizeTerm(t)`.
  - `cleanList` (`lib/world/draft-text.ts`), World UI entity/lore drafts (`lib/world/entity-actions.ts`), merge term unions (`lib/world/merge-terms.ts`), classifier (`lib/classifier/plan-creates.ts`), and chapter close (`lib/pipeline/definitions/close-agent/fields.ts`) all store `cleanTerm(t)`.
- **No DB backfill migration:** existing rows and historical deltas stay untouched; the display rules below handle legacy unnormalized strings cleanly.

### 2. Display-side NFC/whitespace equivalence and on-collision `cutLongText`

- **Free text (`textChange` & `cutLongText`):** Compare and slice `oneLine(s).normalize('NFC')`. Normalizing to NFC before `Array.from` code-point indexing both eliminates NFD↔NFC `"X" → "X"` clauses (matching `world.md → Equality`'s existing whitespace-collapsed comparison) and prevents combining marks from being split across window boundaries.
- **Term-list display cancellation:** Using `displayKey(t) = oneLine(t).normalize('NFC')` over the `added`, `removed`, and `respelled` output of `termChanges(before, after, match)`:
  - Drop any `'respelled'` pair where `displayKey(old) === displayKey(next)`.
  - Cancel any cross-side `'added'` and `'removed'` items with equal `displayKey` 1-to-1, and deduplicate repeated `displayKey` entries within a single side (`added` or `removed`).
  - If no items survive, the clause renders nothing (and if no clause renders, the row falls back to the field-name summary).
- **On-collision diff-centered windowing (`cutTerm` → `cutLongText`):**
  - Non-colliding terms keep `cutTerm`'s compact 40-code-point head + `…`.
  - For any `'respelled'` pair `(old, next)` whose `cutTerm(old) === cutTerm(next)`, render both sides via `cutLongText(old, next)`.
  - Across `added ∪ removed`, group items sharing the same `cutTerm` string. For any bucket of size ≥ 2, format each item via `cutLongText(item, nearestPartner)[0]`, where `nearestPartner` is the other item in the bucket with the longest common code-point prefix (deterministic tiebreak by earliest list position). For a bucket of 2 (the common tail-edited exact-list item), this reduces directly to `cutLongText(removed, added)` centered on the first differing word (`Agenda: added "…harbor district at dawn", removed "…harbor district by dusk"`).

### 3. On-collision namesake row-ref disambiguation (`#<shortId>`)

- **Trigger (collision-only within the clause):** Collect all distinct row IDs rendered as row refs in the clause (`rowRef`, `refList`, `placement`, `collision`, `lastSeenAt`) and compute each ID's base label as today (`liveName`, else `{{name}} (deleted)`, else `Unknown row`). Disambiguate **only** when two or more distinct IDs in that clause produce the **same** base label (mirroring the coarse-calendar `worldTime` fallback in `world.md` — zero visual noise in non-colliding clauses). Live `Iron Pact` vs `Iron Pact (deleted)` already have distinct base labels and stay undecorated.
- **Short-ID token:** Take the substring after the first `_` in `id` if present (matching `generateId` `<prefix>_<uuidv4>` in `lib/ids/generate.ts`), else the full `id`, and strip hyphens (`-`). Pick the shortest prefix length from `4, 6, 8, …` (up to the full tail, or the full `id` if two IDs share an identical tail under different prefixes) that gives every ID in the colliding group a unique token.
- **i18n keys (`history` namespace):**
  - `prose.disambiguatedName`: `{{name}} (#{{id}})` (e.g. `Iron Pact (#a1b2) → Iron Pact (#c3d4)`, `Unknown row (#a1b2) → Unknown row (#c3d4)`)
  - `prose.deletedDisambiguatedName`: `{{name}} (deleted, #{{id}})` (e.g. `Iron Pact (deleted, #a1b2) → Iron Pact (deleted, #c3d4)`)
- **Zero diff-cache or DB overhead:** Because every ref ID is already present in `old`/`new` on `DiffCacheEntry`, no extra columns on `DiffCacheEntry` and no extra `walkTarget` queries are needed, and the rule works identically across World History, Plot History, and Diagnostics (including `All branches` and deleted rows).

---

## Integrated destinations

- [`docs/ui/screens/world/world.md`](../ui/screens/world/world.md#change-prose) (`Equality`, `Term list`, `A ref`, `Long text — change prose`, `Keys — change prose`)
- [`docs/architecture.md`](../architecture.md#delta-history-diff-resolution) (write-boundary `cleanTerm` + zero-column namesake disambiguation)
- [`docs/ui/screens/diagnostics/diagnostics.md`](../ui/screens/diagnostics/diagnostics.md#tab-5--delta-log) (uniform reuse across all twelve tables and `All branches`)
- [`docs/implementation/roadmap.md`](../implementation/roadmap.md) (M7.3 item marked settled)
