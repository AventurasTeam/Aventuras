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

/** Fields a variant never has, still readable on a value that isn't narrowed. */
type Absent<K extends string> = Partial<Record<K, never>>

type HttpCallRequest = {
  id: string
  startedAt: number
  method: string
  url: string
  requestHeaders: Record<string, string>
  requestBody?: unknown
  source?: string
  actionId?: string
}

/** At least one, since a strip only takes a row holding bytes. */
type EvictedBodies = { request: true; response?: true } | { request?: true; response: true }

type HttpCallEnd = { endedAt: number; durationMs: number } & (
  | { bodiesEvicted?: never; evictedBodies?: never }
  // Byte pressure stripped both bodies; `evictedBodies` names those the row held until then.
  | ({ bodiesEvicted: true; evictedBodies: EvictedBodies } & Absent<'requestBody' | 'responseBody'>)
)

export type HttpCallBody =
  | { streamed?: boolean; responseBody?: unknown; bodyCaptured?: never }
  // A native stream completed at its headers: no response body; durationMs is time to headers.
  | { streamed: true; responseBody?: never; bodyCaptured: false }

type HttpCallResponse = { status: number; responseHeaders: Record<string, string> } & HttpCallBody

type HttpCallError = {
  error: string
  /** The thrown `Error`'s `name`; `TimeoutError` on a timed-out call, whatever was thrown. */
  errorName?: string
}

type InFlight = { state: 'in_flight' } & Absent<
  keyof HttpCallEnd | keyof HttpCallResponse | keyof HttpCallError
>

type Completed = { state: 'completed' } & HttpCallEnd &
  HttpCallResponse &
  Absent<keyof HttpCallError>

// Holds a response when the call completed first and then failed.
type Failed = { state: 'failed' } & HttpCallEnd &
  HttpCallError &
  (HttpCallResponse | Absent<keyof HttpCallResponse>)

export type HttpCall = HttpCallRequest & (InFlight | Completed | Failed)

export type PhaseEvent =
  | { phase: string; kind: 'enter'; at: number; durationMs?: never }
  | { phase: string; kind: 'exit'; at: number; durationMs: number }

export type TurnCaptureSummary =
  // A fresh close has no number until its metadata phase computes one.
  | { kind: 'chapter-close'; chapterId: string; sequenceNumber?: number; rerun?: never }
  | { kind: 'chapter-close'; chapterId: string; sequenceNumber: number; rerun: true }
  | { kind: 'chapter-summary-regen'; chapterId: string; sequenceNumber: number }
  | { kind: 'periodic-classifier'; fromPosition: number; toPosition: number }
  | { kind: 'suggestion-refresh'; targetEntryId: string }
  | { kind: 'translation-retry'; targetTable: string; targetId: string }

type TurnEnd = { endedAt: number } & (
  | { outcome: 'completed'; outcomeReason?: never }
  | { outcome: 'aborted' | 'failed'; outcomeReason: string }
)

export type TurnCapture = {
  actionId: string
  // Pipeline kind: 'per-turn' | 'chapter-close' | 'chapter-summary-regen' |
  // 'periodic-classifier' | 'suggestion-refresh' | 'translation-retry'.
  kind: string
  branchId: string
  // Grouping key — the turn this run is attributed to. Undefined for a per-turn run that produced
  // no entry, and for any other whose head read found none or failed.
  anchorEntryId?: string
  targetEntryId?: string
  summary?: TurnCaptureSummary
  startedAt: number
  phaseEvents: readonly PhaseEvent[]
} & (Absent<keyof TurnEnd> | TurnEnd)
