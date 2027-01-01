import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  branches,
  chapters,
  clearEmbeddingStaleOp,
  compositeText,
  emptyEntityState,
  ensureVecTables,
  entities,
  happeningAwareness,
  happenings,
  lore,
  packFloat32,
  sourceHash,
  staleRowsQuery,
  stories,
  threads,
  toEmbeddedFieldRow,
  upsertVecOps,
  VEC_FAMILIES,
  type EmbeddedFieldRow,
  type VecTargetKind,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { makeEntity, makeLore } from '@/lib/list-modules/__tests__/fixtures'
import { countTokens } from '@/lib/tokens'

import { queryAllOf } from './__tests__/query-all'
import { awarenessScope } from './awareness'
import { RANKER_DEFAULTS } from './constants'
import { tokenCost } from './ranker'
import { happeningRenderedText, loreRenderedText } from './rendered-text'
import {
  readRowCosts,
  rowsOverBudget,
  type RowCost,
  type RowCosts,
  type RowCostsInput,
} from './row-costs'
import { runRetrieval, type RetrievalSuccess } from './run'
import { RETRIEVAL_TYPES, type QueryAll, type RetrievalType } from './types'

vi.mock('@/lib/tokens', async (importOriginal) => {
  const actual = await importOriginal<{ countTokens: (text: string) => number }>()
  return { ...actual, countTokens: vi.fn(actual.countTokens) }
})

const DIM = 2
const MODEL = 'model-a'
const VECTOR = Float32Array.from([1, 0])
const TS = { createdAt: 1, updatedAt: 1 }

const WORLD = [
  makeEntity({
    id: 'char_kael',
    kind: 'character',
    name: 'Kael',
    description: 'A ferryman who reads the tide better than any chart.',
    isLead: 1,
  }),
  makeEntity({
    id: 'char_mira',
    kind: 'character',
    name: 'Mira',
    description: 'She keeps the ledger and trusts nobody else with it.',
    injectionMode: 'always',
  }),
  makeEntity({
    id: 'char_bran',
    kind: 'character',
    name: 'Bran',
    description: 'A warden with a bad knee and a good memory.',
  }),
  makeEntity({
    id: 'char_odo',
    kind: 'character',
    name: 'Odo',
    description: 'The miller, when the mill runs.',
    state: {
      ...emptyEntityState('character'),
      visual: { hair: 'grey with flour, whatever the season' },
      drives: ['get the wheel turning before the frost'],
      inventory: ['item_lantern'],
    },
  }),
  makeEntity({
    id: 'char_tam',
    kind: 'character',
    name: 'Tam',
    description: 'A boy nobody has met yet, asleep in the hayloft.',
    status: 'staged',
  }),
  makeEntity({
    id: 'char_gone',
    kind: 'character',
    name: 'Hesk',
    description: 'Buried on the east bank last spring.',
    status: 'retired',
  }),
  makeEntity({
    id: 'char_shade',
    kind: 'character',
    name: 'The Shade',
    description: 'The author is not ready for this one.',
    injectionMode: 'disabled',
  }),
  makeEntity({
    id: 'char_saint',
    kind: 'character',
    name: 'Saint Orla',
    description: 'Dead three hundred years and still consulted.',
    injectionMode: 'always',
  }),
  makeEntity({
    id: 'loc_keep',
    kind: 'location',
    name: 'Harrow Keep',
    description: 'A river fort older than the kingdom that claims it.',
  }),
  makeEntity({
    id: 'loc_mill',
    kind: 'location',
    name: 'The mill',
    description: 'Its wheel has been still since the sluice jammed.',
  }),
  makeEntity({
    id: 'loc_crypt',
    kind: 'location',
    name: 'The crypt',
    description: 'Below the chapel, and kept out of the story for now.',
    injectionMode: 'disabled',
  }),
  makeEntity({
    id: 'loc_cell',
    kind: 'location',
    name: 'The lowest cell',
    description: 'Its door opens only from the crypt.',
    state: { parent_location_id: 'loc_crypt' },
  }),
  makeEntity({
    id: 'item_lantern',
    kind: 'item',
    name: 'Brass lantern',
    description: 'Its shutter closes without a sound.',
  }),
]

const LORE = [
  makeLore({ id: 'lore_toll', title: 'The night toll', body: 'Paid to the river first.' }),
  makeLore({
    id: 'lore_ledger',
    title: 'The tide ledger',
    body: 'Every high water since the founding is entered in one hand, and nobody else may write in it.',
  }),
  makeLore({
    id: 'lore_flood',
    title: 'The long flood',
    body:
      'It stood in the lower yard for eleven weeks. The granary went first, then the chapel, and ' +
      'when the water left it took the old charter with it, so every claim on the keep since then ' +
      'rests on what somebody remembers having read.',
  }),
  makeLore({
    id: 'lore_oath',
    title: 'The warden oath',
    body: 'Spoken once, at the water gate, with both hands wet.',
    injectionMode: 'always',
  }),
  makeLore({
    id: 'lore_secret',
    title: 'Who opened the gate',
    body: 'Kept from the narrator until the last chapter.',
    injectionMode: 'disabled',
  }),
]

const HAPPENINGS = [
  {
    id: 'hap_wall',
    title: 'The east wall cracked',
    description: 'A seam ran up it overnight, wide enough for a coin.',
    commonKnowledge: 0,
  },
  {
    id: 'hap_feast',
    title: 'The harvest feast was called off',
    description: 'The granary could not cover it.',
    commonKnowledge: 1,
  },
  {
    id: 'hap_secret',
    title: 'Someone slept in the hayloft',
    description: 'The straw was still warm at noon.',
    commonKnowledge: 0,
  },
]

const SCENE = ['char_mira', 'char_bran']

const INPUT: RowCostsInput = {
  branchId: 'br_1',
  storeEntities: WORLD,
  sceneEntityIds: SCENE,
  currentLocationId: 'loc_keep',
  definition: { mode: 'adventure', narration: 'second' },
}

const noScene = (branchId: string): RowCostsInput => ({
  ...INPUT,
  branchId,
  storeEntities: [],
  sceneEntityIds: [],
  currentLocationId: null,
})

/** Every row a ranker could be asked to seat, the ones this scene seats among them. */
const COUNTED: Record<RetrievalType, string[]> = {
  entities: [
    'char_bran',
    'char_kael',
    'char_odo',
    'char_tam',
    'item_lantern',
    'loc_keep',
    'loc_mill',
  ],
  lore: ['lore_flood', 'lore_ledger', 'lore_toll'],
  happenings: ['hap_feast', 'hap_secret', 'hap_wall'],
  threads: ['thr_debt', 'thr_oar'],
  chapters: ['chap_1', 'chap_2'],
}

/** The rows this pass ranks: less its floor's, and the happening nobody in scope knows. */
const RANKED: Record<RetrievalType, string[]> = {
  ...COUNTED,
  entities: ['char_kael', 'char_odo', 'char_tam', 'item_lantern', 'loc_mill'],
  happenings: ['hap_feast', 'hap_wall'],
}

const SCRIPTS = [
  {
    id: 'lore_ja',
    title: '潮の帳面',
    body: '潮が引くと、橋のたもとに古い石段が現れる。番人は毎朝そこに立ち、水位を帳面に書き写した。',
  },
  {
    id: 'lore_emoji',
    title: 'Signal flags',
    body: 'The wall answered 🚩🏴‍☠️🔥 and the tower lit 🕯️ for the family below 👨‍👩‍👧‍👦 until dawn.',
  },
  { id: 'lore_torn', title: 'The torn page', body: 'The ink stops at TORN and never resumes.' },
]
const LONE_SURROGATE = '\uD83D'

type TestDb = Awaited<ReturnType<typeof createTestDb>>
let testDb: TestDb
let queryAll: QueryAll
let costs: RowCosts
let ranked: RetrievalSuccess['bundles']

async function seed(db: TestDb['db']): Promise<void> {
  await db.insert(stories).values({ id: 'story_1', title: 'T', ...TS })
  await db.insert(branches).values(
    ['br_1', 'br_scripts', 'br_empty'].map((id) => ({
      id,
      storyId: 'story_1',
      name: id,
      createdAt: 1,
    })),
  )
  await db.insert(entities).values(WORLD)
  await db
    .insert(lore)
    .values([...LORE, ...SCRIPTS.map((row) => makeLore({ ...row, branchId: 'br_scripts' }))])
  await db.insert(threads).values(
    (
      [
        ['thr_gate', 'Who opened the gate', 'active', 'auto'],
        ['thr_debt', 'The unpaid toll', 'pending', 'auto'],
        ['thr_oar', 'The missing oar', 'resolved', 'auto'],
        ['thr_oath', 'The broken oath', 'pending', 'always'],
        ['thr_cut', 'The cut rope', 'failed', 'disabled'],
      ] as const
    ).map(([id, title, status, injectionMode]) => ({
      id,
      branchId: 'br_1',
      title,
      description: `${title} is what the wardens argue about when the fire burns low.`,
      status,
      injectionMode,
      ...TS,
    })),
  )
  await db.insert(happenings).values(HAPPENINGS.map((row) => ({ ...row, branchId: 'br_1', ...TS })))
  await db.insert(happeningAwareness).values(
    (
      [
        ['haw_1', 'hap_wall', 'char_kael', 'saw it from the ferry'],
        ['haw_2', 'hap_wall', 'char_bran', 'heard it go'],
        ['haw_3', 'hap_secret', 'char_tam', 'it was him'],
      ] as const
    ).map(([id, happeningId, characterId, source]) => ({
      id,
      branchId: 'br_1',
      happeningId,
      characterId,
      source,
    })),
  )
  await db.insert(chapters).values(
    [
      { n: 1, title: 'A Bell Before Dawn', summary: 'Someone inside opened the water gate.' },
      { n: 2, title: 'The Dry Rope', summary: 'The bell rang with nobody on the stair.' },
    ].map(({ n, title, summary }) => ({
      id: `chap_${n}`,
      branchId: 'br_1',
      sequenceNumber: n,
      title,
      summary,
      theme: 'trust',
      startEntryId: `entry_${n}a`,
      endEntryId: `entry_${n}b`,
      tokenCount: 1,
      closedAt: 1,
      ...TS,
    })),
  )
}

const loadStaleRows = async (branchIds: readonly string[]): Promise<EmbeddedFieldRow[]> => {
  const out: EmbeddedFieldRow[] = []
  for (const kind of Object.keys(VEC_FAMILIES) as VecTargetKind[]) {
    const { sql, params } = staleRowsQuery(kind, branchIds)
    out.push(...(await queryAll(sql, params)).map((row) => toEmbeddedFieldRow(kind, row)))
  }
  return out
}

async function rank(budgets: Record<RetrievalType, number>): Promise<RetrievalSuccess['bundles']> {
  const outcome = await runRetrieval(
    {
      queryAll,
      runInTransaction: testDb.runInTransaction,
      loadStaleRows,
      revalidateRows: async (rows) => ({ staleRows: rows, freshOps: [] }),
      embedRows: async (rows) =>
        rows.flatMap((row) => [
          ...upsertVecOps(
            {
              kind: row.kind,
              id: row.id,
              branchId: row.branchId,
              modelId: MODEL,
              dim: DIM,
              sourceHash: sourceHash(compositeText(row.fields)),
              vector: packFloat32(VECTOR),
            },
            { fields: row.fields },
          ),
          clearEmbeddingStaleOp(row),
        ]),
      embedTexts: async (texts) => ({ vectors: texts.map(() => VECTOR), dim: DIM }),
    },
    {
      branchId: INPUT.branchId,
      modelId: MODEL,
      dim: DIM,
      budgets,
      query: { userAction: 'I walk the wall.', eraName: null, piggybackSummary: null },
      sceneCharacterIds: awarenessScope(SCENE, 'char_kael', INPUT.definition),
      sceneEntityIds: SCENE,
      currentLocationId: INPUT.currentLocationId,
      storeEntities: WORLD,
      recentProse: '',
      scanText: '',
      keywordRetrieval: { mode: 'boost', budgetShare: 0.5, cascade: false, cascadeMaxDepth: 2 },
    },
  )
  if (!outcome.ok) throw new Error('expected a successful pass')
  return outcome.bundles
}

const TINY = { entities: 1, lore: 1, happenings: 1, threads: 1, chapters: 1 }

beforeAll(async () => {
  testDb = await createTestDb()
  queryAll = queryAllOf(testDb.sqlite)
  await seed(testDb.db)
  await ensureVecTables(DIM, async (sql) => {
    testDb.sqlite.exec(sql)
  })
  // Before the pass, whose sync clears every stale flag: a stale row is counted.
  costs = await readRowCosts(queryAll, INPUT)
  ranked = await rank(TINY)
})

afterAll(() => {
  testDb.sqlite.close()
})

describe('readRowCosts', () => {
  it.each(RETRIEVAL_TYPES)('lists the %s a ranker could be asked to seat', (type) => {
    expect(costs[type].map((row) => row.id).sort()).toEqual(COUNTED[type])
  })

  it.each(RETRIEVAL_TYPES)("prices %s as the ranker's trace does", (type) => {
    const priced = new Map(costs[type].map((row) => [row.id, row.tokens()]))
    const traced = ranked[type].traces.map((trace) => [trace.id, trace.tokensEstimated])
    expect(Object.fromEntries(traced)).toEqual(
      Object.fromEntries(RANKED[type].map((id) => [id, priced.get(id)])),
    )
  })

  it('prices a happening nobody in scope knows without naming who does', () => {
    const { title, description } = HAPPENINGS[2]
    expect(costs.happenings.find((row) => row.id === 'hap_secret')?.tokens()).toBe(
      tokenCost(happeningRenderedText({ title, description }, null), 'happenings', {
        params: RANKER_DEFAULTS,
        countTokens,
      }),
    )
  })

  it('finds nothing on a branch with no world rows', async () => {
    const empty = await readRowCosts(queryAll, noScene('br_empty'))
    expect(empty).toEqual({ entities: [], lore: [], happenings: [], threads: [], chapters: [] })
  })

  // An encode is skipped when the ceiling fits, so a ceiling under the real cost hides the row.
  it('never puts a ceiling under the cost, whatever the script', async () => {
    // SQLite stores a lone surrogate as U+FFFD, so the torn one is put back as its row is read.
    const torn = (text: string): string => text.replace('TORN', LONE_SURROGATE)
    const tornQueryAll: QueryAll = async (sql, params) =>
      (await queryAll(sql, params)).map((row) =>
        row.map((cell) => (typeof cell === 'string' ? torn(cell) : cell)),
      )
    const { lore: rows } = await readRowCosts(tornQueryAll, noScene('br_scripts'))

    expect(rows).toHaveLength(SCRIPTS.length)
    for (const { id, title, body } of SCRIPTS) {
      const row = rows.find((r) => r.id === id)
      if (row === undefined) throw new Error(`no cost for ${id}`)
      const text = loreRenderedText({ title, body: torn(body) })
      expect(row.ceiling).toBe(Buffer.byteLength(text, 'utf8') + RANKER_DEFAULTS.typeOverhead.lore)
      expect(row.tokens()).toBeLessThanOrEqual(row.ceiling)
      expect(rowsOverBudget([row], row.tokens() - 1).over).toBe(1)
    }
  })
})

describe('rowsOverBudget', () => {
  it('counts the rows the ranker refuses as larger than the whole budget', async () => {
    const [, middle, largest] = [...costs.lore].sort((a, b) => a.tokens() - b.tokens())
    const budget = middle.tokens()
    const { lore: bundle } = await rank({ ...TINY, lore: budget })

    const refused = bundle.traces.filter((trace) => trace.dropReason === 'candidate_too_large')
    expect(refused.map((trace) => trace.id)).toEqual([largest.id])
    expect(rowsOverBudget(costs.lore, budget)).toEqual({
      over: 1,
      rows: 3,
      largest: { name: 'The long flood', tokens: largest.tokens() },
    })
  })

  const priced = (name: string, tokens: number): RowCost => ({
    id: name,
    name,
    ceiling: tokens,
    tokens: () => tokens,
  })
  const ROWS = [priced('Small', 40), priced('Large', 90), priced('Twin', 90)]

  it.each([
    ['a budget of 1 is under every row', ROWS, 1, { over: 3, rows: 3, largest: 'Large' }],
    [
      'the first of two equal rows is the largest',
      ROWS,
      89,
      { over: 2, rows: 3, largest: 'Large' },
    ],
    ['a row of exactly the budget fits', ROWS, 90, { over: 0, rows: 3, largest: null }],
    ['a budget of 0 is the type turned off', ROWS, 0, { over: 0, rows: 3, largest: null }],
    ['a type with no rows has none over', [], 1, { over: 0, rows: 0, largest: null }],
  ])('%s', (_name, rows, budget, { largest, ...counts }) => {
    expect(rowsOverBudget(rows, budget)).toEqual({
      ...counts,
      largest: largest === null ? null : { name: largest, tokens: 90 },
    })
  })

  it('encodes a row only once a budget could be too small for it, and never twice', async () => {
    const encode = vi.mocked(countTokens)
    encode.mockClear()
    const { lore: rows } = await readRowCosts(queryAll, INPUT)
    const [highest] = rows.map((row) => row.ceiling).sort((a, b) => b - a)

    rowsOverBudget(rows, highest)
    expect(encode).not.toHaveBeenCalled()
    rowsOverBudget(rows, highest - 1)
    expect(encode).toHaveBeenCalledTimes(1)
    rowsOverBudget(rows, 1)
    expect(encode).toHaveBeenCalledTimes(rows.length)
    rowsOverBudget(rows, 1)
    expect(encode).toHaveBeenCalledTimes(rows.length)
  })
})
