import type { DatabaseSync } from 'node:sqlite'

import { drizzle } from 'drizzle-orm/sqlite-proxy'
import { beforeEach, describe, expect, it } from 'vitest'

import {
  assets,
  branchEraFlips,
  branches,
  chapters,
  characterRelationships,
  dbSchema,
  deltas,
  entities,
  entryAssets,
  happeningAwareness,
  happeningInvolvements,
  happenings,
  lore,
  stories,
  storyEntries,
  threads,
  translations,
  type CharacterRelationship,
  type DbCtx,
  type HappeningAwareness,
  type HappeningInvolvement,
  type NewDelta,
  type NewEntity,
  type NewTranslation,
} from '@/lib/db'
import { plannedQueries } from '@/lib/db/__tests__/query-plans'
import { createTestDb, makeCallback } from '@/lib/db/__tests__/test-db'

import { targetNamer } from './delta-target-names'
import {
  loadDeltaNameMap,
  readNamingRows,
  type DeltaNameMap,
  type DeltaTargetRef,
} from './delta-target-rows'
import type { DiffTable } from './field-labels'

let db: DbCtx['db']
let sqlite: DatabaseSync

const AT = { createdAt: 1, updatedAt: 1 }

const character = (id: string, name: string, branchId = 'b1'): NewEntity => ({
  id,
  branchId,
  kind: 'character',
  name,
  status: 'active',
  injectionMode: 'auto',
  ...AT,
})

const relationship = (id: string, aId: string, bId: string): CharacterRelationship => ({
  id,
  branchId: 'b1',
  aId,
  bId,
  kind: 'ally',
  inverseKind: null,
  ...AT,
})

const involvement = (id: string, entityId: string, happeningId: string): HappeningInvolvement => ({
  id,
  branchId: 'b1',
  entityId,
  happeningId,
  role: null,
})

const awareness = (id: string, characterId: string, happeningId: string): HappeningAwareness => ({
  id,
  branchId: 'b1',
  characterId,
  happeningId,
  learnedAtEntryId: null,
  decayResistance: null,
  retrievalCount: 0,
  source: null,
})

const translation = (
  id: string,
  targetKind: NewTranslation['targetKind'],
  targetId: string,
  language: string,
): NewTranslation => ({
  id,
  branchId: 'b1',
  targetKind,
  targetId,
  field: 'name',
  language,
  translatedText: 'x',
  ...AT,
})

const logged = (
  logPosition: number,
  op: NewDelta['op'],
  targetTable: DiffTable,
  targetId: string,
  undoPayload: Record<string, unknown> | null,
  branchId = 'b1',
): NewDelta => ({
  id: `delta_${logPosition}`,
  branchId,
  entryId: null,
  actionId: `act_${logPosition}`,
  logPosition,
  source: 'user_edit',
  targetTable,
  targetId,
  op,
  undoPayload,
  createdAt: logPosition,
})

const deleted = (
  logPosition: number,
  targetTable: DiffTable,
  targetId: string,
  undoPayload: Record<string, unknown>,
  branchId = 'b1',
) => logged(logPosition, 'delete', targetTable, targetId, undoPayload, branchId)

async function nameOf(table: DiffTable, id: string, branchId = 'b1'): Promise<string> {
  return targetNamer(await readNamingRows(db, branchId, [{ table, id }]))(table, id)
}

const byTarget = (map: DeltaNameMap): Record<string, string> =>
  Object.fromEntries(map.map(({ table, id, name }) => [`${table}:${id}`, name]))

// The row and the filter must agree, so each case is read both ways.
async function expectNamed(table: DiffTable, id: string, name: string): Promise<void> {
  expect(await nameOf(table, id), `${id} asked for alone`).toBe(name)
  const inMap = (await loadDeltaNameMap(db, 'b1')).filter(
    (entry) => entry.table === table && entry.id === id,
  )
  expect(inMap, `${id} in the map, once`).toEqual([{ table, id, name }])
}

beforeEach(async () => {
  const test = await createTestDb()
  db = test.db
  sqlite = test.sqlite
  await db.insert(stories).values({ id: 's1', title: 'T', ...AT })
  await db.insert(branches).values([
    { id: 'b1', storyId: 's1', name: 'main', createdAt: 1 },
    { id: 'b2', storyId: 's1', name: 'fork-1', createdAt: 1 },
  ])
  await db.insert(entities).values([character('char_aria', 'Aria'), character('char_kael', 'Kael')])
  await db
    .insert(lore)
    .values({ id: 'lore_pact', branchId: 'b1', title: 'Iron Pact', injectionMode: 'auto', ...AT })
  await db.insert(threads).values({
    id: 'thr_siege',
    branchId: 'b1',
    title: 'The siege',
    status: 'active',
    injectionMode: 'auto',
    ...AT,
  })
  await db
    .insert(happenings)
    .values({ id: 'hap_fire', branchId: 'b1', title: 'The keep burns', ...AT })
  await db.insert(characterRelationships).values(relationship('rel_1', 'char_aria', 'char_kael'))
  await db.insert(happeningInvolvements).values(involvement('hinv_1', 'char_kael', 'hap_fire'))
  await db.insert(happeningAwareness).values(awareness('haw_1', 'char_aria', 'hap_fire'))
  await db.insert(storyEntries).values({
    id: 'ent_47',
    branchId: 'b1',
    position: 47,
    kind: 'ai_reply',
    content: 'The gate stood open.',
    createdAt: 1,
  })
  await db.insert(chapters).values({
    id: 'chap_2',
    branchId: 'b1',
    sequenceNumber: 2,
    title: 'The Keep',
    summary: 'The keep falls.',
    theme: 'loss',
    startEntryId: 'ent_47',
    endEntryId: 'ent_47',
    tokenCount: 10,
    closedAt: 1,
    ...AT,
  })
  await db
    .insert(translations)
    .values([
      translation('trans_kael', 'entity', 'char_kael', 'es'),
      translation('trans_pair', 'character_relationship', 'rel_1', 'fr'),
    ])
  await db.insert(branchEraFlips).values({
    id: 'flip_ash',
    branchId: 'b1',
    atWorldtime: 0,
    eraName: 'Age of Ash',
    createdAt: 1,
  })
  await db.insert(assets).values({ id: 'asset_1', kind: 'image', filePath: 'a.png', createdAt: 1 })
  await db.insert(entryAssets).values({
    id: 'ea_1',
    branchId: 'b1',
    entryId: 'ent_47',
    assetId: 'asset_1',
    role: 'header',
  })
})

describe('loadDeltaNameMap', () => {
  it("names every live row of the branch's twelve tables, link rows and entries included", async () => {
    expect(byTarget(await loadDeltaNameMap(db, 'b1'))).toEqual({
      'entities:char_aria': 'Entity · Aria',
      'entities:char_kael': 'Entity · Kael',
      'lore:lore_pact': 'Lore · Iron Pact',
      'threads:thr_siege': 'Thread · The siege',
      'happenings:hap_fire': 'Happening · The keep burns',
      'character_relationships:rel_1': 'Relationship · Aria ↔ Kael',
      'happening_involvements:hinv_1': 'Involvement · Kael · The keep burns',
      'happening_awareness:haw_1': 'Awareness · Aria · The keep burns',
      'story_entries:ent_47': 'Entry · entry #47',
      'chapters:chap_2': 'Chapter · Chapter 2 · The Keep',
      'translations:trans_kael': 'Translation · Kael (es)',
      'translations:trans_pair': 'Translation · Aria ↔ Kael (fr)',
      'branch_era_flips:flip_ash': 'Era flip · Age of Ash',
      'entry_assets:ea_1': 'Asset · entry #47 (header)',
    })
  })

  it('gives each row the name it has when asked for alone', async () => {
    const map = await loadDeltaNameMap(db, 'b1')
    expect(map).toHaveLength(14)
    for (const { table, id, name } of map) expect(await nameOf(table, id), id).toBe(name)
  })
})

describe('readNamingRows', () => {
  it('reads the asked rows and those their names need, naming columns alone', async () => {
    const rows = await readNamingRows(db, 'b1', [{ table: 'translations', id: 'trans_pair' }])
    expect(Object.fromEntries(rows)).toEqual({
      'translations:trans_pair': {
        row: { targetKind: 'character_relationship', targetId: 'rel_1', language: 'fr' },
      },
      'character_relationships:rel_1': { row: { aId: 'char_aria', bId: 'char_kael' } },
      'entities:char_aria': { row: { name: 'Aria' } },
      'entities:char_kael': { row: { name: 'Kael' } },
    })
  })

  it("returns the asked rows of a parent's delete and what their names need, no others", async () => {
    await db.insert(deltas).values(
      deleted(5, 'entities', 'char_zed', {
        ...character('char_zed', 'Zed'),
        involvements: [
          involvement('hinv_zed', 'char_zed', 'hap_fire'),
          involvement('hinv_other', 'char_zed', 'hap_fire'),
        ],
      }),
    )
    const rows = await readNamingRows(db, 'b1', [
      { table: 'happening_involvements', id: 'hinv_zed' },
    ])
    expect([...rows.keys()].sort()).toEqual([
      'entities:char_zed',
      'happening_involvements:hinv_zed',
      'happenings:hap_fire',
    ])
  })

  it('reads the whole branch for null targets', async () => {
    await db
      .insert(deltas)
      .values(deleted(5, 'entities', 'char_zed', { id: 'char_zed', name: 'Zed' }))
    const rows = await readNamingRows(db, 'b1', null)
    expect([...rows.keys()].sort()).toEqual([
      'branch_era_flips:flip_ash',
      'chapters:chap_2',
      'character_relationships:rel_1',
      'entities:char_aria',
      'entities:char_kael',
      'entities:char_zed',
      'entry_assets:ea_1',
      'happening_awareness:haw_1',
      'happening_involvements:hinv_1',
      'happenings:hap_fire',
      'lore:lore_pact',
      'story_entries:ent_47',
      'threads:thr_siege',
      'translations:trans_kael',
      'translations:trans_pair',
    ])
    expect(rows.get('entities:char_zed')).toEqual({ row: { name: 'Zed' } })
  })

  it('leaves out a target found nowhere, and reads nothing for no targets', async () => {
    const asked: DeltaTargetRef[] = [
      { table: 'entities', id: 'char_gone' },
      { table: 'translations', id: 'trans_gone' },
    ]
    expect((await readNamingRows(db, 'b1', asked)).size).toBe(0)
    const queries = await plannedQueries(sqlite, (planned) => readNamingRows(planned, 'b1', []))
    expect(queries).toEqual([])
  })

  it.each<readonly [DiffTable, string, Record<string, unknown>, string]>([
    ['entities', 'char_zed', { name: 'Zed' }, 'Entity · Zed'],
    ['lore', 'lore_fen', { title: 'The Fen' }, 'Lore · The Fen'],
    ['threads', 'thr_debt', { title: 'The debt' }, 'Thread · The debt'],
    ['happenings', 'hap_flood', { title: 'The flood' }, 'Happening · The flood'],
    [
      'character_relationships',
      'rel_x',
      { aId: 'char_aria', bId: 'char_kael' },
      'Relationship · Aria ↔ Kael',
    ],
    [
      'happening_involvements',
      'hinv_x',
      { entityId: 'char_aria', happeningId: 'hap_fire' },
      'Involvement · Aria · The keep burns',
    ],
    [
      'happening_awareness',
      'haw_x',
      { characterId: 'char_kael', happeningId: 'hap_fire' },
      'Awareness · Kael · The keep burns',
    ],
    ['story_entries', 'ent_12', { position: 12 }, 'Entry · entry #12'],
    ['chapters', 'chap_3', { sequenceNumber: 3, title: '' }, 'Chapter · Chapter 3'],
    [
      'translations',
      'trans_x',
      { targetKind: 'lore', targetId: 'lore_pact', language: 'es' },
      'Translation · Iron Pact (es)',
    ],
    ['branch_era_flips', 'flip_x', { eraName: 'Age of Rust' }, 'Era flip · Age of Rust'],
    ['entry_assets', 'ea_x', { entryId: 'ent_47', role: null }, 'Asset · entry #47'],
  ])('names a deleted %s row from its delete payload', async (table, id, payload, name) => {
    await db.insert(deltas).values(deleted(5, table, id, { id, ...payload }))
    await expectNamed(table, id, name)
    const found = await readNamingRows(db, 'b1', [{ table, id }])
    expect(found.get(`${table}:${id}`)).toEqual({ row: payload })
  })

  it('names an update to a since-deleted entity from the latest of its deletes', async () => {
    await db
      .insert(deltas)
      .values([
        logged(2, 'create', 'entities', 'char_zed', null),
        logged(3, 'update', 'entities', 'char_zed', { name: 'Zedd' }),
        deleted(9, 'entities', 'char_zed', { id: 'char_zed', name: 'Zed the Younger' }),
        deleted(4, 'entities', 'char_zed', { id: 'char_zed', name: 'Zed' }),
      ])
    await expectNamed('entities', 'char_zed', 'Entity · Zed the Younger')
  })

  it("names the rows an entity's delete took with it, and both their ends", async () => {
    await db.insert(deltas).values(
      deleted(5, 'entities', 'char_zed', {
        ...character('char_zed', 'Zed'),
        relationships: [relationship('rel_zed', 'char_kael', 'char_zed')],
        involvements: [involvement('hinv_zed', 'char_zed', 'hap_fire')],
        awareness: [awareness('haw_zed', 'char_zed', 'hap_fire')],
        translations: [
          translation('trans_zed', 'entity', 'char_zed', 'es'),
          translation('trans_rel_zed', 'character_relationship', 'rel_zed', 'fr'),
        ],
      }),
    )
    await expectNamed('character_relationships', 'rel_zed', 'Relationship · Kael ↔ Zed')
    await expectNamed('happening_involvements', 'hinv_zed', 'Involvement · Zed · The keep burns')
    await expectNamed('happening_awareness', 'haw_zed', 'Awareness · Zed · The keep burns')
    await expectNamed('translations', 'trans_zed', 'Translation · Zed (es)')
    await expectNamed('translations', 'trans_rel_zed', 'Translation · Kael ↔ Zed (fr)')
  })

  it("names the rows a happening's, a lore row's and a thread's delete took with it", async () => {
    await db.insert(deltas).values([
      deleted(5, 'happenings', 'hap_flood', {
        id: 'hap_flood',
        title: 'The flood',
        involvements: [involvement('hinv_flood', 'char_kael', 'hap_flood')],
        awareness: [awareness('haw_flood', 'char_aria', 'hap_flood')],
        translations: [translation('trans_flood', 'happening', 'hap_flood', 'es')],
      }),
      deleted(6, 'lore', 'lore_fen', {
        id: 'lore_fen',
        title: 'The Fen',
        translations: [translation('trans_fen', 'lore', 'lore_fen', 'es')],
      }),
      deleted(7, 'threads', 'thr_debt', {
        id: 'thr_debt',
        title: 'The debt',
        translations: [translation('trans_debt', 'thread', 'thr_debt', 'es')],
      }),
    ])
    await expectNamed('happening_involvements', 'hinv_flood', 'Involvement · Kael · The flood')
    await expectNamed('happening_awareness', 'haw_flood', 'Awareness · Aria · The flood')
    await expectNamed('translations', 'trans_flood', 'Translation · The flood (es)')
    await expectNamed('translations', 'trans_fen', 'Translation · The Fen (es)')
    await expectNamed('translations', 'trans_debt', 'Translation · The debt (es)')
  })

  it("names a translation a relationship's delete took with it", async () => {
    await db.insert(deltas).values(
      deleted(5, 'character_relationships', 'rel_zed', {
        ...relationship('rel_zed', 'char_kael', 'char_aria'),
        translations: [translation('trans_rel_zed', 'character_relationship', 'rel_zed', 'fr')],
      }),
    )
    await expectNamed('translations', 'trans_rel_zed', 'Translation · Kael ↔ Aria (fr)')
  })

  it("takes the later of a row's own delete and a parent's copy", async () => {
    const holding = (id: string, language: string) => ({
      title: 'Lost',
      translations: [translation(id, 'entity', 'char_kael', language)],
    })
    await db
      .insert(deltas)
      .values([
        deleted(3, 'translations', 'trans_a', translation('trans_a', 'entity', 'char_kael', 'de')),
        deleted(8, 'lore', 'lore_x', holding('trans_a', 'it')),
        deleted(4, 'lore', 'lore_y', holding('trans_b', 'de')),
        deleted(9, 'translations', 'trans_b', translation('trans_b', 'entity', 'char_kael', 'it')),
      ])
    await expectNamed('translations', 'trans_a', 'Translation · Kael (it)')
    await expectNamed('translations', 'trans_b', 'Translation · Kael (it)')
  })

  it("reads no name from an update, or from a delete that can't hold the row", async () => {
    await db.insert(deltas).values([
      logged(3, 'update', 'entities', 'char_zed', {
        name: 'Zedd',
        translations: [translation('trans_upd', 'entity', 'char_kael', 'es')],
      }),
      deleted(5, 'happenings', 'hap_flood', {
        id: 'hap_flood',
        title: 'The flood',
        relationships: [relationship('rel_stray', 'char_aria', 'char_kael')],
      }),
    ])
    const rows = await readNamingRows(db, 'b1', [
      { table: 'entities', id: 'char_zed' },
      { table: 'translations', id: 'trans_upd' },
      { table: 'character_relationships', id: 'rel_stray' },
    ])
    expect(rows.size).toBe(0)
    expect(
      (await loadDeltaNameMap(db, 'b1'))
        .map((entry) => entry.id)
        .filter((id) => ['char_zed', 'trans_upd', 'rel_stray'].includes(id)),
    ).toEqual([])
  })

  it('prefers the live row to any delete', async () => {
    await db
      .insert(deltas)
      .values(deleted(5, 'entities', 'char_kael', { id: 'char_kael', name: 'Old Kael' }))
    await expectNamed('entities', 'char_kael', 'Entity · Kael')
  })

  it('gives the fallback to a deleted row whose payload holds no name', async () => {
    await db.insert(deltas).values(deleted(5, 'entities', 'char_zed', { id: 'char_zed' }))
    await expectNamed('entities', 'char_zed', 'Entity · Unknown row')
  })

  it('stays within the branch', async () => {
    await db.insert(entities).values(character('char_kael', 'Kael of the fork', 'b2'))
    await db
      .insert(deltas)
      .values([
        deleted(5, 'lore', 'lore_fen', { id: 'lore_fen', title: 'The Fen' }, 'b2'),
        deleted(
          6,
          'entities',
          'char_zed',
          { name: 'Zed', translations: [translation('trans_zed', 'entity', 'char_zed', 'es')] },
          'b2',
        ),
      ])
    expect(await nameOf('entities', 'char_kael')).toBe('Entity · Kael')
    expect(await nameOf('entities', 'char_kael', 'b2')).toBe('Entity · Kael of the fork')
    expect(await nameOf('lore', 'lore_fen')).toBe('Lore · Unknown row')
    expect(await nameOf('translations', 'trans_zed')).toBe('Translation · Unknown row')
    expect(byTarget(await loadDeltaNameMap(db, 'b2'))).toEqual({
      'entities:char_kael': 'Entity · Kael of the fork',
      'lore:lore_fen': 'Lore · The Fen',
      'entities:char_zed': 'Entity · Zed',
      'translations:trans_zed': 'Translation · Zed (es)',
    })
  })
})

describe("the naming rows' cost", () => {
  const onDeltas = (sql: string) => sql.includes('from "deltas"')

  it('seeks by id, binds an id list once, and scans no holder while every link row is live', async () => {
    const targets: DeltaTargetRef[] = [
      { table: 'character_relationships', id: 'rel_1' },
      ...Array.from({ length: 2000 }, (_, i) => ({ table: 'entities' as const, id: `char_${i}` })),
    ]
    const queries = await plannedQueries(sqlite, (planned) =>
      readNamingRows(planned, 'b1', targets),
    )
    expect(Math.max(...queries.map(({ params }) => params.length))).toBeLessThan(20)
    const [deletes, ...others] = queries.filter(({ sql }) => onDeltas(sql))
    expect(others).toEqual([])
    expect(deletes.plan.join('\n')).toContain('deltas_chain_idx (branch_id=? AND target_id=?)')
    for (const { sql, plan } of queries.filter((query) => !onDeltas(query.sql)))
      expect(plan.join('\n'), sql).toContain('(branch_id=? AND id=?)')
  })

  it('binds the ids of link rows that are not live once too', async () => {
    const gone = Array.from(
      { length: 2000 },
      (_, i): DeltaTargetRef => ({
        table: 'character_relationships',
        id: `rel_gone_${i}`,
      }),
    )
    const queries = await plannedQueries(sqlite, (planned) => readNamingRows(planned, 'b1', gone))
    expect(queries.filter(({ sql }) => onDeltas(sql))).toHaveLength(2)
    expect(Math.max(...queries.map(({ params }) => params.length))).toBeLessThan(20)
  })

  it('scans the holders for a link row that is not live, and never another branch', async () => {
    const asked: DeltaTargetRef[] = [{ table: 'character_relationships', id: 'rel_gone' }]
    const some = await plannedQueries(sqlite, (planned) => readNamingRows(planned, 'b1', asked))
    expect(some.filter(({ sql }) => onDeltas(sql))).toHaveLength(2)
    const whole = await plannedQueries(sqlite, (planned) => loadDeltaNameMap(planned, 'b1'))
    for (const { sql, plan } of [...some, ...whole])
      expect(
        plan.filter((line) => line.startsWith('SCAN deltas')),
        sql,
      ).toEqual([])
  })

  it('reads no other part of a payload or a live row', async () => {
    const secret = 'never leaves the database'
    await db.update(entities).set({ description: secret })
    await db.update(translations).set({ translatedText: secret })
    await db.insert(deltas).values(
      deleted(5, 'entities', 'char_zed', {
        ...character('char_zed', 'Zed'),
        description: secret,
        translations: [
          { ...translation('trans_zed', 'entity', 'char_zed', 'es'), translatedText: secret },
        ],
      }),
    )
    const returned: unknown[] = []
    const read = makeCallback(sqlite)
    const spied = drizzle(
      async (query, params, method) => {
        const result = await read(query, params, method)
        returned.push(...result.rows)
        return result
      },
      { schema: dbSchema },
    )
    await loadDeltaNameMap(spied, 'b1')
    expect(JSON.stringify(returned)).toContain('Zed')
    expect(JSON.stringify(returned)).not.toContain(secret)
  })
})
