import { beforeEach, describe, expect, it, vi } from 'vitest'

import { EARTH_GREGORIAN } from '@/lib/calendar'
import {
  assets,
  branchEraFlips,
  branches,
  chapters,
  characterRelationships,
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
  type Delta,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'

import type { DeltaRowKey } from './delta-key'
import { loadDeltaLookups, type DeltaLookups } from './delta-log-lookups'
import type { DiffOutcome } from './diff-cache'
import type { DiffCacheEntry } from './diff-walk'
import type { DiffTable } from './field-labels'
import { hubRefIds, humanizeHubDelta, type HubDeltaContext } from './hub-humanize'
import { DIFF_TABLES } from './prose-fields'

const delta = (over: Partial<Delta> = {}): Delta => ({
  id: 'delta_1',
  branchId: 'b1',
  entryId: null,
  actionId: 'act_1',
  logPosition: 1,
  source: 'per_turn_classifier',
  targetTable: 'entities',
  targetId: 'char_kael',
  op: 'update',
  undoPayload: null,
  encodingVersion: 1,
  createdAt: 0,
  ...over,
})

const lookupsOf = (over: Partial<DeltaLookups> = {}): DeltaLookups => ({
  targetNames: new Map(),
  viewers: new Map(),
  rowNames: new Map(),
  entryLabels: new Map(),
  chapterLabels: new Map(),
  clock: null,
  ...over,
})

const contextOf = (over: Partial<HubDeltaContext> = {}): HubDeltaContext => ({
  lookups: lookupsOf(),
  outcome: undefined,
  branchLabel: null,
  nowMs: 7_200_000,
  onMistyped: (path) => {
    throw new Error(`a value of the wrong type at ${path}`)
  },
  ...over,
})

const outcomeOf = (
  old: Record<string, unknown>,
  next: Record<string, unknown>,
  over: Partial<DiffCacheEntry> = {},
): DiffOutcome => ({ kind: 'entry', entry: { old, new: next, names: {}, ...over } })

const summaryOf = (row: Partial<Delta>, context: Partial<HubDeltaContext> = {}): string =>
  humanizeHubDelta(delta(row), contextOf(context)).summary

describe('humanizeHubDelta — the row', () => {
  it('carries its name, paths, summary, branch and time, and no entry even with an anchor', () => {
    expect(
      humanizeHubDelta(
        delta({
          entryId: 'e_47',
          source: 'periodic_classifier',
          undoPayload: { state: { traits: [], drives: [] } },
        }),
        contextOf({
          lookups: lookupsOf({
            targetNames: new Map([['entities:char_kael', 'Entity · Kael']]),
            entryLabels: new Map([['e_47', 'entry #47']]),
          }),
          branchLabel: 'fork-1',
        }),
      ),
    ).toEqual({
      id: 'delta_1',
      op: 'update',
      source: 'periodic_classifier',
      targetTable: 'entities',
      targetDisplayName: 'Entity · Kael',
      fieldPath: 'state.traits, state.drives',
      summary: 'Modified Traits, Drives',
      branchLabel: 'fork-1',
      entryId: null,
      createdAtRelative: '2h ago',
      actionId: 'act_1',
    })
  })

  it('has no branch label in one branch', () => {
    expect(humanizeHubDelta(delta(), contextOf()).branchLabel).toBeNull()
  })

  it('reads a create and a delete as one word, with no field path', () => {
    expect(humanizeHubDelta(delta({ op: 'create' }), contextOf())).toMatchObject({
      summary: 'Created',
      fieldPath: null,
    })
    expect(
      humanizeHubDelta(
        delta({ op: 'delete', undoPayload: { id: 'char_kael', name: 'Kael' } }),
        contextOf(),
      ),
    ).toMatchObject({ summary: 'Deleted', fieldPath: null })
  })

  it("shows the table's word alone until the lookups answer the target", () => {
    expect(humanizeHubDelta(delta(), contextOf({ lookups: undefined })).targetDisplayName).toBe(
      'Entity',
    )
    expect(
      humanizeHubDelta(
        delta({ targetTable: 'character_relationships', targetId: 'rel_1' }),
        contextOf(),
      ).targetDisplayName,
    ).toBe('Relationship')
  })
})

describe('humanizeHubDelta — names from the database', () => {
  let t: Awaited<ReturnType<typeof createTestDb>>

  beforeEach(async () => {
    t = await createTestDb()
    const at = { createdAt: 1, updatedAt: 1 }
    const on = { branchId: 'b1' }
    await t.db.insert(stories).values({ id: 's1', title: 'T', ...at })
    await t.db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'main', createdAt: 1 })
    await t.db.insert(entities).values(
      (['Aria', 'Kael'] as const).map((name) => ({
        ...on,
        id: `char_${name.toLowerCase()}`,
        kind: 'character' as const,
        name,
        status: 'active' as const,
        injectionMode: 'auto' as const,
        ...at,
      })),
    )
    await t.db
      .insert(lore)
      .values({ ...on, id: 'lore_pact', title: 'The Iron Pact', injectionMode: 'auto', ...at })
    await t.db.insert(threads).values({
      ...on,
      id: 'thr_crown',
      title: 'Find the crown',
      status: 'active',
      injectionMode: 'auto',
      ...at,
    })
    await t.db.insert(happenings).values({ ...on, id: 'hap_fire', title: 'The keep burns', ...at })
    await t.db
      .insert(characterRelationships)
      .values({ ...on, id: 'rel_1', aId: 'char_aria', bId: 'char_kael', kind: 'ally', ...at })
    await t.db
      .insert(happeningInvolvements)
      .values({ ...on, id: 'hinv_1', happeningId: 'hap_fire', entityId: 'char_kael' })
    await t.db
      .insert(happeningAwareness)
      .values({ ...on, id: 'haw_1', happeningId: 'hap_fire', characterId: 'char_aria' })
    await t.db.insert(storyEntries).values({
      ...on,
      id: 'e_reply',
      position: 2,
      kind: 'ai_reply',
      content: 'Fog.',
      createdAt: 1,
    })
    await t.db.insert(chapters).values({
      ...on,
      id: 'chap_1',
      sequenceNumber: 1,
      title: 'The Keep',
      summary: 'The siege.',
      theme: 'loss',
      startEntryId: 'e_reply',
      endEntryId: 'e_reply',
      tokenCount: 10,
      closedAt: 1,
      ...at,
    })
    await t.db.insert(translations).values({
      ...on,
      id: 'tr_1',
      targetKind: 'entity',
      targetId: 'char_kael',
      field: 'name',
      language: 'es',
      ...at,
    })
    await t.db
      .insert(branchEraFlips)
      .values({ ...on, id: 'era_1', atWorldtime: 0, eraName: 'Second Age', createdAt: 1 })
    await t.db
      .insert(assets)
      .values({ id: 'asset_1', kind: 'image', filePath: 'assets/map.png', createdAt: 1 })
    await t.db
      .insert(entryAssets)
      .values({ ...on, id: 'ea_1', entryId: 'e_reply', assetId: 'asset_1', role: 'illustration' })
  })

  async function shownNames(targets: readonly (readonly [DiffTable, string])[]): Promise<string[]> {
    const rows = targets.map(([targetTable, targetId]) =>
      delta({ op: 'create', targetTable, targetId }),
    )
    const refs = hubRefIds(rows, new Map()).get('b1')
    if (refs === undefined) throw new Error('no refs collected for b1')
    const lookups = await loadDeltaLookups(t.db, 'b1', refs)
    return rows.map((row) => humanizeHubDelta(row, contextOf({ lookups })).targetDisplayName)
  }

  it('names each of the twelve tables', async () => {
    const targets: [DiffTable, string][] = [
      ['entities', 'char_kael'],
      ['lore', 'lore_pact'],
      ['threads', 'thr_crown'],
      ['happenings', 'hap_fire'],
      ['character_relationships', 'rel_1'],
      ['happening_involvements', 'hinv_1'],
      ['happening_awareness', 'haw_1'],
      ['story_entries', 'e_reply'],
      ['chapters', 'chap_1'],
      ['translations', 'tr_1'],
      ['branch_era_flips', 'era_1'],
      ['entry_assets', 'ea_1'],
    ]
    expect(targets.map(([table]) => table)).toEqual(DIFF_TABLES)
    expect(await shownNames(targets)).toEqual([
      'Entity · Kael',
      'Lore · The Iron Pact',
      'Thread · Find the crown',
      'Happening · The keep burns',
      'Relationship · Aria ↔ Kael',
      'Involvement · Kael · The keep burns',
      'Awareness · Aria · The keep burns',
      'Entry · entry #2',
      'Chapter · Chapter 1 · The Keep',
      'Translation · Kael (es)',
      'Era flip · Second Age',
      'Asset · entry #2 (illustration)',
    ])
  })

  it('reads the fallback of a target the branch has no trace of', async () => {
    expect(
      await shownNames([
        ['entities', 'char_gone'],
        ['lore', 'lore_gone'],
        ['threads', 'thr_gone'],
        ['happenings', 'hap_gone'],
        ['character_relationships', 'rel_gone'],
        ['story_entries', 'e_gone'],
        ['chapters', 'chap_gone'],
        ['branch_era_flips', 'era_gone'],
        ['entry_assets', 'ea_gone'],
      ]),
    ).toEqual([
      'Entity · Unknown row',
      'Lore · Unknown row',
      'Thread · Unknown row',
      'Happening · Unknown row',
      'Relationship · Unknown row',
      'Entry · Unknown entry',
      'Chapter · Unknown chapter',
      'Era flip · Unknown row',
      'Asset · Unknown entry',
    ])
  })
})

describe('humanizeHubDelta — the keys-only summary', () => {
  const UPDATES: [DiffTable, Record<string, unknown>, string][] = [
    ['entities', { state: { traits: [], drives: [] } }, 'Modified Traits, Drives'],
    ['lore', { title: 'x', keywords: [] }, 'Modified Title, Keywords'],
    ['threads', { status: 'pending', resolvedAtEntryId: null }, 'Modified Status, Resolved at'],
    ['happenings', { commonKnowledge: 0 }, 'Modified Common knowledge'],
    ['character_relationships', { kind: 'rival' }, "Modified Character A's view"],
    ['happening_involvements', { role: null }, 'Modified Role'],
    ['happening_awareness', { retrievalCount: 3 }, 'Modified Retrieval count'],
    ['story_entries', { content: 'x', metadata: { worldTime: 0 } }, 'Modified Content, World time'],
    ['chapters', { title: 'x', theme: 'y' }, 'Modified Title, Theme'],
    ['translations', { translatedText: 'x' }, 'Modified Translation'],
    ['branch_era_flips', { eraName: 'x', atWorldtime: 0 }, 'Modified Era name, World time'],
    ['entry_assets', { role: 'x', position: 0 }, 'Modified Role, Position'],
  ]

  it('covers the twelve tables', () => {
    expect(UPDATES.map(([table]) => table)).toEqual(DIFF_TABLES)
  })

  it.each(UPDATES)('names the fields a %s update changed', (targetTable, undoPayload, summary) => {
    expect(summaryOf({ targetTable, undoPayload })).toBe(summary)
  })

  it("names a relationship's views by the pair, and an end with no name by its letter", () => {
    const row: Partial<Delta> = {
      targetTable: 'character_relationships',
      targetId: 'rel_1',
      undoPayload: { kind: 'rival', inverseKind: 'wary' },
    }
    const withPair = (a: string | null, b: string | null) => ({
      lookups: lookupsOf({ viewers: new Map([['rel_1', { a, b }]]) }),
    })
    expect(summaryOf(row, withPair('Aria', 'Kael'))).toBe("Modified Aria's view, Kael's view")
    expect(summaryOf(row, withPair('Aria', null))).toBe("Modified Aria's view, Character B's view")
    expect(summaryOf(row, { lookups: lookupsOf({ viewers: new Map([['rel_1', null]]) }) })).toBe(
      "Modified Character A's view, Character B's view",
    )
  })

  it('reads Modified alone for an update that names no field', () => {
    expect(
      humanizeHubDelta(delta({ undoPayload: { $firstLoggedAt: 3 } }), contextOf()),
    ).toMatchObject({ summary: 'Modified', fieldPath: null })
  })
})

describe('humanizeHubDelta — prose', () => {
  it('upgrades an update to its prose once the outcome is an entry', () => {
    const old = { state: { voice: 'low' } }
    const outcome = outcomeOf(old, { state: { voice: 'gravelly' } })
    expect(summaryOf({ undoPayload: old })).toBe('Modified Voice')
    expect(summaryOf({ undoPayload: old }, { outcome })).toBe('Voice: "low" → "gravelly"')
    expect(summaryOf({ undoPayload: old }, { outcome: { kind: 'gone' } })).toBe('Modified Voice')
  })

  it('words a retrieval bump', () => {
    expect(
      summaryOf(
        { targetTable: 'happening_awareness', undoPayload: { retrievalCount: 3 } },
        { outcome: outcomeOf({ retrievalCount: 3 }, { retrievalCount: 4 }) },
      ),
    ).toBe('Retrieval count: 3 → 4')
  })

  it("names each relationship view by its end, a deleted end from the entry's names", () => {
    const old = { kind: 'rival', inverseKind: 'wary' }
    expect(
      summaryOf(
        { targetTable: 'character_relationships', targetId: 'rel_1', undoPayload: old },
        {
          outcome: outcomeOf(
            old,
            { kind: 'ally', inverseKind: 'fond' },
            { pairIds: ['char_aria', 'char_kael'], names: { char_kael: 'Kael' } },
          ),
          lookups: lookupsOf({
            rowNames: new Map<string, string | null>([
              ['char_aria', 'Aria'],
              ['char_kael', null],
            ]),
          }),
        },
      ),
    ).toBe('Aria\'s view: "rival" → "ally"; Kael\'s view: "wary" → "fond"')
  })

  it('waits for a row the prose names, then reads it live or deleted', () => {
    const old = { state: { faction_id: null } }
    const outcome = outcomeOf(
      old,
      { state: { faction_id: 'fac_pact' } },
      { names: { fac_pact: 'Iron Pact' } },
    )
    const read = (rowNames: DeltaLookups['rowNames']) =>
      summaryOf({ undoPayload: old }, { outcome, lookups: lookupsOf({ rowNames }) })
    expect(read(new Map())).toBe('Modified Faction')
    expect(read(new Map([['fac_pact', 'The Iron Pact']]))).toBe('Faction: none → The Iron Pact')
    expect(read(new Map([['fac_pact', null]]))).toBe('Faction: none → Iron Pact (deleted)')
  })

  it('waits for a chapter the prose names, then reads its label or that it is unknown', () => {
    const old = { chapterId: null }
    const outcome = outcomeOf(old, { chapterId: 'chap_1' })
    const read = (chapterLabels: DeltaLookups['chapterLabels']) =>
      summaryOf(
        { targetTable: 'story_entries', targetId: 'e_reply', undoPayload: old },
        { outcome, lookups: lookupsOf({ chapterLabels }) },
      )
    expect(read(new Map())).toBe('Modified Chapter')
    expect(read(new Map([['chap_1', 'Chapter 1 · The Keep']]))).toBe(
      'Chapter: none → Chapter 1 · The Keep',
    )
    expect(read(new Map([['chap_1', null]]))).toBe('Chapter: none → Unknown chapter')
  })

  it('waits for an entry the prose names, then reads its label', () => {
    const old = { resolvedAtEntryId: null }
    const outcome = outcomeOf(old, { resolvedAtEntryId: 'e_2' })
    const read = (entryLabels: DeltaLookups['entryLabels']) =>
      summaryOf(
        { targetTable: 'threads', targetId: 'thr_crown', undoPayload: old },
        { outcome, lookups: lookupsOf({ entryLabels }) },
      )
    expect(read(new Map())).toBe('Modified Resolved at')
    expect(read(new Map([['e_2', 'entry #2']]))).toBe('Resolved at: none → entry #2')
  })

  it("reads a world time on the branch's clock, in seconds without one, and waits for the first read", () => {
    const old = { metadata: { worldTime: 0 } }
    const outcome = outcomeOf(old, { metadata: { worldTime: 5400 } })
    const read = (lookups: DeltaLookups | undefined) =>
      summaryOf(
        { targetTable: 'story_entries', targetId: 'e_reply', undoPayload: old },
        { outcome, lookups },
      )
    const origin = { year: 1247, month: 1, day: 1, hour: 8, minute: 0, second: 0 }
    expect(read(undefined)).toBe('Modified World time')
    expect(read(lookupsOf())).toBe('World time: 0s → 5400s')
    expect(read(lookupsOf({ clock: { calendar: EARTH_GREGORIAN, origin, flips: [] } }))).toBe(
      'World time: January 1, 1247 AD 08:00 → January 1, 1247 AD 09:30',
    )
  })

  it('keeps the field names when the prose has nothing to say', () => {
    const same = { description: 'A wary ranger.' }
    expect(summaryOf({ undoPayload: same }, { outcome: outcomeOf(same, same) })).toBe(
      'Modified Description',
    )
  })

  it('reports a value of the wrong type by its path, and keeps the field names', () => {
    const onMistyped = vi.fn<(path: string) => void>()
    const old = { name: 3 }
    expect(
      summaryOf({ undoPayload: old }, { outcome: outcomeOf(old, { name: 'Kael' }), onMistyped }),
    ).toBe('Modified Name')
    expect(onMistyped.mock.calls).toEqual([['name']])
  })
})

// `target_table` is free text, and both fieldPathLabel and diffProse throw on a table they don't
// know, so a row that renders here reached neither.
describe('humanizeHubDelta — a table outside the twelve', () => {
  it.each([
    ['create', 'Created'],
    ['update', 'Modified'],
    ['delete', 'Deleted'],
  ] as const)('reads its %s under the raw table name', (op, summary) => {
    expect(
      humanizeHubDelta(
        delta({
          op,
          targetTable: 'moods',
          targetId: 'mood_1',
          undoPayload: op === 'create' ? null : { level: 3 },
        }),
        contextOf({ outcome: outcomeOf({ level: 3 }, { level: 4 }) }),
      ),
    ).toMatchObject({
      targetTable: 'moods',
      targetDisplayName: 'moods',
      summary,
      fieldPath: op === 'update' ? 'level' : null,
    })
  })
})

describe('hubRefIds', () => {
  it("collects per branch, each id once, a copy's outcome being its own", () => {
    const refs = hubRefIds(
      [
        delta({ id: 'delta_1', entryId: 'e_2' }),
        delta({ id: 'delta_1', entryId: 'e_2', branchId: 'b2' }),
        delta({ id: 'delta_3', entryId: 'e_2' }),
      ],
      new Map([
        [
          'b1:delta_1',
          outcomeOf({ state: { faction_id: null } }, { state: { faction_id: 'fac_pact' } }),
        ],
      ]),
    )
    const kael = { table: 'entities', id: 'char_kael' }
    expect(refs).toEqual(
      new Map([
        ['b1', { targets: [kael], rows: ['fac_pact'], entries: ['e_2'], chapters: [] }],
        ['b2', { targets: [kael], rows: [], entries: ['e_2'], chapters: [] }],
      ]),
    )
  })

  it('adds the rows, entries and chapters a landed outcome names, and nothing from a gone one', () => {
    const refs = hubRefIds(
      [
        delta({ id: 'd_rel', targetTable: 'character_relationships', targetId: 'rel_1' }),
        delta({ id: 'd_thread', targetTable: 'threads', targetId: 'thr_crown' }),
        delta({ id: 'd_stamp', targetTable: 'story_entries', targetId: 'e_reply' }),
        delta({ id: 'd_gone', targetTable: 'lore', targetId: 'lore_pact' }),
      ],
      new Map<DeltaRowKey, DiffOutcome>([
        [
          'b1:d_rel',
          outcomeOf({ kind: 'rival' }, { kind: 'ally' }, { pairIds: ['char_aria', 'char_kael'] }),
        ],
        ['b1:d_thread', outcomeOf({ resolvedAtEntryId: null }, { resolvedAtEntryId: 'e_9' })],
        ['b1:d_stamp', outcomeOf({ chapterId: null }, { chapterId: 'chap_1' })],
        ['b1:d_gone', { kind: 'gone' }],
      ]),
    )
    expect(refs.get('b1')).toEqual({
      targets: [
        { table: 'character_relationships', id: 'rel_1' },
        { table: 'threads', id: 'thr_crown' },
        { table: 'story_entries', id: 'e_reply' },
        { table: 'lore', id: 'lore_pact' },
      ],
      rows: ['char_aria', 'char_kael'],
      entries: ['e_9'],
      chapters: ['chap_1'],
    })
  })

  it('lists a row, entry or chapter once however many rows name it', () => {
    const faction = outcomeOf(
      { state: { faction_id: null } },
      { state: { faction_id: 'fac_pact' } },
    )
    const stamp = outcomeOf({ chapterId: null }, { chapterId: 'chap_1' })
    const resolved = outcomeOf({ resolvedAtEntryId: null }, { resolvedAtEntryId: 'e_2' })
    const refs = hubRefIds(
      [
        delta({ id: 'd_1' }),
        delta({ id: 'd_2' }),
        delta({ id: 'd_3', targetTable: 'story_entries', targetId: 'e_reply' }),
        delta({ id: 'd_4', targetTable: 'story_entries', targetId: 'e_reply' }),
        delta({ id: 'd_5', targetTable: 'threads', targetId: 'thr_crown', entryId: 'e_2' }),
      ],
      new Map<DeltaRowKey, DiffOutcome>([
        ['b1:d_1', faction],
        ['b1:d_2', faction],
        ['b1:d_3', stamp],
        ['b1:d_4', stamp],
        ['b1:d_5', resolved],
      ]),
    )
    expect(refs.get('b1')).toMatchObject({
      rows: ['fac_pact'],
      entries: ['e_2'],
      chapters: ['chap_1'],
    })
  })

  it('takes only the anchor of a table outside the twelve', () => {
    const refs = hubRefIds(
      [delta({ targetTable: 'moods', targetId: 'mood_1', entryId: 'e_2' })],
      new Map([['b1:delta_1', outcomeOf({ level: 3 }, { level: 4 })]]),
    )
    expect(refs.get('b1')).toEqual({ targets: [], rows: [], entries: ['e_2'], chapters: [] })
  })
})
