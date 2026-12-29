declare const statementBrand: unique symbol

/** A statement and its bound values. Only `statement` makes one. */
export interface DbStatement {
  readonly [statementBrand]: true
  sql: string
  params: unknown[]
}

export function statement(sql: string, params: unknown[]): DbStatement {
  return { sql, params } as DbStatement
}
