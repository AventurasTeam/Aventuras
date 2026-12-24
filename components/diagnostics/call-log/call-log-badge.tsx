import type { ReactElement } from 'react'

import { useDiagnosticsStore } from '@/lib/diagnostics'

import { HubTabBadge } from '../tab-badge'
import { callLogBadgeOf } from './call-log-model'

export function CallLogBadge(): ReactElement {
  const calls = useDiagnosticsStore((state) => state.httpCalls)
  const { count, tone } = callLogBadgeOf(calls)
  return <HubTabBadge tab="calls" count={count} tone={tone} />
}
