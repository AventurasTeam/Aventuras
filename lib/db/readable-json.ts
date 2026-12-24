import { sql, type SQL } from 'drizzle-orm'
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core'

/**
 * A JSON column's parsed value, or null when its text isn't JSON: the column's own mapper throws on
 * a malformed blob before the caller's schema can judge it.
 */
export function readableJson(column: AnySQLiteColumn): SQL<unknown> {
  return sql`CASE WHEN json_valid(${column}) THEN ${column} END`.mapWith((text: string): unknown =>
    JSON.parse(text),
  )
}
