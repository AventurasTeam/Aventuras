import { describe, expect, it } from 'vitest'

import {
  SQLITE_FAILURE_MESSAGES,
  type SqliteFailureKind,
} from './__tests__/sqlite-failure-messages'
import { parseSqliteFailure } from './sqlite-failure'

const KINDS: readonly SqliteFailureKind[] = [
  'unique-primary-key',
  'unique-two-columns',
  'not-null',
  'check',
  'foreign-key',
  'unique-expression-index',
]

const labelled = SQLITE_FAILURE_MESSAGES.map(
  (m) => [`${m.platform} ${m.kind}${m.synthetic ? ' (synthetic)' : ''}`, m] as const,
)

const primaryKeyCaptures = SQLITE_FAILURE_MESSAGES.filter((m) => m.kind === 'unique-primary-key')

describe('parseSqliteFailure', () => {
  it.each(['desktop', 'android'] as const)('has every kind for %s', (platform) => {
    const kinds = SQLITE_FAILURE_MESSAGES.filter((m) => m.platform === platform).map((m) => m.kind)
    expect(new Set(kinds)).toEqual(new Set(KINDS))
  })

  it.each(labelled)('parses %s to its fields', (_label, m) => {
    expect(parseSqliteFailure(m.message)).toStrictEqual(m.expected)
  })

  // Each binding puts its own text before SQLite's, and a caller may add more.
  it.each(labelled)('parses %s inside a further wrapper', (_label, m) => {
    expect(parseSqliteFailure(`Uncaught (in promise) ${m.message}`)).toStrictEqual(m.expected)
  })

  // Both captured UNIQUE column lists name two columns; a one-column key names one.
  it.each(primaryKeyCaptures.map((m) => [m.platform, m.message] as const))(
    'parses a one-column list substituted into the captured %s UNIQUE message',
    (_platform, captured) => {
      const message = captured.replace('entities.branch_id, entities.id', 'stories.id')
      expect(parseSqliteFailure(message)).toEqual({
        tableName: 'stories',
        constraintViolated: 'UNIQUE stories.id',
      })
    },
  )

  it.each([['database is locked'], ['disk I/O error'], ['UNIQUE constraint failed: '], ['']])(
    'gives null for %j',
    (message) => {
      expect(parseSqliteFailure(message)).toBeNull()
    },
  )
})
