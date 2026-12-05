import { embeddingTargetKey, type DbCtx, type EmbeddedFieldRow, type SqlOp } from '@/lib/db'
import { logger } from '@/lib/diagnostics'

import type { InstalledModelInfo } from './installed'
import { embedderReadDim, type EmbedderConfigResolution } from './resolve-config'
import type { EmbedderConfig } from './types'

export type DrainDeps = {
  hasActiveRun: () => boolean
  branchIdsFor: (storyId: string) => readonly string[]
  loadStaleRows: (branchIds: readonly string[]) => Promise<EmbeddedFieldRow[]>
  /** Once per pass; [] without a scan for a provider-backed story. */
  snapshotInstalled: (storyId: string) => Promise<readonly InstalledModelInfo[]>
  resolveConfig: (
    storyId: string,
    installed: readonly InstalledModelInfo[],
  ) => EmbedderConfigResolution
  /** Splits the dirty set: the rows that genuinely drifted, plus flag-clear ops
   *  for the rest (retrieval.md → Compute lifecycle). */
  revalidateRows: (
    config: EmbedderConfig,
    rows: EmbeddedFieldRow[],
  ) => Promise<{ staleRows: EmbeddedFieldRow[]; freshOps: SqlOp[] }>
  embedRows: (config: EmbedderConfig, rows: EmbeddedFieldRow[]) => Promise<SqlOp[]>
  runInTransaction: DbCtx['runInTransaction']
  /** Rows went clean — an embedded batch, or a revalidation's clears. Carries no
   *  count: the story-wide total has one owner. */
  onDrained: (storyId: string) => void
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
}

const BACKOFF_MS = [5_000, 30_000, 120_000] as const
const BATCH_SIZE = 16

const rowKey = (row: EmbeddedFieldRow): string => `${row.kind}:${row.branchId}:${row.id}`

// "Still the embedder this pass started under". The target key alone misses a
// same-model re-index at another effective dim — that writes a different vec family.
const configIdentity = (config: EmbedderConfig): string =>
  `${embeddingTargetKey(config)}@${embedderReadDim(config) ?? 'unprobed'}`

export function createDrainController(deps: DrainDeps) {
  let backoffIdx = -1
  let timer: unknown = null
  let timerStoryId: string | null = null
  let running = false
  let runningStory: string | null = null
  let stopped = false
  let pendingKickStoryId: string | null = null
  // Rows that failed alone while their batch-mates succeeded. Runtime-only and
  // per open story: a quarantine that outlived the session would silently keep a
  // row unembedded forever, so reopening the story is always a clean retry.
  const quarantined = new Set<string>()
  let lastStoryId: string | null = null
  // A batch failure only earns per-row isolation on the SECOND consecutive failing
  // pass — a provider outage fails every batch, and isolating it immediately would
  // spend BATCH_SIZE single calls per cycle discovering nothing.
  let isolateOnFailure = false

  function schedule(storyId: string, ms: number): void {
    if (timer != null) deps.clearTimer(timer)
    timerStoryId = storyId
    timer = deps.setTimer(() => void drain(storyId), ms)
  }

  function resetQuarantine(): void {
    quarantined.clear()
    isolateOnFailure = false
  }

  /**
   * Re-runs a failed batch one row at a time. Rows that fail alone are quarantined
   * ONLY if a batch-mate succeeded — if every row fails, the cause is the embedder
   * or the provider, not the content, and quarantining the batch would strand rows
   * that are perfectly embeddable. Returns how many rows are still undrained.
   */
  async function isolateBatch(
    storyId: string,
    config: EmbedderConfig,
    batch: EmbeddedFieldRow[],
  ): Promise<number> {
    const failed: EmbeddedFieldRow[] = []
    for (const [i, row] of batch.entries()) {
      // A teardown mid-isolation leaves the rest undrained, but still flagged.
      if (stopped) return failed.length + (batch.length - i)
      try {
        const ops = await deps.embedRows(config, [row])
        await deps.runInTransaction(ops)
        deps.onDrained(storyId)
      } catch {
        failed.push(row)
      }
    }
    if (failed.length > 0 && failed.length < batch.length) {
      for (const row of failed) quarantined.add(rowKey(row))
      logger.warn('embedder.drain_rows_quarantined', {
        storyId,
        rows: failed.map(rowKey),
      })
    }
    return failed.length
  }

  function stillServedBy(
    storyId: string,
    installed: readonly InstalledModelInfo[],
    servedBy: string,
  ): boolean {
    const current = deps.resolveConfig(storyId, installed)
    return current.ok && configIdentity(current.config) === servedBy
  }

  // The window a commit may still land in. Named once so the positive and negated
  // readings below cannot drift apart.
  function stillOursToWrite(
    storyId: string,
    installed: readonly InstalledModelInfo[],
    servedBy: string,
  ): boolean {
    return !stopped && !deps.hasActiveRun() && stillServedBy(storyId, installed, servedBy)
  }

  async function drain(storyId: string): Promise<void> {
    timer = null
    timerStoryId = null
    if (stopped || running || deps.hasActiveRun()) return
    running = true
    runningStory = storyId
    try {
      // The pass's one listing: every later check resolves against it synchronously, so no
      // scan sits between a check and the commit it guards.
      const installed = await deps.snapshotInstalled(storyId)
      const branchIds = deps.branchIdsFor(storyId)
      const resolution = deps.resolveConfig(storyId, installed)
      if (!resolution.ok) return // unconfigured is not an error here
      if (storyId !== lastStoryId) {
        lastStoryId = storyId
        resetQuarantine()
      }
      const loaded = (await deps.loadStaleRows(branchIds)).filter(
        (row) => !quarantined.has(rowKey(row)),
      )
      const servedBy = configIdentity(resolution.config)
      const { staleRows: rows, freshOps } = await deps.revalidateRows(resolution.config, loaded)
      // Own commit ahead of the batches: a matching stored vector justifies the
      // clear regardless, and an all-fresh pass runs no batch that would report it.
      // Re-checked like the batches — a swap mid-revalidation strands the clears.
      if (freshOps.length > 0 && stillOursToWrite(storyId, installed, servedBy)) {
        await deps.runInTransaction(freshOps)
        deps.onDrained(storyId)
      }
      let failedRows = 0
      let firstError: string | null = null

      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        // Per batch, not just at entry: a torn-down controller must stop draining,
        // and a mid-drain swap would clear flags its phase-2 flip then deletes.
        // By identity, not `.ok` — a swap can settle mid-pass and resolve ok again.
        if (!stillOursToWrite(storyId, installed, servedBy)) return
        const batch = rows.slice(i, i + BATCH_SIZE)
        try {
          const ops = await deps.embedRows(resolution.config, batch)
          await deps.runInTransaction(ops)
        } catch (error) {
          // Per batch, not per pass: one un-embeddable row must not block the rows
          // behind it. Failed rows keep embedding_stale = 1 and retry next pass.
          firstError ??= error instanceof Error ? error.message : String(error)
          failedRows += isolateOnFailure
            ? await isolateBatch(storyId, resolution.config, batch)
            : batch.length
          continue
        }
        // Outside the try: a throwing sink must not mark a committed batch failed.
        deps.onDrained(storyId)
      }

      if (failedRows === 0) {
        backoffIdx = -1 // full success resets backoff
        isolateOnFailure = false
        return
      }
      // Next failing pass isolates: one clean retry has already been spent, so a
      // still-failing batch is worth the per-row calls to find what is at fault.
      isolateOnFailure = true
      // warn, not debug: a story stuck in backoff leaves no other trace. Canon puts
      // user-facing embed errors on the blocking sync stage, not here.
      logger.warn('embedder.drain_batches_failed', {
        storyId,
        failedRows,
        totalRows: rows.length,
        error: firstError,
      })
      backoffIdx = Math.min(backoffIdx + 1, BACKOFF_MS.length - 1)
      if (!stopped) schedule(storyId, BACKOFF_MS[backoffIdx])
    } catch (error) {
      // Reaching here means the pass itself failed (row load, config), not one
      // batch — nothing was drained, so it is a plain backoff-and-retry.
      logger.warn('embedder.drain_failed', {
        storyId,
        error: error instanceof Error ? error.message : String(error),
      })
      backoffIdx = Math.min(backoffIdx + 1, BACKOFF_MS.length - 1)
      // A stop() mid-flight must not re-arm a zombie retry loop on the dead controller.
      if (!stopped) schedule(storyId, BACKOFF_MS[backoffIdx])
    } finally {
      running = false
      runningStory = null
      if (!stopped && pendingKickStoryId != null) {
        const storyId = pendingKickStoryId
        pendingKickStoryId = null
        schedule(storyId, 0)
      }
    }
  }

  return {
    noteIdle(storyId: string): void {
      // A retry already armed for THIS story outranks an idle note: replacing it
      // would retry a failing embedder at the idle cadence rather than the
      // backoff ladder. Another story's timer never blocks this one — it drains
      // a story nobody has open, and resolveConfig rejects it on arrival.
      if (running || (timer != null && timerStoryId === storyId)) return
      schedule(storyId, 0)
    },
    kick(storyId: string): void {
      backoffIdx = -1
      // An explicit kick (embedder recovered, model downloaded) is the signal that
      // the reason a row failed may be gone, so nothing stays quarantined.
      resetQuarantine()
      if (running) pendingKickStoryId = storyId
      else schedule(storyId, 0)
    },
    stop(): void {
      stopped = true
      pendingKickStoryId = null
      if (timer != null) deps.clearTimer(timer)
      timer = null
      timerStoryId = null
    },
    /** The story the running pass is for, from its first await until it settles; else null. */
    runningStoryId(): string | null {
      return runningStory
    },
    /** Stopped with no pass left running: it never runs a pass again. */
    isRetired(): boolean {
      return stopped && !running
    },
  }
}
