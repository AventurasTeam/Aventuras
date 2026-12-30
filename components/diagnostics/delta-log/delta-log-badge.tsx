import type { ReactElement } from 'react'

import { diagnosticsHubStore } from '@/lib/stores'

import { HubTabBadge } from '../tab-badge'
import { deltaLogScopeOf } from './delta-log-scope'
import { useDeltaLogCount } from './use-delta-log-count'

export function DeltaLogBadge(): ReactElement | null {
  const selection = diagnosticsHubStore.useHub((state) => state.selection)
  const scope = diagnosticsHubStore.useHub((state) => state.slots.deltas.scope)
  const { count } = useDeltaLogCount(deltaLogScopeOf(scope, selection))
  return count === null ? null : <HubTabBadge tab="deltas" count={count} tone="neutral" />
}
