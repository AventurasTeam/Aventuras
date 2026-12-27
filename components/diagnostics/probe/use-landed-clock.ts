import { useState } from 'react'

/**
 * The time as `landed` last changed. A bare `Date.now()` in a component is read once per mount:
 * React Compiler memoizes it, with nothing to depend on.
 */
export function useLandedClock(landed: object | null): number {
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [takenFor, setTakenFor] = useState(landed)
  if (takenFor !== landed) {
    setTakenFor(landed)
    setNowMs(Date.now())
  }
  return nowMs
}
