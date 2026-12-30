import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { branches, deltas, stories, type DbCtx, type Delta, type NewDelta } from '@/lib/db'
import { plannedQueries } from '@/lib/db/__tests__/query-plans'
import { createTestDb } from '@/lib/db/__tests__/test-db'

import {
  countDeltaLog,
  countDeltaLogThrough,
  cursorOf,
  loadDeltaLogPage,
  readDeltaRow,
  readTurnDeltas,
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
let sqlite: DatabaseSync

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

const down = (from: number): number[] => Array.from({ length: from }, (_, i) => from - i)

async function pages(query: Omit<DeltaLogQuery, 'cursor'>): Promise<(readonly Delta[])[]> {
  const read: (readonly Delta[])[] = []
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
  sqlite = test.sqlite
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

describe('the delta log in This branch, where a later position has an earlier time', () => {
  it('orders and pages by log position alone', async () => {
    await seed([delta(1), delta(2), delta(3, { createdAt: 1500 })])
    const read = await pages({ scope: BRANCH, filters: NO_FILTERS, limit: 1 })
    expect(read.flat().map(key)).toEqual(['br_main:delta_3', 'br_main:delta_2', 'br_main:delta_1'])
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

  // Counted, not paged: a cursor that ranks them by id alone would page round them for ever.
  it('ranks two rows of one position and time by their branch before their id', async () => {
    const main = delta(2, { id: 'delta_a' })
    await seed([main, delta(2, { id: 'delta_z', branchId: FORK })])
    const { rows } = await loadDeltaLogPage(db, { scope: STORY, filters: NO_FILTERS, cursor: null })
    expect(rows.map(key)).toEqual(['br_fork:delta_z', 'br_main:delta_a'])
    expect(
      await countDeltaLogThrough(db, {
        scope: STORY,
        filters: NO_FILTERS,
        through: cursorOf(rows[1]),
      }),
    ).toBe(2)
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

describe('readDeltaRow', () => {
  beforeEach(async () => {
    // The fork's rewind rewrote its copy of row 4.
    const fork = copied(LOG).map((row) =>
      row.id === 'delta_4' ? { ...row, undoPayload: { title: 'Broken Pact' } } : row,
    )
    await seed([...LOG, ...fork])
  })

  it("reads the given branch's copy", async () => {
    expect(await readDeltaRow(db, MAIN, 'delta_4')).toMatchObject({
      branchId: 'br_main',
      undoPayload: { title: 'Iron Pact' },
    })
    expect(await readDeltaRow(db, FORK, 'delta_4')).toMatchObject({
      branchId: 'br_fork',
      undoPayload: { title: 'Broken Pact' },
    })
  })

  it('is null for a row its branch lacks', async () => {
    expect(await readDeltaRow(db, MAIN, 'delta_999')).toBeNull()
    expect(await readDeltaRow(db, OTHER, 'delta_4')).toBeNull()
  })

  it('is null for a row the text hides, under the condition the page read uses', async () => {
    const text: DeltaLogTextMatch = {
      ...NO_TEXT,
      targets: [{ branchId: FORK, table: 'threads', id: 'thr_pact' }],
    }
    expect(await readDeltaRow(db, FORK, 'delta_4', text)).toMatchObject({ id: 'delta_4' })
    expect(await readDeltaRow(db, FORK, 'delta_9', text)).toBeNull()
    expect(await readDeltaRow(db, MAIN, 'delta_4', text)).toBeNull()
    expect(await readDeltaRow(db, FORK, 'delta_4', NO_TEXT)).toBeNull()
    expect(await readDeltaRow(db, FORK, 'delta_4', null)).toMatchObject({ id: 'delta_4' })
  })
})

describe('countDeltaLog', () => {
  it("counts one branch, or every branch's rows with the copies", async () => {
    await seed(FORKED)
    expect(await countDeltaLog(db, BRANCH)).toBe(5)
    expect(await countDeltaLog(db, { kind: 'branch', branchId: FORK })).toBe(4)
    expect(await countDeltaLog(db, STORY)).toBe(9)
  })

  it('is 0 for a story with no branches', async () => {
    await seed(FORKED)
    expect(await countDeltaLog(db, { kind: 'story', branchIds: [] })).toBe(0)
  })
})

describe('countDeltaLogThrough', () => {
  const through = (branchId: string, logPosition: number): DeltaLogCursor => ({
    createdAt: logPosition * 1000,
    logPosition,
    branchId,
    id: `delta_${logPosition}`,
  })

  it.each<[string, DeltaLogScope, number[]]>([
    ['This branch', BRANCH, [1, 2, 3, 4, 5]],
    ['All branches', STORY, [1, 2, 3, 4, 5, 6, 7, 8, 9]],
  ])(
    'counts from the top down to a row, itself included, in the order of %s',
    async (_name, scope, counts) => {
      await seed(FORKED)
      const rows = (await pages({ scope, filters: NO_FILTERS })).flat()
      const counted: number[] = []
      for (const row of rows)
        counted.push(
          await countDeltaLogThrough(db, { scope, filters: NO_FILTERS, through: cursorOf(row) }),
        )
      expect(counted).toEqual(counts)
    },
  )

  it('counts by log position in This branch where a later one has an earlier time', async () => {
    await seed([delta(1), delta(2), delta(3, { createdAt: 1500 })])
    const counted: number[] = []
    for (const row of (await pages({ scope: BRANCH, filters: NO_FILTERS })).flat())
      counted.push(
        await countDeltaLogThrough(db, {
          scope: BRANCH,
          filters: NO_FILTERS,
          through: cursorOf(row),
        }),
      )
    expect(counted).toEqual([1, 2, 3])
  })

  it('counts the rows that pass the filters alone, whether or not the row itself does', async () => {
    await seed([...LOG, ...copied(LOG)])
    // Threads sit at positions 10, 9, 7 and 4; row 5 is an awareness row.
    const filters: DeltaLogFilters = { ...NO_FILTERS, tables: ['threads'] }
    const count = (scope: DeltaLogScope, to: DeltaLogCursor) =>
      countDeltaLogThrough(db, { scope, filters, through: to })
    expect(await count(BRANCH, through(MAIN, 4))).toBe(4)
    expect(await count(BRANCH, through(MAIN, 5))).toBe(3)
    expect(await count(STORY, through(FORK, 4))).toBe(7)
    expect(await count(STORY, through(MAIN, 4))).toBe(8)
    expect(await count(STORY, through(MAIN, 5))).toBe(6)
  })

  it('is 0 when no row can pass', async () => {
    await seed(FORKED)
    const filters: DeltaLogFilters = { ...NO_FILTERS, sources: [] }
    const counted = await countDeltaLogThrough(db, {
      scope: STORY,
      filters,
      through: through(MAIN, 1),
    })
    expect(counted).toBe(0)
  })
})

describe('readTurnDeltas', () => {
  // The turn's two runs wrote rows 1 and 6; row 4 is another run's, inside the edits' span.
  const TURN: readonly NewDelta[] = [
    delta(1, { actionId: 'act_turn' }),
    delta(2, { source: 'user_edit' }),
    delta(3, { source: 'user_edit' }),
    delta(4, { source: 'periodic_classifier' }),
    delta(5, { source: 'user_edit' }),
    delta(6, { actionId: 'act_fold' }),
    delta(7, { source: 'user_edit' }),
  ]
  type TurnQuery = Omit<Parameters<typeof readTurnDeltas>[1], 'branchId'>

  beforeEach(async () => {
    await seed([...TURN, ...copied(TURN)])
  })

  it.each<[string, TurnQuery, string[]]>([
    [
      "the actions' rows",
      { actionIds: ['act_turn', 'act_fold'], userEdits: null },
      ['br_main:delta_6', 'br_main:delta_1'],
    ],
    [
      'the user edits of the span too, both bounds included',
      { actionIds: ['act_turn', 'act_fold'], userEdits: { from: 3, to: 5 } },
      ['br_main:delta_6', 'br_main:delta_5', 'br_main:delta_3', 'br_main:delta_1'],
    ],
    [
      "the user edits up to the branch's head",
      { actionIds: ['act_turn'], userEdits: { from: 3, to: null } },
      ['br_main:delta_7', 'br_main:delta_5', 'br_main:delta_3', 'br_main:delta_1'],
    ],
    [
      'an edit both its action and the span name, once',
      { actionIds: ['act_3'], userEdits: { from: 3, to: 5 } },
      ['br_main:delta_5', 'br_main:delta_3'],
    ],
    [
      "the span's edits with no action",
      { actionIds: [], userEdits: { from: 3, to: 5 } },
      ['br_main:delta_5', 'br_main:delta_3'],
    ],
  ])('returns %s, newest first and on its branch alone', async (_name, query, expected) => {
    expect((await readTurnDeltas(db, { branchId: MAIN, ...query })).map(key)).toEqual(expected)
  })

  it('ends a span at 0 there, not at the head', async () => {
    const userEdits = { from: 0, to: 0 }
    expect(await readTurnDeltas(db, { branchId: MAIN, actionIds: [], userEdits })).toEqual([])
  })

  it('orders by log position where a later one has an earlier time', async () => {
    await seed([
      delta(8, { actionId: 'act_late' }),
      delta(9, { actionId: 'act_late', createdAt: 500 }),
    ])
    const rows = await readTurnDeltas(db, {
      branchId: MAIN,
      actionIds: ['act_late'],
      userEdits: null,
    })
    expect(rows.map(key)).toEqual(['br_main:delta_9', 'br_main:delta_8'])
  })

  it("returns all of a long action's rows", async () => {
    await seed(Array.from({ length: 60 }, (_, i) => delta(8 + i, { actionId: 'act_close' })))
    const rows = await readTurnDeltas(db, {
      branchId: MAIN,
      actionIds: ['act_close'],
      userEdits: null,
    })
    expect(rows).toHaveLength(60)
  })

  it('reads nothing with no action and no span', async () => {
    const select = vi.spyOn(db, 'select')
    expect(await readTurnDeltas(db, { branchId: MAIN, actionIds: [], userEdits: null })).toEqual([])
    expect(select).not.toHaveBeenCalled()
  })
})

describe('the query plans', () => {
  type PlannedRead = { name: string; run: (planned: Db) => Promise<unknown> }

  const CURSOR: DeltaLogCursor = {
    createdAt: 40_000,
    logPosition: 40,
    branchId: MAIN,
    id: 'delta_40',
  }
  const TEXT: DeltaLogTextMatch = {
    tables: ['lore'],
    targets: [{ branchId: MAIN, table: 'threads', id: 'thr_pact' }],
    paths: { threads: ['title'] },
  }
  const FILTERS: readonly [string, Partial<DeltaLogFilters>][] = [
    ['no filter', {}],
    ['a source', { sources: ['user_edit'] }],
    ['a table', { tables: ['threads'] }],
    ['a time', { since: 1_000 }],
    ['an action id', { actionId: 'act_close' }],
    ['a text', { text: TEXT }],
  ]
  const PAGED: PlannedRead[] = SCOPES.flatMap(({ name, scope }) =>
    FILTERS.flatMap(([filter, over]): PlannedRead[] => {
      const filters = { ...NO_FILTERS, ...over }
      return [
        {
          name: `${name}, ${filter}: the first page`,
          run: (planned) => loadDeltaLogPage(planned, { scope, filters, cursor: null }),
        },
        {
          name: `${name}, ${filter}: a later page`,
          run: (planned) => loadDeltaLogPage(planned, { scope, filters, cursor: CURSOR }),
        },
        {
          name: `${name}, ${filter}: the count down to a row`,
          run: (planned) => countDeltaLogThrough(planned, { scope, filters, through: CURSOR }),
        },
      ]
    }),
  )
  const COUNTS: PlannedRead[] = SCOPES.map(({ name, scope }) => ({
    name: `${name}: the count`,
    run: (planned) => countDeltaLog(planned, scope),
  }))
  const turn = (query: Omit<Parameters<typeof readTurnDeltas>[1], 'branchId'>) => (planned: Db) =>
    readTurnDeltas(planned, { branchId: MAIN, ...query })
  const READS: PlannedRead[] = [
    ...PAGED,
    ...COUNTS,
    { name: 'a row', run: (planned) => readDeltaRow(planned, MAIN, 'delta_4') },
    { name: 'a row under a text', run: (planned) => readDeltaRow(planned, MAIN, 'delta_4', TEXT) },
    {
      name: "a turn's actions",
      run: turn({ actionIds: ['act_1', 'act_2', 'act_3'], userEdits: null }),
    },
    {
      name: "a turn's actions and its edits",
      run: turn({ actionIds: ['act_1'], userEdits: { from: 3, to: 5 } }),
    },
    {
      name: "a turn's actions and its edits to the head",
      run: turn({ actionIds: ['act_1'], userEdits: { from: 3, to: null } }),
    },
    { name: "a turn's edits", run: turn({ actionIds: [], userEdits: { from: 3, to: 5 } }) },
  ]

  it('are made without statistics, as in the app, which never runs ANALYZE', () => {
    const tables = sqlite
      .prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'sqlite_stat%'")
      .all()
    expect(tables).toEqual([])
  })

  it('show a scan when a read names no branch', async () => {
    const [query] = await plannedQueries(sqlite, async (planned) => planned.select().from(deltas))
    expect(query.sql).toContain('from "deltas"')
    expect(query.params).toEqual([])
    expect(query.plan).toEqual(['SCAN deltas'])
  })

  it("give a query's bound params", async () => {
    const [query] = await plannedQueries(sqlite, (planned) =>
      readDeltaRow(planned, MAIN, 'delta_4'),
    )
    // The last one is the row limit.
    expect(query.params).toEqual(['br_main', 'delta_4', 1])
  })

  it.each(READS)('never scan the table for $name', async ({ run }) => {
    const queries = await plannedQueries(sqlite, run)
    expect(queries).toHaveLength(1)
    const { plan } = queries[0]
    expect(plan.filter((line) => line.startsWith('SCAN deltas'))).toEqual([])
    expect(plan.some((line) => line.startsWith('SEARCH deltas'))).toBe(true)
  })
})
