import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import {
  branches,
  chapters,
  emptyEntityState,
  entities,
  lore,
  stories,
  threads,
  type Entity,
  type Thread,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { makeEntity, makeLore } from '@/lib/list-modules/__tests__/fixtures'

import { queryAllOf } from './__tests__/query-all'
import { readStructuralFloor, type FloorReadInput } from './floor-read'
import type { StructuralFloor } from './pools'
import { runRetrieval } from './run'
import { loadSourceRows } from './source-rows'
import type { QueryAll } from './types'

const BRANCH = 'br_1'
const KAEL = 'char_kael'
const MIRA = 'char_mira'
const HAND = 'fact_hand'
const KEY = 'item_key'
const CHEST = 'item_chest'
const HARBOUR = 'loc_harbour'
const DOCKS = 'loc_docks'
const INN = 'loc_inn'
const WAREHOUSE = 'loc_warehouse'
const MARSH = 'loc_marsh'
const SHRINE = 'loc_shrine'

const place = (
  id: string,
  name: string,
  parent: string | null,
  injectionMode: Entity['injectionMode'] = 'auto',
): Entity =>
  makeEntity({ id, kind: 'location', name, injectionMode, state: { parent_location_id: parent } })

// data-model.md → LocationState shape. The scene is inside the disabled docks, so the warehouse
// there keeps its `always`. The marsh lies elsewhere: its `disabled` beats the shrine's `always`.
const CAST: Entity[] = [
  makeEntity({
    id: KAEL,
    kind: 'character',
    name: 'Kael',
    description: 'A smuggler with a debt.',
    state: { ...emptyEntityState('character'), faction_id: HAND, inventory: [KEY] },
  }),
  makeEntity({ id: MIRA, kind: 'character', name: 'Mira', injectionMode: 'always' }),
  makeEntity({ id: HAND, kind: 'faction', name: 'The Silver Hand' }),
  makeEntity({ id: KEY, kind: 'item', name: 'Silver Key', state: { at_location_id: null } }),
  makeEntity({ id: CHEST, kind: 'item', name: 'the iron chest', state: { at_location_id: INN } }),
  place(HARBOUR, 'Vell Harbour', null),
  place(DOCKS, 'The Docks', HARBOUR, 'disabled'),
  place(INN, 'The Rusty Anchor', DOCKS),
  place(WAREHOUSE, 'The Salt Warehouse', DOCKS, 'always'),
  place(MARSH, 'The Drowned Marsh', HARBOUR, 'disabled'),
  place(SHRINE, 'The Marsh Shrine', MARSH, 'always'),
]

const thread = (id: string, title: string, over: Pick<Thread, 'status' | 'injectionMode'>) => ({
  id,
  branchId: BRANCH,
  title,
  description: 'Nobody at the inn will talk about it.',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})

async function seeded(): Promise<{ queryAll: QueryAll; input: FloorReadInput }> {
  const { db, sqlite } = await createTestDb()
  await db
    .insert(stories)
    .values({ id: 'story_1', title: 'The Drowned Coast', createdAt: 1, updatedAt: 1 })
  await db.insert(branches).values({ id: BRANCH, storyId: 'story_1', name: 'main', createdAt: 1 })
  await db.insert(entities).values(CAST)
  await db.insert(lore).values([
    makeLore({
      id: 'lore_concord',
      title: 'The Concord',
      body: 'Signed at the river mouth.',
      injectionMode: 'always',
    }),
    makeLore({ id: 'lore_tides', title: 'The tides', body: 'They come in twice a night.' }),
  ])
  await db
    .insert(threads)
    .values([
      thread('thr_heir', 'Find the heir', { status: 'active', injectionMode: 'auto' }),
      thread('thr_debt', 'The debt', { status: 'pending', injectionMode: 'always' }),
      thread('thr_ferry', 'The lost ferry', { status: 'pending', injectionMode: 'auto' }),
    ])
  await db.insert(chapters).values({
    id: 'chap_1',
    branchId: BRANCH,
    sequenceNumber: 1,
    title: 'Low water',
    summary: 'The ferry went down off the bar with the tide running out.',
    theme: 'loss',
    startEntryId: 'entry_1',
    endEntryId: 'entry_2',
    tokenCount: 42,
    closedAt: 1,
    createdAt: 1,
    updatedAt: 1,
  })
  return {
    queryAll: queryAllOf(sqlite),
    input: {
      branchId: BRANCH,
      storeEntities: await db.select().from(entities).where(eq(entities.branchId, BRANCH)),
      sceneEntityIds: [KAEL],
      currentLocationId: INN,
    },
  }
}

async function passFloor(queryAll: QueryAll, input: FloorReadInput): Promise<StructuralFloor> {
  const outcome = await runRetrieval(
    {
      queryAll,
      embedTexts: async (texts) => ({
        vectors: texts.map(() => Float32Array.from([1, 0])),
        dim: 2,
      }),
      embedRows: async () => [],
      loadStaleRows: async () => [],
      revalidateRows: async (rows) => ({ staleRows: rows, freshOps: [] }),
      runInTransaction: async () => undefined,
    },
    {
      branchId: input.branchId,
      modelId: 'stub',
      dim: 2,
      budgets: { entities: 1200, lore: 1800, happenings: 1500, threads: 400, chapters: 600 },
      query: { userAction: 'I try the key in the chest.', eraName: null, piggybackSummary: null },
      sceneCharacterIds: input.sceneEntityIds,
      sceneEntityIds: input.sceneEntityIds,
      currentLocationId: input.currentLocationId,
      storeEntities: input.storeEntities,
      recentProse: '',
      scanText: '',
      keywordRetrieval: { mode: 'boost', budgetShare: 0.5, cascade: false, cascadeMaxDepth: 2 },
    },
  )
  if (!outcome.ok) throw new Error('the pass failed')
  return outcome.floor
}

const isEmpty = (value: unknown): boolean =>
  value === null ||
  (Array.isArray(value) && value.length === 0) ||
  (value instanceof Set && value.size === 0)

describe('readStructuralFloor', () => {
  it('seats what a pass over the same scene seats, views aside', async () => {
    const { queryAll, input } = await seeded()
    const { views: _readViews, ...read } = (await readStructuralFloor(queryAll, input)).floor
    const { views: _passViews, ...pass } = await passFloor(queryAll, input)

    expect(read).toEqual(pass)
    // Two floors of nothing are equal too, so every field compared has to hold something.
    const empty = Object.entries(read).flatMap(([field, value]) => (isEmpty(value) ? [field] : []))
    expect(empty).toEqual([])
    expect(read.alwaysEntities.map((e) => e.id).sort()).toEqual([MIRA, WAREHOUSE])
  })

  it('hands back the rows it read and the places disabled around the scene', async () => {
    const { queryAll, input } = await seeded()
    const { sourceRows, disabledPlaceIds } = await readStructuralFloor(queryAll, input)

    expect(sourceRows).toEqual(await loadSourceRows(queryAll, BRANCH))
    expect(sourceRows.lore).toHaveLength(2)
    expect(sourceRows.chapters).toHaveLength(1)
    expect(disabledPlaceIds).toEqual(new Set([DOCKS, MARSH, SHRINE]))
  })

  it('issues reads alone', async () => {
    const { queryAll, input } = await seeded()
    const issued: string[] = []
    await readStructuralFloor((sql, params) => {
      issued.push(sql)
      return queryAll(sql, params)
    }, input)

    expect(issued.length).toBeGreaterThan(0)
    expect(issued.filter((sql) => !sql.startsWith('SELECT '))).toEqual([])
  })

  it('rejects when a read does', async () => {
    const locked: QueryAll = async () => {
      throw new Error('database is locked')
    }

    await expect(
      readStructuralFloor(locked, {
        branchId: BRANCH,
        storeEntities: [],
        sceneEntityIds: [],
        currentLocationId: null,
      }),
    ).rejects.toThrow('database is locked')
  })
})
