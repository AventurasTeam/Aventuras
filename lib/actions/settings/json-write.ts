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
 * RFC 7386 merge of `patch` onto a JSON object column, evaluated inside SQLite.
 * Keys absent from `patch` keep their stored value, so two writers touching
 * different keys don't clobber each other through a stale snapshot. A key whose
 * patch value is `null` is deleted: that is how a settings writer removes one. A
 * value that may itself hold `null` (a profile's `customJson`) is written whole.
 */
export function jsonMergeObject(column: AnyColumn, patch: object): SQL {
  return sql`json_patch(${column}, ${jsonArg(patch)})`
}

/**
 * Rebuilds a JSON array column with the element whose `$.id` matches `id` replaced by
 * `rewrite(element)`; every sibling passes through as stored. `rewrite` runs while the SQL is
 * built, so anything it throws lands before a statement runs. Its own subqueries must not alias
 * `elem`, which names the element here.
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
