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
 *
 * `held` is true while the draft holds a bad value: the result already there stays, and the pause
 * starts over once it is false. With no result yet, `applied` is taken whatever `held` says.
 */
export function useSimulation(
  payload: ProbeCapturePayload | null,
  applied: SimulationEdit | null,
  held: boolean,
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
  // Behind a bad value, `applied` may be a half-typed one whose result never showed.
  const atOnce = focused && (standing === null || (behind && !held && !wasFocused))
  const next = atOnce ? current : standing
  if (next !== taken) setTaken(next)

  const waiting = focused && behind && !held
  useEffect(() => {
    if (!waiting || payload === null || applied === null) return
    const timer = setTimeout(() => setTaken({ payload, applied }), SIMULATE_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [waiting, payload, applied])

  return useMemo(() => (taken === null ? null : outcomeOf(taken.payload, taken.applied)), [taken])
}
