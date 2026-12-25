import { useEffect, useRef } from 'react'

import { logger } from '@/lib/diagnostics'
import { matchDeltaLogText } from '@/lib/history'
import { diagnosticsHubStore, type DeltaLogFocus, type PendingArrival } from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'

import { nudgeDeltaLog } from './delta-log-slot'
import { deltaLogReads } from './reads'
import type { DeltaNameMaps } from './use-delta-name-maps'
import { useHeldArrival } from '../use-held-arrival'

type DeltaArrival = Extract<PendingArrival, { tab: 'deltas' }>

// The list reads its window later than the nudge does: a row about to leave it counts as outside.
const WINDOW_SLACK_MS = 10_000

/** The selected branch, null unless the ready selection holds `branchId` as well. */
function selectedBeside(branchId: string): string | null {
  const { selection } = diagnosticsHubStore.getHub()
  if (selection.status !== 'ready') return null
  return selection.branches.some((branch) => branch.id === branchId) ? selection.branchId : null
}

/** The arrival's row, with `search` when that text hides it; null when it has no row to show. */
async function focusOf(
  held: DeltaArrival,
  search: string,
  mapsFor: DeltaNameMaps,
): Promise<DeltaLogFocus | null> {
  const { focusBranchId, focusDeltaId } = held
  if (focusBranchId === undefined || selectedBeside(focusBranchId) === null) return null
  const row = await deltaLogReads.row(focusBranchId, focusDeltaId)
  if (row === null) return null
  if (search.trim() === '') return { row, hiddenBy: null }
  const text = matchDeltaLogText(search, await mapsFor([focusBranchId]))
  const shown = await deltaLogReads.row(focusBranchId, focusDeltaId, text)
  return { row, hiddenBy: shown === null ? search : null }
}

async function applyArrival(
  held: DeltaArrival,
  mapsFor: DeltaNameMaps,
  isLive: () => boolean,
): Promise<void> {
  const { search } = diagnosticsHubStore.getHub().slots.deltas
  const read = await attempt(() => focusOf(held, search, mapsFor))
  if (!isLive()) return
  if (!read.ok) {
    logger.error('app.delta_log_arrival_failed', {
      actionId: held.actionId,
      branchId: held.focusBranchId,
      deltaId: held.focusDeltaId,
      error: messageOf(read.error),
    })
  }
  const found = read.ok ? read.value : null
  const selectedBranchId = found === null ? null : selectedBeside(found.row.branchId)
  diagnosticsHubStore.setSlot('deltas', (slot) => {
    // Typing drops a focus, and this one was tested against the text the reads started with.
    const focus = selectedBranchId !== null && slot.search === search ? found : null
    const readBy = Date.now() + WINDOW_SLACK_MS
    return nudgeDeltaLog(slot, held.actionId, focus, selectedBranchId, readBy)
  })
  diagnosticsHubStore.consumeArrival(held)
}

/** True while a held arrival is being applied: the tab shows no rows under the old filters. */
export function useDeltaLogArrival(mapsFor: DeltaNameMaps): boolean {
  const held = useHeldArrival('deltas')
  const latestMaps = useRef(mapsFor)
  // Not the arrival's own dependency: a refresh would start its reads over.
  useEffect(() => {
    latestMaps.current = mapsFor
  }, [mapsFor])
  useEffect(() => {
    if (held === null) return
    let mounted = true
    // A newer arrival is in the store before React cleans this effect up, so both are asked.
    void applyArrival(
      held,
      latestMaps.current,
      () => mounted && diagnosticsHubStore.getHub().arrival === held,
    )
    return () => {
      mounted = false
    }
  }, [held])
  return held !== null
}
