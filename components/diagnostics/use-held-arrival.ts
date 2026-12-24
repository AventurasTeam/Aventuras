import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { diagnosticsHubStore, type HubTabId, type PendingArrival } from '@/lib/stores'

/**
 * The arrival held for `tab`, null unless this hub's route is focused, so only one hub applies it.
 * Takes any tab id to keep hook order. Null for `calls` and `logs`, whose arrivals apply at once,
 * and for `probe`, which has none yet (M7b).
 */
export function useHeldArrival<T extends HubTabId>(
  tab: T,
): Extract<PendingArrival, { tab: T }> | null {
  const arrival = diagnosticsHubStore.useHub((state) => state.arrival)
  const focused = useIsRouteFocused()
  if (!focused || arrival === null || arrival.tab !== tab) return null
  return arrival as Extract<PendingArrival, { tab: T }>
}
