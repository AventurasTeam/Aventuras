import type { DescribedWriteError, GroupOutcome, PipelineAction } from '@/lib/actions/types'
import type {
  CapabilityHint,
  ContextWindowFailure,
  ProviderReason,
  ReplyCutOffFailure,
  ResolveFailureKind,
  ResolveTarget,
} from '@/lib/ai'
import type { DbCtx, PromptSections, StorySettings } from '@/lib/db'
import type { Logger } from '@/lib/diagnostics'
import type { EmbedderErrorKind } from '@/lib/embedder'
import type {
  AppSettingsSnapshot,
  CloseProgress,
  DeferredWorkKind,
  MetadataProgress,
  RunSlot,
  RunState,
} from '@/lib/stores'

/** The resolver's failures, and pre-flight's refusal of a model flagged off for tool calling. */
export type ConfigFailureKind = ResolveFailureKind | 'tool-calling-off'

/** A resolver failure, or pre-flight's refusal of a flagged-off model, which names that model. */
export type ConfigResolverError = {
  kind: 'config-resolver'
  target: ResolveTarget
  phaseName: string
} & ({ failure: ResolveFailureKind } | { failure: 'tool-calling-off'; modelId: string })

/** The phase-logic failures a reader gives copy of their own. */
export type PhaseLogicSubsystem = 'empty-reply' | 'suggestions-unusable'

export type PipelineError =
  | ({ kind: 'provider'; reason: ProviderReason; detail: string } & (
      | { possibleCapabilityMismatch?: undefined; fromOverride?: undefined; target?: undefined }
      | {
          // Best-effort hint: a 4xx body naming a capability the request carried
          // (generation-pipeline.md → Fatal error categories).
          possibleCapabilityMismatch: CapabilityHint
          // The call ran on the story's override, so the copy names its setting.
          fromOverride: boolean
          /** The slot the failing call resolved, so the hint's fix follows it; the narrative's has none. */
          target?: ResolveTarget
        }
    ))
  | { kind: 'phase-logic'; detail: string; phaseName?: string; subsystem?: PhaseLogicSubsystem }
  | ({ kind: 'action-layer'; detail: string } & (
      | DescribedWriteError
      // A refusal, which may name the table it was about.
      | { tableName?: string; targetId?: never; constraintViolated?: never }
    ))
  | { kind: 'orchestrator'; detail: string }
  | ConfigResolverError
  // The blocking pre-retrieval sync stage and the query embed beside it
  // (model-management.md → Embed failure is blocking). Distinct from 'provider',
  // whose retry story is the LLM's. `staleCount` is null when there is no
  // magnitude to report — see RetrievalFailure in lib/retrieval.
  | { kind: 'embedder'; reason: EmbedderErrorKind; detail: string; staleCount: number | null }
  // architecture.md → Model context window: a prompt over the model's window, refused or rejected.
  // `promptSections`: a turn's narrative call only, the refused prompt by section.
  | ({
      kind: 'context-window'
      target: ResolveTarget
      promptSections?: PromptSections
    } & ContextWindowFailure)
  // generation-pipeline.md → Fatal error categories: a cut reply the caller couldn't use.
  | ({ kind: 'reply-cut-off'; target: ResolveTarget } & ReplyCutOffFailure)

export type PhaseResult =
  | { status: 'completed' }
  | { status: 'aborted' }
  | { status: 'failed'; error: PipelineError }

export type PhaseFailure = Extract<PhaseResult, { status: 'failed' }>

// The phases that build a generationContext prompt. Their own names, not their
// pipeline's: a failure detail that says 'per-turn' cannot say which of the
// kind's two builders tripped.
export type GenerationPhaseName =
  | 'narrative'
  | 'piggyback-fallback-classifier'
  | 'suggestion-emission'

export type PhaseEmittedEvent =
  | { type: 'stream_chunk'; targetEntryId: string; text: string; channel: 'text' | 'reasoning' }
  | { type: 'delta_emitted'; action: PipelineAction; entryId?: string | null }
  // C11: writes that land together in one transaction; the yield evaluates to its GroupOutcome.
  | { type: 'delta_group_emitted'; actions: readonly PipelineAction[]; entryId: string }
  | { type: 'recoverable_error'; error: PipelineError }
  // C6: an agent task of a close starting.
  | ({ type: 'close_task_start' } & CloseProgress)
  // A summary regeneration's call over parts starting: a part's, or the merge.
  | ({ type: 'metadata_progress' } & MetadataProgress)

export type PipelineEvent =
  | { type: 'run_start'; runId: string; kind: string; actionId: string }
  | {
      type: 'run_complete'
      runId: string
      kind: string
      actionId: string
      /** Send's work before the turn (RunState.beforeTurn), chained successors included. */
      beforeTurn: boolean
      outcome: 'completed' | 'aborted' | 'failed'
      /** A close's re-run, whose slot is `rerun`; absent on every other run. */
      rerun?: true
      error?: PipelineError
    }
  | { type: 'phase_start'; runId: string; name: string }
  | { type: 'phase_complete'; runId: string; name: string; result: PhaseResult }
  // `work` is the slot newly recorded; `kind` is the run's, for diagnostics.
  | { type: 'run_deferred'; runId: string; kind: string; branchId: string; work: DeferredWorkKind }
  | PhaseEmittedEvent

// Caller-supplied run parameters, keyed by kind. Only kinds that REQUIRE inputs
// appear here; any other kind (including the ad-hoc ones test harnesses
// register) keeps `inputs?: unknown`. Declared at the framework level rather
// than in each definition so `runPipeline` can correlate its two arguments: the
// call site is the one place an external module can get this wrong, and past it
// wrong inputs fail only at runtime, as a 'phase-logic' error.
export type PipelineInputMap = {
  'suggestion-refresh': { refreshGuidance: string }
  'chapter-summary-regen': { chapterId: string }
}

export type PhaseContext = {
  actionId: string
  abortSignal: AbortSignal
  intermediates: Record<string, unknown>
  // The run's caller-supplied parameters, distinct from `intermediates`
  // (phase-to-phase scratch) per generation-pipeline.md → Run-scoped state. Still
  // `unknown` on the phase side: the registry stores every kind's phases under one
  // type, so narrowing here needs a generic Pipeline. The phase re-validates.
  inputs?: unknown
  // Run-bound logger so a phase's logs are turn-attributed without a global.
  log: Logger
  // The run's db handle, so a phase can resolve tail positions (MAX(position)+1)
  // against committed rows rather than a possibly-gappy in-memory store.
  db: DbCtx['db']
  // vec0 embeds write outside the delta log (generation-pipeline.md → Writes) on
  // the run's handle, not the module global, so a test's db and writes can't diverge.
  runInTransaction: DbCtx['runInTransaction']
  // Run identity: the stores are global, so a phase checks the open story and branch are its own.
  storyId: string | null
  branchId: string
  // The app settings pre-flight validated (generation-pipeline.md → A run's settings).
  runSettings: RunSettings
}

/** What a phase's `yield` evaluates to: a `delta_group_emitted`'s outcome, else undefined. */
export type PhaseFn = (
  ctx: PhaseContext,
) => AsyncGenerator<PhaseEmittedEvent, PhaseResult, GroupOutcome | undefined>

export type PreflightSnapshot = {
  appSettings: AppSettingsSnapshot
  storySettings?: StorySettings
}

export type RunSettings = { readonly appSettings: Omit<AppSettingsSnapshot, 'diagnostics'> }

export type ResolverInput = {
  target: ResolveTarget
  when?: (snapshot: PreflightSnapshot) => boolean
  /** A capability the resolved model must not be flagged off for; unknown passes. */
  requires?: 'toolCalling'
}

export type PhaseNode =
  | { name: string; run: PhaseFn; resolves?: readonly ResolverInput[] }
  | {
      name: string
      parallel: readonly { name: string; run: PhaseFn; resolves?: readonly ResolverInput[] }[]
    }

/** A pipeline kind a concurrency policy can name; translation-retry has no pipeline yet. */
export type BlockingKind =
  | 'per-turn'
  | 'periodic-classifier'
  | 'chapter-close'
  | 'chapter-summary-regen'
  | 'suggestion-refresh'
  | 'translation-retry'

/** Every kind with a pipeline, for the tables that must name each (RunState.kind is a string). */
export type PipelineKind = Exclude<BlockingKind, 'translation-retry'>

export type ConcurrencyPolicy = {
  blockedBy?: readonly BlockingKind[]
  yieldsTo?: readonly string[]
}

/** What pre-flight raises: a resolver failure, or an `orchestrator` error when it throws. */
export type PreflightError = Extract<PipelineError, { kind: 'config-resolver' | 'orchestrator' }>

/**
 * Reacts to the pipeline's own pre-flight failure. Pre-flight halts before phase
 * 0, so a pipeline that keeps failure bookkeeping in a phase would never record
 * one. The orchestrator calls this while the run is still registered, which is
 * what puts the write under the same concurrency gate as the phases' writes — a
 * caller inspecting the returned result is already outside it.
 */
export type PreflightFailureHook = (
  ctx: Pick<PhaseContext, 'db' | 'branchId'>,
  error: PreflightError,
) => Promise<void>

/**
 * Fires when a phase throws (action-layer rejection or orchestrator error), never on a
 * returned `{ status: 'failed' }`, which persists its own failure. Runs from `abortRun`
 * after rollback while the run is still registered; skipped if rollback can't commit.
 * In a parallel group `Promise.all` rejects on the first throw while siblings keep running,
 * so a later sibling's own `{ status: 'failed' }` isn't synchronized with this hook.
 */
export type PhaseExceptionHook = (
  ctx: Pick<PhaseContext, 'db' | 'branchId' | 'actionId'>,
  error: Extract<PipelineError, { kind: 'action-layer' | 'orchestrator' }>,
) => Promise<void>

/**
 * Runs after a user-cancel abort's reversal committed, while the run still holds the gate; skipped
 * when the reversal can't commit, so recovery owns the writes left on disk.
 */
export type InterruptHook = (
  ctx: Pick<PhaseContext, 'db' | 'branchId' | 'actionId'> & {
    intermediates: Readonly<Record<string, unknown>>
  },
) => Promise<void>

export type Pipeline = {
  kind: string
  phases: readonly PhaseNode[]
  affordance: 'invisible' | 'pill-only' | 'pill-and-banner'
  gateBehavior: 'hard-gate' | 'no-gate'
  /**
   * The entry the run's capture groups under: the branch's head narrative entry at run start, or
   * the entry the run creates (observability.md → Anchor attribution). Absent reads as 'head-entry'.
   */
  anchorMode?: 'head-entry' | 'produced-entry'
  /** A head reversal or Cancel ends me and defers me, in this slot, to the branch's next Send. */
  interruptible?: DeferredWorkKind
  /**
   * Read at each reserve, a chained successor's included: the slot the run takes in place of
   * `interruptible`, or null to take that one.
   */
  runSlot?: (branchId: string) => RunSlot | null
  concurrencyPolicy: ConcurrencyPolicy
  /** Awaited at commit while the run still holds the gate; the swap after it stays synchronous. */
  chainsTo?: (run: RunState, ctx: DbCtx) => string | null | Promise<string | null>
  onPreflightFailure?: PreflightFailureHook
  onPhaseException?: PhaseExceptionHook
  onInterrupt?: InterruptHook
}

type TxRun = { runId: string; actionId: string }

/** A run's end: a failed run always says why, and a completed or cancelled one never does. */
export type TxResult =
  | (TxRun & { outcome: 'completed'; error?: never })
  | (TxRun & { outcome: 'aborted'; error?: never; closeUndone?: true })
  | (TxRun & { outcome: 'failed'; error: PipelineError } & (
        | { closeUndone?: true; unreversed?: never }
        /** Its abort's reversal didn't commit: boot recovery owns the writes it left. */
        | { unreversed: true; closeUndone?: never }
      ))

/** The kind that blocked a start, or the refusal a gate or a caller's own check returned. */
export type BlockedBy =
  | BlockingKind
  | 'reversal'
  | 'rerun-held'
  | 'classifier-held'
  | 'chapter-close-rerun'
  | 'branch-not-open'
  | 'embedder-swap'
  | 'invalid-end'
  | 'story-busy'
  | 'lead-missing'

// A start blocked by the concurrency contract produces no run (no runId/actionId).
export type RejectedStart = { outcome: 'rejected'; blockedBy: BlockedBy }

/** A start its own pre-flight refused before any run reserved: like a rejection, no run exists. */
export type PreflightFailedStart = { outcome: 'preflight-failed'; error: ConfigResolverError }
