import type { ReactElement } from 'react'

import { HubTabBadge } from '../tab-badge'
import { useHubDiagnostics } from '../use-hub-diagnostics'
import { callLogBadgeOf } from './call-log-model'

export function CallLogBadge(): ReactElement {
  const calls = useHubDiagnostics((state) => state.httpCalls)
  const { count, tone } = callLogBadgeOf(calls)
  return <HubTabBadge tab="calls" count={count} tone={tone} />
}
