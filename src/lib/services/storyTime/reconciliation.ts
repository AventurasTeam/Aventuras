/**
 * Turning a reconciliation into the writes that commit with it.
 *
 * Reconciling is not only entry times: chapter spans covering those entries are copies that go
 * stale, and a range reaching the end of the branch moves the story clock. All of it lands
 * together or not at all.
 */

import type { Chapter, Checkpoint, StoryEntry, TimeAnchor, TimeTracker } from '#lib/types/index.ts'
import { statement, type DbStatement } from '#lib/services/dbStatement.ts'
import type { ReconciledTime } from './reconcile'
import type { Boundary } from './boundaries'
import { toMinutes } from './minutes'

export interface ChapterSpanUpdate {
  chapterId: string
  startTime: TimeTracker | null
  endTime: TimeTracker | null
}

export interface CheckpointClockUpdate {
  checkpointId: string
  timeTracker: TimeTracker
}

export interface SnapshotClockUpdate {
  entryId: string
  timeTracker: TimeTracker
}

export interface ReconciliationPlan {
  times: ReconciledTime[]
  chapterSpans: ChapterSpanUpdate[]
  /**
   * The story clock afterwards, or null to leave it alone.
   *
   * Only a range that reaches the branch's last entry moves it. An interior range makes no
   * claim about where the story now stands, and writing the clock anyway would discard a
   * clock-only adjustment the reader had not yet committed by continuing the story.
   */
  clock: TimeTracker | null
  /**
   * Checkpoints taken at a rewritten entry, reseeded with that entry's new ending.
   *
   * A checkpoint holds the clock a branch forked there will be seeded with, read at the fork
   * rather than at the range, so leaving it would open that branch on the old time.
   */
  checkpointClocks: CheckpointClockUpdate[]
  /**
   * World-state snapshots taken at a rewritten entry, given that entry's new ending. They are
   * kept: past states are rebuilt from them, and a closing one shows a run was tracked.
   */
  snapshotClocks: SnapshotClockUpdate[]
  /** Anchors the reader edited for this reconciliation, stored with it and nothing more. */
  anchors: TimeAnchor[]
}

export interface PlanReconciliationInput {
  /** Every entry on the branch, in story order. */
  entries: StoryEntry[]
  chapters: Chapter[]
  /** The reconciliation's output for the entries inside the range. */
  times: ReconciledTime[]
  checkpoints?: Checkpoint[]
  anchors?: TimeAnchor[]
}

export function planReconciliation(input: PlanReconciliationInput): ReconciliationPlan {
  const { entries, chapters, times, checkpoints = [], anchors = [] } = input
  const reconciled = new Map(times.map((time) => [time.entryId, time]))

  const startOf = (entry: StoryEntry) =>
    reconciled.get(entry.id)?.start ?? entry.metadata?.timeStart ?? null
  const endOf = (entry: StoryEntry) =>
    reconciled.get(entry.id)?.end ?? entry.metadata?.timeEnd ?? null

  const indexById = new Map(entries.map((entry, index) => [entry.id, index]))
  const reconciledIndices = times
    .map((time) => indexById.get(time.entryId))
    .filter((index): index is number => index !== undefined)
  const firstReconciled = Math.min(...reconciledIndices)
  const lastReconciled = Math.max(...reconciledIndices)

  const chapterSpans: ChapterSpanUpdate[] = []
  for (const chapter of chapters) {
    const from = indexById.get(chapter.startEntryId)
    const to = indexById.get(chapter.endEntryId)
    if (from === undefined || to === undefined) continue
    if (to < firstReconciled || from > lastReconciled) continue

    chapterSpans.push({
      chapterId: chapter.id,
      startTime: startOf(entries[from]),
      endTime: endOf(entries[to]),
    })
  }

  const reachesEnd = lastReconciled === entries.length - 1
  const clock = reachesEnd ? (times[times.length - 1]?.end ?? null) : null

  // A checkpoint's clock is a copy of the ending of the entry it was taken at, so every rewritten
  // entry takes its checkpoints with it. A copy left behind is what a branch forked there opens on.
  const checkpointClocks: CheckpointClockUpdate[] = checkpoints
    .filter((checkpoint) => reconciled.has(checkpoint.lastEntryId))
    .map((checkpoint) => ({
      checkpointId: checkpoint.id,
      timeTracker: reconciled.get(checkpoint.lastEntryId)!.end,
    }))

  return {
    times,
    chapterSpans,
    clock,
    checkpointClocks,
    snapshotClocks: times.map((time) => ({ entryId: time.entryId, timeTracker: time.end })),
    anchors,
  }
}

/**
 * What a preview was computed from.
 *
 * Compared before applying, so generation, a deletion, an anchor edit or a branch switch
 * cannot land a reconciliation against figures that have moved. The boundary ids inside the range are
 * part of it: a boundary appearing there makes the selection invalid even though both endpoints
 * still resolve unchanged, because a range may not span one.
 */
export function fingerprintPreview(input: {
  storyId: string
  branchId: string | null
  from: Boundary
  to: Boundary
  rangeEntries: StoryEntry[]
  boundaryEntryIds: string[]
  /** The endpoints' anchors: an edited one is written whole, so its note must not have moved. */
  endpointAnchors?: { from?: TimeAnchor; to?: TimeAnchor }
}): string {
  const { storyId, branchId, from, to, rangeEntries, boundaryEntryIds, endpointAnchors } = input
  const stamp = (time: TimeTracker | null) => (time ? String(toMinutes(time)) : 'none')
  const inRange = new Set(rangeEntries.map((entry) => entry.id))

  return JSON.stringify({
    storyId,
    branchId,
    from: [from.entryId, stamp(from.time)],
    to: [to.entryId, stamp(to.time)],
    entries: rangeEntries.map((entry) => [entry.id, stamp(entry.metadata?.timeEnd ?? null)]),
    // Excludes the later boundary, which is a boundary by definition: it bounds the range
    // rather than sitting inside it.
    boundariesInside: boundaryEntryIds.filter((id) => inRange.has(id) && id !== to.entryId).sort(),
    anchors: [endpointAnchors?.from, endpointAnchors?.to].map((anchor) =>
      anchor ? [anchor.id, anchor.note] : null,
    ),
  })
}

export interface ReconciliationWriteDeps {
  /** Runs every statement as one unit, or none of them. */
  transaction: (statements: DbStatement[]) => Promise<unknown>
  /** In-memory state, published only after the commit succeeds. */
  publish: (plan: ReconciliationPlan) => void
}

/** Storing an anchor, replacing any the entry already carries. */
export function timeAnchorUpsert(anchor: TimeAnchor): DbStatement {
  return statement(
    `INSERT INTO story_time_anchors (id, story_id, entry_id, asserted_time, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(entry_id) DO UPDATE SET asserted_time = excluded.asserted_time, note = excluded.note`,
    [
      anchor.id,
      anchor.storyId,
      anchor.entryId,
      JSON.stringify(anchor.assertedTime),
      anchor.note,
      anchor.createdAt,
    ],
  )
}

/** The statements a plan writes, in the order they are applied. */
export function reconciliationStatements(
  plan: ReconciliationPlan,
  entries: StoryEntry[],
): DbStatement[] {
  const metadataById = new Map(entries.map((entry) => [entry.id, entry.metadata ?? {}]))
  const statements: DbStatement[] = []

  for (const time of plan.times) {
    const metadata = { ...metadataById.get(time.entryId), timeStart: time.start, timeEnd: time.end }
    statements.push(
      statement('UPDATE story_entries SET metadata = ? WHERE id = ?', [
        JSON.stringify(metadata),
        time.entryId,
      ]),
    )
  }

  for (const anchor of plan.anchors) statements.push(timeAnchorUpsert(anchor))

  for (const span of plan.chapterSpans) {
    statements.push(
      statement('UPDATE story_chapters SET start_time = ?, end_time = ? WHERE id = ?', [
        span.startTime ? JSON.stringify(span.startTime) : null,
        span.endTime ? JSON.stringify(span.endTime) : null,
        span.chapterId,
      ]),
    )
  }

  for (const update of plan.checkpointClocks) {
    statements.push(
      statement('UPDATE story_checkpoints SET time_tracker_snapshot = ? WHERE id = ?', [
        JSON.stringify(update.timeTracker),
        update.checkpointId,
      ]),
    )
  }

  // One statement per chunk, touching only the entries that have a snapshot.
  for (let i = 0; i < plan.snapshotClocks.length; i += 300) {
    const chunk = plan.snapshotClocks.slice(i, i + 300)
    statements.push(
      statement(
        `UPDATE story_world_state_snapshots SET time_tracker_snapshot = CASE entry_id
              ${chunk.map(() => 'WHEN ? THEN ?').join(' ')} END
            WHERE entry_id IN (${chunk.map(() => '?').join(', ')})`,
        [
          ...chunk.flatMap((u) => [u.entryId, JSON.stringify(u.timeTracker)]),
          ...chunk.map((u) => u.entryId),
        ],
      ),
    )
  }

  if (plan.clock) {
    statements.push(
      statement(
        'UPDATE stories SET time_tracker = ? WHERE id = (SELECT story_id FROM story_entries WHERE id = ?)',
        [JSON.stringify(plan.clock), plan.times[plan.times.length - 1].entryId],
      ),
    )
  }

  return statements
}

/** Commit a plan. Nothing is published unless every statement lands. */
export async function applyReconciliation(
  plan: ReconciliationPlan,
  entries: StoryEntry[],
  deps: ReconciliationWriteDeps,
): Promise<void> {
  await deps.transaction(reconciliationStatements(plan, entries))
  deps.publish(plan)
}
