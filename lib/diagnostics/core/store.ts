import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import type { HttpCall, LogEntry, TurnCapture } from '../types'
import { guardSubscribers } from './guard-subscribers'

export const LOG_ENTRIES_CAP = 500

type DiagnosticsReadState = {
  logEntries: readonly LogEntry[]
  httpCalls: readonly HttpCall[]
  turnCaptures: readonly TurnCapture[]
  lastEvictedTurnCallAt: number | null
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
}

export const diagnosticsStore = createStore<DiagnosticsState>()((set) => ({
  ...emptySlices,
  pushLog: (entry) =>
    set((state) => ({
      logEntries:
        state.logEntries.length >= LOG_ENTRIES_CAP
          ? [...state.logEntries.slice(state.logEntries.length - LOG_ENTRIES_CAP + 1), entry]
          : [...state.logEntries, entry],
    })),
  __reset: () => set(emptySlices),
}))

// Zustand runs subscribers inside the write, so a throw would fail the request or log call that
// recorded.
guardSubscribers(diagnosticsStore)

export function clearBuffers(): void {
  diagnosticsStore.setState(emptySlices)
}

export function useDiagnosticsStore<T>(selector: (state: DiagnosticsReadState) => T): T {
  return useStore(diagnosticsStore, selector as (state: DiagnosticsState) => T)
}

export function getDiagnosticsSnapshot(): DiagnosticsReadState {
  const s = diagnosticsStore.getState()
  return {
    logEntries: s.logEntries,
    httpCalls: s.httpCalls,
    turnCaptures: s.turnCaptures,
    lastEvictedTurnCallAt: s.lastEvictedTurnCallAt,
  }
}

export type { DiagnosticsReadState, DiagnosticsState }
