import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import type { HttpCall, LogEntry, TurnCapture } from '../types'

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

// A burst is a run of faults with less than this between each and the last.
const FAULT_BURST_GAP_MS = 1_000

let lastFaultAt = -Infinity

function reportSubscriberFault(error: unknown): void {
  const now = performance.now()
  const inBurst = now - lastFaultAt < FAULT_BURST_GAP_MS
  // Set before the report: a console that writes to this store then can't report again.
  lastFaultAt = now
  if (inBurst) return
  try {
    // Not `logger`, which writes to this store.
    console.error('[diagnostics] a store subscriber threw and missed an update:', error)
  } catch {
    /* the report can't be allowed to throw at the writer either */
  }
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
// recorded. Guarding each one covers every writer, and the subscribers after it still hear.
const { subscribe } = diagnosticsStore
diagnosticsStore.subscribe = (listener) =>
  subscribe((state, previous) => {
    try {
      listener(state, previous)
    } catch (error) {
      reportSubscriberFault(error)
    }
  })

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
