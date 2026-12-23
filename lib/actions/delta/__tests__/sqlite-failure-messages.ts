import type { ParsedSqliteFailure } from '../sqlite-failure'

// Captured through the app's runInTransaction on each shipped runtime: unit tests run Node's
// SQLite, which adds nothing to SQLite's text.

export type SqliteFailureKind =
  | 'unique-primary-key'
  | 'unique-two-columns'
  | 'not-null'
  | 'check'
  | 'foreign-key'
  | 'unique-expression-index'

type Platform = 'desktop' | 'android'

export type CapturedFailure = {
  /** The rejection's `message`, verbatim. */
  readonly message: string
  /** What `parseSqliteFailure` must return for it. */
  readonly expected: Readonly<ParsedSqliteFailure>
}

type SqliteFailureMessage = CapturedFailure & {
  readonly platform: Platform
  /** e.g. 'Electron 41.2.2, SQLite 3.x.y' or 'expo-sqlite 55.0.16, SQLite 3.x.y'. */
  readonly runtime: string
  readonly kind: SqliteFailureKind
}

const DESKTOP_RUNTIME = 'Electron 41.2.2, SQLite 3.51.2'

const DESKTOP: Record<SqliteFailureKind, CapturedFailure> = {
  'unique-primary-key': {
    message:
      "Error invoking remote method 'db:transaction': Error: UNIQUE constraint failed: entities.branch_id, entities.id",
    expected: {
      tableName: 'entities',
      constraintViolated: 'UNIQUE entities.branch_id, entities.id',
    },
  },
  'unique-two-columns': {
    message:
      "Error invoking remote method 'db:transaction': Error: UNIQUE constraint failed: deltas.branch_id, deltas.id",
    expected: { tableName: 'deltas', constraintViolated: 'UNIQUE deltas.branch_id, deltas.id' },
  },
  'not-null': {
    message:
      "Error invoking remote method 'db:transaction': Error: NOT NULL constraint failed: entities.name",
    expected: { tableName: 'entities', constraintViolated: 'NOT NULL entities.name' },
  },
  check: {
    message:
      "Error invoking remote method 'db:transaction': Error: CHECK constraint failed: entities_lead_character",
    expected: { constraintViolated: 'CHECK entities_lead_character' },
  },
  'foreign-key': {
    message: "Error invoking remote method 'db:transaction': Error: FOREIGN KEY constraint failed",
    expected: { constraintViolated: 'FOREIGN KEY' },
  },
  'unique-expression-index': {
    message:
      "Error invoking remote method 'db:transaction': Error: UNIQUE constraint failed: index 'zz_sqlite_failure_probe_lower_uniq'",
    expected: { constraintViolated: "UNIQUE index 'zz_sqlite_failure_probe_lower_uniq'" },
  },
}

const ANDROID_RUNTIME = 'expo-sqlite 55.0.16, SQLite 3.50.3'

const ANDROID: Record<SqliteFailureKind, CapturedFailure> = {
  'unique-primary-key': {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: UNIQUE constraint failed: entities.branch_id, entities.id",
    expected: {
      tableName: 'entities',
      constraintViolated: 'UNIQUE entities.branch_id, entities.id',
    },
  },
  'unique-two-columns': {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: UNIQUE constraint failed: deltas.branch_id, deltas.id",
    expected: { tableName: 'deltas', constraintViolated: 'UNIQUE deltas.branch_id, deltas.id' },
  },
  'not-null': {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: NOT NULL constraint failed: entities.name",
    expected: { tableName: 'entities', constraintViolated: 'NOT NULL entities.name' },
  },
  check: {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: CHECK constraint failed: entities_lead_character",
    expected: { constraintViolated: 'CHECK entities_lead_character' },
  },
  'foreign-key': {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: FOREIGN KEY constraint failed",
    expected: { constraintViolated: 'FOREIGN KEY' },
  },
  'unique-expression-index': {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: UNIQUE constraint failed: index 'zz_sqlite_failure_probe_lower_uniq'",
    expected: { constraintViolated: "UNIQUE index 'zz_sqlite_failure_probe_lower_uniq'" },
  },
}

const CAPTURES: Record<Platform, Record<SqliteFailureKind, CapturedFailure>> = {
  desktop: DESKTOP,
  android: ANDROID,
}

export function capturedFailure(platform: Platform, kind: SqliteFailureKind): CapturedFailure {
  return CAPTURES[platform][kind]
}

function entriesOf(platform: Platform, runtime: string): SqliteFailureMessage[] {
  const captures = CAPTURES[platform]
  return (Object.keys(captures) as SqliteFailureKind[]).map((kind) => ({
    platform,
    runtime,
    kind,
    ...captures[kind],
  }))
}

export const SQLITE_FAILURE_MESSAGES: readonly SqliteFailureMessage[] = [
  ...entriesOf('desktop', DESKTOP_RUNTIME),
  ...entriesOf('android', ANDROID_RUNTIME),
]
