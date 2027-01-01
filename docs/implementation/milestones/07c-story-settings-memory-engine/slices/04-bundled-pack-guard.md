# Slice 7c.4 — The bundled pack guard

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** none. Day one
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** none. It lands early so the other slices' prompt edits
  are checked as they rebase.
- **Contracts:** provides
  [C7](../milestone.md#c7--prompts-after-the-guard-lands) whole.
  Follows [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon).
- **Gated by C9:** no task. R4's and R6.2's canon text landed with the
  canon pass (2026-12-04). The canon text this PR adds (Scope: in, last
  section) goes into the Variable registry section that pass edited, and
  keeps its text.
- **Unordered pairs, each with a criterion below:**
  - [Slice 7c.5](./05-close-conversations-lore-cap.md): the seven close
    task renders this slice pins, the lore template's wording at a cap
    of 0, the `closeLoreLimits` description, and
    `lib/prompts/bundled/system-half-stability.test.ts`, which this
    slice rewrites and C8 has 7c.5 edit.
  - [Slice 7c.7](./07-regenerate-summary.md): the metadata call it
    parameterises with a `MetadataCallSite`, beside the merge render
    this slice pins
    (`lib/pipeline/definitions/chapter-close-metadata-call.ts:186-189`).
  - [Slice 7c.8](./08-memory-headroom.md): `generation-context.ts`
    and its test. 7c.8 splits the builder into `readGenerationSources`
    and a pure `assembleGenerationContext` and keeps
    `buildGenerationContext`'s signature; this slice edits only
    `generation-context.test.ts`.
- **Read, not edited:** `chapter-close-boundary-call.ts`,
  `chapter-close-metadata-call.ts` (7c.7 edits it), and the close
  agent's task files (7c.5). No other slice of Milestones 7b and 7c
  names `components/wizard/wizard-assist.ts`,
  `lib/prompts/validate-includes.ts`, `engine.ts`, `types.ts`,
  `load-pack.ts`, `bundled/index.ts` or the new `validate-pack.ts`.
- **Size:** about 14 tasks. The analysis over the bundled pack 1; the
  registry's types, `required` and derived display groups 1;
  `TEMPLATE_VARIABLES` and its lookups, with the three chapter-only sets
  and their four test consumers 2; `validateRegistry` 1; macro edges
  and cycles, then the regroup (R4) 2; `validatePackVariables` 2; the
  bundled pack at zero 1; the wizard's call shapes 1; the builders' and
  render sites' parity 2; canon, comments, mutation checks and gates 1.
  If planning lands past 18, split into two stacked PRs: the registry
  and the three validators with the bundled test as the lower, the
  wizard and the parity tests as the upper.

## Goal

CI proves that every bundled template names only the variables its
caller supplies, uses only filters the engine knows, and includes only
macros its group may. It checks names alone: a misspelt field after a
dot (`lead.nmae`) is held by the tests that render prompts, which this
slice completes for the wizard's. This slice delivers `TEMPLATE_VARIABLES`, a
compile-time exhaustive map of every template to the exact keys its
render passes, with its two lookups; a registry without `required`,
with typed categories and derived display groups; `validateRegistry` as
a full self-consistency check; `validatePackIncludes` over macro edges
and cycles; `validatePackVariables`, which holds the bundled pack to
zero issues; the four macros regrouped (R4); and run-time key parity at
every render site. It closes two gaps carried here from earlier
milestones: `validateRegistry` can't catch an undeclared variable, and
a context group promises variables some templates never get.

## Background

The registry defines variables per group with a `required` flag that
is false for most templates of a mixed group, and works around that
with three exclusion lists
(`lib/prompts/templateContextMap.ts:8-17,820-848`). `validateRegistry`
checks two things (`:977-1000`), the include validator reads template
sources only (`lib/prompts/validate-includes.ts:15-45`), and the
bundled test checks reads for two groups against the whole group
(`lib/prompts/bundled/bundled-pack.test.ts:26-32`). One bundled macro
already breaks the include rule canon states: `macro_memory_blocks` is
`staticContent` and includes `macro_entity_state`, a
`generationContext` macro (`lib/prompts/bundled/index.ts:140,143`,
`memory-blocks.ts:15`), which R4 resolves. Canon specifies the target
whole; R6.2 parks the validator's custom-variables option and any
screen for its warnings. Where this summary and canon differ, canon
wins.

## Required reading

- [milestone.md → C7](../milestone.md#c7--prompts-after-the-guard-lands),
  whole; [C8](../milestone.md#c8--shared-files) (the
  `templateContextMap.ts`, parity test, close agent and
  `generation-context.ts` bullets) and [C9](../milestone.md#c9--canon)
- [milestone.md → Open questions](../milestone.md#open-questions): R4
  and R6.2; and
  [Definition of done](../milestone.md#definition-of-done), "The
  bundled pack is checked"
- [architecture.md → Variable registry (for the prompt editor)](../../../../architecture.md#variable-registry-for-the-prompt-editor),
  whole: the target this slice builds
- [architecture.md → Macros](../../../../architecture.md#macros--reusable-liquid-snippets-not-code-side-formatters)
  (the include rule and the refine pair's missing `guidance`),
  [Context groups](../../../../architecture.md#context-groups),
  [Template and macro id space](../../../../architecture.md#template-and-macro-id-space)
  (the half keys an id may collide with) and
  [Custom filters](../../../../architecture.md#custom-filters-the-authors-toolbox)
- [parked.md → Pack validation contract](../../../../parked.md#pack-validation-contract)
  and [Story Settings' Pack tab](../../../../parked.md#story-settings-pack-tab):
  what stays parked
- [Slice 7.15 → First task: the snapshot on the context, and one builder](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md#first-task-the-snapshot-on-the-context-and-one-builder):
  `phaseContextFor` (`lib/pipeline/__tests__/phase-context.ts`), which
  the chapter and close parity tests build their contexts with
- [code-conventions.md → Type design](../../../../code-conventions.md#type-design)
  and [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [A setup import breaks per-file `vi.mock` → How to apply](../../../lessons-learned/test-setup-import-graph-breaks-mocks.md#how-to-apply):
  the parity tests capture `renderTemplate` through a mock of
  `@/lib/prompts`

## Scope: in

### First task: the analysis over the bundled pack (before any change)

This task can sink the approach: if LiquidJS's analysis misreads the
bundled pack, the zero-issue gate needs suppressions. It runs before
any registry edit, on the branch base, and its output goes in
Implementation notes.

- **The run.** For each of the 28 templates and each half, the reads
  `templateGlobals(engine, id, half)` reports (`lib/prompts/engine.ts:48-72`,
  over `engine.globalVariablesSync`), compared with the keys its render
  site passes (the table under `TEMPLATE_VARIABLES` below); the filter
  names a walk of `Template.arguments()` and
  `Template.children(true, true)` finds, against `engine.filters`; and
  every macro-to-macro include edge with both groups.
- **The cases to confirm:** a read inside `{% section %}` counts
  (`SectionTag.children()`, `lib/prompts/sections.ts:137-139`); an
  include's hash keys bind as the macro's own names, its values read
  at the site; a macro's own `assign` isn't a read; a `for` variable
  isn't a read.
- **What a probe found at `a27d38d5c`, LiquidJS 10.27.0**
  (`package.json:127`, read in `node_modules/liquidjs`), for the task
  to re-run, not to trust:
  - every template's reads fall inside its render's keys; the 17
    filter names the pack uses are all in `engine.filters`;
  - the cases above hold;
  - a macro analysed alone reports its include parameters as reads
    (`macro_entity_state`: `e`, `here`, `ids`), so the check runs on
    templates, where the parameters bind;
  - seven macro edges, one of them against the include rule:
    `macro_memory_blocks` (`staticContent`) to `macro_entity_state`;
  - **three blind spots.** A macro is analysed once per half
    (`seen.has(partial.name)`, `node_modules/liquidjs/dist/liquid.node.js:2587`),
    in the scope of its first include site. A name the macro reads is
    reported only if that first site leaves it unbound: an argument
    left out at a later site, or a name a `for`, `assign` or `capture`
    binds around the first site and nothing binds at a later one, goes
    unreported. A macro reading `{{ x }}` included inside
    `{% for x in xs %}` and then bare reports `xs` alone; in the other
    order it reports `x`. Includes aren't isolated, so the enclosing
    scope is visible to the macro. The second: the expression strings
    of six filters aren't analysed (`where_exp`, `reject_exp`,
    `group_by_exp`, `has_exp`, `find_index_exp`, `find_exp`,
    `liquid.node.js:3554-3563`); the pack's one use, a `where_exp`,
    reads only its loop variable (`lib/prompts/bundled/entity-state.ts:39`).
    The third, found at planning: an include whose name is a variable
    (`{% include picked %}`) renders its macro, but the analysis never
    reads that macro and the tag's `partialScope()` is undefined. The
    pack has none. A fourth, found in the closing review: a name only a
    branch or a loop body assigns counts as bound after it. Canon says
    so, and only a test that renders the prompt holds it;
  - **three throws.** A missing macro throws `ENOENT` from the
    analysis, a parse error throws `ParseError`, and an include cycle
    overflows the stack, but only where every macro around it opens
    with its include: a macro counts as seen once its first child is
    analysed (`liquid.node.js:2606-2608`), so any other cycle ends
    quietly, and only the macro-edge walk below finds it. The render of
    either overflows. An unknown filter neither fails the parse nor the
    analysis, so only the filter walk finds it.
- **If the run disagrees,** a read outside its render's keys is a
  bundled bug: the task stops and raises it with the developer before
  the registry is built around it.

### The registry (`lib/prompts/templateContextMap.ts`)

- **`required` goes.** Its 85 lines and the field on `VariableDef`
  (`:8-17`). Presence is `TEMPLATE_VARIABLES`'s; nullability is `type`'s.
- **`category` is typed.** `DISPLAY_GROUP_NAMES`, in canon's order
  (`Story`, `Entities`, `Plot`, `Retrieval`, `Story Config`,
  `Generation Results`), and `DisplayGroupName`, the type of
  `category`, so a stray category is a compile error.
- **`DISPLAY_GROUPS` is derived** from `VARIABLES`: keys in
  `DISPLAY_GROUP_NAMES` order, each name once, though `lead`, `mode`,
  `threads`, `entities`, `definition` and `entries` are defined in
  more than one group. At planning every shared name had one
  category in every group, and the derived groups held exactly the
  hand-kept names, four of them in another order; nothing reads the
  order.
- **`TEMPLATE_VARIABLES`**, typed over `TemplateId`, each entry by the
  names its template's group defines, so a template id without an
  entry and a name the group lacks both fail to compile. Each entry is
  the exact keys the template's render passes, checked against the
  code at planning:

  | Templates                                                                                              | Keys                                                                                                 |
  | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
  | `perTurnNarrative`, `piggybackFallbackClassifier`, `suggestionRefresh`                                 | every `VARIABLES.generationContext` name (38)                                                        |
  | `periodicClassifier`                                                                                   | every `VARIABLES.classifierContext` name (10)                                                        |
  | `chapterBoundary`                                                                                      | `boundaryCandidates`, `boundaryLengthFrom`, `boundaryLengthTo`, `boundaryActiveThreads`              |
  | `chapterMetadata`, `chapterMetadataPart`                                                               | `entries`, `previousChapterSummary`, `threads`, `mode`, `lead`, `narration`                          |
  | `chapterMetadataMerge`                                                                                 | `partSummaries`, `previousChapterSummary`, `threads`                                                 |
  | `closeHappenings`                                                                                      | `mode`, `lead`, `closeWritesSoFar`, `closeHappeningClusters`                                         |
  | `closeAwareness`                                                                                       | `mode`, `lead`, `closeWritesSoFar`, `closeAwarenessRows`, `closeChapterSummary`, `closeChapterTurns` |
  | `closeLore`                                                                                            | `mode`, `lead`, `closeWritesSoFar`, `closeTurns`, `closeLore`, `closeLoreLimits`                     |
  | `closeIdentity`                                                                                        | the same four, then `closeCharacters`, `closeFactions`, `closeSoftCaps`                              |
  | `closeThreads`                                                                                         | the same four, then `closeThreads`                                                                   |
  | `closeUpkeep`                                                                                          | the same four, then `closeUpkeepRows`, `closeUpkeepHappenings`                                       |
  | `closeLifecycle`                                                                                       | the same four, then `closeLifecycleRows`                                                             |
  | `wizardOpening`, `wizardTitleChips`, `wizardDescription`, `wizardGenre`, `wizardTone`, `wizardSetting` | `definition`, `leadEntityId`, `lead`, `startTime`, `cast`, `opening`, `lore`, `guidance`             |
  | `wizardLore`, `wizardCast`                                                                             | those eight and `suggested`                                                                          |
  | the five refine templates                                                                              | the first seven, then `current`, `instruction`; no `guidance`                                        |

  The uniform groups' entries are built from `VARIABLES`, so a new
  `generationContext` variable reaches all three templates. Shared
  runs (the wizard's seven, a close task's three and four) may be
  named constants in the file.

- **Two lookups**, exported from the `lib/prompts` barrel with
  `TEMPLATE_VARIABLES`, `DISPLAY_GROUP_NAMES` and `DisplayGroupName`:
  `variablesForTemplate(id: TemplateId): readonly VariableDef[]`, the
  entry's names resolved against `VARIABLES[TEMPLATE_GROUPS[id]]` in
  entry order, and
  `variableNamesForTemplate(id: TemplateId): ReadonlySet<string>`.
- **The three chapter-only sets go** (`:820-848`), with their
  consumers moved to the entries: `templateContextMap.test.ts`,
  `chapter-context.test.ts` (`:76-84,91-124`, and `:577`, where the
  close-prose probe takes the first close-only name),
  `bundled/chapter-boundary.test.ts:29` and
  `bundled/system-half-stability.test.ts:519`. The last one's probe
  reads every variable a close task's entry holds and the metadata
  call's doesn't, so a new close variable is still held to the system
  half's rule.
- **Comments** that name the old shape: `:11`, `:111`, `:597-598`,
  `:883-884`.

### `validateRegistry`

A pure check of the registry against itself, as canon lists it. It
takes the template ids to check and, for fixtures, a `PromptRegistry`
to check (groups, variables, entries, display groups) defaulting to the
shipped one; planning picks the type's exact shape. `RegistryIssue` keeps its
two kinds and gains the rest:

- `unmapped-template` (no `TEMPLATE_GROUPS` entry) and
  `missing-template-variables` (no `TEMPLATE_VARIABLES` entry);
- `unknown-template-variable` (an entry names what its group doesn't
  define), `duplicate-template-variable`, `duplicate-group-variable`;
- `orphan-group-variable`: defined in a group with templates, listed in
  none of its templates' entries;
- `dangling-display-variable` and `ungrouped-variable`: both directions
  of `DISPLAY_GROUPS` against `VARIABLES`.

On the shipped registry the two unmapped kinds can fire only for an id
outside `TemplateId`, and the two display kinds not at all, since the
groups are derived. An entry's unknown name doesn't compile, and an
edit can trigger the other three. Each kind is
proven on a fixture registry. The test helpers that stood in for the
reverse direction (`templateContextMap.test.ts:17-38`) go.

### The four macros regrouped (R4)

`macro_memory_blocks`, `macro_state_emission`,
`macro_suggestion_emission` and `macro_suggestion_emission_json` take
`generationContext` (`lib/prompts/bundled/index.ts:143-152`), under the
comment at `:139`. They read the group's variables directly, which
canon's `staticContent` may not. Every template that includes one is a
`generationContext` template, and their own includes stay legal
(`memory_blocks` to `entity_state`, the two suggestion macros to
`macro_suggestion_voice`, which stays `staticContent`). No template
source changes. The regroup lands in the commit that adds the macro
edges below, or before it, so no commit fails `loadPack(bundledPack)`.

### `validatePackIncludes`: macro edges and cycles

- **Every include edge is checked,** a macro's as a template's: a
  template or macro in group G includes only G or `staticContent`
  macros; a `staticContent` macro only `staticContent` ones. A bad
  macro edge is reported once, at the macro, never again at each
  template that includes it.
- **`include-cycle`:** a walk over the macro edges, a self-include
  included, reports each cycle once, as the macro ids around it
  starting from the smallest. The walk takes no step that can't close a
  cycle, so its cost follows the cycles it reports. Their number can
  itself grow exponentially in a large pack of overlapping ones.
- **The violation shape** (`lib/prompts/types.ts:67-73`). A
  template's violation keeps today's fields, so
  `validate-includes.test.ts`'s existing expectations stand. A macro's
  names `sourceMacroId` and `sourceMacroGroup` where a template's names
  `templateId` and `templateGroup`. A cycle is
  `{ reason: 'include-cycle', cycle: string[] }`. Readers today are
  `load-pack.ts` and tests only; `bundled-pack.test.ts:195`, which
  reads `macroId` off every violation, narrows on `reason` first.
- **`loadPack` rejects all three** through `PackLoadError`, as it does
  today for a template's (`lib/prompts/load-pack.ts:21-25`). A cycle
  would otherwise overflow the stack at the first render.
- `extractIncludes` stays the regex it is (`:5-11`). It misses an
  include inside a `{% liquid %}` tag, which the analysis still
  follows: the next validator catches a missing macro or an undeclared
  read there, but not a group mismatch. A cycle there is caught, as a
  `parse-error`, only when every macro around it opens with its include.
  No bundled source has such an include, and a test holds the pack to
  that: for each source, the set of ids the regex finds equals the set
  of names in the include tags the parser finds, 54 tags in all
  (criterion 13).

### `validatePackVariables` (`lib/prompts/validate-pack.ts`)

```ts
export type PackVariableIssue =
  | { kind: 'id-collision'; id: string }
  | { kind: 'include-violation'; violation: IncludeViolation }
  | { kind: 'unmapped-template'; templateId: string }
  | {
      kind: 'template-group-mismatch'
      templateId: string
      group: ContextGroup
      registryGroup: ContextGroup
    }
  | { kind: 'parse-error'; templateId: string; half: TemplateHalf; message: string }
  | { kind: 'undeclared-variable'; templateId: string; half: TemplateHalf; name: string }
  | { kind: 'unknown-filter'; templateId: string; half: TemplateHalf; name: string }

export function validatePackVariables(pack: Pack, registry?: PromptRegistry): PackVariableIssue[]
```

Pure and non-throwing: it returns issues and never builds what would
throw. `registry` is a test seam, not the parked custom-variables
option: the registry to check against, the same shape
`validateRegistry` takes, defaulting to the shipped one, so a fixture
pack's templates need no shipped template's entry.

- **Collisions first.** It applies `createEngine`'s rule itself (a
  macro id equal to a template id or a half key,
  `lib/prompts/engine.ts:25-29`), reports each, and with any stops
  there, since no engine can be built.
- **Then includes.** Each violation `validatePackIncludes` finds
  becomes an `include-violation`. A template whose includes reach a
  missing macro or a cycle isn't analysed: the analysis can throw or
  overflow. A group mismatch doesn't stop the analysis.
- **Then each template:** `unmapped-template` when the registry has no
  entry for its id (it is still parsed and its filters walked, with no
  variable check); `template-group-mismatch` when the pack's group
  isn't the registry's (it is still checked against its entry).
- **Then each half:**
  - its parse and analysis in one `try`; anything thrown is a
    `parse-error` carrying the message, which also covers a missing
    macro whose include the regex missed;
  - each read outside `variableNamesForTemplate(id)` is an
    `undeclared-variable`;
  - each filter name the walk finds that isn't an own key of
    `engine.filters` is an `unknown-filter`. The walk follows includes
    (`children(true, true)`, driven with LiquidJS's `toValueSync`),
    visits each macro once a half, and skips the empty arguments some
    tags yield.
- **Order and repeats.** Issues come in a fixed order: collisions,
  include violations, then templates in pack order, system before
  user, names sorted. A half reports a name once. A bad read inside a
  macro reports at each template that includes it.
- **No `opts`, no warnings.** The custom-variables option and any
  screen that shows these issues are parked (R6.2). Nothing calls it
  at run time: `loadPack` stays structural.

**Which kinds the bundled pack can trigger.** Every kind is proven on
a fixture pack in `lib/prompts/validate-pack.test.ts`; the bundled test
then proves the reachable ones absent.

| Kind                      | Bundled pack                                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `undeclared-variable`     | Yes: a read, or a context key dropped from an entry.                                                                                          |
| `unknown-filter`          | Yes: a misspelt or unregistered filter.                                                                                                       |
| `parse-error`             | Yes: Liquid that doesn't parse, or an analysis that throws.                                                                                   |
| `include-violation`       | Yes: a missing macro, a group mismatch from a template or a macro, a cycle. With macro edges checked, today's pack has one until the regroup. |
| `unmapped-template`       | Not as built: every key is a `TEMPLATE_IDS` value, and `TEMPLATE_VARIABLES` is exhaustive over them.                                          |
| `template-group-mismatch` | Not as built: the pack takes each group from `TEMPLATE_GROUPS` (`lib/prompts/bundled/index.ts:54-56`).                                        |
| `id-collision`            | Not as built: macro ids carry `macro_`, template ids `tmpl_`, half keys `#`.                                                                  |

### The bundled pack held to zero

- `bundled-pack.test.ts`: `validatePackVariables(bundledPack)` returns
  `[]`. The two-group read loop (`:24-32`) goes; `validatePackIncludes`
  returning `[]` and the load staying clean stay.
- **Every include site reads only what it binds or its caller
  supplies.** For each include tag in the 28 templates' halves, nested
  sites inside macros included (their `partialScope()` names), each
  name the included macro reads when analysed alone (`macroGlobals`,
  `lib/prompts/engine.ts:75-77`) is an include key at that site or in
  the including template's `TEMPLATE_VARIABLES` entry.
  At a `render` tag, which hides the caller's variables from its macro,
  only the keys count; the pack is held to none (below). For a name no
  registry group defines, that means an include key at every site of the
  macro. This closes the first blind spot for the pack: the analysis
  reads a macro once, in its first site's scope, and this check reads
  every site with no scope at all, so a name a `for`, `assign` or
  `capture` binds around one site counts only if the site passes it as a
  key. At planning it held over all 69 include sites; the names no group
  defines are `e`, `here`, `ids`, `item`, `condition`, `entry` and
  `person`, and every site passes them.
- **Every include site of a macro passes the same arguments,** so a
  name some group defines can't come from the context at one site and
  from a key at another.
- **Every expression string names only its loop variable or a supplied
  variable.** For each filter whose name ends in `_exp` that a
  template's halves reach, macros followed, both arguments are quoted
  literals, and each free name in the expression is the filter's own
  loop variable or in that template's `TEMPLATE_VARIABLES` entry. A
  filter written inside the expression is one the engine knows, since
  the filter walk can't see it there either. An `_exp` filter inside the
  expression is held to all of this too, with the outer filter's loop
  variable also in scope, as it is when LiquidJS runs it. This closes the
  second blind spot for the pack. An expression that names a local
  `assign`, an include key or an enclosing `for`'s variable, `forloop`
  included, fails too, and its author rewrites it; none does today. The
  check counts the caller's variables inside a macro a `render` tag
  reaches, where LiquidJS hides them, so it doesn't follow such a tag.
- **Every partial tag names its macro as a literal:** no `include`,
  `render` or `layout` by a variable. This closes the third.
- **No `render` tag,** in a template's half or a macro, inside a
  `{% liquid %}` tag too, which the expression check above doesn't
  follow. Whoever first needs one extends that check.
- **Every `staticContent` macro reads only what its includes pass,** as
  canon's Macros section has it. A context variable it read would pass
  every other check while each includer's caller supplies it.
- **LiquidJS reads every tag to its end.** It stops at a filter on a
  `for`'s collection or an include's argument, or at `x = 1` for `x: 1`,
  and drops the rest without an error. An inline comment is exempt. A
  filter on a `when` or a `cycle` value is dropped too, and not reported.
- These seven are tests of the bundled pack, not issue kinds.
  `validatePackVariables` reports nothing for the last five: in a user's
  pack an expression may rightly name a local `assign` or an include
  key.
- **The macros' groups are stated,** all 19 written out in the test, as
  `EXPECTED_GROUPS` states the templates' (`:34-67`).

### The wizard's call shapes (`components/wizard/wizard-assist.ts`)

Refine calls pass `guidance: ''` (`:319,331,393,410,427`), which canon
says they omit, and the extra keys arrive through a spread
(`:119-137`).

```ts
type WizardCall =
  | { shape: 'generate'; guidance: string }
  | { shape: 'list'; guidance: string; suggested: readonly string[] }
  | { shape: 'refine'; current: unknown; instruction: string }

export function wizardTemplateContext(
  state: WizardWorkingState,
  call: WizardCall,
): Record<string, unknown>
```

- `wizardTemplateContext` lists its keys per shape, with no spread.
  `generateFromState` and `openingCall` (`:142-158,202-225`, private)
  take a `WizardCall` in place of `guidance` and `extra`. The
  13 exported `run…Assist` and `refine…Assist` functions keep their
  signatures, so `step-world.tsx`, `step-opening.tsx`, `cast-list.tsx`
  and `step-cast.stories.tsx` don't change.
- Outside the file, only `wizard-assist.test.ts` calls
  `wizardTemplateContext` (eleven sites): each passes a shape. The two
  cases that pass extra keys become one case per shape: the one that
  lets them through (`:707-711`), and the one that checks them against
  the registry (`:556-571`), whose one call holds `current`,
  `instruction` and `suggested`, which no shape does.
- Rendered prompts don't change: no refine template reads `guidance`.

### Run-time key parity

Bidirectional at every render: the keys a render passes equal
`variableNamesForTemplate(id)`. Each capture of `renderTemplate` goes
through `vi.mock('@/lib/prompts')` around the real one, as
`close-agent/turns-guard.test.ts:20-33` does, and each case asserts it
captured at least one render, so a mock that didn't apply fails rather
than passes empty.

- **The builders, re-pointed.** `generation-context.test.ts:239-244`
  and `:631-635` run per template over the three `generationContext`
  ids; `classifier-context.test.ts:23-37` against the periodic
  classifier's entry; `chapter-context.test.ts`'s metadata, part and
  merge builders (`:91-124`, `:459-475`) against their entries. The
  renders behind the first two are captured as well, in
  `per-turn.test.ts`, `per-turn-piggyback.test.ts`,
  `suggestion-refresh.test.ts` and `periodic-classifier.test.ts`, and
  the Memory tab's estimate (7c.8) in `narrative-baseline.test.ts`: the
  builder's case can't see a key a phase drops on the way to its
  render.
- **Every template has a case.** The wizard, chapter and close files
  fail on a template of theirs without one, and the two builders'
  cases run over every template `TEMPLATE_GROUPS` files under their
  group. A new template of those two groups gets its builder's case
  alone: nothing asks for one at its render.
- **The chapter render sites,** new in
  `lib/pipeline/definitions/chapter-render-parity.test.ts`:
  `requestChapterBoundary`, whose context is an inline literal
  (`chapter-close-boundary-call.ts:128-133`), and
  `requestChapterMetadata` over one part (`chapterMetadata`) and over
  three (each `chapterMetadataPart` render and the merge,
  `chapter-close-metadata-call.ts:186-189`). Inputs come through
  `readBoundaryInputs` and `readMetadataInputs`, which read the app
  settings off `ctx.runSettings`. The context is
  `phaseContextFor`'s, built after the case seeds its stores: its
  default `runSettings` is the snapshot pre-flight would take at that
  moment. Once 7c.7 has parameterised the metadata call, the cases
  call `readMetadataInputs(ctx, site, previous?)` and
  `requestChapterMetadata(ctx, range, parts, inputs, site)` with
  `CLOSE_METADATA_SITE`, and again with `REGEN_METADATA_SITE` and a
  `{ before }`, with the same expected keys.
- **The seven close tasks,** new in
  `lib/pipeline/definitions/close-agent/render-parity.test.ts`: each
  task def's `render`, the five through `renderClosePrompt`
  (`close-agent/turns.ts:123-130`, its prose render and its blank one)
  and the inline Happenings and Awareness renders
  (`happenings.ts:163-168`, `close-awareness.ts:289-296`). Each runs on
  its own def's `start`, over a `TaskPromptContext` as
  `turns.test.ts:85-113` builds one, its `phase` from
  `phaseContextFor`; a `start` with nothing to show returns null, so
  each case seeds the rows its task lists.
- **The wizard,** new in `components/wizard/wizard-render-parity.test.ts`:
  each of the 13 exported functions, driven with a fake
  `deps.generate`. The same file checks the fields each prompt shows,
  as criterion 15 has it.

### Canon, comments and docs this PR edits

- [architecture.md → Variable registry](../../../../architecture.md#variable-registry-for-the-prompt-editor),
  in the third layer's text, what the check doesn't see. It compares
  variable names: a field after a dot is held only by a test that
  renders the prompt. The analysis reads a macro once a half, in the
  scope of its first include site, so a name left unbound at a later
  site goes unreported: an argument left out there, or a name a `for`,
  `assign` or `capture` binds around the first site only. It doesn't
  read the expression strings of LiquidJS's `_exp` filters, and it
  doesn't follow an include whose name is a variable. The bundled
  pack's own test closes all three: at every site, each name the macro
  reads is an include key or a variable its caller supplies; each name
  in an expression string is the filter's loop variable or a variable
  its caller supplies, and each filter in it one the engine knows, an
  expression inside an expression included; and every include names its
  macro as a literal. The expression check doesn't follow a `render`
  tag, so the same test holds the pack to none. In the second layer's
  text: the include validator's regex misses an include inside a
  `{% liquid %}` tag, which `loadPack` then accepts whatever it names,
  and the pack's own test holds the regex and the parser to the same
  includes.
- Code comments: `lib/prompts/bundled/index.ts:128-129,139`,
  `validate-includes.ts:13-14` (macros now included), and the
  registry's above.
- The stale comment in `lib/prompts/bundled/system-half-stability.test.ts:17-20`,
  which says `piggybackFires` "follows the narrative model's
  assignment". The story's `piggybackMode` alone decides it
  (`lib/pipeline/definitions/per-turn.ts:162-164`), and the
  parenthetical is reworded to say so.

## Scope: out

- The custom pack-variables option (`opts.packVariables`) and any
  surface that shows the validator's warnings: parked with the Pack tab
  (R6.2,
  [parked.md → Story Settings' Pack tab](../../../../parked.md#story-settings-pack-tab)).
- The Pack tab, pack selection and the prompt-pack editor: parked.
  Removing the `pack` rail entry is
  [Slice 7c.1](./01-story-settings-per-tab-saves.md)'s.
- The lints canon still parks: empty-bundle guards, active and
  in-scene injection, system-half stability metadata, unknown section
  ids
  ([Pack validation contract](../../../../parked.md#pack-validation-contract)).
- Running `validatePackVariables` in `loadPack` or at app start: canon
  keeps load structural.
- Template wording: the lore task's wording at a cap of 0 and what a
  carried conversation's later tasks are told
  ([Slice 7c.5](./05-close-conversations-lore-cap.md)). This slice
  changes no template or macro source.
- Splitting `buildGenerationContext` for the estimator
  ([Slice 7c.8](./08-memory-headroom.md)).
- `templateReads` and the builders' skipping of work behind unread
  variables: unchanged.

## Acceptance criteria

**The analysis.**

1. Implementation notes record the first task's run on the branch
   base: each template's reads per half against its render's keys, the
   filter names, the macro edges, and the cases and blind spots above,
   with the LiquidJS version (review check).

**The registry.**

2. `pnpm typecheck` fails with a `TEMPLATE_VARIABLES` entry removed,
   and with a `category` naming no display group (mutation checks,
   recorded in the PR).
3. `lib/prompts/templateContextMap.test.ts`: every non-uniform entry's
   names written out in the test, never built from the constant; the
   four uniform entries equal their group's names; `variablesForTemplate`
   returns the group's definitions in entry order and
   `variableNamesForTemplate` the same names as a set.
4. Same file: `DISPLAY_GROUPS`' keys are `Story`, `Entities`, `Plot`,
   `Retrieval`, `Story Config` and `Generation Results`, in that order,
   written out in the test; `lead`, defined in four groups, is listed once, under
   `Entities`; every `VARIABLES` name appears in exactly one display
   group.
5. `grep -n "required" lib/prompts/templateContextMap.ts` and
   `grep -rn "ONLY_CHAPTER_VARIABLES" lib components` print nothing.
6. Same test file: `validateRegistry(Object.values(TEMPLATE_IDS))`
   returns `[]`, and a fixture registry raises each of the eight kinds,
   one case a kind, the expected issue written out.

**Includes and the regroup.**

7. `lib/prompts/validate-includes.test.ts`: from a macro, a
   `staticContent` to G edge and a G to another G edge are violations,
   G to `staticContent` and `staticContent` to `staticContent` aren't;
   a macro including a missing macro is one; a self-include and a
   three-macro cycle are each reported once; a bad macro two templates
   include is reported once, at the macro; the existing cases pass with
   no edit to their expectations; `loadPack` throws `PackLoadError` for
   a macro's violation and for a cycle.
8. With the macro edges checked and before the regroup,
   `validatePackIncludes(bundledPack)` returns exactly one violation,
   from `macro_memory_blocks` to `macro_entity_state` (the task's red
   run, in the PR). After it, `bundled-pack.test.ts` shows the four
   macros at `generationContext`, `validatePackIncludes(bundledPack)`
   at `[]`, and `loadPack(bundledPack)` not throwing.

**`validatePackVariables`.**

9. `lib/prompts/validate-pack.test.ts`, a fixture pack a case:
   `id-collision` for a macro id equal to a template id and to a half
   key; `include-violation` wrapping each reason; `unmapped-template`;
   `template-group-mismatch`; `parse-error` for an unclosed tag in each
   half; `undeclared-variable` for a direct read, a read through a
   two-macro chain, and an argument left out at a macro's first include
   site; `unknown-filter` in an output, an `if` condition, an `assign`
   and inside an included macro. Each issue is written out whole.
10. Same file, the negatives: a read inside `{% section %}`, a `for`
    variable, a macro's own `assign`, an include's hash keys, a custom
    filter (`one_line`) and a built-in (`where`) report nothing.
11. Same file: a pack with a missing macro and a cycle returns issues
    and doesn't throw; a template whose includes reach either gets its
    include violation and no issue of its own; issues come in the order
    above.
12. Same file, the blind spots pinned, each reporting nothing: an
    argument left out at a macro's second include site in one half; a
    macro reading `{{ x }}` included first inside `{% for x in xs %}`
    and then bare (only `xs` is reported); an include by variable
    (`{% include picked %}`, `picked` assigned before it) whose macro
    reads an undeclared name; a name only a branch assigns, read after
    it; and, for every filter in `engine.filters` whose name ends in
    `_exp`, a global named only inside its expression string. The same
    case states that set as the six written out (`where_exp`,
    `reject_exp`, `group_by_exp`, `has_exp`, `find_index_exp`,
    `find_exp`), so a LiquidJS update that adds one, or analyses any
    of these, turns the file red, and the canon text changes with it.
13. `lib/prompts/bundled/bundled-pack.test.ts`:
    `validatePackVariables(bundledPack)` returns `[]`; at every include
    site each name the macro reads alone is a key there or in its
    template's entry; every macro's include sites pass one key set; the
    19 macros' groups are written out; for each source the set of ids
    `extractIncludes` returns equals the set of the parsed include tags'
    names, which an include moved into a `{% liquid %}` tag turns red;
    every `include`, `render` and `layout` tag names its macro as a
    literal; no source holds a `render` tag, inside a `{% liquid %}` tag
    too; and for every `_exp` filter a template's halves reach, both
    arguments are quoted literals, each free name in the expression is
    the filter's loop variable or in that template's entry, and each
    filter in it is an own key of `engine.filters`, an `_exp` filter
    inside the expression held to the same with the outer loop variable
    in scope; every name a `staticContent` macro reads is a key at each of
    its sites; and no tag but an inline comment holds text LiquidJS leaves
    unread. A fixture in the same file turns each of these rules red,
    the first on the enclosing-scope case of criterion 12.
14. `git diff --stat main -- lib/prompts/bundled` lists no template or
    macro source file besides `index.ts`, and nothing under
    `__snapshots__`.

**The wizard.**

15. `components/wizard/wizard-render-parity.test.ts`: each of the 13
    exported functions renders its template with exactly its entry's
    keys; no refine context holds `guidance`; the two list calls carry
    `suggested`. Same file, the fields: over a working state whose every
    field a wizard template reads holds a value found nowhere else in a
    prompt, once in `adventure` and once in `creative`, each of the 13
    prompts holds the lines those fields should print, written out
    whole rather than as bare values.
16. `components/wizard/wizard-assist.test.ts` passes with only its
    `wizardTemplateContext` arguments and the two extra-keys cases
    changed, and `git diff --stat main -- components/wizard` lists only
    `wizard-assist.ts`, its test and the new parity test.

**Run-time key parity.**

17. `lib/pipeline/definitions/generation-context.test.ts`: for each of
    the three `generationContext` templates, the builder's keys equal
    the entry, both ways.
    `lib/pipeline/definitions/classifier-context.test.ts`: the
    builder's keys equal the periodic classifier's entry.
    `lib/pipeline/definitions/chapter-context.test.ts`: the metadata,
    part and merge builders' keys equal their entries, and the metadata
    and part templates read all of theirs.
    The narrative (its blank render too), fallback classifier, suggestion
    refresh and periodic classifier renders each pass exactly their
    entry's keys, in their phases' test files.
18. `lib/pipeline/definitions/chapter-render-parity.test.ts`: the
    boundary call renders `chapterBoundary` with its entry's keys; the
    metadata call over one part renders `chapterMetadata`, and over
    three renders three `chapterMetadataPart` and one
    `chapterMetadataMerge`, each with its entry's keys.
19. `lib/pipeline/definitions/close-agent/render-parity.test.ts`: each
    of the seven tasks' `render` renders its template with exactly its
    entry's keys, both renders of the five through `renderClosePrompt`
    included.
20. `lib/prompts/bundled/system-half-stability.test.ts` and
    `chapter-boundary.test.ts` pass with their sets drawn from the
    entries; the close probe still reports the same fifteen close-only
    variables, written out as today; and
    `grep -n "narrative model's assignment" lib/prompts/bundled/system-half-stability.test.ts`
    prints nothing.

**Second to land, and what Milestone 7 left.**

21. If [Slice 7c.5](./05-close-conversations-lore-cap.md) has landed:
    `close-agent/render-parity.test.ts` drives the renders as 7c.5 left
    them, the lore task's case on the keys `startLore` supplies, a cap
    of 0 included, over a branch with a lore row, since `startLore`
    returns null at 0 with none; any key or template 7c.5 added is in
    `TEMPLATE_VARIABLES` (a new template also in `TEMPLATE_GROUPS`);
    `closeLoreLimits`' description keeps 7c.5's wording in the
    restructured entry; `system-half-stability.test.ts` keeps any case
    7c.5 added beside the re-sourced probe; and the lore template's
    wording at 0 reads only `closeLoreLimits`, so the bundled test stays
    at `[]`.
22. Withdrawn (2026-12-31):
    [Slice 7c.6](./06-periodic-pass-window.md) no longer touches the
    classifier's context, its test or its descriptions.
23. If [Slice 7c.7](./07-regenerate-summary.md) has landed:
    `chapter-render-parity.test.ts` drives
    `readMetadataInputs(ctx, site, previous?)` and
    `requestChapterMetadata(ctx, range, parts, inputs, site)` for a
    close (`CLOSE_METADATA_SITE`) and for a regenerate run
    (`REGEN_METADATA_SITE` with `{ before }`), with its assertions
    unchanged and no new `TEMPLATE_VARIABLES` entry.
24. `piggybackFires`' description in `VARIABLES.generationContext`
    (`lib/prompts/templateContextMap.ts:385`) keeps Milestone 7's
    wording, that the story's `piggybackMode` decides it, with no
    `required` line under it.
25. If [Slice 7c.8](./08-memory-headroom.md) has landed: the
    `generationContext` parity cases in `generation-context.test.ts`
    still drive `buildGenerationContext`, whose signature 7c.8 keeps
    over `readGenerationSources` and `assembleGenerationContext`, and
    pass unedited beside 7c.8's added cases.
26. `chapter-render-parity.test.ts` and
    `close-agent/render-parity.test.ts` build every `PhaseContext` with
    `phaseContextFor`, or a helper that delegates to it; none is spelt
    out by hand. The re-pointed `generation-context.test.ts` cases keep
    that file's own four-field `phaseCtx`, the pick
    `buildGenerationContext` takes.

**Mutation checks,** each recorded in the PR (copy aside, mutate, run,
restore with `cp`; never `git stash`):

27. Each turns its named test red: `{{ entries }}` added to the lore
    task's user half (13); a filter `| nosuch` on a per-turn output
    (13); `macro_memory_blocks` back to `staticContent` (8, 13); a
    refine call passing `guidance` (15); a close render adding a key
    (19); `closeLore` dropped from its template's entry (13, 19); the
    cycle walk disabled (7); the orphan check disabled (6); a second
    `macro_entity_state` site in the per-turn template without `ids`
    (13, both include-site rules); a bare include of
    `macro_story_entry` after the per-turn history loop, which the
    analysis alone doesn't see (13, both include-site rules); a misspelt
    name in the expression at `lib/prompts/bundled/entity-state.ts:39`
    (13); an unknown filter in the same expression (13); and an include
    by variable added to a template (13). A sweep
    misspells each field read in `lib/prompts/bundled/wizard.ts`, one at
    a time, against the field cases of criterion 15: each misspelling
    loses one of their lines, or is listed with why no output can
    change (15).

**Docs and gates.**

28. The canon and comment edits under Scope: in are in the PR (review
    check).
29. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs` and `pnpm test:run` pass, and every commit passes
    the unit project.

## Tests

- **Unit (vitest, `--project unit`).** The registry, `validateRegistry`
  on fixture registries, both validators on fixture packs, the bundled
  pack at zero, and the parity cases at every builder and render site.
  Expected names and issues are written out, never built from the
  constant under test. Every new assertion is mutation-checked: a green
  run alone doesn't show a test can fail.
- **Captures.** The render-site cases mock `@/lib/prompts` around the
  real `renderTemplate` and assert the capture ran.
- **Ids by constant.** `lib/prompts/constants-enforcement.test.ts`
  scans every file under `lib`, `components`, `app`, `hooks` and
  `electron` but `lib/prompts`, test files included, for an inlined
  template or macro id. The new parity tests outside `lib/prompts`
  name templates through `TEMPLATE_IDS` and macros through `MACRO_IDS`.
- **No stories and no E2E.** Nothing renders differently: the regroup
  and the wizard's call shapes leave every prompt byte-identical, which
  criterion 14's unchanged snapshots show, and the layer that catches
  a bad read is the unit project CI runs.

## Open questions

- **The `_exp` filters' blind spot.** Settled with the developer
  (2026-12-30): the bundled pack's own test closes it, and with it the
  include by variable, which this doc hadn't named (Scope: in, The
  bundled pack held to zero). `validatePackVariables` stays blind to
  both, pinned by criterion 12.
- **Where the chapter render captures live.** Settled: the new
  `chapter-render-parity.test.ts`, over `openCloseFixture`
  (`lib/pipeline/definitions/__tests__/close-fixture.ts`) and
  `phaseContextFor`, so nothing is copied from
  `chapter-close-metadata-call.test.ts`, which 7c.7 drives.
- **Fixture registries.** Settled: `PromptRegistry` is four maps
  (template groups, variables, template variables, display groups),
  defaulting to the shipped `PROMPT_REGISTRY`. For
  `validatePackVariables`, a template missing from either template map
  is `unmapped-template`. Neither validator has a caller outside
  `lib/prompts`.

## Implementation notes

### First task: the analysis over the bundled pack

Run on the branch base (`cc4b45988`), before any registry edit, on
LiquidJS 10.27.0: 28 templates, 19 macros, 75 sources. Nothing differed
from the scope above. The script left out two of its claims, which were
run in review and hold too: the first blind spot with an `assign` or a
`capture` around the first site, and the overflow when either kind of
cycle renders.

**Reads.** No half reads a name outside the keys its render passes.
`Keys` counts those keys, the five refine templates' as this slice
leaves them (at the base their renders also passed `guidance: ''`, which
none of their halves reads); the last column lists the ones neither half
reads.

| Template                      | Keys | System half reads                                            | User half reads                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Keys neither half reads                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | ---- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `perTurnNarrative`            | 38   | `calendarVocabulary`, `definition`, `lead`, `piggybackFires` | `composerWrapPov`, `currentLocationChain`, `currentTime`, `definition`, `entities`, `entries`, `lead`, `locationMap`, `locationMapUnplaced`, `looseItems`, `piggybackFires`, `placesListed`, `retrievedChapters`, `retrievedEntities`, `retrievedHappenings`, `retrievedLore`, `retrievedThreads`, `sceneEntities`, `structuralActiveThreads`, `structuralLocation`, `structuralPinnedEntities`, `structuralPinnedLore`, `structuralPinnedThreads`, `structuralSceneFactions`, `suggestionCount`, `suggestionSlots`, `suggestionsFire`, `worldTimeDeltaBasis` | `lastTurns`, `sceneMetadata`, `currentLocationId`, `heldItems`, `namedCharacters`, `userSettings`, `locationIds`, `intermediates`, `refreshGuidance`                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `piggybackFallbackClassifier` | 38   | `calendarVocabulary`, `definition`                           | `composerWrapPov`, `currentLocationChain`, `definition`, `entities`, `lastTurns`, `lead`, `locationMap`, `locationMapUnplaced`, `looseItems`, `namedCharacters`, `placesListed`, `retrievedChapters`, `retrievedEntities`, `retrievedHappenings`, `retrievedLore`, `retrievedThreads`, `sceneEntities`, `structuralActiveThreads`, `structuralLocation`, `structuralPinnedEntities`, `structuralPinnedLore`, `structuralPinnedThreads`, `structuralSceneFactions`, `suggestionCount`, `suggestionSlots`, `suggestionsFire`, `worldTimeDeltaBasis`             | `entries`, `sceneMetadata`, `currentLocationId`, `heldItems`, `currentTime`, `userSettings`, `locationIds`, `intermediates`, `piggybackFires`, `refreshGuidance`                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `periodicClassifier`          | 10   | `mentionedPlaces`, `mode`                                    | `entities`, `happenings`, `lead`, `places`, `placesUnplaced`, `relationships`, `threads`, `turns`                                                                                                                                                                                                                                                                                                                                                                                                                                                             | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `suggestionRefresh`           | 38   | `definition`                                                 | `composerWrapPov`, `definition`, `entities`, `entries`, `lead`, `refreshGuidance`, `sceneEntities`, `suggestionCount`, `suggestionSlots`                                                                                                                                                                                                                                                                                                                                                                                                                      | `lastTurns`, `sceneMetadata`, `worldTimeDeltaBasis`, `currentLocationId`, `locationMap`, `locationMapUnplaced`, `placesListed`, `currentLocationChain`, `heldItems`, `looseItems`, `namedCharacters`, `calendarVocabulary`, `currentTime`, `userSettings`, `retrievedEntities`, `retrievedLore`, `retrievedHappenings`, `retrievedThreads`, `retrievedChapters`, `structuralLocation`, `locationIds`, `structuralActiveThreads`, `structuralPinnedEntities`, `structuralSceneFactions`, `structuralPinnedLore`, `structuralPinnedThreads`, `intermediates`, `piggybackFires`, `suggestionsFire` |
| `chapterBoundary`             | 4    | none                                                         | `boundaryActiveThreads`, `boundaryCandidates`, `boundaryLengthFrom`, `boundaryLengthTo`                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `chapterMetadata`             | 6    | `mode`                                                       | `entries`, `lead`, `narration`, `previousChapterSummary`, `threads`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `chapterMetadataPart`         | 6    | `mode`                                                       | `entries`, `lead`, `narration`, `previousChapterSummary`, `threads`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `chapterMetadataMerge`        | 3    | none                                                         | `partSummaries`, `previousChapterSummary`, `threads`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `closeHappenings`             | 4    | `mode`                                                       | `closeHappeningClusters`, `closeWritesSoFar`, `lead`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `closeAwareness`              | 6    | `mode`                                                       | `closeAwarenessRows`, `closeChapterSummary`, `closeChapterTurns`, `closeWritesSoFar`, `lead`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `closeLore`                   | 6    | `closeTurns`, `mode`                                         | `closeLore`, `closeLoreLimits`, `closeTurns`, `closeWritesSoFar`, `lead`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `closeIdentity`               | 7    | `closeTurns`, `mode`                                         | `closeCharacters`, `closeFactions`, `closeSoftCaps`, `closeTurns`, `closeWritesSoFar`, `lead`                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `closeThreads`                | 5    | `closeTurns`, `mode`                                         | `closeThreads`, `closeTurns`, `closeWritesSoFar`, `lead`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `closeUpkeep`                 | 6    | `closeTurns`, `mode`                                         | `closeTurns`, `closeUpkeepHappenings`, `closeUpkeepRows`, `closeWritesSoFar`, `lead`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `closeLifecycle`              | 5    | `closeTurns`, `mode`                                         | `closeLifecycleRows`, `closeTurns`, `closeWritesSoFar`, `lead`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `wizardOpening`               | 8    | none                                                         | `cast`, `definition`, `guidance`, `lead`, `lore`, `startTime`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `leadEntityId`, `opening`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `wizardOpeningRefine`         | 9    | none                                                         | `cast`, `current`, `definition`, `instruction`, `lead`, `lore`, `startTime`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `leadEntityId`, `opening`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `wizardTitleChips`            | 8    | none                                                         | `cast`, `definition`, `guidance`, `lead`, `lore`, `opening`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `leadEntityId`, `startTime`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `wizardDescription`           | 8    | none                                                         | `cast`, `definition`, `guidance`, `lead`, `lore`, `opening`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `leadEntityId`, `startTime`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `wizardDescriptionRefine`     | 9    | none                                                         | `cast`, `current`, `definition`, `instruction`, `lead`, `lore`, `opening`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `leadEntityId`, `startTime`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `wizardLore`                  | 9    | none                                                         | `definition`, `guidance`, `lore`, `suggested`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `leadEntityId`, `lead`, `startTime`, `cast`, `opening`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `wizardGenre`                 | 8    | none                                                         | `definition`, `guidance`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `leadEntityId`, `lead`, `startTime`, `cast`, `opening`, `lore`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `wizardGenreRefine`           | 9    | none                                                         | `current`, `definition`, `instruction`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `leadEntityId`, `lead`, `startTime`, `cast`, `opening`, `lore`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `wizardTone`                  | 8    | none                                                         | `definition`, `guidance`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `leadEntityId`, `lead`, `startTime`, `cast`, `opening`, `lore`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `wizardToneRefine`            | 9    | none                                                         | `current`, `definition`, `instruction`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `leadEntityId`, `lead`, `startTime`, `cast`, `opening`, `lore`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `wizardSetting`               | 8    | none                                                         | `definition`, `guidance`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `leadEntityId`, `lead`, `startTime`, `cast`, `opening`, `lore`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `wizardSettingRefine`         | 9    | none                                                         | `current`, `definition`, `instruction`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `leadEntityId`, `lead`, `startTime`, `cast`, `opening`, `lore`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `wizardCast`                  | 9    | none                                                         | `cast`, `definition`, `guidance`, `lore`, `suggested`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `leadEntityId`, `lead`, `startTime`, `opening`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

**Filters.** 17 names, each in `engine.filters`: `active`, `concat`,
`first`, `join`, `json`, `map`, `minus`, `one_line`, `prose_join`,
`push`, `rstrip`, `size`, `slice`, `split`, `staged`, `where` and
`where_exp`.

**Include tags.** 54 over the 75 sources, every one with a literal name;
the regex and the parser find the same ids in each source.

**Macro edges.** Seven, one against the include rule:

| Macro                              | Its group           | Includes                      | Its group           | Allowed |
| ---------------------------------- | ------------------- | ----------------------------- | ------------------- | ------- |
| `macro_close_prose`                | `chapter`           | `macro_story_entry`           | `staticContent`     | yes     |
| `macro_entity_state`               | `generationContext` | `macro_item_line`             | `generationContext` | yes     |
| `macro_memory_blocks`              | `staticContent`     | `macro_entity_state`          | `generationContext` | no      |
| `macro_suggestion_emission`        | `staticContent`     | `macro_suggestion_voice`      | `staticContent`     | yes     |
| `macro_suggestion_emission_json`   | `staticContent`     | `macro_suggestion_voice`      | `staticContent`     | yes     |
| `macro_wizard_description_context` | `wizard`            | `macro_wizard_story`          | `wizard`            | yes     |
| `macro_wizard_opening_context`     | `wizard`            | `macro_narrator_instructions` | `staticContent`     | yes     |

**Cases,** each run on a one-template pack:

- Counted as a read: a name inside `{% section %}`, and an include's
  argument value, at its site.
- Not a read: an include's argument name inside the macro, a macro's own
  `assign`, a `for` variable and `forloop`.
- A macro analysed alone reports its include parameters
  (`macro_entity_state`: `e`, `here`, `ids`).
- Unreported, the first blind spot: an argument left out at a macro's
  second site, and a name a `for` binds around the first site and
  nothing binds at the second. With the two sites swapped, both are
  reported.
- Unreported, the second: a name inside the expression string of
  `find_exp`, `find_index_exp`, `group_by_exp`, `has_exp`, `reject_exp`
  and `where_exp`, all the filters whose name ends in `_exp`.
- Unreported, the third: what a macro included by variable reads. The
  regex misses the tag too, and the macro renders.
- Thrown: `ENOENT` by the analysis for a missing macro, `ParseError` by
  the parse for an unclosed tag, and `RangeError` by the analysis for an
  include cycle whose every macro opens with its include. A cycle with
  one macro that opens with text ends quietly.
- An unknown filter fails neither the parse nor the analysis.

### Developer decisions

- **The pack's own test closes two reads the analysis can't see (D1),**
  against the brief's recommendation to accept the first. Every free
  name in an `_exp` filter's expression string is the filter's loop
  variable or in the template's `TEMPLATE_VARIABLES` entry, every filter
  in it is one the engine knows, and every partial tag names its macro
  as a literal. The brief didn't name the
  second gap: `{% include someVariable %}` renders its macro, and the
  include regex, the analysis and `partialScope()` all miss it. Either
  would render a wrong prompt with CI green. Both are checks of the
  bundled pack and not issue kinds, so `validatePackVariables` stays
  blind to them: in a user's pack an expression may name a local
  `assign` or an include key, which the rule would flag wrongly. A
  bundled template can't name one there either; its author rewrites the
  expression.
- **The guard checks names, and tests that render prompts hold the
  fields (D2).** The analysis reports a read's first name alone, so
  `{{ lead.nmae }}` passes it. A general field check isn't built: inside
  a loop or an include LiquidJS reports only the outer list, so it would
  need a type model of every variable. Of 96 field reads misspelt one at
  a time at planning, existing tests caught all 77 outside `wizard.ts`
  and 14 of the 19 in it, so `wizard-render-parity.test.ts` also checks
  each wizard prompt's lines over a filled state. A prompt edit that
  reads a new field needs a test that renders it.

### Provisional decisions

- **The bundled pack uses no `{% render %}` tag,** held by its test,
  since the expression check doesn't follow one: whoever first needs one
  extends that check. The alternative was carrying scopes through every
  partial call. The coordinator's provisional choice (2027-01-01), until
  the developer confirms it.

### Where a later slice extends the guard

- **One id-collision rule:** `packIdCollisions` in
  `lib/prompts/engine.ts`. `createEngine` throws on it and
  `validatePackVariables` reports it, where the brief had the validator
  restate it.
- **One walk over parsed templates:** `walkSource` in
  `lib/prompts/template-walk.ts`, which returns every include tag and
  each macro's body once. A new check over tags or filters goes through
  it.
- **The bundled pack's own checks:**
  `lib/prompts/bundled/__tests__/pack-checks.ts`, functions over a
  `Pack` that return one line per offender, so a fixture can turn each
  red. A rule that a user's pack should meet too is an issue kind of
  `validatePackVariables` instead.

### What the brief left open

- **A template whose includes reach a missing macro or a cycle gets no
  issue of its own,** `unmapped-template` and `template-group-mismatch`
  included. Its include violation is the one to fix first.
- **`orphan-group-variable` is judged over every template the registry
  maps,** not the ids passed. Checking a few ids would otherwise call
  every other template's variables orphans.

### What differs from the brief

- **The close tasks' start contexts are a shared test module,**
  `lib/pipeline/definitions/close-agent/__tests__/task-context.ts`. The
  brief had the parity test build its own as `turns.test.ts` did; both
  files now import it, so a field a slice adds to `ToolContext` is named
  there once for the two.
- **The pack's sources sit in a map without a prototype.** The brief
  didn't say what object holds them. With a plain object,
  `{% include 'constructor' %}` inside a `{% liquid %}` tag found
  `Object`'s own member and rendered it, where a missing macro must be
  reported. `createEngine` builds the map with `Object.create(null)`, and
  `validate-pack.test.ts` holds the case.
