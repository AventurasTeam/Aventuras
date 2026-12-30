import { sameMembers } from '@/lib/same-members'
import { RUN_OUTCOMES, type RunOutcome, type TurnsSelection, type TurnsSlot } from '@/lib/stores'

import { isExpanded, type ResidentTurns, type Turn } from './group-turns'
import { toggled } from '../tab-model'

/** Where an arrival puts the tab. */
export type TurnsLanding = {
  selection: TurnsSelection
  turnKey: string
  /** The tree item to scroll to. */
  focusKey: string
  /** Added to the chips where missing. */
  outcomes: readonly RunOutcome[]
}

// The store notifies its readers of any new slot, so a patch that changes nothing returns the old.
// Every array or object handed to it is the slot's own while it says the same.
function patched(slot: TurnsSlot, patch: Partial<TurnsSlot>): TurnsSlot {
  const keys = Object.keys(patch) as (keyof TurnsSlot)[]
  return keys.some((key) => patch[key] !== slot[key]) ? { ...slot, ...patch } : slot
}

/** What a press writes: its patch, and the aged-out note gone. */
function pressed(slot: TurnsSlot, patch: Partial<TurnsSlot>): TurnsSlot {
  return patched(slot, { ...patch, agedOutNote: false })
}

function withValue<T>(values: readonly T[], value: T): readonly T[] {
  return values.includes(value) ? values : [...values, value]
}

function without<T>(values: readonly T[], isGone: (value: T) => boolean): readonly T[] {
  const kept = values.filter((value) => !isGone(value))
  return kept.length === values.length ? values : kept
}

function sameSelection(a: TurnsSelection, b: TurnsSelection): boolean {
  if (a.kind === 'turn') return b.kind === 'turn' && a.key === b.key
  return b.kind === 'run' && a.actionId === b.actionId
}

function selected(slot: TurnsSlot, next: TurnsSelection): TurnsSelection {
  return slot.selection !== null && sameSelection(slot.selection, next) ? slot.selection : next
}

export function selectTurn(slot: TurnsSlot, key: string): TurnsSlot {
  return pressed(slot, {
    selection: selected(slot, { kind: 'turn', key }),
    expandedTurns: withValue(slot.expandedTurns, key),
  })
}

export function selectRun(slot: TurnsSlot, actionId: string): TurnsSlot {
  return pressed(slot, { selection: selected(slot, { kind: 'run', actionId }) })
}

export function pushTurn(slot: TurnsSlot, key: string): TurnsSlot {
  return pressed(slot, { selection: selected(slot, { kind: 'turn', key }), detailPushed: true })
}

export function pushRun(slot: TurnsSlot, actionId: string): TurnsSlot {
  return pressed(slot, { selection: selected(slot, { kind: 'run', actionId }), detailPushed: true })
}

export function setTurnExpanded(slot: TurnsSlot, turn: Turn, expanded: boolean): TurnsSlot {
  const { expandedTurns } = slot
  if (!expanded) {
    // Its runs' keys too: one stored while a run was in flight would hold the turn open.
    return pressed(slot, {
      expandedTurns: without(expandedTurns, (key) => isExpanded(turn, [key])),
    })
  }
  return pressed(slot, {
    expandedTurns: isExpanded(turn, expandedTurns) ? expandedTurns : [...expandedTurns, turn.key],
  })
}

export function toggleOutcome(slot: TurnsSlot, outcome: RunOutcome): TurnsSlot {
  return pressed(slot, { outcomes: toggled(slot.outcomes, outcome) })
}

export function clearOutcomes(slot: TurnsSlot): TurnsSlot {
  const allOn = sameMembers(slot.outcomes, RUN_OUTCOMES)
  return pressed(slot, { outcomes: allOn ? slot.outcomes : RUN_OUTCOMES })
}

export function openRow(slot: TurnsSlot, section: 'calls' | 'logs', id: string | null): TurnsSlot {
  return pressed(slot, section === 'calls' ? { openCallId: id } : { openLogId: id })
}

/** The detail back to the tree; the selection stays. */
export function stepBack(slot: TurnsSlot): TurnsSlot {
  return pressed(slot, { detailPushed: false })
}

export function landOn(slot: TurnsSlot, landing: TurnsLanding, phone: boolean): TurnsSlot {
  return pressed(slot, {
    selection: selected(slot, landing.selection),
    expandedTurns: withValue(slot.expandedTurns, landing.turnKey),
    outcomes: landing.outcomes.reduce<readonly RunOutcome[]>(withValue, slot.outcomes),
    focusKey: landing.focusKey,
    detailPushed: phone || slot.detailPushed,
  })
}

/** Not a press: drops `focusKey` when it is still `key`. */
export function endFocus(slot: TurnsSlot, key: string): TurnsSlot {
  return slot.focusKey === key ? { ...slot, focusKey: null } : slot
}

/** Not a press. */
export function pushDetail(slot: TurnsSlot, pushed: boolean): TurnsSlot {
  return patched(slot, { detailPushed: pushed })
}

/** Not a press: the note alone goes. */
export function clearNote(slot: TurnsSlot): TurnsSlot {
  return patched(slot, { agedOutNote: false })
}

function isResident(selection: TurnsSelection, { turnKeys, runIds }: ResidentTurns): boolean {
  return selection.kind === 'turn' ? turnKeys.has(selection.key) : runIds.has(selection.actionId)
}

/** Not a press: drops what no capture answers for, and notes a selection it had to clear. */
export function pruneTurns(slot: TurnsSlot, resident: ResidentTurns): TurnsSlot {
  const expandedTurns = without(slot.expandedTurns, (key) => !resident.turnKeys.has(key))
  if (slot.selection === null || isResident(slot.selection, resident)) {
    return patched(slot, { expandedTurns })
  }
  return patched(slot, { expandedTurns, selection: null, agedOutNote: true })
}
