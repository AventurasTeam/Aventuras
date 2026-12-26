import { useEffect, useState } from 'react'

export const TICK_MS = 200

/** The time, at most `TICK_MS` old while `active`; it stands still otherwise. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  const [wasActive, setWasActive] = useState(active)
  if (wasActive !== active) {
    setWasActive(active)
    // The last tick can be long past, and the next is a tick away.
    if (active) setNow(Date.now())
  }
  useEffect(() => {
    if (!active) return undefined
    const interval = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(interval)
  }, [active])
  return now
}
