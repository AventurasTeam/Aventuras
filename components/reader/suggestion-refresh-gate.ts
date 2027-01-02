import { generationGateReason } from '@/components/story-settings/generation-run'
import { CHAPTER_CLOSE_RERUN, CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
import {
  isBranchHeld,
  isHeadReversalBlocked,
  refreshHeldByRerun,
  RERUN_HELD,
  type RunState,
  type TxState,
} from '@/lib/stores'

const isSummaryRegen = (run: RunState) => run.kind === CHAPTER_SUMMARY_REGEN_KIND

/**
 * The ⟳ tap's synchronous guard: the orchestrator admits a refresh during a prose reversal or a
 * pending Send and the strip disables a frame late, so the tap checks both, and a re-run's chain.
 */
export function suggestionRefreshBlocked(
  txState: TxState,
  branchId: string,
  dispatchInFlight: boolean,
): boolean {
  return (
    dispatchInFlight ||
    isHeadReversalBlocked(txState, branchId) ||
    refreshHeldByRerun(txState, branchId)
  )
}

/**
 * Why ⟳ alone is held: a re-run's chain, catch-up pass included, or its branch held until restart,
 * since a refresh's chip delta would sit above the re-run's floor and its undo would undo the
 * close; or a summary regeneration, on any branch, which blocks a refresh. Chip taps write nothing.
 */
export function suggestionRefreshHoldReason(
  txState: TxState,
  branchId: string,
): string | undefined {
  if (isBranchHeld(txState, branchId)) return generationGateReason(true, RERUN_HELD)
  if (refreshHeldByRerun(txState, branchId)) return generationGateReason(true, CHAPTER_CLOSE_RERUN)
  return [...txState.runs.values()].some(isSummaryRegen)
    ? generationGateReason(true, CHAPTER_SUMMARY_REGEN_KIND)
    : undefined
}

/**
 * Whether the whole strip locks and spins: whatever holds the head reversals, but for a summary
 * regeneration, which replaces no chips and holds ⟳ alone through `suggestionRefreshHoldReason`.
 */
export function suggestionStripLocked(
  txState: TxState,
  branchId: string,
  dispatchInFlight: boolean,
): boolean {
  const runs = new Map([...txState.runs].filter(([, run]) => !isSummaryRegen(run)))
  return dispatchInFlight || isHeadReversalBlocked({ ...txState, runs }, branchId)
}
