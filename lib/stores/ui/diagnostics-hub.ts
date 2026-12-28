import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import type { DbCtx } from '@/lib/db'
import { guardSubscribers } from '@/lib/diagnostics'

import { applyArrival, failInProbe, landInProbe } from './diagnostics-hub-arrival'
import {
  nextSelectionSeq,
  noteSelection,
  pickBranchSelection,
  refreshReadySelection,
  setHubReads,
  startBranchSelection,
  startStorySelection,
} from './diagnostics-hub-selection'
import {
  CALL_LOG_SLOT_DEFAULTS,
  DELTA_LOG_SLOT_DEFAULTS,
  LOGS_SLOT_DEFAULTS,
  PROBE_SLOT_DEFAULTS,
  TURNS_SLOT_DEFAULTS,
  withListShown,
  type CallLogSlot,
  type DeltaLogSlot,
  type LogsSlot,
  type ProbeOpenMissing,
  type ProbeSlot,
  type TurnsSlot,
} from './diagnostics-hub-slots'
import type { BranchRow } from '../branches/branches'

export type HubTabId = 'probe' | 'turns' | 'calls' | 'logs' | 'deltas'

/** A ready selection carries the branches it resolved with; `resolving` holds the id asked for. */
export type HubSelection =
  | { status: 'none' }
  | { status: 'resolving'; storyId: string; branchId: null }
  | { status: 'resolving'; storyId: null; branchId: string }
  | { status: 'ready'; storyId: string; branchId: string; branches: readonly BranchRow[] }

/**
 * Delta forms carry both focus fields or neither; the inspector's user-edit form has no run. The
 * probe's number is the pressed entry's: an entry rolled back meanwhile has no row to read it from.
 */
export type HubArrival =
  | { tab: 'calls' | 'logs'; actionId: string; focusEntryId?: string }
  | { tab: 'deltas'; actionId: string; focusBranchId?: never; focusDeltaId?: never }
  | { tab: 'deltas'; actionId: string; focusBranchId: string; focusDeltaId: string }
  | { tab: 'turns'; actionId: string; focusBranchId?: never; focusDeltaId?: never }
  | { tab: 'turns'; actionId?: never; focusBranchId: string; focusDeltaId: string }
  | { tab: 'probe'; branchId: string; entryId: string; entryNumber: number }

/** An arrival held for its tab's body; Call log and Logs apply theirs in `arrive` itself. */
export type PendingArrival =
  | Extract<HubArrival, { tab: 'deltas' }>
  | (Extract<HubArrival, { tab: 'turns' }> &
      (
        | { targetBranchId: string; resolution: 'resolving' | 'ready' }
        // No resident capture (a null target), or a branch whose story can't be read.
        | { targetBranchId: string | null; resolution: 'aged-out' }
      ))
  // Never aged out: a story that can't be read holds none.
  | (Extract<HubArrival, { tab: 'probe' }> & { resolution: 'resolving' | 'ready' })

/** What a probe arrival's lookup found. */
export type ProbeLanding =
  | { kind: 'capture'; branchId: string; captureId: string; entryNumber: number }
  | ProbeOpenMissing

export type HubSlots = {
  probe: ProbeSlot
  turns: TurnsSlot
  calls: CallLogSlot
  logs: LogsSlot
  deltas: DeltaLogSlot
}

export type HubState = {
  /** Null until a tab is chosen: the registry's default applies. */
  activeTab: HubTabId | null
  selection: HubSelection
  arrival: PendingArrival | null
  slots: Readonly<HubSlots>
  /** Advanced each time the hub route gains focus, for code with no navigation context. */
  focusTick: number
  /** Each tab's `HubTabBadge` spoken text: its newest live report. */
  badgeLabels: Readonly<Partial<Record<HubTabId, string>>>
}

export const HUB_INITIAL_STATE: HubState = {
  activeTab: null,
  selection: { status: 'none' },
  arrival: null,
  slots: {
    probe: PROBE_SLOT_DEFAULTS,
    turns: TURNS_SLOT_DEFAULTS,
    calls: CALL_LOG_SLOT_DEFAULTS,
    logs: LOGS_SLOT_DEFAULTS,
    deltas: DELTA_LOG_SLOT_DEFAULTS,
  },
  focusTick: 0,
  badgeLabels: {},
}

export type HubParam = { kind: 'branch'; branchId: string } | { kind: 'story'; storyId: string }

/** The hub's database reads, with the branches store's signatures; each throws on failure. */
export type HubReads = {
  readStoryBranches: (db: DbCtx['db'], storyId: string) => Promise<readonly BranchRow[]>
  readStoryCurrentBranchId: (db: DbCtx['db'], storyId: string) => Promise<string | null>
  readBranchStoryId: (db: DbCtx['db'], branchId: string) => Promise<string | null>
}

const store = createStore<HubState>()(() => HUB_INITIAL_STATE)

// Zustand runs subscribers inside the write: a throw would come out of whatever wrote, and out of
// an effect it unmounts the app.
guardSubscribers(store)

// A turn with no capture goes too. Not in the selection's own writes: an arrival moves it from
// another file. `resolving` closes nothing, since a param that finds nothing puts the branch back.
function closeCaptureLeftBehind(selection: HubSelection): void {
  const { open } = store.getState().slots.probe
  if (open === null || selection.status === 'resolving') return
  if (selection.status === 'ready' && selection.branchId === open.branchId) return
  store.setState(({ slots }) => ({ slots: { ...slots, probe: withListShown(slots.probe) } }))
}

// A failed change restores the last settled selection, so the selection module hears every write,
// and first: the guard above hides a throw, which must not cost it one.
store.subscribe((state, prev) => {
  if (state.selection === prev.selection) return
  noteSelection(state.selection)
  closeCaptureLeftBehind(state.selection)
})

type BadgeReport = { readonly text: string }

// Two hubs can be mounted over this one store, each badge reporting: a release drops its own alone.
const badgeReports = new Map<HubTabId, readonly BadgeReport[]>()

function publishBadgeLabel(tab: HubTabId): void {
  const text = badgeReports.get(tab)?.at(-1)?.text
  store.setState((state) => {
    if (state.badgeLabels[tab] === text) return state
    const badgeLabels = { ...state.badgeLabels }
    if (text === undefined) delete badgeLabels[tab]
    else badgeLabels[tab] = text
    return { badgeLabels }
  })
}

function reportBadgeLabel(tab: HubTabId, text: string): () => void {
  const report: BadgeReport = { text }
  badgeReports.set(tab, [...(badgeReports.get(tab) ?? []), report])
  publishBadgeLabel(tab)
  return () => {
    const live = (badgeReports.get(tab) ?? []).filter((held) => held !== report)
    badgeReports.set(tab, live)
    // Later, so a badge that releases one text to report the next writes once.
    queueMicrotask(() => publishBadgeLabel(tab))
  }
}

export const diagnosticsHubStore = {
  useHub: <T>(selector: (state: HubState) => T): T => useStore(store, selector),
  getHub: (): HubState => store.getState(),
  /** Drops an arrival held for another tab. */
  openTab: (id: HubTabId): void => {
    store.setState((state) => ({
      activeTab: id,
      arrival: state.arrival !== null && state.arrival.tab !== id ? null : state.arrival,
    }))
  },
  /** `update` maps the tab's current slot to its next; returning it unchanged changes nothing. */
  setSlot: <K extends keyof HubSlots>(tab: K, update: (slot: HubSlots[K]) => HubSlots[K]): void => {
    store.setState((state) => {
      const slot = state.slots[tab]
      const next = update(slot)
      if (next === slot) return state
      const slots: HubSlots = { ...state.slots, [tab]: next }
      return { slots }
    })
  },
  /** Never rejects; resolves once its read has landed or been dropped. Replaces a held arrival. */
  arrive: (arrival: HubArrival, db: DbCtx['db']): Promise<void> => applyArrival(store, arrival, db),
  /** Clears the arrival its caller applied; one that landed since stays held. */
  consumeArrival: (held: PendingArrival): void => {
    store.setState((state) => (state.arrival === held ? { arrival: null } : state))
  },
  /** Never rejects. Lands only while `held` is still the held arrival. */
  landProbeArrival: (
    held: Extract<PendingArrival, { tab: 'probe' }>,
    landing: ProbeLanding,
    db: DbCtx['db'],
  ): Promise<void> => landInProbe(store, held, landing, db),
  /** Consumes `held` and shows the list, in one write; nothing for another arrival. */
  failProbeArrival: (held: Extract<PendingArrival, { tab: 'probe' }>): void =>
    failInProbe(store, held),
  /** Never rejects; resolves once its read has landed or been dropped. Drops a held arrival. */
  selectFromParam: (param: HubParam, db: DbCtx['db']): Promise<void> =>
    param.kind === 'branch'
      ? startBranchSelection(store, param.branchId, db, 'param')
      : startStorySelection(store, param.storyId, db, 'param'),
  /** Never rejects; resolves once its read has landed or been dropped. Drops a held arrival. */
  pickStory: (storyId: string, db: DbCtx['db']): Promise<void> =>
    startStorySelection(store, storyId, db, 'pick'),
  /** Drops a held arrival; a branch outside the ready story's is ignored. */
  pickBranch: (branchId: string): void => pickBranchSelection(store, branchId),
  /** Never rejects; resolves once its read has landed or been dropped. */
  refreshSelection: (db: DbCtx['db']): Promise<void> => refreshReadySelection(store, db),
  bumpFocusTick: (): void => {
    store.setState((state) => ({ focusTick: state.focusTick + 1 }))
  },
  /** Returns the release. */
  reportBadgeLabel,
  reset: (): void => {
    nextSelectionSeq()
    badgeReports.clear()
    store.setState(HUB_INITIAL_STATE, true)
  },
  /** Tests and stories only: swaps the reads port; no argument restores the real reads. */
  __setReads: (reads?: HubReads): void => setHubReads(reads),
}
