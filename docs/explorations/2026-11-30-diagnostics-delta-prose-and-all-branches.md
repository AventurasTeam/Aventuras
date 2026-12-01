# Diagnostics Delta Log: Remaining Tables' Diff Prose and `All branches` Duplicate-ID Shape

- **Date:** 2026-11-30
- **Status:** Integrated (2026-11-30)
- **Target milestone:** M7.3 (Diagnostics Hub — Tab 5 Delta log & Tab 2 Per-turn inspector Deltas)
- **Followup resolved:** `docs/followups.md → UX → Diagnostics delta log: remaining tables' diff prose and All branches duplicate-id shape (M7.3)`
- **Roadmap deferrals settled:**
  - `docs/implementation/roadmap.md → M7.3 — Diff prose for the tables only the delta log lists`
  - `docs/implementation/roadmap.md → M7.3 — The delta log's All branches scope repeats every copied delta`

## Context

Slice 6.7 implemented the read-side delta diff cache (`lib/history/diff-walk.ts`, `lib/history/diff-cache.ts`, `lib/history/prose-fields.ts`, `lib/history/diff-prose.ts`, `lib/history/field-labels.ts`) and `Change prose` (`docs/ui/screens/world/world.md#change-prose`) for the **seven** tables World and Plot History list: `entities`, `lore`, `threads`, `happenings`, `character_relationships`, `happening_involvements`, and `happening_awareness`.

The action layer registers **twelve** delta-logged tables (`lib/actions/delta/registrations.ts`). Five tables are listed only in Diagnostics Hub Tab 5 (Delta log) and Tab 2 (Per-turn inspector Deltas): `story_entries`, `chapters`, `translations`, `branch_era_flips`, and `entry_assets`. Calling `walkTarget` on any of those five currently throws `DiffWalkError('no diff for table ...')`. In addition, `character_relationships` field labels currently require a tab side (`'a' | 'b'`) and throw when called sideless, while Diagnostics has no tab side.

Separately, Milestone 6's branch model (`lib/db/branch-copy/copier.ts`, `lib/db/migrations/0021_m6_deltas_key.sql`) preserves `delta.id` and `log_position` verbatim across forked and duplicated branches under composite PK `(branch_id, id)`. Rewinding a fork can mutate surviving copies' `undo_payload` independently per branch. Tab 5's `[All branches]` scope currently lacks a row-identity contract, branch attribution, deterministic multi-branch ordering, and composite keying in `useDiffOutcomes` (which today keys its returned map on `delta.id` alone).

## Decisions

### Approach chosen: Unified 12-table diff-cache & prose registry + composite `(branchId, deltaId)` identity

Rejected alternatives:

- **Separate Diagnostics walker/formatter under `lib/diagnostics/`:** duplicates snapshot reading, LRU caching, branch eviction wiring, and `text` / `termList` / `rowRef` / `refList` formatting already shared with World/Plot.
- **12-table walk with keys-only fallback for `story_entries.metadata` and `chapters.closeReport`:** degrades the highest-frequency delta table in Tab 5 because `per-turn-piggyback.ts` writes `sceneEntities`, `currentLocationId`, `worldTime`, `summary`, `retrievalQueries`, `stateReport`, `nextTurnSuggestions`, and `classifierCall` in one `updateStoryEntryMetadata` delta; leaving the diagnostic blobs unworded would suppress all sibling readable clauses under `diffProse`'s all-or-nothing rule.
- **Collapsing identical copied pre-fork deltas in `All branches`:** breaks 1:1 SQL keyset pagination, complicates branch-scoped target/entry/ref resolution when branches rename entities differently after a fork, and obscures per-branch `undo_payload` inspection.

### 1. Diff-cache walk & 12-table coverage

- **Widen `DIFF_TABLES` / `DIFF_TABLE_ROWS` to all 12 tables:** keep `HISTORY_TABLES` (4) and `HISTORY_LINK_TABLES` (3) unchanged for World/Plot; add `DIAGNOSTICS_ONLY_DIFF_TABLES = ['story_entries', 'chapters', 'translations', 'branch_era_flips', 'entry_assets'] as const`. All 5 tables already have composite `(branch_id, id)` PKs and `lib/actions/delta/` registrations for `undoneColumnOf`.
- **Extend `heldCopy` to cascade-deleted `translations`:** `lib/actions/delta/delete-cascade.ts` removes child `translations` rows without logging `translations` delete deltas, capturing them under `undoPayload.translations` on parent deletes (`entities`, `lore`, `threads`, `happenings`). Keep `HOLDING_TABLES = ['entities', 'happenings']` untouched for `link-ends.ts`; use a per-table holder map in `diff-walk.ts` (`HISTORY_LINK_TABLES` → `['entities', 'happenings']`; `translations` → `['entities', 'lore', 'threads', 'happenings']`, key `'translations'`).
- **Walk-time ref resolution:**
  - Extend `refIdsOf` to collect entity and happening IDs from `story_entries.metadata` (`currentLocationId`, `sceneEntities`, `leadId`, `injectedHappenings`), including when `old.metadata === null && isJsonObject(new.metadata)` (the first-metadata-write shape from `updateStoryEntryMetadata`). `namesOf` already resolves both `entities` and `happenings` (live first, else latest delete payload on the walk's branch).
  - For `character_relationships` walks, include `aId` and `bId` from the walk's seed row in `refIdsOf` so their walk-time names land in `entry.names`, and record `pairIds?: readonly [string, string]` (`[aId, bId]`) on `DiffCacheEntry` for `character_relationships` only.
- **Retrieval bumps (`happening_awareness` `retrievalCount`-only updates):** `walkTarget` continues stepping through every retrieval bump along a chain without opportunistically recording unrequested bumps (preserving the cache-flood guard and World/Plot's zero-cost invariant), and records a retrieval bump **only when its `delta.id` is explicitly in `requested`** so Tab 5 renders `Retrieval count: 3 → 4` / `5 → 0` for visible bumps.
- **Composite `(branchId, deltaId)` outcome lookup:** key `useDiffOutcomes`'s returned map (or multi-branch overload) by composite `(branchId, deltaId)` rather than `delta.id` alone so copied pre-fork deltas across branches never overwrite each other's resolved diffs.

### 2. Change prose for the 5 remaining tables + sideless `character_relationships`

#### New `ProseFieldKind`s

- **`chapterRef`:** resolves `chapterId` via host-supplied `chapterLabel(id)` (`Chapter {{number}}` via `chapters:label`, or `Chapter {{number}} · {{title}}` when titled); `null` → `none`, missing → `Unknown chapter` (`history:unknownChapter`). While the branch's chapter list is loading, a row naming an unloaded chapter holds on the field-name summary (matching the entry-index loading rule).
- **`worldTime`:** compares raw numeric seconds (`>= 0`); formats via host-supplied `formatWorldTime(seconds)` using the story's calendar and the row's branch era flips when available, falling back to `{{n}}s`. If two unequal raw second counts format to the same string on a coarse calendar, falls back to raw seconds (`{{n}}s`) on both sides so a real time change never renders as `X → X`. `null` → `none`.
- **`structured`:** for nested JSON blobs (`EntryMetadata` diagnostic objects, `chapters.closeReport`, and whole `metadata` when `new === null`). Compares by canonical deep JSON equality (equal objects render nothing). Renders `none → recorded`, `recorded → none`, or `updated` when both sides are unequal non-null objects, with three concise specializations:
  - `metadata.nextTurnSuggestions`: item count (`none → 3 items`, `3 items → none`, `3 items → 4 items`, or `updated` when counts match and contents changed).
  - `metadata.cutOff`: `cause` string (`none → max-output`, `max-output → none`, `max-output → window`, or `updated` when `cause` matches and details changed).
  - `metadata.systemFailure`: `kind` string (`none → provider`, `provider → none`, `provider → window`, or `updated` when `kind` matches and details changed).

#### Field mapping for the 5 remaining tables

- **`story_entries`:**
  - `content` → `text` (`Long text` 40-char diff-centered snippet; label `Content`).
  - `contentTokens` → `number` (`Tokens`).
  - `chapterId` → `chapterRef` (`Chapter`).
  - `metadata` (when `old === null && isJsonObject(new)`) → expand `Object.keys(new.metadata)` as `metadata.<key>` paths (falling back to `Metadata: none → recorded` if all keys are empty); when `new === null`, `structured` (`Metadata: recorded → none`).
  - `metadata.worldTime` → `worldTime` (`World time`).
  - `metadata.currentLocationId` → `rowRef` (`Current location`).
  - `metadata.sceneEntities` → `refList` (`Scene entities`).
  - `metadata.summary` → `text` (`Summary`, `Long text`).
  - `metadata.retrievalQueries` → `termList` (`Retrieval queries`, `'exact'` match — see adversarial finding below).
  - `metadata.leadId` → `rowRef` (`Lead`).
  - `metadata.injectedHappenings` → `refList` (`Injected happenings`).
  - `metadata.model` → `text` (`Model`).
  - `metadata.reasoning` → `text` (`Reasoning`, `Long text`).
  - `metadata.generationTimingMs` → `number` (`Generation time (ms)`).
  - `metadata.reasoningEstimate` → `number` (`Reasoning tokens`).
  - `metadata.stateReport` → `structured` (`State report`).
  - `metadata.nextTurnSuggestions` → `structured` count (`Suggestions`).
  - `metadata.classifierCall` → `structured` (`Classifier call`).
  - `metadata.tokens` → `structured` (`Token counts`).
  - `metadata.promptSections` → `structured` (`Prompt sections`).
  - `metadata.cutOff` → `structured` cause (`Cut off`).
  - `metadata.systemFailure` → `structured` kind (`Failure`).
- **`chapters`:** `title` (`text`, `Title`), `summary` (`text`, `Summary`, `Long text`), `theme` (`text`, `Theme`), `keywords` (`termList`, `Keywords`, registered `'normalized'`), `closeReport` (`structured`, `Close report`).
- **`translations`:** `translatedText` (`text`, `Translation`, `Long text`).
- **`branch_era_flips`:** `atWorldtime` (`worldTime`, `World time`), `eraName` (`text`, `Era name`).
- **`entry_assets`:** `role` (`text`, `Role`), `position` (`number`, `Position`).

#### Sideless `character_relationships`

- `ProseTarget` adds `{ table: 'character_relationships'; side: null; pairNames?: { a?: string | null; b?: string | null } }`; World/Plot continue passing `side: 'a' | 'b'` strictly (`Your view` / `Their view`).
- In Diagnostics (`side: null`):
  - Target display name: `Relationship · <name A> ↔ <name B>` (canonical `a_id < b_id` order; missing end reads `Unknown row`; missing row/seed reads `Relationship · Unknown row`).
  - Clause labels: `kind` → `{{name}}'s view` (`history:field.namedView`) for `a`, fallback `Character A's view` (`history:field.viewA`); `inverseKind` → `{{name}}'s view` for `b`, fallback `Character B's view` (`history:field.viewB`).
  - Name lookup priority: live entity on `delta.branchId` → walk-time `entry.names[id]` (via `entry.pairIds`) → fallback.
  - Cache-miss fallback uses the same resolved pair names (`Modified Aria's view, Kael's view`, else `Modified Character A's view, Character B's view`).

#### Complete unscoped `targetDisplayName` prefixes (all 12 tables)

- `entities`: `Entity · <name>`
- `lore`: `Lore · <title>`
- `threads`: `Thread · <title>`
- `happenings`: `Happening · <title>`
- `character_relationships`: `Relationship · <name A> ↔ <name B>`
- `happening_involvements`: `Involvement · <entity name> · <happening title>`
- `happening_awareness`: `Awareness · <character name> · <happening title>`
- `story_entries`: `Entry · entry #<n>` (fallback `Entry · Unknown entry`)
- `chapters`: `Chapter · Chapter <seq> · <title>` (or `Chapter · Chapter <seq>` if untitled; fallback `Chapter · Unknown chapter`)
- `translations`: `Translation · <target label> (<language>)`
- `branch_era_flips`: `Era flip · <eraName>` (fallback `Era flip · Unknown row`)
- `entry_assets`: `Asset · entry #<n>` (or `Asset · entry #<n> (<role>)` when `role` is set; fallback `Asset · Unknown entry`)

### 3. `All branches` duplicate-id shape, branch attribution, and Tab 5 / `DeltaLogRow` contracts

- **Display policy:** show every branch row individually, keyed by composite `(branchId, id)` (`${delta.branchId}:${delta.id}`) across list virtualization, `useDiffOutcomes`, and cross-tab focus arrival.
- **`DeltaLogRow` branch attribution:** add optional `branchLabel?: string | null` to `DeltaLogRowProps['delta']`. When non-null, renders as the leading segment of the meta line (`<branch> · <source> · <entry> · <time>`) and is included in the pressable row's accessible button label (`update Entity · Kael, fork-1, entry #47` via `history:rowLabelWithBranch` / `history:rowLabelWithEntryAndBranch`) so copied pre-fork rows in `All branches` have distinct accessible names. Omitted (`null`) in `This branch`, Per-turn inspector Deltas, World/Plot History, and Chapter Timeline Review Window.
- **Raw JSON viewer Sheet header (Tab 5):** `Delta · <op> · <target> · <time>` in `This branch`; `Delta · <branch> · <op> · <target> · <time>` in `All branches`.
- **Ordering & paging:**
  - `This branch`: `ORDER BY log_position DESC`.
  - `All branches`: `ORDER BY created_at DESC, log_position DESC, branch_id ASC, id ASC` with 4-column keyset cursor `(createdAt, logPosition, branchId, id)`.
- **Count badge:** unfiltered row count in the active scope (in `All branches`, sum of persisted `deltas` rows across all branches of the selected story).
- **Per-row branch-local resolution:** every row in `All branches` resolves its target name, `entry #n`, chapter label, `formatWorldTime` (with that branch's era flips), live entity/happening names, and `diffCache` entry against **`delta.branchId`**, never the story selector's active branch.
- **Cross-tab nav:**
  - Inbound (Tab 2 → Tab 5): `actionId=X, focusBranchId=B, focusDeltaId=Y`. If `focusBranchId` differs from the active branch while `[This branch]` is selected, the Branch segment nudges silently to `[All branches]` and highlights `(focusBranchId, focusDeltaId)`.
  - Outbound (Tab 5 → Tab 2) for `user_edit` deltas: positional turn attribution (`latest anchor entry ≤ its log_position`) resolves within `delta.branchId`.
- **Filter enum parity:** align `diagnostics.md` (and `diagnostics.html`) Tab 5 filter prose to the canonical 7 `deltas.source` values and 12 `deltas.target_table` values.

## Adversarial Pass Findings

1. **`registerStoryEntries()` must NOT add `termLists` for `metadata.retrievalQueries`:** `checkFieldKinds` in `lib/actions/delta/registry.ts:211-217` requires that if a schema-backed column declares any entry in `termLists`, _every_ array path in that Zod schema must be declared in `termLists`, and `own-write.ts` applies set-diff reversal to declared `termLists`. `entryMetadataSchema` contains many non-term arrays (`sceneEntities`, `stateReport.visualChanges`, `nextTurnSuggestions.items`, etc.) that undo whole-value, not as term sets. Therefore `diff-prose.ts`'s `termListChange` must default to `'exact'` when `termMatchOf(...)` returns `undefined` (preserving `'normalized'` for registered `tags`/`keywords` on `entities`, `lore`, and `chapters`, while giving `story_entries.metadata.retrievalQueries` `'exact'` without touching `lib/actions`).
2. **Null-prior `metadata` ref collection:** `updateStoryEntryMetadata` writes `undoPayload: { metadata: null }` when `current.metadata == null` (`lib/actions/story-entries/register.ts:139-147`). Both `refIdsOf` (walk-time name lookup) and `diffProse` must expand `Object.keys(new.metadata)` when `old.metadata === null && isJsonObject(new.metadata)` so deleted entity/happening refs in `currentLocationId` / `sceneEntities` / `leadId` / `injectedHappenings` still land in `entry.names`.
3. **Coarse-calendar `worldTime` collision:** comparing raw seconds while rendering calendar strings could display `Day 1 → Day 1` when two distinct timestamps fall on the same coarse calendar unit. Falling back to raw seconds (`{{n}}s`) on both sides whenever `old !== new` yet `formatWorldTime(old) === formatWorldTime(new)` prevents tautological prose.
4. **Scoped `heldCopy` holder tables:** `translations` are cascade-held by `entities`, `lore`, `threads`, and `happenings` (`delete-cascade.ts`), whereas link tables are held only by `entities` and `happenings`. Using a per-table holder map in `diff-walk.ts` avoids widening `HOLDING_TABLES` in `link-ends.ts` (which would add unnecessary table predicates to World/Plot History link scans).
5. **Wireframe and enum drift in `diagnostics.md` / `diagnostics.html`:** `diagnostics.md:1046, 1051-1055` and `diagnostics.html:970, 973, 1054` listed stale placeholder counts (`3 of 8` sources, `2 of 6` targets) and non-canonical source labels (`lore_mgmt`, `translation`). Aligning them to the canonical 7 sources and 12 target tables keeps the spec and wireframe truthful.
6. **Inbound anchors and `parked.md` verified:** no headings are renamed; `parked.md` items (`Diagnostics Delta log — absolute date-range picker`, `Diagnostics Delta log — cross-hub-out detail-pane navigation`, `entry_assets` rewind/gallery) remain unaffected.
