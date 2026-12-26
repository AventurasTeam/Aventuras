import type { PendingArrival } from '@/lib/stores'

import { scopeOf, type Turn } from './group-turns'
import type { TurnsLanding } from './turns-slot'

export type HeldTurnsArrival = Extract<PendingArrival, { tab: 'turns' }>

/** What stands in the detail pane while an arrival can't land. */
export type ArrivalDeadEnd = { kind: 'run-aged-out'; actionId: string }

export type ArrivalPlan =
  | { kind: 'wait' }
  | { kind: 'land'; landing: TurnsLanding }
  | ArrivalDeadEnd

/** What the tab does with the arrival it holds. `turns` are the picked branch's, `branchId`. */
export function planArrival({
  arrival,
  branchId,
  turns,
}: {
  arrival: HeldTurnsArrival
  branchId: string | null
  turns: readonly Turn[]
}): ArrivalPlan {
  const { actionId } = arrival
  // A user edit belongs to no run, so nothing here says which turn it is.
  if (actionId === undefined || arrival.resolution === 'resolving') return { kind: 'wait' }
  const agedOut: ArrivalDeadEnd = { kind: 'run-aged-out', actionId }
  // A refresh can move the pick off a deleted branch while the arrival is held.
  if (arrival.resolution === 'aged-out' || arrival.targetBranchId !== branchId) return agedOut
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
