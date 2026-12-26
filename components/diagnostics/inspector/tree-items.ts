import type { TurnCapture } from '@/lib/diagnostics'
import type { TurnsSlot } from '@/lib/stores'

import { isExpanded, scopeOf, visibleRuns, type Turn } from './group-turns'

export type TreeItem =
  | { kind: 'turn'; key: string; turn: Turn; expanded: boolean; selected: boolean }
  | { kind: 'run'; key: string; run: TurnCapture; selected: boolean }

/** Each turn with a visible run, then an expanded one's visible runs. The keys are `focusKey`'s. */
export function treeItems(
  turns: readonly Turn[],
  slot: Pick<TurnsSlot, 'outcomes' | 'expandedTurns' | 'selection'>,
): readonly TreeItem[] {
  const scope = scopeOf(turns, slot.selection)
  const selectedTurn = scope?.kind === 'turn' ? scope.turn.key : null
  const selectedRun = scope?.kind === 'run' ? scope.run.actionId : null
  return turns.flatMap((turn): readonly TreeItem[] => {
    const runs = visibleRuns(turn, slot.outcomes)
    if (runs.length === 0) return []
    const expanded = isExpanded(turn, slot.expandedTurns)
    const header: TreeItem = {
      kind: 'turn',
      key: `turn:${turn.key}`,
      turn,
      expanded,
      selected: turn.key === selectedTurn,
    }
    if (!expanded) return [header]
    return [
      header,
      ...runs.map(
        (run): TreeItem => ({
          kind: 'run',
          key: `run:${run.actionId}`,
          run,
          selected: run.actionId === selectedRun,
        }),
      ),
    ]
  })
}
