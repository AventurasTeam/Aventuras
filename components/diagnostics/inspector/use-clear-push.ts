import { useEffect } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { useTier } from '@/hooks/use-tier'
import { diagnosticsHubStore } from '@/lib/stores'

import { pushDetail } from './turns-slot'

/**
 * Steps a pushed detail back off phone, and on phone while it is `dangling`: pushed over a selection
 * the picked branch doesn't hold, with nothing else to show. Does nothing in a covered hub; acts on
 * regaining focus if it still applies.
 */
export function useClearPush(dangling: boolean): void {
  const clear = useTier() !== 'phone' || dangling
  // A covered hub reads no held arrival, so it would clear the push the one on top has just made.
  const focused = useIsRouteFocused()
  useEffect(() => {
    if (clear && focused) diagnosticsHubStore.setSlot('turns', (slot) => pushDetail(slot, false))
  }, [clear, focused])
}
