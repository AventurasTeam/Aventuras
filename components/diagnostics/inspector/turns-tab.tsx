import { useEffect, useMemo, type ReactElement } from 'react'
import { View } from 'react-native'

import { MasterDetailLayout } from '@/components/shells/master-detail-layout'
import { useTier } from '@/hooks/use-tier'
import { diagnosticsHubStore, type TurnsSlot } from '@/lib/stores'

import type { ArrivalDeadEnd } from './arrival'
import { DetailPane } from './detail-pane'
import { EditUnplaced, NoSelection, RunAgedOut } from './detail-states'
import { residentTurns, scopeOf, type TurnsScope } from './group-turns'
import { namedEntries } from './run-labels'
import { TreePane } from './tree-pane'
import { pruneTurns } from './turns-slot'
import { useBranchTurns } from './use-branch-turns'
import { useClearNote } from './use-clear-note'
import { useClearPush } from './use-clear-push'
import { TREE_WIDTH } from './use-stacked-rows'
import { useBoundariesRefresh, useTurnBoundaries, type BoundariesRead } from './use-turn-boundaries'
import { useTurnsArrival } from './use-turns-arrival'
import { useHeldArrival } from '../use-held-arrival'
import { useHubDiagnostics } from '../use-hub-diagnostics'

/** The slot without what the buffer no longer holds, on any branch. */
function usePrunedSlot(): TurnsSlot {
  const slot = diagnosticsHubStore.useHub((state) => state.slots.turns)
  const captures = useHubDiagnostics((state) => state.turnCaptures)
  const resident = useMemo(() => residentTurns(captures), [captures])
  useEffect(() => {
    diagnosticsHubStore.setSlot('turns', (current) => pruneTurns(current, resident))
  }, [resident])
  // In render too: until the effect raises the aged-out note, a push over the evicted selection
  // would read as dangling and be stepped back.
  return useMemo(() => pruneTurns(slot, resident), [slot, resident])
}

function DeadEndState({ deadEnd }: { deadEnd: ArrivalDeadEnd }): ReactElement {
  switch (deadEnd.kind) {
    case 'run-aged-out':
      return <RunAgedOut actionId={deadEnd.actionId} />
    case 'edit-unplaced':
      return <EditUnplaced delta={deadEnd.delta} />
  }
}

function TurnsDetail({
  deadEnd,
  scope,
  read,
  agedOut,
}: {
  deadEnd: ArrivalDeadEnd | null
  scope: TurnsScope | null
  read: BoundariesRead | null
  agedOut: boolean
}): ReactElement {
  if (deadEnd !== null) return <DeadEndState deadEnd={deadEnd} />
  if (scope !== null) return <DetailPane scope={scope} read={read} />
  return <NoSelection agedOut={agedOut} />
}

/** The Per-turn inspector: the picked branch's turns, and one turn's or run's detail. */
export function TurnsTab(): ReactElement {
  const { branchId, turns } = useBranchTurns()
  const read = useTurnBoundaries(branchId)
  const named = useMemo(() => namedEntries(turns), [turns])
  useBoundariesRefresh(branchId, named)

  useClearNote(branchId)
  const slot = usePrunedSlot()
  const { selection, agedOutNote, detailPushed } = slot
  const scope = useMemo(() => scopeOf(turns, selection), [turns, selection])
  const held = useHeldArrival('turns')
  const deadEnd = useTurnsArrival({ branchId, turns })
  useClearPush(held === null && scope === null && !agedOutNote)

  const phone = useTier() === 'phone'
  const detail = <TurnsDetail deadEnd={deadEnd} scope={scope} read={read} agedOut={agedOutNote} />
  // No ready selection: only a held arrival mounts the tab, and there is no tree to draw.
  if (branchId === null) return <View className="flex-1">{deadEnd !== null ? detail : null}</View>
  return (
    <MasterDetailLayout
      isRowSelected={detailPushed}
      listPaneWidth={TREE_WIDTH}
      listPane={<TreePane turns={turns} read={read} visible={!(phone && detailPushed)} />}
      // The layout only hides a phone's detail: left mounted, it would read and tick unseen.
      detailPane={phone && !detailPushed ? null : detail}
    />
  )
}
