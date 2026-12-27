import { useEffect, useRef } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { onCapturesChanged } from '@/lib/probe'
import { diagnosticsHubStore } from '@/lib/stores'

/**
 * Calls `onChange` on each capture written, failed to write, deleted or cleared. With `resting`,
 * none while the hub is covered, then once as it shows (focus tick); without, the tick is ignored.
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
