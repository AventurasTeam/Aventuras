import { useCallback, useEffect, useRef } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { logger } from '@/lib/diagnostics'
import {
  diagnosticsHubStore,
  withCaptureOpen,
  withListShown,
  type ProbeOpenMissing,
} from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'

import { lookUpEntryCapture } from './entry-capture'
import { nextTask } from './next-task'
import { useCaptureChanges } from './use-capture-changes'
import { useReleaseOnLeave } from '../use-release-on-leave'

/** The one lookup that writes with no arrival held: `variant` itself is its token. */
async function lookAgain(variant: ProbeOpenMissing, storyId: string): Promise<void> {
  const { branchId, entryId, entryNumber } = variant
  const stands = () => diagnosticsHubStore.getHub().slots.probe.open === variant
  // The landing that brought the state up is drawn first.
  await nextTask()
  if (!stands()) return
  const read = await attempt(() => lookUpEntryCapture({ storyId, branchId, entryId, entryNumber }))
  if (!read.ok) {
    // Nobody waits for the answer once Back or another press has replaced the state.
    if (stands()) {
      logger.error('app.probe_arrival_failed', {
        branchId,
        entryId,
        error: messageOf(read.error),
      })
    }
    return
  }
  const found = read.value
  if (found.kind !== 'capture') return
  // The selection stays, and a capture is only pushed on the selected branch.
  diagnosticsHubStore.setSlot('probe', (slot) =>
    slot.open === variant && found.branchId === branchId ? withCaptureOpen(slot, found) : slot,
  )
}

function clear(variant: ProbeOpenMissing): void {
  diagnosticsHubStore.setSlot('probe', (slot) =>
    slot.open === variant ? withListShown(slot) : slot,
  )
}

/** Looks again for an `unanswered` state's capture, and clears the state as its tab leaves. */
export function useMissingCapture(missing: ProbeOpenMissing | null, storyId: string | null): void {
  const focused = useIsRouteFocused()
  const look = useCallback(() => {
    // The focus tick is one for the app: a hub lower in the stack hears the one above take it.
    if (!focused || missing === null || !missing.unanswered || storyId === null) return
    void lookAgain(missing, storyId)
  }, [focused, missing, storyId])
  useCaptureChanges(look, { resting: true })

  // A capture written between the first lookup's read and its landing has signalled already.
  const cameUp = useRef<ProbeOpenMissing | null>(null)
  useEffect(() => {
    if (missing === null || cameUp.current === missing) return
    cameUp.current = missing
    look()
  }, [missing, look])

  useReleaseOnLeave(missing, clear)
}

function clearAny(): void {
  diagnosticsHubStore.setSlot('probe', (slot) =>
    slot.open?.kind === 'missing' ? withListShown(slot) : slot,
  )
}

/**
 * For the hub's route: clears the state as the hub itself goes, covered or not. Only the route can
 * tell: a covered tab also goes when a hub on top switches the tab they share, its route only with
 * every screen above it.
 */
export function useMissingCaptureEndsWithHub(): void {
  useEffect(() => clearAny, [])
}
