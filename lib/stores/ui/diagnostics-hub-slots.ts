import {
  LOG_SUBSYSTEMS,
  type HttpCall,
  type LogEntry,
  type LogLevel,
  type LogSubsystem,
} from '@/lib/diagnostics'

export type StatusBucket = '1xx' | '2xx' | '3xx' | '4xx' | '5xx'

export const STATUS_BUCKETS: readonly StatusBucket[] = ['1xx', '2xx', '3xx', '4xx', '5xx']

/** The status's hundreds bucket for 100-599; null for undefined or anything outside. */
export function statusBucket(status: number | undefined): StatusBucket | null {
  if (status === undefined || !(status >= 100 && status < 600)) return null
  return STATUS_BUCKETS[Math.floor(status / 100) - 1]
}

export type CallState = HttpCall['state']

export const CALL_STATES: readonly CallState[] = ['in_flight', 'completed', 'failed']

export const LOG_LEVELS: readonly LogLevel[] = ['warn', 'error', 'debug']

export type CallLogSlot = {
  search: string
  states: readonly CallState[]
  /** Hidden rather than shown, so a source first seen later shows. */
  hiddenSources: readonly string[]
  /** A call with no status passes whatever is selected. */
  buckets: readonly StatusBucket[]
  /** The Turn tag. */
  actionId: string | null
  /** Tablet and desktop only: the phone host keeps its open Sheet in its own state. */
  expandedId: string | null
  /** One-shot, from an arrival. */
  focusId: string | null
}

export type LogsSlot = {
  kind: string
  levels: readonly LogLevel[]
  subsystems: readonly LogSubsystem[]
  actionId: string | null
  expandedId: string | null
  focusId: string | null
}

export const CALL_LOG_SLOT_DEFAULTS: CallLogSlot = {
  search: '',
  states: CALL_STATES,
  hiddenSources: [],
  buckets: STATUS_BUCKETS,
  actionId: null,
  expandedId: null,
  focusId: null,
}

export const LOGS_SLOT_DEFAULTS: LogsSlot = {
  kind: '',
  levels: LOG_LEVELS,
  subsystems: [...LOG_SUBSYSTEMS],
  actionId: null,
  expandedId: null,
  focusId: null,
}

function withValue<T>(values: readonly T[], value: T): readonly T[] {
  return values.includes(value) ? values : [...values, value]
}

function withoutValue<T>(values: readonly T[], value: T): readonly T[] {
  return values.includes(value) ? values.filter((held) => held !== value) : values
}

const SUBSYSTEMS: ReadonlySet<string> = new Set(LOG_SUBSYSTEMS)

function isLogSubsystem(value: string): value is LogSubsystem {
  return SUBSYSTEMS.has(value)
}

function subsystemOf(kind: string): LogSubsystem | null {
  const prefix = kind.slice(0, Math.max(kind.indexOf('.'), 0))
  return isLogSubsystem(prefix) ? prefix : null
}

/** Adds the focus row's values to each selection lacking them; never removes; text untouched. */
export function nudgeCallLog(
  slot: CallLogSlot,
  actionId: string,
  focus: HttpCall | undefined,
): CallLogSlot {
  if (focus === undefined) return { ...slot, actionId, focusId: null }
  const bucket = statusBucket(focus.status)
  return {
    ...slot,
    states: withValue(slot.states, focus.state),
    hiddenSources:
      focus.source === undefined
        ? slot.hiddenSources
        : withoutValue(slot.hiddenSources, focus.source),
    buckets: bucket === null ? slot.buckets : withValue(slot.buckets, bucket),
    actionId,
    expandedId: focus.id,
    focusId: focus.id,
  }
}

/** Adds the focus row's level and subsystem to each selection lacking them; Kind text untouched. */
export function nudgeLogs(slot: LogsSlot, actionId: string, focus: LogEntry | undefined): LogsSlot {
  if (focus === undefined) return { ...slot, actionId, focusId: null }
  const subsystem = subsystemOf(focus.kind)
  return {
    ...slot,
    levels: withValue(slot.levels, focus.level),
    subsystems: subsystem === null ? slot.subsystems : withValue(slot.subsystems, subsystem),
    actionId,
    expandedId: focus.id,
    focusId: focus.id,
  }
}
