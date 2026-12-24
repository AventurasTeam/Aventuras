import type { DbCtx } from '@/lib/db'
import { getDiagnosticsSnapshot } from '@/lib/diagnostics'

import type { HubArrival, PendingArrival } from './diagnostics-hub'
import {
  hasBranch,
  nextSelectionSeq,
  resolveBranchSelection,
  type HubStoreApi,
} from './diagnostics-hub-selection'
import { nudgeCallLog, nudgeLogs } from './diagnostics-hub-slots'

type TurnsArrival = Extract<HubArrival, { tab: 'turns' }>
type HeldTurnsArrival = Extract<PendingArrival, { tab: 'turns' }>

function residentRow<T extends { id: string }>(
  rows: readonly T[],
  id: string | undefined,
): T | undefined {
  return id === undefined ? undefined : rows.find((row) => row.id === id)
}

// Calls and log lines outlive captures and carry no branch: only a resident capture names one.
function captureBranchOf(actionId: string): string | null {
  const capture = getDiagnosticsSnapshot().turnCaptures.find((run) => run.actionId === actionId)
  return capture?.branchId ?? null
}

function arriveInInspector(
  api: HubStoreApi,
  arrival: TurnsArrival,
  db: DbCtx['db'],
): Promise<void> {
  const target =
    arrival.actionId !== undefined ? captureBranchOf(arrival.actionId) : arrival.focusBranchId
  if (target === null) {
    api.setState({
      activeTab: 'turns',
      arrival: { ...arrival, targetBranchId: null, resolution: 'aged-out' },
    })
    return Promise.resolve()
  }
  const { selection } = api.getState()
  if (selection.status === 'ready' && hasBranch(selection.branches, target)) {
    nextSelectionSeq()
    api.setState({
      activeTab: 'turns',
      selection: { ...selection, branchId: target },
      arrival: { ...arrival, targetBranchId: target, resolution: 'ready' },
    })
    return Promise.resolve()
  }
  const seq = nextSelectionSeq()
  const held: HeldTurnsArrival = { ...arrival, targetBranchId: target, resolution: 'resolving' }
  api.setState({
    activeTab: 'turns',
    selection: { status: 'resolving', storyId: null, branchId: target },
    arrival: held,
  })
  // A dropped arrival keeps its move but never hears its resolution.
  return resolveBranchSelection(api, seq, target, db, 'arrival', (ended, state) =>
    state.arrival === held
      ? { arrival: { ...held, resolution: ended === 'ready' ? 'ready' : 'aged-out' } }
      : {},
  )
}

/** Call log and Logs apply theirs at once; the delta log and the inspector hold theirs. */
export function applyArrival(
  api: HubStoreApi,
  arrival: HubArrival,
  db: DbCtx['db'],
): Promise<void> {
  switch (arrival.tab) {
    case 'calls': {
      const { actionId } = arrival
      const focus = residentRow(getDiagnosticsSnapshot().httpCalls, arrival.focusEntryId)
      api.setState((state) => ({
        activeTab: 'calls',
        arrival: null,
        slots: { ...state.slots, calls: nudgeCallLog(state.slots.calls, actionId, focus) },
      }))
      return Promise.resolve()
    }
    case 'logs': {
      const { actionId } = arrival
      const focus = residentRow(getDiagnosticsSnapshot().logEntries, arrival.focusEntryId)
      api.setState((state) => ({
        activeTab: 'logs',
        arrival: null,
        slots: { ...state.slots, logs: nudgeLogs(state.slots.logs, actionId, focus) },
      }))
      return Promise.resolve()
    }
    case 'deltas':
      api.setState({ activeTab: 'deltas', arrival })
      return Promise.resolve()
    case 'turns':
      return arriveInInspector(api, arrival, db)
  }
}
