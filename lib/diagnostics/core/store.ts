import { useSyncExternalStore } from 'react'
import { createStore } from 'zustand/vanilla'

import type { HttpCall, LogEntry, TurnCapture } from '../types'
import { guardSubscribers } from './guard-subscribers'

export const LOG_ENTRIES_CAP = 500

type DiagnosticsReadState = {
  logEntries: readonly LogEntry[]
  httpCalls: readonly HttpCall[]
  turnCaptures: readonly TurnCapture[]
  lastEvictedTurnCallAt: number | null
  lastEvictedTurnLogAt: number | null
}

type DiagnosticsState = DiagnosticsReadState & {
  pushLog: (entry: LogEntry) => void
  __reset: () => void
}

const emptySlices: DiagnosticsReadState = {
  logEntries: [],
  httpCalls: [],
  turnCaptures: [],
  lastEvictedTurnCallAt: null,
  lastEvictedTurnLogAt: null,
}

/**
 * A run started by the mark may have lost lines. The buffer is in arrival order, so the largest
 * time dropped counts, not the last one; a line with no run is no run's loss.
 */
function raisedLogMark(mark: number | null, dropped: readonly LogEntry[]): number | null {
  return dropped.reduce<number | null>(
    (at, { actionId, emittedAt }) =>
      actionId === undefined ? at : Math.max(at ?? emittedAt, emittedAt),
    mark,
  )
}

export const diagnosticsStore = createStore<DiagnosticsState>()((set) => ({
  ...emptySlices,
  pushLog: (entry) =>
    set((state) => {
      const excess = Math.max(0, state.logEntries.length - LOG_ENTRIES_CAP + 1)
      return {
        logEntries: [...state.logEntries.slice(excess), entry],
        lastEvictedTurnLogAt: raisedLogMark(
          state.lastEvictedTurnLogAt,
          state.logEntries.slice(0, excess),
        ),
      }
    }),
  __reset: () => set(emptySlices),
}))

// Zustand runs subscribers inside the write, so a throw would fail the request or log call that
// recorded.
guardSubscribers(diagnosticsStore)

export function clearBuffers(): void {
  diagnosticsStore.setState(emptySlices)
}

const stayQuiet = () => () => {}

/** `resting` hears no write: a value is then as new as the last render, and catches up on waking. */
export function useDiagnosticsStore<T>(
  selector: (state: DiagnosticsReadState) => T,
  resting = false,
): T {
  return useSyncExternalStore(resting ? stayQuiet : diagnosticsStore.subscribe, () =>
    selector(diagnosticsStore.getState()),
  )
}

export function getDiagnosticsSnapshot(): DiagnosticsReadState {
  const s = diagnosticsStore.getState()
  return {
    logEntries: s.logEntries,
    httpCalls: s.httpCalls,
    turnCaptures: s.turnCaptures,
    lastEvictedTurnCallAt: s.lastEvictedTurnCallAt,
    lastEvictedTurnLogAt: s.lastEvictedTurnLogAt,
  }
}

export type { DiagnosticsReadState, DiagnosticsState }
