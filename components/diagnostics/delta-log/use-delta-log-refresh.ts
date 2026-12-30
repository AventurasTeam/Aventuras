import { useCallback, useEffect, useRef } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { onLogRewritten, type PipelineAction } from '@/lib/actions'
import { pipelineEventBus } from '@/lib/pipeline'
import { diagnosticsHubStore } from '@/lib/stores'

import { stamp } from '../read-since'

/** How long the log must hold still before its readers read it again. */
export const DELTA_LOG_REFRESH_MS = 150

/**
 * Calls `onRefresh` once per burst of a run's writes, a reversal or a redo, and after the hub
 * regains focus (`onRunEnd`: at a run's end too), with the `stamp` of the last of them. `wants`
 * picks the writes that count; all do without it. A user's own save sends no event. Focus comes
 * from the hub store: a badge in the phone Select's portal has no navigation context.
 */
export function useDeltaLogRefresh(
  onRefresh: (since: number) => void,
  options?: { onRunEnd?: boolean; wants?: (action: PipelineAction) => boolean },
): void {
  const wants = options?.wants
  const latest = useRef({ onRefresh, wants })
  useEffect(() => {
    latest.current = { onRefresh, wants }
  }, [onRefresh, wants])

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const schedule = useCallback(() => {
    const since = stamp()
    clearTimeout(timer.current)
    timer.current = setTimeout(() => latest.current.onRefresh(since), DELTA_LOG_REFRESH_MS)
  }, [])
  // Apart from the subscriptions' cleanup: a covered hub has none, and a tick still schedules there.
  useEffect(() => () => clearTimeout(timer.current), [])

  const onRunEnd = options?.onRunEnd === true
  const covered = !useIsRouteFocused()
  useEffect(() => {
    // The focus tick reads again as the hub shows, so work done beneath another screen is wasted.
    if (covered) return
    // A run's events name no branch, so a delta on any branch counts. `wants` comes from the ref:
    // subscribing again for a new one would drop the pending refresh.
    const hear = (actions: readonly PipelineAction[]) => {
      const { wants: wanted } = latest.current
      if (wanted === undefined || actions.some(wanted)) schedule()
    }
    const stops = [
      pipelineEventBus.subscribe('delta_emitted', ({ action }) => hear([action])),
      pipelineEventBus.subscribe('delta_group_emitted', ({ actions }) => hear(actions)),
      onLogRewritten(schedule),
    ]
    // A failed run is live until after its reversal; one that wrote nothing sends no other event.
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
