import type { ReactElement } from 'react'

import { diagnosticsHubStore } from '@/lib/stores'

import { useCaptureTotals } from './use-capture-totals'
import { HubTabBadge } from '../tab-badge'

/** The selected branch's captures, whatever the filter hides and whatever failed. */
export function ProbeBadge(): ReactElement | null {
  const selection = diagnosticsHubStore.useHub((state) => state.selection)
  const ready = selection.status === 'ready' ? selection : null
  const { totals } = useCaptureTotals(ready?.storyId ?? null, { resting: true })
  if (ready === null || totals === null) return null
  // The totals have no row for a branch with no captures.
  const count = totals.byBranch.get(ready.branchId)?.count ?? 0
  return <HubTabBadge tab="probe" count={count} tone="neutral" />
}
