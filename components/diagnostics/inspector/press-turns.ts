import { db } from '@/lib/db'
import { diagnosticsHubStore, type HubArrival, type TurnsSlot } from '@/lib/stores'

import { stepBack } from './turns-slot'

/**
 * Every press in the tab, one that opens a row's Sheet included. It ends the arrival held for the
 * tab, a state that couldn't land with it; one still resolving has shown nothing yet and stays.
 */
export function pressTurns(update: (slot: TurnsSlot) => TurnsSlot): void {
  diagnosticsHubStore.setSlot('turns', update)
  const { arrival } = diagnosticsHubStore.getHub()
  if (arrival?.tab === 'turns' && arrival.resolution !== 'resolving') {
    diagnosticsHubStore.consumeArrival(arrival)
  }
}

/** A press on a dead end's own button: on to another tab, with what it has to show there. */
export function leaveDeadEnd(arrival: HubArrival): void {
  // `arrive` leaves the slot alone, and a leftover push hides the phone's tab picker and story row.
  pressTurns(stepBack)
  void diagnosticsHubStore.arrive(arrival, db)
}
