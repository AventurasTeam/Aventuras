import { useState } from 'react'

import type { HttpCall, LogEntry } from '@/lib/diagnostics'

import { runsOf, type TurnsScope } from './group-turns'
import { sortCalls } from '../call-log/call-log-model'
import { sortLogs } from '../logs/logs-model'
import { useHubDiagnostics } from '../use-hub-diagnostics'

function sameElements(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

/** Filters and sorts a new buffer or new action ids alone; the last array back while its rows are. */
function createScopeRows<Row extends { actionId?: string }>(
  sort: (rows: readonly Row[]) => readonly Row[],
): (rows: readonly Row[], actionIds: readonly string[]) => readonly Row[] {
  let lastRows: readonly Row[] | null = null
  let lastIds: readonly string[] = []
  let shown: readonly Row[] = []
  return (rows, actionIds) => {
    if (rows === lastRows && sameElements(actionIds, lastIds)) return shown
    lastRows = rows
    lastIds = actionIds
    const inScope = new Set(actionIds)
    const next = sort(
      rows.filter(({ actionId }) => actionId !== undefined && inScope.has(actionId)),
    )
    if (!sameElements(next, shown)) shown = next
    return shown
  }
}

/** The calls and log lines of the scope's runs, newest first; each array kept while its rows are. */
export function useScopeRows(scope: TurnsScope): {
  calls: readonly HttpCall[]
  logs: readonly LogEntry[]
} {
  // Raw from the store: a selector runs on every write, this body once for a burst of them.
  const allCalls = useHubDiagnostics((state) => state.httpCalls)
  const allLogs = useHubDiagnostics((state) => state.logEntries)
  const [callsOf] = useState(() => createScopeRows(sortCalls))
  const [logsOf] = useState(() => createScopeRows(sortLogs))
  const actionIds = runsOf(scope).map((run) => run.actionId)
  return { calls: callsOf(allCalls, actionIds), logs: logsOf(allLogs, actionIds) }
}
