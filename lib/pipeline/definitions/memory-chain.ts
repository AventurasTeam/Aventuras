import { and, eq, gt, lte, ne, sql } from 'drizzle-orm'

import { CHAPTER_CLOSE_KIND, chapterProgressOf, isCloseOwed } from '@/lib/chapters'
import { idleStatus, PERIODIC_CLASSIFIER_KIND, shouldCadenceFire } from '@/lib/classifier'
import {
  branches,
  chapters,
  openRegionSeries,
  storyEntries,
  type ClassifierStatus,
  type DbCtx,
  type StorySettings,
} from '@/lib/db'
import {
  currentStoryStore,
  generationStore,
  type OpenStory,
  type RunState,
  type TxState,
} from '@/lib/stores'

/** RejectedStart.blockedBy for a branch held `running` (classifier.md → Failure policy). */
export const CLASSIFIER_HELD = 'classifier-held'

/** A pass's `RunCtx.inputs`; `alone` (Retry, Run now) chains nothing after it. */
export type PassInputs = { alone?: true }

export function passStartedAlone(run: Pick<RunState, 'inputs'>): boolean {
  const { inputs } = run
  return typeof inputs === 'object' && inputs !== null && (inputs as PassInputs).alone === true
}

/**
 * Classifiable entries past the watermark — the cadence's input. Counts rows, not position deltas:
 * `system` entries occupy positions but are filtered from the window, so a delta fires it early.
 */
export async function unprocessedEntryCount(
  branchId: string,
  processedThrough: number | null,
  ctx: Pick<DbCtx, 'db'>,
): Promise<number> {
  const [row] = await ctx.db
    .select({ n: sql<number>`COUNT(*)` })
    .from(storyEntries)
    .where(
      and(
        eq(storyEntries.branchId, branchId),
        gt(storyEntries.position, processedThrough ?? 0),
        ne(storyEntries.kind, 'system'),
      ),
    )
  return row?.n ?? 0
}

/**
 * A re-run's catch-up count (generation-pipeline.md → chainsTo on predecessor): classifiable
 * entries past the watermark through the chapter's end entry; 0 for a chapter not found.
 */
export async function unprocessedThroughChapter(
  branchId: string,
  chapterId: string,
  processedThrough: number | null,
  ctx: Pick<DbCtx, 'db'>,
): Promise<number> {
  const [end] = await ctx.db
    .select({ position: storyEntries.position })
    .from(chapters)
    .innerJoin(
      storyEntries,
      and(eq(storyEntries.branchId, chapters.branchId), eq(storyEntries.id, chapters.endEntryId)),
    )
    // chapters' primary key is (branch_id, id): a fork copies chapter ids.
    .where(and(eq(chapters.branchId, branchId), eq(chapters.id, chapterId)))
  if (!end) return 0
  const [row] = await ctx.db
    .select({ n: sql<number>`COUNT(*)` })
    .from(storyEntries)
    .where(
      and(
        eq(storyEntries.branchId, branchId),
        gt(storyEntries.position, processedThrough ?? 0),
        lte(storyEntries.position, end.position),
        ne(storyEntries.kind, 'system'),
      ),
    )
  return row?.n ?? 0
}

export async function readClassifierStatus(
  branchId: string,
  ctx: Pick<DbCtx, 'db'>,
): Promise<ClassifierStatus> {
  const [row] = await ctx.db
    .select({ classifierStatus: branches.classifierStatus })
    .from(branches)
    .where(eq(branches.id, branchId))
  return row?.classifierStatus ?? idleStatus()
}

/** A periodic-classifier run of this process on the branch. */
export function passLiveIn(txState: Pick<TxState, 'runs'>, branchId: string): boolean {
  for (const run of txState.runs.values())
    if (run.kind === PERIODIC_CLASSIFIER_KIND && run.branchId === branchId) return true
  return false
}

/** A persisted `running` with no pass of this process on the branch: a pass left unfinished. */
export async function isClassifierHeld(branchId: string, ctx: Pick<DbCtx, 'db'>): Promise<boolean> {
  // Checked on both sides of the read: a pass live at either one is what wrote `running`.
  if (passLiveIn(generationStore.getTxState(), branchId)) return false
  const status = await readClassifierStatus(branchId, ctx)
  return status.state === 'running' && !passLiveIn(generationStore.getTxState(), branchId)
}

/** What Send runs before its turn: `'pass'` starts a chain that may end in the close. */
export type OwedWork = 'held' | 'pass' | 'close' | null

export type OwedWorkRead =
  /** Null: a held branch's close isn't read. */
  | { work: 'held'; closeOwed: null }
  | { work: 'pass'; closeOwed: boolean }
  | { work: 'close'; closeOwed: true }
  | { work: null; closeOwed: false }

/** Every setting the owed read turns on, so a screen can key its read by them all. */
export type OwedWorkSettings = Pick<
  StorySettings,
  'classifierCadence' | 'chapterAutoClose' | 'chapterTokenThreshold'
>
type OwedWorkStory = { branchId: string; settings: OwedWorkSettings }

function passDeferred(branchId: string): boolean {
  return generationStore.getTxState().deferred.get(branchId)?.pass === true
}

/**
 * Send's decision under the given settings: held first; a deferred pass, close catch-up or cadence
 * owes a pass; an owed close with nothing to catch up, the close. Reads only, open story or not.
 * What refuses the Send itself (a missing lead, a re-run's hold, a pending swap) is its caller's.
 */
export async function owedWorkOn(
  story: OwedWorkStory,
  ctx: Pick<DbCtx, 'db'>,
): Promise<OwedWorkRead> {
  const { branchId, settings } = story
  if (await isClassifierHeld(branchId, ctx)) return { work: 'held', closeOwed: null }
  const deferred = passDeferred(branchId)
  const owesClose = await closeOwed(story, ctx)
  const status = await readClassifierStatus(branchId, ctx)
  const unprocessed = await unprocessedEntryCount(branchId, status.processedThrough, ctx)
  if (deferred || (owesClose && unprocessed > 0)) return { work: 'pass', closeOwed: owesClose }
  if (owesClose) return { work: 'close', closeOwed: true }
  const cadence = settings.classifierCadence
  return shouldCadenceFire({ status, unprocessedEntries: unprocessed, cadence })
    ? { work: 'pass', closeOwed: false }
    : { work: null, closeOwed: false }
}

/**
 * Send's check: `owedWorkOn` for the open story's branch, dropping a stale close record. Cadence
 * and close read the open story's settings, so off its branch only a deferred pass owes.
 */
export async function owedWorkAtSend(branchId: string, ctx: DbCtx): Promise<OwedWork> {
  const open = currentStoryStore.getCurrentStory()
  if (open?.branchId !== branchId) {
    if (await isClassifierHeld(branchId, ctx)) return 'held'
    return passDeferred(branchId) ? 'pass' : null
  }
  const { work, closeOwed: owesClose } = await owedWorkOn(open, ctx)
  // No close is owed any more, so an interrupted close's record has nothing left to run.
  if (owesClose === false) generationStore.clearDeferredClose(branchId)
  return work
}

export type ClassifierPanelRead = {
  status: ClassifierStatus
  /** Classifiable entries past `status.processedThrough`. */
  waiting: number
  work: OwedWork
}

/** What the Classifier panel shows, for a branch whose story may not be open. Reads only. */
export async function readClassifierPanel(
  story: OwedWorkStory,
  ctx: Pick<DbCtx, 'db'>,
): Promise<ClassifierPanelRead> {
  const { work } = await owedWorkOn(story, ctx)
  const status = await readClassifierStatus(story.branchId, ctx)
  const waiting = await unprocessedEntryCount(story.branchId, status.processedThrough, ctx)
  return { status, waiting, work }
}

/**
 * A manual pick, else the open region at the threshold with auto-close on and a reply to end on
 * (C5, C10). Read fresh each time, so a rollback below the threshold owes nothing.
 */
export async function closeOwed(story: OwedWorkStory, ctx: Pick<DbCtx, 'db'>): Promise<boolean> {
  const manualPending = generationStore.getTxState().pendingClose.has(story.branchId)
  const autoClose = story.settings.chapterAutoClose
  // The region decides nothing with a pick pending or auto-close off, so it isn't read then.
  const series = manualPending || !autoClose ? [] : await openRegionSeries(story.branchId, ctx)
  return isCloseOwed(
    chapterProgressOf(series, story.settings.chapterTokenThreshold),
    autoClose,
    manualPending,
  )
}

// The run's story while it is open on the run's branch: whose settings every chain read uses.
function openStoryOf(run: Pick<RunState, 'storyId' | 'branchId'>): OpenStory | null {
  const open = currentStoryStore.getCurrentStory()
  return open != null && open.storyId === run.storyId && open.branchId === run.branchId
    ? open
    : null
}

type MemoryRunKind = typeof PERIODIC_CLASSIFIER_KIND | typeof CHAPTER_CLOSE_KIND

// `owesClose` is read after the held check, so `nextMemoryRun` never scans a held branch's region.
async function memoryRunOn(
  open: OpenStory,
  ctx: DbCtx,
  owesClose: () => Promise<boolean>,
): Promise<MemoryRunKind | null> {
  const status = await readClassifierStatus(open.branchId, ctx)
  // A pass left `running` holds the branch: nothing builds on its writes until boot resets it.
  // A committing pass wrote its status in its phase, so its own chain never reads `running` here.
  if (status.state === 'running') return null
  // A re-run catches up through its chapter's end only; none starts while a close is owed.
  const rerun = generationStore.getTxState().pendingRerun.get(open.branchId)
  if (rerun) {
    const behind = await unprocessedThroughChapter(
      open.branchId,
      rerun.chapterId,
      status.processedThrough,
      ctx,
    )
    return behind > 0 ? PERIODIC_CLASSIFIER_KIND : CHAPTER_CLOSE_KIND
  }
  const unprocessed = await unprocessedEntryCount(open.branchId, status.processedThrough, ctx)
  if (await owesClose()) return unprocessed > 0 ? PERIODIC_CLASSIFIER_KIND : CHAPTER_CLOSE_KIND
  const cadence = open.settings.classifierCadence
  return shouldCadenceFire({ status, unprocessedEntries: unprocessed, cadence })
    ? PERIODIC_CLASSIFIER_KIND
    : null
}

/**
 * The memory run a commit chains (generation-pipeline.md → chainsTo on predecessor). Awaited under
 * the committing run's gate, so no writer moves the count, status or region before the successor.
 */
export async function nextMemoryRun(run: RunState, ctx: DbCtx): Promise<MemoryRunKind | null> {
  const open = openStoryOf(run)
  if (open == null) return null
  return memoryRunOn(open, ctx, () => closeOwed(open, ctx))
}

/**
 * per-turn's `chainsTo`. Interrupted work waits for the next Send, so a regenerated reply doesn't
 * bring it straight back; a Send's own chain reads past the record.
 */
export async function perTurnChainsTo(run: RunState, ctx: DbCtx): Promise<MemoryRunKind | null> {
  if (generationStore.getTxState().deferred.has(run.branchId)) return null
  return nextMemoryRun(run, ctx)
}

/**
 * The pass's `chainsTo`: passes chain catch-up passes and the close only while a close is owed or
 * a re-run holds the branch.
 */
export async function passChainsTo(run: RunState, ctx: DbCtx): Promise<MemoryRunKind | null> {
  if (passStartedAlone(run)) return null
  const open = openStoryOf(run)
  if (open == null) return null
  const catchingUp =
    generationStore.getTxState().pendingRerun.has(open.branchId) || (await closeOwed(open, ctx))
  return catchingUp ? memoryRunOn(open, ctx, async () => true) : null
}
