import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { diagnosticsHubStore, type HubTabId, type PendingArrival } from '@/lib/stores'

/**
 * The arrival held for `tab`, null in a hub whose route isn't focused, so one hub applies it. Takes
 * any tab id, to keep hook order across tabs; calls, logs and (until 7b.7) probe type as null.
 */
export function useHeldArrival<T extends HubTabId>(
  tab: T,
): Extract<PendingArrival, { tab: T }> | null {
  const arrival = diagnosticsHubStore.useHub((state) => state.arrival)
  const focused = useIsRouteFocused()
  if (!focused || arrival === null || arrival.tab !== tab) return null
  return arrival as Extract<PendingArrival, { tab: T }>
}
