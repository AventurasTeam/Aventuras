# Per-template variable registry and pack validation

Settles the `lib/prompts/templateContextMap.ts` registry shape (replacing
group-level `required` with exact per-template availability) and the
sibling M7.2 template-read / filter / transitive-include validation
contract before M7.2 exposes pack validation and completes Story Settings.
Designed 2026-11-30; resolves the data-model followup "Per-template vs
per-group `required` variables in `templateContextMap` (M7.2)" and both
adjacent M7.2 registry entries in
[`roadmap.md`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding).

**Status:** Integrated (2026-11-30)

## Why

Two adjacent M7.2 items in `roadmap.md` sit on the same registry and
prompt-validation substrate:

1. **False per-group `required` promises (`roadmap.md`, raised in Slice 5.8).**
   `lib/prompts/templateContextMap.ts` defines variables per `ContextGroup`
   and carries a single `required?: boolean` on `VariableDef`. In
   `chapter` (11 shipped templates across 9 distinct runtime shapes), the
   registry marks `entries`, `previousChapterSummary`, `threads`, `mode`,
   `lead`, and `narration` `required: true` for the entire group — yet
   the seven close tasks receive none of `entries`, `previousChapterSummary`,
   `threads`, or `narration`, `tmpl_chapter_metadata_merge` receives none
   of `entries`, `mode`, `lead`, or `narration`, and `tmpl_chapter_boundary`
   receives none of the six. Meanwhile `wizard` mixes always-emitted
   base keys (`cast`, `opening`, `lore`) with call-shape-only keys
   (`current`, `instruction`, `suggested`) under `required: false`. To
   work around group-level granularity, `templateContextMap.ts` grew
   three ad-hoc exclusion lists (`CLOSE_ONLY_CHAPTER_VARIABLES`,
   `MERGE_ONLY_CHAPTER_VARIABLES`, `BOUNDARY_ONLY_CHAPTER_VARIABLES`).
2. **Unchecked template reads, filters, and macro→macro includes (`roadmap.md`).**
   `validateRegistry` only checks `TEMPLATE_GROUPS` membership and
   one-way `DISPLAY_GROUPS → VARIABLES` names (leaving reverse
   `VARIABLES → DISPLAY_GROUPS` and `category` drift to hand-written
   test helpers). `bundled-pack.test.ts` checks `templateReads` only for
   `generationContext` and `chapter`, and only against the whole group —
   so `tmpl_close_lore` reading `entries` or `closeCharacters`, or
   `tmpl_wizard_opening` reading `current`, passes unnoticed and renders
   blank at runtime. `validatePackIncludes` scans template sources only,
   leaving macro→macro group mismatches, missing macro refs, and include
   cycles unchecked.

## Ground truth from the codebase

- **28 shipped templates (`lib/prompts/ids.ts:7-36`), 19 macros (`L38-60`), 4 active groups + `staticContent`:**
  - `generationContext` (3 templates): `buildGenerationContext`
    (`lib/pipeline/definitions/generation-context.ts:368-596`) always
    emits all 36 `VARIABLES.generationContext` keys (skipping DB work
    behind unread variables via `templateReads(templateId)` and emitting
    empty defaults).
  - `classifierContext` (1 template): `buildClassifierContext`
    (`lib/pipeline/definitions/classifier-context.ts:77-168`) always
    emits all 10 `VARIABLES.classifierContext` keys.
  - `wizard` (13 templates): `wizardTemplateContext`
    (`components/wizard/wizard-assist.ts:119-137`) emits 7 shared base
    keys (`definition`, `leadEntityId`, `lead`, `startTime`, `cast`,
    `opening`, `lore`) plus `guidance`; `wizardLore` and `wizardCast`
    add `suggested`; the 5 `*Refine` templates add `current` and
    `instruction` and currently pass `guidance: ''` even though
    `architecture.md` and `lib/prompts/bundled/wizard.ts:14-17` state
    refine carries no `guidance` (verified none of the 5 refine
    templates read `guidance`, and no test asserts `guidance: ''` on
    refine).
  - `chapter` (11 templates, 9 runtime shapes):
    - `chapterBoundary` (`chapter-close-boundary-call.ts:128`): 4 boundary keys.
    - `chapterMetadata` & `chapterMetadataPart` (`chapter-context.ts:66`): 6 metadata keys (`lead` has `{ name } | null`, no `id`).
    - `chapterMetadataMerge` (`chapter-context.ts:96`): `partSummaries`, `previousChapterSummary`, `threads`.
    - `closeHappenings` (`close-agent/happenings.ts:163`): `mode`, `lead`, `closeWritesSoFar`, `closeHappeningClusters`.
    - `closeAwareness` (`close-agent/close-awareness.ts:289`): `mode`, `lead`, `closeWritesSoFar`, `closeAwarenessRows`, `closeChapterSummary`, `closeChapterTurns`.
    - `closeLore` (`close-agent/lore.ts:77`), `closeIdentity` (`identity.ts:163`), `closeThreads` (`threads.ts:93`), `closeUpkeep` (`upkeep.ts:212`), `closeLifecycle` (`lifecycle.ts:194`): `mode`, `lead`, `closeWritesSoFar`, `closeTurns`, plus each task's own starting-row / cap variables.
- **`VariableDef.required` has zero production readers:** Only set in
  `templateContextMap.ts` and asserted in `templateContextMap.test.ts:100-168`.
- **LiquidJS static-analysis APIs already live in the repo:**
  - `lib/prompts/engine.ts:48-77` already wraps LiquidJS's
    `engine.globalVariablesSync(engine.parseFileSync(key))`, which
    natively handles `for`/`assign`/`capture`/`tablerow`/`increment`/`decrement`
    scopes, `SectionTag.children()` (`lib/prompts/sections.ts:137-139`),
    chained `{% include %}`/`{% render %}`, and include hash parameters
    (catching omitted macro arguments as undeclared reads, verified by
    `lib/prompts/engine.test.ts:191-211`).
  - LiquidJS's public `Template` interface
    (`node_modules/liquidjs/dist/template/template.d.ts:28-36`) exposes
    `children?(partials, sync)` and `arguments?(): Iterable<Value | ValueToken>`,
    and `Value.filters` exposes every `Filter.name`, while
    `engine.filters` holds every built-in filter plus the 7 custom
    filters registered by `lib/prompts/filters.ts:54-62`. No parallel
    regex parser or hand-maintained filter allow-list is needed.
- **Missing runtime parity coverage:** `chapterBoundary`,
  `chapterMetadataMerge`, and all 7 close task renderers currently have
  no parity test asserting their emitted context keys equal the
  registry's.

## Considered approaches

- **Approach A (chosen): Keep the 5 coarse `ContextGroup`s + add exhaustive `TEMPLATE_VARIABLES` + LiquidJS-backed pack validation.**
  Preserves single-group sharing for `macro_close_instructions`,
  `macro_close_prose`, and `macro_wizard_*_context`; documents each
  variable once in `VARIABLES[group]` with `required` removed; adds
  compile-time-exhaustive `TEMPLATE_VARIABLES: Record<TemplateId, readonly string[]>`
  and `variablesForTemplate(templateId)`; derives `DISPLAY_GROUPS` from
  `VariableDef.category`; extends `validatePackIncludes` to macro→macro
  edges and cycles; adds `validatePackVariables` built on LiquidJS's
  `templateGlobals` and `Template.arguments()`/`engine.filters`.
- **Approach B (rejected): Split `ContextGroup` into ~15 fine-grained runtime groups.**
  Gives 1:1 group-to-context identity, but breaks single-group macro
  sharing (`macro_close_instructions` spans 7 tasks, `macro_close_prose`
  5, `macro_wizard_*_context` generate+refine pairs) and duplicates
  shared `VariableDef` entries (`mode`, `lead`, `closeTurns`,
  `definition`, `cast`, etc.) across groups.
- **Approach C (rejected): Keep `VARIABLES[group]` alone with optional `templates?: readonly TemplateId[]` per `VariableDef`.**
  Keeps one table, but makes auditing a template's exact surface require
  scanning every variable in the group and loses TypeScript compile-time
  exhaustiveness when a new `TemplateId` is added.

## Decisions

### 1. Registry shape (`lib/prompts/templateContextMap.ts`)

- **Drop `required` from `VariableDef`.** Per-template availability in
  `TEMPLATE_VARIABLES` is exact (if runtime passes a key to a template,
  it is listed; otherwise it is absent), and value nullability or
  emptiness is expressed by `type` (`string | null`, `Entity[]`, etc.).
- **Type `category` and derive `DISPLAY_GROUPS`.** Introduce
  `DISPLAY_GROUP_NAMES` (`'Story' | 'Entities' | 'Plot' | 'Retrieval' | 'Story Config' | 'Generation Results'`)
  and `DisplayGroupName`, type `VariableDef.category: DisplayGroupName`,
  and derive `DISPLAY_GROUPS` directly from `VARIABLES` (preserving
  `DISPLAY_GROUP_NAMES` order and deduplicating names shared across
  groups). Eliminates the dual hand-maintained grouping noted in
  `templateContextMap.test.ts:17-20`.
- **Keep `CONTEXT_GROUPS` and `TEMPLATE_GROUPS` coarse (5 groups).**
  `VARIABLES[group]` remains the single home for variable definitions
  and powers macro authoring (when editing a macro tagged `group`).
  `chapter`'s `lead` stays one `VariableDef` with type
  `{ id?, name } | null` and its description noting metadata/part carry
  `{ name }` while close tasks carry `{ id, name }`.
- **Add exhaustive `TEMPLATE_VARIABLES`:**

  ```ts
  export const TEMPLATE_VARIABLES: Record<string, readonly string[]> &
    Record<TemplateId, readonly string[]>
  ```

  - `generationContext` (all 3 templates): all 36 names from `VARIABLES.generationContext`.
  - `classifierContext` (`periodicClassifier`): all 10 names from `VARIABLES.classifierContext`.
  - `wizard`:
    - Base generate (`wizardOpening`, `wizardTitleChips`, `wizardDescription`, `wizardGenre`, `wizardTone`, `wizardSetting`): `WIZARD_BASE_VARIABLES` (`definition`, `leadEntityId`, `lead`, `startTime`, `cast`, `opening`, `lore`) + `guidance`.
    - List generate (`wizardLore`, `wizardCast`): `WIZARD_BASE_VARIABLES` + `guidance` + `suggested`.
    - Refine (`wizardOpeningRefine`, `wizardDescriptionRefine`, `wizardGenreRefine`, `wizardToneRefine`, `wizardSettingRefine`): `WIZARD_BASE_VARIABLES` + `current`, `instruction` (no `guidance`; `wizardTemplateContext` omits `guidance` when `undefined`, aligning runtime with `architecture.md`).
  - `chapter`:
    - `chapterBoundary`: `boundaryCandidates`, `boundaryLengthFrom`, `boundaryLengthTo`, `boundaryActiveThreads`.
    - `chapterMetadata`, `chapterMetadataPart`: `entries`, `previousChapterSummary`, `threads`, `mode`, `lead`, `narration`.
    - `chapterMetadataMerge`: `partSummaries`, `previousChapterSummary`, `threads`.
    - `closeHappenings`: `CLOSE_TASK_COMMON` (`mode`, `lead`, `closeWritesSoFar`) + `closeHappeningClusters`.
    - `closeAwareness`: `CLOSE_TASK_COMMON` + `closeAwarenessRows`, `closeChapterSummary`, `closeChapterTurns`.
    - `closeLore`: `CLOSE_PROSE_COMMON` (`CLOSE_TASK_COMMON` + `closeTurns`) + `closeLore`, `closeLoreLimits`.
    - `closeIdentity`: `CLOSE_PROSE_COMMON` + `closeCharacters`, `closeFactions`, `closeSoftCaps`.
    - `closeThreads`: `CLOSE_PROSE_COMMON` + `closeThreads`.
    - `closeUpkeep`: `CLOSE_PROSE_COMMON` + `closeUpkeepRows`, `closeUpkeepHappenings`.
    - `closeLifecycle`: `CLOSE_PROSE_COMMON` + `closeLifecycleRows`.

- **Delete the ad-hoc exclusion lists:** Remove
  `CLOSE_ONLY_CHAPTER_VARIABLES`, `MERGE_ONLY_CHAPTER_VARIABLES`, and
  `BOUNDARY_ONLY_CHAPTER_VARIABLES`.
- **Export query helpers from `lib/prompts`:**
  - `variablesForTemplate(templateId: TemplateId): readonly VariableDef[]`
  - `variableNamesForTemplate(templateId: TemplateId): ReadonlySet<string>`

### 2. Three-layer validation contract

1. **Registry integrity — `validateRegistry` (`lib/prompts/templateContextMap.ts`):**
   Pure, Pack-free consistency check reporting `RegistryIssue`:
   - `unmapped-template` (missing from `TEMPLATE_GROUPS`)
   - `missing-template-variables` (missing from `TEMPLATE_VARIABLES`)
   - `unknown-template-variable` (listed in `TEMPLATE_VARIABLES[id]` but undefined in `VARIABLES[TEMPLATE_GROUPS[id]]`)
   - `duplicate-template-variable` / `duplicate-group-variable`
   - `orphan-group-variable` (defined in `VARIABLES[group]` for an active group present in `templateIds` but absent from every template in that group)
   - `dangling-display-variable` / `ungrouped-variable` (bidirectional `DISPLAY_GROUPS` ↔ `VARIABLES` check, preserving optional override args for negative tests).

2. **Structural include safety — `validatePackIncludes` (`lib/prompts/validate-includes.ts`):**
   Extends template-only include checking to **macro → macro** edges:
   - A template or macro in group `G` (`G !== 'staticContent'`) may include only `G`-tagged or `staticContent` macros.
   - A `staticContent` macro may include only `staticContent` macros (by induction, local edge validity guarantees transitive group safety without cascading duplicate errors onto every template calling one bad macro).
   - DFS over `pack.macros` detects include cycles (`reason: 'include-cycle'`), preventing LiquidJS stack overflow during static analysis or rendering.
   - Emits template-sourced violations (`templateId`, `templateGroup`) and macro-sourced violations (`sourceMacroId`, `sourceMacroGroup`).
   - `loadPack(pack)` continues throwing `PackLoadError` on any violation.

3. **Liquid template-read & filter validation — `validatePackVariables(pack, opts?)` (`lib/prompts/validate-pack.ts`):**
   Pure, non-throwing diagnostic returning `PackVariableIssue[]`:
   - `id-collision` (from `createEngine(pack)`), `include-violation` (from `validatePackIncludes(pack)`), `unmapped-template`, `template-group-mismatch` (`entry.group !== TEMPLATE_GROUPS[templateId]`), `parse-error`, `undeclared-variable`, `unknown-filter`.
   - Pre-gates on `validatePackIncludes` and engine construction so LiquidJS never throws on missing includes or cycles.
   - For each mapped template and each half (`'system'`, `'user'`):
     - Parses with `engine.parseFileSync` inside `try/catch` (`parse-error`).
     - Runs `templateGlobals(engine, templateId, half)` (`engine.globalVariablesSync`), comparing reads against `variableNamesForTemplate(templateId)` ∪ `(opts?.packVariables ?? [])` (`undeclared-variable`). Parameterized `staticContent` macros are validated at their including templates, where include hash parameters bind.
     - Walks parsed `Template[]` via LiquidJS's public `Template.arguments()` and `Template.children(true, true)`, checking every `Value.filters[i].name` against `Object.hasOwn(engine.filters, name)` (`unknown-filter`).
   - **Severity boundary:** Strict zero-issue CI/unit gate for `bundledPack` across all 28 templates; pure warning diagnostics for user-authored packs per [`parked.md → Pack validation contract`](../parked.md#pack-validation-contract). Empty-bundle guards, active+in-scene `injection_mode` lint, system-half stability metadata, unknown `{% section %}` id checks, and editor warning UI remain parked post-v1.

### 3. Parity test coverage (M7.2 implementation)

- `bundled-pack.test.ts`: replace the 2-group `REGISTRY_CHECKED` loop with `expect(validatePackVariables(bundledPack)).toEqual([])` (all 28 templates).
- `chapter-context.test.ts`, `chapter-boundary.test.ts`, `system-half-stability.test.ts`: replace `*_ONLY_CHAPTER_VARIABLES` imports with `TEMPLATE_VARIABLES[templateId]`.
- `wizard-assist.test.ts`: assert exact key equality for base generate (`wizardOpening`), list generate (`wizardLore`), and refine (`wizardOpeningRefine`, asserting `guidance` is absent).
- Close-agent and boundary callers: add runtime key parity tests pinning `Object.keys(context)` to `TEMPLATE_VARIABLES[templateId]` for `chapterBoundary` and all 7 close task renderers.
- New `validate-pack.test.ts` and expanded `templateContextMap.test.ts` + `validate-includes.test.ts` covering every issue variant.

## Adversarial checks performed

- **Verified all 13 `wizard` templates (`lib/prompts/bundled/wizard.ts`):** Confirmed none of the 5 `*Refine` templates read `guidance`, only `wizardLore`/`wizardCast` read `suggested`, only `*Refine` templates read `current`/`instruction`, and `components/wizard/wizard-assist.test.ts` never asserts `guidance: ''` on refine calls.
- **Verified LiquidJS static-analysis APIs (`node_modules/liquidjs/dist/template/template.d.ts`, `liquid.node.mjs`):** Confirmed `Template.arguments()` and `Template.children(partials, sync)` are public typed APIs covering `Output`, `AssignTag`, `EchoTag`, `IfTag`, `UnlessTag`, `IncludeTag`, `RenderTag`, and custom `SectionTag`, and `Value.filters` exposes every `Filter.name` against `engine.filters` without enabling throw-on-first `strictFilters`.
- **Verified `extractIncludes` limitation (`lib/prompts/validate-includes.ts:5`):** Regex scanning misses `{% liquid include ... %}` and sees commented-out `{% comment %}` includes; acceptable for v1's fast pre-parse pass, and M7.2 can optionally keep `extractIncludes` or switch to token scanning while preserving its exported signature.
- **Verified stale doc paths and inbound anchors:** Found stale `src/ai/prompts/templateContextMap.ts` in `docs/architecture.md:569` (actual path `lib/prompts/templateContextMap.ts`) and confirmed all inbound anchors (`#variable-registry-for-the-prompt-editor`, `#macros--reusable-liquid-snippets`, `#pack-validation-contract`) stay stable.
