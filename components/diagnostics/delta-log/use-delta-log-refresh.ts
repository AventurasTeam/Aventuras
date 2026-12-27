import { useCallback, useEffect, useRef } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { onLogRewritten } from '@/lib/actions'
import { pipelineEventBus } from '@/lib/pipeline'
import { diagnosticsHubStore } from '@/lib/stores'

/** How long the log must hold still before its readers read it again. */
export const DELTA_LOG_REFRESH_MS = 150

/**
 * Calls `onRefresh` once per burst of a run's writes, a reversal or a redo, and after the hub
 * regains the focus; with `onRunEnd`, at a run's end too. A user's own save sends no event. That
 * focus comes from the hub store, which a badge in the phone Select's portal can read without a
 * navigation context.
 */
export function useDeltaLogRefresh(onRefresh: () => void, options?: { onRunEnd?: boolean }): void {
  const latest = useRef(onRefresh)
  useEffect(() => {
    latest.current = onRefresh
  }, [onRefresh])

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const schedule = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => latest.current(), DELTA_LOG_REFRESH_MS)
  }, [])
  // Apart from the subscriptions' cleanup: a covered hub has none, and a tick still schedules there.
  useEffect(() => () => clearTimeout(timer.current), [])

  const onRunEnd = options?.onRunEnd === true
  const covered = !useIsRouteFocused()
  useEffect(() => {
    // The focus tick reads again as the hub shows, so work done beneath another screen is wasted.
    if (covered) return
    // A run's events name no branch, so a delta on any branch counts.
    const stops = [
      pipelineEventBus.subscribe('delta_emitted', schedule),
      pipelineEventBus.subscribe('delta_group_emitted', schedule),
      onLogRewritten(schedule),
    ]
    // A failed run is live until after its reversal, and one that wrote nothing sends no other event.
    if (onRunEnd) stops.push(pipelineEventBus.subscribe('run_complete', schedule))
    return () => {
      for (const stop of stops) stop()
      clearTimeout(timer.current)
    }
  }, [schedule, covered, onRunEnd])

  const focusTick = diagnosticsHubStore.useHub((state) => state.focusTick)
  const seenTick = useRef(focusTick)
  useEffect(() => {
    if (seenTick.current === focusTick) return
    seenTick.current = focusTick
    schedule()
  }, [focusTick, schedule])
}
