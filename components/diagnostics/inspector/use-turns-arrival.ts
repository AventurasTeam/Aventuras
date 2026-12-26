import { useEffect, useMemo } from 'react'

import { useTier } from '@/hooks/use-tier'
import { diagnosticsHubStore } from '@/lib/stores'

import { planArrival, type ArrivalDeadEnd } from './arrival'
import type { Turn } from './group-turns'
import { landOn, pushDetail } from './turns-slot'
import { useHeldArrival } from '../use-held-arrival'

/** Applies the arrival held for the tab; returns the state to show while it can't land. */
export function useTurnsArrival({
  branchId,
  turns,
}: {
  branchId: string | null
  turns: readonly Turn[]
}): ArrivalDeadEnd | null {
  const held = useHeldArrival('turns')
  const phone = useTier() === 'phone'
  const plan = useMemo(
    () => (held === null ? null : planArrival({ arrival: held, branchId, turns })),
    [held, branchId, turns],
  )
  useEffect(() => {
    if (held === null || plan === null || plan.kind === 'wait') return
    // A newer arrival is in the store before React renders it.
    if (diagnosticsHubStore.getHub().arrival !== held) return
    if (plan.kind === 'land') {
      const { landing } = plan
      diagnosticsHubStore.setSlot('turns', (slot) => landOn(slot, landing, phone))
      diagnosticsHubStore.consumeArrival(held)
      return
    }
    if (phone) diagnosticsHubStore.setSlot('turns', (slot) => pushDetail(slot, true))
  }, [held, plan, phone])
  return plan === null || plan.kind === 'wait' || plan.kind === 'land' ? null : plan
}
