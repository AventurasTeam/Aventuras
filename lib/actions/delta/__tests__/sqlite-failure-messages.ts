// Captured through the app's runInTransaction on each shipped runtime: unit tests run Node's
// SQLite, whose wrapper around SQLite's text is neither of these.

export type SqliteFailureKind =
  | 'unique-primary-key'
  | 'unique-two-columns'
  | 'not-null'
  | 'check'
  | 'foreign-key'
  | 'unique-expression-index'

export type SqliteFailureMessage = {
  readonly platform: 'desktop' | 'android'
  /** e.g. 'Electron 41.2.2, SQLite 3.x.y' or 'expo-sqlite 55.0.16, SQLite 3.x.y'. */
  readonly runtime: string
  readonly kind: SqliteFailureKind
  /** The rejection's `message`, verbatim. */
  readonly message: string
  /** True for a string not captured on the runtime, built from SQLite's documented text. */
  readonly synthetic: boolean
  /** What `parseSqliteFailure` must return for it. */
  readonly expected: { readonly tableName?: string; readonly constraintViolated: string }
}

type Capture = Pick<SqliteFailureMessage, 'message' | 'synthetic' | 'expected'>

const DESKTOP_RUNTIME = 'Electron 41.2.2, SQLite 3.51.2'

const DESKTOP: Record<SqliteFailureKind, Capture> = {
  'unique-primary-key': {
    message:
      "Error invoking remote method 'db:transaction': Error: UNIQUE constraint failed: entities.branch_id, entities.id",
    synthetic: false,
    expected: {
      tableName: 'entities',
      constraintViolated: 'UNIQUE entities.branch_id, entities.id',
    },
  },
  'unique-two-columns': {
    message:
      "Error invoking remote method 'db:transaction': Error: UNIQUE constraint failed: deltas.branch_id, deltas.id",
    synthetic: false,
    expected: { tableName: 'deltas', constraintViolated: 'UNIQUE deltas.branch_id, deltas.id' },
  },
  'not-null': {
    message:
      "Error invoking remote method 'db:transaction': Error: NOT NULL constraint failed: entities.name",
    synthetic: false,
    expected: { tableName: 'entities', constraintViolated: 'NOT NULL entities.name' },
  },
  check: {
    message:
      "Error invoking remote method 'db:transaction': Error: CHECK constraint failed: entities_lead_character",
    synthetic: false,
    expected: { constraintViolated: 'CHECK entities_lead_character' },
  },
  'foreign-key': {
    message: "Error invoking remote method 'db:transaction': Error: FOREIGN KEY constraint failed",
    synthetic: false,
    expected: { constraintViolated: 'FOREIGN KEY' },
  },
  'unique-expression-index': {
    message:
      "Error invoking remote method 'db:transaction': Error: UNIQUE constraint failed: index 'zz_sqlite_failure_probe_lower_uniq'",
    synthetic: false,
    expected: { constraintViolated: "UNIQUE index 'zz_sqlite_failure_probe_lower_uniq'" },
  },
}

const ANDROID_RUNTIME = 'expo-sqlite 55.0.16, SQLite 3.50.3'

const ANDROID: Record<SqliteFailureKind, Capture> = {
  'unique-primary-key': {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: UNIQUE constraint failed: entities.branch_id, entities.id",
    synthetic: false,
    expected: {
      tableName: 'entities',
      constraintViolated: 'UNIQUE entities.branch_id, entities.id',
    },
  },
  'unique-two-columns': {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: UNIQUE constraint failed: deltas.branch_id, deltas.id",
    synthetic: false,
    expected: { tableName: 'deltas', constraintViolated: 'UNIQUE deltas.branch_id, deltas.id' },
  },
  'not-null': {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: NOT NULL constraint failed: entities.name",
    synthetic: false,
    expected: { tableName: 'entities', constraintViolated: 'NOT NULL entities.name' },
  },
  check: {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: CHECK constraint failed: entities_lead_character",
    synthetic: false,
    expected: { constraintViolated: 'CHECK entities_lead_character' },
  },
  'foreign-key': {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: FOREIGN KEY constraint failed",
    synthetic: false,
    expected: { constraintViolated: 'FOREIGN KEY' },
  },
  'unique-expression-index': {
    message:
      "Call to function 'NativeStatement.finalizeSync' has been rejected.\n→ Caused by: Error code \u0013: UNIQUE constraint failed: index 'zz_sqlite_failure_probe_lower_uniq'",
    synthetic: false,
    expected: { constraintViolated: "UNIQUE index 'zz_sqlite_failure_probe_lower_uniq'" },
  },
}

function entriesOf(
  platform: SqliteFailureMessage['platform'],
  runtime: string,
  captures: Record<SqliteFailureKind, Capture>,
): SqliteFailureMessage[] {
  return (Object.keys(captures) as SqliteFailureKind[]).map((kind) => ({
    platform,
    runtime,
    kind,
    ...captures[kind],
  }))
}

export const SQLITE_FAILURE_MESSAGES: readonly SqliteFailureMessage[] = [
  ...entriesOf('desktop', DESKTOP_RUNTIME, DESKTOP),
  ...entriesOf('android', ANDROID_RUNTIME, ANDROID),
]
