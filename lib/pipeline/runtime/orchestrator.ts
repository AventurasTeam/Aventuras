import { eq } from 'drizzle-orm'

import type { DescribedWriteError, GroupOutcome, MutationResult } from '@/lib/actions/types'
import { pipelineRuns, type DbCtx } from '@/lib/db'
import {
  isDiagnosticsEnabled,
  logger,
  makeLogger,
  turnCaptureSink,
  type LogKind,
} from '@/lib/diagnostics'
import { generateId } from '@/lib/ids'
import { generationStore, isBranchHeld, RERUN_HELD, type RunState } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { getPipeline, getPipelineSafe } from '../authoring/registry'
import { pipelineErrorDetail } from '../call-error'
import type {
  PhaseContext,
  PhaseEmittedEvent,
  PhaseFn,
  PhaseNode,
  PhaseResult,
  Pipeline,
  PipelineError,
  PipelineInputMap,
  PreflightError,
  PreflightSnapshot,
  RejectedStart,
  TxResult,
} from '../types'
import {
  applyDeltaAction,
  applyDeltaActionGroupWithOutcomes,
  describeReplayError,
  describeWriteError,
  holdBranchWriteExclusive,
  releaseBranchWriteExclusive,
  reverseRunGroup,
  settleUserWrites,
} from './action-port'
import { checkConcurrencyContract } from './concurrency'
import { pipelineEventBus } from './event-bus'
import { readHeadEntryId } from './head-entry'
import { outcomeReasonOf } from './outcome-reason'
import { runPreflight, runPreflightSnapshot } from './preflight'

class ActionLayerError extends Error {
  readonly detail: string
  readonly write: DescribedWriteError | undefined
  constructor(thrown: unknown) {
    const detail = messageOf(thrown)
    super(detail)
    this.name = 'ActionLayerError'
    this.detail = detail
    this.write = describeWriteError(thrown)
  }
}

// Built from the reason alone: no typed write error, so it describes no write.
class ActionRejectedError extends ActionLayerError {
  constructor(reason: string) {
    super(reason)
    this.name = 'ActionRejectedError'
  }
}

// A refusal can name a table of its own; only a write the database refused sets constraintViolated.
function writeFieldsOf(error: PipelineError): {
  tableName?: string
  targetId?: string
  constraintViolated?: string
} {
  if (error.kind !== 'action-layer' || error.constraintViolated === undefined) return {}
  const { tableName, targetId, constraintViolated } = error
  return {
    ...(tableName === undefined ? {} : { tableName }),
    ...(targetId === undefined ? {} : { targetId }),
    constraintViolated,
  }
}

export type RunCtx = {
  storyId: string | null
  branchId: string
  actionId?: string
  // Kind-specific run parameters the starting action hands to the phases
  // (generation-pipeline.md → Run-scoped state: inputs, not intermediates).
  inputs?: unknown
  /** Send's owed work, its chain included: shown as "before your turn", cancelled with the Send. */
  beforeTurn?: boolean
  /** Called once the run is in txState, before any await; not for a chain's successor. */
  onReserved?: () => void
} & DbCtx

// RunCtx with `inputs` narrowed to whatever the kind declares in
// PipelineInputMap, and required when it declares one. A kind absent from the
// map is unconstrained, so ad-hoc test kinds still type-check.
export type RunCtxFor<K extends string> = RunCtx &
  (K extends keyof PipelineInputMap ? { inputs: PipelineInputMap[K] } : { inputs?: unknown })

/**
 * The chain's last run: its kind and result. A completed end carries `cancelled`: its abort fired
 * after its last phase, so it committed and chained nothing.
 */
export type ChainEnd = Readonly<
  | { kind: string; result: Extract<TxResult, { outcome: 'completed' }>; cancelled: boolean }
  | { kind: string; result: Exclude<TxResult, { outcome: 'completed' }>; cancelled?: never }
>

export type PipelineStart = {
  /**
   * The starting run's result, or the refusal; settles at its commit or abort. Rejects on the
   * origin's own throws, so a caller that keeps only `chain` must still handle it.
   */
  origin: Promise<TxResult | RejectedStart>
  /**
   * The chain's last run, origin included; null if the origin was refused or threw. Never rejects.
   */
  chain: Promise<ChainEnd | null>
}

function newRunState(kind: string, ctx: RunCtx): RunState {
  let resolveTerminal!: () => void
  const terminal = new Promise<void>((resolve) => {
    resolveTerminal = resolve
  })
  const pipeline = getPipeline(kind)
  return {
    runId: generateId('run'),
    kind,
    gateBehavior: pipeline.gateBehavior,
    interruptible: pipeline.runSlot?.(ctx.branchId) ?? pipeline.interruptible ?? null,
    beforeTurn: ctx.beforeTurn ?? false,
    actionId: ctx.actionId ?? generateId('act'),
    storyId: ctx.storyId,
    branchId: ctx.branchId,
    abortController: new AbortController(),
    currentPhase: '',
    inputs: ctx.inputs,
    intermediates: {},
    terminal,
    resolveTerminal,
  }
}

// Synchronous reservation: place the run in txState before any await, so the
// concurrency check that precedes it can't be raced by a second start of a
// mutually-blocking kind slipping in across an await boundary.
function reserveRun(run: RunState, ctx: RunCtx): void {
  generationStore.startRun(run)
  ctx.onReserved?.()
}

function emitRunComplete(
  run: RunState,
  outcome: 'completed' | 'aborted' | 'failed',
  error?: PipelineError,
): void {
  pipelineEventBus.emit({
    type: 'run_complete',
    runId: run.runId,
    kind: run.kind,
    actionId: run.actionId,
    beforeTurn: run.beforeTurn,
    outcome,
    ...(run.interruptible === 'rerun' ? { rerun: true as const } : {}),
    ...(error ? { error } : {}),
  })
}

// What unwindRun reported, read back for the chain's end: beginRun unwinds its own marker failure
// before its caller sees the throw.
const unwoundErrors = new WeakMap<RunState, PipelineError>()

// Ends a run abortRun/commitRun can't, so it stops gating edits or a retry; run_complete reports
// idle and failure, as a successor's predecessor sent its own while this one was registered.
function unwindRun(run: RunState, detail: string): void {
  const error: PipelineError = { kind: 'orchestrator', detail }
  unwoundErrors.set(run, error)
  generationStore.abortRun(run.runId, 'unwound')
  // A capture left open is never evicted. Before beginTurn (a failed marker insert) there is none.
  turnCaptureSink.endTurn(run.actionId, 'failed', 'unwound')
  emitRunComplete(run, 'failed', error)
  run.resolveTerminal()
}

// A throw that escaped before the run ended would otherwise hold the gate until a restart. One
// beginRun already unwound (a failed marker insert) is no longer registered.
function unwindIfRegistered(run: RunState, e: unknown): void {
  if (generationStore.getTxState().runs.has(run.runId)) unwindRun(run, `run threw: ${messageOf(e)}`)
}

function anchorModeOf(kind: string): NonNullable<Pipeline['anchorMode']> {
  return getPipeline(kind).anchorMode ?? 'head-entry'
}

// Fail open: an unread anchor only leaves the run a turn of its own in the inspector.
async function readHeadAnchor(run: RunState, ctx: RunCtx): Promise<string | undefined> {
  try {
    return await readHeadEntryId(ctx.db, run.branchId)
  } catch (e) {
    logger.debug(
      'pipeline.anchor_read_failed',
      { runId: run.runId, kind: run.kind, error: messageOf(e) },
      { actionId: run.actionId },
    )
    return undefined
  }
}

async function beginRun(run: RunState, ctx: RunCtx): Promise<void> {
  try {
    await ctx.db.insert(pipelineRuns).values({
      runId: run.runId,
      kind: run.kind,
      actionId: run.actionId,
      storyId: ctx.storyId,
      branchId: run.branchId,
      startedAt: Date.now(),
    })
  } catch (e) {
    unwindRun(run, `marker insert failed: ${messageOf(e)}`)
    throw e
  }
  const anchorEntryId =
    anchorModeOf(run.kind) === 'head-entry' && isDiagnosticsEnabled()
      ? await readHeadAnchor(run, ctx)
      : undefined
  turnCaptureSink.beginTurn({
    actionId: run.actionId,
    kind: run.kind,
    branchId: run.branchId,
    anchorEntryId,
  })
  pipelineEventBus.emit({
    type: 'run_start',
    runId: run.runId,
    kind: run.kind,
    actionId: run.actionId,
  })
}

async function dispatchGroup(
  event: Extract<PhaseEmittedEvent, { type: 'delta_group_emitted' }>,
  run: RunState,
  ctx: RunCtx,
): Promise<GroupOutcome> {
  try {
    return await applyDeltaActionGroupWithOutcomes(
      event.actions,
      { actionId: run.actionId, branchId: run.branchId, entryId: event.entryId },
      ctx,
    )
  } catch (e) {
    throw new ActionLayerError(e)
  }
}

async function handleEvent(
  event: PhaseEmittedEvent,
  run: RunState,
  ctx: RunCtx,
): Promise<GroupOutcome | undefined> {
  let outcome: GroupOutcome | undefined
  if (event.type === 'delta_emitted') {
    let result: MutationResult
    try {
      result = await applyDeltaAction(
        {
          action: event.action,
          actionId: run.actionId,
          branchId: run.branchId,
          entryId: event.entryId ?? null,
        },
        ctx,
      )
    } catch (e) {
      // A throw from the action layer (e.g. a DB constraint) is an action-layer
      // failure, not an orchestrator bug — preserve the kind for diagnostics.
      throw new ActionLayerError(e)
    }
    if (result.status === 'rejected') {
      // A handler marks a rejection 'noop' when the action was well-formed and
      // simply changed nothing — a state patch restating current values, or a
      // promotion the other writer already landed. Both are ordinary with a real
      // model, and failing the run would reverse the user's whole turn over a
      // write that was never needed. Skipped, not logged as an error, and no
      // delta is written: there is nothing to undo. It still reaches the bus, as a group's does.
      if (result.code !== 'noop') throw new ActionRejectedError(result.reason)
      logger.debug(
        'pipeline.action_noop',
        { kind: event.action.kind, reason: result.reason },
        { actionId: run.actionId },
      )
    }
    if (
      event.action.kind === 'createStoryEntry' &&
      event.entryId &&
      anchorModeOf(run.kind) === 'produced-entry'
    ) {
      turnCaptureSink.recordTargetEntry(run.actionId, event.entryId)
    }
  } else if (event.type === 'delta_group_emitted') {
    // C11: a refusal is the yield's value for the phase to read; only a throw fails the run.
    outcome = await dispatchGroup(event, run, ctx)
  } else if (event.type === 'close_task_start') {
    // C6: an emitted event names no run, and a banner mounted mid-close reads the stored one.
    const { type, ...progress } = event
    generationStore.setCloseProgress(run.runId, progress)
  } else if (event.type === 'recoverable_error') {
    const { error } = event
    logger.warn(
      'pipeline.recoverable_error',
      {
        kind: error.kind,
        ...('reason' in error ? { reason: error.reason } : {}),
        detail: pipelineErrorDetail(error),
      },
      { actionId: run.actionId },
    )
  }
  // stream_chunk: forwarded verbatim; the reader renders it live per channel.
  pipelineEventBus.emit(event)
  return outcome
}

async function consumePhase(
  gen: ReturnType<PhaseFn>,
  run: RunState,
  ctx: RunCtx,
): Promise<PhaseResult> {
  let outcome: GroupOutcome | undefined
  for (;;) {
    const next = await gen.next(outcome)
    if (next.done) return next.value
    try {
      outcome = await handleEvent(next.value, run, ctx)
    } catch (error) {
      // Closes the phase, so a `finally` around its yield runs; the event's throw is what fails.
      await gen.return({ status: 'aborted' }).catch(() => undefined)
      throw error
    }
  }
}

function phaseContextOf(run: RunState, ctx: RunCtx, runSettings: PreflightSnapshot): PhaseContext {
  return {
    actionId: run.actionId,
    abortSignal: run.abortController.signal,
    inputs: run.inputs,
    intermediates: run.intermediates,
    log: makeLogger(run.actionId),
    db: ctx.db,
    runInTransaction: ctx.runInTransaction,
    storyId: run.storyId,
    branchId: run.branchId,
    runSettings,
  }
}

async function runParallelGroup(
  branches: readonly { name: string; run: PhaseFn }[],
  run: RunState,
  ctx: RunCtx,
  runSettings: PreflightSnapshot,
): Promise<PhaseResult> {
  const results = await Promise.all(
    branches.map(async (b) => {
      pipelineEventBus.emit({ type: 'phase_start', runId: run.runId, name: b.name })
      const result = await consumePhase(b.run(phaseContextOf(run, ctx, runSettings)), run, ctx)
      pipelineEventBus.emit({ type: 'phase_complete', runId: run.runId, name: b.name, result })
      if (result.status === 'failed') run.abortController.abort() // wind down siblings that poll
      return result
    }),
  )
  return (
    results.find((r) => r.status === 'failed') ??
    results.find((r) => r.status === 'aborted') ?? { status: 'completed' }
  )
}

async function runNode(
  node: PhaseNode,
  run: RunState,
  ctx: RunCtx,
  runSettings: PreflightSnapshot,
): Promise<PhaseResult> {
  generationStore.setCurrentPhase(run.runId, node.name)
  const enteredAt = Date.now()
  turnCaptureSink.appendPhaseEvent(run.actionId, { phase: node.name, kind: 'enter', at: enteredAt })
  pipelineEventBus.emit({ type: 'phase_start', runId: run.runId, name: node.name })
  const result =
    'parallel' in node
      ? await runParallelGroup(node.parallel, run, ctx, runSettings)
      : await consumePhase(node.run(phaseContextOf(run, ctx, runSettings)), run, ctx)
  const exitedAt = Date.now()
  turnCaptureSink.appendPhaseEvent(run.actionId, {
    phase: node.name,
    kind: 'exit',
    at: exitedAt,
    durationMs: exitedAt - enteredAt,
  })
  generationStore.recordPhaseResult(run.runId, node.name, result)
  pipelineEventBus.emit({ type: 'phase_complete', runId: run.runId, name: node.name, result })
  return result
}

// Awaited while the run is still in txState, so the gate stays up across the read. A throw
// chains nothing: the run's own writes are done and must still commit.
async function nextKindOf(run: RunState, ctx: RunCtx): Promise<string | null> {
  const chainsTo = getPipeline(run.kind).chainsTo
  if (!chainsTo) return null
  try {
    return await chainsTo(run, ctx)
  } catch (e) {
    logger.error(
      'pipeline.chain_eval_failed',
      { runId: run.runId, kind: run.kind, error: messageOf(e) },
      { actionId: run.actionId },
    )
    return null
  }
}

async function commitRun(
  run: RunState,
  ctx: RunCtx,
): Promise<{ tx: TxResult; successor?: RunState }> {
  const aborted = () => run.abortController.signal.aborted
  // An abort before or during the awaited read still commits the run but chains nothing.
  const chained = aborted() ? null : await nextKindOf(run, ctx)
  const nextKind = aborted() ? null : chained
  // chainsTo may name an unregistered kind (authoring bug); resolve it without
  // throwing so a bad chain can't strand the just-committed run in txState.runs.
  const nextPipeline = nextKind ? getPipelineSafe(nextKind) : undefined
  if (nextKind && !nextPipeline)
    logger.error(
      'pipeline.chain_target_missing',
      { runId: run.runId, kind: run.kind, nextKind },
      { actionId: run.actionId },
    )
  // A chained run's state takes no inputs and its own actionId (generation-pipeline.md → chainsTo
  // on predecessor). It runs on the origin's ctx, so under a Send it stays Send's work.
  const successor = nextPipeline
    ? newRunState(nextPipeline.kind, { ...ctx, inputs: undefined, actionId: undefined })
    : undefined
  // Settled under the gate: an open marker would have boot reverse this run from under whatever
  // the session builds on it, so a failed write fails the run now, its abort reversing it.
  try {
    await ctx.db
      .update(pipelineRuns)
      .set({ finishedAt: Date.now(), outcome: 'completed' })
      .where(eq(pipelineRuns.runId, run.runId))
  } catch (e) {
    logger.error(
      'pipeline.marker_write_failed',
      { runId: run.runId, outcome: 'completed', error: messageOf(e) },
      { actionId: run.actionId },
    )
    const error: PipelineError = {
      kind: 'orchestrator',
      detail: `marker write failed: ${messageOf(e)}`,
    }
    return { tx: await abortRun(run, ctx, { reason: 'phase-failure', error, threw: true }) }
  }
  // A cancel landing during the write still commits the run, and chains nothing.
  const next = aborted() ? undefined : successor
  generationStore.finishRun(run.runId, next)
  turnCaptureSink.endTurn(run.actionId, 'completed')
  logger.debug(
    'pipeline.run_complete',
    { runId: run.runId, kind: run.kind, outcome: 'completed' },
    { actionId: run.actionId },
  )
  emitRunComplete(run, 'completed')
  run.resolveTerminal()
  return { tx: { runId: run.runId, actionId: run.actionId, outcome: 'completed' }, successor: next }
}

async function runHook(
  run: RunState,
  failureKind: LogKind,
  hook: () => Promise<void>,
): Promise<void> {
  try {
    await hook()
  } catch (hookError) {
    logger.error(
      failureKind,
      {
        runId: run.runId,
        error: messageOf(hookError),
      },
      { actionId: run.actionId },
    )
  }
}

async function runPhaseExceptionHook(
  run: RunState,
  ctx: RunCtx,
  error: PipelineError,
): Promise<void> {
  if (error.kind !== 'action-layer' && error.kind !== 'orchestrator') return
  const onPhaseException = getPipeline(run.kind).onPhaseException
  if (!onPhaseException) return
  // Not ctx.actionId: a successor shares the origin's ctx, whose actionId isn't its own.
  await runHook(run, 'pipeline.phase_exception_hook_failed', () =>
    onPhaseException({ db: ctx.db, branchId: run.branchId, actionId: run.actionId }, error),
  )
}

async function runInterruptHook(run: RunState, ctx: RunCtx): Promise<void> {
  const onInterrupt = getPipeline(run.kind).onInterrupt
  if (!onInterrupt) return
  await runHook(run, 'pipeline.interrupt_hook_failed', () =>
    onInterrupt({
      db: ctx.db,
      branchId: run.branchId,
      actionId: run.actionId,
      intermediates: run.intermediates,
    }),
  )
}

type AbortCause =
  | { reason: 'user-cancel' }
  | { reason: 'preflight-failure'; error: PipelineError }
  // `threw`: thrown, not returned as failed — onPhaseException's only trigger (see ../types.ts).
  | { reason: 'phase-failure'; error: PipelineError; threw: boolean }

async function abortRun(run: RunState, ctx: RunCtx, cause: AbortCause): Promise<TxResult> {
  run.abortController.abort()
  // The run is failed exactly when it has a failure to report; a cancel with none is aborted.
  let failure = cause.reason === 'user-cancel' ? undefined : cause.error
  const outcomeOf = (): 'aborted' | 'failed' => (failure === undefined ? 'aborted' : 'failed')
  const markerOp = (settled: 'aborted' | 'failed') =>
    ctx.db
      .update(pipelineRuns)
      .set({ finishedAt: Date.now(), outcome: settled })
      .where(eq(pipelineRuns.runId, run.runId))
  let reversalFailed = false
  // A close's re-run whose journal couldn't be written back: its close was undone instead.
  let closeUndone = false
  // generation-pipeline.md → Branch write lock: a rollback preview's reads never straddle a pass's
  // or a close's reversal. Its writes took no hold: under the gate no user write meets them.
  if (run.interruptible) await holdBranchWriteExclusive(run.branchId, run.actionId)
  try {
    // Marker rides the reversal's transaction: never records an uncommitted reversal.
    const reversal = await reverseRunGroup(
      { actionId: run.actionId, branchId: run.branchId },
      ctx,
      () => [markerOp(outcomeOf()).toSQL()],
    )
    closeUndone = reversal.journal === 'undone'
  } catch (e) {
    // An error it doesn't recognise counts as uncommitted: the marker rides the reversal's
    // transaction, so boot recovery reads the truth either way, and the run must still end here.
    const described = describeReplayError(e)
    const replayFailure = described ?? { committed: false, detail: messageOf(e) }
    const stage = replayFailure.committed ? 'post-commit store sync' : 'reverse-replay'
    failure = { kind: 'orchestrator', detail: `${stage} failed: ${replayFailure.detail}` }
    reversalFailed = !replayFailure.committed
    closeUndone = described?.rerun?.journal === 'undone'
  } finally {
    // An uncommitted reversal releases it too: recovery owns those writes, and a held lock
    // would stall every write to the branch until boot.
    if (run.interruptible) releaseBranchWriteExclusive(run.branchId, run.actionId)
  }
  const outcome = outcomeOf()
  // Must run once the rollback has committed: arming a retry over writes still on disk would
  // race it into re-reading them; an uncommitted reversal leaves recovery to own the branch.
  // Must precede generationStore.abortRun below — that release drops the gate serializing this.
  if (cause.reason === 'phase-failure' && cause.threw && !reversalFailed)
    await runPhaseExceptionHook(run, ctx, cause.error)
  if (cause.reason === 'user-cancel' && !reversalFailed) await runInterruptHook(run, ctx)
  const newlyDeferred = generationStore.abortRun(
    run.runId,
    outcome,
    reversalFailed ? { unreversed: true } : undefined,
  )
  // Uncommitted: the marker rolled back with the reversal, so boot recovery still owns the run.
  if (reversalFailed)
    logger.warn(
      'pipeline.orphan_left_for_recovery',
      { runId: run.runId, outcome },
      { actionId: run.actionId },
    )
  turnCaptureSink.endTurn(run.actionId, outcome, outcomeReasonOf(failure))
  // A cancel is no failure, and the dev client's LogBox toasts every warn and error line.
  logger[failure === undefined ? 'debug' : 'error'](
    'pipeline.run_aborted',
    {
      runId: run.runId,
      outcome,
      reason: cause.reason,
      ...(failure
        ? {
            errorKind: failure.kind,
            errorDetail: pipelineErrorDetail(failure),
            ...writeFieldsOf(failure),
          }
        : {}),
    },
    { actionId: run.actionId },
  )
  emitRunComplete(run, outcome, failure)
  if (newlyDeferred)
    pipelineEventBus.emit({
      type: 'run_deferred',
      runId: run.runId,
      kind: run.kind,
      branchId: run.branchId,
      work: newlyDeferred,
    })
  run.resolveTerminal()
  const { runId, actionId } = run
  const undone = closeUndone ? { closeUndone: true as const } : {}
  if (failure === undefined) return { runId, actionId, outcome: 'aborted', ...undone }
  const marks = reversalFailed ? { unreversed: true as const } : undone
  return { runId, actionId, outcome: 'failed', error: failure, ...marks }
}

type PhaseOutcome = { kind: 'completed' } | { kind: 'aborted'; cause: AbortCause }

async function runPhases(
  run: RunState,
  ctx: RunCtx,
  runSettings: PreflightSnapshot,
): Promise<PhaseOutcome> {
  const pipeline = getPipeline(run.kind)
  try {
    for (const [index, node] of pipeline.phases.entries()) {
      // generation-pipeline.md → User cancel = abort: a phase that finished past the cancel hands
      // nothing on. After the last phase the run commits (commitRun), chaining nothing.
      if (index > 0 && run.abortController.signal.aborted)
        return { kind: 'aborted', cause: { reason: 'user-cancel' } }
      const result = await runNode(node, run, ctx, runSettings)
      if (result.status === 'failed') {
        logger.error(
          'pipeline.phase_failed',
          {
            runId: run.runId,
            phase: node.name,
            errorKind: result.error.kind,
            errorDetail: pipelineErrorDetail(result.error),
            ...(result.error.kind === 'phase-logic' && result.error.subsystem !== undefined
              ? { subsystem: result.error.subsystem }
              : {}),
          },
          { actionId: run.actionId },
        )
        return {
          kind: 'aborted',
          cause: { reason: 'phase-failure', error: result.error, threw: false },
        }
      }
      if (result.status === 'aborted') return { kind: 'aborted', cause: { reason: 'user-cancel' } }
    }
  } catch (e) {
    const error: PipelineError =
      e instanceof ActionLayerError
        ? { kind: 'action-layer', detail: e.detail, ...e.write }
        : { kind: 'orchestrator', detail: messageOf(e) }
    logger.error(
      'pipeline.phase_exception',
      {
        runId: run.runId,
        errorKind: error.kind,
        errorDetail: error.detail,
        ...writeFieldsOf(error),
      },
      { actionId: run.actionId },
    )
    return { kind: 'aborted', cause: { reason: 'phase-failure', error, threw: true } }
  }
  return { kind: 'completed' }
}

type Preflighted =
  | { snapshot: PreflightSnapshot; error: null }
  | { snapshot?: never; error: PreflightError }

// A throwing resolver predicate (or any pre-flight error) takes the normal abort path: rejecting
// would orphan the registered run and its terminal, blocking edits and deadlocking awaitRunTerminal.
async function driveRun(
  run: RunState,
  ctx: RunCtx,
): Promise<{ tx: TxResult; successor?: RunState }> {
  // A cancel that landed before pre-flight (at a chain's swap, or as Send's owed work reserved)
  // is an interrupt: a pre-flight failure would record a failed run instead of a deferred one.
  if (run.abortController.signal.aborted)
    return { tx: await abortRun(run, ctx, { reason: 'user-cancel' }) }
  // Taken past the begin and a predecessor's whole run, so each run in a chain gets its own.
  let preflight: Preflighted
  try {
    const snapshot = runPreflightSnapshot(run.storyId, run.branchId)
    const error = runPreflight(getPipeline(run.kind), snapshot)
    preflight = error === null ? { snapshot, error } : { error }
  } catch (e) {
    preflight = { error: { kind: 'orchestrator', detail: messageOf(e) } }
  }
  if (preflight.error !== null) {
    const preflightError = preflight.error
    logger.error(
      'pipeline.preflight_failed',
      {
        runId: run.runId,
        errorKind: preflightError.kind,
        errorDetail: pipelineErrorDetail(preflightError),
      },
      { actionId: run.actionId },
    )
    // Before abortRun: that releases the run, and releasing it drops the gate
    // that serializes this write against the phases' own status writes.
    const onPreflightFailure = getPipeline(run.kind).onPreflightFailure
    if (onPreflightFailure)
      // Built from the run, as runPhaseExceptionHook's is: a chained successor shares its
      // origin's ctx, so anything read off ctx would be the origin's.
      await runHook(run, 'pipeline.preflight_hook_failed', () =>
        onPreflightFailure({ db: ctx.db, branchId: run.branchId }, preflightError),
      )
    return { tx: await abortRun(run, ctx, { reason: 'preflight-failure', error: preflightError }) }
  }
  const outcome = await runPhases(run, ctx, preflight.snapshot)
  if (outcome.kind === 'aborted') return { tx: await abortRun(run, ctx, outcome.cause) }
  return commitRun(run, ctx)
}

// abortRun fires the signal itself, so on any other end `cancelled` would always read true.
function endOf(run: RunState, result: TxResult): ChainEnd {
  return result.outcome === 'completed'
    ? { kind: run.kind, result, cancelled: run.abortController.signal.aborted }
    : { kind: run.kind, result }
}

type OriginDriven =
  | { result: RejectedStart; end?: never; successor?: never }
  | { result: TxResult; end: ChainEnd; successor?: RunState }

async function driveOrigin(kind: string, ctx: RunCtx): Promise<OriginDriven> {
  // Loop so a yield-wait can't act on a stale decision: after aborting + awaiting the
  // yielding runs, re-check; a blocking run may have started during the wait.
  for (;;) {
    const txState = generationStore.getTxState()
    // A held branch takes no run until a restart: boot recovery still owns its re-run's writes.
    if (isBranchHeld(txState, ctx.branchId)) {
      logger.debug('pipeline.run_rejected', { kind, blockedBy: RERUN_HELD })
      return { result: { outcome: 'rejected', blockedBy: RERUN_HELD } }
    }
    const decision = checkConcurrencyContract(kind, txState.runs, txState.reversalInProgress)
    if (decision.kind === 'blocked') {
      logger.debug('pipeline.run_rejected', { kind, blockedBy: decision.by })
      return { result: { outcome: 'rejected', blockedBy: decision.by } }
    }
    if (decision.kind === 'start') break
    await Promise.all(
      decision.targets.map((id) => {
        const target = txState.runs.get(id)
        target?.abortController.abort()
        return target?.terminal
      }),
    )
  }
  // reserveRun registers synchronously right after the loop's 'start' (race-free for
  // the common path); beginRun then persists the marker and emits run_start. Inside the try, a
  // store listener or onReserved that throws unwinds the run it registered.
  const run = newRunState(kind, ctx)
  try {
    reserveRun(run, ctx)
    await beginRun(run, ctx)
    // A user write checks the gate before locking its rows: one passing just before reserveRun can
    // commit under this run's reads. A successor needs no settle: the gate held across the handoff.
    if (run.gateBehavior === 'hard-gate') await settleUserWrites()
    const { tx, successor } = await driveRun(run, ctx)
    return { result: tx, end: endOf(run, tx), successor }
  } catch (e) {
    // Unwound as a successor is; the caller still gets the throw.
    unwindIfRegistered(run, e)
    throw e
  }
}

// A successor that threw ends the chain failed, with the error its unwind reported.
function unwindToEnd(run: RunState, e: unknown): ChainEnd {
  unwindIfRegistered(run, e)
  const error: PipelineError = unwoundErrors.get(run) ?? {
    kind: 'orchestrator',
    detail: `run threw: ${messageOf(e)}`,
  }
  return endOf(run, { runId: run.runId, actionId: run.actionId, outcome: 'failed', error })
}

// Each successor is already in txState, swapped in at its predecessor's commit. Nothing here
// rejects: the origin's caller has its result, and a successor's failure is the chain's end.
async function driveSuccessors(
  originEnd: ChainEnd,
  first: RunState | undefined,
  ctx: RunCtx,
): Promise<ChainEnd> {
  let end = originEnd
  let run = first
  while (run) {
    const current = run
    try {
      await beginRun(current, ctx)
    } catch (e) {
      logger.error(
        'pipeline.chain_start_failed',
        { runId: current.runId, kind: current.kind, error: messageOf(e) },
        { actionId: current.actionId },
      )
      return unwindToEnd(current, e)
    }
    try {
      const driven = await driveRun(current, ctx)
      end = endOf(current, driven.tx)
      run = driven.successor
    } catch (e) {
      logger.error(
        'pipeline.chain_run_failed',
        { runId: current.runId, kind: current.kind, error: messageOf(e) },
        { actionId: current.actionId },
      )
      return unwindToEnd(current, e)
    }
  }
  return end
}

/** Starts `kind` and drives its chain; see `PipelineStart` for `origin` and `chain`. */
export function startPipeline<K extends string>(kind: K, ctx: RunCtxFor<K>): PipelineStart {
  const started = driveOrigin(kind, ctx)
  return {
    origin: started.then((s) => s.result),
    chain: started.then(
      (s) => (s.end ? driveSuccessors(s.end, s.successor, ctx) : null),
      () => null,
    ),
  }
}

/** Starts `kind` and resolves once its chain has ended; rejects when the origin throws. */
export async function startChain<K extends string>(
  kind: K,
  ctx: RunCtxFor<K>,
): Promise<RejectedStart | Readonly<{ origin: TxResult; end: ChainEnd }>> {
  const driven = await driveOrigin(kind, ctx)
  if (!driven.end) return driven.result
  return { origin: driven.result, end: await driveSuccessors(driven.end, driven.successor, ctx) }
}

/** Starts `kind` and resolves with the origin run's result once the whole chain has ended. */
export async function runPipeline<K extends string>(
  kind: K,
  ctx: RunCtxFor<K>,
): Promise<TxResult | RejectedStart> {
  const { origin, chain } = startPipeline(kind, ctx)
  const [result] = await Promise.all([origin, chain])
  return result
}
