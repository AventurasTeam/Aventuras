import { turnCaptureSink, type TurnCapture } from '@/lib/diagnostics'

import { atTime, T0 } from './at-time'
import { groupTurns, type TurnsScope } from '../inspector/group-turns'

export const TURN_BRANCH = 'br_main'

const RUN_MS = 8_420

/**
 * A plain capture: a completed per-turn run on `TURN_BRANCH` that starts at `T0` and lasts 8.42 s,
 * with no entry, summary or phases, unless told otherwise. An end field given as `undefined` leaves
 * the run in flight. Naming a per-turn run's anchor or its target sets both, as the sink does.
 */
export function storyRun(over: Partial<TurnCapture> & { actionId: string }): TurnCapture {
  const { endedAt, outcome, outcomeReason, ...rest } = over
  const given = { kind: 'per-turn', branchId: TURN_BRANCH, startedAt: T0, phaseEvents: [], ...rest }
  const entryId = given.targetEntryId ?? given.anchorEntryId
  const run =
    given.kind === 'per-turn' && entryId !== undefined
      ? { ...given, anchorEntryId: entryId, targetEntryId: entryId }
      : given
  const leftOpen = (field: 'endedAt' | 'outcome') => field in over && over[field] === undefined
  if (leftOpen('endedAt') || leftOpen('outcome')) return run
  const end = endedAt ?? run.startedAt + RUN_MS
  if (outcome === 'aborted' || outcome === 'failed') {
    return { ...run, endedAt: end, outcome, outcomeReason: outcomeReason ?? 'user-cancel' }
  }
  return { ...run, endedAt: end, outcome: 'completed' }
}

/** The whole turn `runs` make on `TURN_BRANCH`. */
export function turnScope(...runs: TurnCapture[]): TurnsScope {
  return { kind: 'turn', turn: groupTurns(runs, TURN_BRANCH)[0] }
}

/** `run` alone, in the turn it makes with `others`. */
export function runScope(run: TurnCapture, ...others: TurnCapture[]): TurnsScope {
  return { kind: 'run', turn: turnScope(run, ...others).turn, run }
}

/** Writes `run` through `turnCaptureSink` at its own times; the caller has the gate on. */
export function recordRun(run: TurnCapture): void {
  const { actionId, kind, branchId, anchorEntryId, targetEntryId, summary, phaseEvents } = run
  // A run that produces its entry begins with no anchor: `recordTargetEntry` sets both.
  const headEntryId = targetEntryId === undefined ? anchorEntryId : undefined
  atTime(run.startedAt, () =>
    turnCaptureSink.beginTurn({ actionId, kind, branchId, anchorEntryId: headEntryId }),
  )
  for (const event of phaseEvents) turnCaptureSink.appendPhaseEvent(actionId, event)
  if (summary !== undefined) turnCaptureSink.recordSummary(actionId, summary)
  if (targetEntryId !== undefined) turnCaptureSink.recordTargetEntry(actionId, targetEntryId)
  if (run.outcome === undefined) return
  if (run.outcome === 'completed') {
    atTime(run.endedAt, () => turnCaptureSink.endTurn(actionId, 'completed'))
    return
  }
  const { outcome, outcomeReason } = run
  atTime(run.endedAt, () => turnCaptureSink.endTurn(actionId, outcome, outcomeReason))
}
