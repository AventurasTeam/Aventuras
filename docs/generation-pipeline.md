# Generation pipeline

How code is organized for LLM-driven work in the app: phases under
a transaction, the orchestrator that drives them, the action layer
that persists their writes, the event bus that surfaces their
progress, the concurrency model that keeps writers apart.

Companion to [`data-model.md`](./data-model.md) (what's stored),
[`architecture.md`](./architecture.md) (cross-cutting code shape,
prompt-authoring surfaces, translation, retrieval), and the
[`memory/`](./memory/README.md) folder (individual pipeline-instance
detail for the periodic classifier, chapter-close, piggyback, and
retrieval mechanics).

This doc owns the **framework** — generic pipeline shape that every
concrete pipeline kind plugs into. Individual phase work lives with
its domain (memory pipeline phases in `memory/`, translation as a
pipeline concern in `architecture.md`).

---

## Pipelines, unified

The framework drives the v1 pipeline kinds — `per-turn`,
`periodic-classifier`, `chapter-close`, `chapter-summary-regen`
(user-triggered metadata refresh from Chapter Timeline; full contract at
[`chapter-close.md → Regenerating a chapter summary`](./memory/chapter-close.md#regenerating-a-chapter-summary)),
`suggestion-refresh`
(user-triggered chip re-roll from the reader; full contract at
[`reader-composer.md → Next-turn suggestions`](./ui/screens/reader-composer/reader-composer.md#next-turn-suggestions))
and `translation-retry` — all of them gated, and is structured so that
later work (style review, etc.) uses the same shape. What distinguishes
kinds is the concurrency contract.

The wizard is **not** pipeline-adjacent. It's a screen flow that
issues one-shot LLM calls per user click and commits its results
in a single atomic SQLite transaction. No `actionId`, no deltas,
no phase orchestration. Wizard reuses provider abstraction and
template rendering but nothing of the pipeline framework. See
[`data-model.md → Opening entry`](./data-model.md#opening-entry)
for the wizard commit shape.

---

## Pipeline declaration

```ts
type PhaseFn = (ctx: PhaseContext) => AsyncGenerator<PhaseEmittedEvent, PhaseResult>

type PhaseNode =
  | { name: string; run: PhaseFn }
  | { name: string; parallel: readonly { name: string; run: PhaseFn }[] }

type ConcurrencyPolicy = {
  blockedBy?: readonly string[] // running kinds that prevent me from starting
  yieldsTo?: readonly string[] // kinds whose START causes me to abort myself
}

interface Pipeline {
  kind: string // 'per-turn' | 'periodic-classifier' | 'chapter-close' | 'chapter-summary-regen' | 'suggestion-refresh' | 'translation-retry' in v1
  phases: readonly PhaseNode[]
  affordance: 'invisible' | 'pill-only' | 'pill-and-banner'
  gateBehavior: 'hard-gate' | 'no-gate' // 'scoped-gate' deferred; no v1 kind declares 'no-gate'
  anchorMode?: 'head-entry' | 'produced-entry' // diagnostics turn-capture grouping; defaults to 'head-entry' (observability.md → Anchor attribution)
  interruptible?: 'pass' | 'close' // a head reversal or Cancel ends me and defers me, in this txState.deferred slot, to the next turn; a close's re-run defers nothing, and holds a reversal reaching its chapter; see Prose reversals and the interrupt
  runSlot?: (branchId: string) => 'pass' | 'close' | 'rerun' | null // read at each reserve, a chained successor's included: the slot the run takes in place of `interruptible`, or null to take that one; the close's reads `pendingRerun`
  concurrencyPolicy: ConcurrencyPolicy
  chainsTo?: (run: RunState, ctx) => string | null | Promise<string | null> // awaited at commit while the run holds the gate; sources its own deps
  // pre-flight halts before phase 0, so only this hook ever sees that failure: a resolver's, or a throw's
  onPreflightFailure?: (
    ctx,
    error: Extract<PipelineError, { kind: 'config-resolver' | 'orchestrator' }>,
  ) => Promise<void>
  // a phase threw; runs once its rollback has committed, before the run releases
  onPhaseException?: (
    ctx: { db: DbCtx['db']; branchId: string; actionId: string },
    error: Extract<PipelineError, { kind: 'action-layer' | 'orchestrator' }>,
  ) => Promise<void>
  // a user Cancel or a head reversal ended me; runs once the abort's reversal has committed, before the run releases
  onInterrupt?: (ctx: {
    db: DbCtx['db']
    branchId: string
    actionId: string
    intermediates: Readonly<Record<string, unknown>>
  }) => Promise<void>
}

export const pipelines: ReadonlyMap<string, Pipeline>
```

### Key shape rules

- **Names live in the declaration, not in phase functions.** The
  orchestrator stamps `phase_start` / `phase_complete` events with
  the declared name; phase code stays name-agnostic. A
  `phase('retrieval', retrievalImpl)` helper makes this terse if
  the verbosity grates.
- **`parallel` groups carry their own `name`** so `currentPhase`
  stays a single stable string while the group runs. Per-branch
  identity is available via per-branch stamped events.
- **`parallel` is the only declarative composition primitive.**
  No nesting (`parallel: [{ parallel: [...] }]`), no mixed types
  inside a group, no declarative conditionals. Phases that need
  conditional inclusion (piggyback iff the story's setting; fallback
  classifier iff piggyback didn't fire) check state internally
  and return early.
- **No `transactionKind` field.** Every pipeline has the same
  transaction semantics — `actionId`, deltas, reverse-replay on
  abort. The wizard isn't a pipeline; nothing else needs a
  different shape in v1.
- **Registry is a `ReadonlyMap`** so iteration order matches
  registration; lookup is O(1); validation runs at module load
  (every `kind` unique, every `phases` non-empty, every name
  unique within a pipeline).

---

## Phase function contract

```ts
type PhaseResult =
  | { status: 'completed' }
  | { status: 'aborted' }
  | { status: 'failed'; error: PipelineError }

type PhaseEmittedEvent = Exclude<
  PipelineEvent,
  { type: 'run_start' | 'run_complete' | 'phase_start' | 'phase_complete' | 'run_deferred' }
>

type PipelineEvent =
  // orchestrator-emitted; phases CANNOT yield (TS-enforced via Exclude)
  | { type: 'run_start'; runId: string; kind: string; actionId: string }
  | {
      type: 'run_complete'
      runId: string
      kind: string
      actionId: string
      beforeTurn: boolean // Send's work before the turn (RunState.beforeTurn), its chained successors included
      outcome: 'completed' | 'aborted' | 'failed'
      rerun?: true // a close's re-run, whose slot is 'rerun'; absent on every other run
      error?: PipelineError
    }
  | { type: 'phase_start'; runId: string; name: string }
  | { type: 'phase_complete'; runId: string; name: string; result: PhaseResult }
  // work: the slot newly recorded in txState.deferred; kind: the run's, for diagnostics
  | { type: 'run_deferred'; runId: string; kind: string; branchId: string; work: 'pass' | 'close' }
  // phase-emitted core
  | { type: 'stream_chunk'; targetEntryId: string; text: string; channel: 'text' | 'reasoning' }
  | { type: 'delta_emitted'; action: PipelineAction; entryId?: string | null }
  | { type: 'delta_group_emitted'; actions: readonly PipelineAction[]; entryId: string }
  | { type: 'recoverable_error'; error: PipelineError }
  // phase-emitted specific — grows additively
  | { type: 'close_task_start'; task: CloseTask; part: number; index: number; total: number }
  | { type: 'metadata_progress'; part: number; total: number; stage: 'part' | 'merge' }
  | { type: 'retrieval_stage'; stage: 'embedding' | 'ranking' | 'budget-fill' }
```

### Signature rules

- **One parameter — the run's `PhaseContext`.** The orchestrator builds
  each phase's context from its `RunState` and passes it in; phases do
  NOT read a process-global active run. This is what lets concurrent runs
  (a pass ∥ suggestion refresh, or runs on two branches) coexist without reading each other's
  `abortSignal` / intermediates. No other deps bundle is threaded through
  composition.
- **Returns a status, not a result.** The phase's real output lives
  in the generation-store scratchpad (intermediates); the return
  tells the orchestrator only what happened.

### Reads — via the passed-in `PhaseContext`

```ts
async function* retrievalPhase(ctx: PerTurnContext) {
  const result = await generateRetrieval(ctx)
  yield { type: 'delta_emitted', action: { ... } }
  return { status: 'completed' }
}
```

The phase threads its `ctx` (or a slice) into `generate*` functions.
Generate fns are the actual LLM-call wrappers — testable in isolation
(no store dependency), reusable across phases. Attribution that must
reach an outbound HTTP call (the diagnostics http-call sink) travels the
same way — pass `ctx.actionId` into the provider, never a global.

`ctx` is a snapshot of run-scoped fields at invocation, not a
subscription. `abortSignal` is by-reference (a live signal object), so
polling through it still sees abort transitions; other state changes
between read and use are not seen.

### Run-scoped state — intermediates and per-kind contexts

Intermediates are data produced by one phase that later phases (or
templates rendered during a later phase) need to read. Distinct
from events:

- **Events** = announcements / hooks for orchestrator + UI consumers.
- **Intermediates** = state flowing forward to the next phase's input.

Properties:

- Written by phases directly onto `ctx.intermediates`, the run's own
  object in the generation store, **not** through `delta_emitted`
  events. The action layer and the delta log are for persisted writes;
  intermediates are scratchpad.
- Not persisted to SQLite. Cleared at run boundary.
- Shape is kind-specific.
- Outside the run, read only through a selector `lib/pipeline` exports:
  the Chapter Timeline reads a running close's chapter id from its range.

Per-kind contexts:

```ts
type BaseContext = {
  actionId: string
  abortSignal: AbortSignal
  story: StorySlice
  settings: SettingsSlice
}

type PerTurnContext = BaseContext & {
  inputs: PerTurnInputs            // user action, action type, raw input
  intermediates: {
    retrievalResult?: ...
    narrativeResult?: ...
    classificationResult?: ...
    translationResult?: ...
  }
}

type ClassifierContext = BaseContext & {
  inputs: ClassifierInputs         // window of entries to consider
  intermediates: {
    candidateEntries?: ...
    classifierResponse?: ...
    parsedDeltas?: ...
  }
}
```

The orchestrator hands each phase its run's typed context —
`PerTurnContext`, `ClassifierContext`, etc. — narrowing the generic
`PhaseContext` base; a phase typed for the wrong kind is a type error.
(M1 ships the minimal base `{ actionId, abortSignal, intermediates }`.)

**What shipped for `inputs` instead of the sketch above.** The base
`PhaseContext` (`lib/pipeline/types.ts`) carries an untyped
`inputs?: unknown` rather than a typed field landing per milestone,
paired with `PipelineInputMap` at the call site so `runPipeline`
type-checks caller parameters for kinds that require them:
`suggestion-refresh` (`{ refreshGuidance: string }`) and
`chapter-summary-regen` (`{ chapterId: string }`). Each phase narrows
`unknown` with its own runtime type guard rather than reading a typed
`PerTurnContext`/`ClassifierContext`-shaped field; neither of those
types exists in the codebase yet.

**What shipped for intermediates.** The chapter close's run-scoped
state (its range, the shared missing-range failure, its ledger, its
one id map, `closeIdsOf`, and the parts the metadata phase cuts,
`closePartsOf`) goes through typed accessors in `lib/pipeline/definitions/close-intermediates.ts`,
whose keys stay private. Every other kind's keys are still plain:
retrieval's, the per-turn piggyback outcome and suggestions flag, the
turn's id map, and the periodic pass's pre-run status. The per-kind
contexts above aren't built.

**Chained transactions (per-turn → chapter-close) do not inherit
intermediates** — each chained pipeline has its own context and
writes a fresh set.

A given piece of phase output may be both an intermediate AND
dispatched as deltas — they're orthogonal write paths.
`classificationResult` is the canonical example: translation reads
the structured change list to know which entity fields need
translating (intermediate), AND each change dispatches through the
action layer (deltas). Persistent state ends up in SQLite via the
action layer; the scratchpad copy lets later phases avoid diffing.

### ID placeholder substitution

Entity IDs are stored as prefix-tagged UUIDs (`char_<uuid>`,
`loc_<uuid>`, etc. — see
[`data-model.md → ID shape`](./data-model.md#id-shape--kind-prefixed-uuids-throughout)).
The LLM never sees these directly. Before any LLM call that emits
structured references to entities (per-turn narrative + piggyback,
periodic classifier, wizard opening-generation, chapter-close
phases), the substitution layer swaps UUIDs for short placeholders.

**Contract:** prose never carries IDs — only character names.
Structured emission (piggyback tagged block, classifier JSON output)
carries placeholders.

#### idMap on the context

```ts
type PerTurnContext = BaseContext & {
  inputs: PerTurnInputs
  intermediates: {
    retrievalResult?: ...
    narrativeResult?: ...
    classificationResult?: ...
    translationResult?: ...
    idMap?: IdBiMap          // populated before LLM call, consumed on parse
  }
}
```

Every context type whose consumer LLM call emits entity-ID
references carries an `idMap` field on its intermediates.
Translation context doesn't — translation is prose-in/prose-out.

#### Walker — generic, pattern-driven

```ts
const SUBSTITUTABLE_PREFIXES = [
  'char',
  'loc',
  'item',
  'fact',
  'lore',
  'thr',
  'hap',
  'chap',
] as const
const ID_PATTERN = new RegExp(
  `^(${SUBSTITUTABLE_PREFIXES.join('|')})_` +
    `[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`,
)

function substituteIds<T>(value: T, idMap: IdBiMap): T {
  if (typeof value === 'string' && ID_PATTERN.test(value)) {
    return (idMap.getPlaceholderFor(value) ?? idMap.allocate(value)) as T
  }
  if (Array.isArray(value)) {
    return value.map((v) => substituteIds(v, idMap)) as T
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, substituteIds(v, idMap)]),
    ) as T
  }
  return value
}
```

The walker is type-agnostic — recursive descent, pattern-matches
any string against the LLM-facing-prefix UUID pattern, swaps where
it matches. Non-LLM-facing IDs (`entry_*`, `act_*`, `run_*`) don't
match and pass through unchanged.

#### IdBiMap

```ts
class IdBiMap {
  private uuidToPlaceholder = new Map<string, string>()
  private placeholderToUuid = new Map<string, string>()
  private counters: Record<string, number> = {}

  allocate(uuid: string): string {
    const existing = this.uuidToPlaceholder.get(uuid)
    if (existing) return existing
    const kindPrefix = uuid.split('_')[0]
    const placeholderPrefix = PLACEHOLDER_PREFIX_BY_KIND[kindPrefix]
    const n = (this.counters[placeholderPrefix] ?? 0) + 1
    this.counters[placeholderPrefix] = n
    const placeholder = `${placeholderPrefix}${n}`
    this.uuidToPlaceholder.set(uuid, placeholder)
    this.placeholderToUuid.set(placeholder, uuid)
    return placeholder
  }

  getPlaceholderFor(uuid: string): string | undefined { ... }
  getUuidFor(placeholder: string): string | undefined { ... }
}

const PLACEHOLDER_PREFIX_BY_KIND = {
  char: 'c',  loc: 'l',   item: 'i',  fact: 'f',
  lore: 'lo', thr: 'th',  hap: 'hp', chap: 'ck',
}
```

Placeholders look like `c1`, `c2`, `l1`, `lo1`, `ck1`, etc. — one
character (for entities) or two characters (for the rest) plus a
per-kind counter. Counter is scoped to the idMap, which is scoped
to a single LLM call.

A chapter close keeps one map for its whole run instead (`CloseIds`
in `lib/pipeline/definitions/close-agent/ids.ts`), so a row keeps its
handle across the close's steps, tasks and parts, and the list of
writes so far names it as the model first saw it. The chapter's turns
take `t1…tN` by position and `happening_awareness` rows `aw1…`, through
`registerHandle`, which maps a handle both ways; `entry_` and `haw_`
ids still don't match the walker's pattern, so only the close's own
code shows them. An unknown handle is refused, never read as the newest
turn.

#### Lifecycle

```
1. Retrieval / context assembly produces context with UUIDs
2. substituteIds(context, idMap) walks recursively, swaps UUIDs → placeholders
3. Liquid templates render against placeholder-bearing context
   — pack authors read `entity.id` and get the placeholder
4. LLM call streams; emits placeholders in structured output (names in prose)
5. Reverse swap, placeholders → UUIDs, field by field, each caller with
   its own rule for a ref that doesn't resolve: the per-turn writers'
   substitutePiggybackIds, the periodic classifier's
   substituteClassifierIds, and parseAndSubstitute for the wizard's
   opening refs
6. Action layer receives UUIDs as it always does
```

Substitution is **structured (data-side, pre-render)** — not regex
post-processing on the rendered prompt string. Template-author API
exposes `entity.id = placeholder` cleanly; UUID is never visible to
template-rendering code.

#### New-entity emission

A brand-new entity is emitted as a full object with **no `id`
field**, carrying instead a temporary handle of the model's choosing
that the same reply's other references use. Handles never enter the
`IdBiMap`: substitution leaves a handle as it is, and the writer's
planner maps it to the row it creates or matches. The per-turn writers
create only places and items, with handles that start with `new:`,
and accept a handle only where
[`piggyback.md → Creating a place or an item`](./memory/piggyback.md#creating-a-place-or-an-item)
allows; characters are the periodic classifier's
([`classifier.md → Disambiguation on new-character mentions`](./memory/classifier.md#disambiguation-on-new-character-mentions)),
which also creates factions
([`classifier.md → Factions`](./memory/classifier.md#factions)) and
places the prose mentions without entering, with the same `new:`
handles
([`classifier.md → Mentioned places`](./memory/classifier.md#mentioned-places)).

#### Failure modes

An unrecognized or malformed placeholder fails only what it sits in,
never the call. In the per-turn writers it fails its field, as does a
ref of the wrong kind such as a place as a transfer's item, and a
failed field in the narrative fold fires the fallback; in the fallback
a transfer with either drops alone
([`piggyback.md → Parse strategy and failure recovery`](./memory/piggyback.md#parse-strategy-and-failure-recovery)).
The periodic classifier drops the reference and logs it. Bare UUID
emission from the LLM is a prompt bug, not a runtime case to handle.

### Writes

**Directly to:** generation-store intermediates (scratchpad).

**Via events the orchestrator dispatches:**

- `delta_emitted` — every persisted write but a close's grouped ones:
  its tool calls, its normalization and reset, and its `chapters`
  create with the stamps. The
  orchestrator routes it through the action layer under the run's
  `actionId`, with the event's `entryId` (the entry the write belongs
  to, `null` when none) onto the delta row. The delta takes the
  action's own `source`, and every phase's source is of the `pipeline`
  origin, never `user_edit`. A `createStoryEntry` with an `entryId` also
  records the turn capture's target entry. Phase doesn't touch delta
  log / SQLite / undo_payload.
- `delta_group_emitted` — a chapter close's writes that land together:
  one tool call's, one code step's (every record stackable
  normalization rewrites, or every count the `retrieval_count` reset
  zeroes), or the close's `chapters` create and every
  `stampEntryChapter`. The orchestrator runs them through
  `applyDeltaActionGroupWithOutcomes`, one transaction under the run's
  `actionId` and the event's `entryId`. Each action's outcome, with its
  reason, comes back to the phase as the `yield`'s value, and so does a
  refusal of the whole group, so a tool call's refusal goes to the model
  instead of failing the run
  ([`memory/chapter-close.md → Tools and writes`](./memory/chapter-close.md#tools-and-writes)).
  A code step has no model to tell, so a refusal of its group fails the
  close. A throw from the action layer fails the run, as on
  `delta_emitted`.
- `stream_chunk` — display-token path (`channel` splits narrative
  text from streamed reasoning). Orchestrator dispatches a
  side-channel append action; **no delta** until stream completion
  (commit fires a regular `delta_emitted` for the entry's
  `op=create`).

**Never:** delta-loggable writes outside those two events, delta-log
appends, persisted-store mutations, another phase's intermediates.

**Reads are fine** — a phase resolves tail positions and working sets
against `ctx.db`, which is why the handle is on `PhaseContext` at all.

**One carve-out for non-delta-logged writes.** The prohibition
protects the delta log and the undo contract, so it binds writes that
belong in that contract. Derived infrastructure state that is
deterministic from source rows, carries no undo payload and is never
reverse-replayed sits outside it. Two writers use it, each embedding
`embedding_stale` rows and clearing their flags in one transaction, per
[`retrieval.md → Compute lifecycle`](./memory/retrieval.md#compute-lifecycle):
the retrieval phase's vec0 sync, and a chapter close's range embed,
which embeds the stale happenings of its range before
[3e](./memory/chapter-close.md#3e--happenings-consolidation) clusters
them. Routing either through `delta_emitted` would append undo rows
for embeddings that a CTRL-Z must not remove. Each takes
`ctx.runInTransaction` rather than the module-global handle, so its
writes and the run's reads cannot land on different databases.

**One carve-out for a phase that reverses.** A close's re-run reverses
the chapter's lore work in its `reversal` phase, before its tasks write
([`memory/chapter-close.md → Re-running a close`](./memory/chapter-close.md#re-running-a-close)).
That reversal prunes deltas and writes `reversal_journals`, which the
rule above keeps from every phase. It runs through the action port's
`reverseCloseForRerun`, under the branch write lock held exclusive
([Branch write lock](#branch-write-lock)), as one action-layer
transaction with the journal it writes
([Reverse-replay](#reverse-replay)). No other phase reverses, prunes or
journals.

### Abort

Phase polls `signal.aborted` at suspension points. On true, return
`{ status: 'aborted' }`. LLM calls take the signal as a parameter;
on signal, the SDK rejects mid-stream and the phase catches →
returns aborted. **Phases never throw on abort.** Aborts are
values, not exceptions.

Cleanup of partial writes is NOT the phase's job — orchestrator's
transaction-abort reverse-replays everything dispatched under the
active `actionId`.

### Error severity split

- **Recoverable** → yielded as `recoverable_error` event. Phase
  keeps running. Orchestrator logs / UI may toast / no transaction
  effect.
- **Fatal** → phase returns `{ status: 'failed', error }`. **Not**
  signaled via event. Orchestrator interprets the return, aborts
  the transaction, surfaces the error via UI subscription.

Clean separation: events are informational, transaction-level
decisions ride on returns.

### Parallel-group event coordination

All branches run concurrently. Orchestrator wraps each, stamps
events with the branch name, FIFO-interleaves into the outer
stream. Group completes when all branches return.

On any branch returning `{ status: 'failed' }`:

1. Orchestrator signals abort on the remaining branches (via the
   shared abort controller).
2. Drains their event streams; in-flight deltas absorb normally
   (they're already in the actionId set; reverse-replay handles).
3. Waits for all branches to return (aborted or failed).
4. Returns failed up to the outer phase loop, which triggers
   transaction-level abort.

### Phase vs sub-work

One `phase_start` and one `phase_complete` per declared phase (or
per branch inside a `parallel` group). Sub-work inside a phase body
is **opaque** — no framework identity, no pill update.

If sub-progress wants to surface, the phase yields phase-specific
events (e.g., `close_task_start`); consumers filter and
interpret. Sub-work doesn't get promoted to phase status — pill
still shows the declared phase.

Rule: **if it needs identity in the pill, declare it as its own
phase.** If it's bookkeeping, keep it in the body.

---

## Orchestrator topology

### Singleton service, state in the store

One orchestrator module. No instance state of its own; all run
state lives in `useGenerationStore.txState`. The orchestrator is a
stateless dispatcher operating on the store; its one module-level
`WeakMap` only carries the error `unwindRun` reported for a run to
that run's chain end. JS event loop
naturally interleaves concurrent async runs; one module managing a
map of `RunState`s is enough.

```ts
// src/ai/pipeline/orchestrator.ts
export async function runPipeline(kind: string): Promise<TxResult | RejectedStart> // resolves once the whole chain has ended
export function startPipeline(kind: string): {
  origin: Promise<TxResult | RejectedStart>
  chain: Promise<ChainEnd | null>
}
export async function startChain(
  kind: string,
): Promise<RejectedStart | { origin: TxResult; end: ChainEnd }> // once the chain has ended; rejects on the origin's throw
export type ChainEnd = // the chain's last run; see Chained transition
  | { kind: string; result: TxResult & { outcome: 'completed' }; cancelled: boolean }
  | { kind: string; result: TxResult & { outcome: 'aborted' | 'failed' } }
export const pipelineEventBus: PipelineEventBus
```

### Multi-run txState

```ts
type TxState = {
  runs: ReadonlyMap<string /* runId */, RunState>
  reversalInProgress: boolean // set across a prose reversal's wait→sweep; gates memory-run starts + user edits + user-originated delta dispatch
  pendingTurns: ReadonlySet<PendingTurn> // turns admitted in their branch queue whose run isn't registered yet; see Gate derivation as a selector
  deferred: ReadonlyMap<string /* branchId */, { pass?: true; close?: true }> // interrupted runs, run before that branch's next turn; in memory only; the orchestrator records it, and Send or a close entry's Retry clears a close no longer owed
  pendingClose: ReadonlyMap<string /* branchId */, { endEntryId: string }> // a manual close's pick, owed once phase 0's passes catch up; a close the threshold owes keeps none
  pendingRerun: ReadonlyMap<string /* branchId */, { chapterId: string }> // a close's re-run, for its chain's life, whatever ends it; never owed
  heldBranches: ReadonlyMap<string /* branchId */, { storyId: string | null }> // a re-run whose abort's reversal didn't commit holds its branch until a restart or the branch's delete; in memory only
}

type PendingTurn = { readonly branchId: string } // identity is the token, so a stale end can't free another turn's mark

type RunState = {
  runId: string // generated per run start (UUID / nanoid)
  kind: string
  actionId: string // fresh per run, never reused; a fork or a duplicate copies it with its deltas
  storyId: string | null // read by chainsTo + config resolution
  branchId: string
  interruptible: 'pass' | 'close' | 'rerun' | null // copied from the pipeline at reserve, 'rerun' for a close reserved under pendingRerun; a head reversal or Cancel ends the run and defers it in this slot, a 'rerun' in none, and a reversal reaching the re-run's chapter waits for it instead
  beforeTurn: boolean // Send's owed work before the turn: the run Send started and every run it chains
  abortController: AbortController
  currentPhase: string // name of declared phase or parallel group
  inputs?: unknown // the run's caller-supplied parameters; the origin's only, a chained successor takes none
  closeProgress?: { task: CloseTask; part: number; index: number; total: number } // a close's latest close_task_start, which a banner mounted mid-close reads
  intermediates: Record<string, unknown> // phase outputs threaded through the run
  lastResult?: { status: 'completed' | 'aborted' | 'failed' }
  terminal: Promise<void> // resolves at commit/abort; awaited by chainsTo / the interrupt
  resolveTerminal: () => void
}
```

The orchestrator records `deferred` through the generation store, in
the same update that removes the run: an `interruptible` run that ends
`aborted` records, for its branch, the slot the run carries (the pass
`pass`, the close `close`), and a commit of a run carrying that slot
clears it. A failure leaves the record as it stands. So every way a
pass or a close is cancelled — the interrupt, the pill's or the
banner's Cancel, Cancel & leave — defers it, and a failed one stays
owed: Send runs it first again. A close's re-run carries `rerun`, which
records and clears nothing. Other writers only
clear: Send, or a close entry's `Retry`, clears its branch's `close`
slot when `closeOwed` reads false, as after a rollback below the
threshold ([chainsTo on predecessor](#chainsto-on-predecessor)), and
deleting a story or a branch drops every record of each branch it removes,
`pendingRerun` and `heldBranches` included. A newly recorded
deferral emits `run_deferred` on the bus naming the slot it recorded,
which raises that slot's toast.

`pendingClose` holds a manual close's pick and nothing else: a close
the threshold owes is derived fresh by `closeOwed` each time, so a
rollback below the threshold leaves nothing stale, and no record means
boundary selection. The manual start writes the pick as its run
reserves, so a refused start leaves the pick before it standing, and a
second pick overwrites the first. A start whose pre-flight fails drops
it, since the confirmed pick replaces it though nothing starts
([`memory/chapter-close.md → Manual user-triggered close`](./memory/chapter-close.md#manual-user-triggered-close)).
A close's commit clears it; a
cancelled or failed close leaves it owed. `boundary` drops a pick whose
entry is no longer an open-region reply, failing the close, and a
reversal that removes the entry, or closes it into a chapter, drops it
once its sweep has ended. A restart drops everything.

`pendingRerun` holds a close's re-run for its chain's life, its
chapter the one input a chained successor can't take. It's written as
the chain starts and cleared as the chain ends, whatever ends it: a
refused start, a catch-up pass that fails, is cancelled or is
interrupted, or the re-run's own end. The re-run defers nothing: the
close it replaces stands, so its interrupt and Cancel record no slot,
and its failure leaves nothing owed. A catch-up pass of its chain
defers or stays owed as any pass does, since its entries still need
it. A close started while it holds the
branch runs as that chapter's re-run
([`memory/chapter-close.md → Re-running a close`](./memory/chapter-close.md#re-running-a-close)).

`heldBranches` holds a branch whose re-run's abort couldn't take itself
back: the reversal failed without committing, so the re-run's writes,
its journal and its open marker are boot recovery's
([Recovery-failure policy](#recovery-failure-policy)). The orchestrator
writes it in the update that removes the run, and only a delete of its
branch or its story clears it; a restart drops it with the rest of
`txState`.

### Gate derivation as a selector

```ts
const isUserEditBlocked = (s: TxState, branchId?: string): boolean =>
  s.reversalInProgress ||
  s.pendingTurns.size > 0 ||
  (branchId !== undefined && s.heldBranches.has(branchId)) ||
  [...s.runs.values()].some((r) => pipelines.get(r.kind)!.gateBehavior === 'hard-gate')
```

A user write reads the gate for the open story's branch, so a branch in
`heldBranches` refuses every write to it, its head reversals included,
with no run holding the gate. Leaving the story never waits on a hold.

Every v1 kind declares `hard-gate`, so any run in flight closes the
gate. A turn closes it earlier still, from its admission inside the
branch queue until its run registers: Submit and regenerate raise a
**pending mark** in `txState.pendingTurns` when they admit a turn inside
the branch queue (regenerate after its own gate check, which the mark
would fail), and the mark ends the moment the turn's run is in
`txState`, or when the turn returns without one, refused or thrown. So
a reversal opened in that gap can't get a Send's queued user_action
refused. The mark ends early, but the turn's body does not: the store
also tracks each body's lifetime (`turnBodies`, outside `TxState`),
because a failed or aborted regenerate runs its follow-up sweep after
the mark has ended, with no run and no mark. Leaving the story
(`cancelStoryRuns`) resolves only once no run is left on the story, no
pending mark on its branch, no reversal in progress, and no turn body
active on its branch. A prose reversal also closes the gate for its
brief duration via `reversalInProgress` (see
[Prose reversals and the interrupt](#prose-reversals-and-the-interrupt)).
The gate a pass or a close holds is the one a head reversal may pass
through, by interrupting it.

The user-facing contract for what specifically the gate blocks
lives in
[`ui/principles.md → Edit restrictions during in-flight generation`](./ui/principles.md#edit-restrictions-during-in-flight-generation);
this file is the implementation surface.

### Config pre-flight validation

Before phase 0 of any pipeline kind fires, the orchestrator walks
the kind's declared `phases` and validates each phase's resolver
inputs against `app_settings`. Validation is in-memory only (no
network, no DB beyond the already-cached Zustand snapshot) and
checks:

- For each agent the pipeline would invoke: `assignments[agentId]`
  resolves to an existing profile (or, for narrative, the
  `kind: 'narrative'` profile exists).
- For each resolved profile: it has a model set. A profile without a
  `modelRef` (the narrative profile before the user picks one, an
  agent profile created with New, or a seed that found its default
  model absent) fails `no-model-selected`.
- For each resolved model: its provider — a profile's
  `modelRef.providerId`, or a story-level override's own `providerId`
  at `stories.settings.models[agentId]` — resolves to an existing
  `providers[]` entry. Broken-model-catalog cases (a model id the
  provider's fetched list no longer holds) aren't pre-flight's:
  a model the provider's fetched list no longer holds is marked on its
  own picker, a profile's card or an override's row
  ([`provider-model-picker.md → Trigger`](./ui/patterns/provider-model-picker.md#trigger)),
  and profiles so marked count toward the story list's profile-errors
  banner.
- For a chapter close: the `lore-mgmt` model isn't flagged off for tool
  calling. Unknown passes
  ([`memory/chapter-close.md → Tool calling`](./memory/chapter-close.md#tool-calling)).

Per-story embedder pointers (`stories.settings.embedding_provider_id`)
are **not validated** here — they're an invariant maintained by
[`data-model.md → Provider / profile deletion semantics`](./data-model.md#app-settings-storage)'s
per-story embedder block, which prevents the backing provider from
disappearing while any story uses it.

What gets validated is **selective per pipeline kind** — the
pre-flight walks only the resolver inputs of phases this pipeline
actually fires. The per-turn pipeline validates retrieval +
narrative + classifier (if a separate classifier call is in the
phase list, e.g. piggyback mode is off). Suggestion emission is not
a separate resolver target here — on both folds it rides whichever
of those two calls fires, so it adds nothing to the per-turn
pre-flight; the dedicated `suggestion` agent belongs to the
`suggestion-refresh` pipeline kind and is pre-flighted independently
when that pipeline runs. The chapter-close pipeline validates the
chapter-close agent's resolved config and its tool calling;
`chapter-summary-regen` validates `lore-mgmt`'s resolved config without
requiring tool calling; the periodic classifier
validates classifier's config at the start of each pass. The memory
probe is not a pipeline — it captures as a side-effect of the
per-turn pipeline's retrieval phase, covered by that pipeline's
pre-flight.

A run cancelled before its pre-flight skips it and takes the
user-cancel abort: a pass the interrupt reached as its predecessor's
commit swapped it in, or Send's owed work cancelled as it reserved, is
interrupted, not failed, so it is deferred.

**On failure**, the run halts before phase 0 fires — no LLM call
goes out, no tokens spent, no deltas written. The orchestrator
emits a `run_complete` event with `outcome === 'failed'` and
an error payload identifying the first failing resolver in phase
order (retrieval before narrative before classifier — avoids
piling up multiple system entries when the user has multiple
broken references).

**Surfacing.** Pre-flight failure on **the per-turn pipeline** emits a
system-kind entry into the affected story per
[`reader-composer.md → Error surface`](./ui/screens/reader-composer/reader-composer.md#error-surface--system-entries-vs-persistent-state-pill).
Pre-flight failure on **the periodic classifier** or **a chapter
close** is a failed run like any other: a toast, or the system entry
when it fails a Send
([`memory/classifier.md → Failure policy`](./memory/classifier.md#failure-policy)),
or, for a close, the close modal's confirm, which pre-flights before it
starts anything and raises the system entry with a toast, since the
entry may be out of view
([`memory/chapter-close.md → Manual user-triggered close`](./memory/chapter-close.md#manual-user-triggered-close)).
Pre-flight failure on `chapter-summary-regen` starts nothing, owes
nothing, and surfaces as an error toast naming the `lore-mgmt` config
issue (no reader system entry).

**Runtime resolver failure is the safety net.** A race between
pre-flight pass and the actual LLM call (config changed mid-turn)
falls through to the same system-entry vocabulary at resolver
time. Same copy, same actions; the user can't distinguish which
layer caught it.

The underlying deletion-semantics design — what makes resolver
inputs go missing in the first place — lives in
[`data-model.md → Provider / profile deletion semantics`](./data-model.md#app-settings-storage).

### Phase iteration

```ts
async function runNode(node: PhaseNode, run: RunState): Promise<PhaseResult> {
  updateRunState(run.runId, { currentPhase: node.name })
  emit({ type: 'phase_start', runId: run.runId, name: node.name })

  const result =
    'parallel' in node
      ? await runParallelGroup(node.parallel, run)
      : await consumePhase(node.run(), run)

  emit({ type: 'phase_complete', runId: run.runId, name: node.name, result })
  return result
}

async function consumePhase(
  gen: AsyncGenerator<PhaseEmittedEvent, PhaseResult, GroupOutcome | undefined>,
  run: RunState,
) {
  let outcome: GroupOutcome | undefined // what a delta_group_emitted's yield evaluates to
  while (true) {
    const next = await gen.next(outcome)
    if (next.done) return next.value
    try {
      outcome = await handleEvent(next.value, run)
    } catch (error) {
      await gen.return({ status: 'aborted' }).catch(() => undefined) // the phase's finally runs
      throw error
    }
  }
}
```

`handleEvent` routes:

- `delta_emitted` → action-layer dispatch under `run.actionId`, the
  delta taking the action's own `source` (see
  [Action-layer integration](#action-layer-integration)). Its `yield`
  evaluates to `undefined`, and a refusal other than a noop fails the
  run.
- `delta_group_emitted` → `applyDeltaActionGroupWithOutcomes` under
  `run.actionId`, its `GroupOutcome` returned to the phase as the
  `yield`'s value. The event reaches the bus once the group has been
  applied or refused.
- `stream_chunk` → side-channel append action.
- `close_task_start` → the run's `closeProgress` in the generation
  store: a bus event isn't replayed, and a banner mounted mid-close
  reads the store.
- everything else → no internal handling.

Then forwards every event to the bus (see [Event fan-out](#event-fan-out)).

### Pill `currentPhase` — foreground-first

Pill is a single UI element; multiple runs can't all own it. Rule: a
pass or a close owns it over a suggestion refresh running beside it;
otherwise the one run in flight does. Pill renders read via a Zustand
selector over `txState`.

---

## Event fan-out

### Two channels to UI

- **Zustand re-renders** — persistent state. Action-layer writes
  update store rows; React subscribers re-render. Covers narrative
  content, entity / happening / awareness changes, `txState` for
  gate + currentPhase.
- **Event bus** — transient signals. Phase boundaries, recoverable
  errors, phase-specific progress, run lifecycle. None of these
  have natural Zustand representation.

Rule of thumb at the consumer: state with persistent representation
→ Zustand selector. Transient / no state mapping → bus subscription.

### Bus shape

```ts
type EventListener<T extends PipelineEvent['type'] = PipelineEvent['type']> = (
  event: Extract<PipelineEvent, { type: T }>,
) => void

interface PipelineEventBus {
  subscribe<T extends PipelineEvent['type']>(type: T, listener: EventListener<T>): () => void

  subscribeAll(listener: (e: PipelineEvent) => void): () => void

  emit(event: PipelineEvent): void // orchestrator-internal
}
```

Singleton exported from the orchestrator module.

### Broadcast pub/sub, not consume-once

Every subscriber matching an event's filter gets called with that
event. Events are NOT consumed away — no queue, no "this event
belongs to one consumer." After emit() returns, the event reference
is dropped; subscribers that joined later don't see it (no replay).

This is why persistent state belongs in Zustand: late-mounting
consumers (a pill rendered after `phase_start` fired) see current
state through Zustand selectors without missing past events.

### Synchronous fan-out

```ts
emit(event: PipelineEvent): void {
  const typed = subscribers.get(event.type) ?? []
  const wildcard = subscribers.get('*') ?? []
  for (const listener of typed) {
    try { listener(event) } catch (e) { logSubscriberError(e) }
  }
  for (const listener of wildcard) {
    try { listener(event) } catch (e) { logSubscriberError(e) }
  }
}
```

- Sequential listener calls in registration order, same call stack.
- emit() blocks until every listener returns.
- Try / catch isolation: a throwing listener doesn't break sibling
  listeners; failed listener gets logged.
- No queue, no buffering, no drops.

Stream-chunk events fire at token rate. React 19's automatic
batching covers state updates in handlers; raw subscribers should
be careful with per-chunk work.

### Routing model

ALL events flow to the bus, including `delta_emitted` (for dev /
debug surfaces). The orchestrator's structural routing (action-layer
dispatch, stream-chunk side-channel) happens BEFORE bus emission;
both fire for the same event.

---

## Action-layer integration

### What it is

The mutation methods on the persistent Zustand stores
(`useStoryStore`, `useTranslationsStore`, etc.). Each method handles
**one atomic persisted write**:

```ts
const createEntity = (args: {
  data: EntityCreate
  source: DeltaSource
  actionId?: string // required when the source is of the pipeline origin
}): MutationResult => {
  if (isUserOriginatedSource(args.source) && hasInFlightHardGateRun()) {
    return { status: 'rejected', reason: 'pipeline-in-flight' }
  }
  // compute undo_payload from current state
  // SQLite txn: append delta row + write entity row (atomic)
  // update Zustand store
}
```

Properties:

- Lives on the stores, not a separate module.
- One method per atomic persisted change.
- Required-source field — TS-enforced.
- Generic over the pipeline — doesn't know about phases, runs, or
  events.

### Narrow action functions over write-set declarations

Action methods are kept **narrow by name** —
`updateEntityVisualState(id, visual)` separate from
`updateEntityStatusAndDescription(id, status, description)`.
Disjointness claims between concurrent pipelines grep at the call
sites; no separate `writeSet` field on Pipeline declarations.

Trade-off: there's no meta-surface to ask "what pipelines write
entity status?" — answer is grep on the narrow action name across
pipeline modules. If a future need for structural enforcement
arises (scoped-gate), `writeSet` can land then.

### Two write paths from the orchestrator

#### Path A — `delta_emitted` → action layer

`delta_group_emitted` takes this path too, through
`applyDeltaActionGroupWithOutcomes`, one transaction per event. It
reports each action's outcome, a skipped one included, where a rejected
`delta_emitted` fails the run. Its `GroupOutcome` is `ok` with one
outcome per action at the action's index, `landed` or a `noop` carrying
the handler's reason and, where the handler set one, a `restated` or
`gone` mark; or `rejected` with a reason when the group was refused
whole and nothing was written. `applyDeltaActionGroup`, which user
writes call, wraps the same runner and reports only `ok` or that
refusal.

```ts
function dispatchAction(action: PipelineAction, actionId: string) {
  switch (action.kind) {
    case 'createEntity':
      return useStoryStore.getState().createEntity({
        data: action.payload, source: action.source, actionId
      })
    case 'updateEntityVisualState':
      return useStoryStore.getState().updateEntityVisualState({
        ...action.payload, source: action.source, actionId
      })
    // ... grows
    default:
      assertNever(action)
  }
}

type PipelineAction =
  | { kind: 'createEntity';                     payload: EntityCreate }
  | { kind: 'updateEntityVisualState';          payload: { id: string; visual: VisualUpdate } }
  | { kind: 'updateEntityStatusAndDescription'; payload: { id: string; status?: ...; description?: ... } }
  | { kind: 'createHappening';                  payload: HappeningCreate }
  | { kind: 'createAwarenessLink';              payload: AwarenessLinkCreate }
  | { kind: 'commitStreamingEntry';             payload: { entryId: string; content: string; metadata: EntryMetadata } }
  // ... grows
```

TypeScript narrowing on `kind` gives type-safe dispatch.
Exhaustive `switch` catches missing cases when a new kind lands.

#### Path B — `stream_chunk` → side-channel

```ts
function handleStreamChunk(event: StreamChunkEvent) {
  useStoryStore.getState().appendChunkToEntry({
    entryId: event.targetEntryId,
    text: event.text,
    // no source, no actionId — pipeline-internal only
  })
}
```

Side-channel actions:

- Update the Zustand placeholder's `content` field
  (`useStoryStore` only, no SQLite write).
- Do NOT append a delta.
- Do NOT take a `source` field — only the orchestrator calls them.

No SQLite write happens during the stream. The entry's `op=create`
delta — which is also when the `story_entries` row first lands in
SQLite — is deferred until stream completion, when the narrative
phase yields `delta_emitted { kind: 'commitStreamingEntry' }`.
Path A then writes the row + create delta in one transaction.

### Streaming lifecycle in the narrative phase

```ts
async function* narrativePhase() {
  const ctx = getPerTurnContext()
  const entryId = generateId()

  // 1. Side-channel placeholder
  useStoryStore.getState().beginStreamingEntry({ entryId, kind: 'ai' })

  // 2. Stream chunks
  let content = ''
  for await (const chunk of streamLLM(ctx)) {
    if (ctx.abortSignal.aborted) return { status: 'aborted' }
    content += chunk
    yield { type: 'stream_chunk', targetEntryId: entryId, text: chunk, channel: 'text' }
  }

  // 3. Commit (Path A — delta logged)
  yield {
    type: 'delta_emitted',
    action: {
      kind: 'commitStreamingEntry',
      payload: { entryId, content, metadata: { ... } },
    },
  }

  // 4. Intermediate for downstream phases
  useGenerationStore.getState().setNarrativeResult({ entryId, content })

  return { status: 'completed' }
}
```

On abort mid-stream: no `op=create` delta exists yet. Reverse-replay
has nothing to undo for the entry itself. The orphan placeholder
row is dropped by `abortStreamingEntry(entryId)` (side-channel
removal, no delta) in the abort handler.

The streaming placeholder lives in `useStoryStore` (Zustand) only
during the stream — SQLite first sees the entry at the
`commitStreamingEntry` delta_emit. **Mid-stream crash therefore has
nothing to orphan**: Zustand state is lost with the process, SQLite
never received an `op=create`, and crash recovery sees zero deltas
under the turn's `actionId` (it just marks the `pipeline_runs` row
resolved with no reverse-replay work).

### Atomicity per action

Each action's persisted write is one SQLite transaction:

```
BEGIN;
INSERT INTO deltas (...) VALUES (...);
INSERT INTO entities (...) VALUES (...);  -- or UPDATE / DELETE
COMMIT;
```

Either both rows write or neither. SQLite commit before Zustand
store update — if SQLite fails, store stays consistent with disk.
The handler reads the rows it decides from before that transaction
opens. A group of actions under one `action_id`
(`applyDeltaActionGroupWithOutcomes`, which `applyDeltaActionGroup`
wraps) commits as one transaction too, and the
runner rejects a group up front: writing the same row's column twice
(the same-column check), or, as `group-conflict`
(`apply-delta-action.ts`'s `groupConflict`): two deletes whose
cascades overlap, a write to a row that a delete in the group
deletes or cascades, or a link or translation write naming a row the
group deletes or cascades, or a place created or moved under a parent,
or a character given a faction, that the group deletes. A write to an existing `entities` row, any
`character_relationships` write, and any `happening_involvements` /
`happening_awareness` write or happening delete, holds a key lock
across that read and its commit, since the classifier and a World or
Plot Save both write those rows — see
[`memory/cadence.md → Concurrency`](./memory/cadence.md#concurrency)
for the full lock-key contract.

### Performance — no batching needed

Measured ~600μs per SQLite write on phone for 384-dim vector
inserts (heavier than typical entity updates). A classifier pass
landing 15-20 actions runs comfortably under one frame. No batching
optimization needed for v1.

### Action rejection — defense in depth

UI's interactive controls render disabled when `isUserEditBlocked`
is true. The action-layer's gate-check is defense-in-depth — never
expected to fire in working UI flow, catches programmatic edits
(IPC, future MCP, internal bugs). Returns a result, never throws.

The check runs before a user write queues for its row locks, so a
write can pass it just before a hard-gate run registers and commit
after. The run therefore settles every dispatched user write
(`settleUserWrites`) once it registers and before its phases read,
as the prose-reversal bracket does: the write lands before the run
reads, never under it, and a chain's successor skips the settle
because the gate stays up across the handoff. A Story Settings save
counts as one, tracked from its gate check until it has published to
the open story, its wait for an earlier save of the story included, so
the run's pre-flight reads what it saved.

---

## Transaction lifecycle

### Run state transitions

```
beginRun(kind)
   │  INSERT pipeline_runs row (finished_at NULL)
   │    └── insert fails ─► remove run from txState, its deferral untouched;
   │                        emit run_complete (outcome: 'failed'); resolve terminal
   │  emit run_start
   ▼
in-progress (currentPhase iterates)
   │
   ├── last phase returns completed ────────────► commitRun
   │                                                  │  await pipeline.chainsTo (run still in txState)
   │                                                  │  UPDATE pipeline_runs SET finished_at, outcome='completed'
   │                                                  │    └── update fails ─► abortRun (reason: phase-failure, threw: true)
   │                                                  │
   │                                                  ├── returns next kind ───► beginRun(next) (atomic transition, no idle)
   │                                                  │
   │                                                  └── returns null
   │                                                          │
   │                                                          │  remove run from txState
   │                                                          │  emit run_complete (outcome: 'completed')
   │
   ├── phase returns failed ────────────────────► abortRun (reason: phase-failure)
   ├── phase throws (action-layer rejection,
   │   orchestrator error) ─────────────────────► abortRun (reason: phase-failure, threw: true)
   └── user-initiated cancel ───────────────────► abortRun (reason: user-cancel)
                                                      │  abortController.abort()
                                                      │  no drain: a parallel sibling still running
                                                      │    is not awaited
                                                      │  reverse-replay deltas and UPDATE pipeline_runs
                                                      │    SET finished_at, outcome (one SQLite txn)
                                                      │  if threw && rollback committed:
                                                      │    pipeline.onPhaseException(ctx, error) —
                                                      │    skipped when the rollback itself could not commit
                                                      │  if user-cancel && rollback committed:
                                                      │    pipeline.onInterrupt(ctx) — a pass
                                                      │    restores its pre-run status here
                                                      │  remove run from txState; an interruptible pass
                                                      │    or close records its deferral ('aborted') in
                                                      │    the same update, a re-run none; a failure
                                                      │    leaves it as it is
                                                      │  emit run_complete (outcome: 'aborted' | 'failed')
                                                      │  emit run_deferred (work: the slot) if the
                                                      │    deferral is newly recorded
```

### A run's settings

A run reads the app settings it took when it began, never the live
app-settings store. `driveRun` takes one snapshot for pre-flight, the
app settings with the open story's settings beside them, and the same
snapshot rides the run's `PhaseContext`: every phase reads its app
settings there, and so does the model lookup, which takes the provider
from the config the call resolved against. Each run in a chain takes
its own. So an App Settings edit made while a run is in flight reaches
the next run and never this one's later phases, which is what lets App
Settings stay open to edits during generation
([`principles.md → Edit restrictions during in-flight generation`](./ui/principles.md#edit-restrictions-during-in-flight-generation)).
A key the user replaces mid-run is still sent by that run, and stays
hidden in diagnostics
([`observability.md → Header redaction`](./observability.md#header-redaction)).

Story settings are still read from the open story, which is safe
because Story Settings keeps its run gate: nothing changes them while
the run is in flight, and a save that passed the gate as the run
registered is settled before pre-flight
([Action rejection — defense in depth](#action-rejection--defense-in-depth)). Two app-settings reads stay live on purpose. The
diagnostics gate is read per call: it isn't a generation setting.
Provider embeds read live settings, in a run as in the drain and the
embedder swap: moving only the in-run calls to the snapshot would split
one story's embeds across two provider values.

### Crash recovery via `pipeline_runs` marker table

```sql
CREATE TABLE pipeline_runs (
  run_id      TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  action_id   TEXT NOT NULL,
  story_id    TEXT NULL,       -- populated at beginRun from calling context;
                               -- NULL for hypothetical non-story-scoped runs
  branch_id   TEXT NULL REFERENCES branches(id),
                               -- the run's branch, set at beginRun;
                               -- NULL for a run with no story, or a row
                               -- written before the column
  started_at  INTEGER NOT NULL,
  finished_at INTEGER NULL,
  outcome     TEXT    NULL,   -- 'completed' | 'aborted' | 'failed' | 'recovered'
  rerun_chapter_id TEXT NULL  -- a close's re-run once its reversal committed: its chapter
)
```

- `beginRun` writes the row with `finished_at = NULL` and populates
  `story_id` and `branch_id` from the run's calling context.
- `commitRun` / `abortRun` set `finished_at` and `outcome`.
  `abortRun` writes them inside the reversal's own transaction, so a
  reversal that rolls back leaves the row open for the
  [startup recovery pass](#startup-recovery-pass) to retry. The run
  then ends `failed` with `unreversed: true`, and a close's re-run holds
  its branch until that boot
  ([Recovery-failure policy](#recovery-failure-policy)).
- A close's re-run sets `rerun_chapter_id` in its `reversal` phase's
  transaction, beside its journal. Recovery reads it to know the run for
  a re-run exactly: with its journal, the write-back runs as usual; with
  none (an abort's write-back that failed, then a sweep that dropped the
  journal before the next boot), it takes the fallback, undoing the
  close with the recovery modal's re-run line, or, with no chapter row
  left, reverses the group alone.

Atomicity windows worth being honest about:

- Between start marker and first delta — nothing to reverse, just
  delete the row. A close's re-run is the exception once its reversal
  has committed: its journal sits under the run's `actionId` with no
  delta of the run's own, and its marker carries `rerun_chapter_id`, so
  recovery writes the journal back, or undoes the close when it can't
  ([Reverse-replay](#reverse-replay)).
- Between consecutive deltas — standard reverse-replay path.
- Between the final delta and the `commitRun` marker UPDATE —
  small data-loss window (tens of milliseconds). The run
  effectively succeeded but the marker still says in-flight, so
  recovery reverses just-finished work. **Accepted for v1**;
  tighten in v2 if it bites real users (couple final action's
  SQLite txn with the marker UPDATE). The window is a crash's
  alone: the UPDATE runs before the run leaves txState, and one
  that fails fails the run, whose abort reverses it while nothing
  has built on it, the marker riding the reversal's transaction. A
  reversal that can't commit either leaves the orphan to boot.

Rows are kept after `finished_at` is set — diagnostic surface (run
history, recovery audit). Pruning policy is a future concern. A branch
delete removes the rows that name the branch, finished ones too, since
`branch_id` is a foreign key
([`data-model.md → Branch model`](./data-model.md#branch-model)), and a
story delete removes the story's
([Story deletion](./data-model.md#story-deletion)).

#### Startup recovery pass

Recovery runs in a fixed boot slot:

1. Native shell ready.
2. SQLite handle opened, **migrations applied** — `deltas` and
   `pipeline_runs` guaranteed at current schema.
3. Zustand stores constructed at empty default state.
4. **Crash recovery pass runs here.**
5. Theme / settings hydration, provider and embedder readiness
   checks, first user-facing surface renders.
6. Story-load and background-task startup gated until recovery
   resolves.

The pass runs once per JS runtime, with its classifier `running`
reset and its report. A later boot in the same runtime (Fast Refresh
re-running the root's boot effect in a dev build, a root remount that
keeps the runtime) waits on that first pass instead of running its
own: every run it would find unfinished is this process's own, still
live or finishing, and reversing it would undo work in flight.

Migrations-first is load-bearing: a migration that mutated a column
an orphan's `undo_payload` references will surface the failure
through the same `DeltaReplayError` path. The
[`encoding_version`](./data-model.md#diagram) stamp lands at v1
(every writer stamps `1`, every reader assumes v1 semantics); the
multi-version apply-dispatcher that would route a stamp-`1` orphan
through legacy-compatible apply rules after a schema change is
deferred (see [`parked.md`](./parked.md)). Ordering recovery after
migrations means stale-encoding orphans fail-into that future
dispatcher rather than ahead of it.

Invocation contract:

```ts
async function recoverInFlightRuns(): Promise<RecoveryReport> {
  const orphans = await db.query(
    // Newest first, as undo goes: a close's re-run may have journaled an older orphan's rows.
    // A pass and its chained successor can share a started_at; rowid breaks the tie.
    'SELECT * FROM pipeline_runs WHERE finished_at IS NULL ORDER BY started_at DESC, rowid DESC',
  )
  const reversed: RecoveredRun[] = []
  const failures: RecoveryFailure[] = []

  for (const orphan of orphans) {
    try {
      const settled = { reversed: false }
      // The orphan's branch scopes its group, journal and chapter reads; a row written
      // before branch_id existed has none and reads by the id alone.
      // The marker write joins the reversal's transaction, so it never claims a
      // reversal that rolled back. An orphan that reversed nothing and wrote no
      // journal back is deleted instead: it has no diagnostic value.
      const result = await reverseRunGroup(
        {
          actionId: orphan.action_id,
          branchId: orphan.branch_id,
          rerunChapterId: orphan.rerun_chapter_id,
        },
        (anything) => {
          settled.reversed = anything
          return [
            anything
              ? {
                  sql: "UPDATE pipeline_runs SET finished_at = ?, outcome = 'recovered' WHERE run_id = ?",
                  params: [Date.now(), orphan.run_id],
                }
              : { sql: 'DELETE FROM pipeline_runs WHERE run_id = ?', params: [orphan.run_id] },
          ]
        },
      )
      if (!settled.reversed) continue
      const closeUndone = result.journal === 'undone'
      reversed.push({
        runId: orphan.run_id,
        kind: orphan.kind,
        actionId: orphan.action_id,
        storyId: orphan.story_id,
        deltas: result.deltas,
        ...(closeUndone ? { closeUndone: true } : {}),
      })
      logger.debug('pipeline.recovered', {
        runId: orphan.run_id,
        kind: orphan.kind,
        deltas: result.deltas,
        journal: result.journal,
      })
    } catch (e) {
      failures.push({ runId: orphan.run_id, kind: orphan.kind, error: e })
      logger.error('pipeline.recovery_failed', {
        runId: orphan.run_id,
        kind: orphan.kind,
        actionId: orphan.action_id,
        error: e,
      })
      // An uncommitted failure rolled the marker back with the reversal, so
      // finished_at stays NULL and the next boot retries.
    }
  }
  return { reversed, failures }
}
```

The post-Zustand-construct ordering is safe by virtue of the
architecture: data-model slices (entries, entities, lore, deltas,
etc.) are **story-scoped** — they construct when the user opens a
story, which is long after boot's recovery pass has completed.
There's no boot-time race for them to lose. UI-pref slices
(theme id, last-opened-story id, etc.) construct at boot but
don't depend on deltas; reverse-replay leaves them untouched.

The recovery hook's specific module path (where `recoverInFlightRuns`
lives in the codebase) lands with the broader startup-flow design
that
[`architecture.md → What this doc does not yet cover`](./architecture.md#what-this-doc-does-not-yet-cover)
also tracks.

#### Recovery modal

When `recoverInFlightRuns` returns with `reversed.length > 0`,
the recovery report goes into a `pendingRecoveryReport` slot in a
UI-state Zustand slice. The first user-facing surface that renders
after boot drains the slot via `useEffect` and mounts an
[`AlertDialog`](./ui/patterns/alert-dialog.md) with a single `OK`
action and kind-aware copy naming the affected story:

- `per-turn` → _"An interrupted shutdown was detected in
  `{storyName}`. Your last AI response was reverted to keep the
  story consistent."_
- `chapter-close` → _"An interrupted shutdown was detected in
  `{storyName}`. The chapter-close pass was reverted; your story
  content is intact."_ A close's re-run whose journal couldn't be
  written back adds _"The chapter's earlier close couldn't be restored,
  so its close was undone."_
- `periodic-classifier` → _"An interrupted shutdown was detected
  in `{storyName}`. A memory update was reverted; your story content
  is intact."_
- `chapter-summary-regen` → _"An interrupted shutdown was detected
  in `{storyName}`. A chapter summary regeneration was reverted; your
  story content is intact."_

`{storyName}` resolves from the orphan's `story_id`; if NULL,
copy substitutes a non-named variant. Multi-orphan modals
concatenate orphans into one paragraph rather than chaining N
modals — the case is vanishingly rare (concurrent same-kind runs
can't happen; chained runs don't run simultaneously), so pretty UI
for it isn't worth designing.

Zero-reverse orphans don't mount the modal: the pre-first-delta case,
where nothing reached disk (a re-run whose journal is written back
counts as reversed, not zero), and a close whose reversal failed and whose
deltas a second CTRL-Z then reversed. Nothing is left to reverse, so
there is nothing to report, and recovery deletes the marker.
Recovery failures do mount it, under a different title; see
[Recovery-failure policy](#recovery-failure-policy).

#### Recovery-failure policy

When `reverseRunGroup` throws `DeltaReplayError` during startup
recovery, the loop catches per-orphan and continues; boot is not
blocked. An uncommitted failure leaves the orphan row with
`finished_at = NULL` so the next boot retries. A store-sync failure
after the commit has already settled it. No branch is loaded at boot,
so each store patcher returns before writing and only a throw ahead of
that check reaches here; the first story-open hydrates from the
database either way. Both kinds of failure
emit `pipeline.recovery_failed` at `error` severity via
observability, its `error` the reason the reversal failed — visible in the Diagnostics Hub Logs tab. Recovery runs
before boot first loads the settings, while the diagnostics gate still
reads its defaults, so boot holds every entry the gate drops until the
load: the pass's, reverse-replay's own and boot's
`bootstrap.recovery_failed`, `classifier_running_reset_failed` and
`classifier_hold_read_failed`, which then pass the gate as the stored
toggle sets it
([`observability.md → Store ownership and gate wiring`](./observability.md#store-ownership-and-gate-wiring)).

The modal reports it too. SQLite ROLLBACK undoes the partial
reverse-replay, not the orphan's own writes: those stay on disk, and
for a `periodic-classifier` orphan the branch stays `running`
(`resetStuckClassifierRunState` skips a branch while that orphan's
deltas survive),
so it can't run a pass, and every Send on it fails until a boot
reverses the orphan
([`memory/classifier.md → Failure policy`](./memory/classifier.md#failure-policy)).
So this is not an observability-only state:

- The title reads _"Recovery incomplete"_ unless every orphan
  reversed and no branch is held. A boot that reversed one orphan and
  failed another has still left writes behind, and _"Story recovered"_
  would over-claim it.
- The copy promises a branch's turns stop only where the boot left it
  held: classifier state still `running` once the reset ran, read
  after it rather than inferred from the failures. A pass failure
  usually is held, since the pass writes `state: 'running'` before any
  delta, but not always: the reset frees a branch whose failed orphan
  left no deltas, and a pass that had already written its outcome
  holds nothing. A held branch no failure explains, because the reset
  threw or never ran, gets its own line. Other kinds describe the
  fault without promising a stop; if the hold can't be read, every
  pass failure reads as held, and the title can't claim recovery.
- Every variant says the story's content is intact. Each also says
  that restarting the app retries automatically, unless the reversal
  was refused as an integrity error (`ReversalIntegrityError`): every
  boot refuses that one again, so its copy says the update could not
  be undone without breaking later changes and promises no retry.
- A failure whose reversal committed, and only the store sync then
  failed, renders as that run reversed does, a re-run's undone close
  with its close-undone line, and counts as reversed for the title. Its
  marker is settled, so that report is the only word of it, and no
  retry follows.

The same failure can come at runtime: a run's abort whose own reversal
doesn't commit leaves its writes, and its marker open, for the next
boot. A pass's or a close's gate lifts anyway, so its branch takes
writes meanwhile, and a pass's branch takes no turns while it stays
`running`. A close's re-run instead holds its branch until the app
restarts (`heldBranches`,
[Multi-run txState](#multi-run-txstate)): its journal is written back
only while nothing but its group sits above the floor, and a CTRL-Z, a
close, a delete or another re-run in between would leave the next boot
undoing the chapter's close, or writing a deleted close's lore back. So
every write to that branch refuses: the edit gate and head reversals
read the hold, every run start refuses as `rerun-held`, a reversal that
interrupted the re-run refuses past its interrupt, and Send and the
re-run's start refuse before they write anything. The branch's
controls, and the re-run's end notice, say a restart restores the
chapter's close. The hold is in memory, so the restart drops it, and
its boot recovery reads the open marker and finishes the reversal.
Only a re-run's failed abort holds its branch.

A failure of the pass itself is the query that lists the orphans
throwing, the one thing the per-orphan catch can't hold. Boot logs
`bootstrap.recovery_failed`, skips the reset, which has no report to
work from, and carries on, and the next boot retries. The modal still
opens, titled _"Recovery incomplete"_, with a line saying the check
for unfinished updates failed: logging alone would leave orphans on
disk that the user could write over without knowing. That line does
not call the content intact: no orphan was read, so an interrupted
reply could still be on disk.

No max-retry counter and no admin "drop orphan" affordance for v1;
stuck orphans remain visible in Logs across boots. Nearly every
failure is transient DB IO that self-heals on the next boot. Three
cannot, and all three are parked: an orphan whose `undo_payload`
references a column shape that no longer exists post-migration (the
[multi-version apply-dispatcher](./parked.md#multi-version-undo_payload-apply-dispatcher)
case, which that work resolves),
[a delta whose target table left the registry](./parked.md#a-delta-whose-target-table-left-the-registry-cannot-be-reversed),
and
[a reversal refused as an integrity error](./parked.md#a-boot-recovery-refused-as-an-integrity-error-never-settles).
Reaching either of the first two takes a build and data from
different versions. The third needs a user write to land while an
orphan's writes are still there: after a pass or a close whose abort's
own reversal failed, since the orchestrator lifts the run's gate even
then (a close's re-run holds its branch until the restart instead), or after
a boot whose recovery failed on that orphan or as a whole, since
nothing but a held branch stops a turn. That write can be one the
reversal would break, and
[Reverse-replay](#reverse-replay) refuses the reversal as `write-back`
on each boot. The orphan's writes stay, and for a pass its branch
takes no turns; a fork from an entry before the orphan's earliest
anchor leaves them behind and starts idle, so it can, unless the orphan
anchors on the opening
([`data-model.md → Branch model`](./data-model.md#branch-model)).

### `chainsTo` on predecessor

```ts
// Shared by per-turn's and the classifier's chainsTo. Awaited at commit while
// the run still holds the gate, so nothing writes during its SQL reads.
async function nextMemoryRun(
  run: RunState,
  ctx,
): Promise<'periodic-classifier' | 'chapter-close' | null> {
  const story = openStory(run) // the run's story, while it is open on the run's branch
  if (!story) return null
  const status = await readClassifierStatus(run.branchId, ctx)
  // a persisted 'running' (a pass left unfinished) waits for boot, and nothing builds on its writes
  if (status.state === 'running') return null
  // A re-run catches up through its chapter's end only; it never starts while a close is owed.
  const rerun = pendingRerun.get(run.branchId)
  if (rerun)
    return (await unprocessedThroughChapter(rerun.chapterId, status.processedThrough, ctx)) > 0
      ? 'periodic-classifier'
      : 'chapter-close'
  const unprocessed = await unprocessedEntryCount(run.branchId, status.processedThrough, ctx)
  if (await closeOwed(story, ctx))
    return unprocessed > 0 ? 'periodic-classifier' : 'chapter-close'
  return unprocessed >= Math.max(1, story.settings.classifierCadence) ? 'periodic-classifier' : null
}

// A close the user picked, or the open region past the threshold with
// auto-close on and a reply to end the chapter on.
const closeOwed = async (story: OpenStory, ctx): Promise<boolean> => {
  if (pendingClose.has(story.branchId)) return true
  if (!story.settings.chapterAutoClose) return false
  const region = await openRegionSeries(story.branchId, ctx)
  const openRegionTokens = sum(region.map((e) => e.tokens))
  return openRegionTokens >= story.settings.chapterTokenThreshold && region.some(canEndChapter)
}

// Interrupted work waits for the next Send, so a regenerated reply doesn't
// bring it straight back. Only a turn checks: phase 0's passes run on under a record.
const perTurnChainsTo = (run: RunState, ctx) =>
  deferred.has(run.branchId) ? null : nextMemoryRun(run, ctx)

const perTurnPipeline: Pipeline = {
  kind: 'per-turn',
  phases: [...],
  gateBehavior: 'hard-gate',
  affordance: 'pill-and-banner',
  concurrencyPolicy: {
    blockedBy: ['per-turn', 'periodic-classifier', 'chapter-close', 'chapter-summary-regen'],
  },
  chainsTo: perTurnChainsTo,
}

const periodicClassifierPipeline: Pipeline = {
  kind: 'periodic-classifier',
  // ...
  // Passes chain one another only to catch up for a close (phase 0). A pass
  // started alone (a pass-failure entry's Retry, Run now) chains nothing.
  chainsTo: async (run, ctx) => {
    if (passStartedAlone(run)) return null // inputs: { alone: true }
    const story = openStory(run)
    const catchingUp = pendingRerun.has(run.branchId) || (story && (await closeOwed(story, ctx)))
    return story && catchingUp ? nextMemoryRun(run, ctx) : null
  },
}
```

Reading a declaration tells you what it chains to. The predicate takes
`run` and the database context and sources its own dependencies (the
open story's settings, the classifier status and unprocessed count,
the open-region token count) at the definition site, read at commit
while the run still holds the gate — the orchestrator passes nothing
else and stays agnostic to app state. The reads are SQL, not
in-memory mirrors: under the gate nothing writes the entries or the
watermark while they run, and a mirror kept in step with every entry
write, reversal and watermark move could drift unseen. A predicate
that throws chains nothing. A turn chains a pass when the
cadence comes due, a close when one is owed and nothing is
unprocessed, and a pass first when a close is owed and something is
([`memory/chapter-close.md → Phase 0`](./memory/chapter-close.md#phase-0--catch-up-passes)).
`chapterAutoClose = false` owes no close past the threshold (the close
is surfaced as a manual affordance instead), and neither does a region
with no reply: a chapter ends only on an `ai_reply`, so an opening alone
over a low threshold would otherwise fail every Send, and no turn could
land to supply one. A held branch chains nothing: a close must not
build on a held pass's unreversed writes. A manual close records
`pendingClose` with the user's end entry and starts the same way: a
pass first when entries are unprocessed, the close otherwise. The
record is in memory: a restart drops it, and so does a reversal that
removes that entry or closes it into a chapter. A pass started alone, by a pass-failure entry's
`Retry` or Run now, chains nothing and leaves an owed close to the next Send.
A close's re-run records `pendingRerun` and starts the same way, with
passes only while an entry through its chapter's end is unprocessed. It
is refused while a close is owed, so none can be owed under its chain,
and the re-run chains nothing.

Every chained run generates its **own fresh `actionId`**; the
orchestrator never carries the predecessor's into the successor. A
turn's deltas, each pass's and the close's are independently
undoable: CTRL-Z skips a pass's group, its first press reverses the
close, its second the turn. No intermediates inherit.

**Work deferred to the next Send.** A pass or a close a head reversal
interrupted is recorded in `txState.deferred` for its branch
([Prose reversals and the interrupt](#prose-reversals-and-the-interrupt)).
Until then a turn's commit chains no memory work on that branch, so a
regenerated reply doesn't bring the interrupted pass straight back; a
pass's own `chainsTo` doesn't read the record, so phase 0's passes run
on under it. The next Send on that branch runs the owed work before
the turn as one chain: submit, inside the branch queue, starts a pass
when one is deferred, a close is owed with entries unprocessed, or the
cadence is due, and otherwise the close when one is owed, through
`startChain`, and awaits the chain's end. The pass chains the close
behind it while one is owed, so a Send runs at most one close before
its turn. Then submit writes the user_action and starts the turn. Each
run has its own `actionId` and commits before the turn's first write,
and every run of the chain is Send's (`beforeTurn`), so the composer's
Cancel, the pill and the banner treat it as the Send's. Cancel during
any of them cancels the whole Send, the turn included, even when it
lands after a run's last phase and the run commits; work it
interrupted stays deferred, and the user's text goes back into an
empty composer (else a toast says the draft was kept). The failure
entry the Send cleared goes back too, unless owed work had already
committed
([`reader-composer.md → Custody of the turn's text`](./ui/screens/reader-composer/reader-composer.md#custody-of-the-turns-text)).
A run of that chain that fails fails the Send: the turn doesn't start,
the text goes back to an empty composer (else onto the entry), and the
reader shows the failure as the pass's or the close's, by the run that
ended the chain
([`memory/classifier.md → Failure policy`](./memory/classifier.md#failure-policy)).
A pass or a close that commits some other way, Run now or a manual
close, clears its record. Send reads `closeOwed` fresh, so it runs a
close a failed close left owed, and clears a close record when no
close is owed any more, as after a rollback below the threshold. The
record is in memory only: after a restart, those checks find the
interrupted pass and the owed close.

### Chained transition — "no user-edit window"

```ts
async function commitRun(run: RunState, ctx): Promise<void> {
  const pipeline = pipelines.get(run.kind)!
  // Awaited while `run` is still in txState, so the gate stays up through the read.
  const nextKind = await pipeline.chainsTo?.(run, ctx)

  useGenerationStore.setState((s) => {
    const runs = new Map(s.txState.runs)
    runs.delete(run.runId)
    if (nextKind) {
      const next = createRunRecord(nextKind) // its own fresh actionId
      runs.set(next.runId, next)
    }
    return { txState: { runs } }
  })

  // ... persistence updates, event emissions ...
}
```

The setState is synchronous. Between predecessor removal and
successor addition there's no async boundary, no microtask, no
React render. The gate-blocking selector evaluates against the
new `txState` (still has a hard-gate run present) on the next
render. User edit window: zero. `chainsTo` may await before the
swap, and does so while the predecessor is still in `txState`, so
the gate stays closed through its reads too.

The swap only _places_ the successor; the orchestrator then begins it
(its own marker row, fresh `actionId`, active-run pointer, `run_start`)
and drives its phases to its own commit/abort — see
[Run state transitions](#run-state-transitions). `runPipeline` awaits the whole chain
and returns the **origin** run's result; downstream chain outcomes are
observed on the event bus, not the return value.

`startPipeline` splits the two: its `origin` settles with the
starting run's result at that run's commit or abort, its `chain` when
the chain's last run ends, with that run's end: its kind, its result
and, on a completed end alone, `cancelled`, whether its abort had fired
by its end. An aborted or failed end carries none, where it would say
nothing. The end is the origin's own when nothing chained, and null
only when the origin was refused or threw; `chain` never rejects.
`cancelled` lets a reader honour a Cancel that landed after a run's
last phase, which the run commits over and chains nothing behind. A
turn's start awaits only `origin`, so submit and regenerate release the
branch queue at the turn's commit while a chained pass runs on, and a
head reversal reaches the pass to interrupt it rather than queueing
behind it. Send's owed work, the manual close and a close entry's
`Retry` wait on the whole chain instead, since the work they wait on
may end on a successor. They call `startChain`, which resolves once the
chain has ended, with the refusal or with the origin's result beside
the chain's end, and rejects on the origin's throw. A
successor whose marker insert fails is unwound, and the chain ends
there, its end failed with an `orchestrator` error. So is any run whose
drive throws before it ends, which would otherwise hold the gate until
a restart; an origin's `origin` still rejects with the throw.

(Invariant depends on Zustand's setState being synchronous; pin
in tests if a state-library swap ever happens.)

### Reverse-replay

```ts
async function reverseReplayDeltas(
  actionId: string,
  settleOps: (deltaCount: number) => SqlOp[] = () => [],
): Promise<number> {
  const rows = await db.query(
    'SELECT * FROM deltas WHERE action_id = ? ORDER BY log_position DESC',
    [actionId],
  )
  // Closed over the rows its creates delete and the rows naming them (below).
  const deltas = (await selectReversalSet({ branchId: rows[0]?.branch_id, target: rows })).rows
  // Called even at zero deltas: the caller may still have a marker to settle.
  const settle = settleOps(deltas.length)
  if (deltas.length === 0 && settle.length === 0) return 0

  await db.exec('BEGIN')
  try {
    for (const delta of deltas) {
      // A row a delete holds takes the undo in that delete's payload (below).
      applyUndo(delta.target_table, delta.target_id, delta.undo_payload)
    }
    // A kept create is re-owned rather than pruned (below).
    await db.exec('DELETE FROM deltas WHERE id IN (?)', [deltas.map((d) => d.id)])
    for (const op of settle) await db.exec(op.sql, op.params)
    await db.exec('COMMIT')
  } catch (e) {
    await db.exec('ROLLBACK')
    // An integrity refusal (below) already names what it refused.
    if (e instanceof ReversalIntegrityError) throw e
    throw new DeltaReplayError('Reverse-replay failed', {
      cause: e,
      actionId,
      stage: 'transaction',
    })
  }

  // The action layer patches the held branch's store rows after the commit.
  // Startup recovery runs before any branch loads; the first story-open
  // after boot hydrates fresh.
  try {
    patchStores(deltas)
  } catch (e) {
    // The reversal stands; only the store sync failed.
    throw new DeltaReplayError('Post-commit patch sync failed', {
      cause: e,
      actionId,
      stage: 'store-sync',
    })
  }
  return deltas.length
}
```

The primitive is substrate-level. `submitTurn` calls it directly, to
reverse a turn refused at admission since no run was reserved to do
it. The two pipeline callers, runtime `abortRun` (re-wraps the thrown
`DeltaReplayError` as a `PipelineError` so the orchestrator's
pipeline-failure path handles it) and startup `recoverInFlightRuns`
(catches `DeltaReplayError` directly and routes to the recovery-failure
policy above), call `reverseRunGroup` instead: it reverses any other
run's group exactly as this does, and a close's re-run's with its
journal written back or its close undone (below). It reads the group,
the journal and the chapter on the branch it's given: abort passes the
run's, and recovery the marker's, which a marker written before
`branch_id` existed doesn't have, so its reads go by the id alone. They
pass their
`pipeline_runs` marker write as its `settleOps`, which hears whether
anything was reversed or written back, so the marker commits or rolls
back with the reversal and a re-run that stopped before its first own
write still counts as recovered. It returns the delta count, the
journal's outcome (`'restored'`, `'undone'` or none) and, for
`'undone'`, the chapter's number.

A `DeltaReplayError` at stage `store-sync`, which reads as
`committed`, means the reversal and its prune landed and only the
store sync after them failed. `abortRun` still reports the run failed,
but does not leave it to boot recovery, since its marker settled with
the reversal. `submitTurn` logs either
kind and still returns the rejection.

**An undo reverts only its own write.** Every reversal (CTRL-Z,
rollback, regenerate, an aborted or crash-recovered run, a chapter
delete, a close's re-run) undoes only what each of its deltas did,
against the row as it stands, and skips any part a surviving later
write changed: a delta on the same row, logged after it and not in the
set, from any source, the user's included, that created the row or
changed that part. Later means by log position, which a redo restores
rather than reassigns
([`data-model.md → Entry mutability & rollback`](./data-model.md#entry-mutability--rollback)).
A delta that only moved `retrieval_count` makes no other field yield,
since retrieval bumps a count every turn. A delta left with nothing to
restore writes nothing and is still pruned. A rollback or regenerate
sweeps every null-anchored World edit after its target into its set,
so those return to their prior values with the turn. CTRL-Z of a
user's own edit yields like any other: a pass that appended a keyword
after it keeps the keyword.

The part an undo yields on depends on the field:

- A column, or a sub-field of a schema-backed JSON column such as an
  entity's `state`, which the undo payload records field by field
  ([`memory/cadence.md → User edits and classifier writes`](./memory/cadence.md#user-edits-and-classifier-writes)).
- One term of a string list: entity and lore `keywords` and `tags`, a
  chapter's `keywords`, and the `traits`, `drives`, `agenda`,
  `inventory` and `equipped_items` in `state`. A term is its presence
  and its spelling. The undo removes the terms its delta added, puts
  back the terms it removed and restores a spelling it changed;
  keywords and tags match by `normalizeTerm`, the other lists exactly.
  A term put back takes its spelling from the delta's prior list and
  its place there, relative to the terms still present. A list is a
  set: a duplicate is one term.
- `retrieval_count`, a counter. A retrieval bump is relative; the
  close's reset and a merge's summed count are absolute. Undoing a bump
  subtracts it, and undoing an absolute write restores its prior value
  plus the bumps after it that survive. Either is skipped when an
  absolute write survives after it. A count never goes below 0.

A delta's result is the prior value of the next delta on the row that
holds the field, whether the set holds it or not, else the row as it
stands or the copy a later delete holds, as the
[diff cache's walk](./architecture.md#walk-algorithm) reads it; the
reversal runs newest first, so the set's later deltas are already
undone. In the same transaction, the reversal rewrites the prior values
of the surviving later deltas on that row as if the reversed delta had
never been written, walking them in log order. For a column or
sub-field, the first survivor that changed it takes the reversed
delta's prior value. A column group (a place's parent and `unplaced`
mark, the collision flag's three columns, a status with its reason or
entry) takes the prior as one field, so a survivor that recorded only
part of it gets the rest too, and a survivor that logged an object
whole takes the prior for that object. For a term, each survivor that left it alone
gets it reversed in its prior list, and the first that changed it gets
the same and ends the walk. Whether a survivor changed a term is read
from the log as the reversal found it, so one that a newer reversed
delta's rewrite left restating the term still ends the walk. For a count, a reversed bump of n lowers the
prior counts after it by n, and a reversed absolute write shifts them
by its prior value less the value it wrote, each through the next
absolute write. The row itself changes only where no survivor ended
the walk. So the log stays a history the reversed delta was never in:
a later reversal of a survivor restores what preceded the reversed
delta, and the keyword authors a close reads
([`memory/retrieval.md → Keywords schema`](./memory/retrieval.md#keywords-schema))
credit a restored term to the write that added it. A survivor the
rewrite leaves restating its field keeps the key, since a payload's
keys say who wrote a field: a user edit stays the user's. Only a
reversal rewrites a prior value, and it never deletes a survivor; a
redo of it puts the original back.

The field-by-field record can't tell one user write apart: removing a
whole record, as World's Save drops an emptied `stackables`, records
the record's old keys, the same as an edit of those keys, so the undo
would restore a key the user removed with it. Nothing reaches that
today, since the reversals that run after later user edits take only a
pass's or a close's facts, whose `state` writes are whole values or
lists (a character's faction, traits, drives and voice, a faction's
standing and agenda, a place's parent, unplaced mark and condition, an
item's condition), with one exception. A close's stackable
normalization writes a record, so its undo carries that guard, and the
survivor that wrote the record keeps its logged prior, so the record
stays normalized there too. Reach
also keeps the rule from splitting one move across two rows, leaving an
item held and lying somewhere at once. A move writes only the sides it
changes (a take of an item lying nowhere writes no position, and a take
of a dropped item leaves the holder who dropped it alone), so a later
move can yield one side of an undone move and not the other. But only
the per-turn writer and World's Save move items, and every reversal
that takes a move takes each later move of that item with it: a
rollback, a regenerate and CTRL-Z of a turn take everything after it
but the facts of passes and closes, which move no items, and CTRL-Z
reaches a World save only when nothing but passes sits above it.
The rule has two exceptions. A pair added again since a delete goes when
the deleted pair comes back (see the closure below). And a machine `create`
still deletes its row, since an entity or happening exists only
because of the reversed write, and takes every later write to that row
with it, whatever its source (see the closure below), except in a
table that registers
`rowKeepingColumns`: a character relationship whose view a later user
write set keeps its row, with the views the user did not write nulled,
and is deleted only once both are null. A machine update that wrote
only views the reversal nulls goes with the create, reversed and
pruned, as a removed row's later writes do: left in the log, its undo
would write the swept value back. Its `create` is then re-owned
rather than pruned: it becomes the user's, with source `user_edit`, no
entry, and the action of the oldest user write that kept the row. A
later closure that reaches the row so finds its `create`, and CTRL-Z of
that write, the last of them newest-first undo reaches, removes the
row the write alone keeps. An update's reversal that would leave both
views null deletes the row too, since the pair's one-view `CHECK`
forbids it, and an older undo in the same reversal that gives it a view
back re-inserts it. A pair a reversal leaves absent that the closure
did not remove — deleted by an update's undo so, a kept create whose
user view has since been cleared, or a copy a delete holds that the
undo strips or whose delete it prunes (below) — takes its other logged
creates and updates with it, pruned in the same transaction, so no
write left in the log targets a row that is gone. So does a link the
live-link filter leaves out (below), a relationship or not, when no
other delete takes it in. The prune
passes over deletes: the pair's own delete is already pruned as its
holder, and a delete that captured it still holds other rows. CTRL-Z
and redo refuse such a reversal instead (below). Restoring column by
column, and
a schema-backed column sub-field by sub-field, unvalidated, assumes no
other constraint spans a row's columns or a column's sub-fields. The
collision flag's
three columns (flag, partner and reason) are the exception: they are
restored and kept as one field, as are a place's parent and its
unplaced mark, an entity's status and its `retired_reason`, and a
thread's status and its `resolved_at_entry_id`. A pass's thread logs
its `resolved_at_entry_id` beside every status change, so the restore
holds both; a user's thread, which has no refs, logs the status alone.
An undo that restores an absent `unplaced` mark without the parent puts
the place back top-level, since the mark alone changed and an unplaced
place's parent is null.
`happenings_mutual_excl` holds through a close's two machine updates
of a happening. A merge clusters only rows with an
`occurred_at_entry_id` and, of the time pair, sends only that column,
when the kept row's anchor moves; `mark_common_knowledge` writes
`common_knowledge` alone; and a user edit writes both columns.

**A chapter delete reverses close groups under later turns.** It
reverses a chapter's close groups with turns above them, the one
reversal that does
([`memory/chapter-close.md → Deleting a chapter`](./memory/chapter-close.md#deleting-a-chapter)),
so its fields yield to those turns' writes as the rule above has every
reversal's yield. It runs in the reversal bracket, refused while the gate is closed, and
rechecks there that the chapter is still the latest. Removing only the
divider seeds the same reversal with the chapter row's deltas and the
stamps, and leaves the group's other deltas in the log. Both seed from
the chapter's close groups, the `chapter_close` groups that wrote its
row, which a re-run adds to.

**A close's re-run journals its reversal.** It reverses the chapter's
lore work, every delta in those groups except those on `chapters` and
`story_entries`, with a delete's set and plan, pruning as a delete
does. In the same transaction, before the plan's ops run, it writes a
journal: the chapter's id and number, the floor, the before-image of
every row the plan writes, whole or absent, and of every delta row it
prunes or edits (the pruned deltas, a held delete's rewritten payload, a
re-owned create, a survivor's rewritten prior value), and every earlier
journal row the plan drops, whole. The floor is the highest
`log_position` the reversal leaves on the branch, read before the
transaction over the deltas the plan doesn't prune; under the gate the
re-run's own writes start at the floor plus one. The journal is one
`reversal_journals` row keyed by the re-run's `action_id`, and a close
that changed nothing in the world still gets one, empty but for the
chapter and the floor, so an abort can tell "reversed nothing" from
"never reversed". Whenever the re-run's group reverses, by CTRL-Z, an
abort or crash recovery, the same transaction writes the journal back
after the group's own deltas reverse, found by the `actionId` even when
the group logged no delta of its own, as when a re-run stops between
its reversal and its first write: each row and delta row to its
before-image, a delta at its first log position, every embedded row it
writes flagged stale and every row it removes swept from the vector
tables, its store patches after the group's own, and the journal row
goes.

The write-back is exact only while nothing but the re-run's own writes
and their undo touched what the journal covers. So, before any op, it
checks that the journal row is present, that no delta outside the group
sits above the floor, and that the group's deltas fill every position
from the floor plus one to its highest: positions are `MAX + 1` and a
close keeps a stopped task's writes, so a whole group is consecutive.
The planner every sweep shares drops a re-run's journal when the
sweep's set:

- removes any of that re-run's deltas outside `chapters` and
  `story_entries`: a rollback into the chapter, a delete, a later
  re-run's own reversal, or a rollback past the chapter's end whose
  closure reaches a row the re-run wrote;
- removes or rewrites a delta at or below the floor that is neither a
  delta on the chapter's own `chapters` row, whatever its source, nor a
  `chapter_close` stamp on `story_entries`: a rollback or regenerate of
  a turn between the chapter's end and the re-run; or
- removes the group's last remaining delta.

A divider-only removal takes only the chapter row's deltas and the
stamps, a card Save's rename of the row included, so the journal stays
and the write-back then restores the first close's lore without a
divider, unless that removal takes the group's last delta (a re-run that
wrote only its report, whose group is that one delta). When the journal is gone or the check fails, the re-run's
reversal takes the chapter's other close groups with it, as a delete
does, and deletes the journal row: the close is undone altogether, and a
toast says
`Chapter <N>'s earlier close couldn't be restored, so its close was undone.`
(the recovery modal's re-run line after a crash). With no journal and
no chapter row left, a divider-only removal and then a sweep that
dropped the journal, the group reverses alone. Boot recovery takes
orphans newest first, so a re-run's write-back runs before any older
orphan it journaled. A later re-run's journal holds this one's row as a
before-image. CTRL-Z of a re-run isn't redoable, and it clears its
branch's redo stack, since a later edit's snapshot there can hold the
re-run's values
([`memory/chapter-close.md → Re-running a close`](./memory/chapter-close.md#re-running-a-close)).

**Restored rows always stamp the executing branch's `branch_id`.**
Because branch fork copies `deltas.undo_payload` (`op='delete'` target
rows and captured children) and `reversal_journals.journal` (before-image
domain rows and deltas) verbatim without rewriting JSON-embedded
`branch_id` strings
([`data-model.md → Branch model`](./data-model.md#branch-model)),
reverse-replay (`undoDelete`, captured children) and journal write-back
always overwrite `branch_id` with the target/executing branch on every
re-inserted row and delta, and scope every `deltas` `UPDATE` / `DELETE`
by `(branch_id, id)`. Branch fork reuses the same planner
(`buildReverseAndPrunePlan`, given a `PlanTarget` whose `writeBranchId`
is the new branch) to plan on the frozen parent and execute on the new
branch inside one atomic transaction. Every read stays on the parent
and every op the plan emits names the new branch, the stamp and key of
each restored row included; a reversal that names no target reads and
writes its own branch. The fork omits the delta and journal deletes and
the vector sweeps, which its pre-filtered copy and post-rewind vector
copy handle directly.

**Undoing a `create` consults no cascade.**
A domain may register a cascade hook for its child rows, but that hook
is **delete-op-only**: the forward `delete` and the redo of a `delete`
are the only arms that may read it. Reversing a `create` deliberately
does not, because the closure has to gather **deltas**, not rows, so they
are pruned from the log with the parent's. A cascade that deleted the rows
would leave their deltas behind, pointing at nothing, and a later redo
would re-insert children under a parent that is gone. The reversal still
sweeps the row's vectors, which carry no deltas and would be orphaned
otherwise. Child rows reach the set through the closure below, by
reference, never through the cascade hook.

**Every reversal closes over the rows its creates delete, and the rows
naming them.** Every path selects its set through one step that
applies the closure, so no path can skip it: CTRL-Z of a group or a
turn and the sweeps it runs, regenerate, rollback, a
branch fork's reverse-apply, abort, boot recovery, a turn refused at
admission, and a prose edit's sweep. No selection scope guarantees the
set holds every write to a removed row, or every row naming one. An
`actionId` scope holds a run's own writes, but not a user edit to a
row the run created. An `entryId` scope misses child rows even from
the same pass, because a child does not have to share its parent's
anchor: awareness anchors to the turn that narrated the learning,
which can sit either side of the happening's own provenance entry
([`classifier.md → Provenance attribution`](./memory/classifier.md#provenance-attribution)).
CTRL-Z of a group steps over periodic-classifier groups, so a pass's
links to a row the user created sit above the group it undoes. A
window spares a fact anchored to a surviving turn even when the fact
names a row the window removes.

The closure is a fixed point. The removed set starts as the rows whose
`create` the set holds and the newer pairs its deletes take out (below),
and any row naming a removed row joins it —
live in its table, held in a delete's `undo_payload`, or deleted on its
own — until nothing new joins, except a row naming another through a
`state` reference, a place's parent or a character's faction (below). One registry of references serves the
closure; the forward guard `missingRef`, which turns a link write
naming a dead row into a no-op
([`cadence.md → User edits and classifier writes`](./memory/cadence.md#user-edits-and-classifier-writes));
and the live-link filter, which leaves out a restored link whose far end
is gone, be it a deleted link's own row or one a delete captured, and
hands it to the delete that holds that end (below). A row another of the
set's deletes puts back first counts as there, unless the filter left it
out too. A link meets the filter when a close the reversal spares has
since deleted the happening it names, or when a chapter's delete brings
back a happening the close merged away and the user has since deleted a
character in its cast. In that registry an involvement
names its happening and its entity, awareness its
happening and its character, a relationship both its characters, and a
translation its target by `target_kind`. Two references sit inside a
JSON column, which `missingRef` doesn't guard: a place names its parent
through `state.parent_location_id`, and a character its faction through
`state.faction_id`. A row left naming a removed row through one isn't
taken: the reversal clears that field in the same transaction, in its
row or in the copy a delete holds, leaving a place unplaced and a
character with no faction, as
[World's delete](./ui/screens/world/world.md#delete) of the named row
does. The places inside it stay under it, and its facts stay. The
clear isn't a writer's write: it logs no delta, like the views the
reversal nulls on a kept relationship. A link row's ends never change
after its create, but a `state` field can, so the reversal judges that
reference by the value the row holds once the set's own writes to it
are undone: the pre-value of the oldest update in the set that changed
it, which the newest-first walk restores last unless a surviving later
write changed it, else its live value, or the held copy's for a row a delete
holds. A place the user moved under a removed parent so returns to its
old parent, and one the set moved off a removed parent becomes
unplaced, since the reversal puts it back under that parent first. One
a write outside the set moved under a removed parent becomes unplaced
too, and the move stays in the log. A place whose own `create` the set
holds goes anyway. A row the set doesn't remove but that is gone
anyway, deleted by a write outside it, counts as removed too: an undo
or a redo never leaves either field naming a row that doesn't exist,
and writes null instead, as the live-link filter drops a restored link
whose far end is gone, though no delete takes the reference in, so it
doesn't return with the row it named. A prose edit's sweep that undoes a
membership whose earlier faction the user has deleted since so leaves
the character with none. CTRL-Z's redo puts a cleared reference back
with the named row (below). Every `create` and `update`
of a removed row joins the set, whatever its source; a `delete` of it
never does, as the next paragraph covers. A table registering
`rowKeepingColumns` keeps its exemption only when the row's own create
is reversed: a relationship the closure takes because a character it
names is removed goes whatever views the user set, since it would
otherwise name a row that exists nowhere, and so does one taken for its
key (below). A fact taken by reference
goes whatever its survival anchor
([`data-model.md → Survival anchor`](./data-model.md#survival-anchor)).
Left out, a link would name a row that exists nowhere, and a user edit
would stay in the log pointing at a row that is gone, its CTRL-Z
reporting an undo that changed nothing. `selectReversalSet`
(`lib/actions/delta/row-closure.ts`) is the closure.

**A reversal applies to a row a delete holds.** A deleted row lives on
in its delete's `undo_payload`, as the delete's target or a captured
child, until that delete is undone. When the set reverses a write to a
row absent from its table, the planner finds the delete still in the
log that holds it — at most one, since deleting the row again needs
this delete undone first, which prunes it — and applies the undo there.
A holding delete inside the set is reversed first, newest-first, so the
row is back in its table by then. Otherwise a `create`'s undo strips a
captured child from the payload, and prunes the delete when the row is
the delete's own target: its captured children name the target, so the
closure takes them and their deltas. An `update`'s undo patches the
payload copy under the rules a live row follows — yielding to a
surviving later write, field by field inside a schema-backed column and
term by term in a list, and a relationship left with no view is
stripped. A relationship's `create` follows the live arm too: a view a
later user write set keeps the copy, with the views the user did not
write nulled and the create re-owned. Each changed payload is one write
to that delta's `undo_payload` in the reversal's transaction; stores
hold no deleted rows, so no patch follows. A captured fact so follows a
live one: a prose edit's sweep removes it, and undoing the edit leaves
the next pass to re-derive it. A collision merge's copy of a link row
on the canonical is a user create, though, so that sweep leaves it
when it removes the classifier's original from the loser's delete
payload, unless the copy names a row that pass created (a happening
the sweep removes takes its awareness and involvement copies too).
Rollback and regenerate sweep every World edit after their target,
so they take the merge's group with it. CTRL-Z is newest-first, so
the delete can be undone only after the edit is, once the prose the
fact came from is back. The cost is narrow: a pass that runs between
the two undos cannot re-derive a link naming the still-deleted row,
and that link stays lost.

**A link left out goes to the delete that holds its far end.** While
that end is gone the link is absent, not dangling. It moves into the
`undo_payload` of the delete still in the log that holds the end, among
the rows that delete captured, and keeps its logged writes. The undo
that brings the end back then brings the link too, on a branch forked in
between as well. Nothing else of that delete's action is done over: a
[merge](./ui/screens/world/world.md#merge) of two characters re-creates
on the kept one only the links live when it ran, so one that moves into
the merged character's delete returns on that character when the merge
is undone, and the kept one never gets it. Older undos in the same
reversal apply to the copy there, as to any held row. With both ends
gone it goes to the older of the two deletes: newest-first undo then
reaches it with the other end already back, so no CTRL-Z has to move it
on. A reversal that undoes the older one first moves it to the newer. A
translation follows the row it names, a relationship left out by the
same reversal included. A link is lost, its writes pruned with it, only
when an end is in no delete, or when the older delete's payload has no
key for the link's table, as one logged before its cascade took that
table has not.

An undo of an update whose row is absent and that no delete holds
writes nothing, and the delta is pruned with the set. Only the row-blind
retrieval-count bump can log one, since it updates without reading its
row (`bumpAwarenessRetrieval`); every other update reads its row first.

**A restored pair takes out the one added since.** Restoring a deleted
row gives its unique key back: a relationship's two characters, an
awareness row's character and happening, an involvement's happening and
entity, or a translation's target, field and language. A row created
after the delete can hold the same key.
Rewording an entry below the head turn dates its prose past the delete,
so a pass that reads it may add the pair again
([`cadence.md → User edits and classifier writes`](./memory/cadence.md#user-edits-and-classifier-writes)),
anchored on an entry the reversal spares. The table's unique index lets
only one of them stand (involvements have no index, but Plot refuses to
save a happening that involves an entity twice), so the newer row and
its later writes join the set, whatever its anchor, whether it is live
or a later delete holds it.
Yielding to it, as an undo yields to any other later write, would drop
the row the undo names. Refusing would leave CTRL-Z stuck at that delete
for good, along with every rollback, regenerate and fork past it that
spares the fact's entry.

The newer row goes only to make room for a restored one. An earlier
holder of the key stays in the delete that holds it, and a pair whose
delete the set doesn't hold stays as it is. So does one newer than a
pair the set both creates and deletes, as a rollback past both does:
that pair is absent before the reversal and after it, so the walk leaves
its deltas out and only prunes them. A view the user set on the newer
pair doesn't keep it: a rollback, a regenerate and a fork reverse that
edit with the delete, and CTRL-Z has undone it before it reaches the
delete. The pass's newer fact is lost with its row. CTRL-Z's redo puts
it back, but after the others nothing re-derives it, since the watermark
stays past its entry. A table declares its key as `naturalKey`, in
columns no update writes. `branch_era_flips` declares none: nothing
writes it yet, and its key can move on an update, which the closure,
finding the newer row by its create, would miss.

**Four states are refused as integrity errors, writing nothing.** A
delete the planner would prune that shares its action group with a
delta still in the log whose undo, as this reversal leaves it, would
write the removed id back: an entity delete's `state` and tail-scene
updates do, so a later CTRL-Z of the group would restore a dead id. A
chapter-close consolidation's upserts name the surviving happening, so
its deletes prune. A row a delete holds among the rows a CTRL-Z's redo
would restore, or a row a delete holds whose parent or faction the
reversal clears and redo would restore (below): it would need a newer
non-classifier delete still in the log, which CTRL-Z picks first. The
same refusal meets a link a CTRL-Z would move into another delete, since
redo would put it back in its own and leave it in both. A row
the closure reaches by reference with no `create` in the log, which
only a writer outside the log could make: the wizard, a seed or an
import. And a pair a CTRL-Z leaves absent, or a link it filters out that
no delete takes in, whose other writes the prune above would take: redo
restores only its snapshot, so an update whose undo deleted the pair redoes onto no row
yet re-logs, its next CTRL-Z reporting an undo that changed nothing.
Only `write-back`
is reachable today, and only at boot recovery of a pass or a close
whose abort's own reversal failed (not a re-run, whose branch is held
until the restart, [Recovery-failure policy](#recovery-failure-policy)):
the run's gate lifts then, so the
user can delete a row it created, in an entity delete whose tail-scene
update names it, before recovery reverses the create. Each
boot refuses it again, a failure a restart can't heal
([Recovery-failure policy](#recovery-failure-policy)). Otherwise an
entity's create is never reversed while a delete holds it, given the
gate, newest-first
undo, every window holding a delete with the create it follows, and
sweeps sparing entity creates. A writer outside the log names only
rows it made itself, which lack a `create` too, and a place the user
moves under a logged one, or a character given a logged faction, is
cleared, never taken; the closure starts
from rows whose `create` the set holds; and a `create` a user write
keeps stays in the log, re-owned. Only periodic-classifier
groups sit above the group CTRL-Z undoes, every delta-logged write
clears its branch's redo stack, and no machine writer nulls a relationship view
or deletes a pair or a character, so neither reversal leaves a pair
absent that the closure did not take. A CTRL-Z filters a link only when
a write above its group deleted the link's far end, and the periodic
classifier deletes no row. Refusing keeps a broken assumption loud.

**The set labels each delta for redo:** part of the action being undone,
reached by the closure from it, or a sweep's row and what the closure
reaches only from one. CTRL-Z's redo snapshot covers the first two, so
redo restores the links the closure removed with the group; a sweep's
rows stay out, since the clamped watermark re-derives them. A delta
reached both ways counts as the closure's. The snapshot also takes,
before the undo, the parent of each place and the faction of each
character the reversal clears when the named row's `create` is among
the first two, and redo puts that field alone back with the named row,
over the row's `state` as the undo left it, logging nothing, as the
clear did; for a place that is its placement from before the undo, a
parent, top-level or unplaced, with the parent and the `unplaced` mark
put back as one field. A row the snapshot restores whole gets
the field back with its row. A row whose reference only a sweep's row
removes would stay cleared; that is a guard, since no sweep holds an
entity create today. The snapshot also takes the payload of each
surviving delta whose prior value the reversal rewrites on a row the
snapshot restores, and redo writes each back; a survivor on a sweep's
row keeps its rewrite, as that row keeps the undo. Redo replays the
snapshot's deletes before its other writes, so a pair it puts back finds
its key free. Every delta-logged write clears its branch's redo
stack, so redo always meets the state its undo left.

Abort is conceptually identical to user CTRL-Z — same
`undo_payload` primitive, same reverse-replay path, and the replayed
delta rows are pruned in the same transaction, a kept create re-owned
instead, as CTRL-Z prunes them
([`data-model.md → Entry mutability & rollback`](./data-model.md#entry-mutability--rollback)).

### Streaming partial-entry on abort

Pre-completion abort: no `op=create` delta exists for the entry
yet. Orphan placeholder dropped via `abortStreamingEntry(entryId)`
(side-channel, no delta). Any classifier-piggyback deltas that
already fired during the stream reverse-replay normally.

### Wizard exemption

Wizard creation isn't a pipeline run; its commit is a single
SQLite txn outside the orchestrator. This lifecycle doesn't apply.

---

## Error, cancel, and retry

### Two retry tiers, both at phase level

A wrapping helper around an LLM call handles both:

1. **Provider-side retry** — network, 5xx, timeout. SDK call
   rejected before a response landed.
2. **Parse / data-shape retry** — call returned, but the response
   isn't usable. Strict parse failed, jsonrepair failed.

Both re-call the LLM with the same prompt up to a budget. Each
failed attempt yields a `recoverable_error` event. Retries are
transparent — the phase eventually returns success or fatal; no
user surfacing in between.

The `timeout` a call's settings set, a profile's or a story
override's, is strictly a **per-attempt** bound on every LLM request —
each attempt of `generateStructured` or `generateToolStep`, and a
`streamText` reply as a whole — enforced by the app's own `boundedSignal`
rather than the SDK's `timeout` option, which builds
`AbortSignal.timeout` and React Native's `AbortSignal` has no `timeout`.
When `timeout` is unset, `streamText` has no limit (the user watches
prose stream live and has Stop), while every non-streaming agent call
(`generateStructured` and `generateToolStep`) defaults to **300 s
(5 minutes) per attempt** (`ATTEMPT_TIMEOUT_DEFAULT_MS = 300_000`),
overridden longer or shorter when `timeout` is set. No outer call-level
timer wraps `callWithRetry`: the finite attempt budgets
(`maxProviderAttempts = 2`, `maxParseAttempts = 2` on structured calls;
`maxProviderAttempts = 2` per run on tool steps) bound total call
duration by construction, so an expired attempt throws
`ProviderTimeoutError` carrying `<target>: timeout after <ms>ms` in
`detail`, yields a `recoverable_error` on attempt 1, and retries with a
fresh attempt window before failing terminally on attempt 2. User cancel
or interrupt aborts the outer signal, which `callWithRetry` checks before
classifying errors so cancellation is never misread as a timeout. An
expired stream closes the way a cancel does, so the narrative phase fails
it as a provider timeout instead of committing the reply so far. Its
detail names the bound, and the stream error the SDK reported before the
stall when there was one: a provider can send an error part and then go
quiet.

```ts
type CallRetryError =
  | ({
      tier: 'provider'
      reason: 'auth' | 'network' | 'timeout' | 'unknown'
      detail: string // the error's cause chain, known secrets redacted, or a timeout's `<target>: timeout after <ms>ms`
    } & (
      | { possibleCapabilityMismatch?: undefined; fromOverride?: undefined }
      | {
          possibleCapabilityMismatch: CapabilityHint // see Fatal error categories
          fromOverride: boolean // the call ran on the story's override (Fatal error categories)
        }
    ))
  | { tier: 'parse'; detail: string; attempt: number }
  | ({ tier: 'context-window' } & ContextWindowFailure)
  | ({ tier: 'reply-cut-off' } & ReplyCutOffFailure)

// Read after each provider failure: a hint names only a capability the request used.
type CarriedCapabilities = Readonly<Record<CapabilityHint['capability'], boolean>>

type CapabilityHint = // matched: the keyword that matched, for the copy
  | { capability: 'structuredOutput'; matched: 'response_format' | 'json_schema' }
  | { capability: 'reasoning'; matched: 'budget_tokens' | 'thinking' | 'reasoning' | 'effort' }
  | { capability: 'toolCalling'; matched: 'tool_choice' | 'tool choice' | 'tools' | 'tool use' }

type ContextWindowFailure = {
  detectedBy: 'check' | 'provider' // the pre-send check, or a recognized provider rejection
  estimate: number // countTokens over the request as sent
  providerId: string
  modelId: string
  detail?: string // the provider's message, known secrets redacted; provider-detected only
} & (
  | { window: number; windowSource: 'configured' | 'detected' }
  | { window: null; windowSource: 'unknown' } // unknown: only a provider rejection can report it
)

type ReplyCutOffFailure = {
  // see Cut-off replies; the last two are stops of their own, not a limit reached
  cause: 'max-output' | 'window' | 'unknown' | 'interrupted' | 'content-filter'
  outputTokens: number | null // as the provider reported; null when it reported none
  // 0 can mean unreported (OpenAI-compatible reports a missing count as 0); described as absent
  reasoningTokens: number | null // the part of outputTokens spent thinking, when reported
  maxOutput: number | null // the profile's or the override's, or a tool step's or structured call's default as sent; null when none (see the cause)
  window: number | null // the model's known window; null when unknown
  providerId: string
  modelId: string
  fromOverride: boolean // the call's settings came from the story's override, not a profile (see Cut-off replies)
}

type CallWithRetryResult<T> =
  | { status: 'ok'; result: T; recoverable: readonly CallRetryError[] }
  | { status: 'failed'; error: CallRetryError; recoverable: readonly CallRetryError[] }
  | { status: 'aborted'; recoverable: readonly CallRetryError[] }

async function callWithRetry<T, R = string>(
  callFn: (signal: AbortSignal) => Promise<R>, // a structured call's reply: text, finishReason, usage
  parseFn: (raw: R) => T, // a ReplyCutOffError fails the call at once (Cut-off replies)
  opts: {
    maxProviderAttempts: number
    maxParseAttempts: number
    signal: AbortSignal
    carried?: () => CarriedCapabilities // what the failed request carried; omitted, no hint
  },
): Promise<CallWithRetryResult<T>>
```

The discriminated outcome carries the accumulated `recoverable` list on
every arm — including `failed` and `aborted` — so the phase yields a
`recoverable_error` event per retried attempt regardless of how the call
ultimately resolves. The helper emits its own `CallRetryError`
vocabulary rather than `PipelineError`: provider-error classification
lives in the provider abstraction layer (one floor below the pipeline
framework), and keeping that layer's error type independent of
`PipelineError` avoids a dependency back up into the framework — the
phase maps `CallRetryError → PipelineError` when it surfaces the events.

Non-retryable errors short-circuit: auth failures (401 / 403) skip
retry. Same for 4xx client errors, and for a `context-window` failure
on any error status: the same prompt overflows the same window again
([`architecture.md → Model context window`](./architecture.md#model-context-window)).
A request the SDK refuses to build (an `InvalidPromptError` and its
kin, raised before anything is sent) fails at once as an `unknown`
provider failure too. A fetch that failed in transport reaches the
helper unwrapped when it carries no cause, as Chromium's does: it
reads as `network`, retried.
A `reply-cut-off` failure isn't retried either: the same prompt and
limit cut the reply again ([Cut-off replies](#cut-off-replies)). A
close's tool step is the exception: `generateToolStep` runs a step cut
off, or stopped by a filter, once more, as a second `callWithRetry`
whose attempts each get the full per-attempt bound, and `callWithRetry`
itself still fails a cut at once.

### Cut-off replies

Every call through `lib/ai` reads the SDK's `finishReason`. Each
provider type's adapter reports a reply the server stopped at its
output limit or at the model's window as `'length'`: Anthropic's
`max_tokens` and `model_context_window_exceeded`, a Chat Completions
server's `length` (OpenAI-compatible, NanoGPT, NVIDIA NIM, OpenRouter),
the Responses API's `max_output_tokens` (OpenAI) and Google's
`MAX_TOKENS`. Any other value, or none, is treated as finished, but for
the two ways a narrative reply can end early and a filter stop on a
close's tool step, below.

**A structured reply cut off is refused, not repaired.** On `'length'`
the reply is accepted only if it parses strictly, with no repair: a
complete document that happened to end at the limit, unless it came
through Anthropic's JSON tool (below). Otherwise the call
fails with `reply-cut-off`, not retried. `jsonrepair` closes a truncated
document instead of rejecting it, turning a reply cut inside an id
into a valid but wrong value and one cut at a list into a shorter list,
and the pass's tolerant schema accepts both; so the repair keeps its
job only on replies the model finished. Each structured caller surfaces
the failure on its usual path: a pass fails, so the Send fails and the
watermark stays
([`memory/classifier.md → Failure policy`](./memory/classifier.md#failure-policy));
the fallback classifier fails and the turn commits with the failure in
its state report; suggestion refresh and wizard-assist show their own
errors, naming the limit as the reader does; a close's metadata call
fails the close
([`memory/chapter-close.md → Failure modes and atomic rollback`](./memory/chapter-close.md#failure-modes-and-atomic-rollback)),
while its boundary call's cut-off reply is unusable, and the chapter
ends on the latest candidate, which loses nothing
([`memory/chapter-close.md → Phase 1`](./memory/chapter-close.md#phase-1--boundary-selection)).

**Anthropic's JSON tool gets no strict parse.** Where Anthropic answers
a `force-on` call through its `json` tool (a model the adapter's table
doesn't mark native, an id that isn't a Claude id, or a schema the
native format won't take), the adapter returns the tool's input
re-serialised as the reply text, which always parses. So on that path
a `'length'` stop fails `reply-cut-off` without the strict parse. The
call tells the path from the body its adapter built, a `json` tool and no
`output_config.format`, and refuses an Anthropic `force-on` reply
stopped at `'length'` whose sent body it can't read the same way,
logging the missing body: a wrong refusal costs one call, while a
missed one commits a cut document as complete.

**A close's tool step reads the same `'length'`, and a filter with it.**
A cut-off reply is never a finished task, whatever it holds, so its
calls are dropped, never run. The step is retried once, and the task
stops there if it's cut off again, keeping what landed
([`memory/chapter-close.md → When a task stops`](./memory/chapter-close.md#when-a-task-stops)).
A `'content-filter'` stop takes the same path, calls or not, with
`cause: 'content-filter'` on its failure: a filter may not trip twice,
and one that does stops the task as a cut-off rather than failing the
close.

**A narrative reply cut off in its prose commits with a mark.** When
no trailing block had begun, so the cut falls in the story text, the
entry records `metadata.cutOff`
([`data-model.md → Entry metadata shape`](./data-model.md#entry-metadata-shape))
and its card says so
([`entry-card.md → Cut-off notice`](./ui/patterns/entry-card.md#cut-off-notice)).
A cut inside the trailing block leaves the prose whole and takes no
`cutOff`, only the narrative report's `stateReport.blockCutOff`; the block is read like any block the stream cut off, failing
`state` for the fallback when the cut may have lost a create, a drop or
the scene's place, and parsing clean when it fell between tags of a
block that held neither
([`memory/piggyback.md → Parse strategy and failure recovery`](./memory/piggyback.md#parse-strategy-and-failure-recovery)).
A reply with no prose fails the turn: with `reply-cut-off` when cut off,
and with `phase-logic` (subsystem `empty-reply`) when the model stopped
normally with no text at all. A reply that is only a trailing block
keeps its raw text, as before.

**A narrative reply that ended early takes the same path.** Two stops
aren't a limit but still leave a reply short. `'content-filter'`, which
Anthropic's `refusal` maps to, is a filter stopping it. `'interrupted'`,
or `'other'` with no raw reason, is a stream that closed with no finish
signal: the Anthropic adapter reports a body that just ends that way as
`'interrupted'`, and the app reads the OpenAI-compatible adapter's error
for a stream that ends with no `finish_reason`, `[DONE]` or not, as
`'interrupted'` too, so a cut stream can't be told from a server that
never sends one. Each commits
with a mark of its own cause, `content-filter` or `interrupted`,
under the same rules: a fragment of an opener is
removed, and a closed trailing block means the prose ended, so it
marks nothing. Marking rather than failing is what makes that
ambiguity safe: a false `interrupted` costs a notice on a reply with
no block, where a failure would stop every turn on such a server. A
raw reason the SDK doesn't know, such as `eos`, is the server's own
finish word and stays finished, and a blank reply fails as `empty-reply`
whichever way it stopped.

**A structured reply a filter stopped gets no repair either**, for the
same reason a cut-off one doesn't: `jsonrepair` would close it into a
shorter list that a pass saves as whole. It's accepted only if it parses
strictly. Otherwise it fails as a parse failure, not `reply-cut-off`,
and is retried, since a filter may not trip twice, with a detail naming
the filter. `'other'` with no raw reason stays finished on a structured
call: there's no stream to end early, and a body that omits its
`finish_reason` still arrives whole.

**The cause** comes from what the call knows: `max-output` when the
call sent a max output and the output tokens reached it, or the
provider reported none. The figure it reads differs by path. A tool
step reads back the `max_tokens` its request carried, where the
adapter's body shows it (on an Anthropic model that takes a thinking
budget, with a level other than `none` set, it adds the budget), else
what it asked for, the profile's or the override's, or its own default;
only the log reads it. A structured or narrative call keeps the
`maxOutput` its settings set, the profile's or the override's, since
its copy names that figure, so on such a model a cut at the window
can read as `max-output`. A structured call with a default of
its own, the close's boundary call sending 16,384 when its settings set
none, reports that default; a boundary cut-off has no copy, since it
always ends the chapter on the latest candidate, so only the log reads
it. Then `window`
when the model's window
is known and the prompt plus the output tokens reach it, reading the
prompt from the provider's input count and from the estimate only when
it reported none, since o200k can miss a server's own count by a
quarter either way; `unknown` otherwise, on hosted servers usually
their own default `max_tokens`, which a max output on the profile or the override overrides. Output tokens include reasoning
on every provider type (Google's adapter adds its thought tokens to the
reply's), so a model that spends its allowance thinking reads
as `max-output`, with `reasoningTokens` saying how much went there.
An `unknown` cut-off on a call that sent a max output stopped short of
it: most likely at a full window the call couldn't see as full, its
figure unknown or above the server's real window, or, on a server that
reports no input count, the prompt larger than the estimate; or at a
provider's own ceiling below it
(`@ai-sdk/anthropic` lowers `max_tokens` to a known model's maximum).
The failure carries the limit in `maxOutput` and the entry's mark keeps
it, so each surface says the server stopped short of that limit instead
of telling the user to set one.

**Whose setting it was.** A call's settings come from the agent's
profile or from the story's override for that slot
([`architecture.md → Settings`](./architecture.md#settings-strict-types-defaults-at-load)).
The failure carries `fromOverride`, and the narrative mark keeps it, so
every surface that names an agent's setting says whose it was: a
cut-off's limit ("the narrative profile's 4,096-token max output", or
"the 4,096-token max output of this story's narrative override"), a
capability hint's reasoning or structured-output setting. The fix action
doesn't read it. Every `Fix profile`, whatever its failure, follows
where the slot's settings live when the surface renders: it reads
`Fix story override` and opens Story Settings → Models at that slot's row
when the story overrides the slot now, and stays `Fix profile`
otherwise. The slot is the agent the failure named, which a system entry
keeps as `systemFailure.target`
([`data-model.md → Entry metadata shape`](./data-model.md#entry-metadata-shape)).
So a notice from before an override was added routes to the
override, which is where its limit lives now.

Every cut-off, committed or failed, logs a warning with the cause and
the numbers. A plain-text call other than the narrative, such as a
future translation call, reads `finishReason` itself and decides what
a cut reply means for it.

### Phase-level recovery is the v1 transparency goal

The framework's job is to handle parse failures **transparently** —
phase retries, eventually succeeds via LLM sampling variation,
pipeline continues. User never sees the hiccup. Pipeline doesn't
restart from scratch.

V1 retry strategy is "same call, retry N times." Enough for most
parse failures.

### Whole-pipeline retry — user-initiated only

Phase-level retry handles transient and parse hiccups
transparently. By the time a phase returns fatal, something more
fundamental is wrong; re-running the full pipeline burns
resources to likely fail again. UI offers a retry affordance
after `run_complete` with `outcome: 'failed'`; the framework
doesn't auto-retry.

### Streaming resilience — thin v1

Phase-level retry doesn't help mid-stream failures: partial content
has already been side-channelled into the store; can't re-call
cleanly. V1: mid-stream provider error → fatal phase return →
reverse-replay → orphan placeholder cleanup → user re-prompts. A
stream that closes with no error and no finish signal isn't one of
these: it commits with a mark
([Cut-off replies](#cut-off-replies)).

### Chapter-close partial failure

Phase-level retry means most mid-chapter-close hiccups never
escalate to fatal. Only when retries exhaust does chapter-close
abort whole, and a task that stops early, or a write refused, doesn't
count
([`memory/chapter-close.md → Failure modes`](./memory/chapter-close.md#failure-modes-and-atomic-rollback)).
One `actionId` per pipeline run = atomic CTRL-Z; the
contract holds. If a future pipeline ever needs partial-commit
semantics, it requires a different design (multiple actionIds per
pipeline, orchestrator commits each phase's actionId as it
completes).

### User cancel = abort (no error path)

User cancel is not an error. Orchestrator triggers
`run.abortController.abort()`; phases see `signal.aborted`, return
aborted; reverse-replay runs; `run_complete` emits with
`outcome: 'aborted'`. UI distinguishes cancel from failure by
reading outcome.

A phase may finish past its last check and return completed, so the
orchestrator checks the signal before each later phase too: a cancel
between phases aborts the run. One that lands inside the last phase,
past that phase's own checks, finds no later phase to stop: the run
commits its turn and chains nothing, which a head reversal can still
undo.

### Fatal error categories

```ts
type PipelineError =
  | ({
      kind: 'provider'
      reason: 'auth' | 'network' | 'timeout' | 'unknown'
      detail: string
    } & (
      | { possibleCapabilityMismatch?: undefined; fromOverride?: undefined; target?: undefined }
      | {
          possibleCapabilityMismatch: CapabilityHint // from CallRetryError, or the narrative's stream error
          fromOverride: boolean // the call's settings came from the story's override, so its copy names the override's setting
          target?: ResolveTarget // the slot the failing call resolved, so the hint's fix follows it; the narrative's carries none
        }
    ))
  | {
      kind: 'phase-logic'
      detail: string // malformed output, contract violation
      phaseName?: string // call-site populated
      subsystem?: 'empty-reply' | 'suggestions-unusable' // a failure the reader gives copy of its own
    }
  | ({
      kind: 'action-layer'
      detail: string // schema/constraint failure on persisted write; the SQLite message
    } & (
      | {
          tableName: string // the table SQLite's message names, which may be 'deltas'
          targetId?: string // the row, only when exactly one prepared row is on that table
          constraintViolated: string // the kind, then what SQLite names: 'UNIQUE t.a, t.b' | 'NOT NULL t.a'
        }
      | { constraintViolated: string } // no table named: "UNIQUE index 'name'" | 'CHECK name' | 'FOREIGN KEY'
      | { tableName?: string } // a refusal, which may name its table, or a message that didn't parse
    ))
  | { kind: 'orchestrator'; detail: string } // abort-path wrap (catches DeltaReplayError, etc.)
  | ({
      kind: 'config-resolver' // logged as "<failure> for <target> in phase <phaseName>[; model <modelId>]"
      target: ResolveTarget
      phaseName: string
    } & (
      | { failure: ResolveFailureKind } // resolver could not produce a usable model config
      // pre-flight found the model flagged off for a capability its phase requires (Config
      // pre-flight validation); the resolved model rides along so the copy names it
      | { failure: 'tool-calling-off'; modelId: string }
    ))
  | {
      kind: 'embedder'
      reason: EmbedderErrorKind // 'init' | 'call'
      detail: string
      staleCount: number | null // rows the blocking sync was embedding; null when unknown
    }
  | ({ kind: 'context-window'; target: ResolveTarget } & ContextWindowFailure)
  | ({ kind: 'reply-cut-off'; target: ResolveTarget } & ReplyCutOffFailure)
```

**`embedder`** covers the blocking pre-retrieval sync stage and the
query embed beside it, per
[`model-management.md → Embed failure is blocking`](./memory/model-management.md).
Distinct from `provider`, whose retry story is the LLM's: this one
offers **Switch embedder**, so only a genuine embedder fault may
carry it. A failure inside the retrieval pass that says nothing about
the stored vectors — a locked database, a vec0/IPC fault, a ranker
bug — still escapes as `orchestrator` instead (generic message with no
misleading fix action), after `retrievalPhase` writes a best-effort
`'unexpected'` probe capture when probe mode is active
([`probe.md → When a capture is written`](./memory/probe.md#when-a-capture-is-written)).

**`context-window`** is a prompt larger than the model's window,
caught by the pre-send check or recognized in the provider's
rejection, per
[`architecture.md → Model context window`](./architecture.md#model-context-window).
Distinct from `provider` because its remedy is the user's: a larger
window figure, a shorter prompt or a larger model, which a retry can't
supply. `providerId` and `modelId` are persisted as
`systemFailure.modelRef`
([`data-model.md → Entry metadata shape`](./data-model.md#entry-metadata-shape))
so `Set window` routes across restarts on turn, pass, and close failure
entries to the model's row in App Settings
([`app-settings.md → Context window`](./ui/screens/app-settings/app-settings.md#context-window)).

**`reply-cut-off`** is a reply the server stopped at its limit that the
caller couldn't use: a structured reply, or a narrative reply with no
prose ([Cut-off replies](#cut-off-replies)). Its remedy is the reply's
limit, so its surfaces route to the model's window (`Set window`, via
persisted `systemFailure.modelRef` or `cutOff.modelRef`) for
`window`, and to the profile (`Fix profile`) for `max-output` and
`unknown`, where a max output overrides the server's default.
An `unknown` cut short of a max output the call sent keeps
`Fix profile` too. Each `Fix profile` reads `Fix story override` when the
story overrides the slot
([Cut-off replies → Whose setting it was](#cut-off-replies)). The failure never carries `interrupted` or
`content-filter`, so no remedy routes them: a narrative reply marks
those, a structured reply's filter fails its parse, and a tool step's
ends the task as `stopped`.

Categories drive how UI surfaces them — toast for transient,
banner / dialog for persistent.

**`provider.possibleCapabilityMismatch`** (best-effort hint, A5).
`classifyProviderError` matches a 4xx body against words naming the
three capabilities a request can carry: `thinking`, `reasoning`,
`effort` and `budget_tokens` for **reasoning** (`effort` being where
Anthropic's adaptive models carry the level), `response_format` and `json_schema`
for **structured output**, `tool_choice`, `tool choice`, `tools` and
`tool use` for **tool calling**, the spaced pair being vLLM's 400 and
OpenRouter's 404 wording for a server or model that takes no tools.
Only the words of a capability the request
as sent carried are matched, the call's `customJson` keys included: a
key at any depth whose name, lowercased with `_`, `-` and spaces
removed, contains one of a capability's words normalised the same way
marks that capability carried (`reasoning_effort`, `enable_thinking`,
`thinkingConfig`, `response_format` and `responseJsonSchema` each
count), less the keys the merge drops
([`patterns/model-settings.md → Fields`](./ui/patterns/model-settings.md#fields)).
Reasoning is carried when a reasoning level was set on the call, on any
provider type, a stored `none` included, since `none` is sent. An unset
level sends no field, and neither does any level on a model whose
`reasoning` capability resolves `false`, so neither carries it. One
known overstatement: OpenAI's adapter drops the level for an id it
doesn't take as a reasoning model, so a rejection there that names
reasoning gets a hint for a field that didn't go out.
Structured output is carried when the JSON response format went out: a
structured call under `force-on`, since under `auto` the schema rides
the prompt. Tool calling is carried when a non-empty tool list went
out, which only a close's tool step sends. The call's own model id is
cut from the body before the words are matched, case ignored, wherever
it stands whole (Google's `models/` prefix and JSON's escapes read
through), so a word inside the model's name names no capability: a
narrative that carries reasoning gets no hint from a body such as
`model 'Qwen3-30B-A3B-Thinking-2507' not found`. Matching runs after
overflow recognition, so a body recognized as an overflow carries no
hint. A 401 or a 429 carries none either: a status that names its own
cause isn't a capability rejection, whatever its body says. A 403
stays, being what a capability gate sends. A hit sets the field on the `provider` `CallRetryError` to the
capability and the matched word, with `fromOverride` beside it saying
whether the call ran on the story's override, and the phase copies both
onto `PipelineError.provider` as it maps the error; otherwise both are
omitted.
The narrative's stream error never passes through `callWithRetry`, so
the narrative phase asks its call for the hint (`capabilityHintOf` on
the `streamText` result, the same rule over the same request) and sets
the field itself, with the call's own `fromOverride` beside it.
Best-effort only — provider error messages are not standardised;
the field is a hint for the UI, never an assertion that a user
override was wrong. The copy names the setting and hedges: "The
provider rejected the request. Its message mentions `thinking`. That
can mean this model doesn't support reasoning: check the profile's reasoning setting and
the model's 🧠 badge. The provider may also have rejected the request
for another reason." Its action is `Fix profile`, since the profile
holds the per-call setting and App Settings · Providers the model's
badge
([`app-settings.md → Override semantic — trust-the-user`](./ui/screens/app-settings/app-settings.md#override-semantic--trust-the-user)).
Under a story's override the hint carries `fromOverride`, and the copy
reads "check this story's override's reasoning setting";
the action follows the rule in
[Cut-off replies → Whose setting it was](#cut-off-replies).

**Structured-context fields on `phase-logic` and `action-layer`**
(O4). All optional so existing call sites keep compiling.
`phaseName` and `subsystem` are call-site populated when the failing
code knows them; the orchestrator returns a phase's failure as it is,
and `pipeline.phase_failed` logs the phase either way, with `subsystem`
when the failure carries one, so a bare `phase-logic` loses nothing a
reader needs. An attempt number stays in
`lib/ai`, where the retry runs, and reaches the pipeline as one
`recoverable_error` per retried attempt.

**A failed write's fields.** `tableName`, `targetId` and
`constraintViolated` describe a write the database refused. The action
layer's transaction catches the throw and rethrows a typed error that
holds the cause and its prepared writes: each action's target row and
the rows its delete cascades to, each a table and a row id. The
orchestrator's catch hands it to the action port's
`describeWriteError`, which answers for that typed error alone, so a
handler's throw or a throw after the commit is never described as a
failed write.

- **Table and constraint come from SQLite's message**, never from the
  action: one delta is several statements (the `deltas` log row, then
  the target row, then any cascade), so the action's table would blame
  the wrong one when the log insert fails. UNIQUE and NOT NULL name
  `table.column`, or a UNIQUE on an expression index names the index and
  no table; CHECK names its constraint and no table; a foreign-key
  failure names nothing. A message the mapper can't parse leaves all
  three fields out, and `detail` keeps the message.
- **The row** is set only when exactly one prepared row is on the
  parsed table, counting rows, not writes: a group that writes one row
  twice, on different columns, still names it. The `deltas` log row
  isn't a prepared write: it logs the action rather than being one of
  its targets.
- **Where they show.** The two log entries take the fields only from an
  `action-layer` error whose `constraintViolated` is set: every failure
  the mapper parses sets it, and no refusal does. They ride
  `pipeline.phase_exception`, and `pipeline.run_aborted` when the
  failure it reports is such an error; when the rollback throws,
  `run_aborted` reports the rollback's own error and carries none. No
  screen gives them a place of their own: the
  [Logs tab](./ui/screens/diagnostics/diagnostics.md#tab-4--logs) shows
  them as any entry's fields. An `action-layer` error a producer returns
  as a refusal, rather than from a database throw, puts none on either
  entry, though two such refusals carry a `tableName` of their own.

---

## Concurrency model

### Pipeline fields

`gateBehavior` controls user-edit gating:

- `'hard-gate'` — all user-source writes blocked while I'm running.
  Every v1 kind declares it.
- `'no-gate'` — user-source writes proceed beside my deltas. No v1 kind
  declares it: every v1 writer assumes the others aren't running, so a
  `no-gate` kind would need its own design for writes landing beside
  its own, as [`memory/cadence.md → Concurrency`](./memory/cadence.md#concurrency)
  explains.
- `'scoped-gate'` — deferred (would gate only user writes
  overlapping my `writeSet`; ships when `writeSet` does).

`interruptible` — a head reversal (regenerate, swipe, an edit of the
head turn, CTRL-Z of the turn, rollback) or Cancel ends me, and I run
before the branch's next turn instead, except as a close's re-run,
below
([Prose reversals and the interrupt](#prose-reversals-and-the-interrupt)).
Its value names the `txState.deferred` slot that records me: the
periodic classifier declares `'pass'`, chapter-close `'close'`. A
close's re-run runs as `'rerun'`, which no slot records: the close it
replaces stands, so nothing moves to the next turn. A reversal that
would reach the re-run's chapter waits for it instead of ending it.

`concurrencyPolicy`:

- `blockedBy` — incoming run's perspective: "these running kinds
  block me from starting." Orchestrator consults on start.
- `yieldsTo` — running run's perspective: "if any of these kinds
  tries to start, I abort." Only suggestion refresh declares it, as a
  backstop.

### V1 declarations

Concrete pipeline definitions (declaration + phase functions +
prompt-context builders) live in `lib/pipeline/definitions/`, not in
`lib/actions/` — a definition is declarative pipeline content that
writes exclusively through emitted events, while an action is an
imperative store+SQLite write function. The action layer keeps only
the triggers (e.g. `submitTurn` writes the user_action row, then
starts the run).

```ts
const perTurnPipeline: Pipeline = {
  kind: 'per-turn',
  gateBehavior: 'hard-gate',
  anchorMode: 'produced-entry',
  concurrencyPolicy: {
    blockedBy: ['per-turn', 'periodic-classifier', 'chapter-close', 'chapter-summary-regen'],
  },
  // chainsTo: a pass or a close; see chainsTo on predecessor
}

const periodicClassifierPipeline: Pipeline = {
  kind: 'periodic-classifier',
  gateBehavior: 'hard-gate',
  interruptible: 'pass',
  concurrencyPolicy: {
    blockedBy: [
      'per-turn',
      'periodic-classifier',
      'chapter-close',
      'chapter-summary-regen',
      'translation-retry',
    ],
  },
  // started by a chain, by Send as its owed pass, by Run now, by a pass-failure entry's Retry,
  // or as the first run of a manual close or of a close entry's Retry
}

const chapterClosePipeline: Pipeline = {
  kind: 'chapter-close',
  gateBehavior: 'hard-gate',
  interruptible: 'close',
  concurrencyPolicy: {
    blockedBy: [
      'per-turn',
      'periodic-classifier',
      'chapter-close',
      'chapter-summary-regen',
      'translation-retry',
    ],
  },
  // chained start bypasses (orchestrator-internal); no chainsTo: a further close waits for a turn
}

const chapterSummaryRegenPipeline: Pipeline = {
  kind: 'chapter-summary-regen',
  affordance: 'pill-and-banner',
  gateBehavior: 'hard-gate',
  concurrencyPolicy: {
    blockedBy: [
      'per-turn',
      'periodic-classifier',
      'chapter-close',
      'chapter-summary-regen',
      'suggestion-refresh',
      'translation-retry',
    ],
  },
  // user-triggered metadata refresh on any closed chapter; non-interruptible,
  // defers nothing on Cancel, no chainsTo; see memory/chapter-close.md → Regenerating a chapter summary
}

const suggestionRefreshPipeline: Pipeline = {
  kind: 'suggestion-refresh',
  gateBehavior: 'hard-gate', // chips are delta-logged state built from a context snapshot
  concurrencyPolicy: {
    blockedBy: ['per-turn', 'chapter-summary-regen', 'suggestion-refresh'],
    yieldsTo: ['per-turn'],
  },
  // The gate is what keeps a reversal from racing the write: undo, redo,
  // edit and rollback all reject on `isUserEditBlocked` for the run's
  // duration, and a head reversal interrupts a pass or a close only once
  // no refresh is running. The post-call re-read of the target can only
  // prove the row survived — not that an undone edit or a redo appending
  // past it left the context the chips describe intact. Escapable rather
  // than blocking: the strip swaps its ⟳ for a ✕ for exactly as long as
  // the gate is held.
  // It runs beside a pass or a close: it writes only the head entry's
  // chips, which neither reads or writes, and they never move the tail.
  // per-turn and self-block are framework backstops; the UI also gates the
  // re-roll affordance during a turn or while one is already loading.
}

const translationRetryPipeline: Pipeline = {
  kind: 'translation-retry',
  gateBehavior: 'hard-gate',
  concurrencyPolicy: {
    blockedBy: [
      'per-turn',
      'periodic-classifier',
      'chapter-close',
      'chapter-summary-regen',
      'translation-retry',
    ],
  },
  // reuses display-translation phase against an explicit work-list
  // populated from the outstanding-miss selector at run-start; see
  // architecture.md → Graceful degradation contract. Waits for a close,
  // whose happening merges delete rows a retry might translate.
}
```

### Resolution table

| Running               | Wants to start          | Resolution                                                                                                                                             |
| --------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| (idle)                | per-turn                | starts; deferred memory work runs first ([chainsTo on predecessor](#chainsto-on-predecessor))                                                          |
| per-turn (committing) | periodic-classifier     | chained path bypasses concurrencyPolicy → starts                                                                                                       |
| per-turn (committing) | chapter-close (chained) | chained path bypasses concurrencyPolicy → starts                                                                                                       |
| per-turn              | periodic-classifier     | Run now: classifier's blockedBy includes per-turn → blocked                                                                                            |
| per-turn              | chapter-close (manual)  | chapter-close's blockedBy includes per-turn → blocked                                                                                                  |
| periodic-classifier   | per-turn                | the gate disables Send; per-turn's blockedBy includes the classifier as a backstop                                                                     |
| periodic-classifier   | periodic-classifier     | blockedBy includes self → blocked; a chained pass starts after the first commits                                                                       |
| periodic-classifier   | chapter-close (chained) | the pass's `chainsTo` starts it after the pass commits                                                                                                 |
| chapter-close         | periodic-classifier     | classifier's blockedBy includes chapter-close → blocked                                                                                                |
| chapter-close         | per-turn                | gate blocks user trigger; defense in depth blocks regardless                                                                                           |
| periodic-classifier   | suggestion-refresh      | refresh's blockedBy lacks the classifier → starts; both run, refresh writing only the head entry's chips                                               |
| chapter-close         | suggestion-refresh      | refresh's blockedBy lacks chapter-close → starts; both run                                                                                             |
| suggestion-refresh    | periodic-classifier     | Run now: classifier's blockedBy lacks refresh → starts; both run                                                                                       |
| any running kind      | chapter-summary-regen   | regen's blockedBy includes every kind → blocked (and the UI disables `Regenerate summary` while any hard-gate run is in flight)                        |
| chapter-summary-regen | any other kind          | every other kind's blockedBy includes chapter-summary-regen → blocked (hard-gate disables triggers; head reversals wait until it ends or is cancelled) |
| per-turn              | translation-retry       | retry's blockedBy includes per-turn → blocked                                                                                                          |
| periodic-classifier   | translation-retry       | retry's blockedBy includes the classifier → blocked                                                                                                    |
| chapter-close         | translation-retry       | retry's blockedBy includes chapter-close → blocked                                                                                                     |
| translation-retry     | per-turn                | per-turn user-trigger gated by retry's hard-gate; user can't submit                                                                                    |
| translation-retry     | periodic-classifier     | classifier's blockedBy includes translation-retry → blocked; a chain can't fire, since no turn runs during a retry                                     |
| translation-retry     | chapter-close (manual)  | chapter-close user-trigger gated by retry's hard-gate                                                                                                  |
| translation-retry     | translation-retry       | blockedBy includes self → blocked                                                                                                                      |
| per-turn              | suggestion-refresh      | refresh's blockedBy includes per-turn → blocked (the strip also locks its ⟳ for the turn's duration)                                                   |
| suggestion-refresh    | suggestion-refresh      | blockedBy includes self → blocked; the strip's ⟳ is swapped for ✕ while loading, so a second re-roll isn't offered                                     |
| suggestion-refresh    | per-turn                | refresh's hard-gate disables Send and the failure card's Retry, so the UI cannot get here; a non-UI caller hits yieldsTo → refresh aborts, turn starts |

`blockedBy` prevents NEW starts; it does NOT kill running pipelines.
The architectural premise
([`memory/cadence.md → Concurrency`](./memory/cadence.md#concurrency))
is that the writers of story state run one at a time: the gated kinds
block one another, a chain starts its successor only once the
predecessor has committed, and the one overlap is suggestion refresh
beside a pass or a close, which writes only the head entry's chips.

### `runPipeline` entry algorithm

```ts
function checkConcurrencyContract(
  kind: string,
  currentRuns: ReadonlyMap<string, RunState>,
  reversalInProgress: boolean,
): StartDecision {
  const pipeline = pipelines.get(kind)!
  const blockedBy = pipeline.concurrencyPolicy.blockedBy ?? []

  // A prose reversal brackets its sweep with reversalInProgress; no
  // pass or close may start inside that window.
  if (pipeline.interruptible && reversalInProgress) {
    return { kind: 'blocked', by: 'reversal' }
  }

  for (const run of currentRuns.values()) {
    if (blockedBy.includes(run.kind)) {
      return { kind: 'blocked', by: run.kind }
    }
  }

  const yieldTargets: string[] = []
  for (const run of currentRuns.values()) {
    const yieldsTo = pipelines.get(run.kind)!.concurrencyPolicy.yieldsTo ?? []
    if (yieldsTo.includes(kind)) yieldTargets.push(run.runId)
  }

  return yieldTargets.length > 0
    ? { kind: 'start-after-yields', targets: yieldTargets }
    : { kind: 'start' }
}
```

Before the contract, a start on a branch in `heldBranches` is refused as
`rerun-held`, reserving nothing, whatever its kind: the branch waits for
the restart's boot recovery
([Recovery-failure policy](#recovery-failure-policy)).

### Prose reversals and the interrupt

Reversing prose — regenerate, entry-delete rollback, swipe-switch, an
edit of the head turn, and CTRL-Z of a turn (see
[`data-model.md → Entry mutability & rollback`](./data-model.md#entry-mutability--rollback))
— must not leave a pass or a close deriving rows from prose that is
about to vanish. A reversal is a synchronous, destructive log
operation, not a pipeline run, so it does not flow through
`checkConcurrencyContract`; instead it brackets its positional sweep
with two cheap mechanisms.

**The interrupt.** A reversal is refused while the gate is closed,
with one exception: when the only runs holding it are `interruptible`
ones on its branch, a pass or a close, it ends them first, unless the
run is a close's re-run and the reversal would remove its chapter's end
entry, which it refuses as held
(`interruptMemoryRuns`). While a suggestion
refresh runs beside one, the reversal is refused, its controls disabled,
until the refresh ends or its ✕ cancels it, as when the refresh runs
alone. The pill's Cancel, and
leaving the story through its confirm, interrupt a pass or a close the
same way, with no reversal after.

The interrupt is **`interruptMemoryRuns(branchId)`**: it aborts every
`interruptible` run on the branch and awaits each one's terminal (no-op
when none is running), cancelling the doomed LLM call so the user is
not made to wait it out. Its sibling is the framework primitive
**`awaitRunTerminal(kind, branchId, disposition)`** — find the
in-flight run of `kind` on the branch, optionally abort it, and await
its terminal (no-op when none is running). Both wait on the same
`terminal` deferred each `RunState` carries, which the orchestrator
resolves at commit/abort, so the waiter need not have started the run.
Dispositions:

- `'cancel'` — fire `signal.abort()` first, then await terminal. What
  cancelling a run of one known kind uses, such as a suggestion
  refresh's ✕.
- `'finish'` — await the natural commit. No v1 caller.

An interrupted run takes the standard abort path: a pass or a close
cancelled before its writes has committed nothing, and one cancelled
during them reverse-replays its own group. A close's re-run cancelled
after its reversal also writes its journal back, with or without
writes of its own. Under the gate nothing else
wrote meanwhile, so that reversal never meets a user write. When the
re-run's reversal fails without committing, its branch is held
([Recovery-failure policy](#recovery-failure-policy)), and the reversal
that interrupted it finds the hold and refuses, writing nothing. The
run's abort then records it in `txState.deferred` for its branch
([Multi-run txState](#multi-run-txstate)), so the next Send runs it
before the turn ([chainsTo on predecessor](#chainsto-on-predecessor)),
and a toast says the memory update, or the chapter close, moved to
the next turn. A close's re-run records nothing, since the close it
replaces stands, and a reversal that would remove the re-run's chapter
end entry, reaching the chapter, is held until the re-run ends, as the
interrupt's exception above says. CTRL-Z is refused while a re-run
runs:
its target is the close or an edit, never a turn
([`memory/chapter-close.md → Re-running a close`](./memory/chapter-close.md#re-running-a-close)).
An interrupted pass restores its pre-run status and
leaves the watermark where it was. The status is restored by
the pipeline's `onInterrupt` hook, which the orchestrator runs after
the abort's reversal has committed and before the run releases the
gate; a reversal that cannot commit skips it and leaves the pass
`running` for boot recovery
([Recovery-failure policy](#recovery-failure-policy)).

**`reversalInProgress`** (a `txState` flag) brackets the
interrupt→sweep window: a reversal sets it before the interrupt and
clears it after the sweep commits. While set, `checkConcurrencyContract`
blocks an `interruptible` start (otherwise a pass could slip in between
the interrupt and the sweep, read pre-sweep prose, and commit doomed
rows after), `isUserEditBlocked` returns true (a concurrent edit can't
insert a delta into the sweep's DB-await windows), and
`applyDeltaAction` — the [action layer](./code-conventions.md#action-layer)'s
delta choke point — rejects any dispatch whose `source` classifies as
user-originated. The synchronous-`setState` invariant (see
[Invariants](#invariants)) closes the check-vs-register race the same
way it does for chained transitions.

`applyDeltaAction` reads the flag once it holds the row lock, so a
user write can pass it just before the flag rises and commit after.
The bracket therefore also settles every dispatched user write
(`settleUserWrites`) after the interrupt and before the sweep reads the
log. A Save that races CTRL-Z either lands first, and CTRL-Z undoes it,
or is refused. Without the settle, the undo would choose its target
from a log the Save is still writing to, and restore over it once the
Save frees its lock.

The bracket then takes the [branch write lock](#branch-write-lock)
exclusive around the sweep, so the sweep cannot commit between a
rollback preview's closure reads, which hold it shared. The interrupt
and the settle have already emptied the branch of other writers, so
the hold waits on a preview at most.

**`yieldsTo` doesn't model the interrupt.** Modelling reversal as a
`'reversal'` pipeline kind with the memory kinds declaring
`yieldsTo: ['reversal']` was considered and rejected: a reversal writes
no forward deltas under its own `actionId` (it deletes other groups'
deltas), so it would opt out of the framework's reverse-replay-on-abort
invariant and hand crash recovery a zero-delta orphan to reason about.
The `interruptible` flag and the `reversalInProgress` gate are a few
lines in the entry algorithm — cheaper than a pipeline that disables
what makes it a pipeline.

**Committed-delta over-reversal is handled separately.** The interrupt
cancels an _in-flight_ pass or close; a pass's _already-committed_
facts about surviving turns are spared by the survival-anchor
predicate in
[`data-model.md → Entry mutability & rollback → Survival anchor`](./data-model.md#survival-anchor),
not here. The two are orthogonal — the interrupt for running work, the
anchor for committed positions.

### Branch write lock

Every `applyDeltaAction` and `applyDeltaActionGroupWithOutcomes` (which
`applyDeltaActionGroup` wraps) takes a per-branch
write lock in shared mode, inside the entry metadata lock and before
its row keys. Three reversals take it exclusive: a prose reversal
around its sweep, once the interrupt has ended any pass or close; an
`interruptible` run's abort around its own reverse-replay, which the
orchestrator holds under the run's `actionId` through the action port
(`holdBranchWriteExclusive` / `releaseBranchWriteExclusive`); and a
close's re-run's `reversal` phase around its journaled reversal, held
the same way, which checks the run's abort signal once the hold is
granted, so a Cancel that landed while it queued costs no reversal. A
fork takes its parent's lock exclusive too, from before its first plan
read until its batch commits
([`data-model.md → Branch model`](./data-model.md#branch-model)). Boot
recovery runs before any branch loads. The rollback preview writes
nothing but takes the lock shared around its set selection and the
counts it reads from that set, so no reversal can land between those
reads; the chapter delete and re-run previews hold it the same way. The
rollback preview leaves a running pass's or close's own rows out of
every count, since confirming interrupts that run and its abort
reverses them before the sweep; the set keeps them, so a run that
commits as the interrupt lands changes the counts. A pass's burst
takes no hold across its writes, so a preview may see part of one; the
confirm-time count check (`counts-changed`) keeps the confirm exact. A
write arriving meanwhile waits, a few milliseconds behind a reversal
and through a fork's plan and batch; nothing is disabled or refused.

The writers of story state otherwise never meet: every kind holds the
gate, chains start a successor only after the predecessor commits, and
a pass runs after the turn whose places it matches against
([`memory/cadence.md → Concurrency`](./memory/cadence.md#concurrency)).

### Chained start bypasses concurrencyPolicy

A `chainsTo` returning a kind (per-turn's pass or close, a pass's next
pass or close) triggers a chained transition (in `commitRun`) that
directly creates the next `RunState` without going through
`runPipeline`'s entry check. `blockedBy` reflects external start
requests (UI, Run now, Send's owed pass or close, a manual close's
first run, a close entry's `Retry`); chains aren't external.

### Cadence chain

No scheduler runs beside the framework. The cadence is checked at each
turn's commit by per-turn's `chainsTo`
([chainsTo on predecessor](#chainsto-on-predecessor)), which reads the
branch's `classifier_status` and counts its unprocessed entries in
SQL while the turn still holds the gate, so nothing moves either
during the read and no in-memory copy has to be kept in step.
`[Run classifier now]` calls
`runPipeline('periodic-classifier')`; deferred and owed work starts from
Send. A rejected start waits for the next turn — no retry queue, no
timers
([`memory/classifier.md → Failure policy`](./memory/classifier.md#failure-policy)).

---

## Invariants

Load-bearing properties the framework relies on. Document changes
to any of these alongside whatever causes the relaxation.

- **Single run per kind.** At most one run of any given pipeline
  kind at any time. `blockedBy` declarations enforce this for v1.
  Relax only if a future kind genuinely needs concurrent same-kind
  runs (would require explicit `runId` threading through phases,
  breaking the zero-param signature).
- **`actionId` is minted unique.** Generated per `beginRun`; no run
  reuses one. Deltas, `pipeline_runs` rows, reverse-replay, and user
  CTRL-Z grouping all key off it. A fork or a story duplicate copies a
  branch's deltas with their `action_id`
  ([`data-model.md → Branch model`](./data-model.md#branch-model)), so a
  past action's id can name a group on several branches, and a lookup
  of a past action scopes by branch, as `reversal_journals`'
  `(branch_id, action_id)` key does. A live or orphaned run's deltas
  and journal sit on its own branch only: neither copy runs while a run
  is registered, and both refuse a copy that would carry an unfinished
  run's writes. Reverse-replay of a run — an abort, a failed turn's own
  rollback, boot recovery — still reads on the run's branch, which its
  marker records, since a re-run's chapter id repeats on every copy; a
  marker written before `branch_id` existed reads by the id alone.
- **Chained transitions are synchronous.** Relies on Zustand's
  setState being synchronous; if the state library swaps and the
  property breaks, the no-user-edit-window guarantee breaks too.
  `chainsTo` may await before the swap, only while the predecessor
  still holds the gate.
- **Phase functions are zero-parameter.** Forced by the
  single-run-per-kind invariant — phases identify "their" run via
  the kind-keyed `generationContext` getter.
- **Writers of story state run one at a time.** Per-turn, the
  periodic classifier and chapter-close hold the gate and never
  overlap, so a field may have several writers and the later write
  wins ([`data-model.md → Authorship contract`](./data-model.md#authorship-contract)).
  Suggestion refresh may run beside a pass or a close, writing only
  the head entry's chips. A new kind that writes story state must hold
  the gate, or show its writes disjoint from every gated writer's.
- **One `actionId` per pipeline run.** Including chapter-close's
  phases 1–4; phase 0's passes are runs of their own, and a chained
  run never inherits its predecessor's. Atomic CTRL-Z is the
  contract.
- **Side-channel actions are pipeline-internal.** No `source`
  field; not exported as part of the public store action surface.
  Only the orchestrator calls them.

---

## Open / deferred

- **`scoped-gate` + structural `writeSet`.** V1 kinds declare
  `hard-gate` only, and `no-gate` has no v1 user; the third value
  lands when the first pipeline benefits from per-field gating rather
  than global. The `writeSet` declaration ships with it.
- **Smarter mid-pipeline data error recovery.** V1 retry strategy
  is "same call, retry N times." Future direction: re-prompt with
  the failed response embedded, adjust call parameters per retry,
  per-call-type strategies. `callWithRetry` becomes pluggable.
- **Streaming-aware retry / partial-content persistence.**
  Mid-stream provider failures lose partial content in v1. Future:
  resume from chunk N, or let the user accept partial content.
- **Final-delta-to-commit window tightening.** The v1 crash-recovery
  marker scheme has a small data-loss window between the final
  action's SQLite commit and the `pipeline_runs` finish marker
  UPDATE. Tighten by coupling them in one txn when measurement
  shows it bites. A periodic classifier pass makes the loss
  permanent rather than a redo: its watermark lands with its success
  status before the marker, so boot reverses the pass's facts while
  `processedThrough` stays past them, and no later pass rereads that
  window. Coupling the watermark into the marker's transaction closes
  it for the pass.
- **Pack-defined pipeline kinds (post-v1).** Pack model assumes
  templates / macros only. `PipelineAction` kind set is closed
  (TypeScript union); pack-defined deltas would need a different
  shape.

See [`followups.md`](./followups.md) for v1-active items and
[`parked.md`](./parked.md) for post-v1.
