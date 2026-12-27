import { useEffect, useRef } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { onCapturesChanged } from '@/lib/probe'
import { diagnosticsHubStore } from '@/lib/stores'

/**
 * Calls `onChange` at once on each capture written, failed to write, deleted or cleared. With
 * `resting` it hears none while another screen covers the hub, and calls once as the hub shows
 * again, on the hub store's focus tick. Without, it listens while covered and ignores that tick.
 */
export function useCaptureChanges(onChange: () => void, { resting }: { resting: boolean }): void {
  const latest = useRef(onChange)
  useEffect(() => {
    latest.current = onChange
  }, [onChange])

  const covered = !useIsRouteFocused()
  const rests = resting && covered
  useEffect(() => {
    // The focus tick reads again as the hub shows, so work done beneath another screen is wasted.
    if (rests) return
    return onCapturesChanged(() => latest.current())
  }, [rests])

  const focusTick = diagnosticsHubStore.useHub((state) => state.focusTick)
  const seenTick = useRef(focusTick)
  useEffect(() => {
    if (seenTick.current === focusTick) return
    seenTick.current = focusTick
    if (resting) latest.current()
  }, [focusTick, resting])
}
