import { useMemo } from 'react'

import { diagnosticsHubStore, type HubState } from '@/lib/stores'

import { groupTurns, type Turn } from './group-turns'
import { useHubDiagnostics } from '../use-hub-diagnostics'

const NO_TURNS: readonly Turn[] = []

export function pickedBranchId({ selection }: HubState): string | null {
  return selection.status === 'ready' ? selection.branchId : null
}

/** Whether the buffer still holds the run's capture, whichever branch it ran on. */
export function useRunHeld(actionId: string | null): boolean {
  return useHubDiagnostics((state) => state.turnCaptures.some((run) => run.actionId === actionId))
}

/** The picked branch's turns; `branchId` null and no turns without a ready selection. */
export function useBranchTurns(): { branchId: string | null; turns: readonly Turn[] } {
  const branchId = diagnosticsHubStore.useHub(pickedBranchId)
  const captures = useHubDiagnostics((state) => state.turnCaptures)
  const turns = useMemo(
    () => (branchId === null ? NO_TURNS : groupTurns(captures, branchId)),
    [captures, branchId],
  )
  return { branchId, turns }
}
