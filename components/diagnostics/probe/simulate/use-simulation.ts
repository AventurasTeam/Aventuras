import { useEffect, useMemo, useState } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import type { ProbeCapturePayload } from '@/lib/db'
import type { SimulationEdit } from '@/lib/probe'

import { outcomeOf, type SimulationOutcome } from './outcome'

export const SIMULATE_PAUSE_MS = 250

export type ShownSimulation = {
  /** Null while no capture has decoded or no step stands. */
  outcome: SimulationOutcome | null
  /** A bad value holds the draft back, so `outcome` is the last result and not the draft's. */
  badValue: boolean
  /**
   * `outcome` ran under an edit. Read here and never off the step, whose edit can move in the very
   * render that draws the last one's result.
   */
  edited: boolean
}

type Taken = { payload: ProbeCapturePayload; applied: SimulationEdit; badValue: boolean }

/**
 * Mount once per opened capture. A step's or capture's first edit answers at once, later ones after
 * the pause. A covered route takes nothing new, then takes what stands at once. `held` (the draft
 * holds a bad value) keeps the result there and is itself said after the pause, until the next
 * result; with no result yet, `applied` is taken regardless and `held` said with it.
 */
export function useSimulation(
  payload: ProbeCapturePayload | null,
  applied: SimulationEdit | null,
  held: boolean,
): ShownSimulation {
  const focused = useIsRouteFocused()
  const [wasFocused, setWasFocused] = useState(focused)
  if (focused !== wasFocused) setWasFocused(focused)

  // One state for the three: any of them beside another's old one says what was never true.
  const [taken, setTaken] = useState<Taken | null>(null)
  // Dropped with its step or its capture, covered or not, so its rows never stand over another's.
  const standing = applied !== null && taken?.payload === payload ? taken : null
  // Behind a bad value, `applied` may be a half-typed one whose result never showed.
  const wanted = held && standing !== null ? standing.applied : applied
  const behind = standing !== null && (standing.applied !== wanted || standing.badValue !== held)
  const atOnce = focused && (standing === null || (behind && !wasFocused))
  const latest =
    payload === null || wanted === null ? null : { payload, applied: wanted, badValue: held }
  const next = atOnce ? latest : standing
  if (next !== taken) setTaken(next)

  const waiting = focused && behind
  useEffect(() => {
    if (!waiting || payload === null || wanted === null) return
    const timer = setTimeout(
      () => setTaken({ payload, applied: wanted, badValue: held }),
      SIMULATE_PAUSE_MS,
    )
    return () => clearTimeout(timer)
  }, [waiting, payload, wanted, held])

  const shown = taken?.payload ?? null
  const ran = taken?.applied ?? null
  // Not on `taken`: the flag alone would run the simulation again.
  const outcome = useMemo(
    () => (shown === null || ran === null ? null : outcomeOf(shown, ran)),
    [shown, ran],
  )
  return {
    outcome,
    badValue: taken?.badValue ?? false,
    edited: ran !== null && Object.keys(ran).length > 0,
  }
}
