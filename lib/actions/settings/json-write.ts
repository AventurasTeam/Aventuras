import { sql, type AnyColumn, type SQL } from 'drizzle-orm'

// SQLite has no JSON-typed bind parameter, so the payload crosses as TEXT and
// json_set / json_insert would store it as a quoted JSON string rather than the
// value it encodes. json() re-parses it, keeping booleans, numbers and objects
// their own types through the round-trip. (json_patch parses TEXT on its own,
// but the wrapper stays uniform so no call site has to track which does.)
export function jsonArg(value: unknown): SQL {
  return sql`json(${JSON.stringify(value)})`
}

/**
 * RFC 7386 merge of `patch` onto a JSON object column, inside SQLite: absent keys keep their stored
 * value (no stale-snapshot clobber between writers); a `null` patch value deletes its key, so a
 * value that may itself hold `null` (a profile's `customJson`) must not go through this merge:
 * write it whole.
 */
export function jsonMergeObject(column: AnyColumn, patch: object): SQL {
  return sql`json_patch(${column}, ${jsonArg(patch)})`
}

/**
 * Rebuilds a JSON array column, replacing the element whose `$.id` is `id` with `rewrite(element)`;
 * siblings pass through. `rewrite` runs at SQL build time, so a throw lands before any statement.
 * Its own subqueries must not alias `elem`.
 */
export function jsonRewriteArrayElementById(
  column: AnyColumn,
  id: string,
  rewrite: (elem: SQL) => SQL,
): SQL {
  return sql`(SELECT json_group_array(
    CASE WHEN json_extract(elem.value, '$.id') = ${id}
         THEN json(${rewrite(sql`elem.value`)})
         ELSE elem.value END)
    FROM json_each(${column}) elem)`
}
