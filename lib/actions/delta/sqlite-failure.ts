/** What SQLite's constraint text names: its table when it names one, and the kind with its subject. */
export type ParsedSqliteFailure = { tableName?: string; constraintViolated: string }

const IDENT = '[A-Za-z_][A-Za-z0-9_]*'
const COLUMN = `${IDENT}\\.${IDENT}`

// Searched, never anchored: Electron's IPC and expo-sqlite each put text before SQLite's.
const UNIQUE_INDEX = new RegExp(`UNIQUE constraint failed: index '(${IDENT})'`)
const UNIQUE_COLUMNS = new RegExp(`UNIQUE constraint failed: (${COLUMN}(?:, ${COLUMN})*)`)
const NOT_NULL = new RegExp(`NOT NULL constraint failed: (${COLUMN})`)
const CHECK = new RegExp(`CHECK constraint failed: (${IDENT})`)
const FOREIGN_KEY = 'FOREIGN KEY constraint failed'

function tableOf(column: string): string {
  return column.slice(0, column.indexOf('.'))
}

export function parseSqliteFailure(message: string): ParsedSqliteFailure | null {
  const index = UNIQUE_INDEX.exec(message)
  if (index) return { constraintViolated: `UNIQUE index '${index[1]}'` }
  const unique = UNIQUE_COLUMNS.exec(message)
  if (unique) return { tableName: tableOf(unique[1]), constraintViolated: `UNIQUE ${unique[1]}` }
  const notNull = NOT_NULL.exec(message)
  if (notNull)
    return { tableName: tableOf(notNull[1]), constraintViolated: `NOT NULL ${notNull[1]}` }
  const check = CHECK.exec(message)
  if (check) return { constraintViolated: `CHECK ${check[1]}` }
  if (message.includes(FOREIGN_KEY)) return { constraintViolated: 'FOREIGN KEY' }
  return null
}
