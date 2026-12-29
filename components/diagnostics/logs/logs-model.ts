import type { ChipTone } from '@/components/ui/chip'
import { subsystemOf, type LogEntry, type LogLevel } from '@/lib/diagnostics'
import { sameMembers } from '@/lib/same-members'
import { LOGS_SLOT_DEFAULTS, type LogsSlot } from '@/lib/stores'

import type { HubBadgeTone } from '../tab-badge'
import { newestFirst } from '../tab-model'

const LEVEL_TONE: Record<LogLevel, ChipTone> = {
  warn: 'warning',
  error: 'danger',
  debug: 'neutral',
}

export function logLevelTone(level: LogLevel): ChipTone {
  return LEVEL_TONE[level]
}

function kindMatches(entry: LogEntry, kind: string): boolean {
  return entry.kind.toLowerCase().includes(kind.trim().toLowerCase())
}

/** No filter enforces a minimum selection: an empty one hides every row. */
export function logMatches(entry: LogEntry, slot: LogsSlot): boolean {
  return (
    kindMatches(entry, slot.kind) &&
    slot.levels.includes(entry.level) &&
    slot.subsystems.includes(subsystemOf(entry.kind)) &&
    (slot.actionId === null || entry.actionId === slot.actionId)
  )
}

export function sortLogs(entries: readonly LogEntry[]): readonly LogEntry[] {
  return newestFirst(entries, (entry) => entry.emittedAt)
}

function worstTone(entries: readonly LogEntry[]): HubBadgeTone {
  if (entries.some((entry) => entry.level === 'error')) return 'danger'
  if (entries.some((entry) => entry.level === 'warn')) return 'warning'
  return 'neutral'
}

export function logsBadgeOf(entries: readonly LogEntry[]): { count: number; tone: HubBadgeTone } {
  return { count: entries.length, tone: worstTone(entries) }
}

/** Debug rows captured earlier outlive the toggle, so the chip stays while one is resident. */
export function debugChipListed(debugCapture: boolean, entries: readonly LogEntry[]): boolean {
  return debugCapture || entries.some((entry) => entry.level === 'debug')
}

/** The arrival's focus row, when it is resident and the Kind text, by itself, hides it. */
export function focusHiddenByKind(
  entries: readonly LogEntry[],
  slot: LogsSlot,
): LogEntry | undefined {
  if (slot.focusId === null) return undefined
  return entries.find((entry) => entry.id === slot.focusId && !kindMatches(entry, slot.kind))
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

/** Kind, Level and Subsystem at their defaults; the Turn tag aside. */
export function logFiltersAtDefault(slot: LogsSlot): boolean {
  return (
    slot.kind.trim() === LOGS_SLOT_DEFAULTS.kind &&
    sameMembers(slot.levels, LOGS_SLOT_DEFAULTS.levels) &&
    sameMembers(slot.subsystems, LOGS_SLOT_DEFAULTS.subsystems)
  )
}
