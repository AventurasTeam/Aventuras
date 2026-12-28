import { useEffect } from 'react'

import { db } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { diagnosticsHubStore, withListShown, type PendingArrival } from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'

import { lookUpEntryCapture } from './entry-capture'
import { nextTask } from './next-task'
import { useHeldArrival } from '../use-held-arrival'
import { useReleaseOnLeave } from '../use-release-on-leave'

type HeldProbeArrival = Extract<PendingArrival, { tab: 'probe' }>

async function lookUpAndLand(
  held: HeldProbeArrival,
  storyId: string,
  isLive: () => boolean,
): Promise<void> {
  const { branchId, entryId, entryNumber } = held
  // The hub is drawn first, so the press answers before the reads do.
  await nextTask()
  if (!isLive()) return
  const found = await attempt(() => lookUpEntryCapture({ storyId, branchId, entryId, entryNumber }))
  if (!isLive()) return
  if (!found.ok) {
    logger.error('app.probe_arrival_failed', {
      branchId,
      entryId,
      error: messageOf(found.error),
    })
    diagnosticsHubStore.failProbeArrival(held)
    return
  }
  await diagnosticsHubStore.landProbeArrival(held, found.value, db)
}

function endWithHub(): void {
  const { arrival } = diagnosticsHubStore.getHub()
  if (arrival?.tab === 'probe') diagnosticsHubStore.consumeArrival(arrival)
  diagnosticsHubStore.setSlot('probe', (slot) =>
    slot.open?.kind === 'missing' ? withListShown(slot) : slot,
  )
}

/**
 * For the hub's route: drops an arrival still held, and a turn with no capture, as the hub itself
 * goes, covered or not, or the next hub would act on them. Only the route can tell: a covered tab
 * also goes when a hub on top switches the tab they share, its route only with every screen above.
 */
export function useProbeEndsWithHub(): void {
  useEffect(() => endWithHub, [])
}

/** Looks up and lands the probe arrival this hub holds. True while one is held. */
export function useProbeArrival(): boolean {
  const held = useHeldArrival('probe')
  useEffect(() => {
    if (held === null || held.resolution !== 'ready') return
    const { selection } = diagnosticsHubStore.getHub()
    // A refresh keeps the arrival of a story it found deleted: there is nothing left to look in.
    if (selection.status !== 'ready') {
      diagnosticsHubStore.consumeArrival(held)
      return
    }
    let mounted = true
    // A newer arrival is in the store before React cleans this effect up, so both are asked.
    const isLive = () => mounted && diagnosticsHubStore.getHub().arrival === held
    void lookUpAndLand(held, selection.storyId, isLive)
    return () => {
      mounted = false
    }
  }, [held])
  useReleaseOnLeave(held, diagnosticsHubStore.consumeArrival)
  return held !== null
}
