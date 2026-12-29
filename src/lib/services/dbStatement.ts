declare const statementBrand: unique symbol

/** No booleans: write 1 or 0. The SQL plugin would store one as the text `true` or `false`. */
export type SqlValue = string | number | null

/** A statement and its bound values. Only `statement` makes one. */
export interface DbStatement {
  readonly [statementBrand]: true
  sql: string
  params: SqlValue[]
}

export function statement(sql: string, params: SqlValue[]): DbStatement {
  return { sql, params } as DbStatement
}
