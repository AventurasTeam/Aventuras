import { sql, type SQL } from 'drizzle-orm'
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core'

/**
 * A JSON column's stored text, or null when it isn't JSON, for a read that parses it itself: the
 * column's own mapper throws on a malformed blob, which fails every row of the read.
 */
export function readableJsonText(column: AnySQLiteColumn): SQL<string | null> {
  return sql<string | null>`CASE WHEN json_valid(${column}) THEN ${column} END`
}

/**
 * A JSON column's parsed value, or null when its text isn't JSON: the column's own mapper throws on
 * a malformed blob before the caller's schema can judge it. `malformed` is JSON text to read such a
 * blob as instead, where null would mean the column is unset.
 */
export function readableJson<T = unknown>(column: AnySQLiteColumn, malformed?: SQL): SQL<T | null> {
  const text =
    malformed === undefined
      ? readableJsonText(column)
      : sql`CASE WHEN json_valid(${column}) THEN ${column} WHEN ${column} IS NOT NULL THEN ${malformed} END`
  return text.mapWith((stored: string): T | null => JSON.parse(stored) as T)
}
