import { useEffect, useMemo, useState } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import type { ProbeCapturePayload } from '@/lib/db'
import type { SimulationEdit } from '@/lib/probe'

import { outcomeOf, type SimulationOutcome } from './outcome'

export const SIMULATE_PAUSE_MS = 250

type Pair = { payload: ProbeCapturePayload; applied: SimulationEdit }

/**
 * Null while no capture has decoded or no step stands. Mount it once per opened capture. A step's
 * or a capture's first edit answers at once, a later one after the pause. While another screen
 * covers the route it takes nothing new, and then takes what stands at once.
 */
export function useSimulation(
  payload: ProbeCapturePayload | null,
  applied: SimulationEdit | null,
): SimulationOutcome | null {
  const focused = useIsRouteFocused()
  const [wasFocused, setWasFocused] = useState(focused)
  if (focused !== wasFocused) setWasFocused(focused)

  // One state for the two: either half beside the other's old one is a simulation nobody asked for.
  const [taken, setTaken] = useState<Pair | null>(null)
  const current: Pair | null = payload === null || applied === null ? null : { payload, applied }
  // Dropped with its step or its capture, covered or not, so its rows never stand over another's.
  const standing = current !== null && taken?.payload === current.payload ? taken : null
  const behind = standing !== null && standing.applied !== applied
  const atOnce = focused && (standing === null || (behind && !wasFocused))
  const next = atOnce ? current : standing
  if (next !== taken) setTaken(next)

  const waiting = focused && behind
  useEffect(() => {
    if (!waiting || payload === null || applied === null) return
    const timer = setTimeout(() => setTaken({ payload, applied }), SIMULATE_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [waiting, payload, applied])

  return useMemo(() => (taken === null ? null : outcomeOf(taken.payload, taken.applied)), [taken])
}
