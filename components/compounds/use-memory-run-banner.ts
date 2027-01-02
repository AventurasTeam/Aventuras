import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import { closeTaskLabel } from '@/lib/history'
import { t } from '@/lib/i18n'
import {
  CHAPTER_CLOSE_KIND,
  CHAPTER_SUMMARY_REGEN_KIND,
  chapterSummaryRegenInputs,
  CLOSE_PHASE,
  type PipelineKind,
} from '@/lib/pipeline'
import {
  awaitRunTerminal,
  chapterOverlaysStore,
  chaptersStore,
  currentStoryStore,
  generationStore,
  interruptMemoryRuns,
  selectBannerRun,
  useCloseResultChapter,
  type CloseResult,
  type RunState,
  type StoreChapter,
} from '@/lib/stores'

export type MemoryRunBannerState =
  | { kind: 'run'; label: string; onCancel: () => void }
  | {
      kind: 'closed'
      tone: 'info' | 'warning'
      label: string
      onReview: () => void
      onDismiss: () => void
    }

/**
 * C6: a close's banner label; in `agent` it names the task last started. The run keeps
 * `closeProgress` to its end; the label stops reading it at `report`. Under Send each label
 * says the wait is for the user's turn, the only place it says so on phone. A re-run names its
 * reversal; its boundary and metadata neither choose an end nor write a summary.
 */
export function closeBannerLabel(
  run: Pick<RunState, 'beforeTurn' | 'currentPhase' | 'closeProgress' | 'interruptible'>,
): string {
  if (run.interruptible === 'rerun') {
    if (run.currentPhase === CLOSE_PHASE.reversal) return t('chrome.memoryBanner.closingReversal')
    if (run.currentPhase === CLOSE_PHASE.boundary || run.currentPhase === CLOSE_PHASE.metadata)
      return t('chrome.memoryBanner.closing')
  }
  const turn = run.beforeTurn
  switch (run.currentPhase) {
    case CLOSE_PHASE.boundary:
      return t(
        turn ? 'chrome.memoryBanner.beforeTurnBoundary' : 'chrome.memoryBanner.closingBoundary',
      )
    // A close's reversal returns at once, so the metadata label stands through it.
    case CLOSE_PHASE.metadata:
    case CLOSE_PHASE.reversal:
      return t(
        turn ? 'chrome.memoryBanner.beforeTurnMetadata' : 'chrome.memoryBanner.closingMetadata',
      )
    case CLOSE_PHASE.agent: {
      const progress = run.closeProgress
      if (progress == null)
        return t(turn ? 'chrome.memoryBanner.beforeTurnAgent' : 'chrome.memoryBanner.closingAgent')
      return t(turn ? 'chrome.memoryBanner.beforeTurnTask' : 'chrome.memoryBanner.closingTask', {
        index: progress.index,
        total: progress.total,
        task: closeTaskLabel(progress.task),
      })
    }
    case CLOSE_PHASE.report:
      return t(turn ? 'chrome.memoryBanner.beforeTurnReport' : 'chrome.memoryBanner.closingReport')
    default:
      return t(turn ? 'chrome.memoryBanner.closingBeforeTurn' : 'chrome.memoryBanner.closing')
  }
}

/** Over parts it names the call last started; the merge's label stands to the run's end. */
function summaryRegenLabel(run: RunState, chapter: StoreChapter | undefined): string | null {
  if (chapter == null) return null
  const number = chapter.sequenceNumber
  if (run.metadataProgress == null) return t('chrome.memoryBanner.regenerating', { number })
  const { part, total, stage } = run.metadataProgress
  return stage === 'merge'
    ? t('chrome.memoryBanner.regeneratingMerge', { number })
    : t('chrome.memoryBanner.regeneratingPart', { number, part, total })
}

/** The kinds `selectBannerRun` gives the banner. */
type BannerKind = Exclude<PipelineKind, 'per-turn' | 'suggestion-refresh'>

type BannerLabel = (run: RunState, regenChapter: StoreChapter | undefined) => string | null

const BANNER_LABEL: Record<string, BannerLabel | undefined> = {
  [PERIODIC_CLASSIFIER_KIND]: (run) =>
    run.beforeTurn
      ? t('chrome.memoryBanner.updatingBeforeTurn')
      : t('chrome.memoryBanner.updating'),
  [CHAPTER_CLOSE_KIND]: closeBannerLabel,
  [CHAPTER_SUMMARY_REGEN_KIND]: summaryRegenLabel,
} satisfies Record<BannerKind, BannerLabel>

function bannerLabel(run: RunState, regenChapter: StoreChapter | undefined): string | null {
  return BANNER_LABEL[run.kind]?.(run, regenChapter) ?? null
}

function closedLabel(
  result: CloseResult,
  chapter: Pick<StoreChapter, 'title' | 'sequenceNumber'>,
): string {
  if (result.rerun) return t('chrome.closeResult.rerun', { number: chapter.sequenceNumber })
  return result.stoppedTasks === 0
    ? t('chrome.closeResult.closed', { title: chapter.title })
    : t('chrome.closeResult.stopped', { count: result.stoppedTasks })
}

/**
 * The open branch's running pass, close, re-run or summary regeneration (Cancel defers a pass or
 * close to the next Send, the other two nothing); else its last close or re-run of this open until
 * reviewed, dismissed or reversed, only while that chapter is the latest.
 */
export function useMemoryRunBanner(): MemoryRunBannerState | null {
  const branchId = currentStoryStore.useCurrentStory((open) => open?.branchId ?? null)
  // selectBannerRun returns the stored run, so this selector is stable between writes.
  const run = generationStore.useGeneration((s) =>
    branchId == null ? undefined : selectBannerRun(s.txState, { branchId }),
  )
  const regenChapter = chaptersStore.useById(
    branchId,
    chapterSummaryRegenInputs(run?.inputs)?.chapterId ?? '',
  )
  const openSeq = currentStoryStore.useOpenSeq()
  const result = chapterOverlaysStore.useOverlays((s) => s.closeResult)
  const held = useCloseResultChapter(result, { branchId, openSeq })
  const latestChapter = chaptersStore.useChapters(branchId, chaptersStore.selectLatest)

  const label = run == null ? null : bannerLabel(run, regenChapter)
  if (run != null && label != null) {
    const { kind, branchId: runBranchId, interruptible } = run
    return {
      kind: 'run',
      label,
      // interruptMemoryRuns passes over a run that isn't interruptible, so it would end nothing.
      onCancel: () =>
        void (interruptible
          ? interruptMemoryRuns(runBranchId)
          : awaitRunTerminal(kind, runBranchId, 'cancel')),
    }
  }

  if (result == null || held == null || held.id !== latestChapter?.id) return null
  const { branchId: resultBranchId, chapterId, stoppedTasks } = result
  const clear = () => chapterOverlaysStore.clearCloseResult()
  return {
    kind: 'closed',
    tone: stoppedTasks === 0 ? 'info' : 'warning',
    label: closedLabel(result, held),
    onReview: () => {
      if (chapterOverlaysStore.openReviewWindow({ branchId: resultBranchId, chapterId })) clear()
    },
    onDismiss: clear,
  }
}
