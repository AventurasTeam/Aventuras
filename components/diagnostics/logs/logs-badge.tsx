import type { ReactElement } from 'react'

import { useDiagnosticsStore } from '@/lib/diagnostics'

import { HubTabBadge } from '../tab-badge'
import { logsBadgeOf } from './logs-model'

export function LogsBadge(): ReactElement {
  const entries = useDiagnosticsStore((state) => state.logEntries)
  const { count, tone } = logsBadgeOf(entries)
  return <HubTabBadge tab="logs" count={count} tone={tone} />
}
