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
import { cloneBranch } from '@/lib/db/__tests__/two-branch'

import {
  readEntryPosition,
  readTurnAt,
  readTurnBoundaries,
  type TurnBoundary,
} from './turn-boundaries'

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

const boundary = (
  entryId: string,
  position: number,
  kind: TurnBoundary['kind'],
  createPosition: number | null,
  createActionId: string | null,
): TurnBoundary => ({ entryId, position, kind, createPosition, createActionId })

describe('readTurnBoundaries', () => {
  it("gives the branch's entries by position, system aside, each with its create's position and action id", async () => {
    // entry_3 holds two later deltas, act_3 and act_4, and neither lends it its id.
    expect(await readTurnBoundaries(db, MAIN)).toEqual([
      boundary('entry_1', 1, 'opening', null, null),
      boundary('entry_2', 2, 'user_action', 1, 'act_1'),
      boundary('entry_3', 3, 'ai_reply', 2, 'act_2'),
      boundary('entry_5', 5, 'user_action', 6, 'act_6'),
      boundary('entry_6', 6, 'ai_reply', 7, 'act_7'),
    ])
  })

  it("gives a fork its own rows, the parent's later ones left out", async () => {
    expect(await readTurnBoundaries(db, FORK)).toEqual([
      boundary('entry_1', 1, 'opening', null, null),
      boundary('entry_2', 2, 'user_action', 1, 'act_1'),
      boundary('entry_3', 3, 'ai_reply', 2, 'act_2'),
      boundary('entry_f4', 4, 'user_action', 5, 'act_5'),
    ])
  })

  it("gives an entry a branch copy carried over its parent's create action id", async () => {
    cloneBranch(sqlite, MAIN, 'br_copy')

    const rows = await readTurnBoundaries(db, 'br_copy')

    expect(rows.map(({ entryId, createActionId }) => [entryId, createActionId])).toEqual([
      ['entry_1', null],
      ['entry_2', 'act_1'],
      ['entry_3', 'act_2'],
      ['entry_5', 'act_6'],
      ['entry_6', 'act_7'],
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

describe('readTurnAt', () => {
  it('gives an entry and the next one, over a system entry between them', async () => {
    expect(await readTurnAt(db, MAIN, 'entry_3')).toEqual([
      boundary('entry_3', 3, 'ai_reply', 2, 'act_2'),
      boundary('entry_5', 5, 'user_action', 6, 'act_6'),
    ])
  })

  it.each([MAIN, FORK])(
    "gives the same two as all of the branch's rows, on %s",
    async (branchId) => {
      const all = await readTurnBoundaries(db, branchId)

      for (const [index, { entryId }] of all.entries()) {
        expect(await readTurnAt(db, branchId, entryId)).toEqual(all.slice(index, index + 2))
      }
    },
  )

  it.each([
    ['a system entry', 'entry_4'],
    ["another branch's entry", 'entry_f4'],
    ['an entry that is gone', 'entry_9'],
  ])('is empty for %s', async (_what, entryId) => {
    expect(await readTurnAt(db, MAIN, entryId)).toEqual([])
  })

  it('reads no more of the branch than the entries it gives', async () => {
    const queries = await plannedQueries(sqlite, (planned) => readTurnAt(planned, MAIN, 'entry_3'))

    expect(queries).toHaveLength(1)
    const plan = queries[0].plan.join('\n')
    expect(plan).toContain('story_entries_position_idx (branch_id=? AND position>?)')
    expect(plan).toContain('deltas USING INDEX deltas_chain_idx (branch_id=? AND target_id=?')
    expect(plan).not.toContain('SCAN')
    expect(plan).not.toContain('TEMP B-TREE')
  })
})

describe('readEntryPosition', () => {
  it("is the entry's own on its branch", async () => {
    expect(await readEntryPosition(db, MAIN, 'entry_5')).toBe(5)
    expect(await readEntryPosition(db, FORK, 'entry_f4')).toBe(4)
  })

  it.each([
    ['a system entry', 'entry_4'],
    ["another branch's entry", 'entry_f4'],
    ['an entry that is gone', 'entry_9'],
  ])('is null for %s', async (_what, entryId) => {
    expect(await readEntryPosition(db, MAIN, entryId)).toBeNull()
  })
})
