import { useEffect, useRef } from 'react'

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
 * Hands each `branch` or `story` param that arrives to the hub store once, then clears both from
 * the route, so the same param arriving again later is applied again; `branch` wins (C2). A mount
 * with neither refreshes the stored selection instead.
 */
export function useHubParams(
  params: HubRouteParams,
  clearParams: () => void,
  db: DbCtx['db'],
): void {
  const branchId = singleParam(params.branch)
  const storyId = singleParam(params.story)
  // Names the arrival applied, so renders that still carry it apply it once.
  const applied = useRef<string | null>(null)
  const mountedWithParam = useRef(branchId != null || storyId != null)
  const refreshed = useRef(false)

  useEffect(() => {
    const param = hubParamOf(branchId, storyId)
    if (param === null) {
      applied.current = null
      return
    }
    const arrival = param.kind === 'branch' ? `branch:${param.branchId}` : `story:${param.storyId}`
    if (applied.current === arrival) return
    applied.current = arrival
    void diagnosticsHubStore.selectFromParam(param, db)
    clearParams()
  }, [branchId, storyId, clearParams, db])

  useEffect(() => {
    if (mountedWithParam.current || refreshed.current) return
    refreshed.current = true
    void diagnosticsHubStore.refreshSelection(db)
  }, [db])
}
