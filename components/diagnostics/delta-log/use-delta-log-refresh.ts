import { useCallback, useEffect, useRef } from 'react'

import { onLogRewritten } from '@/lib/actions'
import { pipelineEventBus } from '@/lib/pipeline'
import { diagnosticsHubStore } from '@/lib/stores'

/** How long the log must hold still before its readers read it again. */
export const DELTA_LOG_REFRESH_MS = 150

/**
 * Calls `onRefresh` once per burst of delta writes, and after the hub regains the focus. The focus
 * comes from the hub store: a badge in the phone Select's portal has no navigation context.
 */
export function useDeltaLogRefresh(onRefresh: () => void): void {
  const latest = useRef(onRefresh)
  useEffect(() => {
    latest.current = onRefresh
  }, [onRefresh])

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const schedule = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => latest.current(), DELTA_LOG_REFRESH_MS)
  }, [])

  useEffect(() => {
    // No event names its branch, so any delta counts.
    const stops = [
      pipelineEventBus.subscribe('delta_emitted', schedule),
      pipelineEventBus.subscribe('delta_group_emitted', schedule),
      onLogRewritten(schedule),
    ]
    return () => {
      for (const stop of stops) stop()
      clearTimeout(timer.current)
    }
  }, [schedule])

  const focusTick = diagnosticsHubStore.useHub((state) => state.focusTick)
  const seenTick = useRef(focusTick)
  useEffect(() => {
    if (seenTick.current === focusTick) return
    seenTick.current = focusTick
    schedule()
  }, [focusTick, schedule])
}
