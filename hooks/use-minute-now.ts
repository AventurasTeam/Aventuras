import { useEffect, useRef, useState } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'

const MINUTE_MS = 60_000

/**
 * The time to word "2m ago" against: read at mount, then each minute while the route is focused,
 * and at once as it regains the focus.
 */
export function useMinuteNow(): number {
  const focused = useIsRouteFocused()
  const [now, setNow] = useState(() => Date.now())
  // At mount the time is already read: reading it again would render twice.
  const covered = useRef(false)
  useEffect(() => {
    if (!focused) {
      covered.current = true
      return
    }
    if (covered.current) setNow(Date.now())
    covered.current = false
    const timer = setInterval(() => setNow(Date.now()), MINUTE_MS)
    return () => clearInterval(timer)
  }, [focused])
  return now
}
