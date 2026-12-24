import type { ChipTone } from '@/components/ui/chip' // type-only: safe under the unit project
import {
  LOG_SUBSYSTEMS,
  subsystemOf,
  type LogEntry,
  type LogKind,
  type LogLevel,
  type LogSubsystem,
} from '@/lib/diagnostics'
import { LOGS_SLOT_DEFAULTS, type LogsSlot } from '@/lib/stores'

import type { HubBadgeTone } from '../tab-badge' // type-only: safe under the unit project

const LEVEL_TONE: Record<LogLevel, ChipTone> = {
  warn: 'warning',
  error: 'danger',
  debug: 'neutral',
}

export function logLevelTone(level: LogLevel): ChipTone {
  return LEVEL_TONE[level]
}

export function kindParts(kind: LogKind): { subsystem: LogSubsystem; event: string } {
  const subsystem = subsystemOf(kind)
  return { subsystem, event: kind.slice(subsystem.length + 1) }
}

function kindMatches(entry: LogEntry, kind: string): boolean {
  return entry.kind.toLowerCase().includes(kind.trim().toLowerCase())
}

/** Reads the live row. No filter enforces a minimum selection: an empty one hides every row. */
export function logMatches(entry: LogEntry, slot: LogsSlot): boolean {
  return (
    kindMatches(entry, slot.kind) &&
    slot.levels.includes(entry.level) &&
    slot.subsystems.includes(subsystemOf(entry.kind)) &&
    (slot.actionId === null || entry.actionId === slot.actionId)
  )
}

// Ties break by buffer index: the buffer is in arrival order, so the later arrival comes first.
export function sortLogs(entries: readonly LogEntry[]): readonly LogEntry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.emittedAt - a.entry.emittedAt || b.index - a.index)
    .map(({ entry }) => entry)
}

export function logsBadgeOf(entries: readonly LogEntry[]): { count: number; tone: HubBadgeTone } {
  const tone: HubBadgeTone = entries.some((entry) => entry.level === 'error')
    ? 'danger'
    : entries.some((entry) => entry.level === 'warn')
      ? 'warning'
      : 'neutral'
  return { count: entries.length, tone }
}

export function subsystemOptions(): readonly LogSubsystem[] {
  return LOG_SUBSYSTEMS
}

/** Debug rows captured earlier outlive the toggle, so the chip stays while one is resident. */
export function debugChipListed(debugCapture: boolean, entries: readonly LogEntry[]): boolean {
  return debugCapture || entries.some((entry) => entry.level === 'debug')
}

// A null prototype or a non-callable own `toString` makes `String` itself throw.
function stringOf(fields: Readonly<Record<string, unknown>>): string {
  try {
    return String(fields)
  } catch {
    return '[object Object]'
  }
}

/** One line in the fields' own order; `String` when JSON can't hold them (a bigint, a cycle). */
export function fieldsPreview(fields: Readonly<Record<string, unknown>>): string {
  try {
    return JSON.stringify(fields)
  } catch {
    return stringOf(fields)
  }
}

export function logFieldsDisplay(
  fields: Readonly<Record<string, unknown>>,
): { kind: 'json'; data: Readonly<Record<string, unknown>> } | { kind: 'text'; text: string } {
  try {
    JSON.stringify(fields)
    return { kind: 'json', data: fields }
  } catch {
    return { kind: 'text', text: stringOf(fields) }
  }
}

export type LogsEmptyState =
  | { kind: 'buffer-empty' }
  | { kind: 'focus-hidden'; search: string; focus: LogEntry }
  | { kind: 'filters-with-tag'; actionId: string; othersAtDefault: boolean }
  | { kind: 'filters' }

/** The arrival's focus row, when it is resident and the Kind text, by itself, hides it. */
export function focusHiddenByKind(
  entries: readonly LogEntry[],
  slot: LogsSlot,
): LogEntry | undefined {
  if (slot.focusId === null) return undefined
  return entries.find((entry) => entry.id === slot.focusId && !kindMatches(entry, slot.kind))
}

export function logsEmptyState({
  total,
  visible,
  slot,
  hiddenFocus,
}: {
  total: number
  visible: number
  slot: LogsSlot
  hiddenFocus: LogEntry | undefined
}): LogsEmptyState | null {
  if (total === 0) return { kind: 'buffer-empty' }
  if (hiddenFocus !== undefined) {
    return { kind: 'focus-hidden', search: slot.kind, focus: hiddenFocus }
  }
  if (visible > 0) return null
  if (slot.actionId === null) return { kind: 'filters' }
  return {
    kind: 'filters-with-tag',
    actionId: slot.actionId,
    othersAtDefault: logFiltersAtDefault(slot),
  }
}

export function clearLogFilters(slot: LogsSlot, keepTag: boolean): LogsSlot {
  return {
    ...slot,
    kind: LOGS_SLOT_DEFAULTS.kind,
    levels: LOGS_SLOT_DEFAULTS.levels,
    subsystems: LOGS_SLOT_DEFAULTS.subsystems,
    actionId: keepTag ? slot.actionId : null,
  }
}

function sameMembers<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && b.every((value) => a.includes(value))
}

/** Kind, Level and Subsystem at their defaults; the Turn tag aside. */
export function logFiltersAtDefault(slot: LogsSlot): boolean {
  return (
    slot.kind.trim() === LOGS_SLOT_DEFAULTS.kind &&
    sameMembers(slot.levels, LOGS_SLOT_DEFAULTS.levels) &&
    sameMembers(slot.subsystems, LOGS_SLOT_DEFAULTS.subsystems)
  )
}
