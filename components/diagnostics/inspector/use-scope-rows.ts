import { useShallow } from 'zustand/react/shallow'

import { useDiagnosticsStore, type HttpCall, type LogEntry } from '@/lib/diagnostics'

import { runsOf, type TurnsScope } from './group-turns'
import { sortCalls } from '../call-log/call-log-model'
import { sortLogs } from '../logs/logs-model'

/** The calls and log lines of the scope's runs, newest first; each array kept while its rows are. */
export function useScopeRows(scope: TurnsScope): {
  calls: readonly HttpCall[]
  logs: readonly LogEntry[]
} {
  const actionIds = new Set(runsOf(scope).map((run) => run.actionId))
  const inScope = ({ actionId }: { actionId?: string }) =>
    actionId !== undefined && actionIds.has(actionId)
  const calls = useDiagnosticsStore(
    useShallow((state) => sortCalls(state.httpCalls.filter(inScope))),
  )
  const logs = useDiagnosticsStore(
    useShallow((state) => sortLogs(state.logEntries.filter(inScope))),
  )
  return { calls, logs }
}
