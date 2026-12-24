import { beforeEach, describe, expect, it, vi } from 'vitest'

import { branches, deltas, stories, type DbCtx, type Delta, type NewDelta } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'

import {
  loadDeltaLogPage,
  type DeltaLogCursor,
  type DeltaLogFilters,
  type DeltaLogPage,
  type DeltaLogQuery,
  type DeltaLogScope,
  type DeltaLogTextMatch,
} from './delta-log-query'

type Db = DbCtx['db']

const MAIN = 'br_main'
const FORK = 'br_fork'
const OTHER = 'br_other'

const BRANCH: DeltaLogScope = { kind: 'branch', branchId: MAIN }
const STORY: DeltaLogScope = { kind: 'story', branchIds: [MAIN, FORK] }

const NO_FILTERS: DeltaLogFilters = {
  sources: null,
  tables: null,
  since: null,
  actionId: null,
  text: null,
}

const NO_TEXT: DeltaLogTextMatch = { tables: [], targets: [], paths: {} }

let db: Db

function delta(logPosition: number, over: Partial<NewDelta> = {}): NewDelta {
  return {
    id: `delta_${logPosition}`,
    branchId: MAIN,
    entryId: null,
    actionId: `act_${logPosition}`,
    logPosition,
    source: 'per_turn_classifier',
    targetTable: 'entities',
    targetId: 'char_extra',
    op: 'create',
    undoPayload: null,
    createdAt: logPosition * 1000,
    ...over,
  }
}

/** A fork's copies: id, position, action and time as they were (data-model.md → Branch model). */
const copied = (rows: readonly NewDelta[]): NewDelta[] =>
  rows.map((row) => ({ ...row, branchId: FORK }))

const seed = async (rows: readonly NewDelta[]): Promise<void> => {
  await db.insert(deltas).values([...rows])
}

/** Rows 1 to 11 each hold what one filter looks for; 12 to 120 are plain and fill two pages. */
const LOG: readonly NewDelta[] = [
  delta(1, { source: 'user_edit' }),
  delta(2, { targetTable: 'lore', targetId: 'lore_oath' }),
  delta(3, { source: 'chapter_close', actionId: 'act_close' }),
  delta(4, {
    targetTable: 'threads',
    targetId: 'thr_pact',
    op: 'update',
    undoPayload: { title: 'Iron Pact' },
  }),
  // A retrieval bump.
  delta(5, {
    targetTable: 'happening_awareness',
    targetId: 'aware_1',
    op: 'update',
    undoPayload: { retrievalCount: 2 },
  }),
  delta(6, { targetTable: 'mystery_table', targetId: 'row_1' }),
  // A delete's payload is the full row, so it holds every path.
  delta(7, {
    targetTable: 'threads',
    targetId: 'thr_gone',
    op: 'delete',
    undoPayload: { id: 'thr_gone', title: 'Gone' },
  }),
  delta(8, {
    targetTable: 'lore',
    targetId: 'lore_oath',
    op: 'update',
    undoPayload: { title: 'The Oath' },
  }),
  // The word `title` in an old value only.
  delta(9, {
    targetTable: 'threads',
    targetId: 'thr_tide',
    op: 'update',
    undoPayload: { description: 'a title nobody used' },
  }),
  delta(10, {
    targetTable: 'threads',
    targetId: 'thr_tide',
    op: 'update',
    undoPayload: { category: null },
  }),
  delta(11, {
    targetId: 'char_kael',
    op: 'update',
    undoPayload: { state: { traits: ['brave'] } },
  }),
  ...Array.from({ length: 109 }, (_, i) => delta(12 + i)),
]

// Rows 2 and 3 share a time. The fork's own row takes the position after its last copy, later than
// anything on main.
const BEFORE_FORK = [delta(1), delta(2), delta(3, { createdAt: 2000 })]
const FORKED: readonly NewDelta[] = [
  ...BEFORE_FORK,
  delta(4),
  delta(5),
  ...copied(BEFORE_FORK),
  delta(4, { id: 'delta_f4', branchId: FORK, createdAt: 6000 }),
]

const key = (row: Delta): string => `${row.branchId}:${row.id}`

/** `from` down to 1. */
const down = (from: number): number[] => Array.from({ length: from }, (_, i) => from - i)

/** Every page, first to last. */
async function pages(query: Omit<DeltaLogQuery, 'cursor'>): Promise<Delta[][]> {
  const read: Delta[][] = []
  let cursor: DeltaLogCursor | null = null
  do {
    if (read.length === 20) throw new Error('the cursor does not advance')
    const page: DeltaLogPage = await loadDeltaLogPage(db, { ...query, cursor })
    read.push(page.rows)
    cursor = page.next
  } while (cursor != null)
  return read
}

/** Both scopes over one log: `branchIds` in the order a copied row's copies list. */
const SCOPES: readonly {
  name: string
  scope: DeltaLogScope
  branchIds: readonly string[]
  pageSizes: readonly number[]
}[] = [
  { name: 'This branch', scope: BRANCH, branchIds: [MAIN], pageSizes: [50, 50, 20] },
  {
    name: 'All branches',
    scope: STORY,
    branchIds: [FORK, MAIN],
    pageSizes: [50, 50, 50, 50, 40],
  },
]

beforeEach(async () => {
  const test = await createTestDb()
  db = test.db
  await db.insert(stories).values([
    { id: 's1', title: 'T', createdAt: 1, updatedAt: 1 },
    { id: 's2', title: 'Another', createdAt: 1, updatedAt: 1 },
  ])
  await db.insert(branches).values([
    { id: MAIN, storyId: 's1', name: 'main', createdAt: 1 },
    { id: FORK, storyId: 's1', name: 'fork-1', createdAt: 1 },
    { id: OTHER, storyId: 's2', name: 'main', createdAt: 1 },
  ])
  // The newest row of all, so a read that leaves its scope shows it first.
  await seed([delta(1, { branchId: OTHER, createdAt: 9_000_000 })])
})

describe.each(SCOPES)('the delta log in $name', ({ scope, branchIds, pageSizes }) => {
  const at = (...positions: number[]): string[] =>
    positions.flatMap((position) => branchIds.map((branchId) => `${branchId}:delta_${position}`))

  beforeEach(async () => {
    await seed([...LOG, ...copied(LOG)])
  })

  it('pages the whole log, 50 rows a page, with no gap or repeat', async () => {
    const read = await pages({ scope, filters: NO_FILTERS })
    expect(read.map((rows) => rows.length)).toEqual(pageSizes)
    expect(read.flat().map(key)).toEqual(at(...down(120)))
  })

  it('neither repeats nor skips a row when a delta commits between two reads', async () => {
    const first = await loadDeltaLogPage(db, { scope, filters: NO_FILTERS, cursor: null })
    await seed(branchIds.map((branchId) => delta(121, { branchId })))
    const second = await loadDeltaLogPage(db, { scope, filters: NO_FILTERS, cursor: first.next })
    expect([...first.rows, ...second.rows].map(key)).toEqual(at(...down(120)).slice(0, 100))
  })

  it('starts with a page that holds none of the rows the filters find', async () => {
    const { rows } = await loadDeltaLogPage(db, { scope, filters: NO_FILTERS, cursor: null })
    expect(Math.min(...rows.map((row) => row.logPosition))).toBeGreaterThan(11)
  })

  it.each<[string, Partial<DeltaLogFilters>, number[]]>([
    ['one source', { sources: ['chapter_close'] }, [3]],
    ['two sources', { sources: ['user_edit', 'chapter_close'] }, [3, 1]],
    ['a table', { tables: ['threads'] }, [10, 9, 7, 4]],
    ['the awareness table, a retrieval bump listed', { tables: ['happening_awareness'] }, [5]],
    ['a time, the bound included', { since: 119_000 }, [120, 119]],
    ['an action id', { actionId: 'act_close' }, [3]],
    ["an action id, on a table that isn't one of the twelve", { actionId: 'act_6' }, [6]],
    ['a table and a time together', { tables: ['threads'], since: 9_000 }, [10, 9]],
    ["a text in a table's own word", { text: { ...NO_TEXT, tables: ['lore'] } }, [8, 2]],
    [
      "a text in a field path, on that table's updates alone and never in an old value",
      { text: { ...NO_TEXT, paths: { threads: ['title'] } } },
      [4],
    ],
    [
      'a text in a nested field path',
      { text: { ...NO_TEXT, paths: { entities: ['state.traits'] } } },
      [11],
    ],
    [
      'a text in a field path whose old value was null',
      { text: { ...NO_TEXT, paths: { threads: ['category'] } } },
      [10],
    ],
    [
      'a text on any of its three parts',
      {
        text: {
          tables: ['lore'],
          targets: [
            { branchId: MAIN, table: 'threads', id: 'thr_pact' },
            { branchId: FORK, table: 'threads', id: 'thr_pact' },
          ],
          paths: { entities: ['state.traits'] },
        },
      },
      [11, 8, 4, 2],
    ],
  ])('narrows the read by %s', async (_name, over, positions) => {
    const filters = { ...NO_FILTERS, ...over }
    const { rows, next } = await loadDeltaLogPage(db, { scope, filters, cursor: null })
    expect(rows.map(key)).toEqual(at(...positions))
    expect(next).toBeNull()
  })

  it('pages the filtered rows', async () => {
    const filters: DeltaLogFilters = { ...NO_FILTERS, tables: ['threads'] }
    const read = await pages({ scope, filters, limit: 1 })
    expect(read.flat().map(key)).toEqual(at(10, 9, 7, 4))
  })

  it.each<[string, Partial<DeltaLogFilters>]>([
    ['no source selected', { sources: [] }],
    ['no table selected', { tables: [] }],
    ['a text that matches nothing', { text: NO_TEXT }],
    ['a text whose only table has no path', { text: { ...NO_TEXT, paths: { entities: [] } } }],
  ])('returns no rows with %s, and reads nothing', async (_name, over) => {
    const select = vi.spyOn(db, 'select')
    const filters = { ...NO_FILTERS, ...over }
    expect(await loadDeltaLogPage(db, { scope, filters, cursor: null })).toEqual({
      rows: [],
      next: null,
    })
    expect(select).not.toHaveBeenCalled()
  })
})

describe('the delta log in All branches, on a fork', () => {
  beforeEach(async () => {
    await seed(FORKED)
  })

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'orders by time, position, branch and id, with a page boundary every %i rows',
    async (limit) => {
      const read = await pages({ scope: STORY, filters: NO_FILTERS, limit })
      expect(read.flat().map(key)).toEqual([
        'br_fork:delta_f4',
        'br_main:delta_5',
        'br_main:delta_4',
        'br_fork:delta_3',
        'br_main:delta_3',
        'br_fork:delta_2',
        'br_main:delta_2',
        'br_fork:delta_1',
        'br_main:delta_1',
      ])
    },
  )

  it("gives the last row's four columns while rows remain, and null at the end", async () => {
    const query = { scope: STORY, filters: NO_FILTERS, cursor: null }
    expect((await loadDeltaLogPage(db, { ...query, limit: 8 })).next).toEqual({
      createdAt: 1000,
      logPosition: 1,
      branchId: 'br_fork',
      id: 'delta_1',
    })
    expect((await loadDeltaLogPage(db, { ...query, limit: 9 })).next).toBeNull()
  })

  it('reads nothing for a story with no branches', async () => {
    const select = vi.spyOn(db, 'select')
    const scope: DeltaLogScope = { kind: 'story', branchIds: [] }
    expect(await loadDeltaLogPage(db, { scope, filters: NO_FILTERS, cursor: null })).toEqual({
      rows: [],
      next: null,
    })
    expect(select).not.toHaveBeenCalled()
  })
})

describe('the delta log in This branch, on a fork', () => {
  it('orders by log position where rows share a time', async () => {
    await seed(FORKED)
    const read = await pages({ scope: BRANCH, filters: NO_FILTERS, limit: 2 })
    expect(read.flat().map(key)).toEqual([
      'br_main:delta_5',
      'br_main:delta_4',
      'br_main:delta_3',
      'br_main:delta_2',
      'br_main:delta_1',
    ])
  })
})

describe('the delta log in All branches, where main wrote a position after the fork did', () => {
  it('pages past both rows at that position, the later one first', async () => {
    const shared = [delta(1)]
    await seed([
      ...shared,
      ...copied(shared),
      delta(2, { id: 'delta_f2', branchId: FORK, createdAt: 3000 }),
      delta(2, { id: 'delta_m2', createdAt: 5000 }),
    ])
    const read = await pages({ scope: STORY, filters: NO_FILTERS, limit: 1 })
    expect(read.flat().map(key)).toEqual([
      'br_main:delta_m2',
      'br_fork:delta_f2',
      'br_fork:delta_1',
      'br_main:delta_1',
    ])
  })
})

describe('a target the text matches', () => {
  const found = async (target: DeltaLogTextMatch['targets'][number]): Promise<string[]> => {
    const filters = { ...NO_FILTERS, text: { ...NO_TEXT, targets: [target] } }
    return (await pages({ scope: STORY, filters })).flat().map(key)
  }

  beforeEach(async () => {
    await seed([...LOG, ...copied(LOG)])
  })

  it('finds its rows on its own branch, never the copies on another', async () => {
    expect(await found({ branchId: MAIN, table: 'threads', id: 'thr_pact' })).toEqual([
      'br_main:delta_4',
    ])
    expect(await found({ branchId: FORK, table: 'threads', id: 'thr_pact' })).toEqual([
      'br_fork:delta_4',
    ])
  })

  it('finds nothing under another table', async () => {
    expect(await found({ branchId: MAIN, table: 'lore', id: 'thr_pact' })).toEqual([])
  })
})
