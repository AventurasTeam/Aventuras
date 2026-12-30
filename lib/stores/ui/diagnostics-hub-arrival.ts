import type { DbCtx } from '@/lib/db'
import { getDiagnosticsSnapshot } from '@/lib/diagnostics'

import type { HubArrival, HubState, PendingArrival, ProbeLanding } from './diagnostics-hub'
import {
  hasBranch,
  nextSelectionSeq,
  rereadInPlace,
  resolveBranchSelection,
  type HubStoreApi,
} from './diagnostics-hub-selection'
import {
  nudgeCallLog,
  nudgeLogs,
  withCaptureOpen,
  withListShown,
  withNoCapture,
  type ProbeSlot,
} from './diagnostics-hub-slots'

type TurnsArrival = Extract<HubArrival, { tab: 'turns' }>
type HeldTurnsArrival = Extract<PendingArrival, { tab: 'turns' }>
type HeldProbeArrival = Extract<PendingArrival, { tab: 'probe' }>

/** What is held at each step of a move; `unread` for a branch whose story can't be read. */
type ArrivalForms<A> = { ready: A; resolving: A; unread: A | null }

// Each settled arrival's `resolving` form, the one object a hub covered since then has seen.
const resolvingFormOf = new WeakMap<PendingArrival, PendingArrival>()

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

function withProbeSlot(slots: HubState['slots'], probe: ProbeSlot): HubState['slots'] {
  return probe === slots.probe ? slots : { ...slots, probe }
}

/** Moves to `target`: in place within the ready story, else through `resolving`. */
function arriveOnBranch<A extends HeldTurnsArrival | HeldProbeArrival>(
  api: HubStoreApi,
  target: string,
  db: DbCtx['db'],
  { ready, resolving, unread }: ArrivalForms<A>,
  startSlots: (slots: HubState['slots']) => HubState['slots'] = (slots) => slots,
): Promise<void> {
  const { selection } = api.getState()
  const seq = nextSelectionSeq()
  if (selection.status === 'ready' && hasBranch(selection.branches, target)) {
    api.setState(({ slots }) => ({
      activeTab: ready.tab,
      selection: { ...selection, branchId: target },
      arrival: ready,
      slots: startSlots(slots),
    }))
    return Promise.resolve()
  }
  for (const settled of [ready, unread]) if (settled) resolvingFormOf.set(settled, resolving)
  api.setState(({ slots }) => ({
    activeTab: ready.tab,
    selection: { status: 'resolving', storyId: null, branchId: target },
    arrival: resolving,
    slots: startSlots(slots),
  }))
  // A dropped arrival keeps its move but never hears its resolution.
  return resolveBranchSelection(api, seq, target, db, 'arrival', (ended, state) =>
    state.arrival === resolving ? { arrival: ended === 'ready' ? ready : unread } : {},
  )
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
  const targeted = { ...arrival, targetBranchId: target }
  return arriveOnBranch<HeldTurnsArrival>(api, target, db, {
    ready: { ...targeted, resolution: 'ready' },
    resolving: { ...targeted, resolution: 'resolving' },
    unread: { ...targeted, resolution: 'aged-out' },
  })
}

function arriveInProbe(
  api: HubStoreApi,
  arrival: Extract<HubArrival, { tab: 'probe' }>,
  db: DbCtx['db'],
): Promise<void> {
  return arriveOnBranch<HeldProbeArrival>(
    api,
    arrival.branchId,
    db,
    {
      ready: { ...arrival, resolution: 'ready' },
      resolving: { ...arrival, resolution: 'resolving' },
      unread: null,
    },
    // At once, in place too: what was left open there would read as the answer.
    (slots) => withProbeSlot(slots, withListShown(slots.probe)),
  )
}

/** Clears `held`, settled since or not; any other arrival stays. */
export function consumeHeld(api: HubStoreApi, held: PendingArrival): void {
  api.setState((state) => {
    const { arrival } = state
    if (arrival === null) return state
    return arrival === held || resolvingFormOf.get(arrival) === held ? { arrival: null } : state
  })
}

/** Opens what `held`'s lookup found on its own branch and consumes `held`, in one write. */
export function landInProbe(
  api: HubStoreApi,
  held: HeldProbeArrival,
  landing: ProbeLanding,
  db: DbCtx['db'],
): Promise<void> {
  const { arrival, selection } = api.getState()
  if (arrival !== held) return Promise.resolve()
  // Its story went while the lookup was out.
  if (selection.status !== 'ready') {
    api.setState({ arrival: null })
    return Promise.resolve()
  }
  const { storyId } = selection
  const { branchId } = landing
  // One number for this write and its re-read: a refresh still out would put its branch back.
  const seq = nextSelectionSeq()
  api.setState(({ slots }) => ({
    selection: { ...selection, branchId },
    arrival: null,
    slots: withProbeSlot(
      slots,
      landing.kind === 'capture'
        ? withCaptureOpen(slots.probe, landing)
        : withNoCapture(slots.probe, landing),
    ),
  }))
  return rereadInPlace(api, seq, { storyId, branchId }, db, 'arrival')
}

/** Shows the list and consumes `held`, in one write; nothing once another arrival is held. */
export function failInProbe(api: HubStoreApi, held: HeldProbeArrival): void {
  api.setState((state) => {
    if (state.arrival !== held) return state
    const { slots } = state
    return { arrival: null, slots: withProbeSlot(slots, withListShown(slots.probe)) }
  })
}

/** Call log and Logs apply theirs at once; the other tabs hold theirs. */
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
    case 'probe':
      return arriveInProbe(api, arrival, db)
  }
}
