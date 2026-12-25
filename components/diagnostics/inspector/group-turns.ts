import type { TurnCapture } from '@/lib/diagnostics'
import type { RunOutcome, TurnsSelection } from '@/lib/stores'

export type Turn = {
  key: string
  branchId: string
  /** Null for a singleton: a run with no anchor. */
  anchorEntryId: string | null
  /** By start; never empty. */
  runs: readonly [TurnCapture, ...TurnCapture[]]
}

/** What the detail pane shows: a whole turn, or one of its runs. */
export type TurnsScope =
  | { kind: 'turn'; turn: Turn }
  | { kind: 'run'; turn: Turn; run: TurnCapture }

export type ResidentTurns = { turnKeys: ReadonlySet<string>; runIds: ReadonlySet<string> }

function runKeyOf(run: TurnCapture): string {
  return `run:${run.actionId}`
}

export function turnKeyOf(run: TurnCapture): string {
  return run.anchorEntryId === undefined ? runKeyOf(run) : `${run.branchId}:${run.anchorEntryId}`
}

/** One branch's turns, newest first by their earliest resident run. */
export function groupTurns(captures: readonly TurnCapture[], branchId: string): readonly Turn[] {
  // Sorted first, so each turn's runs are in start order and the turns in their first runs' order.
  const byStart = captures
    .filter((run) => run.branchId === branchId)
    .sort((a, b) => a.startedAt - b.startedAt)
  const runsByKey = new Map<string, [TurnCapture, ...TurnCapture[]]>()
  for (const run of byStart) {
    const key = turnKeyOf(run)
    const runs = runsByKey.get(key)
    if (runs === undefined) runsByKey.set(key, [run])
    else runs.push(run)
  }
  return Array.from(
    runsByKey,
    ([key, runs]): Turn => ({
      key,
      branchId,
      anchorEntryId: runs[0].anchorEntryId ?? null,
      runs,
    }),
  ).reverse()
}

// A run is a singleton until its entry lands, so a key stored as `run:<id>` follows it into its turn.
function answersTo(turn: Turn, key: string): boolean {
  return turn.key === key || turn.runs.some((run) => runKeyOf(run) === key)
}

export function findTurn(turns: readonly Turn[], key: string): Turn | null {
  return turns.find((turn) => answersTo(turn, key)) ?? null
}

export function isExpanded(turn: Turn, expandedTurns: readonly string[]): boolean {
  return expandedTurns.some((key) => answersTo(turn, key))
}

/** Null with no selection, and for one that names nothing among `turns`. */
export function scopeOf(
  turns: readonly Turn[],
  selection: TurnsSelection | null,
): TurnsScope | null {
  if (selection === null) return null
  if (selection.kind === 'turn') {
    const turn = findTurn(turns, selection.key)
    return turn === null ? null : { kind: 'turn', turn }
  }
  for (const turn of turns) {
    const run = turn.runs.find(({ actionId }) => actionId === selection.actionId)
    if (run !== undefined) return { kind: 'run', turn, run }
  }
  return null
}

export function runsOf(scope: TurnsScope): readonly [TurnCapture, ...TurnCapture[]] {
  return scope.kind === 'turn' ? scope.turn.runs : [scope.run]
}

/** The runs whose outcome is on. One in flight has none to match, so it always shows. */
export function visibleRuns(turn: Turn, outcomes: readonly RunOutcome[]): readonly TurnCapture[] {
  return turn.runs.filter((run) => run.outcome === undefined || outcomes.includes(run.outcome))
}

/** `turnKeys` holds each capture's current key and `run:<id>`, on any branch. */
export function residentTurns(captures: readonly TurnCapture[]): ResidentTurns {
  return {
    turnKeys: new Set(captures.flatMap((run) => [turnKeyOf(run), runKeyOf(run)])),
    runIds: new Set(captures.map((run) => run.actionId)),
  }
}
