import type { ReactElement } from 'react'

import type { RunOutcome } from '@/lib/stores'

import { HubTabBadge, type HubBadgeTone } from '../tab-badge'
import type { Turn } from './group-turns'
import { useBranchTurns } from './use-branch-turns'

function worstTone(turns: readonly Turn[]): HubBadgeTone {
  const anyRun = (outcome: RunOutcome) =>
    turns.some((turn) => turn.runs.some((run) => run.outcome === outcome))
  if (anyRun('failed')) return 'danger'
  return anyRun('aborted') ? 'warning' : 'neutral'
}

/** The picked branch's turn count, whatever the outcome chips hide. */
export function TurnsBadge(): ReactElement | null {
  const { branchId, turns } = useBranchTurns()
  if (branchId === null) return null
  return <HubTabBadge tab="turns" count={turns.length} tone={worstTone(turns)} />
}
