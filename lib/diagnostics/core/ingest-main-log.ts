import type { MainLogRecord } from '@/types/native'

import { LOG_SUBSYSTEMS, type LogKind } from '../kinds'
import { redactSecretsInText } from '../sinks/http-redaction'
import type { LogLevel } from '../types'
import { emit, isGated } from './logger'

// Dev-only checks run unless this is explicitly a production build, as the logger's do.
const runDriftCheck = typeof __DEV__ === 'undefined' || __DEV__

const INVALID_KIND: LogKind = 'app.main_log_invalid_kind'
const UNREPORTABLE = '<unreportable rejection reason>'
const CIRCULAR = '[Circular]'
const SUBSYSTEMS: ReadonlySet<string> = new Set(LOG_SUBSYSTEMS)

function levelOf(level: unknown): LogLevel {
  return level === 'debug' || level === 'warn' || level === 'error' ? level : 'error'
}

function isLogKind(kind: unknown): kind is LogKind {
  if (typeof kind !== 'string') return false
  const dot = kind.indexOf('.')
  return dot !== -1 && SUBSYSTEMS.has(kind.slice(0, dot))
}

function textOf(value: unknown): string {
  try {
    return String(value)
  } catch {
    return UNREPORTABLE
  }
}

function scrubText(text: string): string {
  try {
    return redactSecretsInText(text)
  } catch {
    return UNREPORTABLE
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function scrubRecord(record: object, ancestors: readonly object[]): Record<string, unknown> {
  const path = [...ancestors, record]
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, scrubValue(value, path)]),
  )
}

function scrubValue(value: unknown, ancestors: readonly object[]): unknown {
  if (typeof value === 'string') return scrubText(value)
  if (typeof value !== 'object' || value === null) return value
  if (ancestors.includes(value)) return CIRCULAR
  if (!Array.isArray(value)) return scrubRecord(value, ancestors)
  const path = [...ancestors, value]
  return value.map((item) => scrubValue(item, path))
}

/**
 * Writes one record from Electron main to the log. A malformed level becomes `error`, a kind with
 * no known subsystem (all that's checked) `app.main_log_invalid_kind`, non-record `fields` `{}`,
 * and a non-finite `emittedAt` now.
 */
export function ingestMainLog(record: MainLogRecord): void {
  const level = levelOf(record.level)
  const rawKind: unknown = record.kind
  const valid = isLogKind(rawKind)
  const kind = valid ? rawKind : INVALID_KIND
  if (!valid && runDriftCheck) {
    const printed = scrubText(textOf(rawKind))
    console.warn(`[diagnostics] main-process log kind "${printed}" has no known subsystem.`)
  }
  // Before `fields` is read: a record the gate drops is never walked.
  if (isGated(level, kind)) return

  const fields: unknown = record.fields
  const emittedAt: unknown = record.emittedAt
  emit(
    level,
    kind,
    {
      ...(isRecord(fields) ? scrubRecord(fields, []) : {}),
      ...(valid ? {} : { rawKind: scrubText(textOf(rawKind)) }),
      process: 'main',
    },
    undefined,
    typeof emittedAt === 'number' && Number.isFinite(emittedAt) ? emittedAt : Date.now(),
  )
}
