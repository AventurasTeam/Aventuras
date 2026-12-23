import { generateId } from '@/lib/ids'

import { EVENT_NAME_REGEX, eventNameOf, type LogKind } from '../kinds'
import type { LogEntry, LogLevel } from '../types'
import { isDiagnosticsDebugEnabled, isDiagnosticsEnabled } from './gate'
import { diagnosticsStore } from './store'

// Run dev-only drift checks unless this is explicitly a production build. Node
// (vitest) leaves __DEV__ undefined, so the check runs there too.
export const runDriftCheck = typeof __DEV__ === 'undefined' || __DEV__

type LogOpts = { actionId?: string }
type LogFn = (kind: LogKind, fields?: Record<string, unknown>, opts?: LogOpts) => void
export type Logger = { error: LogFn; warn: LogFn; debug: LogFn }

// Bypasses the master gate on both surfaces — store write and console mirror — so the Logs
// tab and console never disagree. Unhandled rejections and uncaught errors can't be reproduced on
// request, and the retraction signals must bypass with them. Policy:
// docs/observability.md#console-mirroring.
export const ALWAYS_RECORDED: ReadonlySet<LogKind> = new Set([
  'app.unhandled_rejection',
  'app.uncaught_error',
  'app.rejection_handled_late',
  'app.rejection_tracker_unavailable',
  // With no row, no settings write sticks, the capture toggle included.
  'bootstrap.app_settings_insert_failed',
  // The recovery screen's reset overwrites the row whose failure these describe.
  'bootstrap.app_settings_hydrate_failed',
  'bootstrap.settings_reset_failed',
])

// This process's entries the gate drops while a hold is up, each re-emitted on release.
let held: (() => void)[] | null = null

/**
 * Holds every entry the gate would drop until the returned release, which re-emits them through
 * the gate as it then reads, at their own times. A main-process record is dropped, not held. Boot
 * holds across the work it does before the settings load, while the gate still reads the defaults.
 */
export function holdGatedLogs(): () => void {
  const queue: (() => void)[] = []
  held = queue
  return () => {
    if (held === queue) held = null
    for (const emitHeld of queue.splice(0)) emitHeld()
  }
}

export function isGated(level: LogLevel, kind: LogKind): boolean {
  return (
    (!isDiagnosticsEnabled() && !ALWAYS_RECORDED.has(kind)) ||
    (level === 'debug' && !isDiagnosticsDebugEnabled())
  )
}

export function emit(
  level: LogLevel,
  kind: LogKind,
  fields: Record<string, unknown>,
  actionId: string | undefined,
  emittedAt = Date.now(),
): void {
  if (isGated(level, kind)) {
    held?.push(() => emit(level, kind, fields, actionId, emittedAt))
    return
  }

  const state = diagnosticsStore.getState()
  if (runDriftCheck && !EVENT_NAME_REGEX.test(eventNameOf(kind))) {
    console.warn(
      `[diagnostics] log kind "${kind}" has a non-snake_case event name (expected /^[a-z][a-z0-9_]*$/).`,
    )
  }

  const entry: LogEntry = {
    id: generateId('log'),
    emittedAt,
    level,
    kind,
    fields,
    ...(actionId !== undefined ? { actionId } : {}),
  }
  state.pushLog(entry)

  // Mirrors on the same terms as the store write, bypassing kinds included: re-gating here
  // would leave the Logs tab holding a rejection the console never saw.
  try {
    console[level](kind, fields)
  } catch {
    /* console may be unavailable in some embedded WebViews */
  }
}

export function makeLogger(actionId?: string): Logger {
  return {
    error: (kind, fields = {}, opts) => emit('error', kind, fields, opts?.actionId ?? actionId),
    warn: (kind, fields = {}, opts) => emit('warn', kind, fields, opts?.actionId ?? actionId),
    debug: (kind, fields = {}, opts) => emit('debug', kind, fields, opts?.actionId ?? actionId),
  }
}

export const logger = makeLogger()
