import { beforeEach, describe, expect, it } from 'vitest'

import {
  branches,
  characterRelationships,
  deltas,
  entities,
  lore,
  stories,
  storyEntries,
  type DbCtx,
  type NewDelta,
  type NewEntity,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'

import { loadDeltaLogPage } from './delta-log-query'
import { matchDeltaLogText } from './delta-log-text'
import { loadDeltaNameMap, type DeltaNameMap } from './delta-target-rows'
import type { DiffTable } from './field-labels'

describe('matchDeltaLogText', () => {
  const KAEL = { table: 'entities', id: 'char_kael', name: 'Entity · Kael' } as const
  const PACT = { table: 'lore', id: 'lore_pact', name: 'Lore · Iron Pact' } as const
  const maps = new Map<string, DeltaNameMap>([
    ['b1', [KAEL, PACT]],
    ['b2', [KAEL]],
  ])

  it('is null for a text that is empty or only spaces', () => {
    expect(matchDeltaLogText('', maps)).toBeNull()
    expect(matchDeltaLogText(' \t ', maps)).toBeNull()
  })

  it("finds a name by any part of it, on each map's branch", () => {
    expect(matchDeltaLogText('ael', maps)).toEqual({
      tables: [],
      targets: [
        { branchId: 'b1', table: 'entities', id: 'char_kael' },
        { branchId: 'b2', table: 'entities', id: 'char_kael' },
      ],
      paths: {},
    })
  })

  it('reads the whole display name, in any case and spacing', () => {
    expect(matchDeltaLogText('ORE ·  iron', maps)?.targets).toEqual([
      { branchId: 'b1', table: 'lore', id: 'lore_pact' },
    ])
  })

  it('finds a name by a part ending in a capital sigma', () => {
    const odysseus = { table: 'entities', id: 'char_odysseus', name: 'Entity · ΟΔΥΣΣΕΥΣ' } as const
    expect(matchDeltaLogText('ΔΥΣ', new Map([['b1', [odysseus]]]))?.targets).toEqual([
      { branchId: 'b1', table: 'entities', id: 'char_odysseus' },
    ])
  })

  it("takes a table whose word holds the text whole, listing none of its rows' ids", () => {
    const match = matchDeltaLogText('entit', maps)
    expect(match?.tables).toEqual(['entities'])
    expect(match?.targets).toEqual([])
  })

  it('gives the matching paths per table, and no key for a table without one', () => {
    expect(matchDeltaLogText('decay', new Map())).toEqual({
      tables: [],
      targets: [],
      paths: { happening_awareness: ['decayResistance'] },
    })
  })

  it.each([
    ['ntity', 'entities'],
    ['ore', 'lore'],
    ['hread', 'threads'],
    ['appenin', 'happenings'],
    ['elationshi', 'character_relationships'],
    ['nvolvemen', 'happening_involvements'],
    ['warenes', 'happening_awareness'],
    ['ntry', 'story_entries'],
    ['hapter', 'chapters'],
    ['ranslatio', 'translations'],
    ['ra fl', 'branch_era_flips'],
    ['sset', 'entry_assets'],
  ] as const)(
    'takes the table whose word holds "%s" whole, for each of the twelve',
    (text, table) => {
      expect(matchDeltaLogText(text, new Map())?.tables).toEqual([table])
    },
  )

  it('gives a Diagnostics-only table its paths', () => {
    expect(matchDeltaLogText('generationTiming', new Map())).toEqual({
      tables: [],
      targets: [],
      paths: { story_entries: ['metadata.generationTimingMs'] },
    })
    expect(matchDeltaLogText('translatedText', new Map())).toEqual({
      tables: [],
      targets: [],
      paths: { translations: ['translatedText'] },
    })
  })

  it('finds a name whose stored spacing and line breaks differ from the typed text', () => {
    const spaced = new Map<string, DeltaNameMap>([
      ['b1', [{ table: 'lore', id: 'lore_iron', name: 'Lore · Iron\n  Pact' }]],
    ])
    expect(matchDeltaLogText('iron pact', spaced)?.targets).toEqual([
      { branchId: 'b1', table: 'lore', id: 'lore_iron' },
    ])
  })
})

describe('the free text through the page read', () => {
  let db: DbCtx['db']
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

  const loreRow = (id: string, title: string) => ({
    id,
    branchId: 'b1',
    title,
    injectionMode: 'auto' as const,
    ...AT,
  })

  function logged(
    logPosition: number,
    op: NewDelta['op'],
    targetTable: DiffTable,
    targetId: string,
    undoPayload: Record<string, unknown> | null = null,
    branchId = 'b1',
  ): NewDelta {
    return {
      id: `d${logPosition}`,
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
    }
  }

  // The rows `text` leaves on the branches' first page, as "branch:delta".
  async function shown(text: string, ...branchIds: readonly string[]): Promise<string[]> {
    const ids = branchIds.length === 0 ? ['b1'] : branchIds
    const maps = new Map<string, DeltaNameMap>()
    for (const id of ids) maps.set(id, await loadDeltaNameMap(db, id))
    const match = matchDeltaLogText(text, maps)
    if (match === null) throw new Error(`"${text}" read as blank`)
    const { rows } = await loadDeltaLogPage(db, {
      scope: { kind: 'story', branchIds: ids },
      filters: { sources: null, tables: null, since: null, actionId: null, text: match },
      cursor: null,
    })
    return rows.map((row) => `${row.branchId}:${row.id}`).sort()
  }

  beforeEach(async () => {
    db = (await createTestDb()).db
    await db.insert(stories).values({ id: 's1', title: 'T', ...AT })
    await db.insert(branches).values([
      { id: 'b1', storyId: 's1', name: 'main', createdAt: 1 },
      { id: 'b2', storyId: 's1', name: 'fork-1', createdAt: 1 },
    ])
  })

  it('finds Kael by "ael", and every entity row by "Entity", one that resolves nowhere included', async () => {
    await db
      .insert(entities)
      .values([character('char_kael', 'Kael'), character('char_aria', 'Aria')])
    await db.insert(lore).values(loreRow('lore_pact', 'Iron Pact'))
    await db
      .insert(deltas)
      .values([
        logged(1, 'create', 'entities', 'char_kael'),
        logged(2, 'update', 'entities', 'char_kael', { description: null }),
        logged(3, 'create', 'entities', 'char_aria'),
        logged(4, 'create', 'entities', 'char_ghost'),
        logged(5, 'create', 'lore', 'lore_pact'),
      ])
    expect(await shown('ael')).toEqual(['b1:d1', 'b1:d2'])
    expect(await shown('Entity')).toEqual(['b1:d1', 'b1:d2', 'b1:d3', 'b1:d4'])
  })

  it("finds the fork's rows by the name it has there and main's by its own", async () => {
    await db
      .insert(entities)
      .values([character('char_kael', 'Kael'), character('char_kael', 'Mordred', 'b2')])
    await db
      .insert(deltas)
      .values([
        logged(1, 'create', 'entities', 'char_kael'),
        logged(1, 'create', 'entities', 'char_kael', null, 'b2'),
        logged(2, 'update', 'entities', 'char_kael', { name: 'Kael' }, 'b2'),
      ])
    expect(await shown('Mordred', 'b1', 'b2')).toEqual(['b2:d1', 'b2:d2'])
    expect(await shown('Kael', 'b1', 'b2')).toEqual(['b1:d1'])
  })

  // Whatever name a row shows is findable.
  it('finds the older rows of a deleted entity, and of a link its delete took, by its name', async () => {
    await db.insert(entities).values(character('char_kael', 'Kael'))
    const pair = { id: 'rel_1', branchId: 'b1', aId: 'char_kael', bId: 'char_zed' }
    await db
      .insert(deltas)
      .values([
        logged(1, 'create', 'entities', 'char_zed'),
        logged(2, 'update', 'entities', 'char_zed', { description: null }),
        logged(3, 'update', 'character_relationships', 'rel_1', { kind: null }),
        logged(4, 'delete', 'entities', 'char_zed', { name: 'Zed', relationships: [pair] }),
        logged(5, 'create', 'entities', 'char_kael'),
      ])
    expect(await shown('zed')).toEqual(['b1:d1', 'b1:d2', 'b1:d3', 'b1:d4'])
  })

  it("finds an entry's rows by its label", async () => {
    const entry = { branchId: 'b1', kind: 'ai_reply' as const, content: 'x', createdAt: 1 }
    await db.insert(storyEntries).values([
      { ...entry, id: 'ent_47', position: 47 },
      { ...entry, id: 'ent_48', position: 48 },
    ])
    await db
      .insert(deltas)
      .values([
        logged(1, 'create', 'story_entries', 'ent_47'),
        logged(2, 'create', 'story_entries', 'ent_48'),
      ])
    expect(await shown('entry #47')).toEqual(['b1:d1'])
  })

  it('finds nothing by a term that only an old value holds', async () => {
    await db.insert(entities).values(character('char_kael', 'Kael'))
    await db
      .insert(deltas)
      .values(logged(1, 'update', 'entities', 'char_kael', { description: 'a smuggler' }))
    expect(await shown('smuggler')).toEqual([])
  })

  it('finds update rows alone by a raw path or a label, never a delete that echoes the field', async () => {
    await db.insert(entities).values(character('char_kael', 'Kael'))
    await db.insert(deltas).values([
      logged(1, 'update', 'entities', 'char_kael', { state: { current_location_id: null } }),
      logged(2, 'update', 'entities', 'char_kael', { description: null }),
      logged(3, 'delete', 'entities', 'char_zed', {
        name: 'Zed',
        state: { current_location_id: 'loc_1' },
      }),
    ])
    expect(await shown('current_loc')).toEqual(['b1:d1'])
    expect(await shown('urrent loc')).toEqual(['b1:d1'])
  })

  it("finds a relationship's update by its sideless label", async () => {
    await db.insert(characterRelationships).values({
      id: 'rel_1',
      branchId: 'b1',
      aId: 'char_a',
      bId: 'char_b',
      kind: 'ally',
      inverseKind: null,
      ...AT,
    })
    await db
      .insert(deltas)
      .values([
        logged(1, 'update', 'character_relationships', 'rel_1', { kind: 'rival' }),
        logged(2, 'update', 'character_relationships', 'rel_1', { inverseKind: 'wary' }),
      ])
    expect(await shown("Character A's view")).toEqual(['b1:d1'])
  })

  it('matches %, _ and a quote literally', async () => {
    await db
      .insert(lore)
      .values([
        loreRow('lore_1', 'Half is 50%'),
        loreRow('lore_2', 'snake_case'),
        loreRow('lore_3', 'The "Keep"'),
        loreRow('lore_4', 'Plain'),
      ])
    await db
      .insert(deltas)
      .values([
        logged(1, 'create', 'lore', 'lore_1'),
        logged(2, 'create', 'lore', 'lore_2'),
        logged(3, 'create', 'lore', 'lore_3'),
        logged(4, 'update', 'lore', 'lore_4', { body: '50% snake_case "Keep"' }),
      ])
    expect(await shown('%')).toEqual(['b1:d1'])
    expect(await shown('_')).toEqual(['b1:d2'])
    expect(await shown('"')).toEqual(['b1:d3'])
  })
})
