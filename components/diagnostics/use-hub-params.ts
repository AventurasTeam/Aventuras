import { useEffect, useRef } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import type { DbCtx } from '@/lib/db'
import { singleParam, type RouteParam } from '@/lib/route-param'
import { diagnosticsHubStore, type HubParam } from '@/lib/stores'

/** As expo-router hands them over: a repeated param arrives as an array. */
export type HubRouteParams = { branch?: RouteParam; story?: RouteParam }

function hubParamOf(branchId: string | undefined, storyId: string | undefined): HubParam | null {
  if (branchId != null) return { kind: 'branch', branchId }
  if (storyId != null) return { kind: 'story', storyId }
  return null
}

/**
 * Applies each arriving `branch`/`story` param once and clears it, so a repeat applies again;
 * `branch` wins (C2). With neither, the route refreshes the stored selection each time it gains the
 * focus. Until `enabled`, the diagnostics gate, nothing happens: the param waits in the route.
 */
export function useHubParams(
  params: HubRouteParams,
  clearParams: () => void,
  db: DbCtx['db'],
  enabled: boolean,
): void {
  const branchId = singleParam(params.branch)
  const storyId = singleParam(params.story)
  // Names the arrival applied, so renders that still carry it apply it once.
  const applied = useRef<string | null>(null)
  // The selection was read since the route last lost the focus. A param read counts: a refresh on
  // top of one forgets the pick to fall back to when the param's branch is gone.
  const fresh = useRef(false)
  const focused = useIsRouteFocused()

  useEffect(() => {
    if (!focused) fresh.current = false
  }, [focused])

  useEffect(() => {
    const param = hubParamOf(branchId, storyId)
    // Also while off: the same param arriving after this is a new arrival.
    if (param === null) applied.current = null
    if (!enabled) return
    if (param === null) {
      if (!focused || fresh.current) return
      fresh.current = true
      void diagnosticsHubStore.refreshSelection(db)
      return
    }
    const arrival = param.kind === 'branch' ? `branch:${param.branchId}` : `story:${param.storyId}`
    if (applied.current === arrival) return
    applied.current = arrival
    fresh.current = true
    void diagnosticsHubStore.selectFromParam(param, db)
    clearParams()
  }, [branchId, storyId, clearParams, db, enabled, focused])
}
