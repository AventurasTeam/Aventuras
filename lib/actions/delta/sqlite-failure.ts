/** What SQLite's constraint text names: the kind with its subject, and its table when it names a column. */
export type ParsedSqliteFailure =
  | {
      tableName: string
      constraintViolated: `UNIQUE ${string}.${string}` | `NOT NULL ${string}.${string}`
    }
  | {
      tableName?: never
      constraintViolated: `UNIQUE index '${string}'` | `CHECK ${string}` | 'FOREIGN KEY'
    }

const IDENT = '[A-Za-z_][A-Za-z0-9_]*'
const COLUMN = `${IDENT}\\.${IDENT}`

// Searched, never anchored: Electron's IPC and expo-sqlite each put text before SQLite's.
const UNIQUE_INDEX = new RegExp(`UNIQUE constraint failed: index '(${IDENT})'`)
const UNIQUE_COLUMNS = new RegExp(
  `UNIQUE constraint failed: (${IDENT})\\.(${IDENT}(?:, ${COLUMN})*)`,
)
const NOT_NULL = new RegExp(`NOT NULL constraint failed: (${IDENT})\\.(${IDENT})`)
const CHECK = new RegExp(`CHECK constraint failed: (${IDENT})`)
const FOREIGN_KEY = 'FOREIGN KEY constraint failed'

export function parseSqliteFailure(message: string): ParsedSqliteFailure | null {
  const index = UNIQUE_INDEX.exec(message)
  if (index) return { constraintViolated: `UNIQUE index '${index[1]}'` }
  const unique = UNIQUE_COLUMNS.exec(message)
  if (unique)
    return { tableName: unique[1], constraintViolated: `UNIQUE ${unique[1]}.${unique[2]}` }
  const notNull = NOT_NULL.exec(message)
  if (notNull)
    return { tableName: notNull[1], constraintViolated: `NOT NULL ${notNull[1]}.${notNull[2]}` }
  const check = CHECK.exec(message)
  if (check) return { constraintViolated: `CHECK ${check[1]}` }
  if (message.includes(FOREIGN_KEY)) return { constraintViolated: 'FOREIGN KEY' }
  return null
}
