import { useEffect, useLayoutEffect, useRef } from 'react'

/** How long a section's row controls ignore presses after one of its row writes moves its rows. */
export const ROW_SHIFT_QUIET_MS = 200

/** Runs a row write, or drops the press while the window is open. */
export type RowWriteGuard = (write: () => Promise<void>) => Promise<void>

/**
 * A double-click's second press lands on whichever row moved under the pointer. For
 * ROW_SHIFT_QUIET_MS after `shownKey` (the shown rows' ids, in order) changes while one of the
 * guard's writes runs, the guard drops presses. A write's store re-read commits before it settles,
 * so its own row change is seen in flight; a refresh landing alone opens no window.
 */
export function useRowShiftGuard(shownKey: string): RowWriteGuard {
  const inFlight = useRef(0)
  const quiet = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const seenKey = useRef(shownKey)

  useLayoutEffect(() => {
    if (seenKey.current === shownKey) return
    seenKey.current = shownKey
    if (inFlight.current === 0) return
    quiet.current = true
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      quiet.current = false
    }, ROW_SHIFT_QUIET_MS)
  }, [shownKey])

  useEffect(() => () => clearTimeout(timer.current), [])

  return (write) => {
    if (quiet.current) return Promise.resolve()
    inFlight.current += 1
    return write().finally(() => {
      inFlight.current -= 1
    })
  }
}
