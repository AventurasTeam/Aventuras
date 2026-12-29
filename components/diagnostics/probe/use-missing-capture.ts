import { useCallback, useEffect, useRef, useState } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { logger } from '@/lib/diagnostics'
import {
  diagnosticsHubStore,
  withCaptureOpen,
  withListShown,
  type ProbeOpen,
  type ProbeOpenMissing,
} from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'

import { lookUpEntryCapture } from './entry-capture'
import { nextTask } from './next-task'
import { useCaptureChanges } from './use-capture-changes'
import { useReleaseOnLeave } from '../use-release-on-leave'

/**
 * The one lookup that writes with no arrival held: `variant` itself is its token. Gives the id of
 * the capture it opened.
 */
async function lookAgain(variant: ProbeOpenMissing, storyId: string): Promise<string | null> {
  const { branchId, entryId, entryNumber } = variant
  const stands = () => diagnosticsHubStore.getHub().slots.probe.open === variant
  // The landing that brought the state up is drawn first.
  await nextTask()
  if (!stands()) return null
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
    return null
  }
  const found = read.value
  // The selection stays, and a capture is only pushed on the selected branch.
  if (found.kind !== 'capture' || found.branchId !== branchId || !stands()) return null
  diagnosticsHubStore.setSlot('probe', (slot) => withCaptureOpen(slot, found))
  return found.captureId
}

function clear(variant: ProbeOpenMissing): void {
  diagnosticsHubStore.setSlot('probe', (slot) =>
    slot.open === variant ? withListShown(slot) : slot,
  )
}

/**
 * Looks again for an `unanswered` state's capture, and clears the state as its tab leaves. True
 * while the capture it opened in the state's place stands: no press asked for that one.
 */
export function useMissingCapture(open: ProbeOpen | null, storyId: string | null): boolean {
  const missing = open?.kind === 'missing' ? open : null
  const [turnedInto, setTurnedInto] = useState<string | null>(null)
  const turned = open?.kind === 'capture' && open.captureId === turnedInto
  // Ends with it: a press can open the same capture later.
  if (turnedInto !== null && !turned) setTurnedInto(null)
  const focused = useIsRouteFocused()
  const look = useCallback(() => {
    // The focus tick is one for the app: a hub lower in the stack hears the one above take it.
    if (!focused || missing === null || !missing.unanswered || storyId === null) return
    void lookAgain(missing, storyId).then((opened) => {
      if (opened !== null) setTurnedInto(opened)
    })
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
  return turned
}
