import { CHAPTER_CLOSE_KIND, CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import { t } from '@/lib/i18n'
import {
  PER_TURN_KIND,
  type BootRecoveryReport,
  type RecoveredRun,
  type RecoveryFailure,
} from '@/lib/pipeline'

export type RecoveryStoryNames = Readonly<Record<string, string>>

function runLine(kind: string, storyName: string | undefined): string {
  switch (kind) {
    case PER_TURN_KIND:
      return storyName
        ? t('crashRecovery.perTurnNamed', { storyName })
        : t('crashRecovery.perTurnUnnamed')
    case CHAPTER_CLOSE_KIND:
      return storyName
        ? t('crashRecovery.chapterCloseNamed', { storyName })
        : t('crashRecovery.chapterCloseUnnamed')
    case CHAPTER_SUMMARY_REGEN_KIND:
      return storyName
        ? t('crashRecovery.chapterSummaryRegenNamed', { storyName })
        : t('crashRecovery.chapterSummaryRegenUnnamed')
    case PERIODIC_CLASSIFIER_KIND:
      return storyName
        ? t('crashRecovery.periodicClassifierNamed', { storyName })
        : t('crashRecovery.periodicClassifierUnnamed')
    default:
      return storyName
        ? t('crashRecovery.genericNamed', { storyName })
        : t('crashRecovery.genericUnnamed')
  }
}

// generation-pipeline.md → Recovery modal: a re-run whose journal couldn't be written back says so,
// whether the run reversed cleanly or only its store sync failed.
const withCloseUndone = (line: string, closeUndone: true | undefined): string =>
  closeUndone ? `${line} ${t('crashRecovery.closeUndone')}` : line

function formatRun(run: RecoveredRun, storyName: string | undefined): string {
  return withCloseUndone(runLine(run.kind, storyName), run.closeUndone)
}

function formatFailure(
  failure: RecoveryFailure,
  storyName: string | undefined,
  isHeld: (storyId: string | null) => boolean,
): string {
  // Only its store sync failed: the run reversed, and the story's next open hydrates fresh.
  if (failure.committed)
    return withCloseUndone(runLine(failure.kind, storyName), failure.closeUndone)
  return failureLine(failure, storyName, isHeld)
}

// A pass failure holds its branch only while the boot left the branch `running` (Send refuses until
// a later boot frees it), so the copy promises a stop only then. An integrity refusal recurs every
// boot: no retry.
function failureLine(
  failure: RecoveryFailure,
  storyName: string | undefined,
  isHeld: (storyId: string | null) => boolean,
): string {
  const held = failure.kind === PERIODIC_CLASSIFIER_KIND && isHeld(failure.storyId)
  const refused = failure.refusal !== null
  if (held && refused)
    return storyName
      ? t('crashRecovery.branchHeldRefusedNamed', { storyName })
      : t('crashRecovery.branchHeldRefusedUnnamed')
  if (held)
    return storyName
      ? t('crashRecovery.branchHeldNamed', { storyName })
      : t('crashRecovery.branchHeldUnnamed')
  if (refused)
    return storyName
      ? t('crashRecovery.incompleteRefusedNamed', { storyName })
      : t('crashRecovery.incompleteRefusedUnnamed')
  return storyName
    ? t('crashRecovery.incompleteNamed', { storyName })
    : t('crashRecovery.incompleteUnnamed')
}

// A held story no pass failure explains: the reset threw or never ran.
const formatUnclearedHold = (storyName: string | undefined): string =>
  storyName
    ? t('crashRecovery.branchHeldUnclearedNamed', { storyName })
    : t('crashRecovery.branchHeldUnclearedUnnamed')

// With the read failed, every pass failure reads as held, the conservative answer.
const heldTest =
  (report: BootRecoveryReport) =>
  (storyId: string | null): boolean =>
    report.heldStoryIds === null || (storyId !== null && report.heldStoryIds.includes(storyId))

function unexplainedHolds(report: BootRecoveryReport): readonly string[] {
  const explained = new Set(
    report.failures.filter((f) => f.kind === PERIODIC_CLASSIFIER_KIND).map((f) => f.storyId),
  )
  return (report.heldStoryIds ?? []).filter((storyId) => !explained.has(storyId))
}

/** "Story recovered" over-claims while any orphan's writes are still on disk or a branch may be held. */
export function formatRecoveryTitle(report: BootRecoveryReport): string {
  const left = report.failures.filter((failure) => failure.committed !== true)
  const reversed = report.reversed.length + report.failures.length - left.length
  return reversed > 0 && left.length === 0 && report.heldStoryIds?.length === 0
    ? t('crashRecovery.title')
    : t('crashRecovery.titleIncomplete')
}

export function formatRecoveryReport(
  report: BootRecoveryReport,
  storyNames: RecoveryStoryNames,
): string {
  const named = (storyId: string | null) => (storyId === null ? undefined : storyNames[storyId])
  const isHeld = heldTest(report)
  return [
    ...report.reversed.map((run) => formatRun(run, named(run.storyId))),
    ...report.failures.map((failure) => formatFailure(failure, named(failure.storyId), isHeld)),
    ...unexplainedHolds(report).map((storyId) => formatUnclearedHold(named(storyId))),
    ...(report.passFailed === true ? [t('crashRecovery.passFailed')] : []),
  ].join(' ')
}
