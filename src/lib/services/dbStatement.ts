export interface DbStatement {
  sql: string
  params: unknown[]
}

export function statement(sql: string, params: unknown[]): DbStatement {
  return { sql, params }
}
