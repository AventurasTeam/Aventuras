import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import {
  branches,
  deltas,
  stories,
  storyEntries,
  type DbCtx,
  type NewDelta,
  type NewStoryEntry,
} from '@/lib/db'
import { plannedQueries } from '@/lib/db/__tests__/query-plans'
import { createTestDb } from '@/lib/db/__tests__/test-db'

import { readTurnBoundaries } from './turn-boundaries'

const MAIN = 'br_main'
const FORK = 'br_fork'

let db: DbCtx['db']
let sqlite: DatabaseSync

function entry(id: string, position: number, kind: NewStoryEntry['kind']): NewStoryEntry {
  return { id, branchId: MAIN, position, kind, content: 'prose', createdAt: position }
}

function delta(logPosition: number, targetId: string, over: Partial<NewDelta> = {}): NewDelta {
  return {
    id: `delta_${logPosition}`,
    branchId: MAIN,
    entryId: targetId,
    actionId: `act_${logPosition}`,
    logPosition,
    source: 'user_edit',
    targetTable: 'story_entries',
    targetId,
    op: 'create',
    undoPayload: null,
    createdAt: logPosition,
    ...over,
  }
}

const onFork = <T extends { branchId: string }>(rows: readonly T[]): T[] =>
  rows.map((row) => ({ ...row, branchId: FORK }))

const SHARED_ENTRIES = [
  entry('entry_1', 1, 'opening'),
  entry('entry_2', 2, 'user_action'),
  entry('entry_3', 3, 'ai_reply'),
]
// Rows 3 and 4 are on the first reply, and neither created it.
const SHARED_DELTAS = [
  delta(1, 'entry_2'),
  delta(2, 'entry_3'),
  delta(3, 'entry_3', { op: 'update', undoPayload: { content: 'before' } }),
  delta(4, 'entry_3', { targetTable: 'translations' }),
]

beforeEach(async () => {
  const test = await createTestDb()
  db = test.db
  sqlite = test.sqlite
  // SQLite reverses every unordered read, so an index's own order can't pass for a sort.
  sqlite.exec('PRAGMA reverse_unordered_selects = ON')
  await db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
  await db.insert(branches).values([
    { id: MAIN, storyId: 's1', name: 'main', createdAt: 1 },
    { id: FORK, storyId: 's1', name: 'fork-1', createdAt: 2 },
  ])
  await db
    .insert(storyEntries)
    .values([
      entry('entry_6', 6, 'ai_reply'),
      entry('entry_5', 5, 'user_action'),
      entry('entry_4', 4, 'system'),
      ...[...SHARED_ENTRIES].reverse(),
      ...onFork([entry('entry_f4', 4, 'user_action'), ...SHARED_ENTRIES]),
    ])
  await db
    .insert(deltas)
    .values([
      ...SHARED_DELTAS,
      delta(5, 'entry_4'),
      delta(6, 'entry_5'),
      delta(7, 'entry_6'),
      ...onFork([...SHARED_DELTAS, delta(5, 'entry_f4')]),
    ])
})

describe('readTurnBoundaries', () => {
  it("gives the branch's entries by position, system aside, each with its create's position", async () => {
    expect(await readTurnBoundaries(db, MAIN)).toEqual([
      { entryId: 'entry_1', position: 1, kind: 'opening', createPosition: null },
      { entryId: 'entry_2', position: 2, kind: 'user_action', createPosition: 1 },
      { entryId: 'entry_3', position: 3, kind: 'ai_reply', createPosition: 2 },
      { entryId: 'entry_5', position: 5, kind: 'user_action', createPosition: 6 },
      { entryId: 'entry_6', position: 6, kind: 'ai_reply', createPosition: 7 },
    ])
  })

  it("gives a fork its own rows, the parent's later ones left out", async () => {
    expect(await readTurnBoundaries(db, FORK)).toEqual([
      { entryId: 'entry_1', position: 1, kind: 'opening', createPosition: null },
      { entryId: 'entry_2', position: 2, kind: 'user_action', createPosition: 1 },
      { entryId: 'entry_3', position: 3, kind: 'ai_reply', createPosition: 2 },
      { entryId: 'entry_f4', position: 4, kind: 'user_action', createPosition: 5 },
    ])
  })

  it('is empty for a branch with no entries', async () => {
    expect(await readTurnBoundaries(db, 'br_gone')).toEqual([])
  })

  it('probes the log through the chain index, once per entry, and sorts nothing', async () => {
    const queries = await plannedQueries(sqlite, (planned) => readTurnBoundaries(planned, MAIN))

    expect(queries).toHaveLength(1)
    const plan = queries[0].plan.join('\n')
    expect(plan).toContain('deltas USING INDEX deltas_chain_idx (branch_id=? AND target_id=?')
    expect(plan).not.toContain('SCAN')
    expect(plan).not.toContain('TEMP B-TREE')
  })
})
