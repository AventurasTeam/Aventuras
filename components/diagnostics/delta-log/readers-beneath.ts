import { readerHref } from '@/components/reader/reader-href'
import { stackIndexOfPath } from '@/hooks/use-surface-navigate'

export type HubStackRoute = { key?: string; name: string; params?: object }

/** The nearest reader of `branchId` beneath the route keyed `hubKey`, or null. */
export function readerBeneath(
  routes: readonly HubStackRoute[],
  hubKey: string,
  branchId: string,
): number | null {
  // By key, never by name: the stack can hold two hubs.
  const hub = routes.findIndex((route) => route.key === hubKey)
  if (hub === -1) return null
  const reader = stackIndexOfPath(routes.slice(0, hub), readerHref(branchId))
  return reader === -1 ? null : reader
}
