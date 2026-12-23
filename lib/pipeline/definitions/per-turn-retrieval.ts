import { boundedSignal } from '@/lib/abort'
import { openChapterNumber } from '@/lib/chapters'
import { inheritedEntryMetadata, queryRows, type CaptureFailureStage } from '@/lib/db'
import { isDiagnosticsEnabled } from '@/lib/diagnostics'
import { composeRetrievalEmbedDeps, refreshEmbeddingStatus } from '@/lib/embedder-swap'
import { generateId } from '@/lib/ids'
import { promptProse } from '@/lib/piggyback'
import {
  actionExcerpt,
  captureFailureDetail,
  commitCaptureMode,
  reserveCaptureMode,
  writeProbeCapture,
  type CaptureOutcome,
} from '@/lib/probe'
import {
  awarenessScope,
  buildScanText,
  countTokens,
  RANKER_DEFAULTS,
  readPromptBuffer,
  readScanEntries,
  RETRIEVAL_TYPES,
  RetrievalFaultError,
  runRetrieval,
  type RetrievalPartial,
  type RetrievalType,
} from '@/lib/retrieval'
import { chaptersStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'
import { resolveLeadLogged } from '@/lib/world'

import {
  EMBED_TIMED_OUT_DETAIL,
  EMBED_TIMEOUT_MS,
  embedTimeoutFailure,
  resolveStoryEmbedder,
  settleResolve,
  type SettledResolve,
} from './blocking-embed'
import { readSceneSource } from './entry-reads'
import { RETRIEVAL_INTERMEDIATE_KEY } from './intermediates'
import { loadPerTurnWorkingSet, type PerTurnWorkingSet } from './working-set'
import type { PhaseContext, PhaseEmittedEvent, PhaseFailure, PhaseResult } from '../types'

export const RETRIEVAL_PHASE_NAME = 'retrieval'

type FailUnexpected = (
  stage: CaptureFailureStage,
  error: unknown,
  partial: RetrievalPartial | null,
) => Promise<void>

// resolveStoryEmbedder fails only through embedderInitFailure; any other kind names itself.
const resolveFailureDetail = (failure: PhaseFailure): string =>
  failure.error.kind === 'embedder' ? failure.error.detail : failure.error.kind

export async function* retrievalPhase(
  ctx: PhaseContext,
): AsyncGenerator<PhaseEmittedEvent, PhaseResult> {
  const working = loadPerTurnWorkingSet(ctx, RETRIEVAL_PHASE_NAME)
  if (!working.ok) return working.result

  if (ctx.abortSignal.aborted) return { status: 'aborted' }

  // One bound over probe, reads and pass: a provider that connects then stalls would park the
  // turn forever holding the hard gate, with a Cancel that reaches nothing.
  const bounded = boundedSignal(ctx.abortSignal, EMBED_TIMEOUT_MS)
  try {
    const result = yield* boundedRetrieval(ctx, working.set, bounded)
    // A cancel landing during a failure's capture write is past that path's check, and still wins.
    return result.status === 'failed' && ctx.abortSignal.aborted ? { status: 'aborted' } : result
  } catch (error) {
    if (ctx.abortSignal.aborted) return { status: 'aborted' }
    throw error
  } finally {
    bounded.dispose()
  }
}

async function* boundedRetrieval(
  ctx: PhaseContext,
  set: PerTurnWorkingSet,
  bounded: ReturnType<typeof boundedSignal>,
): AsyncGenerator<PhaseEmittedEvent, PhaseResult> {
  const { branchId } = ctx
  const { open, entries, entities } = set
  const tail = entries.at(-1)

  // What a capture reads of a pass that can fail before reaching them (probe.md → Failed captures).
  let modelId: string | null = open.settings.embedding_model_id || null
  let promptBuffer = ''
  let scanText = ''

  // Never throws: whatever can is inside writeProbeCapture's try, so no capture replaces the error
  // a failure path rethrows.
  const captureProbe = async (probed: CaptureOutcome): Promise<void> => {
    // The effective gate, read at capture time rather than from ctx.runSettings, so a mid-pass
    // toggle is honored (observability.md → Store ownership and gate wiring). The story gate is
    // the pass-start snapshot.
    const appGateOn = isDiagnosticsEnabled()
    const storyGateOn = open.settings.probe_mode_active
    // Returning before the arm is spent is what keeps a gated turn from
    // spending a deep capture on a write that never happens.
    if (!appGateOn || !storyGateOn) return
    // target_entry_id is NOT NULL and carries no sentinel, so a capture with
    // nothing to attribute itself to would be unreadable in the probe surface.
    if (tail === undefined) {
      ctx.log.debug('retrieval.capture_skipped', { reason: 'branch has no entries' })
      return
    }
    // A failed pass can't be simulated, so it writes light and the deep request waits for the
    // next pass (probe.md → When a capture is written).
    const reservation = probed.ok ? reserveCaptureMode() : null
    const status = await writeProbeCapture(
      { runInTransaction: ctx.runInTransaction },
      {
        id: generateId('pc'),
        branchId,
        // Keyed to the branch tail: the row this pass ran against, whatever kind it is.
        targetEntryId: tail.id,
        actionId: ctx.actionId,
        entryNumber: tail.position,
        // Q1's guard: any other kind at the tail means this turn has no action of its own.
        actionExcerpt: tail.kind === 'user_action' ? actionExcerpt(tail.content) : '',
        chapterNumber: openChapterNumber([...chaptersStore.getChapters(branchId).values()]),
        capturedAt: Date.now(),
        embeddingModelId: modelId,
        mode: reservation?.mode ?? 'light',
        appGateOn,
        storyGateOn,
        params: RANKER_DEFAULTS,
        settings: {
          retrievalBudgets: open.settings.retrievalBudgets,
          fullChapterInBuffer: open.settings.fullChapterInBuffer,
          partialChapterBuffer: open.settings.partialChapterBuffer,
          protectedBuffer: open.settings.protectedBuffer,
          keywordRetrieval: open.settings.keywordRetrieval,
        },
        // Lazy, so the writer counts it past its gates and inside its try.
        get promptBufferTokens() {
          return countTokens(promptBuffer)
        },
        scanText,
        outcome: probed,
      },
    )
    // A failed write leaves the arm loaded: the deep capture the user asked for
    // has not happened yet, and silently downgrading the next turn to light is
    // indistinguishable from the arm never firing.
    if (status === 'written' && reservation !== null) commitCaptureMode(reservation)
  }

  // Logged whatever the gates say: with the probe off it is the only record of the stage.
  const failUnexpected: FailUnexpected = async (stage, error, partial) => {
    ctx.log.warn('retrieval.unexpected_failed', { stage, detail: captureFailureDetail(error) })
    await captureProbe({
      ok: false,
      failure: { reason: 'unexpected', stage, detail: messageOf(error) },
      partial,
    })
  }

  let settled: SettledResolve<Awaited<ReturnType<typeof resolveStoryEmbedder>>>
  try {
    settled = await settleResolve(
      () => resolveStoryEmbedder(open.storyId, open.settings, bounded.signal, ctx.actionId),
      ctx.abortSignal,
      bounded,
    )
  } catch (error) {
    // Unexpected whatever its class: a failed listing or stored-dims read is no embedder fault
    // (generation-pipeline.md → Fatal error categories).
    await failUnexpected('resolve', error, null)
    throw error
  }
  // A cancel during the listing or the probe outranks whatever the resolve raised or returned.
  if (settled.status === 'aborted') return { status: 'aborted' }
  const embedder = settled.value
  if (!('status' in embedder)) modelId = embedder.config.modelId
  if (settled.expired) {
    await captureProbe({
      ok: false,
      failure: { reason: 'call', stage: 'resolve', detail: EMBED_TIMED_OUT_DETAIL },
      partial: null,
    })
    // A probe the bound cut off still fails the run as init; the capture keeps the timeout.
    if ('status' in embedder) return embedder
    // The log the pass's own timeout would have written, had it been started.
    ctx.log.warn('retrieval.embed_failed', { reason: 'call', staleCount: null })
    return embedTimeoutFailure()
  }
  if ('status' in embedder) {
    await captureProbe({
      ok: false,
      failure: { reason: 'init', stage: 'resolve', detail: resolveFailureDetail(embedder) },
      partial: null,
    })
    return embedder
  }

  let lastNarrative: Awaited<ReturnType<typeof readSceneSource>>
  let scene: ReturnType<typeof inheritedEntryMetadata>
  let sceneCharacterIds: string[]
  try {
    // The row generation-context builds `sceneMetadata` from, so the pools are
    // scoped to the scene the prompt shows rather than to a second derivation off
    // whatever kind sits at the reader window's tail.
    lastNarrative = await readSceneSource(ctx.db, branchId)
    scene = inheritedEntryMetadata(lastNarrative?.metadata)
    const characterIds = new Set(entities.filter((e) => e.kind === 'character').map((e) => e.id))
    // retrieval.md → POV-awareness scope queries `sceneEntities ∩ characters`, and the lead;
    // sceneEntities itself is kind-mixed (data-model.md → Entry metadata shape).
    sceneCharacterIds = awarenessScope(
      scene.sceneEntities.filter((id) => characterIds.has(id)),
      resolveLeadLogged(new Map(entities.map((e) => [e.id, e])), branchId, 'per-turn-retrieval')
        ?.id ?? null,
      open.definition,
    )
    // The same window generation-context composes for the prompt, so the capture
    // prices what the pools actually competed against rather than re-deriving the
    // mode rule. Priced on the prose alone: the per-turn template wraps entries in
    // bare newlines, so this reads as a lower bound the way the floor's own rows
    // do (probe.md → Structural floor).
    promptBuffer = (await readPromptBuffer(ctx.db, branchId, open.settings))
      .map((e) => promptProse(e))
      .join('\n')

    // Its own read, not a slice of the buffer above — protectedBuffer can make the prompt window
    // narrower than scanEntries (retrieval.md → Keyword scan surface).
    const scanEntries = await readScanEntries(
      ctx.db,
      branchId,
      open.settings.keywordRetrieval.scanEntries,
    )
    scanText = buildScanText({
      userAction: tail?.kind === 'user_action' ? tail.content : '',
      trailing: scanEntries,
    })
  } catch (error) {
    if (ctx.abortSignal.aborted) return { status: 'aborted' }
    await failUnexpected('pre_read', error, null)
    throw error
  }

  if (ctx.abortSignal.aborted) return { status: 'aborted' }
  // The pre-reads take no signal and run on past an expiry; the pass must not start after one.
  if (bounded.expired()) {
    await captureProbe({
      ok: false,
      failure: { reason: 'call', stage: 'pre_read', detail: EMBED_TIMED_OUT_DETAIL },
      partial: null,
    })
    ctx.log.warn('retrieval.embed_failed', { reason: 'call', staleCount: null })
    return embedTimeoutFailure()
  }

  // Disposed here as well as by the caller: left armed, the timer could fire before the failure
  // mapping below reads expired() and turn a failed pass into a timeout.
  let outcome
  try {
    outcome = await runRetrieval(
      {
        abortSignal: bounded.signal,
        queryAll: queryRows,
        runInTransaction: ctx.runInTransaction,
        // Reporting, not a gate: the sync it follows has already committed, so a
        // failed recount must not fail a turn that can still complete. The next
        // pass recounts from the flags rather than from anything stashed here.
        onRowsSynced: async () => {
          try {
            await refreshEmbeddingStatus(open.storyId, {
              db: ctx.db,
              runInTransaction: ctx.runInTransaction,
            })
          } catch (error) {
            ctx.log.warn('retrieval.status_refresh_failed', {
              detail: error instanceof Error ? error.message : String(error),
            })
          }
        },
        ...composeRetrievalEmbedDeps(embedder.config, ctx.actionId),
      },
      {
        branchId,
        modelId: embedder.config.modelId,
        dim: embedder.dim,
        budgets: open.settings.retrievalBudgets,
        query: {
          // Q1 is THIS turn's action, which submitTurn commits immediately before
          // the run; anything else at the tail means the turn has none, and an
          // older action would embed as if it were current.
          userAction: tail?.kind === 'user_action' ? tail.content : '',
          // branch_era_flips has no writer wired, so no era can be named yet.
          eraName: null,
          piggybackSummary: lastNarrative?.metadata?.summary ?? null,
          // Same row Q3 reads (retrieval.md → Q4 Storage). The cap, dedupe and
          // empty-filter all live in buildQueryStack; this is the whole wiring.
          emittedQueries: lastNarrative?.metadata?.retrievalQueries ?? [],
        },
        sceneCharacterIds,
        sceneEntityIds: scene.sceneEntities,
        currentLocationId: scene.currentLocationId,
        // Same store generation-context builds views from, so measured views match rendered ones.
        storeEntities: entities,
        // Layer A scans the recent un-classified buffer prose (edge-cases.md →
        // Layer A — retrieval-time same-name suppression); the prompt buffer only
        // approximates that set, over-suppressing while classifierCadence stays
        // under partialChapterBuffer and under-suppressing past it (cadence.md →
        // User-tunable knobs).
        recentProse: promptBuffer,
        scanText,
        // Destructured rather than spread: `scanEntries` is already spent above, and lib/retrieval
        // owns its settings shape (BufferSettings' precedent), not stories.settings' growth.
        keywordRetrieval: {
          mode: open.settings.keywordRetrieval.mode,
          budgetShare: open.settings.keywordRetrieval.budgetShare,
          cascade: open.settings.keywordRetrieval.cascade,
          cascadeMaxDepth: open.settings.keywordRetrieval.cascadeMaxDepth,
        },
      },
    )
  } catch (error) {
    if (ctx.abortSignal.aborted) return { status: 'aborted' }
    // Captured at the stage the pass reached. The run files a fault by what was thrown, so the
    // wrapper never leaves the phase (generation-pipeline.md → Fatal error categories).
    if (error instanceof RetrievalFaultError) {
      await failUnexpected(error.stage, error.cause, error.partial)
      throw error.cause
    }
    // Thrown before the pass began, composing its embed deps.
    await failUnexpected('sync', error, null)
    throw error
  } finally {
    bounded.dispose()
  }

  // The OUTER signal, not the bounded one: reading the bounded one reports every
  // provider timeout as a phantom user-cancel. Still needed alongside the cancelled
  // arm below — an abort raised outside the embed has no outcome to carry it.
  if (ctx.abortSignal.aborted) return { status: 'aborted' }

  if (!outcome.ok) {
    // Keeps a cancel off the failure surface even if a caller never checks the signal; one the
    // expired bound raised is its timeout, as the close's range embed reads it.
    const expired = bounded.expired()
    if (outcome.cancelled && !expired) return { status: 'aborted' }
    const failure = outcome.cancelled
      ? { reason: 'call' as const, detail: EMBED_TIMED_OUT_DETAIL, staleCount: null }
      : expired
        ? { ...outcome.failure, detail: EMBED_TIMED_OUT_DETAIL }
        : outcome.failure
    ctx.log.warn('retrieval.embed_failed', {
      reason: failure.reason,
      staleCount: failure.staleCount,
    })
    // probe.md → Failed captures: a timeout is captured as `call`, whatever reason the run keeps.
    await captureProbe({
      ok: false,
      failure: {
        reason: expired ? 'call' : failure.reason,
        stage: outcome.partial.stage,
        detail: failure.detail,
      },
      partial: outcome.partial,
    })
    return { status: 'failed', error: { kind: 'embedder', ...failure } }
  }

  // AC7 wants the per-turn cost observable against the PoC baseline (~43 ms per
  // KNN query at 10k rows), so the KNN span is reported apart from the total.
  ctx.log.debug('retrieval.timing', outcome.timings)

  ctx.log.debug('retrieval.scores', {
    perType: Object.fromEntries(
      Object.entries(outcome.bundles).map(([type, bundle]) => [
        type,
        {
          pool: bundle.funnel.poolSize,
          kept: bundle.funnel.preFilteredSize,
          selected: bundle.funnel.selectedCount,
          tokens: bundle.funnel.tokensUsed,
          // MMR's first pick maximizes lambdaDiv * score with nothing selected
          // yet, so trace 0 carries the pass's highest final score.
          topScore: bundle.traces[0]?.finalScore ?? null,
        },
      ]),
    ),
  })

  // staleCounts is a tripwire, not a report (lib/retrieval → RetrievalOutcome):
  // the sync stage is blocking and clears every flag it embeds, so a non-zero
  // count means its scope or its ops missed rows.
  if (Object.values(outcome.staleCounts).some((count) => count > 0))
    ctx.log.warn('retrieval.stale_after_sync', outcome.staleCounts)

  // retrieval.md → Budget-fill termination wants a budget below its type's
  // overhead surfaced, not absorbed. Until the Story Settings warning exists,
  // this is the only signal that a type is seating nothing: candidates were
  // ranked and every one of them was dropped, which no prompt ever shows.
  for (const [type, bundle] of Object.entries(outcome.bundles)) {
    if (bundle.funnel.poolSize > 0 && bundle.funnel.selectedCount === 0)
      ctx.log.warn('retrieval.type_seated_nothing', {
        type,
        poolSize: bundle.funnel.poolSize,
        typeBudget: bundle.funnel.typeBudget,
      })
  }

  // retrieval.md → Budget-fill termination: a row larger than its whole type budget is skipped
  // permanently, and an entity row carries its state, so the most fully described entity is the
  // one most likely to vanish. Logged here, not in the ranker, which a probe replay re-runs.
  const budgets = open.settings.retrievalBudgets
  const tooLarge = new Map<
    string,
    { type: RetrievalType; id: string; name: string; tokens: number }
  >()
  for (const type of RETRIEVAL_TYPES) {
    for (const t of outcome.bundles[type].traces) {
      if (t.dropReason === 'candidate_too_large' && t.tokensEstimated !== null)
        tooLarge.set(t.id, { type, id: t.id, name: t.displayName, tokens: t.tokensEstimated })
    }
  }
  for (const { row, tokensEstimated } of outcome.keywordInjections) {
    const type: RetrievalType = row.kind === 'entity' ? 'entities' : 'lore'
    if (tokensEstimated > budgets[type])
      tooLarge.set(row.id, { type, id: row.id, name: row.displayName, tokens: tokensEstimated })
  }
  for (const row of tooLarge.values())
    ctx.log.warn('retrieval.candidate_too_large', { ...row, typeBudget: budgets[row.type] })

  ctx.intermediates[RETRIEVAL_INTERMEDIATE_KEY] = outcome
  await captureProbe({ ok: true, success: outcome })
  if (ctx.abortSignal.aborted) return { status: 'aborted' }

  // Downstream of the abort poll on purpose: bumping a cancelled turn's counters
  // leaves reverse-replay work for a turn that produced no prose.
  const bumpStartedAt = performance.now()
  for (const { id, retrievalCount } of outcome.injectedAwareness) {
    yield {
      type: 'delta_emitted',
      action: {
        kind: 'bumpAwarenessRetrieval',
        source: 'ai_classifier',
        payload: { branchId, id, priorCount: retrievalCount },
      },
    }
  }
  // Reported apart from outcome.timings, which measures the pass and returns
  // before any of this. One bump per aware in-scene character per seated
  // happening, each awaited by the orchestrator and each a handler read plus a
  // transaction — so this span is the turn's cost for the counters, and it is
  // spent before the narrative phase streams a word.
  if (outcome.injectedAwareness.length > 0)
    ctx.log.debug('retrieval.bump_dispatch', {
      count: outcome.injectedAwareness.length,
      ms: Math.round(performance.now() - bumpStartedAt),
    })
  return { status: 'completed' }
}
