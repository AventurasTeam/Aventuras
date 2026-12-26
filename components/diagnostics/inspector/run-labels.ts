import type { TurnCapture, TurnCaptureSummary } from '@/lib/diagnostics'
import { formatEntryRef } from '@/lib/entry-refs'
import { t } from '@/lib/i18n'

import { EMPTY_MARK, formatDuration, IN_FLIGHT_DURATION } from '../format'
import type { Turn } from './group-turns'
import type { BoundariesRead } from './use-turn-boundaries'

/** `pending` until a read can say; `entry` also holds a singleton's words, which wait on none. */
export type EntryLabel = { state: 'pending' | 'removed' | 'entry'; text: string }

export type RunText =
  | { kind: 'none' }
  | { kind: 'text'; text: string }
  /** Drawn after an arrow. */
  | { kind: 'entry'; label: EntryLabel }
  /** Why a run failed or stopped: muted italic. */
  | { kind: 'reason'; text: string }

type CloseSummary = Extract<TurnCaptureSummary, { kind: 'chapter-close' }>

const NOTHING: RunText = { kind: 'none' }

function wording(text: string): RunText {
  return { kind: 'text', text }
}

/** A kind with no word of its own shows as stored. */
export function runKindLabel(kind: string): string {
  switch (kind) {
    case 'per-turn':
      return t('diagnostics:turns.kinds.perTurn')
    case 'periodic-classifier':
      return t('diagnostics:turns.kinds.periodicClassifier')
    case 'chapter-close':
      return t('diagnostics:turns.kinds.chapterClose')
    case 'chapter-summary-regen':
      return t('diagnostics:turns.kinds.chapterSummaryRegen')
    case 'suggestion-refresh':
      return t('diagnostics:turns.kinds.suggestionRefresh')
    case 'translation-retry':
      return t('diagnostics:turns.kinds.translationRetry')
    default:
      return kind
  }
}

export function outcomeLabel({ outcome }: TurnCapture): string {
  return outcome === undefined
    ? t('diagnostics:turns.outcomes.inFlight')
    : t(`diagnostics:turns.outcomes.${outcome}`)
}

/** A run finds its entries by its start; a per-turn run writes its own, untimed: use its end. */
function runKnownAt(run: TurnCapture): number | null {
  return run.targetEntryId === undefined ? run.startedAt : (run.endedAt ?? null)
}

/** When the turn's anchor surely existed: the earliest its runs give, null if none yet. */
export function entryKnownAt(turn: Turn): number | null {
  const known = turn.runs.map(runKnownAt).filter((at) => at !== null)
  return known.length === 0 ? null : Math.min(...known)
}

/** `knownAt` is null while the run that names the entry is still writing it. */
export function entryLabel(
  entryId: string,
  knownAt: number | null,
  read: BoundariesRead | null,
): EntryLabel {
  const held = read?.byId.get(entryId)
  if (held !== undefined) return { state: 'entry', text: formatEntryRef(held.position) }
  // Strictly after: a read sent before the entry existed, or in its millisecond, lacks it too.
  const removed = read !== null && knownAt !== null && read.issuedAt > knownAt
  return removed
    ? { state: 'removed', text: t('diagnostics:turns.labels.removed') }
    : { state: 'pending', text: t('diagnostics:turns.labels.pending') }
}

export function turnLabel(turn: Turn, read: BoundariesRead | null): EntryLabel {
  if (turn.anchorEntryId !== null) return entryLabel(turn.anchorEntryId, entryKnownAt(turn), read)
  const text =
    turn.runs[0].endedAt === undefined
      ? t('diagnostics:turns.labels.noEntryYet')
      : t('diagnostics:turns.labels.noEntry')
  return { state: 'entry', text }
}

function closeTarget({ sequenceNumber, rerun }: CloseSummary, inFlight: boolean): RunText {
  if (sequenceNumber === undefined) {
    return inFlight ? wording(t('diagnostics:turns.summary.closing')) : NOTHING
  }
  return wording(
    rerun === true
      ? t('diagnostics:turns.summary.chapterRerun', { n: sequenceNumber })
      : t('diagnostics:turns.summary.chapter', { n: sequenceNumber }),
  )
}

/** What the run worked on, whatever came of it. */
export function runTarget(run: TurnCapture, read: BoundariesRead | null): RunText {
  const entry = (entryId: string): RunText => ({
    kind: 'entry',
    label: entryLabel(entryId, runKnownAt(run), read),
  })
  const inFlight = run.endedAt === undefined
  if (run.targetEntryId !== undefined) return entry(run.targetEntryId)
  if (run.kind === 'per-turn') return inFlight ? wording(EMPTY_MARK) : NOTHING
  const { summary } = run
  // A close has none until it has drawn its boundary, which can take a model call.
  if (summary === undefined && run.kind === 'chapter-close' && inFlight) {
    return wording(t('diagnostics:turns.summary.closing'))
  }
  if (summary === undefined) return NOTHING
  switch (summary.kind) {
    case 'suggestion-refresh':
      return entry(summary.targetEntryId)
    case 'periodic-classifier': {
      const { fromPosition: from, toPosition: to } = summary
      return wording(
        from === to
          ? t('diagnostics:turns.summary.single', { n: from })
          : t('diagnostics:turns.summary.range', { from, to }),
      )
    }
    case 'chapter-close':
      return closeTarget(summary, inFlight)
    case 'chapter-summary-regen':
      return wording(t('diagnostics:turns.summary.chapter', { n: summary.sequenceNumber }))
    case 'translation-retry':
      // Its target has no label to show yet (M8).
      return NOTHING
  }
}

/** The run row's one line: why it failed or stopped, else what it worked on. */
export function runSummary(run: TurnCapture, read: BoundariesRead | null): RunText {
  const line = run.outcomeReason
    ?.split('\n')
    .map((part) => part.trim())
    .find((part) => part !== '')
  return line === undefined ? runTarget(run, read) : { kind: 'reason', text: line }
}

export function runDuration(run: TurnCapture): string {
  return run.endedAt === undefined
    ? IN_FLIGHT_DURATION
    : formatDuration(run.endedAt - run.startedAt)
}

function entryNamedBy({ targetEntryId, summary }: TurnCapture): string | undefined {
  if (targetEntryId !== undefined) return targetEntryId
  return summary?.kind === 'suggestion-refresh' ? summary.targetEntryId : undefined
}

/** Each entry the turns' labels and their runs' name, with the time that label goes by. */
export function namedEntries(
  turns: readonly Turn[],
): readonly { entryId: string; knownAt: number | null }[] {
  return turns.flatMap((turn) => {
    const byRuns = turn.runs.flatMap((run) => {
      const entryId = entryNamedBy(run)
      return entryId === undefined ? [] : [{ entryId, knownAt: runKnownAt(run) }]
    })
    if (turn.anchorEntryId === null) return byRuns
    return [{ entryId: turn.anchorEntryId, knownAt: entryKnownAt(turn) }, ...byRuns]
  })
}
