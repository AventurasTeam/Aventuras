export const LOG_SUBSYSTEMS = [
  'pipeline',
  'action_layer',
  'classifier',
  'retrieval',
  'provider',
  'embedder',
  'translation',
  'memory',
  'bootstrap',
  'calendar',
  'app',
  'reader',
  'history',
] as const

export type LogSubsystem = (typeof LOG_SUBSYSTEMS)[number]

export type LogKind = `${LogSubsystem}.${string}`

/** The half before the first dot, which `LogKind` holds to a known subsystem. */
export function subsystemOf(kind: LogKind): LogSubsystem {
  return kind.slice(0, kind.indexOf('.')) as LogSubsystem
}

// Applied to the event-name half (after the first dot) at runtime in dev builds.
export const EVENT_NAME_REGEX = /^[a-z][a-z0-9_]*$/

export function eventNameOf(kind: string): string {
  const dot = kind.indexOf('.')
  return dot === -1 ? '' : kind.slice(dot + 1)
}
