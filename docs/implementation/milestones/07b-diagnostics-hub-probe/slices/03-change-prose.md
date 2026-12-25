# Slice 7b.3 — Change prose for every delta-logged table

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** none. Day-one startable
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** [Slice 7b.5](./05-delta-log.md), whose row host words
  every row through this slice's prose, and through it
  [Slice 7b.6](./06-per-turn-inspector.md), which embeds that host.
- **Contracts:** provides
  [C3](../milestone.md#c3--change-prose-for-twelve-tables) whole.
  Follows [C7](../milestone.md#c7--shared-files) and
  [C8](../milestone.md#c8--canon).
- **Gated by C8:** no. R1's canon (names in the hub) is already
  written.
- **Shares files:** `lib/history/`, `components/history/history-tab.tsx`
  and `locales/en/history.json` with 7b.5, which follows this slice, so
  no pair. No source file with 7b.1 or 7b.2 (C7). The other term
  producers (`lib/actions`, the close agent, the classifier, the `.avts`
  import) get tests here and no code edit; one comment changes, in
  `lib/actions/world/resolve-collision.ts`.
- **The wizard's finish.** This slice edits the cast builders of
  `components/wizard/finish.ts` (`:162-163,194,207`) and the lore rows
  passed at `:397`. It leaves the embedder code as it is (criterion 27):
  the installed-model listing the gate and the resolve take
  (`:106,353,370`), the effective-dimension clamp (`:257-282`) and the
  catch for a provider removed before the commit (`:416-422`).
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  Tests only, no source file (criterion 32):
  - With
    [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md):
    the reader's undo copy tests, `undo-copy.test.ts`,
    `use-reader-undo.test.tsx` and the `undo-confirm` story plays. This
    slice holds them to pass with no edit to their assertions
    (criterion 26); 7c.7 adds a `summaryRegen` undo variant, its copy
    and its cases there.
  - With
    [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md):
    criterion 7's test, which fails on a new top-level key of the entry
    metadata schema without a kind and label. 7c.3 adds
    `stateReport.blockCutOff`, nested under `stateReport`, which is
    already `structured`, so it adds no top-level key.
- **Size:** about 18 tasks. The walk over twelve tables with the
  holder map 1, requested retrieval bumps 1, the relationship pair and
  metadata refs 1, kinds, labels and locale keys for the five tables 1,
  `chapterRef` and `worldTime` with the host's lookups 1, `structured`
  and the metadata expansion 2, the sideless relationship 1, a table
  test per table 1, free text and term-list display keys 1, the cut on
  collision 1, namesake refs 1, `cleanTerm` and its two call points 1,
  the producer tests 1, the wizard's finish and the `.avts` import 1,
  the merge's name keyword and its patch comparison 1, exports and the
  regression runs 1, canon edits
  and mutation checks 1. If planning lands well past twenty, split into
  two stacked PRs: the twelve tables (everything C3 pins for 7b.5) as
  the lower one, and identical sides (display keys, the cut on
  collision, namesakes, `cleanTerm`) as the upper.

## Goal

Change prose words an update on all twelve delta-logged tables, and no
clause shows two sides that read alike. This slice delivers the walk
over the five tables only the Diagnostics Hub lists, a retrieval bump
recorded when it is asked for, `pairIds` and ref collection over
`story_entries.metadata`, three new field kinds, a sideless relationship
target, the two lookups a host supplies for chapters and world time,
the identical-sides display rules, and `cleanTerm` at the write
boundary. World's and Plot's History tabs get the identical-sides rules
at once; the delta log (7b.5) is the first reader of the five new
tables.

## Background

The diff walk, the cache and the prose cover the seven tables World and
Plot History list. The walk throws for the other five
(`lib/history/diff-walk.ts:156`), a relationship's labels throw without a
tab side (`lib/history/field-labels.ts:111-117`), and the walk never
records a retrieval bump, even one it was asked for (`diff-walk.ts:181`).
Separately, a real change can render two sides that read alike: an edit
of whitespace or of NFD form, two long terms cut to the same head, or two
refs to namesakes. The term writers feed the first case because they only
trim (`lib/keyword-terms.ts:34`, `lib/world/draft-text.ts:2`). Canon
settled both in the sections Required reading lists; where this summary
and canon differ, canon wins.

## Required reading

- [milestone.md → C3](../milestone.md#c3--change-prose-for-twelve-tables),
  whole, and
  [C4](../milestone.md#c4--the-delta-logs-query-lookups-and-row) for
  what 7b.5 builds on top (its lookups and its row host)
- [milestone.md → C7](../milestone.md#c7--shared-files) (the
  `lib/history/` bullet) and [C8](../milestone.md#c8--canon)
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "Every delta-logged table is worded"
- [architecture.md → Delta history diff resolution](../../../../architecture.md#delta-history-diff-resolution),
  whole: [Walk algorithm](../../../../architecture.md#walk-algorithm)
  (the twelve tables, the holder map, retrieval bumps, ref collection,
  `pairIds`, the renderer iteration rule, `cleanTerm`),
  [Cache shape and lifecycle](../../../../architecture.md#cache-shape-and-lifecycle)
  and [Consumer flow](../../../../architecture.md#consumer-flow)
- [world.md → Change prose](../../../../ui/screens/world/world.md#change-prose),
  whole, with
  [Long text](../../../../ui/screens/world/world.md#long-text--change-prose)
  and [Keys](../../../../ui/screens/world/world.md#keys--change-prose)
- [world.md → History tab](../../../../ui/screens/world/world.md#history-tab)
  (which rows World requests, and that it never requests a bump)
- [diagnostics.md → Row shape](../../../../ui/screens/diagnostics/diagnostics.md#row-shape--unscoped-deltalogrow-variant)
  (the paragraph on wording all twelve tables; the rest is 7b.5's)
- [generation-pipeline.md → Reverse-replay](../../../../generation-pipeline.md#reverse-replay)
  (why `traits`, `drives` and `agenda` stay matched exactly, and how a
  reversal leaves a delta restating its field)
- [data-model.md → Entry mutability & rollback](../../../../data-model.md#entry-mutability--rollback)
  (nested partials and the null sentinel) and
  [Entry metadata shape](../../../../data-model.md#entry-metadata-shape)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)

## Scope: in

### The walk over twelve tables (C3)

- **`DiffTable`, `DIFF_TABLES` and `DIFF_TABLE_ROWS`** cover the twelve
  registered tables: the seven of today plus `story_entries`,
  `chapters`, `translations`, `branch_era_flips` and `entry_assets`
  (`lib/history/prose-fields.ts:7-10`, `diff-walk.ts:54-74`). The five
  table objects come from `lib/db`. `HISTORY_TABLES` and
  `HISTORY_LINK_TABLES` stay as they are, so World and Plot request
  only their seven. `walkTarget` throws for a table outside the twelve
  only (`diff-walk.ts:156`).
- **The holder map.** `heldCopy` (`diff-walk.ts:97-127`) reads a
  per-table map in `diff-walk.ts`: the three link tables keep their key
  in `entities` and `happenings`, and `translations` is held under
  `translations` by `entities`, `lore`, `threads` and `happenings`, the
  four deletes that cascade it (`lib/actions/delta/delete-cascade.ts:103`,
  `lib/actions/entities/entity-cascade.ts:25-26`). `seedOf` asks the
  map, not `isLinkTable`. `HOLDING_TABLES` in `link-ends.ts:107` stays
  scoped to `entities` and `happenings`, so World's link scans gain no
  predicate.
- **A requested retrieval bump is recorded; an unrequested one never
  is (C3).** The walk lists a bump when its id is in `requested`, and
  steps back through every other bump as today (`diff-walk.ts:181`). The
  cache needs no edit: it already inserts what the walk returns
  (`diff-cache.ts:159`), and the flood guard rests on the unrequested
  half. A requested bump then resolves to an entry, where today it
  resolves `gone`.

### The relationship pair and metadata refs

- **`pairIds`.** `DiffCacheEntry` (`diff-walk.ts:27-30`) gains optional
  `pairIds: readonly [string, string]`, set on every entry of a
  `character_relationships` walk from the seed row's `aId` and `bId`,
  whichever seed it came from (live row, head delete or held copy). Both
  ids join the walk's name read, so `names` holds both.
- **`refIdsOf`** (`prose-fields.ts:149-181`) returns an entry's
  `pairIds` too when it carries them, so a host that resolves names from
  `refIdsOf` covers the sideless labels (C3's additions).
- **`story_entries.metadata` refs.** `currentLocationId` and `leadId`
  (row refs), `sceneEntities` and `injectedHappenings` (ref lists) are
  collected like any ref, through their kinds. `namesOf` already reads
  entities and happenings, live first, else the latest delete payload.
- **A metadata column absent before.** `updateStoryEntryMetadata` writes
  `{ metadata: null }` when the column was null
  (`lib/actions/story-entries/register.ts:139-147`). `diffPaths` expands
  that shape: when `old.metadata` is null and `new.metadata` is an
  object, it yields `metadata.<key>` for each key of the new value, in
  its order. `refIdsOf` and `diffProse` both read paths through
  `diffPaths`, so names and prose agree. An entity's `state` absent
  before stays unworded, as today: the expansion is
  `story_entries.metadata`'s only.

### Kinds and labels for the five tables

- **Kinds.** `KINDS` (`prose-fields.ts:104-117`) gains the five tables,
  each path with the kind canon's table gives it: free text for
  `content`, `summary`, `title`, `theme`, `translatedText`, `eraName`,
  `role` and `metadata.summary`, `.model`, `.reasoning`; numbers for
  `contentTokens`, `position`, `metadata.generationTimingMs` and
  `.reasoningEstimate`; row refs and ref lists as above; term lists for
  `chapters.keywords` and `metadata.retrievalQueries`; `chapterRef`,
  `worldTime` and `structured` below. Every updatable column of the five
  (`lib/actions/chapters/register.ts:11`,
  `translations/register.ts:29`, `era-flips/register.ts:28`,
  `entry-assets/register.ts:27`, the three `story_entries` writers) and
  every top-level key of `entryMetadataSchema`
  (`lib/db/story-entries/entry-metadata.ts:61`) has a kind. Long free
  text, `story_entries.content` among it, takes the existing
  diff-centred window; no new code path.
- **Labels.** `field-labels.ts` gains the five tables' labels, and
  `locales/en/history.json` the 25 `field.*` keys canon lists
  ([Keys](../../../../ui/screens/world/world.md#keys--change-prose)).
  Existing keys are reused where a label already says it:
  `metadata.currentLocationId` reads `Current location`,
  `metadata.leadId` reads `Lead`, `entry_assets.role` reads `Role`,
  `chapters.title` and `chapters.keywords` read `Title` and `Keywords`.
  English for the new keys, matching canon's examples: Content, Tokens
  (`contentTokens`), Chapter, Metadata, World time, Scene entities,
  Summary, Retrieval queries, Injected happenings, Model, Reasoning,
  Generation time (ms), Reasoning tokens, State report, Suggestions
  (`nextTurnSuggestions`), Classifier call, Token counts (`tokens`),
  Prompt sections, Cut off, Failure (`systemFailure`), Theme, Close
  report, Translation (`translatedText`), Era name, Position.
- **Term lists default to `exact` (C3).** When `termMatchOf` returns
  undefined, `termListChange` (`diff-prose.ts:262-270`) matches exactly;
  today it returns `UNWORDED` there.
  `story_entries.metadata.retrievalQueries` stays unregistered: a
  registered path on `metadata` would force every array path in its
  schema to register (`lib/actions/delta/registry.ts:199-217`).
  `chapters.keywords` keeps its registered `normalized` match
  (`chapters/register.ts:140`).

### Three new kinds

- **`chapterRef`** (`story_entries.chapterId`). Null reads `none`; an id
  reads `context.chapterLabel(id)`, else `Unknown chapter`
  (`history:unknownChapter`). The label itself, `Chapter 3` or
  `Chapter 3 · <title>`, is the host's.
- **`worldTime`** (`metadata.worldTime`, `branch_era_flips.atWorldtime`).
  Compares raw seconds; a value that isn't a number of at least 0 is
  mistyped. Each side reads `context.formatWorldTime(seconds)`, else
  `{{count}}s` (`history:prose.seconds`). When two unequal values format
  to one string, both sides read seconds.
- **`structured`** (`metadata.stateReport`, `.nextTurnSuggestions`,
  `.classifierCall`, `.tokens`, `.promptSections`, `.cutOff`,
  `.systemFailure`, `chapters.closeReport`, and the whole `metadata` when
  `new.metadata` is null). Reads `none → recorded`, `recorded → none`, or
  `updated`; `nextTurnSuggestions` reads its item count
  (`history:prose.items`), `cutOff` its `cause` and `systemFailure` its
  `kind`, each `updated` when that field matches and the rest changed.
  A sibling readable clause in the same metadata update keeps its prose.
- **A structured blob's old side is a partial (C3).** The metadata schema's
  object-typed keys undo as nested partials
  (`lib/actions/delta/delta-encoding.ts:113-120`), and `new` holds the
  whole live value, so a deep compare of the two raw sides would call a
  restated blob `updated` and read a suggestion count off a partial
  that lacks `items`. The old side is therefore the partial laid over
  the new value, key by key and through nested objects, a `null` in the
  partial standing for a key absent before. That is canon's renderer
  iteration rule applied inside the blob: the old side's keys decide.
  `cutOff` and `chapters.closeReport` undo whole, so the overlay
  changes nothing for them. This PR adds that sentence to
  [world.md → Change prose](../../../../ui/screens/world/world.md#change-prose)
  (below).
- **The expanded metadata.** With `old.metadata` null, each expanded path
  reads its kind with an empty old side. When none of them renders a
  clause, the row reads `Metadata: none → recorded`, canon's fallback.

### The sideless relationship (C3)

- **`ProseTarget`** (`diff-prose.ts:19-21`) admits
  `{ table: 'character_relationships'; side: null }`. World and Plot keep
  passing `'a'` or `'b'`.
- **`fieldPathLabel`** (`field-labels.ts:111-117,136-152`) gains a
  sideless overload: `side: null` returns `Character A's view` for
  `kind` and `Character B's view` for `inverseKind`
  (`history:field.viewA`, `.viewB`). `'a'` and `'b'` keep `Your view`
  and `Their view`. A call with no side stays a type error and still
  throws.
- **The fourth argument (C3's additions, which 7b.5 calls).** The
  sideless overload is
  `fieldPathLabel(table, path, side: null, viewers: RelationshipViewers | null)`,
  with `RelationshipViewers` exported from the barrel as
  `{ readonly a: string | null; readonly b: string | null }`. `a` is the
  name of the row's `aId` end, whose view `kind` holds, and `b` of the
  `bId` end, whose view `inverseKind` holds. A non-null name reads
  `{{name}}'s view` (`history:field.namedView`); a null one, or
  null `viewers`, reads the fallback label for that end. The table
  argument is the literal `'character_relationships'`.
- **`diffProse`** names a sideless clause's viewers from `pairIds`:
  `context.liveName(id)`, else `entry.names[id]`, else the fallback
  label.

### The host's lookups (C3)

- **`ProseContext`** (`diff-prose.ts:23-30`) gains two required lookups:
  `chapterLabel(chapterId: string): string | null` and
  `formatWorldTime(seconds: number): string | null`. Null means the host
  can't resolve one, and the prose falls back as above.
- **World's and Plot's one host** (`components/history/history-tab.tsx`,
  its prose context at `:146-151`, built from the lookups at `:207-221`)
  passes lookups that return null: none of its seven tables has a
  chapter or a world-time field. `liveName` keeps its meaning (C3).

### Identical sides: free text and term lists

- **Free text** compares and cuts `oneLine(s).normalize('NFC')`
  (`textChange`, `diff-prose.ts:136-146`), so an edit of whitespace or of
  NFD form renders nothing, and a window cut never splits a combining
  mark.
- **Display keys.** A term's display key is `cleanTerm(t)` from
  `lib/keyword-terms.ts`, the same function the writers use below, so
  the two can't drift. In `listParts` (`diff-prose.ts:226-260`), before
  wording: a respelled pair whose two display keys match is dropped; an
  added and a removed item with one display key cancel, one for one;
  repeated display keys within one side collapse to one. When nothing
  survives, the clause renders nothing, and a row with no clause keeps
  the field-name summary.
- **The cut on collision.** A term over 40 code points still cuts at a
  word end (`cutTerm`, `diff-prose.ts:217-223`), on its display key.
  When a respelled pair's two cut strings match, both sides take Long
  text's diff-centred window (`cutLongText`). Across `added` and
  `removed`, items sharing one cut string form a bucket; each item of a
  bucket of two or more reads `cutLongText(item, partner)[0]`, its
  partner the other bucket item with the longest common code-point
  prefix, the earliest list position breaking a tie.
- Ref lists keep their exact match; the display-key rules above apply
  to term lists.

### Identical sides: namesake refs

- Within one clause of kind `rowRef`, `refList`, `placement`,
  `collision` or `lastSeen`, collect every distinct row id the clause
  renders and its base label as today (`refName`,
  `diff-prose.ts:298-304`: the live name, else `<name> (deleted)`, else
  `Unknown row`). When two or more ids share a base label, each id of
  that group appends its short id: `prose.disambiguatedName`
  (`{{name}} (#{{id}})`) or `prose.deletedDisambiguatedName`
  (`{{name}} (deleted, #{{id}})`). A live name and a deleted one already
  differ and take no suffix.
- **The short id.** The part of the id after its first `_`, else the
  whole id, hyphens stripped; the shortest prefix of 4, 6, 8 and so on
  code points that makes every id in the group unique; the full id when
  no prefix does (two ids with one tail under different prefixes).
- No new `DiffCacheEntry` field and no read: the ids are already on
  `old` and `new`.

### `cleanTerm` at the write boundary (C3)

- **`cleanTerm(s) = oneLine(s).normalize('NFC')`**, created in
  `lib/keyword-terms.ts` beside `dedupeTerms`. List writers drop the
  blanks it returns.
- **Two call points carry every producer canon names.** `newTerms`
  (`lib/keyword-terms.ts:27-37`, which `dedupeTerms` delegates to) pushes
  `cleanTerm(term)` where it pushes `term.trim()` today (`:34`), still
  deduping by `normalizeTerm`. `cleanList` (`lib/world/draft-text.ts:1-3`)
  maps `cleanTerm` where it trims. Through those two, every writer below
  stores clean spellings; the merge has the only other edits:
  - World drafts: `lib/world/entity-actions.ts:131-209,357-358` and
    `lore-draft.ts:66-95`;
  - merge unions: `lib/world/merge-terms.ts:35,65-74`, whose tag key
    (`trimmed`, `:36`) becomes `cleanTerm` so a deselected tag matches
    its union entry whatever the stored spelling (the merge's two other
    edits are below);
  - the classifier: `lib/classifier/plan-creates.ts:61,163`,
    `plan-places.ts:235`, `plan-context.ts:292-294`,
    `plan-names.ts:33-37`;
  - the chapter close: `close-agent/fields.ts:107-108`,
    `keyword-args.ts:47`, `upkeep-tools.ts:283-284`,
    `lore-tools.ts:108,259-260`, and `chapter-metadata-schema.ts:42`
    for `chapters.keywords`, all under `lib/pipeline/definitions/`;
  - user and classifier keyword adds, and a rename's keyword:
    `lib/actions/delta/keyword-authors.ts:158`,
    `lib/actions/entities/state-patch-actions.ts:754,803`.
- **A save compares clean against clean.** World's drafts compare
  `cleanList(draft)` with `cleanList(row)` and
  `dedupeTerms(draft)` with `dedupeTerms(row)`
  (`entity-actions.ts:131-134,146-152,208-209`,
  `lore-draft.ts:66-69`), so a draft that differs from a legacy row
  only in spacing or NFD form writes nothing. A list the user did change
  is written clean whole, and the display rules word its legacy terms
  as unchanged.
- **A merge cleans the name it adds, and compares clean against
  clean.**
  - `addedNameKeyword` (`lib/world/merge-terms.ts:42-53`) returns the
    unkept name trimmed only (`:48`), and `mergedTerms` appends it raw
    (`:73-75`). It returns `cleanTerm(notKept)`; its test for a keyword
    that already answers to the name stays on `normalizeTerm`. Its
    other caller, the dialog's chips
    (`components/compounds/collision-resolve-diff.ts:139`), reads only
    whether it is null.
  - `canonicalPatch` (`lib/world/entity-merge.ts:139-144`) writes
    `tags` and `keywords` when the merged list differs from the
    canonical's stored one (`:143-144`). The merged list is clean and
    the stored one may not be, so today's test would write both columns
    on a merge over legacy spellings that changed no term. It compares
    with the canonical's list as the union builds it: `cleanList`,
    deduplicated, for tags (`merge-terms.ts:35`) and `dedupeTerms` for
    keywords (`:74`), for example through one helper `merge-terms.ts`
    exports. A merge that adds or drops a term still writes the whole
    list clean.
- **The close agent's restatement check holds.** `restatedList` also
  compares the list as sent (`close-agent/fields.ts:120-122`), so a model
  restating a legacy list verbatim still writes nothing.
- **Two writers canon doesn't list join them (C3, the developer's
  ruling).**
  - **The wizard's finish** (`components/wizard/finish.ts`) copies its
    drafts verbatim today, and `createStoryWithBranch`, which nothing
    else calls, inserts them raw. It passes each term list through
    `cleanList`, which the `lib/world` barrel already exports: a
    character's `traits` and `drives` (`:162-163`), a faction's `agenda`
    (`:194`), every cast row's `tags` (`:207`), and each lore row's `tags`
    in the lore it hands over (`:397`), which `create-story.ts:212`
    would otherwise insert as typed. These are the five sites C3
    names. The agenda's emptiness test reads the cleaned list, not the
    draft's, so an all-blank agenda leaves the key absent, as World's
    save does (`entity-actions.ts:210`).
  - **The `.avts` import** (`lib/actions/avts/import-rows.ts:43-60`)
    needs no source edit. It creates through World's create path,
    `saveEntity` and `saveLore` (`:112`, `:130`), so its `traits`,
    `drives`, `agenda`, `tags` and `keywords` already pass through
    `cleanList` and `dedupeTerms` (`entity-actions.ts:146-153,208-211,357-358`,
    `lore-draft.ts:94-95`). It joins by test only. Threads and
    happenings hold no term list.
- **`termLists` match stays `exact`** for `traits`, `drives` and
  `agenda` (`lib/actions/entities/register.ts:391-398`). No backfill and
  no migration.

### Exports

- The `lib/history` barrel (`lib/history/index.ts`) adds C3's
  additions: `DIFF_TABLES`, `chapterIdsOf` (the chapter ids an entry's
  prose names, beside `entryIdsOf`, for a host that keeps a row on the
  field-name summary while its chapters load), and the
  `RelationshipViewers` type.
  `DiffTable`, `refIdsOf`, `entryIdsOf`, `diffProse`, `ProseContext`,
  `ProseTarget` and `DiffCacheEntry` are exported already. 7b.5's
  humanizer lives in `lib/history` (C7) and imports `fieldPathLabel`
  directly.

### Canon and comments this PR edits

- [world.md → Change prose](../../../../ui/screens/world/world.md#change-prose),
  the structured-blob bullet: a partial old side takes its missing keys
  from the new value before it compares, as `lastSeenAt` and the column
  groups already do.
- [architecture.md → Walk algorithm](../../../../architecture.md#walk-algorithm),
  the write side's producer list: it gains `newTerms` beside
  `dedupeTerms` (the function every keyword add goes through), the
  wizard's finish, and the `.avts` import (through World's create path).
  The sentence before it, on how the renderer names refs, is ruling
  R1's and stays.
- Comments this slice makes wrong:
  - `prose-fields.ts:9` ("The tables World and Plot History list");
  - `diff-prose.ts:18`, `field-labels.ts:111` and `:132-135` (a
    relationship's labels always take the tab's side);
  - `diff-walk.ts:95-96` and `:180` (link rows only; a bump never
    listed);
  - `lib/keyword-terms.ts:21,26`, `lib/world/merge-terms.ts:9` and
    `lib/actions/world/resolve-collision.ts:65` (terms only trimmed);
  - `components/wizard/finish.test.ts:581` ("tags ride along verbatim").

## Scope: out

- The hub's twelve-table humanizer, its table-prefixed target names,
  its keys-only summary and its database-backed lookups, the chapter
  label's formatting and the world-time formatter among them, and the
  rule that a row naming an unloaded chapter keeps the field-name summary
  ([Slice 7b.5](./05-delta-log.md), C4).
- `useDiffOutcomes`' composite `branchId:id` keys, and every host-side
  change in `use-diff-outcomes.ts` ([Slice 7b.5](./05-delta-log.md)).
- `DeltaLogRow.branchLabel` and its accessible-label keys, and the
  delta log's UI ([Slice 7b.5](./05-delta-log.md)).
- R1's canon (a ref the working set doesn't hold reads `(deleted)` on
  World and Plot only; the hub resolves names from the database), already
  written ([C8](../milestone.md#c8--canon)).
- The unchanged columns a chapter update's undo payload keeps
  ([parked](../../../../parked.md#a-chapter-updates-undo-payload-keeps-unchanged-columns)):
  the prose renders nothing for them, but a row's target line would list
  them ([Slice 7b.5](./05-delta-log.md)).
- `pathsMatchingLabel` for a sideless relationship: it stays sided. The
  hub's field-path search matches a relationship's sideless labels
  through its own path arm, which calls the sideless `fieldPathLabel`
  ([Slice 7b.5](./05-delta-log.md), C4).
- A backfill of stored spellings, and registering `termLists` on
  `story_entries` (C3).
- The reader's undo confirm and the chapter review window: they read
  `fieldPathLabel`, `changedPaths` and `humanizeDelta`, never
  `diffProse`, and change in no way a user sees. Regression checks only
  (below).

## Acceptance criteria

The walk:

1. An update on each of the five new tables walks to an entry seeded
   from the live row, and from a head delete once the row is gone
   (`lib/history/diff-walk.test.ts`).
2. A translation removed by an entity's, a lore row's, a thread's and a
   happening's delete seeds from the copy that delete holds; a link row
   still seeds only from an entity or happening delete; `HOLDING_TABLES`
   is unchanged (`diff-walk.test.ts`; `git diff main -- lib/history/link-ends.ts`
   shows no change to the constant).
3. A table outside the twelve still rejects with `DiffWalkError`; the
   existing case that walks `chapters` (`diff-walk.test.ts:804`) moves to
   an unregistered table name. The `DIFF_TABLE_ROWS` test (`:810-832`)
   lists twelve tables.
4. A requested retrieval bump walks to an entry whose old count is 3
   and new count 4, and words `Retrieval count: 3 → 4`; the test that bumps between two listed awareness updates lists no
   bump (`diff-walk.test.ts:619`) and passes unedited; through the
   cache, a requested bump resolves to an entry, not `gone`
   (`lib/history/diff-cache.test.ts`).
5. A relationship walk records `pairIds` in canonical order and both
   ends' names in `names`, also when seeded from a held copy after one
   end's delete (`diff-walk.test.ts`); `refIdsOf` returns them
   (`lib/history/prose-fields.test.ts`).
6. Refs in `currentLocationId`, `sceneEntities`, `leadId` and
   `injectedHappenings` are collected, also when `old.metadata` is null,
   and a deleted one names from its delete payload
   (`prose-fields.test.ts`, `diff-walk.test.ts`).

The prose:

7. Every path of canon's kind table for the five tables has that kind;
   every updatable column of the five and every top-level key of
   `entryMetadataSchema` has a kind and a label other than its raw path
   (`prose-fields.test.ts`, `lib/history/field-labels.test.ts`). A
   metadata key added later without a kind fails this test.
8. **A table test per table.** For each of the twelve tables, an update
   written through the action layer, walked and worded, gives the
   expected text, written out in the test and not built from the label
   constants (`lib/history/diff-prose-walk.test.ts`).
9. `chapterRef`: `none → Chapter 3` from the lookup, `Unknown chapter`
   when it returns null. `worldTime`: formatted sides, `{{count}}s` when
   the lookup returns null, seconds on both sides when two values format
   alike, and nothing for equal seconds (`lib/history/diff-prose.test.ts`).
10. `structured`: `none → recorded`, `recorded → none`, `updated`; a
    count, a `cause` and a `kind` change; a partial old that restates
    the live blob renders nothing; a suggestions partial that lacks
    `items` reads `updated`, not a count from nothing; a readable
    sibling clause keeps its prose (`diff-prose.test.ts`).
11. A metadata column absent before expands into a clause for each
    key that holds a value, reads `Metadata: none → recorded` when no key renders, and
    `Metadata: recorded → none` when `new.metadata` is null
    (`diff-prose.test.ts`).
12. `metadata.retrievalQueries` is worded with an exact match, and
    `grep -n termLists lib/actions/story-entries/register.ts` prints
    nothing.
13. Sideless relationship: `Aria's view: "rival" → "ally"` from a live
    name, then from `entry.names`, then `Character A's view`;
    `fieldPathLabel(..., 'a')` and `'b'` are unchanged; with `side: null`
    and viewers `{ a: 'Aria', b: null }`, `kind` reads `Aria's view`
    and `inverseKind` reads `Character B's view`, and with null
    viewers both read the fallback; a call with no side is a type error
    and throws, replacing the null case at
    `field-labels.test.ts:114-121` (`field-labels.test.ts`,
    `diff-prose.test.ts`).
14. Identical sides: a whitespace-only and an NFD-only free-text edit
    render nothing; a respelled pair differing only in spacing or NFD
    form is dropped; an exact-list add and remove of one display key
    cancel (`diff-prose.test.ts`). In World's History, a row whose edit
    only changed normalization or spacing keeps its field-name summary
    and gains no prose clause: `diffProse` returns null for it, and the
    tab shows that row as `Modified Traits`
    (`components/history/history-tab.test.tsx`).
15. The cut on collision: a respelled pair whose heads match reads the
    window on both sides; an added and a removed agenda item that share
    their first 40 code points each read the window centred on their
    first difference, so the two quoted parts differ; a bucket of three
    pairs each item with its nearest partner, ties by list position
    (`diff-prose.test.ts`).
16. Namesakes: two live namesakes read `Iron Pact (#a1b2)` and
    `Iron Pact (#c3d4)`; two deleted ones take the deleted form; two
    unknown refs take a suffix; a live and a deleted namesake take none; ids whose
    first four tail characters match take six; one tail under two
    prefixes takes the full id. Each of `rowRef`, `refList`,
    `placement`, `collision` and `lastSeen` has a case
    (`diff-prose.test.ts`).
17. **No two sides read alike.** One test runs a fixed corpus of
    colliding inputs (spacing, NFD, long tails, namesakes, coarse world
    time) through `diffProse` and asserts no clause reads `X → X` and no
    part reads `added X` beside `removed X` (`diff-prose.test.ts`). The
    corpus holds long terms whose windows would still match, across
    `added` and `removed`: those show whole.
18. **C3's additions.** `chapterIdsOf` returns the chapter ids on both
    sides of a `story_entries.chapterId` change, each once, and nothing
    for an entry of any of the other eleven tables
    (`prose-fields.test.ts`). `DIFF_TABLES` and `chapterIdsOf` import
    from `@/lib/history` in `lib/history/public-api.test.ts` (new), as
    `diff-cache-eviction.test.ts` imports the barrel; `DIFF_TABLES`
    there lists the twelve tables, written out. The `pairIds` from
    `refIdsOf` and the fourth `fieldPathLabel` argument are criteria 5
    and 13.

`cleanTerm` and the producers:

19. `cleanTerm` collapses inner whitespace, trims and composes to NFC;
    `dedupeTerms` and `newTerms` return clean spellings and still dedupe
    by `normalizeTerm` (`lib/keyword-terms.test.ts`); `cleanList` returns
    clean spellings and drops blanks (`lib/world/draft-text.test.ts`,
    new).
20. A World entity save and a lore save store clean `traits`, `drives`,
    `agenda`, `tags` and `keywords`, and a draft differing from a legacy
    row only in spacing or NFD form writes no patch
    (`lib/world/entity-actions.test.ts`, `lib/world/lore-draft.test.ts`).
    In a merge (`lib/world/merge-terms.test.ts`,
    `lib/world/entity-merge.test.ts`):
    - deselecting a legacy-spelled tag drops it;
    - the unkept name added as a keyword, typed with a run of spaces and
      in NFD form, is stored NFC and single-spaced, and is still left out
      when a keyword matches it by `normalizeTerm`;
    - a merge whose canonical holds legacy-spelled tags and keywords and
      that adds and drops no term writes no `tags` or `keywords` column
      in its patch, while one that adds a term writes the whole list
      clean.
21. A classifier create, a close-agent list write and a keyword add
    store clean spellings (`lib/classifier/plan.test.ts`,
    `lib/pipeline/definitions/close-agent/fields.test.ts`,
    `lib/actions/delta/keyword-authors.test.ts`).
22. **The wizard's finish.** A story committed from the wizard with a
    character's trait and drive, a faction's agenda item, a cast row's
    tag and a lore row's tag each typed with a run of spaces and in NFD
    form stores each one NFC and single-spaced, and drops a blank one; a
    faction whose agenda items are all blank stores no `agenda` key
    (`components/wizard/finish.test.ts`).
23. **The `.avts` import.** An imported character's traits, drives,
    tags and keywords, a faction's agenda and a lore row's tags and
    keywords, each written in the payload with a run of spaces and in
    NFD form, are stored NFC and single-spaced
    (`lib/actions/avts/import-rows.test.ts`), with `import-rows.ts`
    unedited (`git diff main -- lib/actions/avts/import-rows.ts` prints
    nothing).
24. No migration is added: `git diff --stat main -- lib/db/migrations`
    prints nothing.

Hosts and regressions:

25. World's host passes null `chapterLabel` and `formatWorldTime`, and a
    relationship row on World still reads `Your view`
    (`components/history/history-tab.test.tsx`).
26. These pass with no edit to their assertions:
    `components/reader/undo-copy.test.ts`,
    `components/reader/use-reader-undo.test.tsx`,
    `lib/history/close-review-changes.test.ts`,
    `lib/history/close-review.test.ts`,
    `components/history/use-diff-outcomes.test.tsx`, and the plays in
    `components/chapters/review-window.stories.tsx`,
    `components/history/history-tab.stories.tsx` and
    `components/reader/undo-confirm.stories.tsx`. A prose test whose old
    expectation canon now words differently is named in the PR with the
    canon line that changed it.
27. **The wizard's finish changes only its term lists.** The diff of
    `components/wizard/finish.ts` touches the five term-list sites and
    the `cleanList` import, nothing else (review check). The cases
    already in `components/wizard/finish.test.ts` pass with no edit to
    their assertions; of their lines only the comment at `:581` changes.
28. After `pnpm build:web`,
    `pnpm test:e2e -- history-diff-prose world-lore-history chapter-review`
    passes.
29. Mutation checks, recorded in the PR (copy aside and restore with
    `cp`, never `git stash`): the walk listing every bump fails
    criterion 4's unedited test; dropping the display-key cancellation
    fails criteria 14 and 17; `newTerms` pushing `term.trim()` again
    fails criteria 19 and 23; `cleanList` trimming only again fails
    criteria 19 and 23; dropping `cleanList` from the wizard's traits,
    or testing the draft agenda's length, fails criterion 22;
    `addedNameKeyword` returning the trimmed name again, or the merge
    comparing its lists with the canonical's raw ones, fails criterion
    20; dropping the namesake suffix fails criterion 16; comparing a
    structured blob's raw partial fails criterion 10.

Docs and gates:

30. The canon and comment edits under Scope: in are in the PR (review
    check).
31. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` and `pnpm lint:docs` pass, and so do the vitest
    `unit` and `storybook` projects, each whole in CI. On a many-core
    machine a whole `storybook` run usually aborts
    ([parked](../../../../parked.md#the-storybook-project-aborts-on-many-core-machines)),
    so locally run `unit` whole and the story files in about six chunks.

32. If [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
    has landed
    ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)):
    `components/reader/undo-copy.test.ts`,
    `components/reader/use-reader-undo.test.tsx` and the plays in
    `components/reader/undo-confirm.stories.tsx` keep 7c.7's
    `summaryRegen` cases beside the rest, and criterion 26 holds for
    them too: they pass with no edit to their assertions. If
    [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
    has landed, criterion 7's test passes with no kind or label added
    for `stateReport.blockCutOff`: it is nested under `stateReport`,
    which is `structured`, and adds no top-level key.

## Tests

- **Unit (vitest, `--project unit`).** Most of the slice:
  - `lib/history/diff-walk.test.ts`, `diff-cache.test.ts`,
    `prose-fields.test.ts`, `field-labels.test.ts` and
    `diff-prose.test.ts` as above. The walk tests run on the test
    database, whose batch callback runs the desktop read path
    ([Walk algorithm](../../../../architecture.md#walk-algorithm)).
  - `lib/history/diff-prose-walk.test.ts` holds the table test per
    table: real writes through `applyDeltaAction` (or the domain's
    action), then `walkTarget`, then `diffProse` with fixed lookups. The
    five new tables write through their registered handlers,
    `updateStoryEntryMetadata` and `stampEntryChapter` for
    `story_entries`, then `updateChapter`, `updateTranslation`,
    `updateBranchEraFlip` and `updateEntryAsset`. A content edit goes
    through `updateStoryEntryContent`
    (`lib/actions/story-entries/operational.ts:43`), which splices its
    own delta beside a reversal set (`:165-205`) rather than dispatching
    a handler.
  - `lib/history/public-api.test.ts` (new) imports from the barrel.
  - The producer suites under `lib/keyword-terms`, `lib/world`,
    `lib/classifier`, the close agent, `lib/actions/delta` and
    `lib/actions/avts` as above; `lib/world/draft-text.test.ts` is new.
    `components/wizard/finish.test.ts` runs a commit against the test
    database, as its existing commit case does, and reads the rows back.
  - Expected strings are written out in each test, never built from the
    label or prose constants under test. Each new assertion is
    mutation-checked: a green run alone doesn't show it can fail.
- **Component.** `components/history/history-tab.test.tsx` for the
  host's lookups. No new story: the slice adds no component and changes
  no rendering beyond the prose string. The existing History, undo
  confirm and review window stories must keep passing in the
  `storybook` project (criterion 31).
- **E2E (desktop).** None new: the five tables have no screen until
  7b.5, and World's History behaviour is unit-covered. The three
  existing specs in criterion 28 are the regression run.
- **Device.** None: nothing here is native-specific. The walk's native
  read path is unchanged.

## Open questions

- **Long expanded rows.** A first metadata write expands into one clause
  per key, most of them `none → recorded`. The row's two-line clamp cuts
  them and the target line keeps the raw paths, as canon accepts. If
  the delta log finds such rows unreadable, that is a canon question
  for after 7b.5, not this slice.

## Implementation notes

### Developer decisions

- **The close agent's restatement check compares clean against clean.**
  The bullet "The close agent's restatement check holds" is true of its
  raw arm only: the other two compare a list `dedupeTerms` now cleans
  with a stored one that may hold a legacy spelling. `restatedList` reads
  the stored list through `cleanTerm` for those two, blanks dropped and
  repeats kept, so dropping a stored duplicate is still a change. A legacy list
  that holds two spellings of one term, resent cleaned with both, still
  reads as a change.
- **A changed term whose twin is unchanged is dropped too.** Canon
  cancelled changed items against each other one for one, so a legacy
  pair saved clean read `removed "former soldier"` while the trait was
  still there. An added item whose display key the old list shows, or a
  removed one whose display key the new list shows, is dropped.
- **No twin reaches storage.** `cleanList` drops repeats of one cleaned
  string, and `TagInput` commits `cleanTerm(text)` and refuses a match by
  `normalizeTerm`, for every host. `cleanList` stays exact: `Brave` and
  `brave` are two traits.
- **A model's keyword is measured as stored.** `modelTermFits` reads
  `cleanTerm(term).length`, so the classifier and the close agree.
- **Terms whose finished cuts still match show whole.** The cut on
  collision pairs each long term with its nearest partner, so two windows
  could match when their partners differed: replacing two long agenda
  items with two like them read `added "…river at dawn"` beside
  `removed "…river at dawn"`. After the cuts, every item of the clause
  (added, removed, either side of a respelled pair) that still matches
  another shows its whole term, until none match.
- **Three look-alikes found at planning went to triage, unfixed**
  ([triage.md](../../../triage.md)): two unresolved chapter or entry
  refs, a sideless relationship between namesakes, and `TagInput`'s
  duplicate chip keys.

### What differs from the brief

- **A structured blob's old side is the reversal's own decode**, not a
  second overlay: `undoneColumnOf`, one key at a time once both sides are
  objects, so the null sentinel and nested partials read as a reversal
  reads them. A key the schema lacks makes the decode throw. The walk
  decodes the same partial first and fails there, so its rows keep the
  field-name summary; `diffProse` reads such an entry as mistyped if a
  host hands it one.
- **`Metadata: none → recorded` shows when no expanded metadata path
  renders**, beside whatever the row's other columns read, at metadata's
  place in payload order.
- **The compiler holds criterion 7's updatable columns, not a test.** The
  new tables' kinds and labels are keyed off their writers' patch types
  (`ByPath` in `lib/history/field-labels.ts`), so a column a writer gains
  doesn't compile until it has both. `story_entries` lists its four
  columns by hand, since its three writers share no patch type. The
  metadata keys keep their test too.
- **`chapters` is walked from the live row only.** No chapter delete
  exists: removing a chapter reverses its close, which prunes the chain.
- **A relationship's held copy comes from an entity's delete only.** The
  brief gives all three link tables both holders, but no happening's
  delete takes a relationship with it.
- **`pairIds` is absent when the seed lacks either end as a non-empty
  string**, and the labels then read their fallback.
- **Removing one of two legacy twins in World writes nothing** until
  another term changes, since the save compares two lists the cleaning
  has made equal. It follows from `cleanList` dropping repeats, and
  wasn't a decision of its own.
- **`fieldPathLabel`'s fourth argument is required with `side: null`**,
  and takes null for the fallback labels: with it optional, a host that
  forgot the names would compile and read `Character A's view`.
- **One existing expectation in the walk's tests changed beyond the
  planned ones.** The test that the walk and History's query leave out
  the same awareness updates asked for a bump and expected it left out;
  it now asks for one older row and steps through the bump.
- **The tie rule of the cut on collision shows in no output.** Two tied
  partners give an item the same window, so no test can hold "ties by
  list position".
- **The merge's tag key fixes no live bug:** the dialog deselects chips
  that are already clean. It stays for a caller that passes a stored
  spelling. Timeline's chapter edit, which the brief doesn't list, already
  compared clean against clean.
- **Places the brief's lists miss.** `import-rows.ts` builds a
  faction's `agenda` at `:100`, outside the cited range, and
  `collision-resolve-diff.ts` held one more comment on trimmed terms.
  Two more source files change: the close agent's `fields.ts` and
  `TagInput`, whose commit logic moved to `tag-input-logic.ts`; and the
  story list's search compares normalized text, so it still finds a tag
  typed in decomposed form. More canon does too:
  [`collision-resolve.md`](../../../../ui/patterns/collision-resolve.md),
  [`forms.md`](../../../../ui/patterns/forms.md#taginput-pattern),
  [`retrieval.md`](../../../../memory/retrieval.md#keywords-schema) and
  [`chapter-timeline.md`](../../../../ui/screens/chapter-timeline/chapter-timeline.md).
- **More look-alikes went to triage** ([triage.md](../../../triage.md)):
  names that only look alike, a row named like a placeholder word, and a
  respaced field dropped beside another clause.
- **For Slice 7b.5:** the memory a cached `story_entries` entry takes is
  answered in
  [its Implementation notes](./05-delta-log.md#questions-other-slices-asked).
