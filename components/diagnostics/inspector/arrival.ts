import type { Delta } from '@/lib/db'
import type { TurnBoundary } from '@/lib/history'
import type { PendingArrival, RunOutcome } from '@/lib/stores'

import { scopeOf, visibleRuns, type Turn } from './group-turns'
import { turnOfPosition } from './turn-spans'
import type { TurnsLanding } from './turns-slot'

export type HeldTurnsArrival = Extract<PendingArrival, { tab: 'turns' }>

/** A user edit's row, null when gone or unread, and its branch's entries, none when unread. */
export type EditRead =
  | { status: 'loading' }
  | { status: 'done'; row: Delta | null; boundaries: readonly TurnBoundary[] }

/** What stands in the detail pane while an arrival can't land. */
export type ArrivalDeadEnd =
  | { kind: 'run-aged-out'; actionId: string }
  /** `delta` null: the row is gone or couldn't be read, so there is nothing to open. */
  | { kind: 'edit-unplaced'; delta: Delta | null }

export type ArrivalPlan =
  | { kind: 'wait' }
  | { kind: 'land'; landing: TurnsLanding }
  | ArrivalDeadEnd

type PlanInput = {
  arrival: HeldTurnsArrival
  branchId: string | null
  turns: readonly Turn[]
  /** The chips that are on. */
  outcomes: readonly RunOutcome[]
  edit: EditRead
}

function planRun({ arrival, turns }: PlanInput, actionId: string): ArrivalPlan {
  const agedOut: ArrivalDeadEnd = { kind: 'run-aged-out', actionId }
  if (arrival.resolution === 'aged-out') return agedOut
  const scope = scopeOf(turns, { kind: 'run', actionId })
  if (scope?.kind !== 'run') return agedOut
  const { outcome } = scope.run
  return {
    kind: 'land',
    landing: {
      selection: { kind: 'run', actionId },
      turnKey: scope.turn.key,
      focusKey: `run:${actionId}`,
      outcomes: outcome === undefined ? [] : [outcome],
    },
  }
}

function outcomesOf(turn: Turn): readonly RunOutcome[] {
  return [...new Set(turn.runs.flatMap(({ outcome }) => (outcome === undefined ? [] : [outcome])))]
}

/** An edit belongs to no run: it lands on the turn whose span in the log holds it. */
function planEdit({ arrival, branchId, turns, outcomes, edit }: PlanInput): ArrivalPlan {
  if (arrival.resolution === 'aged-out') return { kind: 'edit-unplaced', delta: null }
  if (edit.status === 'loading') return { kind: 'wait' }
  const { row, boundaries } = edit
  const unplaced: ArrivalDeadEnd = { kind: 'edit-unplaced', delta: row }
  // A fork copies entry ids, so `turns` of another branch could answer to this one's anchor.
  if (row === null || arrival.targetBranchId !== branchId) return unplaced
  const anchorEntryId = turnOfPosition(boundaries, row.logPosition)
  // A turn with no anchor yet must not answer for an edit that has none either.
  if (anchorEntryId === null) return unplaced
  const turn = turns.find((candidate) => candidate.anchorEntryId === anchorEntryId)
  if (turn === undefined) return unplaced
  return {
    kind: 'land',
    landing: {
      selection: { kind: 'turn', key: turn.key },
      turnKey: turn.key,
      focusKey: `turn:${turn.key}`,
      outcomes: visibleRuns(turn, outcomes).length > 0 ? [] : outcomesOf(turn),
    },
  }
}

/** What the tab does with the arrival it holds. `turns` are the picked branch's, `branchId`. */
export function planArrival(input: PlanInput): ArrivalPlan {
  const { resolution, actionId } = input.arrival
  if (resolution === 'resolving') return { kind: 'wait' }
  return actionId === undefined ? planEdit(input) : planRun(input, actionId)
}
