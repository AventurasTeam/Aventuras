# Aventuras — data model

Living design doc for the v2 schema. The diagram below is the source of
truth as we iterate; once we commit, it'll be mirrored by the drizzle
`schema.ts` and this doc becomes the "why" alongside it.

---

## Diagram

```mermaid
erDiagram
    stories ||--o{ branches : "has"
    branches ||--o{ story_entries : "contains"
    branches ||--o{ entities : "owns snapshot of"
    branches ||--o{ lore : "owns snapshot of"
    branches ||--o{ threads : "tracks"
    branches ||--o{ happenings : "records"
    branches ||--o{ chapters : "segments into"
    branches ||--o{ branch_era_flips : "tracks era flips"
    branches ||--o{ translations : "owns snapshot of"
    branches ||--o{ embeddings : "owns snapshot of"
    branches ||--o{ probe_captures : "captures retrieval state for"
    branches ||--o{ deltas : "logs changes in"
    branches ||--o{ reversal_journals : "journals re-run reversals in"
    branches ||--o{ pipeline_runs : "marks runs on"
    story_entries ||--o{ deltas : "triggers"
    story_entries }o--|| chapters : "belongs to (once chaptered)"
    story_entries ||--o{ entry_assets : "attaches"
    assets ||--o{ entry_assets : "referenced by"
    happenings ||--o{ happening_involvements : "involves"
    happenings ||--o{ happening_awareness : "known by"
    entities ||--o{ happening_involvements : "participates in"
    entities ||--o{ happening_awareness : "aware of"
    branches ||--o{ character_relationships : "owns snapshot of"
    entities ||--o{ character_relationships : "linked in (a or b)"

    stories {
        text id PK
        text title
        text description
        json tags "string[]; search/filter only, not shown on cards"
        text cover_asset_id FK "optional; references assets"
        text accent_color "optional hex; falls back to mode-derived"
        text status "draft | active | archived (lifecycle; mutually exclusive)"
        integer favorite "0 | 1; orthogonal to status"
        integer last_opened_at "distinct from updated_at; drives last-opened sort"
        json definition "definitional content (what the story IS); see 'Story settings shape' decision"
        json settings "operational config (how it generates); see 'Story settings shape' decision"
        integer created_at
        integer updated_at
        text current_branch_id FK
    }

    branches {
        text id PK
        text story_id FK
        text parent_branch_id FK "null for a branch with no parent (a story's first, or one whose parent chain was deleted)"
        text fork_entry_id "entry the fork diverged from; the child holds it too, copied with its id"
        text name
        integer created_at
        json classifier_status "per-branch periodic-classifier status: lifecycle state, last-success-at, last-error, and processedThrough (highest entry position fully processed; pass range is (processedThrough, head]). Operational state — branches is not delta-logged, so reversal clamps processedThrough imperatively. See docs/memory/classifier.md → Persistence"
    }

    story_entries {
        text id PK
        text branch_id FK
        integer position "ordered within branch"
        text kind "user_action | ai_reply | system | opening"
        text content
        integer content_tokens "o200k count of stored content, for the chapter trigger and its progress; null on a system row or a row written before the column, read as 0"
        text chapter_id "null while in open region; set at chapter-create time. No FK: redo runs newest-first, so a stamp lands before its chapter row"
        json metadata "worldTime + sceneEntities + currentLocationId + generation provenance; see 'Entry metadata shape' decision below"
        integer created_at
    }

    entities {
        text id PK
        text branch_id FK "entity state is per-branch"
        text kind "character | location | item | faction"
        text name
        text description
        text status "staged | active | retired"
        text retired_reason "free-form; only meaningful when status=retired. Hard-finality only — e.g. 'killed by Kael', 'faction disbanded after coup', 'exiled to the southern wastes'. Off-screen-but-alive characters stay status=active with stale lastSeenAt; see docs/memory/edge-cases.md → Retirement"
        json keywords "string[]; aliases / epithets / relational references beyond the canonical name. User-authored, OR periodic-classifier-emitted at entity creation and appended on later passes, OR added by chapter close, which alone removes, and only keywords an AI added. Matched alongside name in the keyword pathway. See docs/memory/retrieval.md → Keywords schema"
        text injection_mode "always | auto | disabled; short-circuited by active+in-scene invariant"
        integer is_lead "0 | 1; 1 = the branch's lead, characters only, at most one per branch. See The lead"
        integer priority "0..100; orders keyword-inject overflow ONLY — unlike lore.priority it does not feed the ranker pin_signal, which stays 0 for entities. See docs/memory/retrieval.md → Keyword injection budget"
        integer name_collision_flag "0 | 1; 1 = possible duplicate of an exact or partial namesake, raised when the classifier or the per-turn writer creates the row, when a pass's rename meets a name another row holds, or by chapter close on a row it judges a duplicate; surfaces in World panel for review. See docs/memory/edge-cases.md → Name collision"
        text name_collision_partner_id "set iff flagged: the same-branch namesake the row's writer compared it against, the row a chapter close judged it a duplicate of, or the row a merge re-pointed it at, which World pairs it with; a flag whose pair no longer holds is dormant. See docs/memory/classifier.md → Disambiguation"
        text name_collision_reason "set iff flagged: alike | ambiguous | distinct | duplicate | in-scene | name-taken | no-signal | same-parent | unplaced, why the row's writer flagged it (duplicate: a chapter close judged the two one row, which holds while the partner exists, whatever the names; name-taken: a pass's rename met a name another row of the kind holds; unplaced: an unplaced place created while places elsewhere share its name)"
        json state "typed per kind"
        json tags
        integer embedding_stale "0 | 1; 1 = embedded fields (name/description) need (re-)embedding. Set on any embedded-field write whose content hash differs from the vector's source_hash (edit, create, or failed sync); cleared when the pre-retrieval sync stage embeds the row or content reverts to the embedded value. Still flagged at retrieval means the sync stage couldn't embed it (embedder unavailable), so it is excluded. See docs/memory/retrieval.md → Compute lifecycle"
        integer created_at
        integer updated_at
    }

    lore {
        text id PK
        text branch_id FK "lore forks with the branch"
        text title
        text body
        text category "free-form user label — e.g. magic-system / religion / cosmology"
        json tags
        json keywords "string[]; user-authored at create OR lore-mgmt-emitted at chapter close. Drives keyword retrieval pathway alongside embedding similarity. See docs/memory/retrieval.md → Hybrid retrieval per type"
        text injection_mode "always | auto | disabled"
        integer priority "0..100; higher = more weight in retrieval ranker. See docs/memory/retrieval.md → The ranker"
        integer embedding_stale "0 | 1; 1 = embedded fields (title/body) need (re-)embedding. Set on any embedded-field write whose content hash differs from the vector's source_hash (edit, create, or failed sync); cleared when the pre-retrieval sync stage embeds the row or content reverts to the embedded value. Still flagged at retrieval means the sync stage couldn't embed it (embedder unavailable), so it is excluded. See docs/memory/retrieval.md → Compute lifecycle"
        integer created_at
        integer updated_at
    }

    threads {
        text id PK
        text branch_id FK
        text title
        text description
        text category "free-form user label — e.g. quest / arc / prophecy"
        text icon "string key from preset icon catalog"
        text status "pending | active | resolved | failed"
        text injection_mode "always | auto | disabled"
        text triggered_at_entry_id "entry the thread was triggered at; FK-less ref into story_entries, branch-scoped (resolved via (branch_id, id))"
        text resolved_at_entry_id "entry the thread resolved at; FK-less ref into story_entries"
        integer embedding_stale "0 | 1; 1 = embedded fields (title/description) need (re-)embedding. Set on any embedded-field write whose content hash differs from the vector's source_hash (edit, create, or failed sync); cleared when the pre-retrieval sync stage embeds the row or content reverts to the embedded value. Still flagged at retrieval means the sync stage couldn't embed it (embedder unavailable), so it is excluded. See docs/memory/retrieval.md → Compute lifecycle"
        integer created_at
        integer updated_at
    }

    happenings {
        text id PK
        text branch_id FK
        text title
        text description
        text category "free-form — e.g. battle / encounter / discovery / scheduled"
        text icon "string key from preset icon catalog"
        text temporal "in-world time anchor for happenings WITHOUT a narrative position; free-form (e.g. '1872 AR', 'future', 'ongoing', 'next solstice')"
        text occurred_at_entry_id "narrative entry ref (FK-less into story_entries, branch-scoped); null = outside narrative (use temporal instead). When set, in-world time derives from the referenced entry's metadata.worldTime."
        integer common_knowledge "1 = everyone knows; skip awareness links"
        integer embedding_stale "0 | 1; 1 = embedded fields (title/description) need (re-)embedding. Set on any embedded-field write whose content hash differs from the vector's source_hash (edit, create, or failed sync); cleared when the pre-retrieval sync stage embeds the row or content reverts to the embedded value. Still flagged at retrieval means the sync stage couldn't embed it (embedder unavailable), so it is excluded. See docs/memory/retrieval.md → Compute lifecycle"
        integer created_at
        integer updated_at
    }
    %% CHECK (occurred_at_entry_id IS NULL OR temporal IS NULL) — mutual exclusivity enforced at the SQLite level

    happening_involvements {
        text id PK "hinv_${uuid}; surrogate single ID — needed as delta target (same reason as character_relationships)"
        text branch_id FK "composite PK with id; forks with branches"
        text happening_id "FK-less ref into happenings (see Branch model)"
        text entity_id "FK-less ref; character | location | item | faction"
        text role "optional free-form — actor / target / site / etc."
    }

    happening_awareness {
        text id PK "haw_${uuid}; surrogate single ID — needed as delta target (same reason as character_relationships)"
        text branch_id FK "composite PK with id; forks with branches"
        text happening_id "FK-less ref into happenings (see Branch model)"
        text character_id "FK-less ref; entity where kind=character"
        text learned_at_entry_id "entry where this character learned it; FK-less ref into story_entries"
        real decay_resistance "0..1; scales recency decay (1=no decay, 0=normal). Set by classifier severity at extraction; tunable by the user in the Plot panel and by lore-mgmt at chapter close. See docs/memory/retrieval.md → Pinning"
        integer retrieval_count "incremented by ranker on injection (post budget-fill); per-chapter counter, reset at chapter close after lore-mgmt phase 3d. Delta-logged so rollback reverses retrieval-driven counts. See docs/memory/chapter-close.md → 3d awareness pin tuning"
        text source "free-form LLM-authored descriptor — e.g. 'overheard in tavern' / 'told by Jorin' / 'witnessed firsthand'; used verbatim in prompts"
    }
    %% UNIQUE(branch_id, character_id, happening_id) — upsert semantics in classifier and user-edit paths; duplicates can't accumulate at the DB level

    character_relationships {
        text id PK "rel_${uuid}; needed as delta + translation target"
        text branch_id FK "composite PK with id; relationships fork with branches"
        text a_id "FK-less ref; entity where kind=character; canonical-ordered (a_id < b_id)"
        text b_id "FK-less ref; entity where kind=character"
        text kind "a's view of b — free-form LLM/user-authored; nullable until that POV is observed"
        text inverse_kind "b's view of a — free-form; nullable until that POV is observed"
        integer created_at
        integer updated_at
    }
    %% CHECK (a_id < b_id) — canonical ordering invariant, enforced at write time + as DB backstop
    %% CHECK (kind IS NOT NULL OR inverse_kind IS NOT NULL) — at least one POV must be known; UI delete removes the row (deleteCharacterRelationship), a write leaving both POVs null deletes the row only on the single-POV path, as does a reversal (generation-pipeline.md → Reverse-replay)
    %% UNIQUE(branch_id, a_id, b_id) — one row per pair per branch; gives clean UPSERT semantics in classifier and user-edit paths

    chapters {
        text id PK
        text branch_id FK
        integer sequence_number "1, 2, 3... within branch"
        text title "LLM-suggested at create, user-editable"
        text summary "LLM-generated at create"
        text theme "short thematic tag"
        json keywords "for retrieval / injection"
        text start_entry_id "FK-less ref into story_entries, branch-scoped"
        text end_entry_id "FK-less ref into story_entries; always set — only closed chapters exist as rows"
        integer token_count "sum of content_tokens over the chapter's non-system entries at close; a snapshot, so a later edit in the chapter leaves it alone"
        integer closed_at
        json close_report "what the close's deltas don't hold: its action_id, each tool call's task, rows, why, turns and result, each landed write's new value, the writes that didn't land and any task that stopped early, and for a re-run the first log_position of its own writes, which bounds its review; null on a chapter no close wrote. Kept out of the working-set store. See docs/memory/chapter-close.md → Review"
        integer embedding_stale "0 | 1; 1 = embedded fields (summary/theme) need (re-)embedding. Set on any embedded-field write whose content hash differs from the vector's source_hash (edit, create, or failed sync); cleared when the pre-retrieval sync stage embeds the row or content reverts to the embedded value. Still flagged at retrieval means the sync stage couldn't embed it (embedder unavailable), so it is excluded. See docs/memory/retrieval.md → Compute lifecycle"
        integer created_at
        integer updated_at
    }

    branch_era_flips {
        text id PK
        text branch_id FK "composite PK with id; per-branch narrative state"
        integer at_worldtime "physical seconds since story start; the moment the era flips. at_worldtime ≥ 0; flip at 0 overrides the calendar's defaultStartName"
        text era_name "user-chosen / preset name for the new era; free-form text"
        integer created_at
    }

    assets {
        text id PK "UUID"
        text kind "image | audio | file"
        text mime_type
        text file_path "relative to app data dir — binary lives on disk, not in SQLite"
        integer size_bytes
        text content_hash "sha256 for dedup"
        integer created_at
        integer pending_delete_at "unix seconds; NULL = active, non-NULL = in trash, sweeper unlinks past retention window. See Assets (images & future media) → Cleanup on delete — trash-can pattern"
    }

    entry_assets {
        text id PK "ast_${uuid}; surrogate single ID — delta target handle"
        text branch_id FK "composite PK with id; entry_assets fork with branches (rows copied; assets shared by reference)"
        text entry_id FK
        text asset_id FK
        text role "generated_image | background | reference | etc."
        integer position "ordering within entry"
    }

    translations {
        text id PK
        text branch_id FK "composite PK with id; translations fork with branches"
        text target_kind "entity | lore | thread | happening | story_entry | character_relationship | chapter"
        text target_id "id in the target table; polymorphic FK (no DB constraint)"
        text field "which field of the target row is translated (name, description, body, title, content, kind, inverse_kind, etc.); supports dotted paths into state JSON"
        text language "ISO 639-1 code (en, es, ja, ...)"
        text translated_text
        integer created_at
        integer updated_at
    }

    embeddings {
        text id PK
        text branch_id FK "composite PK with id; embeddings fork with branches"
        text target_kind "entity | lore | happening | thread | chapter"
        text target_id "id in the target table; polymorphic FK (no DB constraint)"
        text field "embedded field name (description, body, composite, etc.)"
        text model_id "canonical embedding model id; the model that produced this row's vector. Within a single branch all rows share one model (vector-space invariant for retrieval); across the database different stories' rows may be under different models. See docs/memory/retrieval.md → Storage"
        integer dim "vector dimension"
        blob vector "packed float32/float16 vector"
        text source_hash "xxhash of source field at embed time. Two roles per docs/memory/retrieval.md → Compute lifecycle: reference for the per-row embedding_stale flip (a write compares the row's current hash against this), and the retrieval tripwire (a candidate whose content hash mismatches this, after the sync stage has run, signals a write that bypassed the flag, i.e. a bug)."
        integer updated_at
    }
    %% UNIQUE(branch_id, target_kind, target_id, field, model_id)
    %% Not delta-logged — embeddings are deterministic from source content. See docs/memory/retrieval.md → Storage
    %% Physical storage: per-(type, dim) sqlite-vec `vec0` virtual tables (entities_vec_384, lore_vec_768, ...) — vec0 vector columns are fixed-dim, so each dim gets its own table family. The primary key is a synthetic `pk` (`<branch_id>:<id>:<model_id>` composite) since vec0 enforces primary keys globally across partitions, not scoped by partition key, and swap staging inserts a NEW-model row next to the OLD-model row for the same source row, so identity must carry the model too; deletes always go by the real columns, never by pk string. branch_id is a partition key, model_id and id are metadata columns, source_hash an auxiliary column; dim is encoded in the table name, not stored per row. The polymorphic shape above is the logical view. See docs/memory/retrieval.md → Storage

    probe_captures {
        text id PK
        text branch_id FK "composite PK with id; branch-scoped, but NOT copied on fork or duplicate (like pipeline_runs; see the Branch-copy manifest)"
        text target_entry_id "the user action whose retrieval pass this capture diagnoses; FK-less ref into story_entries, branch-scoped. Gone with its turn when the turn failed or was rolled back"
        text action_id "the run's; equals the action_id on its reply's create delta, which is how a reply finds its capture across regenerates and forks"
        integer captured_at
        text capture_mode "light | deep; light stores per-row sims + score components, deep adds candidate vectors. See docs/memory/probe.md → Capture model"
        text embedding_model_id "nullable; model active at capture (null on a resolve-stage failure when unset); bound to deep-mode vectors for vector-space validity. Light captures are model-agnostic post-capture (sims are pre-computed cosines)."
        text failure_reason "nullable CaptureFailureReason (init | call | unexpected, decoupled from EmbedderErrorKind); set when retrieval failed in the embedder family or on a non-embedder fault (capture-then-rethrow). An empty pool is a success, not a failure. Mirrored inside payload beside failure_stage and failure_detail so replay can refuse without the row. Banner-rendered in inspect UI; simulate disabled."
        text summary "JSON built from the payload at write: format version, entry and chapter numbers, the action's first words, seated counts, tokens, budget skips, failure stage and detail. What the capture list reads instead of unpacking payloads. See docs/memory/probe.md → Capture format"
        blob payload "gzipped JSON of full capture record per docs/memory/probe.md → Capture format (queries + per-type pool + funnel summary + structural floor + prompt-buffer cost + stale counts + params snapshot + failure_reason/failure_stage/failure_detail). Last column, so reading the others never walks it; its stored length is the size the UI shows"
    }
    %% Not delta-logged — captures are diagnostic, not story state. Rollback must NOT unwind probe data. See docs/memory/probe.md → Capture format
    %% Forking does NOT copy captures to the new branch — they're meaningful only against the candidate pool that existed when written; new branch starts empty. See docs/memory/probe.md → Capture model
    %% FIFO eviction at 100 captures per story (across all branches). New write past cap drops oldest in same transaction. Per-capture delete + "clear all" remain available as user actions. See docs/memory/probe.md → Eviction

    deltas {
        text id PK
        text branch_id FK "composite PK with id; forks with branches"
        text entry_id FK "survival anchor: reverse this delta iff this entry is reversed. The entry the delta is about, whoever wrote it. Foreground turn: its entry's create → that entry, the fold's state writes → null (they sit in the turn's own suffix, so either anchor reverses them); periodic_classifier fact → its provenance entry; translation → its target's content-defining-delta anchor; chapter close → the chapter's end entry; user edit → the entry it edits, or null when it edits no entry; null (entity / lore / thread / happening edits) → reverse positionally by own commit position. See Entry mutability & rollback → Survival anchor"
        text action_id "groups deltas into one user-visible action (used for CTRL-Z batching)"
        integer log_position "append-only ordering within branch"
        text source "ai_classifier | piggyback_tagged_block | per_turn_classifier | periodic_classifier | user_edit | lore_agent | chapter_close"
        text target_table "story_entries | entities | lore | threads | happenings | happening_involvements | happening_awareness | character_relationships | chapters | entry_assets | translations | branch_era_flips"
        text target_id "id in target_table"
        text op "create | update | delete"
        json undo_payload "op=create: null, or only payload metadata keys; op=update: nested-partial diff of changed paths with their PRE-change values per Entry mutability & rollback; op=delete: full row to re-insert"
        integer encoding_version "writer-stamped encoding-contract version; defaults to 1 at v1. Reserved for future apply-time dispatch when delta-logged column shapes or encoding rules change. See Entry mutability & rollback"
        integer created_at
    }
    %% INDEX deltas_chain_idx (branch_id, target_id, log_position) — chain-walk index for the diff cache walk and future rollback / CTRL-Z chain reads. See architecture.md → Delta history diff resolution. target_table excluded: the kind-prefixed UUID invariant makes target_id unique across tables within a branch, so target_table stays in the query as a defensive post-filter rather than an index discriminator.
    %% UNIQUE INDEX deltas_log_position_uniq (branch_id, log_position) — backstop. The action-layer's MAX+1 assignment is the primary mechanism (see "log_position assignment" below); this index catches buggy writers at insert time. Can't double-up deltas_chain_idx because target_id sits between branch_id and log_position.

    reversal_journals {
        text action_id PK "the close re-run's action_id, whose group this journal belongs to"
        text branch_id FK "composite PK with action_id"
        json journal "the chapter's id and number, the floor (the highest log_position the reversal leaves), the before-images of every row and delta row the re-run's reversal touched (whole row, or absent), and every earlier journal row it dropped. Written in the reversal's transaction, written back when the re-run's group reverses, if still exact. See generation-pipeline.md → Reverse-replay"
        integer created_at
    }
    %% Not delta-logged: the undo half of one delta group. Goes with the group: a sweep that removes any of the group's deltas outside chapters and story_entries, removes or rewrites a delta at or below its floor other than the chapter row's or a stamp, or removes the group's last delta drops it; a later re-run's journal holds it as a before-image. Copies on fork per the Branch-copy manifest (Branch model).

    pipeline_runs {
        text run_id PK
        text kind "the pipeline's kind"
        text action_id "the run's delta group"
        text story_id "nullable: a run with no story"
        text branch_id FK "nullable only on rows older than the column; the backfill filled the unfinished ones it could"
        integer started_at
        integer finished_at "null while the run is unfinished: the crash-recovery marker"
        text outcome "completed | aborted | failed | recovered"
        text rerun_chapter_id "set in a re-run's reversal transaction"
    }
    %% Run bookkeeping, not story state: not delta-logged, not copied on fork or duplicate. See generation-pipeline.md → Crash recovery via pipeline_runs marker table

    wizard_sessions {
        text id PK "the draft story's id"
        text story_id "nullable"
        json state "the wizard's working state, resumed on reopen"
        integer updated_at
    }
    %% An unfinished wizard's state: not delta-logged, not exported, removed with its story.

    vault_calendars {
        text id PK "UUID; user-authored calendars only — built-ins live in code/repo JSON loaded at boot"
        text name "display name; for clones, original-preset-name copied verbatim. Type indicator (built-in/custom) is a UI chip, not encoded in the name"
        json definition "CalendarSystem shape per calendar-systems/spec.md — tiers, eras, displayFormat, baseUnitName, secondsPerBaseUnit, exampleStartValue, etc."
        integer favorite "0/1; user-toggled per row; surfaced as a star in Vault and as the curated list in pickers"
        integer created_at
        integer updated_at
    }

    app_settings {
        text id PK "constant 'singleton' — global, single-row config table"
        json providers "Array<ProviderInstance>; user-managed multi-instance, includes API keys"
        json profiles "Array<ModelProfile>; narrative + agent profiles for LLM call params"
        json assignments "Record<agentId, profileId>; which profile each agent uses by default"
        text default_provider_id "FK into providers[].id; seeds Narrative + 'Reset to defaults'"
        text embedding_model_id "canonical embedding model id; filename-derived for local downloads (includes quant suffix), provider id for provider mode, user-supplied label for power-user file imports. Any textual change fires the re-index dialog unconditionally. See docs/memory/retrieval.md → Embedding infrastructure"
        text embedding_provider_id "FK into providers[].id when default_story_settings.embeddingBackend defaults to 'provider'; null when defaults to 'local'. Users may run a different provider for embeddings than for narrative LLM calls. Distinct from default_provider_id (narrative) — embedders have no LLM-profile parameter shape (no temperature, max output, reasoning, structured-output) so they don't route through the Profiles tab."
        json default_story_settings "see 'Story settings shape' — copy-at-creation source for new stories"
        text default_calendar_id "id into the merged calendar registry (built-ins from code + vault_calendars rows); nullable — null means follow built-in default ('earth-gregorian'); seeds new stories' calendarSystemId"
        json default_suggestion_categories "{ adventure: SuggestionCategory[], creative: SuggestionCategory[] } — per-mode copy-at-creation source for new stories' suggestionCategories"
        json appearance "{ themeId, readerFontScale, showJumpToBottom, accentOverride?, density, readerRailCollapsed } — density: 'default'|'compact'|'regular'|'comfortable' (sentinel 'default' resolves per tier; see ui/foundations/spacing.md#density-toggle). readerRailCollapsed: the reader Browse rail's manual collapse preference, default false (first launch open); viewport-forced collapse never writes it (see ui/screens/reader-composer/reader-composer.md#state-model--manual--viewport-decoupled)"
        text ui_language "ISO 639-1; defaults to OS locale on first launch"
        integer onboarding_completed_at "set by the onboarding wizard's exit (Finish, Skip, the Step 2 footer link or Step 4's advanced-setup link), never by closing the app mid-wizard; a full settings reset clears it; null = wizard renders as root on next boot"
        integer close_lore_create_cap "app-wide hard cap on create_lore calls per chapter close (0..20, default 3; 0 disables automatic lore creation while keeping update_lore); snapshotted at close start"
        json diagnostics "debug toggles. Includes enabled boolean (master gate for the diagnostics layer — memory probe captures, the in-memory diagnostics store, console mirroring; off by default) and debug_level_enabled boolean (secondary gate for debug-level log emissions; off by default; meaningful only when enabled is on). Per-story memory probe activation in stories.settings.probe_mode_active is no-op while the effective gate, isDiagnosticsEnabled() (enabled, or forced on in a development build), is off. See docs/observability.md → Gating model"
        integer created_at
        integer updated_at "stamped by every settings write"
    }
```

---

## Decisions

_Each subsection captures a design choice and why we made it. Fill in as we go._

### ID shape — kind-prefixed UUIDs throughout

Every database identifier is stored as **`{kind-prefix}_{uuid}`** —
the prefix is part of the ID string, not just a column-level
convention. Stripe-style. Applies universally across the data
model:

#### LLM-facing kinds (substituted to short placeholders at prompt build)

| Kind             | ID prefix |
| ---------------- | --------- |
| Character entity | `char_`   |
| Location entity  | `loc_`    |
| Item entity      | `item_`   |
| Faction entity   | `fact_`   |
| Lore             | `lore_`   |
| Thread           | `thr_`    |
| Happening        | `hap_`    |
| Chapter          | `chap_`   |

`entities` is one table with `kind` as discriminator; the ID
prefix matches the kind. The prefix is redundant with the column
in storage but load-bearing for the placeholder substitution layer
(see below), so the prefix authoritatively encodes kind.

#### Non-LLM-facing kinds (never substituted)

| Concept                        | ID prefix |
| ------------------------------ | --------- |
| Story                          | `story_`  |
| Branch                         | `br_`     |
| Story entry                    | `entry_`  |
| Action (delta grouping)        | `act_`    |
| Pipeline run                   | `run_`    |
| Profile                        | `prof_`   |
| Provider                       | `prov_`   |
| Pack                           | `pack_`   |
| Calendar definition            | `cal_`    |
| Entry asset                    | `ast_`    |
| Translation (singular PK case) | `tr_`     |
| Character relationship         | `rel_`    |
| Happening involvement          | `hinv_`   |
| Happening awareness            | `haw_`    |

A chapter close shows its model `entry_` and `haw_` rows under `t` and
`aw` handles, which it registers on its run's map itself; the walker
still never substitutes them
([`generation-pipeline.md → IdBiMap`](./generation-pipeline.md#idbimap)).

External IDs (provider responses from OpenAI / Anthropic / etc.)
keep their native format unchanged — only IDs that originate inside
the app are prefixed. Every row that is a **delta target or
translation target carries a surrogate single ID** so the delta log
and `translations` table can address it by one value — this is why
`character_relationships`, `happening_involvements`,
`happening_awareness`, and `entry_assets` each have one
(`rel_` / `hinv_` / `haw_` / `ast_`) despite a composite _natural_
key, which is retained as a `UNIQUE` backstop. What stays
tuple-addressed (no single prefixed ID) is pure lookups that are
neither delta nor translation targets — the `translations`
`(target_kind, target_id, field, language)` lookup and the
`embeddings` UNIQUE tuple.

#### Generation

```ts
const generateCharacterId = (): CharacterId => `char_${crypto.randomUUID()}` as CharacterId

// ... one helper per kind. Branded template-literal types:
type CharacterId = `char_${string}`
type LocationId = `loc_${string}`
type LoreId = `lore_${string}`
// ... etc.
```

The brand is compile-time only; at runtime the value is a plain
string with the prefix.

#### Why prefix universally

- **Grep-friendliness everywhere.** Any ID in a SQL query, log
  line, or error message reveals its kind without lookup.
- **Generic placeholder substitution.** The substitution walker
  recognizes LLM-facing IDs by their prefix-pattern alone — no
  per-context-kind code, no Zod schema introspection, no
  hand-maintained UUID-field registry. Storage uniformity makes the
  pattern-based walker bulletproof.
- **Stripe precedent.** Well-trodden convention; easy to onboard
  contributors familiar with it.

#### Why prefix-tagged UUIDs over sequential prefix IDs

Earlier consideration: store IDs as `char_3`, `loc_5` (sequential
counter, no UUID) so the LLM can copy them reliably. Rejected
because: per-story counter coordination, branch-counter
interaction, Vault-import renumbering with FK rewriting, and
never-reuse-after-delete tracking all become real concerns. The
prefix-tagged UUID model decouples LLM-side handling from storage
— see [Placeholder substitution](#placeholder-substitution-llm-facing-handles)
below.

#### Placeholder substitution (LLM-facing handles)

The LLM never sees prefix-tagged UUIDs in prompts. A substitution
layer in the generation pipeline (per
[`generation-pipeline.md → Run-scoped state`](./generation-pipeline.md#run-scoped-state--intermediates-and-per-kind-contexts))
walks the assembled context before each LLM call, swapping
UUIDs for short placeholders (`c1`, `c2`, `l1`, …) drawn from a
per-kind counter scoped to the current LLM call. A chapter close is
the exception: one map serves its whole run, so a row keeps its handle
across the close's steps, tasks and parts
([`generation-pipeline.md → IdBiMap`](./generation-pipeline.md#idbimap)).
The map is discarded at run end.

Vault import implications:

- Importing a character template into story X: allocate a fresh
  `char_<uuid>` for the import, or keep the original — both are
  fine (UUID collision is astronomically improbable). Lean fresh
  allocation so identity is always local to a story.
- No FK rewriting elsewhere — nothing carries cross-story
  references; everything is one story scope.

### Checkpoint model

**Decided:** no first-class "checkpoint" concept. The old app used checkpoints
as plumbing to enable rollback and branching; in v2 those operations work at
AI-reply granularity directly, so checkpoints-as-user-feature disappear.
Optional user-named bookmarks (game-save style) may return later as a UI
affordance, fully decoupled from the rollback/branch machinery.

### Branch model

**Decided:** any `story_entry` is a valid branch point — symmetric with
rollback. **No chapter-boundary restrictions on either** (we explicitly
considered bounding rollback/branching by the latest closed chapter, and
rejected it: that would re-introduce checkpoint-style gatekeeping we went
out of our way to drop).

Branching is a **hard fork** — the new branch is fully standalone,
including its change history. Semantically, forking `parent` from a
non-system entry `N` produces the exact state, delta log, and journal
set of **snapshotting `parent` (minus `probe_captures`, `pipeline_runs`
and any `kind='system'` tail entry) and rolling back to `N`**, leaving `parent`
and its in-memory redo stack untouched; the new branch starts with an
empty one. Nor does it take `parent`'s other in-memory records,
`generationStore`'s `deferred` work and `pendingClose` pick
([`generation-pipeline.md → Multi-run txState`](./generation-pipeline.md#multi-run-txstate)):
its cadence re-derives from its own `processedThrough`, and a manual
close picked on `parent` stays `parent`'s.

**Pre-conditions (refused before any write):** the generation gate is
open
([`branch-navigator.md → During generation`](./ui/screens/reader-composer/branch-navigator/branch-navigator.md#during-generation--switch--delete--create-blocked)),
read with no branch
([`generation-pipeline.md → Gate derivation as a selector`](./generation-pipeline.md#gate-derivation-as-a-selector)):
no hard-gate run on any story, no pending turn and no reversal in
progress. `parent`'s own hold in `heldBranches` doesn't refuse: step 1
judges a held branch by its run row, so a fork from before the run's
writes goes ahead. No embedder swap is pending on the story, and `N`
exists on `parent` with `N.kind !== 'system'`. Any other kind is a
fork point, a `user_action` included; the UI exposes fork on `opening`
and `ai_reply`. An unfinished run refuses once the plan exists
(step 1). Fork runs under `parent`'s exclusive branch write lock, held
from before its first plan read until its commit. It checks the gate
before taking the lock and reads its other refusals once the lock is
granted.

**Single-transaction execution (plan-on-parent, execute-on-child).**
Let `B` be the earliest non-system entry on `parent` with
`position > position(N)` and `L` its create-delta `log_position` (or no
`B` when `N` is the narrative tail).

1. **Plan (read-only on frozen `parent`).** If `B` exists, run
   rollback's shared sweep and reversal planner (`resolveSweep` →
   `buildReverseAndPrunePlan`, given a `PlanTarget` whose
   `writeBranchId` is `newBranchId`) over the single
   source-blind
   [survival-anchor predicate](#survival-anchor)
   `log_position >= L AND (entry_id IS NULL OR position(entry_id) >= position(B))`
   plus the reversal closure
   ([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
   Any post-`L` delta anchored on a kept entry `≤ N` — `user_edit`
   (prose or metadata), `periodic_classifier`, `chapter_close`, or
   `translation` — survives with its delta unless the closure pulls it
   in. Every read the plan makes stays on `parent`, and every op it
   emits names `newBranchId`, the ones step 2 omits included, so no op
   of a fork's plan can write `parent`; a rollback names no target and
   reads and writes one branch. A `ReversalIntegrityError` aborts
   before any SQL runs. When `B` does not exist, the plan is empty.

   **An unfinished run refuses the fork.** `pipeline_runs` doesn't
   copy, so a run's writes carried into the child would have no marker
   there to recover them. For each row on `parent` with `finished_at`
   NULL — an orphan boot couldn't reverse, or a run whose abort couldn't
   take itself back — the fork refuses, before any SQL runs, when:
   - a delta survives into the copy under the run's `action_id` (every
     one does when `B` does not exist). A create the plan re-owns isn't
     one: it changes hands on the child as recovery would leave it on
     `parent`;
   - the run's journal survives (the four-case table below); or
   - the run is a close's re-run whose reversal committed
     (`rerun_chapter_id` set) and the plan keeps its chapter, which would
     leave the chapter with its earlier close half undone and nothing to
     restore it.

   A fork from an entry before the orphan's earliest anchor prunes all
   of it: before the user's action for a turn, the window's first entry
   for a pass, the chapter's end entry for a close or its re-run, the
   refreshed entry for a suggestion refresh. An orphan anchored on the
   opening (a branch's first pass, a refresh of the opening's chips)
   leaves no such entry, since every fork keeps the opening. A held
   branch takes the same test: its re-run's marker is open.

2. **Copy + rewind in one atomic transaction.** Inside one
   `runInTransaction` batch:
   - Insert the `branches` row (`parent_branch_id = parent`,
     `fork_entry_id = N`, idle `classifier_status` with clamped
     `processedThrough` below).
   - When the caller makes the new branch current, point
     `stories.current_branch_id` at `newBranchId`, so the branch and
     the pointer commit together.
   - Copy domain tables per the manifest below (excluding
     `kind='system'` entries, `probe_captures` and `pipeline_runs`).
   - Copy only **surviving** `deltas` (all rows when `B` does not exist;
     otherwise excluding the plan's full prune set
     `(set.rows \ reowned) ∪ prunedHolders ∪ strandedWrites`, so
     re-owned machine creates copy and receive their update) and only
     **surviving** `reversal_journals`.
   - Run the plan's row mutations, `refClears`, surviving-delta
     prior-value rewrites, held-delete payload patches, and kept-create
     re-owns on `newBranchId` (omitting `DELETE FROM deltas`,
     `DELETE FROM reversal_journals`, and `vecSweepIdsOps`).
   - Copy `*_vec` **last**, synthesizing
     `pk = <newBranchId>:<id>:<model_id>` and filtering to rows still
     present in `newBranchId`'s source tables — removed rows' vectors
     are never written or scanned, and rows whose embedded fields
     changed already carry `embedding_stale = 1` from the rewind step.

   The lock holds off every delta-logged write and every reversal, but
   not an embedder swap's staging or relabel, which list the story's
   branches without it. So the fork reads the pending swap again just
   before it posts the batch, with no await between that read and the
   post, and refuses if a swap was admitted since its first read. A
   swap admitted after the post reads the story's branches once the
   batch has committed, the new branch among them. No reversal barrier
   is raised.

**`reversal_journals` across fork.** Sharing rollback's sweep planner
gives journals four exact cases:

| Fork case (`B` = first non-system entry `> N`, `L = create_lp(B)`)                                                        | Re-run group (`anchor = E`, journal `floor`)  | Journal on fork                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1. `N` is narrative tail (no `B`)                                                                                         | Spared                                        | **Copied**                                                                                       |
| 2. Chapter ends after `N` (`position(E) > position(N)`)                                                                   | Swept                                         | **Dropped**                                                                                      |
| 3. Chapter ends `≤ N`, re-run committed before `B` (`floor < L`)                                                          | Spared; sweep starts above the floor          | **Copied** (any foreign spared delta above the floor is caught by the standard write-back check) |
| 4. Chapter ends `≤ N`, re-run committed after `B` (`L ≤ floor`, e.g. manual close + re-run while open-region turns stood) | Spared; sweep runs from at or below the floor | **Dropped** (rewinding `B..head` changed state under what the journal snapshotted)               |

The floor is the highest `log_position` the re-run's reversal left on
the branch; under the gate its own writes start at the floor plus one,
so `floor < L` holds exactly when the re-run committed before `B`. The
cases are the common shapes of the drop rule every sweep shares
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)),
which decides. A case-3 fork drops the journal too when its plan
removes one of the re-run's own deltas outside `chapters` and
`story_entries`, removes or rewrites a delta at or below the floor
other than the chapter row's and a close's stamps (one the closure
reaches, a held delete's payload, a survivor's prior value), or
removes the group's last delta.

**Branch-copy manifest.** Every branch-scoped table behaves the same
way at fork unless flagged otherwise. The Duplicate column is a
[story duplicate](#story-duplicate), which copies a branch into a new
story as it stands, with no rewind; the Notes describe the fork:

| Table                     | Fork                    | Duplicate          | Notes                                                                                                                                                                                                                                                                                                                        |
| ------------------------- | ----------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `story_entries`           | Copy non-system, rewind | Copy all rows      | Copy `kind != 'system'` rows (a parent's tail system error card never copies); the rewind removes `B..head`.                                                                                                                                                                                                                 |
| `entities`                | Copy current rows       | Copy current rows  | Per-branch state after rewind reflects state at entry N.                                                                                                                                                                                                                                                                     |
| `lore`                    | Copy current rows       | Copy current rows  | —                                                                                                                                                                                                                                                                                                                            |
| `threads`                 | Copy current rows       | Copy current rows  | —                                                                                                                                                                                                                                                                                                                            |
| `happenings`              | Copy current rows       | Copy current rows  | —                                                                                                                                                                                                                                                                                                                            |
| `happening_involvements`  | Copy current rows       | Copy current rows  | —                                                                                                                                                                                                                                                                                                                            |
| `happening_awareness`     | Copy current rows       | Copy current rows  | —                                                                                                                                                                                                                                                                                                                            |
| `character_relationships` | Copy current rows       | Copy current rows  | Branch-scoped per the schema.                                                                                                                                                                                                                                                                                                |
| `chapters`                | Copy current rows       | Copy current rows  | —                                                                                                                                                                                                                                                                                                                            |
| `branch_era_flips`        | Copy current rows       | Copy current rows  | —                                                                                                                                                                                                                                                                                                                            |
| `translations`            | Copy current rows       | Copy current rows  | Composite PK includes `branch_id`; translations fork with branches.                                                                                                                                                                                                                                                          |
| `entry_assets`            | Copy current, rewind    | Copy current rows  | Rewind removes rows for `B..head`; surviving rows point at the same `assets[id]` on disk (share-by-reference).                                                                                                                                                                                                               |
| `assets`                  | Share by reference      | Share by reference | Hard-fork for narrative data; shared-by-reference for binary media. See [Cleanup on delete — trash-can pattern](#assets-images--future-media).                                                                                                                                                                               |
| `*_vec` (embeddings)      | Copy post-rewind        | Copy all rows      | Copied last inside the same transaction with synthesized `pk = <newBranchId>:<id>:<model_id>`, filtered to surviving rows on the new branch so removed rows' vectors are never written or scanned. Storage-optimization followup parked.                                                                                     |
| `probe_captures`          | **Not copied**          | **Not copied**     | Skipped by both copies, like `pipeline_runs`. A capture is meaningful only against the candidate pool that existed when it was written, and a fork immediately diverges that pool; the new branch starts empty. See [probe.md → Branch fork and capture portability](./memory/probe.md#branch-fork-and-capture-portability). |
| `deltas`                  | Copy survivors          | Copy all rows      | Surviving deltas only (source-blind survival-anchor predicate minus the reversal plan's full prune set), then surviving-delta updates (prior-value rewrites, held-delete payload patches, re-owned creates) apply on the new branch. Composite PK `(branch_id, id)` keeps delta IDs verbatim.                                |
| `reversal_journals`       | Copy survivors          | Copy all rows      | Copied only when the re-run's group survives and no rewind sweeps from at or below its floor (four-case table above).                                                                                                                                                                                                        |
| `pipeline_runs`           | **Not copied**          | **Not copied**     | Run bookkeeping, not story state: a copy starts with no run history. An unfinished run's writes never copy either: fork and duplicate refuse a copy that would carry them.                                                                                                                                                   |

If a branch-scoped table is added to the schema later, it MUST get a
row here in the same commit, with both its Fork and its Duplicate
behavior. New branch-scoped table without a manifest row is a bug.

**`branches.classifier_status` at fork.** Not a manifest row — it is a
column, not a branch-scoped table. The new branch initializes
`processedThrough = min(parent.processedThrough, position(N))` (it cannot
have processed turns it does not contain, and surviving deltas already
carry facts about kept entries up to that point), and a `parent` that
never processed (a null watermark) gives null. The rest of the status
resets, written whole: `state` idle, `lastSuccessAt` and `lastError`
null, so a fresh branch inherits neither a parent's failed pass nor its
last success. See [classifier.md → Persistence](./memory/classifier.md#persistence).

Reads on the new branch are always fast because state is pre-materialized
— no lineage walk, no copy-on-write. Branch creation cost is linear in
rows + post-fork reversal size; pre-filtering `deltas` / `reversal_journals`
and copying `*_vec` post-rewind avoid copy-then-delete churn on the two
largest tables.

**Primary keys on all branch-scoped tables are composite `(branch_id, id)`**
(including `deltas`; `reversal_journals` uses `(branch_id, action_id)`).
The `id` is a UUID generated once at row creation and never regenerated.
On branch copy, `INSERT ... SELECT` flips `branch_id` and leaves everything
else (including `id`, all internal references, and serialized JSON payloads
such as `deltas.undo_payload` and `reversal_journals.journal`) verbatim.
Cross-references — FK columns AND id-references buried inside `entities.state`
JSON (`parent_location_id`, `current_location_id`, `equipped_items`, etc.)
— stay valid because they all resolve within the new branch's scope
automatically. For serialized rows inside `deltas.undo_payload` (`op='delete'`,
including captured children) and `reversal_journals.journal`, reverse-replay
and journal write-back always overwrite `branch_id` with the executing/target
branch on restore instead of rewriting JSON at fork time
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
The alternative (single-column UUID PK + generate-fresh-on-copy) would
require walking every reference site including state JSON to rewrite IDs
during copy; that's where bugs would hide forever. Composite PK sidesteps
the whole category. Tables at the global scope (`stories`, `assets`) keep
single-column PKs since they aren't branched.

**Link ends carry no foreign key.** `happening_involvements`,
`happening_awareness` and `character_relationships` name their ends by
id alone. A composite `(branch_id, …)` key is possible, but redo
re-inserts a closed group newest-first, so a link's row lands before
its parent's in one transaction, and the schema declares no deferred
keys; an enforced end would fail that redo. The reversal closure keeps
ends from dangling instead
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).

**Deleting a branch.** Any branch but the current one can be deleted,
the story's first included: under the hard fork no branch depends on
another, so being first is a label. The delete is one transaction of
per-table deletes scoped by the branch, the set
[story deletion](#story-deletion) runs — every branch-scoped table,
`reversal_journals` included, every `pipeline_runs` row that names the
branch, finished or not, and the branch's vec0 rows by their
`branch_id` column — then re-parents the branch's children to its own parent, null
when it had none, then deletes the `branches` row. No DB-level
`ON DELETE` cascade exists. A child's `fork_entry_id` stays: the child
holds that entry itself, copied with its id. The removed
`entry_assets` rows go and trash no asset: the refcount trash that
reclaims an asset no story references isn't built yet (M9.3), and
nothing writes assets yet
([Assets](#assets-images--future-media)). The branch's in-memory
records go with it: `generationStore`'s `deferred`, `pendingClose`,
`pendingRerun` and `heldBranches`, its redo stack, and its standing
[deep-capture request](./memory/probe.md#deep-mode-per-capture-opt-in).
The delete refuses while the generation gate is closed, on any branch, and while
an embedder swap is pending on the story, since the swap embeds across
the story's branches and would write vectors for one that's gone. Its
batch fails, writing nothing, when the story's `current_branch_id`
names the branch as it commits, so a switch landing after the delete's
checks can't leave the pointer on a deleted branch. A
held branch can be deleted, whether an unrecovered orphan holds it
(`classifier_status.state` is `'running'`) or a re-run's failed abort
does (`heldBranches`): the orphan's deltas, journal and run row go with
it, so the next boot finds nothing of it to recover. Nothing undoes a
branch delete; the confirm counts what it loses
([`branch-navigator.md → Delete confirm`](./ui/screens/reader-composer/branch-navigator/branch-navigator.md#delete-confirm)).

Text duplication across branches is acceptable (one data point: a 350k-word
story exported as JSON is ~2.5MB — branches at 10x are still tiny). The
one thing that would have exploded is binary media, which we externalize
(see Assets below). Branches share assets via reference, not copy.

Deep rollback across multiple closed chapters is allowed; it simply
reverses more deltas (including the lore-agent's writes, memory
compaction's consolidations, and the chapter-row itself — all logged as
deltas so all reversible). UI surfaces a soft warning ("this will undo 3
chapters of agent work"), not a hard block.

### World-state storage

**Decided:** one unified `entities` table for actors (character, location,
item, faction) with a `kind` discriminator, a typed-JSON `state` column,
and a `status` lifecycle (staged | active | retired). Collapses the old
app's dual world-state-vs-lorebook design — the "staged lorebook character
not yet introduced" use case becomes `status = staged` on an entity.

Reference material (magic systems, religions, cosmology, IP-specific
terminology — things that _are_, not things that _happen_) lives in a
separate `lore` table. No structured state, no lifecycle — purely retrieval
fodder. `lore` is per-branch (same snapshot-at-fork model as entities) so
users can edit static lore as the story evolves and the AI can organically
introduce new lore without polluting sibling branches.

Historical/scheduled events are NOT lore — they moved to `happenings` (see
below), because events are things that occurred/will occur and participate
in character knowledge in a way static reference doesn't.

`entities` gains a `retired_reason` freeform text column alongside
`status`, only meaningful when `status=retired` ("killed by Kael",
"faction disbanded after coup", etc.).

#### Description vs `state` boundary

`entities.description` (top-level text column) is the **"who"
prose**. State is the **typed, AI-mutable layer** carrying everything
that needs structure for query, evolution from prose, or prompt
rendering.

The split rule:

- **Description** holds the prose-y identity sketch. Whoever spawns
  the entity authors the initial description: the user (wizard,
  `+ New entity`), the per-turn writer creating a place or an item, or
  the periodic classifier creating a character, a faction or a
  mentioned place. After that, chapter close rewrites it when a chapter
  materially changes who or what the entity is, and the user edits it
  ([Authorship contract](#authorship-contract)).
- **State** holds typed slots for: things that evolve mid-stream
  (writers need structural slots to record changes), things
  needed structurally (entity refs, hierarchy walks, caches), and
  things the UI needs as discrete fields rather than parsed from
  prose.

Mid-stream description rewrites risk coherence drift across long
stories, so neither the per-turn writer nor a pass rewrites one: typed
state slots absorb the per-turn evolution. Chapter close is the one AI
writer that does, once per chapter, with the whole chapter in view and
only on a material change (the stable boy who became the king's
champion). A user edit made after the prose a rewrite cites stands.

**No suggestion queue in v1.** Chapter close writes a rewrite directly,
as one of the close's undoable writes. A confirm-mode queue for
proposed rewrites is a separate UX design pass, not v1.

#### `CharacterState` shape

```ts
type CharacterState = {
  // Identity — visual descriptors (type-relaxed strings, no enum lock-in)
  visual: {
    physique?: string // height + build merged
    face?: string // facial features, complexion, expression-tendency
    hair?: string // color + style + state
    eyes?: string // color + distinctive eye traits
    attire?: string // live current attire — classifier-updates on observed change
    distinguishing?: string // catch-all: scars, tattoos, voice tone, gait, posture, scent — single prose note, full-replace like every other visual field
  }

  // Identity — personality + motivation
  traits: string[] // who they are: personality / skills / background; soft cap 8
  drives: string[] // what pushes/pulls them: goals, fears, sore spots; soft cap 6
  voice?: string // single prose note on speech pattern

  // Entity-graph references — split across UI tabs (Connections + Carrying)
  current_location_id: EntityId | null
  equipped_items: EntityId[] // unique items only (worn/wielded)
  inventory: EntityId[] // unique items only (carried, not active)
  stackables?: Record<string, number> // currencies + ammo + supplies
  // string-keyed quantities, lowercase canonical
  faction_id: EntityId | null // primary affiliation, single

  // Cache (classifier-maintained denormalization)
  lastSeenAt: {
    entryId: string
    locationId: string | null
    worldTime: number
  } | null
}
```

**Visual descriptors are type-relaxed strings**, not enums. Enum
vocabularies don't survive contact with genre flexibility — "disposition"
in romance vs war saga vs eldritch horror demands different vocabularies.
Free strings let the classifier write whatever fits the prose; field
names stay stable for UI and translation.

**`attire` is live current attire**, not signature. The per-turn
writer updates it on observed prose change ("Kael changed into noble
robes"). Staleness risk is acknowledged; mitigation is prompting
discipline, since the writer sees the current value it restates.

**`traits` and `drives` are flat string arrays.** Symmetric shape; UI
renders as chip groups; classifier emits one element at a time. A third
`behaviors` bag was considered and rejected — "negotiates before fighting"
is functionally a trait ("diplomatic") or a drive ("avoids violence");
separate bag silently bloats with mis-classified entries.

**`voice` is single-string, optional.** Distinct from `distinguishing`
because dialogue-coherence demands voice be surfaced explicitly; folding
into distinguishing buries it.

**`distinguishing` is a single string, not an array** (decided during
Slice 3.2 planning). Originally a list so multiple marks could
accumulate independently; flattened to match every other `visual.*`
field's full-replace semantics — the piggyback/per-turn write path
re-emits the whole field when it changes rather than appending, the
same way `attire` or `hair` do. Avoids building per-turn array
add/remove machinery for one field when the existing
[soft-cap + chapter-close-compaction discipline](#soft-caps--compaction-discipline)
already handles list-shaped bloat for `traits` / `drives` / `agenda`
by _not_ letting per-turn writes touch them at all — `distinguishing`
follows the simpler pattern instead of inventing a second one.

**`equipped_items` vs `inventory` asymmetry.** Both are `EntityId[]` of
unique items; the split is semantic — equipped is what's actively in use,
inventory is what's carried but stowed. Stackables don't go through
either; they live in the separate `stackables` slot.

**`lastSeenAt`** drives "last seen 3 days ago in The Tavern" UX on the
World panel and Browse rail; without caching, surfacing this would
require walking entry history per row on every render. The per-turn
writer sets it when a character leaves the scene, from the entry it
was last in
([`piggyback.md → What piggyback writes`](./memory/piggyback.md#what-piggyback-writes)),
and a user scene edit re-derives it; nothing edits it directly.

#### Stackable items — holder-side `Record<string, number>`, not entities

Fungible items (currencies, ammunition, generic supplies) are NOT
modeled as entities. They're string-keyed quantities held on the
character via `stackables`.

**Why not item entities + count.** An earlier draft proposed an
`is_stackable` flag on `ItemState` plus a counted-inventory shape. The
classifier-prompt cost was prohibitive: to dedup stackables on creation,
the classifier would need to inspect "all stackable items in the branch"
(or accept duplicate entities for chapter-close compaction to merge).
Either route adds real prompt-token cost or intermediate-state noise.
The shape is also over-modeled — gold pieces don't need descriptions,
conditions, or any entity machinery; they're just quantities.

**Convention:**

- Lowercase canonical keys (`"gold"`, not `"Gold"` or `"Gold pieces"`).
- Cross-character consistency is classifier-prompt discipline +
  lore-mgmt compaction (key normalization at chapter close).
- Transfer ("Aria gives Kael 50 gold") writes deltas under one matching
  `action_id`: decrement on Aria's `stackables.gold`, increment-or-create
  on Kael's.
- Shortfall: a payer holding less than the amount is clamped at zero
  while the payee gains the full amount, keeping the prose true for the
  receiver; the shortfall is logged
  ([`piggyback.md → Trailing block format`](./memory/piggyback.md#trailing-block-format)).
- Depletion: decrement; if count → 0, remove the key from the Record.

**v1 limitations** — locations don't get stackables (loose-fungibles-at-locations
stay in prose); named fungibles with descriptions ("magical
arrows blessed by Vael") aren't well-supported (model as a unique item
entity covering the whole batch, or narrate). Both tracked in followups.

#### Containers — descriptive-only in v1

Container items (satchel, quiver, purse, chest) exist as ordinary item
entities; their _contents_ live on whoever holds the container
(character.inventory + character.stackables). The "in the satchel"
relationship is narrative texture, not structural.

Structural one-level containment (`is_container` + `contained_*` on
`ItemState`) was considered and deferred — cycle prevention, transfer-cascade
complexity, and a holder-tree UI add cost most narratives don't
need. Additive future: those fields can land in v1.5 without breaking
v1 data; existing satchel entities just gain them when filled in.

UX consequence: users expecting D&D-grade "drag gold into purse" find
that gold lives on the character, not in the purse. UI labels say
"Carried items" / "Carried quantities" at the character level, not
"Satchel contents." Container items get a flagged display with a
tooltip ("Container — contents are tracked on the holder").

#### `LocationState` shape

```ts
type LocationState = {
  parent_location_id: EntityId | null // compositional hierarchy
  unplaced?: true // known to exist, not where; only with a null parent
  condition?: string // ongoing dynamic state delta from description baseline
  // ("war-damaged", "abandoned since the plague")
}
```

**`parent_location_id`** is a self-referential reference to another
entity where `kind=location`, giving locations a containment hierarchy
(Shop → Town Square → City). Distinct from characters'
`current_location_id` / items' `at_location_id`, which are _positional_
(where something is right now); `parent_location_id` is _compositional_
(this place is part of that place). Prompt rendering walks the parent
chain at runtime (`The Rusty Anchor — in Port Vellis › Eldra`, see
[`piggyback.md → What the writer sees`](./memory/piggyback.md#what-the-writer-sees)).
Cycle prevention is app-layer — SQLite can't enforce it.

**Unplaced places.** A null parent means a top-level place: a world, a
realm, or a city in a story whose map knows nothing larger. A place
known to exist but not where carries `unplaced: true` instead, and sits
outside the tree rather than at its root. A writer that isn't told
where a new place is decides by containment: if nothing on the map
could contain it, it is top-level; if something could and the turns
don't say which, it is unplaced. When unsure, unplaced: a wrongly
unplaced place heals when a later mention places it (matching below),
while a wrongly top-level one is never compared against the place a
later turn creates under its real parent. Placing a place clears the
flag in the same write, so the flag never sits beside a parent. A
place whose parent can't be resolved at create (it names nothing, is
retired, or its chain is broken) is unplaced too, and so is one whose
parent a reversal removes.

Unplaced places are listed in their own group, on the narrator's
`# Places` map and in the periodic classifier's Places list, with ids
there so a pass can place them. World's Location Overview reads
`Location unknown` where the parent chain would be, and its parent
picker shows `Unknown` until the user picks a parent or `Top level`. A
current location that is unplaced shows just its name.

Matching a new place against existing rows
([`piggyback.md → Matching before creating`](./memory/piggyback.md#matching-before-creating))
takes in unplaced places three ways:

- **A new place under a parent** is compared against that parent's
  children, and against unplaced places by exact name. An unplaced
  match is reused and placed under the parent: a turn that goes to
  Varn under the Eastern Reach finds the Varn a pass mentioned.
- **A new top-level place** is compared against the top-level places,
  and against unplaced places by exact name, with the same reuse.
- **A new unplaced place** is compared by exact name against unplaced
  places and every placed one. One match is reused; several create it
  unplaced with a collision flag. Partial matches flag only against
  other unplaced places, which stand in for its siblings.

Who places one, and who may mark it top-level, is in the
[Authorship contract](#authorship-contract). Rows from before the flag
keep a null parent's meaning, top-level.

**Cycle guard owner.** The action-layer mutator that writes
`entities.state.parent_location_id` (per
[`generation-pipeline.md → Narrow action functions`](./generation-pipeline.md#narrow-action-functions-over-write-set-declarations))
validates pre-commit: walks the proposed parent chain
(`new_parent → its parent → ...`) within the same branch's
location entities and rejects if the walk visits the entity being
updated. Depth-cap at 100 with an error log on cap-hit (shouldn't
happen in real data).

**Failure mode.** Rejected writes return
`{ status: 'rejected', reason: 'parent-cycle' }`, or
`reason: 'parent-chain-broken'` on a cap-hit, where the fault is a loop
already stored above the proposed parent rather than the write (mirrors the
gate-rejection shape at
[`generation-pipeline.md → Action rejection`](./generation-pipeline.md#action-rejection--defense-in-depth)).
A machine writer never lets a looping parent reach the mutator: its
planner runs the same walk against the branch's locations first and
drops the parent, the way the periodic planner drops a ref it can't
resolve. A create's rejection that did reach the orchestrator would
fail the whole run (see the run state transitions in
[`generation-pipeline.md → Transaction lifecycle`](./generation-pipeline.md#transaction-lifecycle)),
and neither the phase nor the LLM retry tier can recover it — the retry
finishes before any write is emitted, and a phase never sees a write's
result. A placement's rejection never fails the run: `placeLocation`,
which the per-turn writer and a pass use to place or move an existing
place, refuses a cycle, a broken chain, a retired parent or, for a
pass, a disabled place around the story (Disabled places, below) as a
no-op, so a planner slip there is a logged skip. Chapter close checks a
placement in code before the write and lands it through `updateEntity`
instead, so a parent lands in the same write as the row's condition and
description: the check runs the same rules first, a disabled place
around the story among them, judged on the story's place as a pass
judges it, and a placement that fails one drops from the call while the rest lands
([`chapter-close.md → Tools and writes`](./memory/chapter-close.md#tools-and-writes)).
The machine paths that write
`parent_location_id` are the per-turn writer creating a location or
placing an unplaced one it reuses, the periodic classifier creating a
mentioned place or moving one the prose places, and chapter close; a
create whose parent fails
the walk lands unplaced, and a move that fails it is dropped
([`piggyback.md → New locations and items`](./memory/piggyback.md#new-locations-and-items),
[`classifier.md → Mentioned places`](./memory/classifier.md#mentioned-places)).
User edits surface as a form-validation error in the World
panel — user fixes or leaves it.

**Why so few fields.** Locations are dramatically less dynamic than
characters. Type, appearance, atmosphere, landmark features all
naturally live in `description` prose, established at spawn time and
edited by the user when needed. Discrete change events (the bell
tower fell, the gate was breached) are recorded as `happenings` rows
with the location as a participant via `happening_involvements` — not
as state mutations. State carries the _running consequence_ (`condition:
"earthquake-damaged"`), not the event log.

**Retired places.** A retired place is gone: it can't be entered.
Destruction is a `condition` ("burned to the ground", "sank beneath
the waves"), and a destroyed place stays active, since ruins can still
be visited. Only the user retires a place; the periodic classifier
never does
([`classifier.md → What the classifier writes`](./memory/classifier.md#what-the-classifier-writes)).
A World Save that retires a place retires every place inside it that
isn't retired yet in the same action, after a confirm naming them, each
with the same `retired_reason`, so one undo restores them all; a place
inside that is already retired keeps its own reason and goes unnamed.
That keeps an
invariant: **no active or staged place sits inside a retired one.**
Every write that could break it refuses, or redirects:

- retiring a place while the branch's tail scene is in it or anywhere
  inside it refuses (`story-inside`);
- bringing back a place whose parent is retired refuses
  (`retired-parent`), so a cascade comes back top-down, or by undo;
- a World create or re-parent into a retired place refuses
  (`retired-parent`); a retired place may still sit inside another
  retired one. The `createEntity` handler refuses such a create too, a
  backstop behind the writers' own checks: a refusal there fails a
  machine writer's whole run, so its planner redirects first;
- a per-turn create or a pass's mentioned place naming a retired
  parent lands unplaced, logged, as an unresolvable parent does
  ([`piggyback.md → Creating a place or an item`](./memory/piggyback.md#creating-a-place-or-an-item),
  [`classifier.md → Mentioned places`](./memory/classifier.md#mentioned-places));
- a location merge refuses a result that breaks it
  ([`world.md → Merge`](./ui/screens/world/world.md#merge)).

Nothing enters a retired place: the per-turn writer refuses one as the
`<current_location>`, keeping the previous location; the reader's scene
editor and World's position pickers don't offer one, and the action
layer refuses it (`retired-place`). Characters and items already there
when a place retires stay where they were, as the last place they were
seen, until the story or the user moves them. Places an earlier
classifier retired, and active places inside them, need no migration:
every reader renders them as they stand.

**Disabled places.** `injection_mode = 'disabled'` keeps a place out of
the prompt with every place inside it. A location is effectively
disabled when its own mode is `disabled` or an ancestor's is, unless
the story is inside that ancestor: while the tail scene's location is
the disabled ancestor or below it, the ancestor's disabling doesn't
reach the places around the story, though the ancestor itself stays
off the map unless it is the current location. The effective mode is
computed, never written, so every place keeps its own mode and
re-enabling a parent gives the children theirs back. The location map
([`piggyback.md → What the writer sees`](./memory/piggyback.md#what-the-writer-sees)),
retrieval
([`retrieval.md → Pool exclusions`](./memory/retrieval.md#pool-exclusions))
and World read it; it follows `parent_location_id` only, so the
characters and items at a place are unaffected. Disabling a place, or
moving one into a disabled region, refuses while the tail scene is in
it or inside it (`story-inside`): a disabled region the story enters is
one the model walked into through the prose, never one disabled around
it. That binds the machine writers too, judged on the story's place,
the tail's and the scene's. A pass's placement that would put a
disabled place around it is dropped and logged, and `placeLocation`
refuses one from a pass that gets past its planner as a no-op
([`classifier.md → What the classifier writes`](./memory/classifier.md#what-the-classifier-writes)).
The per-turn writer places only an unplaced place it reuses, always on
its turn's own location chain, so it judges the story's place as the
turn found it: a placement around a story already in the place or
inside it is dropped, logged, and one the story walks into through the
turn lands
([`piggyback.md → Creating a place or an item`](./memory/piggyback.md#creating-a-place-or-an-item)).
A new place is never checked, since nothing is in it yet.

**The story's place.** The tail scene above is the location the next
prompt's map is built around, read off the latest `ai_reply` or
`opening`. A `user_action` standing at the tail, left by a regenerate
whose unwind was refused, can name another place, which the next turn
inherits. A `story-inside` refusal counts both places; the suspension
follows the prompt's.

#### `ItemState` shape

```ts
type ItemState = {
  at_location_id: EntityId | null // location of item if loose;
  // null when held by a character
  // (look up via character.equipped_items / inventory)
  // or unplaced (in neither array)
  condition?: string // dynamic state ("intact", "broken",
  //                "cursed", "activated")
}
```

**Position convention.** `at_location_id = null` means either "held by
a character — find via character arrays" or unplaced (present in
neither array). Single source of truth in the held direction
(character arrays are canonical for held items); no back-pointer on
item to drift against. Cost: "who holds the silver coin?" requires
scanning characters' equipped + inventory arrays. Acceptable for v1
scale; FTS5 upgrade applies if it bites.

**An item can also be unplaced**: `at_location_id = null` with no
holder. The wizard writes every item this way; deleting a location or
a holder leaves the items it placed or held unplaced rather than
inventing a position the prose never stated. The item Overview renders
the position as empty.

**At most one position per item.** An item lies at one location, sits
in one character's `equipped_items` or `inventory`, or is unplaced —
never several at once. Every
writer moves it rather than adding a second position: putting it in a
holder's slot removes it from the holder's other slot and from every
other holder, and clears `at_location_id`; setting `at_location_id`
removes it from every holder. The piggyback `transfers` writer applies
this whatever `from` names, including a `<drop>` that puts a held item
down at the current place
([`piggyback.md → Trailing block format`](./memory/piggyback.md#trailing-block-format)),
and a World Save applies it to the items
the Save newly holds or places, touching the other rows in the same
action. A row left doubled by an older write is shown as it stands
until one of those writes moves the item.

**Why so few fields.** What an item _is_ (type, material, properties,
magical traits, history, value) fits cleanly in description prose.
Position and dynamic condition are the two things that genuinely
need typed slots.

#### `FactionState` shape

```ts
type FactionState = {
  standing?: string // dynamic power/situation
  // ("ascendant after the coup", "embattled in the south")
  agenda?: string[] // current goals/objectives; soft cap 4
}
```

Identity (ideology, history, structure, founding circumstances,
signature reputation) lives in description prose. `standing` is the
faction's dynamic-state slot (parallel to LocationState.condition);
`agenda` parallels character `drives` with a tighter cap because
faction-level goals are coarser-grained than individual motivations.

Member roster derives from inverse query on `character.faction_id`;
inter-faction relationships are out of scope for v1 — only
character-to-character relationships are modeled (see
[Character-to-character relationships](#character-to-character-relationships)).

#### Character-to-character relationships

**Decided:** char→char relationships are first-class branch-scoped
rows in a dedicated `character_relationships` table. Free-form `kind`
text from both perspectives, accumulated over time as the classifier
observes evidence.

```sql
CREATE TABLE character_relationships (
  id TEXT PRIMARY KEY,             -- rel_${uuid}
  branch_id TEXT NOT NULL,
  a_id TEXT NOT NULL,              -- character entity; a_id < b_id (canonical)
  b_id TEXT NOT NULL,              -- character entity
  kind TEXT,                       -- a's view of b; nullable
  inverse_kind TEXT,               -- b's view of a; nullable
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (a_id < b_id),
  CHECK (kind IS NOT NULL OR inverse_kind IS NOT NULL),
  UNIQUE (branch_id, a_id, b_id)
);
CREATE INDEX idx_char_rel_branch_a ON character_relationships(branch_id, a_id);
CREATE INDEX idx_char_rel_branch_b ON character_relationships(branch_id, b_id);
```

**One row per pair.** Symmetric AND asymmetric relationships share the
shape — `kind`/`inverse_kind` carry the two perspectives independently
("Aria sees Kael as: brother", "Kael sees Aria as: sister") and either
may be null until that POV is observed. Single row keeps lookups cheap
and gives clean UPSERT semantics.

**Canonical ordering invariant: `a_id < b_id`.** Lexicographic string
compare on the `char_${uuid}` IDs. Application write path always
sorts `(subject, object)` from the classifier emission before insert;
the slot the known `kind` text lands in flips per:

```ts
function normalizeForWrite(subjectId: EntityId, objectId: EntityId, kind: string) {
  const [a_id, b_id] = subjectId < objectId ? [subjectId, objectId] : [objectId, subjectId]
  const isSubjectA = subjectId === a_id
  return {
    a_id,
    b_id,
    kind: isSubjectA ? kind : null, // subject is a → kind = a's view of b
    inverse_kind: isSubjectA ? null : kind, // subject is b → kind = b's view of a
  }
}
```

The DB-level `CHECK (a_id < b_id)` is a backstop against application
bugs, not the primary enforcement.

**UPSERT-merge across entries.** The classifier emits one perspective
per entry. Subsequent entries that surface the inverse POV merge
into the same row:

| Entry | Classifier emits          | Row state after write                                     |
| ----- | ------------------------- | --------------------------------------------------------- |
| 1     | `(Kael, Aria, "sister")`  | `(a=Aria, b=Kael, kind=null, inverse_kind="sister")`      |
| 2     | `(Aria, Kael, "brother")` | `(a=Aria, b=Kael, kind="brother", inverse_kind="sister")` |

Both POVs accumulate without the classifier ever needing to know
canonical ordering — the app's write path normalizes.

**Lookup helper.** Always query both columns; normalize the
perspective at read-time so callers see relationships from their own
character's POV:

```ts
type RelationshipView = {
  rowId: RelationshipId
  otherId: EntityId
  selfToOther: string | null // null until that POV is observed
  otherToSelf: string | null
}

function getRelationships(characterId: EntityId, branchId: BranchId): RelationshipView[] {
  const rows = db.select(
    `
    SELECT id, a_id, b_id, kind, inverse_kind
    FROM character_relationships
    WHERE branch_id = ? AND (a_id = ? OR b_id = ?)
  `,
    [branchId, characterId, characterId],
  )

  return rows.map((row) => {
    const isA = row.a_id === characterId
    return {
      rowId: row.id,
      otherId: isA ? row.b_id : row.a_id,
      selfToOther: isA ? row.kind : row.inverse_kind,
      otherToSelf: isA ? row.inverse_kind : row.kind,
    }
  })
}
```

UI / LLM-prompt-injection paths decide how to render unknown
perspectives ("Aria considers Kael a brother; Kael's view of Aria
isn't recorded yet").

**Authoring policy: v1 lean — classifier wins on prose evidence.**
Both classifier and user write; classifier UPSERTs on subsequent
contradicting prose. User edits "stick" only until classifier reads
contradicting prose. "Subsequent" is enforced through the delta log's
order: an upsert from prose older than the user's last write of that
view, or than the user's deletion of the pair, no-ops
([`memory/cadence.md → User edits and classifier writes`](./memory/cadence.md#user-edits-and-classifier-writes)).
Same policy as the rest of CharacterState (see
the authoring matrix under
[World-state storage](#world-state-storage)). No per-field
provenance in v1 — the parked v1.5
per-field work and the parked per-entity classifier-lock primitive
(see [parked.md](./parked.md)) will both eventually layer over this
shape without schema changes here.

**Classifier prompt contract.** Emit `(subject_id, object_id, kind)`
per entry, where subject is the character whose POV the prose
expresses. **Only fill the perspective the entry shows** — do not
infer the inverse from biology or convention. ("Kael called Aria
sister" → write Kael's POV only; do NOT auto-write "brother" for
Aria because she may not see Kael as her brother — estranged,
adopted, denial.) Update an existing row on contradicting prose
("Aria stopped thinking of Kael as a brother — only as a rival")
rather than creating a duplicate. Soft cap per scene: only the
relationships the prose actually surfaces; do not enumerate the
cast pairwise.

**Translation.** `kind` and `inverse_kind` are both translatable via
the [translations](#translation) table — `target_kind =
'character_relationship'`, `field` is either `'kind'` or
`'inverse_kind'`. The polymorphic-target pattern needs no
relationship-specific schema additions on the translations side.
Deleting a relationship row, by the user or by the clear of its last
view, deletes its translations with it; the delete's undo payload holds
them, so an undo puts them back.

**Delta-log participation.** Every write (INSERT/UPDATE/DELETE)
produces a delta under the entry's `action_id`; supports CTRL-Z
reversal same as every other branch-scoped table. `character_relationships`
is added to the `deltas.target_table` enum (line above).

**Lifecycle on retirement.** Retired characters (per
[retirement semantics](#characterstate-shape) — soft status change,
not delete) keep their relationship rows as historical fact. UI dims
or badges retired participants. Deleting a character deletes the rows
it takes part in, on either side, with their translations. The action
layer does that, not an SQL `ON DELETE CASCADE`, so the delete's undo
payload holds the rows and an undo puts them back.

**Branch forking copies relationships.** Like every other
branch-scoped table, fork copies the rows to the new branch; branches
then diverge independently. Aria may still be Kael's sister in branch
A while a user edit in branch B re-types it as "estranged" — no
cross-branch coupling.

**Out of scope for v1:**

- Inter-faction relationships (member roster derives from
  `character.faction_id`; richer faction-faction edges deferred).
- Graph traversal primitives — "all of Aria's family transitively"
  is a recursive query the caller writes, not a built-in helper.
- Per-field provenance / classifier-lock — parked, both layer over
  this shape without changes.

#### Soft caps + compaction discipline

Schema does NOT enforce field-count caps via Zod `.max()` (would
create production write-rejection drama on classifier overflow). Bloat
is mitigated structurally:

- **Soft caps in the writers' prompts.** `traits ≤ 8`, `drives ≤ 6`,
  `agenda ≤ 4`. The periodic classifier writes within them when it
  creates an entity; chapter close is told "replace, don't append" when
  at cap. A close's list over its soft cap is refused only when it is
  also longer than the stored list, so a row already over its cap, from
  a user edit or an import, can shrink, or swap entries at the same
  length.
- **No per-turn or per-pass update to traits / drives / voice /
  agenda.** The periodic classifier writes them once, from the window
  that introduces the entity; after that these slow-evolving identity
  fields update only at chapter close. The per-turn writer handles
  scene metadata, `lastSeenAt`, `current_location_id`, visual changes,
  `equipped_items` / `inventory` / `stackables` transfers and the
  `condition` of what it shows. Personality / behavioral / motivational
  fields lag scene-by-scene observations by up to one chapter — the
  right cadence for these fields specifically.
- **Chapter-close compaction (lore-mgmt agent).** Dedupes synonyms
  ("brave" + "courageous" → one), prunes outdated ("former alcoholic"
  10 chapters past sobriety → drop), consolidates overly-specific
  entries. The long-term bloat fix; soft caps are the per-turn
  discipline.

Cadence stratification is `architecture.md` territory; this section
declares the _requirement_ (compaction at chapter close), not the
agent design.

**Zod degradation bounds** (separate from soft caps — these are
"don't crash on pathological values" caps, much higher than the
prompt-discipline caps): `voice.max(2000)` characters; `traits` /
`drives` / `agenda` arrays `.max(50)`; every visual sub-field
(including `distinguishing`) `.max(500)` characters; `condition` /
`standing` `.max(500)`; `stackables` keys non-empty + `.max(40)` characters;
`stackables` values non-negative integers.

#### Translation targets

The [`translations`](#translation) table can address state fields
via dotted paths. The split:

**Translatable** (text content the user faces in different languages):

- All `visual.*` sub-fields — every one, including `distinguishing`, is a single string.
- `traits[]`, `drives[]`, `voice` per element / single string.
- `condition` (Location, Item).
- `standing` (Faction).
- `agenda[]` per element.

**Not translatable** (structural / numeric):

- All `EntityId` references (`current_location_id`, `equipped_items`,
  `inventory`, `parent_location_id`, `at_location_id`, `faction_id`).
- `lastSeenAt` (numeric snapshot).
- `stackables` keys — translatable in principle, but key normalization
  across characters is structurally complex; v1 treats keys as
  canonical lowercase English, untranslated. The _concept_ (gold) is
  rendered translated in narrative prose; the key is a structural
  identifier.
- `stackables` values (numeric counts).

#### Authorship contract

Who writes each piece of story state, and when. Four writers touch it
besides the wizard and the user:

- **The per-turn writer** — piggyback's trailing block on the narrative
  call, or its fallback classifier in its place: one layer
  ([`memory/piggyback.md`](./memory/piggyback.md)). It owns the
  physical state the next turn's prose must not contradict: where
  things are, what's held, worn or broken.
- **The periodic classifier**, a pass over the turns since its last
  ([`memory/classifier.md`](./memory/classifier.md)). It owns facts
  evidenced across turns (memberships, a faction's standing, where a
  place sits, a name) and the first profile of everything it creates.
- **Chapter close**
  ([`memory/chapter-close.md`](./memory/chapter-close.md)). It owns
  what needs the whole chapter: the slow identity fields, lore,
  consolidation, and the upkeep of what the scene no longer shows.

The fastest layer that has the evidence writes first, and slower layers
correct and consolidate. Three rules hold across them:

- **Order.** A turn, then a pass, then a close, never overlapping
  ([`memory/cadence.md → Concurrency`](./memory/cadence.md#concurrency)),
  so a field can have two AI writers and the later write wins. A close
  runs after the turns past its chapter, so it skips a field they wrote
  ([`memory/chapter-close.md → Tools and writes`](./memory/chapter-close.md#tools-and-writes)).
- **User precedence.** A user edit made after the prose an AI write
  rests on stands. A per-turn or pass write rests on its source entry;
  a chapter-close write rests on the latest entry it cites
  ([`memory/cadence.md → User edits and classifier writes`](./memory/cadence.md#user-edits-and-classifier-writes)).
- **Seen before written.** A layer updates a field only if its prompt
  showed it the field's current value. Creating a row is exempt.

**Entities, top-level:**

| Field                                           | First write                                                                                 | Later writes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`                                          | Whoever creates the row                                                                     | The periodic classifier, when the prose establishes the entity's own name ("the hooded stranger is Kael"), keeping the old name as a keyword; a name another row of the kind holds (for a place, one it is compared with: a real sibling, or any place when either is unplaced) raises a collision flag instead. The user                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `description`                                   | Whoever creates the row ([Description vs `state` boundary](#description-vs-state-boundary)) | Chapter close, on a material change or when blank; the user                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `status`, `retired_reason`                      | The wizard and the user; an AI creates `active`                                             | The per-turn writer: staged → active. The periodic classifier: staged → active, active → retired on hard finality, retired → active for a character back in the scene now. Chapter close: active → retired on chapter-scope finality. The user. Only the user retires a place or brings one back ([LocationState shape](#locationstate-shape))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `keywords`                                      | The periodic classifier at create; the wizard and the user                                  | The periodic classifier appends. Chapter close adds, including a place's or an item's first, and removes only keywords an AI added. The user                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `name_collision_flag`, `_partner_id`, `_reason` | The periodic classifier (Layer B, or a place's matching) or the per-turn writer, at create  | The periodic classifier raises one on an unflagged row whose rename meets a name another row of the kind holds, a [dormant](./ui/screens/world/world.md#surfacing) flag counting as none, so it re-points that flag at the holder; chapter close may raise one, with the reason `duplicate`, on a row it judges a duplicate of another, or on its partner when that row's live flag names a third row; when either row's live flag already names the other, the close re-marks that flag `duplicate` instead (both, when each row's flag names the other), even after an old Keep of the pair; with no such flag, it is refused when both rows' live flags name other rows or the user already resolved the pair. Otherwise user-only: clearing, or a merge re-pointing the partner (with the deleted row's reason when it takes over the deleted row's partner); delta-logged |
| `injection_mode`, `priority`, `tags`            | Defaults; the wizard and the user                                                           | User-only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

**Entity `state`, per kind:**

| Field                                     | First write                                                                                              | Later writes                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Character `visual.*`                      | The periodic classifier at create; the wizard and the user                                               | The per-turn writer, when the prose changes a category or first describes one; the user. Never chapter close                                                                                                                                                                             |
| Character `traits`, `drives`, `voice`     | The periodic classifier at create; the wizard and the user                                               | Chapter close, under the [soft caps](#soft-caps--compaction-discipline); the user                                                                                                                                                                                                        |
| Character `current_location_id`           | —                                                                                                        | The per-turn writer, from the scene; the user                                                                                                                                                                                                                                            |
| Character `equipped_items`, `inventory`   | —                                                                                                        | The per-turn writer; the user                                                                                                                                                                                                                                                            |
| Character `stackables`                    | —                                                                                                        | The per-turn writer; chapter close normalizes keys; the user                                                                                                                                                                                                                             |
| Character `faction_id`                    | The periodic classifier; the user                                                                        | The periodic classifier sets and clears it from prose; the user                                                                                                                                                                                                                          |
| Character `lastSeenAt`                    | —                                                                                                        | The per-turn writer, when the character leaves the scene; a user scene edit re-derives it. Never edited directly                                                                                                                                                                         |
| Location `parent_location_id`, `unplaced` | Whoever creates it; unplaced when the turns don't place it ([LocationState shape](#locationstate-shape)) | The periodic classifier, when the prose places or moves it; chapter close; the per-turn writer only by reusing an unplaced place in a create. A pass or a close may mark an unplaced place top-level, and so may the per-turn writer when it reuses one for a top-level create. The user |
| Location `condition`                      | Whoever creates it, when the prose shows one                                                             | The per-turn writer, for a place its prompt showed with state; chapter close, for the rest; the user                                                                                                                                                                                     |
| Item `at_location_id`                     | —                                                                                                        | The per-turn writer: cleared when a holder takes the item, set to the current place when it's put down; the user                                                                                                                                                                         |
| Item `condition`                          | The per-turn writer at create                                                                            | The per-turn writer, for an item its prompt showed; chapter close, for the rest; the user                                                                                                                                                                                                |
| Faction `standing`                        | The periodic classifier at create; the wizard and the user                                               | The periodic classifier, on explicit prose; chapter close; the user                                                                                                                                                                                                                      |
| Faction `agenda`                          | The periodic classifier at create; the wizard and the user                                               | Chapter close; the user                                                                                                                                                                                                                                                                  |

**Plot, lore, chapters and entries:**

| Rows                                                                                         | First write                                                                                                                                             | Later writes                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Happenings: `title`, `description`, `category`, `icon`, `occurred_at_entry_id` or `temporal` | The periodic classifier; the user                                                                                                                       | Chapter close, when it merges happenings, writes `title`, `description` and `occurred_at_entry_id` on the kept one, never `category`, `icon` or `temporal`; the user                                                                                                                                                                                                                      |
| Happening `common_knowledge`                                                                 | 0                                                                                                                                                       | Chapter close; the user                                                                                                                                                                                                                                                                                                                                                                   |
| Involvements                                                                                 | The periodic classifier; chapter close, when a merge carries one over to the kept happening; the user                                                   | The user                                                                                                                                                                                                                                                                                                                                                                                  |
| Awareness                                                                                    | The periodic classifier, for a happening it creates or one its prompt lists; chapter close, when a merge creates a pair on the kept happening; the user | Chapter close tunes `decay_resistance`, and on a happening merge keeps the earliest `learned_at_entry_id`, the highest `decay_resistance` (a pin the user set stands), the summed `retrieval_count` and the sources joined, the first whole and each later one only while the joined text stays within 120 characters. Retrieval counts `retrieval_count`; each close resets it. The user |
| Relationships                                                                                | The periodic classifier, one view per fact; the user                                                                                                    | The periodic classifier, on contradicting prose; the user                                                                                                                                                                                                                                                                                                                                 |
| Threads: `title`, `description`, `category`, `icon`, `status`                                | The periodic classifier, `pending` or `active`; the user                                                                                                | The periodic classifier moves `status` on explicit prose. Chapter close merges duplicates, brings descriptions up to date, and resolves or fails stale threads. The user                                                                                                                                                                                                                  |
| Thread `triggered_at_entry_id`, `resolved_at_entry_id`                                       | The periodic classifier                                                                                                                                 | The periodic classifier, on resolution; chapter close, when it resolves or fails a thread. AI-only; a user's thread keeps them null, and a user's change of a thread's status clears `resolved_at_entry_id`                                                                                                                                                                               |
| Lore: `title`, `body`, `category`, `keywords`                                                | Chapter close, always with a body; the wizard and the user                                                                                              | Chapter close extends or corrects a row; the user                                                                                                                                                                                                                                                                                                                                         |
| Thread and lore `injection_mode`, lore `priority` and `tags`                                 | Defaults (`auto`; priority 0); the wizard and the user                                                                                                  | User-only                                                                                                                                                                                                                                                                                                                                                                                 |
| Chapters                                                                                     | Chapter close, at the boundary it picks or the user's                                                                                                   | The user: `title`, `summary`, `theme`, `keywords`                                                                                                                                                                                                                                                                                                                                         |
| `story_entries.chapter_id`                                                                   | Chapter close                                                                                                                                           | —                                                                                                                                                                                                                                                                                                                                                                                         |
| Entry metadata: scene, location, world time, summary, queries                                | The per-turn writer                                                                                                                                     | The user's scene and world-time edits                                                                                                                                                                                                                                                                                                                                                     |
| Entry `metadata.stateReport`                                                                 | The per-turn writer                                                                                                                                     | AI-only, never edited                                                                                                                                                                                                                                                                                                                                                                     |
| `branch_era_flips`                                                                           | The user; the wizard at world time 0                                                                                                                    | User-only: calendar configuration, not narrative                                                                                                                                                                                                                                                                                                                                          |

What a user edit protects, and for how long, is the precedence rule
above: an edit stands against an AI write resting on older prose and
gives way to newer prose. Per-field provenance, for surfacing a stale
field, is parked
([`parked.md → Per-field provenance metadata`](./parked.md#per-field-provenance-metadata-for-entitiesstate)).

### The lead

**Decided:** the lead is per branch, a flag on the character row:
`entities.is_lead`, 0 or 1, default 0, with a `CHECK` allowing 1 only
on a `character` row. What the lead means, and how it relates to mode
and narration, is in
[`principles.md → Mode, lead, and narration`](./ui/principles.md#mode-lead-and-narration--three-orthogonal-concepts).
It isn't in `stories.definition`: two branches can have different
leads, and a story-level id would dangle on a branch without the
character.

**A branch needs a lead** when the story's `mode` is `adventure` or its
`narration` is `first` or `second`; either alone is enough. A creative
third-person story may have none, the omniscient-narrator ensemble
case. The rule is checked where a branch acts, not at the `definition`
boundary: the wizard's Finish refuses a story that needs a lead and has
none, a Story Settings save that makes the story need a lead checks the
current branch, and on a branch
that needs a lead and has none every action that starts a turn refuses
([`principles.md → Composer mode`](./ui/principles.md#composer-mode--send-time-transform-narration-aware)).
A pass or a close runs regardless; its context treats a missing lead
as absent.

**At most one lead per branch, held by the writers.** Three logged
writes touch the flag, each one user group:

- **Set** turns every flagged row on the branch off, then the new lead
  on. The new lead must be an active character on the branch.
- **Unset** turns the lead off. It is offered only when the story
  doesn't need a lead.
- **Deleting the lead** takes the flag with the row. The delete's undo
  record holds the row, flag included, so CTRL-Z restores the lead.

Story creation writes the flag unlogged: the wizard flags its lead's
cast row in the root branch, the floor like the rest of the cast. No
machine writer touches the flag, and none deletes or merges a
character. No unique index backs the rule: redo replays a group
newest-first, only its deletes ahead of the rest, so it would set the
new flag while the old one is still on. Because a set clears every
flagged row, it repairs a double. Every
reader finding two reads the branch as having no lead, and only the
readers outside the render path, the actions and the pipelines, log an
error: a redo reapplies a set one store patch at a time, so a render
path sees both flags on between two patches of a correct redo. A lead
the classifier retires, or one the user stages or retires,
stays the lead; only setting one requires `active`.

**A merge never removes a character the branch's entries name.** A
character is held when it carries the flag or an entry on the branch is
stamped with it (below). The collision dialog fixes a held row as the
one that survives, and the merge refuses a held losing row as the
backstop (`lead-entity`); a pair whose rows are both held can't merge,
and the user renames one or keeps them distinct
([`world.md → Merge`](./ui/screens/world/world.md#merge)). So no merge
moves the flag: a lead kept as the surviving row keeps it, and a
surviving row that isn't the lead stays unflagged. A former lead counts
as the current one does: merged away, it would leave every turn written
under it naming a row that's gone.

**A lead change is a World edit.** Its deltas carry no entry, so
rollback and regenerate sweep a change made after their target, and
CTRL-Z undoes it newest-first
([Survival anchor](#survival-anchor)). A switch's two writes share a
group and a stretch of the log, so every sweep and CTRL-Z reverses
both, and an entry-scoped reversal never reverses an entity create, so
it can't remove a lead's row. One reversal can split a switch: the
closure removing the new lead's row by its create, which only boot
recovery of a failed abort reaches
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
It takes that row's write and leaves the old lead's, and the branch
reads as having no lead, which the refused turn makes visible.

**Each entry records its lead.** A `user_action`, `ai_reply` or
`opening` stamps `metadata.leadId` with the branch's lead as it is
created, and leaves it absent when the branch has none
([Entry metadata shape](#entry-metadata-shape)). A turn's entries take
the lead as the run starts, under the gate; a regenerate, a Retry or a
Save & regenerate stamps the new reply with the lead then, and the
user's action keeps its own stamp; the wizard stamps the opening. An
edit keeps the stamp, a fork copies it, and undo or rollback removes it
with its entry. A stamp naming a deleted character stays, and no name
is kept with it: readers resolve the name, so a rename shows. Since no
merge removes a stamped character, a stamp names a missing row only
after a delete. Readers
of past turns mark where the lead changes
([`architecture.md → System and user halves`](./architecture.md#system-and-user-halves)).

**Readers.** Three reads return the branch's flagged character, or
null with none or two. `resolveLead` (`lib/world/lead.ts`) reads the
entity map the caller holds and logs nothing; the render paths use it.
`resolveLeadLogged`, beside it, logs a double as `pipeline.lead_double`;
the generation and classifier contexts and the chapter metadata and
part calls read through it and hand the lead to templates as `lead`,
null when the branch has none
([`architecture.md → System and user halves`](./architecture.md#system-and-user-halves)).
`readBranchLead` (`lib/db`) reads the table for a caller with no
store, the turn actions and the chapter close (its tasks' lead reads
and `read_turns`, through `readCloseLead`), and logs a double as
`action_layer.branch_lead_double`.
A fork copies entity rows, and its rewind restores the flag as of the
fork entry ([Branch model](#branch-model)), so the branch-copy manifest
needs no row of its own.

### Story identity fields

**Decided:** `stories` gains identity metadata as columns (not inside
the JSON blobs). Columns where the library needs filter/sort/search
access; JSON reserved for shape that doesn't require direct SQL
queries.

- `tags json` — `string[]`. Indexable via `json_each` for
  search/filter. Not shown on library cards (tag phrases are longer
  than chip format tolerates). A stored list that isn't JSON reads as
  no tags, logged: no recovery covers tags, so a missing list is the
  least surprising read, and the story stays listed.
- `cover_asset_id text FK → assets.id` — optional. Cards are
  text-first; covers are a power-user enhancement, rendered in a
  future visual-identity pass.
- `accent_color text` — optional hex. Falls back to mode-derived
  default (Adventure blue, Creative purple) when null.
- `status text` — lifecycle enum `draft | active | archived`,
  mutually exclusive.
  - `draft` is only reachable via wizard save; transitions to
    `active` on wizard completion and is not user-togglable from the
    library afterward.
  - `active ↔ archived` toggle via overflow menu.
  - Drafts cannot be archived (archive action is gated on
    `status='active'`); they can only be completed or deleted.
- `favorite integer` — 0 or 1. Orthogonal to `status` — any status
  can be favorited. Inline star toggle on the library card. Naming
  parallels the per-row `favorite` flag on `vault_calendars`.
- `description text` — freeform user-text slot for the story's
  blurb / log line / running notes. Shown on library cards
  (3-line ellipsis). Not injected into any LLM prompt; purely
  the user's own context surface.
- `last_opened_at integer` — distinct from `updated_at` (which
  reflects any write). Touched when the user navigates into the
  story; drives the default `last-opened` sort on the library.

**Library sort invariant:** `favorite DESC, <chosen_sort_key>` —
favorited stories always float to the top within any filter. Mirrors
the Layer 0 rule for lead-character sort on entity lists.

### Story deletion

**Decided:** deleting a story removes its entire **owned graph** in one
transaction; **referenced/shared resources survive.**

- **Owned (cascades):** all branch-scoped rows across every per-branch table
  (`story_entries`, `entities`, `character_relationships`, `lore`, `threads`,
  `happenings`, `happening_involvements`, `happening_awareness`, `chapters`,
  `branch_era_flips`, `translations`, `probe_captures`, `deltas`,
  `reversal_journals`, `entry_assets`, `pipeline_runs`), plus, by story,
  `pipeline_runs` rows that name no branch and `wizard_sessions`, and the
  `branches` themselves, then the `stories` row. The cascade enumerates **every** table
  even when empty, so future content cannot be orphaned. No DB-level
  `ON DELETE` cascade exists; the action layer deletes child→parent.
- **Referenced (survives):** `vault_calendars` is a shared vault resource —
  a story references a calendar by `definition.calendarSystemId`, it does not
  own it. `assets` are content-addressed binary media shared by reference (see
  [Cleanup on delete — trash-can pattern](#assets-images--future-media)):
  deletion drops the story's own `entry_assets` junction rows and clears its
  own `cover_asset_id` reference only; orphaned blobs are
  reclaimed by the refcount-trashing + boot-sweep GC, not by the story delete,
  and an asset another story still references, a
  [duplicate](#story-duplicate)'s included, keeps its count above zero.
- **No delta rows:** a story delete writes zero `deltas` (it deletes them); the
  operation is a config-table cascade, not a delta-logged domain write.
- **Refused before any write** while a run is registered on the story or any
  of its branches, a turn is pending or its body still runs on one of them
  ([Gate derivation](./generation-pipeline.md#gate-derivation-as-a-selector)),
  a reversal is in progress, or an embedder operation (a swap, a re-index or a
  relabel) holds the story's admission: each would go on writing to rows the
  cascade removes. Read in memory with no await before the batch's post, as
  branch delete reads its gate. A swap marker stored with no operation running
  (an interrupted swap) refuses nothing: it writes nothing, and its vectors go
  with the story.

### Story duplicate

**Decided:** duplicating a story copies one branch, or every branch, into a
new story that keeps no link to the source except shared `assets`. The story
list's Duplicate dialog starts it
([`story-list.md → Duplicate a story`](./ui/screens/story-list/story-list.md#duplicate-a-story)).

- **Ids.** The new story takes a fresh `story_` id and each copied branch a
  fresh `br_` id, since `branches.id` is unique across every story. Every
  other row keeps its id under its new branch id, as at fork
  ([Branch model](#branch-model)), and serialized JSON copies verbatim; the
  branch re-stamping on restore
  ([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay))
  covers payloads that name the source branch.
- **Branch-scoped tables.** Each copied branch copies as it stands, with no
  rewind, per the [manifest's](#branch-model) Duplicate column: every
  `story_entries` row, `system` entries included, so a trailing failure card
  keeps its held text and its Retry; `deltas` and `reversal_journals` whole;
  every `*_vec` row, its `pk` re-synthesized for the new branch.
  `probe_captures` don't copy.
- **`branches` rows.** A fresh id, the source's `name`, `created_at` verbatim
  (the branch navigator orders by it) and `classifier_status` verbatim:
  unlike a fork, a duplicate keeps the trailing system entries the status
  describes. A single-branch duplicate's branch is the new story's root, with
  `parent_branch_id` and `fork_entry_id` null. A full duplicate remaps
  `parent_branch_id` to the copies' ids and keeps `fork_entry_id`, since entry
  ids copy verbatim.
- **`stories` row.** The title comes from the dialog. `description`, `tags`,
  `accent_color`, `cover_asset_id`, `definition` and `settings` copy whole,
  the fields a [per-story export](#backup--export-format) strips included,
  since nothing leaves the setup. `status` is `active`, from an archived
  source too; `favorite` is 0; `created_at` and `updated_at` are now;
  `last_opened_at` is null; `current_branch_id` is the copied branch, or in a
  full duplicate the copy of the source's current branch.
- **Not copied.** `pipeline_runs`, so the history of runs before the copy
  stays with the source, and `wizard_sessions`, since drafts aren't
  duplicated. In-memory records (`deferred`, `pendingClose`, the redo stack)
  don't carry, so the copy starts as after a restart; a close the threshold
  owes is derived and holds.
- **Shared.** `assets` rows, the cover's included; the copied `entry_assets`
  rows point at them. Rows the story references by id outside itself (vault
  calendars, packs, provider profiles) stay references.

**Refused before any write** when the story is a draft; when a copied branch
has an unfinished run (a `pipeline_runs` row with `finished_at` NULL), whose
writes would bake into the copy with no marker to recover them; when a copied
branch's `classifier_status.state` is `'running'`, a hold the copy would
inherit, since a duplicate copies the status verbatim; when an embedder swap is
pending on the story; or when a run is registered on any of its branches, a
turn is pending or its body still runs on one, or a reversal is in progress
(a pending turn's `user_action` lands before its run row, so the copy would
take it with no run to recover).

**One transaction, no lock.** One `runInTransaction` batch of
`INSERT … SELECT`: the `stories` row, then `branches` (parents before
children, level by level, `created_at` within one), then an
`UPDATE stories SET current_branch_id` that points the copy at its current
branch, then each copied branch's tables, its `*_vec` after them. A source that
vanished before the batch ran fails it, as does a full duplicate whose copied
branches all did, and so does a refusal stored after the check: a draft, a
stored swap marker, or an unfinished run or a `running` (or unreadable)
`classifier_status` on a copied branch. So the refusals hold at commit without
a lock. A full duplicate's branches share the batch, so a failure writes
nothing. A fork holds the parent's exclusive write lock because it
plans its rewind outside its transaction; a duplicate plans nothing, and one
batch reads one consistent snapshot of the source. The copy needs the fork's
composite `deltas` key and the same `vec0` self-insert, or its fallback.

**Not undoable.** A duplicate writes no deltas, like a story delete; deleting
the copy is the way back.

### Story settings shape

**Decided:** `stories` carries TWO zod-parsed JSON blobs, split by
lifecycle:

- **`definition`** — definitional content (what the story IS).
  Wizard-authored at story creation; no global default. Edits propagate
  to all branches of the story (definition is story-level, not
  branch-level). It is strictly parsed at story open; corruption has no
  automatic reset path because no valid default can preserve the
  story's defining intent.
- **`settings`** — operational config (how it generates). Copy-at-creation
  from `app_settings.default_story_settings`; story owns its
  values thereafter. Some fields use override-at-render instead
  (models only). An explicit corruption reset repeats the same
  copy-on-create path using the current app-level defaults.

Both are Zod-parsed at load time, but only `settings` has defaults
applied; `definition` is strict and has no fallback (see
[Settings: strict types, defaults at load](./architecture.md#settings-strict-types-defaults-at-load)).
The split mirrors the two-section left rail of the
[Story Settings screen](./ui/screens/story-settings/story-settings.md):
`definition` ↔ Story section, `settings` ↔ Settings section.

**`stories.definition` shape:**

```ts
stories.definition: {
  // Author-relationship
  mode: 'adventure' | 'creative'
  narration: 'first' | 'second' | 'third'
  // The lead is per branch, not here: see "The lead"

  // Substantial prompt content — preset+prose hybrid (see "Genre + tone preset+prose hybrid" below)
  genre: { label: string; promptBody: string }
  tone:  { label: string; promptBody: string }

  // Substantial prompt content — freeform
  setting: string                   // freeform prose; the world / time / place

  // World time — see calendar-systems/spec.md for the primitive
  calendarSystemId: string          // references CalendarSystem.id in the calendar registry
                                    //   (built-ins in code + user-authored in vault_calendars);
                                    //   seeded from app_settings.default_calendar_id at creation
  worldTimeOrigin: TierTuple        // Record<tierName, number> matching the active calendar's tier shape
                                    //   Earth: { year, month, day, hour, minute, second }
                                    //   Shire: { year, month, day }
                                    //   Stardate: { count }
}
```

**The lead isn't here.** It is per branch, a flag on the character
row, and whether a branch needs one follows from `mode` and `narration`
([The lead](#the-lead)).

**`stories.settings` shape (operational only):**

```ts
stories.settings: {
  // Memory — defaults copied from App Settings → Story Defaults at creation.
  // Full design in docs/memory/cadence.md and docs/memory/retrieval.md.
  chapterTokenThreshold: number     // default 24000
  chapterAutoClose: boolean         // auto-close at threshold; off = threshold is guidance only, user wraps manually; default true
  fullChapterInBuffer: boolean      // default false; two-mode axis — true = full current chapter verbatim, false = last partialChapterBuffer entries of current chapter
  partialChapterBuffer: number       // default 10; entries from current chapter when fullChapterInBuffer = false. See docs/memory/cadence.md → User-tunable knobs
  protectedBuffer: number            // default 10; chapter-boundary spillover floor — applies to BOTH modes. If current chapter has fewer entries, fill from previous chapter up to this floor. See docs/memory/cadence.md → User-tunable knobs
  classifierCadence: number          // entries between periodic classifier runs, each chained after the turn that brings it due and holding the gate; checked after each completed turn, so a run can fire up to one entry past it. Cadence-vs-window overlap warning only fires in partial mode (full mode catches up unclassified entries at chapter close)
  classifierContextEntries: number   // default 4, MINIMUM 2; trailing entries the per-turn fallback classifier sees. The floor is the fixed action-plus-reply pair it extracts from — see docs/memory/cadence.md → User-tunable knobs
  piggybackMode: 'on' | 'off'       // the user's switch, for any model; default 'off' until play testing sets one. on = narrative emits structured trailing block; off = separate per-turn classifier pass. See docs/memory/piggyback.md → When piggyback fires
  classifierMentionedPlaces: boolean // default false; the periodic classifier also creates places the prose mentions but the scene doesn't enter. Read once per pass. See docs/memory/classifier.md → Mentioned places
  embeddingBackend: 'provider' | 'local'   // embedding runtime (provider endpoint OR bundled local ONNX); both produce identical retrieval algorithm
  embedding_model_id: string        // canonical embedding model id; copied from app_settings.embedding_model_id at story creation. Locked thereafter unless the user explicitly re-indexes via the model swap UX. Different stories may carry different model ids; vec0 partitions per branch. See docs/memory/retrieval.md → Storage and Model swap UX
  embedding_swap_target?: string    // model id of the in-flight re-index target. Non-null while a stage-then-flip swap is in progress; cleared atomically with the swap's Phase 2 commit. Crash recovery on story open surfaces a resume/cancel prompt when this is set. See docs/memory/retrieval.md → Model swap UX
  embedding_swap_backend?: 'provider' | 'local'  // target's backend, written with the marker. Absent means the target shares the story's current embeddingBackend for compatibility with older interrupted markers
  embedding_swap_provider_id?: string  // target's provider, set alongside embedding_swap_backend='provider'; cleared with the rest of the marker at Phase 2
  embedding_swap_source_dim?: number   // storage family the story reads before Phase 2; lets cancellation distinguish in-place same-dim re-indexing from a same-model-id swap staged into another dim family
  embedding_swap_target_dim?: number   // storage family Phase 1 stages into. Seeded from resolved config and corrected atomically with the first batch if the served dimension differs
  embedding_upgrade_declined?: string  // app-default model id the user declined at the story-open upgrade prompt, or by a committed switch or relabel onto another model. Suppresses that prompt for as long as app_settings.embedding_model_id still equals this value; a default change to any other model lifts it. Optional, so no backfill migration is owed. See docs/memory/retrieval.md → Model swap UX
  embedding_provider_id?: string    // required when embeddingBackend === 'provider'; FK into app_settings.providers[].id picking which provider supplies the embedding endpoint. Distinct from the narrative-side provider routing (a user may run e.g. OpenAI for narrative and a local OpenAI-compatible server for embeddings; only an OpenAI-compatible provider embeds in v1). Null / undefined when embeddingBackend === 'local'.
  retrievalBudgets: {                // per-type token budgets, hard partitions in v1 (no spillover); see docs/memory/retrieval.md → Per-type retrieval budgets
    entities: number
    lore: number
    happenings: number
    threads: number
    chapters: number                 // chapter summaries pool
  }
  keywordRetrieval: {                // keyword pathway behaviour; see docs/memory/retrieval.md → Keyword injection
    mode: 'boost' | 'inject'         // default 'boost' (current shipped behaviour). 'inject' seats keyword-matched lore + entities directly, budgeted
    budgetShare: number              // default 0.5; max share of each per-type budget keyword-injected rows may fill before ranked candidates take the remainder. Starting guess, wants calibration
    scanEntries: number              // default 1; trailing entries scanned for keyword hits in addition to the current user action
    cascade: boolean                 // default false; whether an injected row's own text is rescanned for further hits
    cascadeMaxDepth: number          // default 2; ignored while cascade is false
  }
  effectiveDim?: number              // Matryoshka effective dim — null = use model native dim, <N> = truncate stored vectors and queries to N. Set at story creation; changes only through an embedder swap or re-index, which drops it when the target can't serve it (see docs/memory/retrieval.md → Edge cases). Provider-only (local model is small enough that truncation isn't worth the quality tail). See docs/memory/retrieval.md → Matryoshka effective dim
  probe_mode_active: boolean        // per-story activation of the memory probe. No-op while the effective diagnostics gate, isDiagnosticsEnabled() (app_settings.diagnostics.enabled, or forced on in a development build), is off. Default false. See docs/memory/probe.md and docs/observability.md → Gating model

  // Composer
  composerModesEnabled: boolean     // adventure-only; creative ignores; default true
  composerWrapPov: 'first' | 'third' // how composer modes wrap user input (NOT narration), and the person adventure's next-turn suggestions are written in; default set by mode at creation — 'first' adventure, 'third' creative
  suggestionsEnabled: boolean       // gates next-turn suggestion pane

  // Next-turn suggestions — user-customizable category palette + literal count
  suggestionCount: number           // chips per emission; default 3, range 1-6. Decoupled from #enabled categories: model picks per-slot from the enabled palette
  suggestionCategories: {           // ordered palette; copied at story creation from app_settings.default_suggestion_categories[mode] (sibling field — per-mode shape doesn't fit Partial<StorySettings>)
    id: string                      // stable per-story handle, not necessarily a uuid; DEFAULT_SUGGESTION_CATEGORIES seeds fixed literals (cat_action, cat_dialogue, ...) since uniqueness is only required within one palette
    label: string                   // visible chip overline ("Action", "Confront", user-edited)
    promptHint: string              // prose snippet fed to the suggestion agent for this slot
    color: string                   // curated palette slot key OR a raw custom hex; resolveAccentColor (lib/themes) accepts either, falling back to neutral otherwise. Palette itself is fixed hex, not theme-derived — see docs/ui/foundations/color.md → Curated accent palette
    enabled: boolean                // emission gate; disabled-but-defined entries stay editable in settings
    order: number                   // explicit ordering; user-draggable
  }[]

  // Translation
  translation: {
    enabled: boolean
    targetLanguage: string | null   // ISO 639-1
    granularToggles: {
      narrative: boolean
      entityNames: boolean
      entityDescriptions: boolean
      lore: boolean
      threads: boolean
      happenings: boolean
      chapterMeta: boolean
    }
  }

  // Models — override-at-render pattern. Keys are agent ids drawn from the
  // assignments registry (single source of truth, evolves over time);
  // narrative is the always-present storyteller slot. Each override is a
  // provider-qualified ref: a bare model id cannot say which provider serves
  // it, and running it on the app's default provider silently picked the wrong
  // one. An override also carries its own call settings (ModelSettings, see
  // App settings storage), owned by the story: picking a model where a slot has
  // no override copies the settings the slot resolves to then, limited to the
  // slot's fields. Image generation is deferred past v1 — `imageGen` returns
  // when the feature lands. `memory-compaction` was dropped — chapter-close
  // lore-mgmt subsumes its role per the cadence stratification; see
  // docs/memory/chapter-close.md.
  models: {
    narrative?: ModelOverride   // optional override; absent = resolve through assignments[agentId] → the profile
    classifier?: ModelOverride
    translation?: ModelOverride
    suggestion?: ModelOverride
    'lore-mgmt'?: ModelOverride  // kebab-case agent ids match the UI labels in app-settings + story-settings Models tabs
    retrieval?: ModelOverride    // auto-mode injection fallback consumer — LLM call to resolve marginal embedding+keyword candidates with injection_mode='auto'
  }

  // Pack
  activePackId: string | null
  packVariables: Record<string, unknown>  // values keyed by variable name; zod-validated per active pack's declared schema
}
```

`compactionDetail` (a freeform user prose directive on the prior
schema) is **dropped** in this design pass. The original
"memory-compaction agent" it directed no longer exists — chapter-close
lore-mgmt subsumes its role per
[docs/memory/chapter-close.md](./memory/chapter-close.md). Power
users can author packs that bias prompts more rigorously than a
one-line soft hint.

#### Genre + tone preset+prose hybrid

Both `genre` and `tone` carry the same shape: a short `label` (used
in chrome — library-card overline, etc.) and a multi-paragraph
`promptBody` (substantial prose injected into generation context).
Wizard selection is **preset-driven** with snapshot copy:

- User picks from a bundled preset catalog (Hard sci-fi / Cozy
  fantasy / Noir / …); the preset's `displayName` copies into
  `label`, the preset's `promptBody` copies into `promptBody`.
- User can edit either freely afterward.
- **Fire-and-forget** — no preset id stored on the story. App
  updates that change the bundled preset don't propagate to existing
  stories. Mirrors the calendar-clone pattern (see
  [Vault content storage](#vault-content-storage)).
- **No-preset path:** preset selection is optional; user can skip
  and author label + prose from scratch.

Preset catalog lives in code (bundled JSON). Entry count is not
pinned here: the catalog is additive, fire-and-forget data with no
contract surface, so it grows without a spec change.
User-authored presets in Vault are deferred —
[Vault content types for genre / tone / setting templates](./parked.md#vault-content-types-for-genre--tone--setting-templates)
captures the post-v1 path.

#### Why two JSON columns, not promoting to columns

Each definitional compound field (`genre`, `tone`, `worldTimeOrigin`)
needs a JSON-typed column anyway — promoting to columns yields no
query benefit and adds schema rigidity for every future definitional
addition. JSON keeps the shape additive. The library-card genre
overline reads `definition.genre.label` via `json_extract`;
performance is fine for thousands of stories, and an indexed
expression solves any future scale.

The previous single-`settings` shape semantically overloaded "settings"
to mean both definitional content and operational config. The split
disentangles them and matches the UI's two-section structure.

**Scope policy — two patterns for global vs story.**

1. **Copy-at-creation** (operational + UX prefs — `stories.settings`).
   App Settings exposes a **"Story Defaults"** section holding the
   `settings` field shape (the underlying schema field is
   `app_settings.default_story_settings`; the UI label is "Story
   Defaults"). On story creation the current globals are copied into
   the new story's `settings`. After creation, the story owns its
   values; changing the global default does NOT propagate to existing
   stories. The stored column is a **true partial**: only
   explicitly-written keys persist, and an absent key falls back to
   the current code default (`STORY_SETTINGS_DEFAULTS`) at copy
   time — so an app upgrade that changes a default reaches the
   untouched keys of future stories. The parse must preserve that
   partiality (`storySettingsPartialSchema`; a plain `.partial()`
   fires the inner `.default()`s and would freeze today's values as
   if user-chosen).
2. **Override-at-render** (`settings.models` only). Fields are
   optional; absent means "resolve the agent through the App Settings
   profile chain at render time" — `assignments[agentId] → profile.modelRef`.
   Changing the global profile / assignment propagates to every
   un-overridden story. The UX difference (Models' dashed-italic "App
   default: X" sentinel vs copy-at-creation fields showing a concrete
   value) derives directly from this pattern split. Unresolved
   agents pre-flight-error at generation time. A present override pins
   both its model and its call settings: the settings start as a copy of
   what the slot resolved to when the override was made, and a later
   profile edit doesn't reach them. An override names its
   provider; deleting that provider leaves the override in place and it
   fails `override-provider-missing` at pre-flight until cleared or
   re-picked on the Models tab, which keeps its settings.

Most operational fields seed from `app_settings.default_story_settings`;
a few — `default_provider_id`, `default_calendar_id` — sit as
top-level sibling fields on `app_settings` because they're single-id
pointers into a registry rather than full state copies. Same
copy-at-creation semantics; just a different source path.

**`stories.definition` follows neither pattern** — every field is
wizard-authored per story; no global default exists. Definitional
fields are `definition`'s entire scope by construction.

**`stories.definition` fields are NOT translation targets.** The
substantial prose in `genre.promptBody` / `tone.promptBody` /
`setting` is user-typed source-language input consumed by the AI
during generation; it's not AI-output displayed in different UI
languages. The [translations](#translation) table targets user-facing
in-story content (both AI output and the user's own action text), not
author-input config.

**Narration vs composer wrap POV — orthogonal axes, often confused.**
`narration` governs how the AI writes prose (`first | second | third`
person). `composerWrapPov` governs how the composer's lazy-input modes
(Do/Say/Think) wrap user text into sendable form, and the person
adventure's next-turn suggestions are written in. These are distinct:
second-person narration doesn't imply wrapping user input as "You
reach for..." — that would produce nonsense. Composer wrap POV is
restricted to `first | third` (second not offered); narration has all
three.

### App settings storage

**Decided:** global app config lives in a single-row `app_settings`
table keyed on `id = 'singleton'`. Heavy use of JSON columns;
schema can normalize into per-domain tables later if a real reason
emerges. For v1 the JSON-blob approach trades schema rigour for
fewer migrations during the rapid-iteration period.

**Provider instances — multi-instance, user-managed.**

```ts
app_settings.providers: Array<{
  id: string                                 // stable UUID per instance
  type: 'anthropic' | 'openai' | 'google' | 'openrouter' | 'nanogpt' | 'nvidia-nim' | 'openai-compatible'
  displayName: string                        // user-chosen; e.g. 'Anthropic (work)'
  apiKey: string                             // printable ASCII and tab only, as customHeaders values are, since most types send it in a header; edge spaces are kept as typed. See encryption note below
  endpoint?: string                          // override default; required for openai-compatible
  customHeaders?: Record<string, string>     // header name → value, sent on every call to this provider (catalog fetch, Test, generation, embedding) over the app's fixed headers, so a name the user sets wins. Names are valid HTTP header names, non-empty and unique ignoring case, and none a browser request drops without an error (the Fetch spec's forbidden request-header names, any starting Proxy- or Sec-, User-Agent and Access-Control-Request-Private-Network, ignoring case), refused on both platforms since desktop would send every call without it, nor `__proto__`, which the record parse drops. Values are printable ASCII, tab allowed. Saved whole, never merged key by key, so a deleted header stays deleted. Values are redacted in diagnostics by header name; see docs/observability.md → Header redaction
  embedBatchTokenLimit?: number              // positive integer; max estimated o200k_base tokens packed into one provider embedding HTTP request (unset = 64,000; requests also cap at 96 rows). User-authored: survives catalog refreshes and endpoint edits; orthogonal to per-model maxInputTokens. See docs/memory/model-management.md → Embed failure is blocking
  favoriteModelIds: string[]                 // user's working set; floats to top of selectors
  cachedModels?: Array<{                     // result of /models fetch + native embeddingDim probe; detected/probed facts only, never a user's choice (those live in capabilityOverrides). A refresh keeps the fetched ids plus stored entries for customModelIds. Wiped (with cachedAt) when the provider's normalized endpoint changes; removing a custom id drops that id's entry when it carries no listed flag. Survives offline restarts otherwise. See docs/architecture.md → Detection for what each provider type publishes
    id: string
    listed?: true                            // set by a catalog fetch on each id it listed, a custom id among them; every landed refresh sets it afresh, so a custom id's kept entry and a probe-appended one carry none. A fetched list (Reset to defaults below) is cachedAt set plus at least one flagged entry; an entry stored before the flag reads as unknown until the next refresh
    capabilities?: {
      reasoning?: boolean                    // detected where the type's catalog publishes it (Anthropic, Google, OpenRouter, NanoGPT)
      structuredOutput?: boolean             // detected where the type's catalog publishes it (Anthropic, OpenRouter, NanoGPT)
      toolCalling?: boolean                  // model takes native tool calls; chapter close's agent refuses a model flagged off and runs on an unknown one. Detected where a catalog publishes it (OpenRouter's supported_parameters, NanoGPT's capabilities, Mistral's capabilities.function_calling): a fresh value replaces it, false included, a fetch without one keeps it on the same endpoint. See docs/architecture.md → Detection and docs/memory/chapter-close.md → Tool calling
      embedding?: boolean                    // model serves the provider's embedding endpoint; drives the Providers-tab Embedding models split and the Memory-tab embedder picker. Detected from the /embed/i id pattern alone (no catalog publishes it); a fetch without it keeps it on the same endpoint; user-overridable via capabilityOverrides
      embeddingDim?: number                  // positive native output dimension, persisted from a successful native-dimension probe when this model is selected or probed; a probe appends an entry the cache lacks and never sets the listed flag; probed server fact only, never user-overridden. Same-endpoint /models refreshes preserve probed embeddingDim for customModelIds; endpoint edits and `Clear model cache` wipe it
      matryoshkaSupported?: boolean          // detected model support for Matryoshka representation truncation (rarely published; user assertions live in capabilityOverrides). See docs/memory/retrieval.md → Matryoshka effective dim
      matryoshkaDims?: number[]              // detected positive-integer dim ladder (e.g., [256, 512, 1024, 1536, 2048]); no fabricated fallback ladder. Consumers filter strictly < embeddingDim; Custom… accepts 1 ≤ N < embeddingDim.
      contextWindow?: number                 // generation window as the server published it (max_model_len or meta.n_ctx on OpenAI-compatible types, Anthropic's max_input_tokens, Google's inputTokenLimit, OpenRouter's and NanoGPT's context_length). Detected only: a fresh value replaces it, a fetch without one keeps it on the same endpoint, and `Clear detected` removes it. See docs/architecture.md → Model context window
    }
  }>
  customModelIds?: string[]                  // user-added model ids (custom OpenAI-compatible deployments, fine-tunes, or a listed id added under Text models to move it out of Embedding models). Picker walks cachedModels + customModelIds; user overrides in contextWindowOverrides and capabilityOverrides apply identically to listed and custom ids.
  contextWindowOverrides?: Record<string, number>  // user-set generation window per model id, listed or custom; wins over detected contextWindow and survives catalog refresh and endpoint edits. The writers refuse a `__proto__` id here and in capabilityOverrides, a key the record parse drops
  capabilityOverrides?: Record<string, {     // user-set capability overrides per model id, listed or custom; wins over cachedModels[].capabilities via resolveModelCapabilities and survives catalog refresh and endpoint edits. Explicit `false` disables a detected-on flag (absent key = inherit detected; empty per-model objects are pruned).
    reasoning?: boolean
    structuredOutput?: boolean
    toolCalling?: boolean
    embedding?: boolean
    matryoshkaSupported?: boolean            // user-asserted MRL support (edited via the 🪆 Popover/Sheet); disabling also clears user matryoshkaDims
    matryoshkaDims?: number[]                // positive integers (deduplicated, sorted ascending; required ≥ 1 rung when enabling Matryoshka, strictly < embeddingDim once probed)
    maxInputTokens?: number                  // embedder input window; user-supplied only. See docs/memory/retrieval.md → Capability flags — provider-side
  }>
  cachedAt?: number                          // last successful /models fetch timestamp; cleared with cachedModels on endpoint change or `Clear model cache`
}>
```

`app_settings.default_provider_id` references one of the above; the
default seeds Narrative profile creation and "Reset to defaults"
actions across the rest of the app. The first provider added becomes
the default when none is set.

**Profiles — narrative + agents.**

```ts
// The call settings a profile and a story's model override share.
type ModelSettings = {
  temperature?: number                       // 0-2 (provider-dependent; Anthropic caps at 1, OpenAI/Google allow 2)
  maxOutput?: number                         // a positive whole number
  reasoning?: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'  // effort level; unset = the provider's default, no field sent; 'none' is sent. Not sent at all to a model whose reasoning capability resolves false
  timeout?: number                           // seconds per attempt; unset = no limit on narrative streams, 300 s per attempt on agent calls
  structuredOutput?: 'auto' | 'force-on' | 'force-off'  // agents only; a stored 'force-off' behaves as 'auto'. See docs/architecture.md → Structured output
  closeConversation?: 'split' | 'single'     // agents only; chapter close's shape, default split. See docs/memory/chapter-close.md → Conversations
  closeTools?: 'separate' | 'shared'         // agents only; default separate; has no effect under closeConversation 'single'
  customJson?: Record<string, unknown>       // advanced — deep merge over the constructed body, reserved paths dropped (patterns/model-settings.md → Fields)
}

app_settings.profiles: Array<{
  id: string                                 // stable UUID
  kind: 'narrative' | 'agent'                // narrative is special-cased: always present, undeletable; the defaults hold one with no model, and a stored row without one gains it before the settings load
  name: string                               // 'Narrative' / 'Fast tasks' / 'Heavy reasoning' / etc. Unique among the profiles, compared trimmed and ignoring case; every writer refuses a clash, nothing written (see below)
  description?: string                       // user-authored, agent profiles only
  modelRef?: { providerId: string; modelId: string }  // composite — disambiguates same modelId across providers. Unset until a model is picked; a call resolving to a profile without one fails `no-model-selected` at pre-flight
} & ModelSettings>

// A story's override (stories.settings.models[slot]), flat where a profile nests modelRef.
// It holds only its slot's fields: a narrative override the narrative profile's,
// an agent override adds structuredOutput, a lore-mgmt override the close switches.
type ModelOverride = { providerId: string; modelId: string } & ModelSettings
```

An unset field means the same on both owners: the call's own fallback
applies (a close step's or the boundary call's 16,384-token output cap,
an agent call's 300 s per-attempt timeout, otherwise the provider's
default). The fields, controls and
per-slot rules are
[`patterns/model-settings.md`](./ui/patterns/model-settings.md).

`modelRef` is a composite `{ providerId, modelId }` rather than a
bare model id string — the same model id can exist on multiple
provider instances (e.g. two Anthropic keys, two OpenAI-compatible
endpoints). The composite resolves unambiguously.

A profile's `name` is unique among the profiles, compared trimmed and
ignoring case: the Assignments dropdown lists profiles by name, and
the defaults seed resolves its matrix by name. Each writer that sets
one (create, duplicate, a Save's rename) refuses a clash inside its
own transaction, against the stored row, so two writes from stale
views can't both land one name; the defaults seed throws on an entry
that repeats one. The SQL comparison folds ASCII case only, so two
names differing only in non-ASCII case can still land from a stale
view, a known limit parked in
[`parked.md`](./parked.md#a-profile-name-differing-only-by-non-ascii-case-can-land-from-a-stale-view).

**Assignments — which profile each agent uses.**

```ts
app_settings.assignments: Record<AgentId, string>  // agentId → profile.id
```

The `AgentId` registry is the single source of truth for which
agents exist. v1 ships:
`classifier | translation | suggestion | lore-mgmt | retrieval | wizard-assist`.
Narrative is not an agent — it's the storyteller, always wired to
the `kind: 'narrative'` profile, no assignment slot needed.

`wizard-assist` backs all AI calls fired from the
[Story creation wizard](./ui/screens/wizard/wizard.md) (title chips,
description / genre / tone / setting / opening prose, cast and lore
list suggestions). One agent serves the whole wizard surface;
splitting per-call-shape is a parked concern (see
[parked.md → Wizard-assist agent profile splitting](./parked.md#wizard-assist-agent-profile-splitting)).

**Reset-to-defaults seed map — code constant, not stored.**

Onboarding's initial seed and the App Settings · Profiles `Reset to
defaults` action both source from a baked-in code constant indexed
by `(providerType, role)`:

```ts
// Derived from ModelSettings, so a settings field change reaches it with no edit.
// The narrative entry seeds only its slot's fields: an agent-only one (structuredOutput) drops.
type RoleDefaults = { modelId: string } & ModelSettings

type ProviderTypeDefaults = {
  narrative: RoleDefaults // seeds the narrative profile
  agentProfiles: Array<{
    // seeds the agent profile set
    name: string // e.g. 'Fast tasks'
    description: string
    defaults: RoleDefaults
  }>
  defaultAssignments: Partial<Record<AgentId, string>>
  // agentId → profile NAME from the
  // seeded set above; resolved to
  // generated UUIDs at seed time
}

const PROVIDER_DEFAULTS: Partial<Record<ProviderType, ProviderTypeDefaults>>
```

Runtime resolution for an agent's model never consults this
constant — it walks `stories.settings.models[agentId]` (override, a
provider-qualified ref) → `profile.modelRef` via
`assignments[agentId]`.
For narrative the chain is just `narrative_profile.modelRef`. The
constant only fires at seed-time and on user-triggered `Reset to
defaults` — it has no presence in the hot render path.

**Reset-to-defaults semantics.** Look up
`PROVIDER_DEFAULTS[providers[default_provider_id].type]`:

- **Found.** Replace `app_settings.profiles[]` with the seeded
  narrative + agent profiles (fresh UUIDs at seed time). Replace
  `app_settings.assignments` with the seeded matrix (profile-name
  → newly-generated id resolution). A role whose default model is
  absent from the provider's fetched list, and not among its custom
  ids (which count as listed), seeds that profile without a model
  rather than pointing at a model that isn't there. An empty
  list is unknown, not wrong: only a list a catalog fetch stored
  (`cachedAt` set, and at least one cached model the fetch flagged
  `listed`) can show a model absent, so after `Clear model cache` or an
  endpoint change the defaults seed as written.
- **Undefined** (e.g. `openai-compatible`, where the right model
  varies per deployment), **or no default provider set**. `profiles[]`
  becomes a single empty narrative profile (no `modelRef`, default
  params blank).
  `assignments` becomes an empty Record. The standard broken-state
  vocabulary surfaces at next fire time — profile cards render
  warning trim, agent rows show `⚠ No profile assigned`, and the story
  list's profile-errors banner aggregates
  ([`app-settings.md → Per-profile error states`](./ui/screens/app-settings/app-settings.md#per-profile-error-states)).

`Reset to defaults` is a single page-level action on App Settings ·
Profiles (not per-section), gated behind an AlertDialog confirm —
it wipes any user-added agent profiles plus the entire assignment
matrix, not just a single field.

**Why a code constant, not stored data.** The defaults track
provider-recommended models, which evolve as providers ship new
models. Tracking them as code lets the recommendation set update
with a release rather than a data migration. The user's stored
state (`profiles[]`, `assignments`) snapshots whatever the constant
returned at seed-time; subsequent constant updates don't propagate
to already-seeded users — explicit `Reset to defaults` is the
re-seed path.

**Story Defaults (`default_story_settings`) — copy-at-creation source.**

```ts
app_settings.default_story_settings: Partial<StorySettings>
```

Mirrors the operational
[`stories.settings`](#story-settings-shape) shape — chapter threshold,
auto-close, protected buffer + partial chapter buffer, translation
block, composer prefs, suggestions toggle, `suggestionCount`. On story creation these copy
into the new `stories.settings`; the story owns its values thereafter.
The per-mode `suggestionCategories` palette doesn't fit
`Partial<StorySettings>` (story-side is a flat array, default-side
needs adventure / creative branches) so it lives on
`app_settings.default_suggestion_categories` as a sibling field
(see below). Definitional fields (those in `stories.definition` —
`mode`, `narration`, `genre`, `tone`, `setting`,
`calendarSystemId`, `worldTimeOrigin`) are absent from this default
shape — they're wizard-authored per story with no global default.

**Default calendar pointer.**

```ts
app_settings.default_calendar_id: string | null // seeds new stories' calendarSystemId
```

A single-id pointer into the merged calendar registry. It is `null`
at first init (`vault_calendars` starts empty), and **`null` means
"follow the built-in code default (`DEFAULT_CALENDAR_ID = 'earth-gregorian'`)"** —
never "unset" and never requiring an explicit pick. Every consumer
(App Settings → Story Defaults → Calendar, the Story Creation Wizard,
and the Vault → Calendars `⭐ default` badge) resolves
`default_calendar_id ?? DEFAULT_CALENDAR_ID`, falling back again to
`DEFAULT_CALENDAR_ID` if a pointed custom calendar was later deleted.
Calendar definitions themselves live in
[`vault_calendars`](#vault-content-storage)
(user-authored) + code (built-ins) — Vault content storage is
documented in its own decision section below.

**Chapter-close lore create cap (app-only).**

```ts
app_settings.close_lore_create_cap: number // integer 0..20, NOT NULL DEFAULT 3
```

App-wide hard cap on landed `create_lore` calls per chapter close
(across all parts of the close), persisted as a constant-default
SQLite column so `ALTER TABLE ... ADD ... NOT NULL` stays valid on
already-seeded singletons. Changes take effect immediately on the next
chapter close across all stories; each close snapshots the value at
close start so mid-close edits do not shift the cap between parts. `0`
disables automatic lore creation while still permitting `update_lore`
on existing rows
([`chapter-close.md → 3a`](./memory/chapter-close.md#3a--lore-creation)).

**Default suggestion categories (per-mode).**

```ts
app_settings.default_suggestion_categories: {
  adventure: SuggestionCategory[]   // shape per stories.settings.suggestionCategories
  creative: SuggestionCategory[]
}
```

Per-mode dict; sibling field on `app_settings` rather than nested
inside `default_story_settings` because the per-mode shape doesn't
fit `Partial<StorySettings>` (`stories.settings.suggestionCategories`
is a flat array — the story's mode is fixed at creation and only
the mode-matched default applies). Same placement rationale as
`default_calendar_id`. Bundled curated initial values ship in code
(genre/tone-preset-style JSON catalog); user-editable in App Settings
→ Story Defaults → Suggestion categories. Editor lives in
[`story-settings.md → Suggestion categories`](./ui/screens/story-settings/story-settings.md#suggestion-categories);
emission and edge cases in
[`reader-composer.md → Next-turn suggestions`](./ui/screens/reader-composer/reader-composer.md#next-turn-suggestions).

**Why one table, not several.** Providers, profiles, and
assignments form one tightly-coupled config envelope — they're
edited together, deleted together (uninstall = drop the row), and
queried together at app open. Splitting into per-domain tables
would mean three INSERTs / three loads / three sync points for
zero query benefit (no JOIN ever runs against this data — it's
loaded once into Zustand at boot).

**Encryption at rest — deferred.** API keys live unencrypted in
the `providers[].apiKey` JSON. v1 is local with no network
exposure of the DB; the threat model that justifies encryption
hasn't materialized. Tracked in
[parked.md](./parked.md#encryption-at-rest-for-provider-keys).

**Provider / profile deletion semantics.** Deliberate divergence
from the calendar precedent below: providers and profiles are
infrastructure plumbing (which endpoint a call hits, which
parameter envelope a call uses), not data that shapes persistent
story content. Deletion is permitted unless it removes an active
default; dangling references stay as data and surface as visible
errors at next use. No silent re-pointing, no cascade-deletes of
dependent rows, no fallback chains.

**Provider deletion is blocked** when any active embedder pointer
or the app-level narrative default points at it. Specifically:

- Provider equals `default_provider_id`.
- Provider equals `app_settings.embedding_provider_id` AND
  `default_story_settings.embeddingBackend` is `'provider'` (an absent
  key reads as `'local'`).
- Any non-draft story (`active` or `archived`) has
  `settings.embedding_provider_id` matching the provider AND
  `settings.embeddingBackend === 'provider'`. Per-story embedder is
  load-bearing data: the story's vec0 vectors were produced by this
  embedder, and the runtime needs the same embedder to query them. The
  user runs [Model swap UX](./memory/retrieval.md#model-swap-ux) on each
  affected story before the delete is permitted, surfacing the re-index
  cost where the user already expects it. An interrupted swap marker
  whose `embedding_swap_provider_id` alone targets this provider does
  not block deletion: the story's source vectors remain intact on its
  active embedder, and `SwapResumeDialog` already pre-flights and allows
  cancelling the switch cleanly. A swap's final write refuses a provider
  no longer stored, in the same batch, so a delete landing mid-swap
  leaves the marker for that pre-flight to cancel. Wizard Finish's
  creation batch refuses it the same way when the new story names it,
  leaving the draft intact; so does a relabel onto it, a settings
  repair that copies the app's embedder onto a story, and the app
  embedder pick's commit
  ([`app-settings.md → Memory`](./ui/screens/app-settings/app-settings.md#memory)),
  which refuses a provider removed, or whose endpoint or dimension
  moved, while its probe ran.

The user changes the relevant defaults first, then retries. The
`providers[].length ≥ 1` invariant falls out for free —
`default_provider_id` always points into `providers[]`, and the
pointed-at provider can't be deleted.

**Profile deletion is blocked** when `kind === 'narrative'`
(already enforced — the narrative profile is structurally required).
Agent profiles are deletable.

**On a permitted delete**, the row vanishes from
`app_settings.providers[]` / `app_settings.profiles[]`. References
to its id stay intact:

- `profiles[].modelRef.providerId` matching a deleted provider →
  left as-is; profile errors at next LLM-call time.
- `assignments[agentId]` matching a deleted profile → key removed
  (assignment unset). Agent has no profile assigned; errors at next
  fire time. **No fallback to the narrative profile** — the user
  unassigned explicitly and gets to see the agent is unconfigured.

Per-story model overrides (`stories.settings.models[agentId]`) are
provider-qualified `{ providerId, modelId }` refs carrying their own
call settings. Before a permitted provider delete commits, the
confirm-with-impact dialog inspects non-draft stories (`active` and
`archived`) in the same single scan used by the embedder blocker and
counts and names affected stories (up to 3 titles in recency order,
`+<K> more` for any remainder) alongside affected profiles
([`app-settings.md → Provider menu`](./ui/screens/app-settings/app-settings.md#provider-menu-)).
Deleting the provider one names leaves the override in place: it fails
`override-provider-missing` at pre-flight and shows as a broken row on
the Models tab until the user clears or re-picks it; a re-pick keeps
its settings. The kind is
distinct from the chain's `provider-missing` so the reader's fix action
can route to the story rather than to a healthy App Settings chain. Model-catalog
freshness is separate from this design: a model the provider's fetched list no longer holds is marked on its
own picker, a profile's card or an override's row
([`provider-model-picker.md → Trigger`](./ui/patterns/provider-model-picker.md#trigger)),
and profiles so marked count toward the story list's profile-errors
banner.

Resolver-time failure shape and the pre-flight validation that
catches these before any LLM call fires are documented in
[`generation-pipeline.md → Config pre-flight validation`](./generation-pipeline.md#config-pre-flight-validation);
the visible-error contract in the reader (system entries) is in
[`reader-composer.md → Error surface`](./ui/screens/reader-composer/reader-composer.md#error-surface--system-entries-vs-persistent-state-pill).

### Vault content storage

**Decided:** non-story user content (calendars, future packs,
scenarios, character templates) lives in **per-type top-level
tables** prefixed with `vault_` — `vault_calendars` ships in v1;
`vault_packs`, `vault_scenarios`, `vault_character_templates` etc.
land when those features ship. Vault is the unified UI surface that
will browse and edit these in one place; storage stays per-type.

**`vault_calendars`** holds user-authored CalendarSystem definitions
(clones of built-ins, plus from-scratch entries when L3 lands).
Built-ins continue to live in code (or repo JSON loaded at boot)
and are merged with `vault_calendars` rows into one in-memory
`Map<id, CalendarSystem>` at app init. Stories reference calendars
by id; resolver does direct lookup against the merged registry.
Built-in ids (`'earth-gregorian'`) are stable strings; clone ids are
UUIDs — disjoint by construction, no precedence rule needed.

`app_settings.default_calendar_id` is a single-id pointer into the
merged registry — parallel to `default_provider_id`. The pointer
stays on `app_settings` since it's a global default, not registry
content.

**Favorite is a per-row flag** on `vault_calendars`, not a separate
app-level array. Surfaced as a `★`/`☆` toggle on Vault cards and
calendar pickers; sorts favorited rows above non-favorited ones.
Built-ins live in code so they have no row to carry the flag —
favoriting a built-in requires cloning it first (the resulting
`vault_calendars` row is the favoritable artifact). Acceptable
constraint: the workflow that prompts a "I want this favorited" is
also the workflow that prompts "I want to tweak its label or
displayFormat," so the clone step has independent value.

**Cloning a built-in** copies its definition to a new
`vault_calendars` row with a new UUID and the original preset name
copied verbatim. The `built-in` / `custom` chip in the editor UI
is the type indicator — no suffix is baked into the name. The
original built-in is never mutated; the clone is fully independent
from creation onward.

**Vault content deletion** is blocked when any story references the
content's id; otherwise allowed. Calendars set this stricter
precedent in v1. Provider/profile deletion is deliberately softer
— see
[App settings storage → Provider / profile deletion semantics](#app-settings-storage).

**Why per-type, not polymorphic.** Future Vault content types have
unrelated schemas — packs hold prompt template strings + variables,
scenarios are whatever shape lands, character templates are a
subset of entity state. Forcing them through one row shape
(`vault_items` with `kind` discriminator + JSON body) is premature
with only one type in flight. The unification question earns its
weight when ≥2 content types ship and we can validate against
actual schema overlap. Tracked in
[`parked.md`](./parked.md#vault-content-storage-pattern).

**Vault UI** is deferred per [`ui/README.md`](./ui/README.md); v1
surfaces the calendar editor as the first sub-wireframe under a
Vault parent (placeholder shell), with the broader Vault
navigation landing later.

### Entry metadata shape

**Decided:** `story_entries.metadata` is the per-entry JSON blob for
structured classifier/pipeline output alongside the raw `content`.
Distinct from `content` because it's structured, typed, and
delta-logged. Shape:

```ts
story_entries.metadata: {
  // Generation provenance (AI entries only)
  tokens?: {                        // the narrative call's counts, as the provider reported them
    prompt: number, completion: number, reasoning?: number
    cacheRead?: number              // input tokens served from the provider's cache; absent when it reported no cache figure, never 0 for one it didn't send
    cacheWrite?: number             // input tokens written to its cache (Anthropic, OpenRouter); absent likewise
  }
  promptSections?: PromptSections   // the narrative call's prompt by section; authored, never inherited. See "Prompt sections" below
  classifierCall?: {                // the fallback classifier, when it ran on this turn and returned; authored, never inherited
    tokens?: { prompt: number, completion: number, reasoning?: number, cacheRead?: number, cacheWrite?: number }  // as `tokens` above
    promptSections: PromptSections
  }
  model?: string
  generationTimingMs?: number
  reasoning?: string                // persisted reasoning text from providers that expose it; mirrors `tokens.reasoning` (the count). Optional — undefined when the provider doesn't surface reasoning.
  reasoningEstimate?: number        // o200k count of the streamed reasoning, written only when the provider reported no reasoning figure (or 0 beside streamed reasoning); authored, never inherited. See "Reasoning text persistence" below
  cutOff?:                          // this reply ended early inside the prose; authored, never inherited. See "Cut-off mark" below
    | {
        cause: 'max-output'
        outputTokens?: number       // as the provider reported
        limit: number               // the max output the call sent
        fromOverride?: true         // the call's settings came from the story's narrative override, not the profile; absent = the profile
      }
    | {
        cause: 'window'
        outputTokens?: number
        limit: number               // the model's window
        modelRef?: { providerId: string; modelId: string }  // the provider and model whose window was reached, routing `Set window` across restarts; absent on pre-M7.1 entries
        fromOverride?: true         // tolerated on pre-M7.1 rows only; the writer omits it
      }
    | {
        cause: 'unknown'            // no limit the call knew of was reached
        outputTokens?: number
        maxOutput?: number          // the max output the call sent, which the reply fell short of; absent when it sent none
        fromOverride?: true         // as above
      }
    | {
        cause: 'interrupted' | 'content-filter'  // no finish signal arrived, or a filter stopped it
        outputTokens?: number
      }
  injectedHappenings?: string[]     // the happenings the ranker seated in this turn's prompt; authored, never inherited, absent when it seated none. The periodic classifier lists them (memory/classifier.md#what-the-classifier-reads)

  // The lead — every user_action, ai_reply and opening
  leadId?: string                   // the branch's lead when this entry was created; absent when it had none. Authored, never inherited, untouched by an edit. See "The lead"

  // Scene presence — classifier-authored, user-editable
  sceneEntities: string[]           // entity IDs present in this entry's scene (characters + items)
  currentLocationId: string | null  // location entity that IS the current scene; singleton

  // In-world time — classifier-authored, user-editable
  worldTime: number                 // physical seconds since story start; calendar-uniform. Storage invariant: ≥ 0. Classifier writes are monotonically non-decreasing (delta ≥ 0 hard); user manual edits may produce non-monotonic sequences which the UI flags and consumers tolerate. See "In-world time tracking" below.

  // Narrative digest — piggyback/classifier-authored, one sentence
  summary?: string                  // one sentence; the NEXT turn's Q3 retrieval query (memory/retrieval.md#q3-piggyback-summary); absent on parse failure or restart is fine
  retrievalQueries?: string[]       // up to 3; context the model asks to have retrieved NEXT turn (memory/retrieval.md#q4-classifier-emitted-queries). Never inherited — a stale query is worse than none

  // What THIS turn's generation reported — authored, never inherited. Absent means this entry reported nothing.
  stateReport?: {
    layer: 'piggyback_tagged_block' | 'per_turn_classifier'  // which agent ultimately supplied the fields above; last writer wins
    sceneEntities?: string[]         // as emitted, post-substitution
    currentLocation?: string         // as emitted; NOT nullable — a null the model sends for it is read as omitted before the parse, and a leaf may not stack optional over nullable, see [Entry mutability & rollback](#entry-mutability--rollback)
    worldTimeDelta?: number          // seconds, as emitted before clamping
    worldTimeDeltaApplied?: number   // what apply.ts actually added to worldTime; absent when nothing was applied
    currentLocationRejected?: true   // apply.ts refused the emitted id (or a fallback's new-item handle); absent otherwise, never false
    visualChanges?: { id: string; type: VisualChangeType; text: string }[]
    conditions?: { id: string; text: string; rejected?: true }[]   // a place's or an item's condition, as emitted; rejected set when apply.ts refused it (its id isn't a place or item the prompt showed with its state, or its text is blank)
    transfers?: { items: ItemTransfer[]; drops?: { id: string; from?: string; at: string | null }[]; stackables: StackableTransfer[] }  // drops: each item put down, the holder as emitted, and the place it landed (null when the scene had no location), from what apply.ts did; absent when no drop landed, and on rows written before drops
    newLocations?: ({ handle: string; name: string; description: string; condition?: string; parent?: string; outcome: 'created' | 'reused'; id: string; parentDropped?: true } | { handle: string; name: string; description: string; condition?: string; parent?: string; outcome: 'dropped' })[]  // as emitted, post-substitution, with what the per-turn create planner made of it; parent 'top' for top-level, absent for unplaced; see memory/piggyback.md → New locations and items
    newItems?: ({ handle: string; name: string; description: string; condition?: string; outcome: 'created'; id: string } | { handle: string; name: string; description: string; condition?: string; outcome: 'dropped' })[]
    failedFields?: { field: string; detail: string }[]  // the failed NARRATIVE attempt, retained even once a fallback supplied the fields
    seatedDisabled?: string[]        // rows the narrator was kept from that this turn's scene seats: a place it moved into that was disabled, judged from where the story stood, or a disabled member it brought in (ui/principles.md → Injection / retrieval rules)
    droppedRefs?: { field: string; ref?: string; id?: string; kind?: string; reason: 'unknown' | 'wrong-kind' | 'unreadable'; detail: string }[]  // the fallback's entries discarded before apply, ref as emitted and absent on an unreadable one (memory/piggyback.md → Parse strategy and failure recovery); a wrong-kind ref adds the kind it named and, unless a create's handle, the row's id, so the reader can name it; never the narrative's, which fails a field instead
    raw?: string                     // the unparseable block text; present only alongside failedFields
    blockCutOff?: true               // the reply's end cut the narrative's trailing block, parsed or not; absent otherwise, never false. See "Cut-off mark" below
  }

  // Next-turn suggestions — emission output for the chip strip displayed below this entry
  nextTurnSuggestions?: {
    items: { categoryId: string; text: string }[]  // 1..suggestionCount; categoryId references stories.settings.suggestionCategories[].id (orphans render with neutral fallback per reader-composer.md)
    source: 'piggyback' | 'classifier' | 'refresh' // emission path that wrote this (diagnostic; dev-mode surfacing)
    refreshGuidance?: string                        // present when source === 'refresh' and the composer-partial was passed; persisted so reload faithfully shows refresh-influenced chips
  }

  // System-entry error surface — app-authored, only on kind 'system'
  systemFailure?: {
    kind: string                    // open string, not an enum: the taxonomy spans pipeline errors, provider errors and refusals, and each side evolves on its own release cadence
    failure?: string                // provider- or pipeline-supplied failure tag, when one was given
    detail?: string                 // diagnostic cause, shown behind the entry's Details disclosure
    target?: string                 // the agent the error named (config-resolver, reply-cut-off, context-window, and a capability-hinted provider error raised through the pipeline's call-error mapping; narrative's stream error carries none and falls back to `narrative`): the slot a fix action follows, since a turn entry can carry the classifier's pre-flight failure. Open, as `kind` is; absent on an error that names none, where the slot is a pass's classifier, a close's lore-mgmt, else the narrative
    modelRef?: { providerId: string; modelId: string }  // the provider and model that failed (written on `context-window` and `reply-cut-off` across turn, pass, and close entries), routing `Set window` across restarts; absent on other kinds and pre-M7.1 entries
    submission?: {                  // the turn's text, kept across a restart and shown on the entry as its held-text quote: a turn entry's Retry resends it; on a pass entry it is custody only (always on a Send refused held; on a Retry come back held, the entry's own text, else the composer's draft; when failed, only when the composer couldn't take it back: the draft was occupied, or the user left the branch)
      content: string
      composerMode: string
    }
    promptSections?: PromptSections // a turn's context-window failure only: the refused narrative prompt by section
    close?: 'failed' | 'resolved'   // a close-failure entry, as `pass` below; a close has no held state
    closePick?: string              // a close-failure entry a manual close's click raised when its pre-flight failed: the end entry the user picked, so the entry's Retry restarts that pick through the manual start, pre-flighting it again. That Retry's rewrite keeps it when the pre-flight fails again or the restart throws (written as an `orchestrator` failure), and drops it when a run reserved and then failed, which leaves the pick owed as the branch's pending close
    pass?: 'failed' | 'held' | 'resolved'  // a pass-failure entry: its Retry runs the pass alone; held has no Retry; resolved is what a committed Retry leaves when the composer couldn't take the submission back, a notice holding it with no Retry
  }
}

// o200k estimates by section (architecture.md → Prompt sections); a section that rendered nothing is absent
type PromptSections = Partial<Record<
  | 'instructions' | 'setup' | 'roster' | 'scene' | 'places' | 'entities' | 'lore'
  | 'happenings' | 'threads' | 'chapters' | 'history' | 'output' | 'other',
  number
>>
```

**Prompt sections.** A turn records what its prompt held, by
[section](./architecture.md#prompt-sections), for the narrative call in
`promptSections` and for the fallback classifier, when it ran on the
turn, in `classifierCall`. The sections are the pre-send check's
estimate split up, so they sum to it within the lean
[the check](./architecture.md#the-pre-send-check) accepts; `tokens` is
the provider's own count, which differs by the tokenizer, so the two are
never reconciled. Each call records the attempt the turn kept: a
retried or re-rolled call's failed attempts aren't added, since the
breakdown describes the prompt, the same on every attempt, not what
the provider billed. A fallback that failed records nothing; its
failure is in `stateReport`. The cache fields are read from the
provider's raw usage and written only when it sent them: an
OpenAI-compatible server that sends no cache figure reads as 0 in the
SDK's usage, and so does one that sends no reasoning figure, so
`tokens.reasoning` is held to the same rule. None of these fields is
inherited or touched by an edit; a regenerated turn writes new ones on
its new entry. The fallback's ride its metadata write, so undoing that
write removes them. A turn refused over its model's window keeps the
refused prompt's sections on its failure entry,
`systemFailure.promptSections`
([`reader-composer.md → Transient pipeline failures`](./ui/screens/reader-composer/reader-composer.md#transient-pipeline-failures--system-entries-in-chat)).
Export and backup carry them with the entry, and a fork copies them
with it, still describing the generation that wrote it. The reader
shows them in the entry's
[token panel](./ui/patterns/entry-card.md#token-panel).

**Reasoning text persistence.** `reasoning` is written at stream
completion alongside `tokens.reasoning`. Field stays undefined for
providers that don't expose reasoning text. A provider that streams
reasoning text but reports no reasoning figure, as many
OpenAI-compatible servers do, gets `reasoningEstimate` instead: the
reasoning counted chunk by chunk with o200k as it streamed, the figure
the streaming card showed, so it doesn't vanish when the entry commits.
A reported 0 beside streamed reasoning text counts as no figure. It is
never written beside a reported `tokens.reasoning`, and like the token
breakdown it is never inherited. Translation behavior:
stays untranslated (provenance, not user-facing narrative — same
treatment as `model`). Read sites: the
[EntryCard pattern](./ui/patterns/entry-card.md#reasoning-expansion)
expands the brain-toggle reasoning body from this field;
export/backup includes it as part of the entry record. Search
scope intentionally excludes it (provenance, not searchable
narrative content).

**Cut-off mark.** `cutOff` is written on an `ai_reply` whose reply
ended before any trailing block began, so the story text itself ends
early: the server stopped it at `length`, a filter stopped it, or the
stream closed with no finish signal
([`generation-pipeline.md → Cut-off replies`](./generation-pipeline.md#cut-off-replies)).
The card shows it as a notice
([`entry-card.md → Cut-off notice`](./ui/patterns/entry-card.md#cut-off-notice)),
whose copy names whose max output it was; `fromOverride` keeps that,
since the story's override can come or go after the reply. For
`cause: 'window'`, `modelRef` keeps the provider and model whose window
was reached so `Set window` opens that model's row across restarts even
if the narrative profile or story override later switches models
(absent on pre-M7.1 rows, which fall back to the current narrative
model); new `window` writes omit `fromOverride` while the schema
continues tolerating it on pre-M7.1 rows.
A content edit removes it in the same delta as the new content, so an
undo of the edit restores both; a regenerate replaces the entry and the
mark with it. Untranslated, like `model`.

A reply cut once its trailing block had begun keeps its whole story
text, so it takes no `cutOff`; the narrative attempt's report records
the cut instead, as `stateReport.blockCutOff`. A cut block may still
parse, a cut in `<suggestions>` after `</state>` for one. The mark
exists for the
[piggyback record](./memory/classifier.md#piggyback-record), which
reads a turn that fell back with it as cut off rather than as a model
that can't write the block. No card notice shows it; on a turn that
fell back, the world-state panel's raw block shows where the cut fell.

**Scene presence is kind-aware.** `sceneEntities` carries characters
and items — the things that come and go. `currentLocationId` is the
singleton "we are here" pointer. Factions are not scene-tagged; a
faction isn't in a scene the way a person is.

**The split axis is inherited vs. authored, not absolute vs. change.**
`sceneEntities`, `currentLocationId` and `worldTime` are carried
forward mechanically onto every entry by `inheritedEntryMetadata`,
including `user_action` rows that generated nothing. `stateReport` is
authored by exactly one generation call and is never inherited. The
namespace boundary sits precisely where inheritance stops, which is
what makes `stateReport != null` a usable "this turn reported state"
signal where the presence of the three scene fields is not. It also
keeps the inheritance merge honest: "don't inherit the report" is a
key the spread simply omits, rather than an exclusion list that would
drift each time a report field is added.

**The report is immutable provenance; edits land on the absolute
triple.** A user correcting a scene writes `sceneEntities` /
`currentLocationId`, never `stateReport`. Rewriting the report would
make `layer` untrustworthy and `raw` meaningless — the two fields that
exist specifically to say what happened. Divergence between report and
absolute after an edit is the correct outcome and is rendered as such
(see [EntryCard → World-state panel](./ui/patterns/entry-card.md#world-state-panel)).

**The report records what was emitted and what `apply.ts` and the
create planner did with it.** Five things can differ from the
absolute state beside them:

- `currentLocation` is rejected when the id does not resolve to a
  `kind='location'` entity, or resolves to a retired one, and the
  previous location is inherited
  instead. `currentLocationRejected` records that decision. The
  fallback rejects a new item's handle there the same way, and keeps
  the handle in `currentLocation` when the item isn't created
  ([`memory/piggyback.md → Parse strategy and failure recovery`](./memory/piggyback.md#parse-strategy-and-failure-recovery)).
- `worldTimeDelta` is clamped to `0` when negative or non-finite, and
  to the remaining headroom when it would push `worldTime` past the
  ceiling. `worldTimeDeltaApplied` records what landed.
- A create in `newLocations` or `newItems` is created, reused (a
  location's match by
  [`memory/piggyback.md → Matching before creating`](./memory/piggyback.md#matching-before-creating)'s
  rules, the block's earlier new locations included) or dropped (unused, or the narrative
  block it sits in has a failing field), and a location's parent can
  be dropped, leaving it unplaced. Its `outcome`, `id` and
  `parentDropped` record that, and the report's other fields carry the
  resolved id in place of the `new:` handle, apart from the rejected
  handle above.
- A condition is rejected when its id isn't a place or item the
  prompt showed with its state, or its text is blank; `rejected`
  records that, and `classifier.condition_unseen` logs the first.
- A visual change's or a condition's text is bounded to 500 UTF-16
  units before it's written. The report keeps the text as emitted, so
  the panel can show more than World holds; `classifier.visual_truncated`
  and `classifier.condition_truncated` log the cut.

The decision is recorded rather than re-derived, because the
difference alone does not identify its cause. An emitted location
unequal to `currentLocationId` also describes a user scene edit, which
is a correct outcome rather than a model error; and the reader holds
this entry's `worldTime` but not the previous entry's, so it cannot
recover the applied delta by subtraction. Both decisions are known
inside `apply.ts`, which raises the
`classifier.current_location_rejected` and `classifier.delta_clamped`
logs at the same points.

**One report, two possible writers.** On a failed narrative parse the
per-turn fallback classifier writes the same entry's metadata, so the
two roles inside `stateReport` are deliberately separated: `layer`
names whoever ultimately supplied the fields (last writer wins), while
`failedFields`, `raw` and `blockCutOff` describe the failed _narrative_
attempt and survive the fallback's write. Four legible states result — clean
piggyback; recovered (`per_turn_classifier` plus the narrative's
`failedFields`); `piggybackMode='off'` (`per_turn_classifier`, no
failure); and both failed, which appends a `classifier` entry to
`failedFields` so it stays distinct from a recovered turn. The
fallback must therefore write `stateReport` explicitly, including when
its own call fails: returning silently leaves a row that reported
nothing, which is not distinguishable from a turn where nothing
changed. Inheriting the report through a `{ ...tail.metadata }` spread
would instead leave a `layer` that lies. A failed fold has already
landed its visual changes, conditions and item moves, and its drops
when it could place them, but holds back its stackables
([`memory/piggyback.md → Parse strategy and failure recovery`](./memory/piggyback.md#parse-strategy-and-failure-recovery)),
so the fallback's report keeps the fold's record of each list (visual
changes, conditions, item moves, stackables and drops, each on its
own) unless the fallback's entries in that list changed what World
stores; restating a stored value changes nothing. The two writers'
rows never share one list.

**`content` stores prose only.** The model's trailing `<state>` and
`<suggestions>` blocks are parsed and stripped at write time; the raw
markup never reaches the column. See
[`memory/piggyback.md → Persistence and stripping`](./memory/piggyback.md#persistence-and-stripping).

**`summary` transport is store-scoped, not run-scoped.** It's a
field on the persisted `story_entries.metadata` blob like every other
field here — not something threaded through in-memory pipeline state
between runs. This means it survives an app restart between turns (a
restart between turn N's write and turn N+1's read still sees turn
N's `summary`), and it's delta-logged like any other metadata edit.

**Metadata edits are delta-logged**, like `content` beside them (see
"Entry mutability & rollback") — an entry's two edit affordances are
symmetric in reversibility. Consequence: a user correcting
`worldTime` on an entry after the classifier over-advanced during a
flashback produces a reversible delta, reachable via CTRL-Z or
rollback. Same for `sceneEntities` / `currentLocationId` user-edits.
`nextTurnSuggestions` rewrites (manual refresh, re-emission after
rollback) write a delta the same way; rollback restores prior chips.

**Next-turn suggestions emission.** `nextTurnSuggestions` is the
per-entry persistence of the chip strip rendered below this entry.
Three emission paths write it: narrative-fold under
`piggybackMode='on'`, classifier-fold under `'off'`, and the
dedicated `suggestion-refresh` pipeline for user-triggered re-roll.
Translation rows for chip text are cached by
`(target_language, hash(chip.text))` — content-addressable,
self-invalidating across re-rolls and CTRL-Z. UI shape and the
chip-tap consumption flow live in
[`ui/screens/reader-composer/reader-composer.md → Next-turn suggestions`](./ui/screens/reader-composer/reader-composer.md#next-turn-suggestions).

### Opening entry

**Decided:** the opening of a story is `story_entries[1]` of the
initial branch — a first-class narrative entry, not a settings
field. Adds a new value to the `story_entries.kind` enum:

```ts
story_entries.kind:
  'user_action' | 'ai_reply' | 'system' | 'opening'  // NEW: 'opening'
```

**Authorship discriminator: `metadata.model`.** Set when the wizard's
AI-assist path generated the opening; `null` when the user wrote it
themselves. No separate `authorSource` field needed — model presence
is the discriminator.

**AI-generated openings emit minimal classification inline.** The
wizard's opening-generation call uses structured output to produce
prose AND minimal scene metadata in one call:

```ts
{
  prose: string,
  sceneEntities: string[],          // subset of active character/item ids from the wizard-curated cast
  currentLocationId: string | null, // one of the active location ids from the wizard-curated cast
  worldTime: 0                      // story start; always 0
}
```

The structured-output schema itself is unconstrained — a bare
string array for `sceneEntities`, a nullable string for
`currentLocationId`, not an enum. The prompt lists only the active
wizard-curated cast, kind-qualified (`sceneEntities` draws from
character/item ids, `currentLocationId` from location ids);
enforcement is a post-hoc filter at commit — Finish drops any ref
that doesn't resolve to an active row of the right kind before it
reaches `story_entries.metadata`. Prose can mention unbacked names
freely ("Old Jorin was sleeping at the bar") — only the metadata
refs are constrained.

**No separate classifier pass on the opening (v1).** User-written
openings start with empty metadata (`worldTime: 0`,
`sceneEntities: []`, `currentLocationId: null`); turn 2's classifier
populates scene presence going forward. The wizard's opening step
offers optional hand-tagging of the two scene fields on either
authorship path (see
[`wizard.md → Committed prose`](./ui/screens/wizard/wizard.md#committed-prose-after-use-this-or-after-manual-typing)),
which changes what those fields may hold at commit but not the
absence of a classifier pass, and never sets `metadata.model`. The first AI reply's prompt
context includes the opening prose verbatim (protected buffer
covers it — chapter 1 has only the opening entry, so the protected
floor pulls the opening into context), so the AI grounds itself
from prose regardless of metadata state. A separate tagging pass for user-written openings is parked
in
[`parked.md → Classifier-on-opening retrofit`](./parked.md#classifier-on-opening-retrofit).

**Opening invariants** (enforced at the action layer):

- **Position invariant.** Always position 1 of its branch. Action
  layer rejects any write that would create or move an `opening`
  entry to a different position.
- **Block-delete.** `op=delete` on `kind='opening'` is rejected at
  the action layer. Use cases for "redo the opening" are addressed
  by text-edit (delta-logged like any other entry mutation — see "Entry
  mutability & rollback") or by a wizard-driven regenerate pass
  (parked in
  [`parked.md → Regenerate-opening affordance — post-commit from reader chrome`](./parked.md#regenerate-opening-affordance--post-commit-from-reader-chrome)).
- **Branching:** copies forward via the standard branch-copy
  mechanism — the opening behaves like any entry being copied into
  the new branch.
- **Rollback:** can target entry 1 (which leaves only the opening);
  can never go below the opening.

**Reader rendering** is identical to `ai_reply` bubbles — narrative
prose is narrative prose, regardless of authorship. Provenance lives
in metadata, not in styling. No regen icon, no model-name label;
delete is suppressed by the block-delete invariant.

### In-world time tracking

**Decided:** time is modeled as a single non-negative integer
`worldTime` on each entry's metadata, in **physical seconds since
story start**. The base unit is universal — every calendar uses the
same physical-seconds integer. The calendar's role is to map that
integer to its tier-tuple via a `secondsPerBaseUnit` anchor (1 for
Earth, 86400 for Shire's day-grain, 86400 for Mayan kin) plus its
tier rollover stack. See [`calendar-systems/spec.md`](./calendar-systems/spec.md)
for the calendar primitive.

**Invariants split across three layers.** The "monotonically
non-decreasing" claim splits by source:

- **Storage** (hard): `0 ≤ worldTime ≤ MAX_WORLD_TIME_SECONDS`. The
  integer is non-negative; the action layer rejects writes outside
  this range. The ceiling is a render-cost bound, not a domain rule:
  resolving an integer to a tier-tuple walks the top tier one unit at
  a time, so an unbounded value freezes the reader's first paint
  rather than rendering something wrong. It sits far past any
  narrative span (~3169 Gregorian years).
- **Classifier** (hard, see
  [`architecture.md → Classifier contract — metadata fields`](./architecture.md#classifier-contract--metadata-fields)):
  per-entry delta `≥ 0`. Flashbacks emit `0`. The classifier is
  structurally incapable of producing a non-monotonic cumulative
  sequence on its own. The delta is clamped on both ends before it is
  added to the running total — a model that emits a unix timestamp
  where it meant an elapsed interval is capped at the storage
  ceiling's remaining headroom, with a `classifier.delta_clamped`
  warning.
- **Cumulative monotonicity** (soft): the sequence is monotonically
  non-decreasing **when written by the classifier alone**. User
  manual `worldTime` edits (via the
  [per-entry world-time footer click](./ui/screens/reader-composer/reader-composer.md#per-entry-world-time-footer))
  may produce non-monotonic sequences. The UI surfaces violations
  with an inline indicator on the offending entry; downstream
  consumers read whatever value is stored and tolerate any
  non-negative `worldTime`.

**User-action `worldTime` initialization.** The classifier doesn't
run on `user_action` entries (see
[`architecture.md → Classifier contract — metadata fields`](./architecture.md#classifier-contract--metadata-fields)).
The action layer writes each new user_action with `metadata.worldTime`
copied from the immediately preceding entry's `worldTime` —
same-transaction inherit at write time, not a render-time derivation.
User-actions consequently render the world-time footer (same label as
the preceding entry) and accept manual edits on the same terms as AI
and opening entries (see
[`entry-card.md → World-time footer`](./ui/patterns/entry-card.md#world-time-footer)).
The classifier's "delta added to prev `worldTime`" rule on the next
AI reply picks up the inherited — or user-edited — base naturally,
which is what enables a future user-triggered time-advance affordance
([parked.md → Time-advance selection at user-entry submit](./parked.md#time-advance-selection-at-user-entry-submit))
without a structural exception.

`stories.definition.worldTimeOrigin: TierTuple` — a `Record<string,
number>` keyed by the active calendar's tier names — anchors
`worldTime = 0` to a display moment. Earth's origin is `{ year,
month, day, hour, minute, second }`; Shire's is `{ year, month,
day }`; Stardate's is `{ count }`. Calendar-uniform from v1; no
string-to-tuple migration ever needs to run. Any "creation date
string" UI need is met by rendering the tuple through the calendar's
`displayFormat` template.

**Why universal seconds.** Calendar-specific base units would force
the integer to reinterpret on calendar swap (Earth-86400 = 1 day;
Shire-86400 = 86400 days) and would force per-calendar
classifier-prompt math. Universal seconds keeps the integer
genuinely calendar-agnostic — preserved across swap, classifier
always emits second-deltas, all worldTime arithmetic uniform across
calendars. The precision floor is one second (sub-second narrative
isn't a thing for fiction); int64 holds ~290 billion years.

**Why integer-based.** Free-form "time label" strings ("Day 3,
evening") can't be math'd. Future features (character ageing,
scheduled happenings firing on time, freshness-based retrieval decay)
all want arithmetic. A raw elapsed counter gives us that; the calendar
formatter produces the human-readable string on render.

**Why story-relative, not absolute unix.** Story-relative keeps the
classifier's job tractable — "how many seconds elapsed this turn" is
the question it can actually answer. Absolute unix would require the
classifier to know the setting's calendar from turn 1, and would be
incoherent for fictional worlds against an implicit 1970 epoch.

**Classifier contract.** Each AI reply's classification pass estimates
elapsed seconds and emits a delta for the new entry's
`metadata.worldTime`. The active calendar's vocabulary (tier names,
weekday labels, era names) ships into the classifier's prompt context
so it can convert prose like "two days later" or "next Tuesday" — but
its arithmetic output is always in seconds, regardless of calendar.
For detected flashback/memory framing ("she remembered...", "25 years
earlier..."), the classifier emits `0` — main-timeline clock doesn't
advance during recalled scenes. Estimation errors are unavoidable;
users can manually edit `metadata.worldTime` directly on each entry
via the
[per-entry world-time footer](./ui/screens/reader-composer/reader-composer.md#per-entry-world-time-footer)
(delta-logged like any metadata mutation). Edits are direct
manipulation with no cascade — one user edit writes one delta; the
[monotonicity indicator](./ui/patterns/entry-card.md#world-time-footer)
flags entries whose `worldTime` is less than the most recent
preceding main-timeline entry.

**A flashback has no marker of its own.** Its delta of `0` keeps the
running clock, so it reads as a main-timeline entry at that time, and
a `worldTime` of `0` means only the story's origin: an entry edited
back to `0` mid-story is flagged like any other backwards jump. The
future `sceneTime` exit (see below), when it lands, gives a flashback
its own time by separating "scene-depicted time" from "main-timeline
elapsed."

**Downstream consumers tolerate any non-negative `worldTime`.**
Happenings derivation, threads, retrieval recency, character ageing,
and scheduled-happening firing checks all read each entry's stored
`worldTime` independently and do NOT assume monotonic order. Edits
that produce out-of-order sequences cause derived values
(happening times via `occurred_at_entry_id`, thread entry refs) to
shift silently on the next read — that is the accepted consequence
of the no-cascade contract. The delta log entry on the edited
entry is the audit trail.

**v1 limitation — non-linear narrative.** Single-`worldTime` cleanly
models linear narrative plus short flashbacks (main clock just
doesn't advance during memory). It does NOT model structural non-linear
narratives (alternating timelines, time travel, parallel
chronologies). In those stories, happenings classified during an
"alternate timeline" chunk inherit the entry's `worldTime` which
reflects render-order rather than in-world order; the knowledge
graph gets fuzzy in those regions. Chapter titles and prose carry
the disambiguation.

Future exit, if demand emerges: add optional `sceneTime: number | null`
to `story_entries.metadata` — null = "same as worldTime," non-null =
"this entry depicts a scene at this historical time." Awareness and
happening logic would consult `sceneTime` when present. Since
metadata is a JSON blob, adding the field later is zero
schema-migration cost; no reason to reserve it now.

**`happenings.temporal` stays free-form.** Out-of-narrative events
("ongoing", "next solstice", "1872 AR") don't math cleanly and exist
as display annotations, not clock values. The burden of matching
temporal strings to the story's calendar rests with the user.

### Era flips

**Decided:** era flips (per [calendar-systems/spec.md → Eras](./calendar-systems/spec.md#eras-hoisted-out-manually-triggered))
live in a dedicated branch-scoped table `branch_era_flips`. Each row
is one user-triggered "Flip era" action: `at_worldtime` (in physical
seconds, taken from the entry's `metadata.worldTime` at trigger time)

- `era_name` (user-chosen or picked from
  `EraDeclaration.presetNames`).

**Why a table, not JSON on `branches`.** Era flips fork with
branches like every other narrative state. Storing them as a JSON
column on `branches` would force adding `branches` to
`deltas.target_table` (currently never delta-logged), break the
"branches is config-shaped, narrative state in dedicated tables"
pattern, and turn per-flip mutations into whole-row JSON updates
with awkward delta payloads. The dedicated table inherits the
standard composite-PK + snapshot-on-fork + per-row delta machinery;
CTRL-Z on a flip reverses one tiny `op=create` delta.

**Why not piggy-back on `happenings`.** Era flips are calendar
configuration events, not narrative events. They don't have
involvements or awareness; the conflation would muddy both domains.

**Constraints:**

- `at_worldtime ≥ 0` — no pre-story flips. Pre-story history belongs
  in `happenings.temporal`. Time is increment-only. Enforced by a
  DB `CHECK (at_worldtime ≥ 0)` (migration `0003`).
- Unique `(branch_id, at_worldtime)` — no two flips at the same
  moment on the same branch. Enforced by a DB
  `uniqueIndex(branch_id, at_worldtime)` (migration `0003`,
  non-deferrable), which doubles as the resolver's range-scan index
  (below). The user has no normal flow to construct conflicting
  writes; single-action writes are collision-free, but a future
  batched reverse-replay touching multiple flips must sequence
  per-row to avoid a transient mid-undo collision.
- A flip at `at_worldtime = 0` overrides the calendar's
  `EraDeclaration.defaultStartName`. The story-creation wizard's
  era picker (specced in
  [`wizard.md`](./ui/screens/wizard/wizard.md)) is the intended
  surface for picking the initial era at story creation: picking a
  non-default era writes a flip at 0. Until the wizard ships, new
  stories inherit `defaultStartName` and the user's first explicit
  flip is whatever they trigger from the reader chrome.

**Resolver convention.** "Active era at worldTime N" = the row with
the largest `at_worldtime ≤ N` for the current branch. Before any
flip (and the calendar isn't constrained to have one at 0), the
active era is the calendar's `EraDeclaration.defaultStartName`.
Served by the same `(branch_id, at_worldtime)` unique index
(above) for O(log n) lookup.

**Calendar swap.** Flips are preserved as-is (`at_worldtime` is in
seconds, calendar-agnostic). If the new calendar has `eras: null`,
the flips become orphaned data — display ignores them, but they're
not deleted; re-enabling era support later re-surfaces them. The
swap UX warns about this case.

### Injection modes — unified enum + structural invariant

**Decided:** `lore`, `entities`, and `threads` all carry an
`injection_mode` column with the same enum:
`always | auto | disabled`.

- `always` — include in every prompt render unconditionally.
- `auto` — let the retrieval pipeline decide via keyword + embedding
  - LLM-fallback. **Default** for new rows. See
    [docs/memory/retrieval.md → Hybrid retrieval per type](./memory/retrieval.md#hybrid-retrieval-per-type).
- `disabled` — never include automatically; only surfaces if
  explicitly referenced. Another entity's state isn't such a reference:
  a disabled entity is absent from every state the prompt shows — no
  member's faction, no one's held item — unless the active+in-scene
  invariant below seats it
  ([`architecture.md → Entity state on the template surface`](./architecture.md#entity-state-on-the-template-surface)).

For a location, `disabled` also covers every place inside it, and a
disabled ancestor beats a place's own `always`
([`LocationState shape`](#locationstate-shape)).

**Keyword behaviour is a second, orthogonal axis — not a fourth enum
value.** `injection_mode` answers "does this row inject." What a
keyword hit _does_ is a separate question, and folding them together
would produce `always | auto | auto_plus_keyword | disabled`, whose
third value is a hybrid of two unrelated decisions. So the enum is
unchanged and a per-story `keywordRetrieval.mode` setting carries the
second axis: `boost` (a hit adds `kw_boost` to the ranked score — the
default, and current behaviour) or `inject` (a hit seats the row
directly, budgeted). It applies to `lore` and `entities` only. See
[docs/memory/retrieval.md → Keyword injection](./memory/retrieval.md#keyword-injection).

**Precedence: `injection_mode='disabled'` beats
`keywordRetrieval.mode='inject'`.** `disabled` is a standing per-row
exclusion the user set deliberately; a story-wide mode must not
resurrect it. `always` combined with either value is a no-op, since
the structural floor has already seated the row.

**Naming history.** `lore.injection_mode` was originally
`always | keyword | manual`; a renaming pass changed it to
`always | keyword_llm | disabled`. The current `auto` rename
collapses the keyword-vs-LLM distinction — retrieval handles both
under the hood (keyword + embedding + LLM-fallback when both miss),
so the user-facing knob doesn't need to expose the implementation
detail. Schema migration: rename enum value across `entities`,
`lore`, `threads`.

**`happenings` deliberately do not carry `injection_mode`.** The
awareness graph (`happening_awareness`) is the injection rule —
structural, not user-toggled. A happening is injected because a POV
character knows about it (per the awareness link, ranked by
`decay_resistance` and `sim_blend`), not because the user set a
mode.

**Structural invariant — active + in-scene entities always
injected.** Regardless of an entity's `injection_mode` setting,
entities with `status='active'` AND presence in the current entry's
`sceneEntities` are ALWAYS injected. The retrieval phase
short-circuits the mode check for this case. Rationale: an active
in-scene entity IS what the current narrative is about; excluding
it on a user-set `disabled` flag would produce broken prompts. The
mode setting is consulted only for entities that are NOT
structurally required — staged, retired, or active-but-off-scene.
Same invariant applies to active threads (must-inject) and to
`injection_mode='always'` rows. See
[docs/memory/retrieval.md → Candidate pools](./memory/retrieval.md#candidate-pools)
for the full structural-floor contract.

### Entry mutability & rollback

**Decided:** everything is an event in the append-only `deltas` log,
regardless of who authored the change — AI classifier, lore-management
agent, chapter close, or direct user edit.
Rollback = reverse every delta with `log_position ≥ N` (refined by the
[survival anchor](#survival-anchor) below, which spares a lagging
background fact about a surviving turn). Entity rows
(and lore / thread / happening / chapter rows) are mutated in place for
fast reads; the delta log is the history of record.

**A reversal takes its deltas with it.** Every reversal removes the
deltas it replays in the same transaction: CTRL-Z and rollback (below),
and every run the pipeline reverses itself — an aborted or failed run,
a crash-recovered orphan, a turn refused at admission. Deltas are never
kept and marked reversed: a kept row would read as the next undo head
and be re-reversed by a later rollback. A reversed run's only trace is
its `pipeline_runs.outcome`; a refused admission leaves none. One
replayed delta stays: a machine `create` whose row a later user write
keeps is re-owned to the oldest such write, as a `user_edit` with no
entry. A reversal can also change a delta it does not replay: reversing
a write to a row that a delete still in the log holds applies the undo
to that delete's `undo_payload` copy, and prunes the delete when the
row was its target; a link whose far end is still gone moves into the
delete that holds that end; a relationship the reversal leaves absent
takes its other logged writes with it; a relationship, awareness row,
involvement or translation the reversal restores takes one added again
since, with its writes; and a surviving later delta on a reversed row
gets its prior value rewritten as if the reversed delta had never been
written, since an undo reverts only its own write
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
Forward writes only ever append; only a reversal prunes or edits, and
what it edits is a delete's payload, a kept create's owner or a
surviving delta's prior value; a redo of it puts back what it pruned
and edited. A
close's re-run also journals what its reversal prunes and writes, so
undoing the re-run writes the close it replaced back, or undoes the
chapter's close altogether when the journal can't be written back
exactly
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).

User editing an entry's text does **not** auto-trigger re-classification.
Text edits are separate from state edits; state stays put unless the user
explicitly re-classifies, which appends new deltas at the log head rather
than rewriting history. This keeps the log linear and append-only under
arbitrary editing.

**Text edits are delta-logged.** Editing `story_entries.content` writes an
`op=update` delta whose `undo_payload` carries
`{ content: <previous text>, contentTokens: <its count> }`
(plus `$invalidationScope` when there is one — see below), anchored with
`entry_id` to the edited entry. Consequences:

- Rollback to entry M still works, and entries past M are still
  hard-deleted — now because the survival anchor sweeps an edit with the
  entry it belongs to, rather than because no delta existed to sweep.
  An edit on a **surviving** entry is spared by the same predicate; the
  anchor is what stops a rollback above it from restoring stale prose
  onto a row that lives.
- CTRL-Z reverses the edit itself. Its group carries no `story_entries`
  create, so it is a `group`-kind undo unit and never sweeps the turn
  beneath it — the pre-edit prose is the payload. Reversing it re-runs the
  same invalidation the forward edit ran (below). Redoing it re-clamps the
  watermark only: the undo already swept the facts, and a pass that logged
  one since would have cleared the branch's redo stack.
- Keystroke-level undo inside the open editor is still the editor's job,
  not the log's: a delta is written per save, not per character.
- When branching from entry N, the new branch copies entry N's _current_
  text (edited or not). The edit propagates through the fork, which is
  the intended behaviour — text edits are user intent, not narrative
  state that needs reversing. **Order matters for the frozen-scene remedy.**
  Entry N is the new branch's tail, so branching first and editing there puts
  the edit back on the head turn, where the invalidation below does run.
  Editing first and branching after carries both the new text and the facts
  derived from the old text into the fork, and the fork's
  `processedThrough = min(parent.processedThrough, position(N))` marks entry N
  processed, so nothing re-reads it. The notice's "branch from here" means
  branch, then rewrite.
- **The payload restores the text, not the state derived from it.** Prose is
  the classifier's only input, so an edit invalidates every fact it took from
  the replaced text. An edit inside the head turn reverses the deltas anchored
  to the invalidated entries under `source='periodic_classifier'` and clamps
  `processedThrough` below the edited entry, in the same transaction as the
  text write. Both halves are required: the
  clamp alone re-derives beside the stale facts rather than replacing them,
  and chapter-close dedup will not merge the pair, because its cast-overlap
  threshold is sized for re-deriving the _same_ fact, not a contradicting
  one. Scoped by source, not by table — `per_turn_classifier` and
  `piggyback_tagged_block` write the scene metadata a user may have just
  corrected by hand, and nothing here may undo that. The suffix sweep stays
  out: the entry and everything after it survive, since nothing downstream
  is structurally invalid.
- **The head turn is the ceiling, and the invalidation set runs from the
  edited entry to the tail.** The clamp makes the classifier re-read every
  entry above it, so the reversal has to cover every one of them or the pass
  re-derives beside facts that survived. That is what bounds where the pair
  may run at all: below the head turn the re-read suffix is unbounded, and the
  duplicates it produces land in chapters that are already closed — which
  chapter-close dedup never revisits, since sub-job 3e only clusters within
  the range it is closing
  ([`chapter-close.md → 3e`](./memory/chapter-close.md#3e--happenings-consolidation)).
  Those duplicates would be permanent, and they would be paid on every
  reworded typo, so an edit below the head turn reverses nothing and clamps
  nothing. It is a bare text write, and the frozen-scene notice
  ([`entry-card.md → Divergence notices`](./ui/patterns/entry-card.md#divergence-notices))
  owns telling the user the recorded state will not follow. Inside the head
  turn the set degenerates correctly: editing the tail covers the tail alone,
  and editing the `user_action` whose reply is the tail covers both, because
  clamping below it re-reads the reply too. The second case is also what keeps
  [Save and regenerate](./ui/patterns/entry-card.md#save-and-regenerate)
  reading the edited action rather than skipping past it.
- **The tail here is the narrative tail.** A `kind='system'` entry sits above
  it but is a diagnostic artifact carrying no delta (below),
  so counting it would push the real head turn out of scope and silently
  downgrade a head-turn edit to a bare text write — facts left standing on
  prose that no longer exists, with no clamp to make anything re-read them.
  Every tail rule reads past it: this scope, the editable-entry gate on the
  [scene editor](./ui/patterns/entry-card.md#scene-editor), and
  [Save and regenerate](./ui/patterns/entry-card.md#save-and-regenerate). All
  four resolve it through one function rather than restating it, so the
  action layer's invalidation scope and the reader's affordances cannot
  disagree about where the head turn is. The failure case is what makes this
  load-bearing: a failed turn reverses its own `user_action` and parks the
  banner above what is left, and the classifier's own turn window skips the
  kind, so the reply beneath the banner is still what the next pass re-reads.
  Letting the banner close the head turn would freeze the branch's real tail
  for as long as the error card stands, turning an edit there into a bare
  write whose stale facts nothing re-reads.
- **The scope is recorded on the delta, not re-derived at reversal time.**
  The forward edit resolves the scope above and writes it onto its own delta
  under the reserved key `$invalidationScope`; the undo and redo arms replay
  that recorded set instead of asking the question again. They have to,
  because the tail can move without this delta moving with it: a rollback
  prunes the deltas above this one while the
  [survival anchor](#survival-anchor) spares it, which can leave an edit made
  _below_ the head turn sitting at the log head on what is now the tail.
  Re-deriving there answers a different question than the forward edit
  answered — it reverses facts derived from the very prose the undo is
  restoring, then clamps the watermark to buy an LLM re-read of a turn whose
  text never changed. A content delta carrying no recorded scope reverses
  nothing, which is exactly what an edit below the head turn writes.
- **Keys prefixed `$` in `undo_payload` are payload metadata, never
  columns.** Reverse-replay walks the payload's top-level keys as column
  names, so anything the reversal needs that is not a prior column value must
  be namespaced out of that walk or it reaches a `SET` clause and the store
  patch beside it. The prefix cannot collide with a column, because column
  keys are identifiers. `$invalidationScope` is the first such key.
  `$resolvedPair`, on a user edit that cleared a live collision flag,
  names the partner the user answered: a reversal can rewrite the
  edit's prior flag, so the flag alone can't keep the answer
  ([`memory/chapter-close.md → 3f`](./memory/chapter-close.md#3f--world-upkeep)).
  `$machinePin`, on a World merge's create of an awareness row, says the
  pin it copied wasn't the user's: user precedence reads a user create as
  writing every field, and without the key the copy's pin would read as
  one the user set
  ([`memory/chapter-close.md → 3d`](./memory/chapter-close.md#3d--awareness-pin-tuning)).
  `$undoKind`, on the entry delta of a group made by one of the four
  writers whose result the reader shows in place (an entry's text,
  scene or world-time edit, or a suggestion refresh), names that kind. Undo reads it to say what it
  reverses and to skip the confirm an unseen target takes
  ([`reader-composer.md → Undo and redo`](./ui/screens/reader-composer/reader-composer.md#undo-and-redo)).
- **The reversal set closes over the rows its creates delete, and the
  rows naming them**, not over the anchor alone. Undoing a `create` is a
  plain row delete with no cascade — only an explicit delete action
  carries one — and a link row does not share its happening's anchor:
  awareness anchors to the turn that narrated the learning, which can sit
  either side of the happening's own provenance entry. Reversing by
  anchor alone would delete a happening and leave its awareness rows
  pointing at nothing. A suffix rollback closes its set the same way,
  since a fact anchored to a surviving turn can name a row the suffix
  removes
  ([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
  A row naming a removed row through a `state` reference is the
  exception: a place naming a removed parent stays and goes to the
  root, and a character naming a removed faction stays with none.
- **A first-introduction entity survives the edit that removed its prose.**
  It is not a fact about that turn but a row the rest of the branch now
  references — `sceneEntities` arrays, later happenings' involvements,
  relationships — and none of those sit in the edited entry's anchor set.
  Rollback may delete an entity because it takes every reference down with
  it; an entry-scoped reversal would leave them dangling, and a dangling id
  is a permanent state rather than a transient one
  ([`entry-card.md → World-state panel`](./ui/patterns/entry-card.md#world-state-panel)).
  The carve-out is `create` on `entities` only: status flips and
  relationships are still reversed, being updates and standalone rows that
  dangle nothing.
- **A cross-turn fact re-derives thinner.** A fact synthesised across turns
  is attributed to the latest contributing turn, and the schema carries one
  `sourceTurn` per fact, so the earliest contributor is not recoverable and
  cannot be clamped to. Re-derivation therefore sees the edited entry
  onward and not the earlier prose that helped produce it. Accepted over
  clamping a full window back, which would re-derive facts for unedited
  turns beside their surviving originals. Below the head turn the question
  does not arise: nothing is reversed, so the fact keeps whatever it was
  synthesised from.

**Wizard creation is exempt from the delta log.** The wizard's commit
transaction writes the `stories` row, the initial `branches` row, the
initial cast (`entities` rows), the world rules (`lore` rows), and
the opening (`story_entries[1]`, kind=`opening`) — all in one atomic
SQLite transaction, **no deltas written**. They are baked in as the
story's initial state. Implications:

- Earliest possible delta in the log is the user's first turn (a
  `user_action` create on the initial branch).
- CTRL-Z in a freshly-wizard-created story is a no-op until the user
  takes a turn (no delta exists to reverse).
- Rollback can target entry 1 (leaves only the opening) but can never
  go below — there's nothing below the opening to roll back to.
- Branching from the opening copies wizard-created rows + the (empty)
  delta log up to that point — clean handoff with no special-case
  branch-copy logic needed.

Subsequent edits to wizard-created rows (text edits on the opening,
field edits on initial entities, body edits on initial lore) follow
**normal delta semantics** — only the wizard's _creation_ is exempt;
update / delete operations on those rows produce deltas as usual.
Wizard creation is now the **only** narrative-state mutation that
bypasses the log; `story_entries.content` no longer sits beside it.

**System entries are not delta-logged.** A `kind='system'` entry — a
pre-flight or runtime config-failure surfaced in the reader per
[`reader-composer.md → Error surface`](./ui/screens/reader-composer/reader-composer.md#error-surface--system-entries-vs-persistent-state-pill)
— is a diagnostic artifact, not a narrative-state mutation, so it bypasses
the delta log entirely: a direct insert into `story_entries` with no
corresponding `deltas` row. It exists only as
the **branch-tail singleton** (at most one per branch, always the last
entry, so placed after any entry a redo could still restore) and is
removed on resolution (user dismiss or config repair) or cleared at the
next main (per-turn) pipeline run. Carrying no delta, it is invisible to
rollback and CTRL-Z.

**`log_position` assignment.** Computed at insert time inside the
same SQLite transaction as the delta row:
`COALESCE(MAX(log_position), 0) + 1 WHERE branch_id = ?`.
Single-writer-per-branch (per the pipeline gate model — see
[`generation-pipeline.md → Concurrency model`](./generation-pipeline.md#concurrency-model))
makes this race-free at the action layer. SQLite has no per-branch
autoincrement primitive (`AUTOINCREMENT` is table-global, not
partitioned), so the assignment lives in the delta-creating
mutator, not as a column default.

A **redo's** re-insert and a close's re-run's **journal write-back** are
the exceptions: each restored delta takes back the slot it held before.
For redo, every delta-logged write clears its branch's redo stack, and
the redo's bracket keeps writers out while it runs, so nothing can have
logged into that slot since the undo freed it. Log order so stays the
order the writes were first made: a pass on an earlier turn that logged
above a turn before the undo still sits above it after the redo, and
reversal precedence, which reads a user write as later than a machine
write by position
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)),
judges a restored write exactly as it did before the undo. A following
CTRL-Z still reaches the restored group first, since only
periodic-classifier groups, which CTRL-Z steps over, can sit above it.
For the write-back, the reversal of the re-run's own group, in the same
transaction, frees every position its deltas took, and its check requires nothing
foreign above the floor, so the journaled deltas' slots are free. A
writer that bypassed either would collide on the uniqueness backstop
below, failing the restore whole rather than misordering the log.

Invariant: increasing within branch in the order the writes were
first made; a redo or a journal write-back restores a position rather than taking a new one.
Gaps are fine
(rollback, fork copy, delete deltas — so gaps occur naturally; the
`>=`, `<`, `MAX` operations all tolerate them), but duplicates
within branch break chain-walk ordering. The
`UNIQUE INDEX deltas_log_position_uniq (branch_id, log_position)`
backstop on the deltas table (see Diagram) catches buggy writers
at insert time.

**Delta storage economy.** Each delta stores only **undo** information in
a single `undo_payload` column — no redundant "after" snapshot, since the
live row already holds that. For `op=create` the payload is null, or holds
only `$` metadata keys (undo = delete target_id). For `op=update` it's a nested-partial diff of only the
paths that changed, with their pre-change values (see encoding rule below).
For `op=delete` it's the full row JSON (needed to re-insert). This
collapses storage by ~6-7x compared to storing full before+after
snapshots, and prevents large state fields like portraits from polluting
every unrelated update.

**`op=update` encoding rule.** The `undo_payload` mirrors the row's
column structure: top-level keys are column names, values are the
pre-change values of those columns. For nested-object JSON columns
(`entities.state`, `story_entries.metadata`), the value is itself a
nested partial populated only for changed sub-paths — recursive, so
nested objects within nested objects follow the same rule. Flat-array
JSON columns (`tags`, `keywords`) carry the full pre-change array
(arrays go whole; partial encoding inside arrays would re-introduce
absence-sentinel ambiguity at index granularity for no storage win).
A key whose prior value equals the new one is left out, with one
exception written on purpose: the pin a World merge carries to the
kept character's awareness row is logged even when the values match,
since the key is what makes the pin the user's
([`ui/screens/world/world.md → Reversibility`](./ui/screens/world/world.md#reversibility)).

**The `null`-as-sentinel rule.** A `null` value in `undo_payload` is
overloaded across three Zod node types, schema-discriminated at apply
time:

- **At a nullable scalar or nullable-object leaf** (e.g.
  `metadata.currentLocationId: string | null`,
  `state.lastSeenAt: {...} | null`) — `null` is a value to restore.
- **At a record-typed dynamic-keyed leaf** (e.g.
  `state.stackables: Record<string, number>`) — `null` means "this
  sub-key was absent pre-change; delete it on apply."
- **At an optional fixed-shape leaf** (e.g. `state.voice?: string`,
  `state.visual.distinguishing?: string`) — `null` means "this key
  was absent pre-change; delete it on apply."

**Nullable-object transitions** have three cases. Going from
non-null to non-null is the standard partial-diff case. Going from
`null → non-null`, the `undo_payload` value is `null` (restore the
null pre-state, ignore the new structure). Going from
`non-null → null`, the value is the **full** pre-non-null object
(there's no current shape to merge against on rollback, so the diff
is the entire pre-state).

**Hard schema invariants** the encoding's correctness depends on.
Currently met across all delta-logged tables; any future Zod schema
landing for a delta-logged column must preserve them:

- Record-typed sub-fields must have non-nullable value types
  (preserves the `null = delete-sub-key` unambiguity).
- Sub-fields must not stack `z.optional()` over `z.nullable()` (the
  stacked case would make a `null` payload value ambiguous between
  "key was absent" and "value was null").

**`encoding_version` stamp.** Every delta carries an `encoding_version`
column, stamped at `1` by every writer at v1 and ignored by every
reader at v1 (the apply function always applies v1 semantics). The
column is reserved so a future migration that needs to change
encoding rules — column rename, sub-field type change, encoding rule
revision — can dispatch per-delta without retrofitting a version
into existing rows. Cost is ~4 bytes per delta; the ~200 KB per large
story at the storage ceiling is negligible.

**Delta scope: narrative state only.** Deltas cover the core narrative
tables (`story_entries` row-level changes, `entities` narrative fields,
`character_relationships`, `lore`, `threads`, `happenings` and their
links, `chapters`, `branch_era_flips`, `translations`, `entry_assets`).
UI-only fields (`favorite`, `sort_order`, `ui_color`, etc.) bypass the log
— rollback doesn't revert them, because they aren't story content. The
write layer enforces this distinction: mutations to narrative fields
write a delta + row update in one transaction; mutations to UI fields
just update the row.

**Branch scope is the hard boundary.** `deltas.branch_id` is `NOT NULL`
with an FK to `branches.id`, so only a branch-scoped row can be
described by a delta at all. Everything above that scope is deltaless
by construction: the `stories` row (`definition`, `settings`, and the
identity columns), the `branches` registry itself, `wizard_sessions`,
and the unscoped `app_settings`, `vault_calendars`
and `assets`. `pipeline_runs` names a branch but is deltaless too: it's
run bookkeeping, not story state. The delta log is a branch's narrative history; story
definition is authoring config that sits above any one branch, so it
has no place in it.

**The resulting undo asymmetry is deliberate.** Editing an entity or a
lore card is reversible through CTRL-Z; editing the story's genre,
tone, setting or title is not — the `stories` row is the only place a
story's user-_authored_ prose lives outside the log. A branch's name is
user-authored and unlogged too
([`branch-navigator.md → Inline rename`](./ui/screens/reader-composer/branch-navigator/branch-navigator.md#inline-rename)),
as are rows that belong to no story's history: `vault_calendars` and the
wizard's drafts. Definition edits are
rare and deliberate rather than turn-by-turn, which doesn't warrant
widening delta scope past the branch, but the surfaces that write them
must disclose it where a field holds prose the user would have to
retype — Story Settings does so in the warn-box above the Generation
tab's Story content, before the first turn too (see
[`story-settings.md → Story content`](./ui/screens/story-settings/story-settings.md#story-content)).

**No per-column exemptions inside a delta-scoped table.** Every
`story_entries` mutation is logged: creates when an AI reply or user
action is added, `chapter_id` assignment at chapter close, row deletes,
metadata edits, and in-place text edits.

**Audit/debug reconstruction** (of "what did delta N do?") comes from
forward-replay against earliest state or comparison to the current live
row. The on-disk delta is lean at the cost of one layer of indirection
for audit tooling. Acceptable trade.

**Content payloads are the largest update class, and bounded by the entry.**
`content` is a scalar TEXT column with no Zod schema, so the nested-partial
rule does not apply — a content edit's `undo_payload` is the whole pre-edit
prose, and _N_ rewordings of one entry cost _N_ copies of it. At the
projection above (~500 tokens/turn) that is ~1-3 KB per edit, so even a story
whose every reply is edited once adds low single-digit MB. Sized against the
~5 MB ceiling below it does not move the decision, and it is bounded by entry
length rather than story length, which is why it does not compound the way
`op=delete`'s full-row JSON would if deletes were routine.

**Log compaction and payload compression** are deferred. Compaction
(collapsing old update chains into coarser snapshots) would trade
fine-grained deep-rollback for storage. Gzipping `undo_payload` is cheap
but makes raw-DB debugging painful. Revisit only if storage becomes a
real concern — current ceiling (~5MB deltas per large story) is fine.
Whatever a compaction collapses, it keeps each entry's create delta
with its own `action_id` and `log_position`: the memory probe finds a
reply's capture by the first
([`memory/probe.md → What gets captured — light mode (default)`](./memory/probe.md#what-gets-captured--light-mode-default)), and
a turn's span in the log starts at the second
([`diagnostics.md → Cross-tab nav`](./ui/screens/diagnostics/diagnostics.md#cross-tab-nav-per-turn-inspector)).

**User-facing undo (CTRL-Z) is built on top of the delta log.** Every
delta carries an `action_id` that groups it with other deltas produced
by the same user-visible operation. Action boundaries:

- **User direct edit** — one delta, one fresh `action_id`. CTRL-Z
  reverses that single delta.
- **AI reply** — the `story_entries` create delta plus the per-turn
  piggyback deltas (`source = piggyback_tagged_block` on the direct
  tagged-block path, `source = per_turn_classifier` on the synchronous fallback —
  see [`memory/piggyback.md → When piggyback fires`](./memory/piggyback.md#when-piggyback-fires))
  share one `action_id`. Undoing it is a **positional suffix
  reversal** from the turn's start, not merely its `action_id` group,
  so it also sweeps any **periodic-classifier** deltas that landed on
  top of the turn — those carry their own `action_id` and
  `source = periodic_classifier`, and are never an undo target in
  their own right (see the algorithm). The `story_entries` row is
  deleted as the reversal of its `op=create` delta.
- **Chapter close** — the chapter row insert + `story_entries.chapter_id`
  updates across the range + the close's other writes (phases 1–4) all
  share one `action_id`; the passes chained ahead of it as phase 0
  hold their own, like any pass. CTRL-Z collapses the entire batch as a
  single unit, because a user who clicks "undo" expects the whole
  "the chapter closed" event to disappear in one press. A close's
  re-run is one unit too: undoing it brings back the close it
  replaced while its journal can be written back exactly, else undoes
  the chapter's close altogether, and it can't be redone
  ([`memory/chapter-close.md → Re-running a close`](./memory/chapter-close.md#re-running-a-close)).

Algorithm:

1. **Select the target group** — walk back from the head to the most
   recent _undoable unit_ (a user turn, a user edit, or a chapter close,
   auto or manual, or a close's re-run), skipping
   `source = periodic_classifier` deltas.
   Background classifier work is never an undo target; its `action_id`
   exists only for crash recovery, so a classifier commit sitting at the
   literal head is stepped over.
2. **Reverse by group content:**
   - **Prose turn** (the group creates a `story_entries` row) — reverse
     the positional suffix from the turn's first `log_position`
     (`≥ N`), exactly as rollback does. This carries the
     periodic-classifier deltas that piled on top of the turn down with
     it.
   - **Otherwise** (no `story_entries` create — a field edit, a
     chapter-close batch) — reverse just that `action_id` group.
     Periodic-classifier deltas above it describe unrelated turns and
     stay put, except any that name a row the group created or that added
     again a pair the group deleted, which the reversal's closure takes
     with it; where one wrote a field, list
     term or count the group wrote, the group's undo yields to it. A
     close's re-run is one such
     group: after it reverses, its journal is written back and its
     branch's redo stack clears; when the journal can't be written back exactly, the
     chapter's other close groups reverse with it, undoing the close as
     a delete does
     ([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
3. Reverse the selected deltas newest-to-oldest via their `undo_payload`,
   move them onto the branch's in-memory redo stack (not persisted), and
   remove them from the `deltas` table.

Redo re-applies from the in-memory stack, including the rows the
closure took with the group and the prior values the undo rewrote on
surviving deltas of the rows it restores, so undo and redo stay exact
inverses; a sweep's rows stay out, since the clamped watermark
re-derives them. A
close's re-run has no redo: its undo writes a journal back, which redo
can't replay, so re-running is the way back, and its undo clears the
branch's stack, whose snapshots can hold the re-run's values.

**One redo stack per branch.** A delta-logged write clears its own
branch's stack. A write on one branch can't touch another's rows or log
positions, so another branch's stack stays exact. A story-level write
clears no stack: the one redo a definition save can contradict leaves a
branch without the lead a new mode or narration needs, a state
[The lead](#the-lead) already handles, since the branch's next turn
refuses and says why. Undo on a branch, look at another branch
or story, and Redo is still waiting on return; a fork leaves the
parent's stack as it was. Deleting a branch or a story drops its
stacks. Redo is runtime-only; no schema support needed. If the app
restarts, redo history is lost (acceptable — this matches editor
conventions).

This co-exists cleanly with entry-level rollback: CTRL-Z is
action-granular ("undo my last thing"), rollback is entry-granular
("take me back to entry 40"). Both use the same reverse-delta mechanism.

#### Survival anchor

The positional suffix (`log_position ≥ N`) assumes commit order matches
narrative order. The lagging periodic classifier breaks that — it commits
facts about old, surviving turns at new tail positions, so a bare suffix
sweep of a later turn would over-reverse valid facts about turns that
aren't being undone (it fires even on regenerate-the-last-reply, when a
catch-up pass landed between the reply and its regenerate).
`deltas.entry_id` is the **survival anchor** that fixes it: _reverse this
delta iff this entry is reversed_. With `B` the earliest entry the
reversal removes (the undone turn for regenerate / CTRL-Z-of-a-turn;
`M+1` for a rollback that keeps `M`) and `N` its first `log_position`,
the sweep reverses

```text
log_position ≥ N  AND  ( entry_id IS NULL OR position(entry_id) ≥ position(B) )
```

where `position()` reads `story_entries.position`. A foreground turn
anchors only its entry's create to the turn; its fold's state writes
carry a `null` anchor. Both reverse with the turn, since a turn's own
deltas sit at or after its first `log_position`, and `null`-anchor
deltas always reverse, exactly as before. To find a turn's writes, read
its run's `action_id`, which every delta of the turn shares. Only a
lagging background
delta whose anchor is below `B` is spared. A background delta therefore
survives only if its anchor entry survives — no orphans or dangling
anchors by construction. Two exceptions run the other way. A
background delta naming a row the reversal removes goes with it
whatever its anchor, so a fact about a surviving turn cannot name a
row that exists nowhere. And one that added again a pair the reversal
restores goes too, since only one row can hold the pair
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
A `state` reference the reversal registers is cleared instead: a place
whose parent the reversal removes stays and becomes unplaced, and a
character whose faction it removes stays with none. The same predicate drives
[branch fork's rewind](#branch-model), and is orthogonal to the
[interrupt](./generation-pipeline.md#prose-reversals-and-the-interrupt),
which cancels an in-flight pass or close, not committed deltas.

For this to hold, background-source (`periodic_classifier`) deltas stamp
`entry_id` with per-fact **provenance**, a chapter close's with its end
entry, and translation deltas with their target's content-defining-delta
anchor — see
[classifier.md → Provenance attribution](./memory/classifier.md#provenance-attribution)
and [Translation](#translation).

**The anchor is the entry a delta is _about_, not the actor who wrote
it.** A user edit anchors on the same rule as everything else: an edit
whose subject is a specific entry — `metadata.worldTime`,
`sceneEntities`, `currentLocationId`, per
[Entry metadata shape](#entry-metadata-shape) — stamps that entry, so
correcting an old entry from the reader and then rolling back a later
turn keeps the correction on the entry that survives. A content edit anchors the same way, on the same rule: its subject is
the entry whose prose changed. A chapter close anchors every delta on
the chapter's end entry, the entry its work rests on, so a rollback past
that entry spares it. `null` is for deltas with no entry subject at all:
direct edits to entities / lore / threads / happenings.

The same `B` clamps the per-branch classifier watermark —
`processedThrough ← min(processedThrough, position(B) − 1)`, in the sweep
transaction (see
[classifier.md → Persistence](./memory/classifier.md#persistence)) — so
re-generated or rolled-back turns are re-processed. Because the predicate
already spared every surviving turn's facts, re-processing resumes at `B`
and never re-derives a spared fact: no duplicate happenings on a normal
reversal. (Redo of a classifier-processed turn does not restore
`processedThrough`, so it may re-derive that turn; the duplicate
happenings are cleaned at chapter-close dedup, inside the existing
tolerance.)

### Happenings & character knowledge

**Decided:** plot-progression-as-monolithic-table (the old `story_beats`)
is split into two layers with clean responsibilities:

- **`happenings`** — the atomic unit of "what occurred / exists as a
  knowable fact." Covers scene events during play, pre-story history,
  ongoing states, and scheduled/future happenings. Two link tables
  connect outward:
  - `happening_involvements` — which entities took part in it
    (character, location, item, faction; optional free-form `role`
    label — actor / target / site). Participation, not aboutness: an
    entity the prose merely mentions is not involved. Nor is
    participation presence — an absent target, a faction, or the place
    it happened all take part without appearing in `sceneEntities`,
    which carries only characters and items.
  - `happening_awareness` — which characters know about it, with
    `learned_at_entry_id`, `decay_resistance` (per-character pin signal,
    set by classifier severity at extraction; tunable by the user, a
    0-to-1 field in the Plot panel, and by lore-mgmt at chapter close —
    see
    [docs/memory/retrieval.md → Pinning](./memory/retrieval.md#pinning--decay_resistance)),
    `retrieval_count` (delta-logged operational counter the ranker
    increments on injection; drives the high-frequency review at
    chapter-close phase 3d), and a free-form `source` descriptor
    ("overheard in tavern" / "told by Jorin" / "witnessed firsthand")
    that the LLM authors and we use verbatim in prompts. No `relation`
    enum — the source text carries that information more expressively,
    and the LLM wants to write it in natural language anyway. This
    **is** character memory — no separate memory table. "What does
    Aria know?" is just a query against awareness links where
    `character_id = Aria`. Happenings with `common_knowledge=1` skip
    awareness links entirely (no need to write N identical rows for
    "everyone knows the king is dead"). A
    `UNIQUE(branch_id, character_id, happening_id)` constraint ensures
    upsert semantics in the classifier and user-edit paths — duplicate
    awareness rows can't accumulate at the DB level.

    Old `salience REAL` field was dropped — replaced by the
    `sim_blend × recency_factor` model in the retrieval ranker, where
    `recency_factor` integrates `decay_resistance` for the ageing
    story. Old salience was content-blind; the new model is
    content-aware (`sim_blend` recomputes per turn against the current
    scene). See
    [docs/memory/retrieval.md → The ranker](./memory/retrieval.md#the-ranker).

- **`threads`** — the broader view: quest tracker, overarching arcs,
  ambient plot pressures. Freeform `category` + `icon` (string key from a
  preset catalog). Statuses: `pending | active | resolved | failed`.
  Resolved means "done successfully / achieved"; failed is distinct because
  lumping them together loses useful information.

This shape solves the character-omniscience problem (story knowledge ≠
character knowledge; awareness links are the filter) and addresses the
events-vs-beats name collision (events are happenings now; threads don't
have an enum kind anymore).

**On the two time fields on `happenings`:** `occurred_at_entry_id` and
`temporal` look overlapping but measure orthogonal axes.
`occurred_at_entry_id` references the narrative entry the happening
occurred at — present for happenings that occurred during play, used for
rollback ordering (via the entry's `position`) and scene-based retrieval.
The actual in-world time for a narrative happening is **derived** from the
referenced entry's `metadata.worldTime` (see "Entry metadata shape" and
"In-world time tracking" below). No duplication on `happenings`.
`temporal` is only populated when there is no narrative entry to
derive from (pre-story history, scheduled future, ambient backdrop) —
its free-form text is the anchor because out-of-narrative happenings
have no entry to reference. `occurred_at_entry_id`
and `temporal` are **mutually exclusive per row**, enforced both
at the SQLite level (CHECK constraint at table-create time:
`CHECK (occurred_at_entry_id IS NULL OR temporal IS NULL)`) and at
the Zod boundary on form/import. The DB constraint is the floor;
the Zod check is the friendlier validation surface. `threads` don't carry
`temporal` because threads only exist during narrative and always
resolve via entry references (same worldTime-derivation story as
happenings).

**Entry references are IDs, not positions.** `occurred_at_entry_id`,
`learned_at_entry_id`, and the two thread `*_at_entry_id` columns store a
branch-scoped `story_entries.id` (FK-less, resolved via `(branch_id, id)`
like every other entry reference — `deltas.entry_id`,
`chapters.start_entry_id`, `probe_captures.target_entry_id`), not the
`position` integer. Ordering comparisons derive `position(entry_id)` at
query time, exactly as the [survival anchor](#survival-anchor) predicate
does. Positions get reused — after a rollback the next turn reclaims the
freed `position` with a new entry id — so a stored position can silently
re-point to a different entry, whereas a stored id dangles detectably (it
resolves to no row) if its target is ever rolled away. This also aligns
the schema with the Plot screen's entry-ref pickers, which were already
designed around entry ids. **Absent refs are `NULL`, never `''`** — an
empty string would pass the `happenings` mutual-exclusivity CHECK and
break position derivation; the Zod/action layer normalizes empty to null.

**Context-bloat note:** for long-running stories, character awareness
lists grow unbounded — projected scale is thousands of happenings and
tens of thousands of awareness rows on a 30+ chapter story per
[docs/memory/retrieval.md → Scale assumptions](./memory/retrieval.md#scale-assumptions).
This is handled at injection time (per-type budgets with hard
partitions, top-200 pre-filter, MMR-diverse selection,
`sim_blend × recency_factor + kw_boost` scoring with high-similarity
bypass for revival of decayed memories) and by chapter-close lore-mgmt
(awareness pin tuning, happenings consolidation). Schema is mostly
unchanged from the bloat angle; the storage profile remains workable
at v1's projected volumes.

### Translation

**Decided:** translation of LLM-generated user-facing content (narrative,
user action text, entity names/descriptions, lore bodies, thread titles,
happening descriptions — everything the LLM produces) is stored in a
dedicated `translations` table with a polymorphic target, rather than as
per-column `translated_*` fields on each source row.

Rationale: the old app spread `translated_name`, `translated_description`,
`translated_relationship`, etc. across every world-state table — column
proliferation that also hard-coded "one target language" and lost prior
translations if the user reconfigured. Dedicated table fixes all three.

**What is a translation target.** Any user-facing in-story text — AI-generated
world-state and narrative shown to the user (source → target)
and the user's own submitted action text (target → source). The per-kind
field lists (here, and architecture's `display-translation` phase) are
illustrative, not exhaustive: any user-facing column on a target row
(e.g. `chapters.theme`, `entities.retired_reason`, `lore.category`) is a
target by this rule. NOT targets: `stories.definition`
(`genre.promptBody` / `tone.promptBody` / `setting`) — user-typed
source-language authoring input consumed by the AI, never displayed
translated — and structural / id / numeric / provenance fields.

**Shape:**

- `(branch_id, id)` composite PK (translations fork with branches like
  every other branch-scoped table)
- `target_kind` + `target_id` = polymorphic FK (same convention as
  `deltas.target_table` / `target_id`)
- `field` names the translated field on the source row. Supports nested
  paths (e.g. `state.condition` on entities) for kind-specific state JSON
- `language` is an ISO 639-1 code; multiple target languages coexist
- UNIQUE(branch_id, target_kind, target_id, field, language) prevents
  duplicate translations per (source field, language)

**Deltas participate.** `deltas.target_table` includes `translations`.
Translation writes that **succeed** produce deltas under the same
`action_id` as the originating action — so if the classifier creates
a new entity that triggers a translation write, a single CTRL-Z
reverses both the entity and its translation atomically.

**Survival anchor.** A translation delta's `entry_id` (the
[survival anchor](#survival-anchor)) is the anchor of its target's
**current content-defining delta** — the target's top-of-chain delta at
translation time. For an inline translate-on-create this coincides with
the originating action's anchor, so both reverse together (above). A
decoupled re-translation (the `translation-retry` pipeline) commits under
its own `action_id` at a tail position; the content anchor makes a
positional reversal keep the translation exactly as long as the content
it translates survives — never a stale survivor, never an over-reversed
miss.

Translation calls that **fail** (per-call exhaustion in the
`display-translation` phase, see
[`architecture.md → Graceful degradation contract`](./architecture.md#graceful-degradation-contract))
produce no delta — the source write stands without a translation row
and render falls back to source. The promise weakens to **atomic when
present**: rows that land reverse atomically with their source; rows
that didn't land never existed; nothing to reverse.

Retry-created rows from the `translation-retry` pipeline carry the
retry pipeline's own `action_id`, not the originator's. CTRL-Z of
the originating turn does not select them by `action_id`, but one
whose target the turn created goes with that target: the reversal's
closure takes every row naming a removed row, a translation by its
`target_kind` included
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)),
and redo restores both. Hard-delete of a source row cleans up via
existing branch-cascade rules and per-row action-layer cleanup writes.

**Runtime:** Zustand loads translations into an index
`Map<(kind, id, field, lang), string>` for O(1) render-time lookup. UI
renders translated text when a translation exists for the current
language + field, else falls back to the source. The
`display-translation` phase writes translation rows via Zustand
actions, same pattern as every other state mutation.

**Scope reminder:** this table handles LLM-authored content only.
Translation of the app's own UI strings (menus, buttons, settings) is a
separate concern — handled by `i18next` at the UI layer, backed by
`locales/*.json` files in the repo.

### Chapters / memory system

**Decided:** chapters are first-class, per-branch, user-visible. They
segment the narrative into named, summarized ranges and provide the
cadence trigger for the chapter-close pipeline.

This section captures the storage / atomic-commit contract; the
pipeline phases, lore-mgmt sub-jobs, and memory architecture more
broadly are designed in [`docs/memory/`](./memory/README.md).

**Open chapter has no row.** Only closed chapters are persisted as
`chapters` rows. Entries in the "open region" (after the latest
closed chapter's end; a `system` row is never part of it) simply have
`chapter_id IS NULL` until a chapter is created that includes them.

**Boundary trigger.** Per-story token threshold
(`stories.settings.chapterTokenThreshold`, default 24k, user-configurable).
When the open region's accumulated token count, the sum
of its entries' `content_tokens`, crosses the threshold AND
`stories.settings.chapterAutoClose=true`, the chapter-close pipeline
fires. With `chapterAutoClose=false`, the UI shows a "ready to close"
indicator but doesn't auto-fire. User can also manually trigger
chapter-create at any time, picking the ending reply explicitly. A
chapter ends only on an `ai_reply`.

`content_tokens` counts stored `content`, in o200k through `countTokens`,
so it's the source language on a translated story. It's written with the
entry, on a content edit, and restored by that edit's undo.

`chapters.token_count` is a snapshot at close, the sum of `content_tokens`
over the chapter's non-system entries: an edit in a closed chapter leaves
it, and a re-close after a delete recomputes it.

**Chapter-close is the single cadence trigger** for the 5-phase
pipeline (catch-up classifier, boundary selection, chapter metadata,
lore management, lifecycle review). Phases 1–4 share one `action_id`
so a single CTRL-Z reverses the entire chapter-close; phase 0 is
ordinary periodic-classifier passes chained ahead of it, each in its
own group. See
[docs/memory/chapter-close.md](./memory/chapter-close.md) for the
full pipeline design.

**Chapter summaries become a retrieval candidate pool.** Closed
`chapters` rows feed the chapter-summaries retrieval pool — each
chapter's `summary` (plus `theme` and `keywords`) is embeddable and
ranks against the per-turn query stack. Matched chapters also boost
happenings within their range (chapter-match boost). See
[docs/memory/retrieval.md → Candidate pools](./memory/retrieval.md#candidate-pools).

**Per-branch, forks cleanly.** Each branch has its own `chapters`
rows with its own IDs. On branch creation, chapter rows (and all
other state) are copied to the new branch up to the fork point.
Edits to a chapter's title or summary on one branch don't leak to
siblings. If the fork point is inside what would have been a closed
chapter on the parent, the new branch simply never sees that
chapter's closure events — those deltas happened after the fork
point and aren't copied.

**No chapter-boundary restrictions on rollback or branching** — see
Branch model above. Chapters are user-visible structure, not
gatekeepers.

**Deleting a chapter undoes its close, not its entries.** The latest
chapter only, in two modes, a full reversal of the close or only the
divider. See
[docs/memory/chapter-close.md → Deleting a chapter](./memory/chapter-close.md#deleting-a-chapter).

### Backup & export format

**Decided:** two separate, single-purpose operations. No zip bundling.

1. **Full backup** — produces a `.sqlite` snapshot via `VACUUM INTO`,
   plus a failsafe JSON dump of each story bundled alongside (same file
   or adjacent — packaging shape parked, see
   [`parked.md → Backup / export packaging shape`](./parked.md#backup--export-packaging-shape)).
   Intended for full-app restore. Also copies the assets directory
   since media lives on disk, not in SQLite.

2. **Per-story export** — produces a single self-contained `.avts`
   file for one story, wrapped in the standard
   [Aventuras file envelope](#aventuras-file-format-avts) for
   version-tagged imports. Binary assets are embedded as base64 or
   sidecar files (packaging shape parked, see
   [`parked.md → Backup / export packaging shape`](./parked.md#backup--export-packaging-shape)).
   Intended for sharing / archiving / migration. What it carries is
   settled table by table below.

The two have genuinely different purposes and the old app's conflation
into a single zip produced friction — users invoking "backup" got a
story export they didn't want, and vice versa. Split avoids that.

**What a per-story export carries — the rule.** The strip / travel
split is not ad hoc. It falls out of one invariant: **every
delta-logged table must travel.** `deltas.target_table` enumerates
twelve tables; stripping any of them while keeping the delta log
corrupts reverse-replay (CTRL-Z, rollback, crash-recovery). So the
strip set can only be drawn from **non-delta-logged** tables, and
within those only the ones holding no story content — reproducible
caches, diagnostics and wizard working state. `embeddings` (a cache),
`probe_captures` and `pipeline_runs` (diagnostics) and
`wizard_sessions` (an unfinished wizard's state) are exactly those
tables. Stripping them is safe; stripping anything else is not.

**The table-by-table manifest.** Every table in the schema has a row
below. A schema addition is **incomplete until its export
disposition is added here** — the forcing function that keeps the
manifest exhaustive.

| Table                     | Disposition               | Rationale                                                                                                                                                                                                          |
| ------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `stories`                 | Travels — fields stripped | The story row. `settings.models`, `settings.embedding_provider_id`, `settings.embedding_model_id`, `settings.embedding_upgrade_declined` omitted (see below). All other `settings` and all of `definition` travel. |
| `branches`                | Travels                   | All branches. Branch container — not delta-logged, but story content.                                                                                                                                              |
| `story_entries`           | Travels                   | All entries, all branches; `metadata` JSON included.                                                                                                                                                               |
| `entities`                | Travels                   | `embedding_stale` travels as-is; the post-import re-index reconciles it. `is_lead` travels; an import refuses a branch with more than one lead.                                                                    |
| `lore`                    | Travels                   | Delta-logged story content.                                                                                                                                                                                        |
| `threads`                 | Travels                   | Delta-logged story content.                                                                                                                                                                                        |
| `happenings`              | Travels                   | Delta-logged story content.                                                                                                                                                                                        |
| `happening_involvements`  | Travels                   | Delta-logged link table.                                                                                                                                                                                           |
| `happening_awareness`     | Travels                   | Delta-logged link table; `retrieval_count` travels.                                                                                                                                                                |
| `character_relationships` | Travels                   | Delta-logged story content.                                                                                                                                                                                        |
| `chapters`                | Travels                   | Delta-logged story content; `close_report` JSON included.                                                                                                                                                          |
| `branch_era_flips`        | Travels                   | Delta-logged narrative state.                                                                                                                                                                                      |
| `translations`            | Travels                   | Paid LLM output; carries no provider or model coupling (see below).                                                                                                                                                |
| `entry_assets`            | Travels                   | Delta-logged link table.                                                                                                                                                                                           |
| `deltas`                  | Travels                   | The delta log itself; every other table's integrity depends on it.                                                                                                                                                 |
| `reversal_journals`       | Travels                   | The undo half of a close's re-run group; without it CTRL-Z of the re-run couldn't restore the close it replaced.                                                                                                   |
| `assets`                  | Dependency — carried      | Referenced rows only, collected via `entry_assets` and `stories.cover_asset_id`. Binary embedded.                                                                                                                  |
| `vault_calendars`         | Dependency — carried      | The one referenced custom-calendar row, embedded (see below). Built-ins resolve by id and carry nothing.                                                                                                           |
| `embeddings` (`vec0`)     | Stripped                  | Reproducible from source content; model-space-bound. Not delta-logged.                                                                                                                                             |
| `probe_captures`          | Stripped                  | Diagnostic, not story state; not delta-logged; FIFO-evicted; deep-mode vectors model-bound. Branch-forking already drops them.                                                                                     |
| `pipeline_runs`           | Stripped                  | Run bookkeeping for this setup's diagnostics and recovery; not story state, not delta-logged.                                                                                                                      |
| `wizard_sessions`         | Stripped                  | An unfinished wizard's working state, not story content; a story is exported from the library, not the wizard.                                                                                                     |
| `app_settings`            | Does not travel           | Global singleton; sources the strip list, never itself exported.                                                                                                                                                   |

**Story-internal IDs import verbatim; dependency references
resolve.** Story-scoped IDs — `branch_id`, delta `target_id`, the
id-references buried in `entities.state` JSON — import unchanged,
because the whole story scope imports together. The two
**dependency** rows behave differently: `entry_assets.asset_id`
resolves to the importer's existing asset on a content-hash match,
and a custom `calendarSystemId` may be rewritten on calendar fork
(see below). Dependency-table references resolve against the
importer's rows; story-internal references do not.

**Stripped `app_settings` references.** Four `stories.settings`
fields plus the `vec0` vectors are meaningless on another setup and
are omitted from the envelope: `stories.settings.models[agentId]`
(per-agent model overrides, their call settings with them, since each
names a provider of the exporter's), `stories.settings.embedding_provider_id`
(an `app_settings` provider reference),
`stories.settings.embedding_model_id` (embedding model choice),
`stories.settings.embedding_upgrade_declined` (a prompt declined
against the exporter's app default, which would suppress a legitimate
prompt on the importer's), and `vec0` vectors (reproducible cache, not
source data). On import the stripped slots take the importer's local
defaults: `models` empty, and every embedding field copied from
`app_settings` — the same path new-story creation follows. The
re-index pipeline runs post-insert using the importer's embedder —
same compute as a deliberate
[Model swap UX](./memory/retrieval.md#model-swap-ux) pass; until it
completes, imported embeddable rows have no `vec0` vectors and
retrieval treats them as stale. The import dialog surfaces the
re-index cost up front ("Importing 'Story title'. Will index memory
using your current embedder (~N entries, ~M seconds)."). Imported
stories therefore never carry foreign`app_settings` references in
the first place; the provider / profile deletion-semantics design
has zero interaction with the per-story import flow.

**The calendar dependency.** A story's
[`definition.calendarSystemId`](#story-settings-shape) resolves
against the merged calendar registry — built-ins (in code, present
on every install) or `vault_calendars` rows (local to the
exporter). A built-in id resolves directly on the importer and
carries nothing; this assumes the importer's set of built-in
calendars covers the exporter's, so adding a built-in calendar is
treated as a format-version change, not a silent addition. A
**custom** calendar does not exist on the importer, so the export
embeds it: when `calendarSystemId` resolves to a `vault_calendars`
row, a `calendar` sub-object — `{ id, name, definition }`, the same
shape as the standalone `aventuras-calendar` payload — rides inside
the `aventuras-story` envelope. On import, for that embedded
calendar:

1. **No `vault_calendars` row with that `id`** — insert the embedded
   calendar as a new row (`favorite = 0`). The story points at it.
2. **Row exists and its `definition` structurally equals the
   embedded `definition`** — dedup. The story points at the existing
   row; the embedded copy is discarded. `name` and `favorite`
   differences are ignored — they are per-user library preferences,
   and worldtime display depends only on `definition`.
3. **Row exists but its `definition` differs** — fork. A matching
   `id` does not prove a matching calendar (both sides may have
   edited a shared clone). Allocate a fresh `cal_` id, insert the
   embedded calendar under it, and rewrite the story's
   `calendarSystemId` to the new id. The importer's existing same-id
   row is left untouched — a story import never mutates the
   importer's library.

Fork rather than reuse on divergence because
`definition.worldTimeOrigin` is a `TierTuple` keyed to the
exporter's calendar's tier shape, and `branch_era_flips` were
authored against it; the embedded calendar is the one the story was
authored under, so pointing at it keeps those consistent. Only
`calendarSystemId` is rewritten.

A newly inserted calendar (cases 1 and 3) gets ` (story import)`
appended to its `name` — a one-time, user-editable default label
for Vault transparency, appended only when the name does not already
end with the suffix so the re-export chain cannot accumulate it. The
import dialog notes when a custom calendar is added, worded as a
divergence notice in the fork case. Export can always resolve a
story's `calendarSystemId`: a custom calendar in use by a story
cannot be deleted —
[`calendars.md → Delete safety`](./ui/screens/vault/calendars/calendars.md#delete-safety)
blocks deletion while `usage_count > 0`. When packs ship (post-v1),
`stories.settings.activePackId` and `packVariables` will reference
global pack content and inherit this same dependency-carry pattern;
they are null at v1, so nothing is carried for them yet.

**Translation rows travel in full.** The branch-scoped
[`translations`](#translation) table is exported with the story —
every row, all branches, no language filtering. Translation rows are
paid LLM output, not a reproducible cache: unlike `vec0` vectors
they carry no provider or model reference, so nothing setup-specific
needs stripping. They are also delta-logged (`deltas.target_table`
includes `translations`), so stripping them while keeping the delta
log would corrupt reverse-replay. `stories.settings.translation`
(`enabled`, `targetLanguage`, `granularToggles`) likewise travels
untouched. An imported story is therefore self-consistent — rows and
settings agree, it renders bilingually as authored, and the
outstanding-miss count is zero. New translations on the importer's
side use the importer's default translation agent; pre-existing rows
are backend-agnostic plain text and need no reconciliation.

### Aventuras file format (`.avts`)

**Decided:** `.avts` is the canonical extension for all
Aventuras-flavored import/export content. Every supported content
type — stories, calendars, future packs / scenarios / templates —
serializes as a JSON envelope with a stable header. Same extension
across all kinds; the `format` field inside identifies what the file
contains.

**Envelope shape:**

```json
{
  "format": "aventuras-<kind>",
  "formatVersion": "<major>.<minor>",
  "exportedAt": "<ISO 8601 timestamp>",
  "<kind>": {
    /* the content payload */
  }
}
```

The content key matches the kind (`story` for `aventuras-story`,
`calendar` for `aventuras-calendar`, etc.) — readable both
machine-side and to a human inspecting the JSON.

**Kinds shipped in v1:**

| `format`              | Content                                                                                                                                             | Defined by                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `aventuras-story`     | Single story (branches, entries, world…)                                                                                                            | [Per-story export](#backup--export-format)             |
| `aventuras-calendar`  | Single CalendarSystem definition                                                                                                                    | [calendar-systems/spec.md](./calendar-systems/spec.md) |
| `aventuras-entity`    | Single entity (character / location / item / faction). Payload carries a `kind` discriminator; schema is a discriminated union over the four kinds. | [Diagram → entities](#diagram)                         |
| `aventuras-lore`      | Single lore entry. Separate format from `aventuras-entity` because lore is a distinct kind in the data model.                                       | [Diagram → lore](#diagram)                             |
| `aventuras-thread`    | Single thread (plot strand).                                                                                                                        | [Diagram → threads](#diagram)                          |
| `aventuras-happening` | Single happening (timestamped plot event).                                                                                                          | [Happenings](#happenings--character-knowledge)         |

Per-row formats (`aventuras-entity` / `-lore` / `-thread` /
`-happening`) drive World/Plot per-row import via
[`ImportDialog`](./ui/patterns/import-dialog.md). `aventuras-entity`
consumers in particular must pass a kind-narrowed zod schema to the
dialog so a wrong-kind JSON in a per-kind slot surfaces as a
payload-error rather than emitting a wrong-kind payload — see the
[ImportDialog per-host integration](./ui/patterns/import-dialog.md#world-per-row-entity-import)
for the pattern.

Per-row payloads carry one row's portable columns under the keys the
app itself uses (camelCase, as the raw JSON viewer shows them; an
entity's `state` keeps its stored keys). They leave out the
server-owned columns (`id`, `branch_id`, `embedding_stale`,
`name_collision_flag` with its partner and reason, the timestamps), the
lead flag
and every branch-local id: the entity and entry references inside an
entity's `state`, a thread's or happening's entry references, and
link rows such as involvements, awareness and relationships. A
per-row file is meant to land on any story, where those ids would
dangle. On import such
keys are dropped, not rejected, and the row is created with a fresh
id. One is read before it is dropped: a happening's
`occurredAtEntryId` still counts for the
[time-anchor exclusivity](#happenings--character-knowledge), so a
file carrying both it and `temporal` is refused. An imported
entity keeps its status (`staged`, `active` or `retired`, with its
retired reason). A location's `unplaced` flag is left out with its
parent, and an imported location lands unplaced: where it sits on the
new story's map is unknown ([LocationState shape](#locationstate-shape)).

Per-row export files are named `<prefix>-<slug>.avts` by
`avtsFileName` in `lib/avts`. The prefix is the entity's kind for an
entity, else `lore`, `thread` or `happening`. The slug is the row's
name (entity) or title (lore, thread, happening) folded to ASCII: NFKD
with combining marks stripped, lowercased, letters NFKD leaves whole
mapped through a fixed table (`ß` → `ss`, `þ` → `th`, `ŋ` → `ng` and
kin), each run of other characters turned into one hyphen, edge
hyphens trimmed, then capped at 60 characters with any hyphen the cap
leaves at the end dropped. A name that folds to nothing gives
`<prefix>.avts`.

Future kinds (`aventuras-pack`, `aventuras-scenario`, etc.) follow
the same envelope as those features ship.

The `aventuras-story` payload also carries an optional `calendar`
sub-object when the story runs on a user-authored calendar — an
additive, minor-version field; see
[Backup & export format](#backup--export-format).

**Version handling.** `formatVersion` is the load-bearing
compatibility signal. Major bumps signal a hard break; minor bumps
are additive. Importers compare against currently supported versions
and fail clearly:

- File's major < importer-supported → "This file is from an older
  version of Aventuras."
- File's major > importer-supported → "This file is from a newer
  version. Update Aventuras to import."
- Minor mismatches accepted as long as major matches; minor-newer
  fields validated against the schema and ignored if zod doesn't
  recognize them (forward-compatible by zod's default).

**Two import surfaces:**

1. **Per-UI gated** (default in v1). Each surface accepts only its
   matching kind — the Vault calendar editor's `From JSON file…`
   rejects anything that isn't `aventuras-calendar`; story-list's
   `+ Import story` rejects anything that isn't `aventuras-story`.
   Contextual safety: you can't accidentally import a calendar into
   a story slot.
2. **Universal import** (deferred — see
   [parked.md](./parked.md#universal-import-surface)). One
   dispatcher accepts any `.avts`, reads the `format` field, and
   routes to the matching creation flow. Useful for "I have this
   file, just import it." Not blocking v1; per-UI gated covers the
   common cases.

**Legacy `.avt` import** (from the old app) is a separate migration
path with its own format handling, tracked in
[`parked.md`](./parked.md#legacy-avt-migration-import). Not
part of this convention.

**Extension policy.** `.avts` is canonical; UI file pickers
default-filter to it. `.json` is also accepted as input (same
envelope content, different extension) for users who hand-author or
import files from non-Aventuras sources. Output writes always
produce `.avts`. A probe capture's export is outside this convention: a
plain `.json` with no envelope, since nothing imports it
([`memory-probe.md → Export format`](./ui/screens/memory-probe/memory-probe.md#export-format)).

### Assets (images & future media)

**Decided:** binary assets live **externally on disk**, not as SQLite BLOBs. The DB holds only
metadata (`file_path`, `mime_type`, `size_bytes`, `content_hash`).
Change from the old app, which embedded image data as data-URLs in the
DB — that bloated SQLite files and slowed VACUUM.

**Shared across branches via reference.** The `entry_assets` link table
binds an entry to one or more asset rows. On branch creation, `entry_assets`
rows are copied (tiny), but `assets` rows are NOT — both branches point
at the same asset IDs. This is what keeps the hard-fork branching model
operationally cheap despite image-heavy stories.

**Assets are story/branch-agnostic.** Content-hash keying means identical
content naturally dedups. No benefit to scoping tighter.

**Cleanup on delete — trash-can pattern.** When an `entry_assets`
row is removed (rollback, branch deletion, entry deletion) and the
referenced asset's inbound-reference count drops to 0, the same
action sets `assets.pending_delete_at = now()` and atomically
renames the file from `<appdata>/assets/<asset_id>` to
`<appdata>/.trash/<asset_id>`. The `assets` row stays in place so
rollback can resurrect cleanly. From the user's perspective the
asset is gone immediately (no inbound references means no surface
ever finds it); the deferred unlink is a rollback-safety
implementation detail.

The count spans every story, since a [duplicate](#story-duplicate)
shares its source's assets: `entry_assets` rows on any branch of any
story, plus every story's `cover_asset_id`. Removing either kind of
reference trashes the asset only when both counts reach zero. A story
delete drops its own `entry_assets` rows and clears its own cover
reference, so an asset another story still uses never trashes.

**Rollback restoration.** When a delta-replay reinserts an
`entry_assets` row, the action layer checks the target asset's
flag; if `pending_delete_at IS NOT NULL` and refcount > 0
post-insert, it clears the flag and renames the file back from
trash to live. Files already swept (past retention window) are
gone — rollback degrades to "row restored, bytes missing,"
surfaced to the user as a non-fatal warning.

**Trash sweep.** Boot-time pass:
`SELECT id FROM assets WHERE pending_delete_at IS NOT NULL AND pending_delete_at < (now - retentionSeconds)`;
for each, unlink the trash file and
`DELETE FROM assets WHERE id = ?`. Retention window TBD (lean
toward generous — 24+ hours, or tied to CTRL-Z chain depth bound).

**Orphan GC — separate boot pass.** Enumerate `<appdata>/assets/`
(the live dir, not trash); for each file with no row in `assets`,
unlink. Catches crash-between-disk-write-and-DB-commit and
re-upload-over-existing failure modes.

**Caller discipline.** No SQL filter on `pending_delete_at` is
needed in any v1 query path — trashed assets have no inbound
`entry_assets` rows by definition (that's what triggered the
trash), so existing joins through `entry_assets` already exclude
them. The flag is for the sweeper and rollback paths only.
