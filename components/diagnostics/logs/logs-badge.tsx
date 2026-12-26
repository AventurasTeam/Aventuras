import type { ReactElement } from 'react'

import { HubTabBadge } from '../tab-badge'
import { useHubDiagnostics } from '../use-hub-diagnostics'
import { logsBadgeOf } from './logs-model'

export function LogsBadge(): ReactElement {
  const entries = useHubDiagnostics((state) => state.logEntries)
  const { count, tone } = logsBadgeOf(entries)
  return <HubTabBadge tab="logs" count={count} tone={tone} />
}
