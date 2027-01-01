import type { SqlOp } from '../types'
import { storyDefinitionSchema, type StoryDefinition } from './story-config-schema'

/** @throws naming every key the schema doesn't have. */
export function assertKnownDefinitionKeys(keys: readonly string[]): void {
  // `hasOwn`, not `in`, which would pass `constructor` and every other prototype member.
  const unknown = keys.filter((key) => !Object.hasOwn(storyDefinitionSchema.shape, key))
  if (unknown.length > 0) {
    throw new Error(`Unknown story-definition key(s): ${unknown.join(', ')}`)
  }
}

/**
 * `setSettingsKeysOps` for `stories.definition`: each key's value is replaced whole, and an empty
 * patch gives no op. Over a null column `json_set` gives null, so no key lands and the column stays
 * null: the caller checks it first.
 *
 * @throws on an unknown key, which keeps the interpolated path safe, and on an `undefined` value.
 */
export function setDefinitionKeysOps(
  storyId: string,
  values: Partial<StoryDefinition>,
  nowMs: number,
): SqlOp[] {
  const entries = Object.entries(values)
  assertKnownDefinitionKeys(entries.map(([key]) => key))
  const missing = entries.filter(([, value]) => value === undefined)
  if (missing.length > 0) {
    throw new Error(
      `Undefined value for story-definition key(s): ${missing.map(([key]) => key).join(', ')}`,
    )
  }
  if (entries.length === 0) return []
  const setArgs = entries.map(([key]) => `'$.${key}', json(?)`).join(', ')
  return [
    {
      sql: `UPDATE stories SET definition = json_set(definition, ${setArgs}), updated_at = ? WHERE id = ?`,
      params: [...entries.map(([, value]) => JSON.stringify(value)), nowMs, storyId],
    },
  ]
}
