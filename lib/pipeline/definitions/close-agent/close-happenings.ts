import { and, eq, inArray } from 'drizzle-orm'

import { boundedSignal } from '@/lib/abort'
import type { GroupOutcome } from '@/lib/actions/types'
import {
  chunked,
  entities,
  happeningInvolvements,
  happenings,
  queryRows,
  staleRowsQuery,
  toEmbeddedFieldRow,
  vectorsByIdQuery,
} from '@/lib/db'
import { composeRetrievalEmbedDeps, refreshEmbeddingStatus } from '@/lib/embedder-swap'
import {
  decodeVector,
  runSyncStage,
  VectorInvariantError,
  type SyncStageDeps,
  type SyncStageResult,
} from '@/lib/retrieval'
import { storiesStore } from '@/lib/stores'

import { findClusters, type ClusterInput } from './close-clusters'
import type { CodeStep, CodeStepContext } from './slots'
import type { PhaseContext, PhaseEmittedEvent, PhaseFailure, PhaseResult } from '../../types'
import { EMBED_TIMEOUT_MS, embedderInitFailure, resolveStoryEmbedder } from '../blocking-embed'
import { setCloseClusters } from '../close-intermediates'

/** What the range embed needs of an embedder: per-turn retrieval's deps, and where vectors live. */
export type CloseEmbedDeps = Pick<SyncStageDeps, 'revalidateRows' | 'embedRows'> & {
  queryAll: (sql: string, params: unknown[]) => Promise<unknown[][]>
  modelId: string
  dim: number
}

type RangeHappening = { id: string; anchorIndex: number }

let testDeps: CloseEmbedDeps | undefined

/** Undefined restores production resolution. */
export function __setCloseEmbedDepsForTest(deps: CloseEmbedDeps | undefined): void {
  testDeps = deps
}

const TIMED_OUT = `embed timed out after ${EMBED_TIMEOUT_MS}ms`

/** Per-turn retrieval's resolution, keyed by the run's story; `signal` bounds the dim probe. */
async function resolveCloseEmbedDeps(
  phase: PhaseContext,
  signal: AbortSignal,
): Promise<CloseEmbedDeps | PhaseFailure> {
  const { storyId } = phase
  if (storyId === null)
    return embedderInitFailure('embedder not configured: the close has no story')
  const settings = storiesStore.getStories().rows.find((row) => row.id === storyId)?.settings
  if (settings == null)
    return embedderInitFailure(`embedder not configured: story ${storyId} isn't loaded`)
  const embedder = await resolveStoryEmbedder(storyId, settings, signal, phase.actionId)
  if ('status' in embedder) return embedder
  const { embedRows, revalidateRows } = composeRetrievalEmbedDeps(embedder.config, phase.actionId)
  return {
    embedRows,
    revalidateRows,
    queryAll: queryRows,
    modelId: embedder.config.modelId,
    dim: embedder.dim,
  }
}

// `taskEntryIds` is part 0's: the range's non-system entries by position, as closeAgentPhase read them.
async function readRangeHappenings(ctx: CodeStepContext): Promise<RangeHappening[]> {
  const indexOf = new Map(ctx.taskEntryIds.map((id, index) => [id, index] as const))
  const rows: RangeHappening[] = []
  for (const ids of chunked(ctx.taskEntryIds)) {
    const found = await ctx.db
      .select({ id: happenings.id, occurredAtEntryId: happenings.occurredAtEntryId })
      .from(happenings)
      .where(and(eq(happenings.branchId, ctx.branchId), inArray(happenings.occurredAtEntryId, ids)))
    for (const { id, occurredAtEntryId } of found) {
      // NULL matches no IN list, so a row with no anchor never reaches the clusters.
      const anchorIndex = occurredAtEntryId === null ? undefined : indexOf.get(occurredAtEntryId)
      if (anchorIndex === undefined)
        throw new Error(`range embed: happening ${id} has no anchor in the range`)
      rows.push({ id, anchorIndex })
    }
  }
  return rows
}

// The sync stage's loader narrowed to the range: other kinds and happenings wait for the next sync.
function staleInRange(
  deps: CloseEmbedDeps,
  inRange: ReadonlySet<string>,
): SyncStageDeps['loadStaleRows'] {
  return async (branchIds) => {
    const { sql, params } = staleRowsQuery('happening', branchIds)
    const rows = await deps.queryAll(sql, params)
    return rows
      .map((raw) => toEmbeddedFieldRow('happening', raw))
      .filter((row) => inRange.has(row.id))
  }
}

async function readVectors(
  deps: CloseEmbedDeps,
  branchId: string,
  ids: readonly string[],
): Promise<Map<string, Float32Array>> {
  const vectors = new Map<string, Float32Array>()
  for (const chunk of chunked(ids)) {
    const { sql, params } = vectorsByIdQuery('happening', deps.dim, {
      branchId,
      modelId: deps.modelId,
      ids: chunk,
    })
    for (const [id, embedding] of await deps.queryAll(sql, params))
      vectors.set(String(id), decodeVector(embedding))
  }
  return vectors
}

async function readCasts(
  ctx: CodeStepContext,
  ids: readonly string[],
): Promise<Map<string, Set<string>>> {
  const casts = new Map<string, Set<string>>()
  for (const chunk of chunked(ids)) {
    const links = await ctx.db
      .select({
        happeningId: happeningInvolvements.happeningId,
        entityId: happeningInvolvements.entityId,
      })
      .from(happeningInvolvements)
      .innerJoin(
        entities,
        and(
          eq(entities.branchId, happeningInvolvements.branchId),
          eq(entities.id, happeningInvolvements.entityId),
        ),
      )
      .where(
        and(
          eq(happeningInvolvements.branchId, ctx.branchId),
          inArray(happeningInvolvements.happeningId, chunk),
          eq(entities.kind, 'character'),
        ),
      )
    for (const { happeningId, entityId } of links) {
      const cast = casts.get(happeningId) ?? new Set<string>()
      cast.add(entityId)
      casts.set(happeningId, cast)
    }
  }
  return casts
}

// The outer signal was read first, so a cancel here is the bound's, or an embedder that cancelled
// unasked, which reads as a stop as per-turn retrieval reads it.
function syncFailure(sync: Extract<SyncStageResult, { ok: false }>, expired: boolean): PhaseResult {
  if (sync.cancelled === true) {
    if (!expired) return { status: 'aborted' }
    return {
      status: 'failed',
      error: { kind: 'embedder', reason: 'call', detail: TIMED_OUT, staleCount: null },
    }
  }
  return {
    status: 'failed',
    error: {
      kind: 'embedder',
      reason: sync.reason,
      detail: expired ? TIMED_OUT : sync.detail,
      staleCount: sync.staleCount,
    },
  }
}

/**
 * chapter-close.md → 3e: embeds the range's happenings, then parks the clusters they form for the
 * Happenings task. Emits nothing and records nothing; an embedder failure fails the close.
 */
async function* embedRange(
  ctx: CodeStepContext,
): AsyncGenerator<PhaseEmittedEvent, PhaseResult, GroupOutcome | undefined> {
  const { phase, branchId } = ctx
  const range = await readRangeHappenings(ctx)
  if (range.length < 2) return { status: 'completed' }
  const ids = range.map(({ id }) => id)
  // One bound over the run-time dim probe and the sync stage.
  const bounded = boundedSignal(phase.abortSignal, EMBED_TIMEOUT_MS)
  let deps: CloseEmbedDeps
  let sync: SyncStageResult
  try {
    let resolved: CloseEmbedDeps | PhaseFailure
    try {
      resolved = testDeps ?? (await resolveCloseEmbedDeps(phase, bounded.signal))
    } catch (error) {
      // A stopped close must end aborted, not failed, whatever the listing raised.
      if (phase.abortSignal.aborted) return { status: 'aborted' }
      throw error
    }
    // A stop during the listing or the probe outranks a resolution failure the stopped close would
    // raise.
    if (phase.abortSignal.aborted) return { status: 'aborted' }
    if ('status' in resolved) return resolved
    deps = resolved
    // generation-pipeline.md → Writes: vec0 rows and flags outside the delta log, on the run's handle.
    sync = await runSyncStage({
      branchIds: [branchId],
      abortSignal: bounded.signal,
      loadStaleRows: staleInRange(deps, new Set(ids)),
      revalidateRows: deps.revalidateRows,
      embedRows: deps.embedRows,
      runInTransaction: phase.runInTransaction,
    })
  } finally {
    bounded.dispose()
  }
  // The clears commit whatever this step returns; the status pill reads the recount, as after a turn's sync.
  if (phase.storyId !== null && (sync.revalidated > 0 || (sync.ok && sync.embedded > 0)))
    await refreshEmbeddingStatus(phase.storyId, {
      db: phase.db,
      runInTransaction: phase.runInTransaction,
    })
  if (phase.abortSignal.aborted) return { status: 'aborted' }
  if (!sync.ok) return syncFailure(sync, bounded.expired())

  let clusters: string[][]
  let unembedded: number
  try {
    // The sync reports ok even when a writer's edit made its guarded clear match nothing: such a
    // row keeps its old vector and its flag, and retrieval leaves it out as stale.
    const stillStale = new Set(
      (await staleInRange(deps, new Set(ids))([branchId])).map(({ id }) => id),
    )
    const vectors = await readVectors(
      deps,
      branchId,
      ids.filter((id) => !stillStale.has(id)),
    )
    const casts = await readCasts(ctx, ids)
    const inputs = range.flatMap(({ id, anchorIndex }): ClusterInput[] => {
      const vector = vectors.get(id)
      return vector === undefined
        ? []
        : [{ id, vector, cast: casts.get(id) ?? new Set<string>(), anchorIndex }]
    })
    unembedded = range.length - inputs.length
    clusters = findClusters(inputs)
  } catch (error) {
    // As per-turn retrieval routes it: stored vectors this model can't read take the embedder
    // surface (Switch embedder); anything else is no embedder fault and escapes.
    if (!(error instanceof VectorInvariantError)) throw error
    return embedderInitFailure(error.message)
  }
  setCloseClusters(phase.intermediates, clusters)
  phase.log.debug('memory.close_range_embed', {
    happenings: range.length,
    sent: sync.embedded,
    revalidated: sync.revalidated,
    unembedded,
    clusters: clusters.length,
  })
  return { status: 'completed' }
}

export const embedRangeStep: CodeStep = { name: 'happenings-embed', run: embedRange }
