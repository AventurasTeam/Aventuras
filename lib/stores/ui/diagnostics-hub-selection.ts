import type { StoreApi } from 'zustand/vanilla'

import type { DbCtx } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

import type { HubReads, HubSelection, HubState } from './diagnostics-hub'
import {
  readBranchStoryId,
  readStoryBranches,
  readStoryCurrentBranchId,
  type BranchRow,
} from '../branches/branches'
import { currentStoryStore } from '../current-story/current-story'
import { storiesStore } from '../stories/stories'

export type HubStoreApi = Pick<StoreApi<HubState>, 'getState' | 'setState'>

/** Names the change whose read failed or found nothing, in the log. */
type SelectionReadStep = 'param' | 'pick' | 'refresh' | 'arrival'

/** What a change adds to the write that ends it; a held arrival's resolution rides here. */
type EndWrite = (ended: 'ready' | 'restored', state: HubState) => Partial<Pick<HubState, 'arrival'>>

type RequestedIds = { storyId: string } | { branchId: string }
type SettledSelection = Extract<HubSelection, { status: 'none' | 'ready' }>
type ReadySelection = Extract<HubSelection, { status: 'ready' }>
/** `movedFrom` is the pick a param's move in place left: kept when the param's branch is gone. */
type InPlacePick = { storyId: string; branchId: string; movedFrom?: string }

const NONE: SettledSelection = { status: 'none' }
const NO_EXTRA: EndWrite = () => ({})

export const REAL_HUB_READS: HubReads = {
  readStoryBranches,
  readStoryCurrentBranchId,
  readBranchStoryId,
}

let reads: HubReads = REAL_HUB_READS
let selectionSeq = 0
// The last `none` or `ready` selection written (`none` after reset); a failed change restores it.
let settled: SettledSelection = NONE

export function activeHubReads(): HubReads {
  return reads
}

/** Tests and stories only; no argument restores the real reads. */
export function setHubReads(next: HubReads = REAL_HUB_READS): void {
  reads = next
}

/** Advances and returns the selection's sequence number; a read under an older one is dropped. */
export function nextSelectionSeq(): number {
  selectionSeq += 1
  return selectionSeq
}

export function currentSelectionSeq(): number {
  return selectionSeq
}

/** The store's subscription hands over every selection written. */
export function noteSelection(selection: HubSelection): void {
  if (selection.status !== 'resolving') settled = selection
}

export function hasBranch(branches: readonly BranchRow[], branchId: string): boolean {
  return branches.some((branch) => branch.id === branchId)
}

function superseded(seq: number): boolean {
  return seq !== currentSelectionSeq()
}

function restore(api: HubStoreApi, extra: EndWrite): void {
  api.setState((state) => ({ selection: settled, ...extra('restored', state) }))
}

/** Ends a `resolving` selection that came to nothing on the settled one. */
function fallBack(
  api: HubStoreApi,
  step: SelectionReadStep,
  extra: EndWrite,
  db: DbCtx['db'],
): Promise<void> {
  restore(api, extra)
  // A hub that opened on the param skipped its refresh, so the pick coming back is unread.
  return step === 'param' ? refreshReadySelection(api, db) : Promise.resolve()
}

// A param or pick falls back to the earlier selection: the log alone says it came to nothing.
function foundNothing(
  api: HubStoreApi,
  step: SelectionReadStep,
  requested: RequestedIds,
  extra: EndWrite,
  db: DbCtx['db'],
): Promise<void> {
  logger.warn('app.hub_selection_not_found', { step, ...requested })
  return fallBack(api, step, extra, db)
}

function warnReadFailed(step: SelectionReadStep, requested: RequestedIds, error: unknown): void {
  logger.warn('app.hub_selection_read_failed', { step, ...requested, error: messageOf(error) })
}

/**
 * Ends the `resolving` selection that change `seq` started for `branchId`: `ready` on its story, or
 * restored when the branch resolves to nothing. Never rejects.
 */
export async function resolveBranchSelection(
  api: HubStoreApi,
  seq: number,
  branchId: string,
  db: DbCtx['db'],
  step: SelectionReadStep,
  extra: EndWrite = NO_EXTRA,
): Promise<void> {
  const port = activeHubReads()
  try {
    const open = currentStoryStore.getCurrentStory()
    const storyId =
      open?.branchId === branchId ? open.storyId : await port.readBranchStoryId(db, branchId)
    if (superseded(seq)) return
    if (storyId === null) {
      return foundNothing(api, step, { branchId }, extra, db)
    }
    const branches = await port.readStoryBranches(db, storyId)
    if (superseded(seq)) return
    if (!hasBranch(branches, branchId)) {
      return foundNothing(api, step, { branchId }, extra, db)
    }
    const next: ReadySelection = { status: 'ready', storyId, branchId, branches }
    api.setState((state) => ({ selection: next, ...extra('ready', state) }))
  } catch (error) {
    warnReadFailed(step, { branchId }, error)
    if (!superseded(seq)) return fallBack(api, step, extra, db)
  }
}

async function resolveStorySelection(
  api: HubStoreApi,
  seq: number,
  storyId: string,
  db: DbCtx['db'],
  step: SelectionReadStep,
): Promise<void> {
  const port = activeHubReads()
  try {
    const row = storiesStore.getStories().rows.find((story) => story.id === storyId)
    const branchId = row?.currentBranchId ?? (await port.readStoryCurrentBranchId(db, storyId))
    if (superseded(seq)) return
    if (branchId === null) {
      return foundNothing(api, step, { storyId }, NO_EXTRA, db)
    }
    const branches = await port.readStoryBranches(db, storyId)
    if (superseded(seq)) return
    if (!hasBranch(branches, branchId)) {
      return foundNothing(api, step, { storyId }, NO_EXTRA, db)
    }
    api.setState({ selection: { status: 'ready', storyId, branchId, branches } })
  } catch (error) {
    warnReadFailed(step, { storyId }, error)
    if (!superseded(seq)) return fallBack(api, step, NO_EXTRA, db)
  }
}

/** Re-reads the story's branches under change `seq`, keeping `branchId` while it stands. */
export async function rereadInPlace(
  api: HubStoreApi,
  seq: number,
  { storyId, branchId, movedFrom = branchId }: InPlacePick,
  db: DbCtx['db'],
  step: SelectionReadStep,
): Promise<void> {
  const port = activeHubReads()
  try {
    const branches = await port.readStoryBranches(db, storyId)
    if (superseded(seq)) return
    if (movedFrom !== branchId && !hasBranch(branches, branchId)) {
      logger.warn('app.hub_selection_not_found', { step, branchId })
    }
    const kept = [branchId, movedFrom].find((id) => hasBranch(branches, id))
    if (kept !== undefined) {
      api.setState({ selection: { status: 'ready', storyId, branchId: kept, branches } })
      return
    }
    // Neither is left: the story's current one, or none once the story is gone too.
    const current = await port.readStoryCurrentBranchId(db, storyId)
    if (superseded(seq)) return
    api.setState({
      selection:
        current !== null && hasBranch(branches, current)
          ? { status: 'ready', storyId, branchId: current, branches }
          : NONE,
    })
  } catch (error) {
    warnReadFailed(step, { storyId, branchId }, error)
  }
}

/** A branch of the ready story moves in place and re-reads; any other goes through `resolving`. */
export function startBranchSelection(
  api: HubStoreApi,
  branchId: string,
  db: DbCtx['db'],
  step: SelectionReadStep,
): Promise<void> {
  const seq = nextSelectionSeq()
  const { selection } = api.getState()
  if (selection.status === 'ready' && hasBranch(selection.branches, branchId)) {
    api.setState({ selection: { ...selection, branchId }, arrival: null })
    const pick = { storyId: selection.storyId, branchId, movedFrom: selection.branchId }
    return rereadInPlace(api, seq, pick, db, step)
  }
  api.setState({ selection: { status: 'resolving', storyId: null, branchId }, arrival: null })
  return resolveBranchSelection(api, seq, branchId, db, step)
}

/** The ready story stays in place and re-reads; any other goes through `resolving`. */
export function startStorySelection(
  api: HubStoreApi,
  storyId: string,
  db: DbCtx['db'],
  step: SelectionReadStep,
): Promise<void> {
  const seq = nextSelectionSeq()
  const { selection } = api.getState()
  if (selection.status === 'ready' && selection.storyId === storyId) {
    api.setState((state) => (state.arrival === null ? state : { arrival: null }))
    return rereadInPlace(api, seq, selection, db, step)
  }
  api.setState({ selection: { status: 'resolving', storyId, branchId: null }, arrival: null })
  return resolveStorySelection(api, seq, storyId, db, step)
}

/** Moves within the ready story's branches with no read; any other branch is ignored. */
export function pickBranchSelection(api: HubStoreApi, branchId: string): void {
  const { selection } = api.getState()
  if (selection.status !== 'ready' || !hasBranch(selection.branches, branchId)) return
  nextSelectionSeq()
  api.setState({ selection: { ...selection, branchId }, arrival: null })
}

/** Re-reads a ready selection in place; `none` and `resolving` are left alone. */
export function refreshReadySelection(api: HubStoreApi, db: DbCtx['db']): Promise<void> {
  const { selection } = api.getState()
  if (selection.status !== 'ready') return Promise.resolve()
  const seq = nextSelectionSeq()
  return rereadInPlace(api, seq, selection, db, 'refresh')
}
