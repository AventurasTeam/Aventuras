import { NATIVE_CHANNELS } from '../native/channels'
import type { MainLogLevel, MainLogRecord } from '../native/types'

export const MAIN_LOG_SUBSYSTEMS = ['app', 'bootstrap', 'embedder'] as const
type MainLogSubsystem = (typeof MAIN_LOG_SUBSYSTEMS)[number]
type MainLogKind = `${MainLogSubsystem}.${string}`

export const MAIN_LOG_BUFFER_CAP = 100

// The renderer always records these; main prints them too, so a windowless fault reaches stderr.
export const MAIN_MIRRORED_KINDS: ReadonlySet<MainLogKind> = new Set<MainLogKind>([
  'app.unhandled_rejection',
  'app.rejection_handled_late',
])

type TeardownEvent = 'destroyed' | 'render-process-gone' | 'did-navigate'

// A reload commits a did-navigate; a router transition raises did-navigate-in-page and keeps it.
const TEARDOWN_EVENTS: readonly TeardownEvent[] = [
  'destroyed',
  'render-process-gone',
  'did-navigate',
]

export type MainLogSender = {
  send(channel: typeof NATIVE_CHANNELS.mainLog, record: MainLogRecord): void
  isDestroyed(): boolean
  isCrashed(): boolean
  on(event: TeardownEvent, listener: () => void): unknown
  removeListener(event: TeardownEvent, listener: () => void): unknown
}

type MainLogFn = (kind: MainLogKind, fields?: Record<string, unknown>) => void

const MAX_DEPTH = 6
const CIRCULAR = '[Circular]'
const TOO_DEEP = '[MaxDepth]'
const UNSERIALIZABLE = '[Unserializable]'

const buffer: MainLogRecord[] = []
const subscribers = new Map<MainLogSender, () => void>()

function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cleanEntries(
  value: object,
  depth: number,
  ancestors: readonly object[],
): Record<string, unknown> {
  return Object.fromEntries(
    Object.keys(value).map((key) => [
      key,
      cleanRead(() => Reflect.get(value, key), depth, ancestors),
    ]),
  )
}

function cleanRead(read: () => unknown, depth: number, ancestors: readonly object[]): unknown {
  try {
    return clean(read(), depth, ancestors)
  } catch {
    return UNSERIALIZABLE
  }
}

function clean(value: unknown, depth: number, ancestors: readonly object[]): unknown {
  if (typeof value === 'bigint' || typeof value === 'symbol') return value.toString()
  if (typeof value === 'function') return `[Function: ${value.name || 'anonymous'}]`
  if (typeof value !== 'object' || value === null) return value
  if (ancestors.includes(value)) return CIRCULAR
  if (depth > MAX_DEPTH) return TOO_DEEP
  if (value instanceof Error) {
    return {
      name: String(value.name),
      message: String(value.message),
      stack: typeof value.stack === 'string' ? value.stack : '',
    }
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString()
  }
  const path = [...ancestors, value]
  if (Array.isArray(value)) {
    return value.map((item: unknown) => cleanRead(() => item, depth + 1, path))
  }
  return cleanEntries(value, depth + 1, path)
}

/** `fields` as structured-clone-safe plain values; `{}` for a non-record. Never throws. */
export function sanitizeFields(fields: unknown): Record<string, unknown> {
  try {
    return isRecord(fields) ? cleanEntries(fields, 1, [fields]) : {}
  } catch {
    return {}
  }
}

function keepNewest(): void {
  if (buffer.length > MAIN_LOG_BUFFER_CAP) buffer.splice(0, buffer.length - MAIN_LOG_BUFFER_CAP)
}

function sendTo(sender: MainLogSender, record: MainLogRecord): boolean {
  try {
    // Electron's send to a crashed page returns normally, so only this check sees the loss.
    if (sender.isDestroyed() || sender.isCrashed()) return false
    sender.send(NATIVE_CHANNELS.mainLog, record)
    return true
  } catch {
    return false
  }
}

function deliver(record: MainLogRecord): void {
  let delivered = 0
  for (const sender of [...subscribers.keys()]) {
    if (sendTo(sender, record)) delivered += 1
  }
  if (delivered > 0) return
  buffer.push(record)
  keepNewest()
}

// Spliced before the first send, so a send that re-enters subscribe finds nothing left to drain.
function drainTo(sender: MainLogSender): void {
  const drained = buffer.splice(0)
  const unsent = drained.findIndex((record) => !sendTo(sender, record))
  if (unsent === -1) return
  buffer.unshift(...drained.slice(unsent))
  keepNewest()
}

export function subscribeMainLogs(sender: MainLogSender): void {
  // A reloaded page keeps its sender: its subscribe replaces the old page's registration.
  subscribers.get(sender)?.()
  const teardown = (): void => {
    if (subscribers.get(sender) !== teardown) return
    subscribers.delete(sender)
    for (const event of TEARDOWN_EVENTS) sender.removeListener(event, teardown)
  }
  subscribers.set(sender, teardown)
  for (const event of TEARDOWN_EVENTS) sender.on(event, teardown)
  drainTo(sender)
}

export function unsubscribeMainLogs(sender: MainLogSender): void {
  subscribers.get(sender)?.()
}

export function __resetMainLogForTest(): void {
  for (const teardown of [...subscribers.values()]) teardown()
  buffer.length = 0
}

function mirror(record: MainLogRecord): void {
  try {
    console[record.level](record.kind, record.fields)
  } catch {
    // A console that throws must not cost the renderer the record. A closed stderr's error comes
    // later, as an event ignoreStdioErrors swallows.
  }
}

function emitMain(level: MainLogLevel, kind: MainLogKind, fields: unknown): void {
  try {
    const record: MainLogRecord = {
      level,
      kind,
      fields: sanitizeFields(fields),
      emittedAt: Date.now(),
    }
    if (MAIN_MIRRORED_KINDS.has(kind)) mirror(record)
    deliver(record)
  } catch {
    // Main's process listeners log through here, where a throw would raise another fault.
  }
}

export const mainLog: { error: MainLogFn; warn: MainLogFn; debug: MainLogFn } = {
  error: (kind, fields) => emitMain('error', kind, fields),
  warn: (kind, fields) => emitMain('warn', kind, fields),
  debug: (kind, fields) => emitMain('debug', kind, fields),
}
