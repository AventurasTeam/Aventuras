import { getTableColumns } from 'drizzle-orm'
import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core'
import { describe, expect, it } from 'vitest'

import { dbSchema } from '@/lib/db/schema'

import { resolveByActionKind, resolveByTable } from './registry'

describe('registerAllDomains', () => {
  it('registers story_entries handlers + descriptor', () => {
    expect(resolveByActionKind('createStoryEntry')).toBeDefined()
    expect(resolveByActionKind('updateStoryEntryMetadata')).toBeDefined()
    expect(resolveByTable('story_entries')?.table).toBe('story_entries')
  })

  it('registers the happenings cluster + character relationships', () => {
    expect(resolveByActionKind('createHappening')).toBeDefined()
    expect(resolveByActionKind('updateHappening')).toBeDefined()
    expect(resolveByActionKind('deleteHappening')).toBeDefined()
    expect(resolveByActionKind('createHappeningInvolvement')).toBeDefined()
    expect(resolveByActionKind('upsertHappeningAwareness')).toBeDefined()
    expect(resolveByActionKind('upsertCharacterRelationship')).toBeDefined()
    expect(resolveByTable('happenings')?.table).toBe('happenings')
    expect(resolveByTable('happening_involvements')?.table).toBe('happening_involvements')
    expect(resolveByTable('happening_awareness')?.table).toBe('happening_awareness')
    expect(resolveByTable('character_relationships')?.table).toBe('character_relationships')
  })
})

/** Every unique key of the table past its id, as column keys, the branch column left out. */
function uniqueKeysOf(table: SQLiteTable): string[][] {
  const keyOf = new Map(Object.entries(getTableColumns(table)).map(([key, col]) => [col.name, key]))
  const { indexes, uniqueConstraints, columns } = getTableConfig(table)
  const keys = [
    ...indexes.filter((i) => i.config.unique).map((i) => i.config.columns),
    ...uniqueConstraints.map((c) => c.columns),
    ...columns.filter((c) => c.isUnique).map((c) => [c]),
  ]
  return keys.map((cols) =>
    cols.flatMap((col) => {
      const key = 'name' in col ? keyOf.get(col.name) : 'an expression'
      return key === 'branchId' ? [] : [key ?? 'an unknown column']
    }),
  )
}

// generation-pipeline.md → Reverse-replay: a reversal restoring a deleted row finds a newer holder
// of its key only through the declaration; undeclared, it throws on the unique index for good.
it("declares every delta-logged table's unique key", () => {
  const unique: Record<string, string[][]> = {}
  const declared: Record<string, string[][]> = {}
  for (const table of Object.values(dbSchema)) {
    const { name } = getTableConfig(table)
    const entry = resolveByTable(name)
    if (entry === undefined) continue
    const keys = uniqueKeysOf(table)
    if (keys.length > 0) unique[name] = keys
    if (entry.naturalKey !== undefined) declared[name] = [[...entry.naturalKey]]
  }
  // Its key has no index: Plot's form and a close's merge hold an entity once per happening.
  const { happening_involvements: involvement, ...indexed } = declared
  expect(involvement).toEqual([['happeningId', 'entityId']])
  expect(unique).toEqual({
    ...indexed,
    // No writer yet. Its key can move on an update, which the closure, reading creates, would miss.
    branch_era_flips: [['atWorldtime']],
  })
  expect(declared).not.toHaveProperty('branch_era_flips')
})
