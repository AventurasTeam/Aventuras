import type { LogKind } from './kinds'

export type LogLevel = 'debug' | 'warn' | 'error'

export type LogEntry = {
  id: string
  emittedAt: number
  level: LogLevel
  kind: LogKind
  fields: Record<string, unknown>
  actionId?: string
}

export type HttpCall = {
  id: string
  startedAt: number
  method: string
  url: string
  requestHeaders: Record<string, string>
  requestBody?: unknown
  source?: string
  actionId?: string
  state: 'in_flight' | 'completed' | 'failed'
  endedAt?: number
  durationMs?: number
  status?: number | null
  responseHeaders?: Record<string, string>
  responseBody?: unknown
  /** True once byte pressure stripped both bodies; every other field stays. */
  bodiesEvicted?: boolean
  streamed?: boolean
  /** A native stream completed at its headers: no response body; durationMs is time to headers. */
  bodyCaptured?: false
  error?: string
  /** The thrown `Error`'s `name`; absent when a non-`Error` was thrown. */
  errorName?: string
}

export type PhaseEvent = {
  phase: string
  kind: 'enter' | 'exit'
  at: number
  durationMs?: number
}

export type TurnCaptureSummary =
  | {
      kind: 'chapter-close'
      chapterId: string
      /** Set by the boundary phase on a re-run, by the metadata phase on a fresh close. */
      sequenceNumber?: number
      rerun?: boolean
    }
  | { kind: 'chapter-summary-regen'; chapterId: string; sequenceNumber: number }
  | { kind: 'periodic-classifier'; fromPosition: number; toPosition: number }
  | { kind: 'suggestion-refresh'; targetEntryId: string }
  | { kind: 'translation-retry'; targetTable: string; targetId: string }

export type TurnCapture = {
  actionId: string
  // Pipeline kind: 'per-turn' | 'chapter-close' | 'chapter-summary-regen' |
  // 'periodic-classifier' | 'suggestion-refresh' | 'translation-retry'.
  kind: string
  branchId: string
  // Grouping key — the turn this run is attributed to. Undefined for a per-turn run
  // that never produced an entry.
  anchorEntryId?: string
  targetEntryId?: string
  summary?: TurnCaptureSummary
  startedAt: number
  endedAt?: number
  outcome?: 'completed' | 'aborted' | 'failed'
  outcomeReason?: string
  phaseEvents: PhaseEvent[]
}
