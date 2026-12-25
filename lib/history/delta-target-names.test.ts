import { getTableColumns } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'

import { deltaTableLabel, isDiffTable } from '@/lib/history'
import { __resetUiLanguages, __withTestUiLanguage } from '@/lib/i18n'

import {
  chapterLabelOf,
  NAMING_COLUMNS,
  targetKey,
  targetNamer,
  type NamingRow,
  type NamingRows,
} from './delta-target-names'
import { DIFF_TABLE_ROWS } from './diff-walk'
import type { DiffTable } from './field-labels'
import { DIFF_TABLES } from './prose-fields'

// diagnostics.md → Row shape. Every expected name is written out here.

type Seed = readonly [table: DiffTable, id: string, row: NamingRow]

const rowsOf = (...seeds: readonly Seed[]): NamingRows =>
  new Map(seeds.map(([table, id, row]) => [targetKey(table, id), { row }]))

const ARIA: Seed = ['entities', 'char_aria', { name: 'Aria' }]
const KAEL: Seed = ['entities', 'char_kael', { name: 'Kael' }]
const FIRE: Seed = ['happenings', 'hap_fire', { title: 'The keep burns' }]
const ENTRY: Seed = ['story_entries', 'ent_47', { position: 47 }]
const PAIR: Seed = ['character_relationships', 'rel_1', { aId: 'char_aria', bId: 'char_kael' }]
const KEEP: Seed = ['chapters', 'chap_2', { sequenceNumber: 2, title: 'The Keep' }]
const PACT: Seed = ['lore', 'lore_pact', { title: 'Iron Pact' }]
const SIEGE: Seed = ['threads', 'thr_siege', { title: 'The siege' }]

const ROWS = rowsOf(
  ARIA,
  KAEL,
  FIRE,
  ENTRY,
  PAIR,
  KEEP,
  PACT,
  SIEGE,
  ['happening_involvements', 'hinv_1', { entityId: 'char_kael', happeningId: 'hap_fire' }],
  ['happening_awareness', 'haw_1', { characterId: 'char_aria', happeningId: 'hap_fire' }],
  ['translations', 'trans_1', { targetKind: 'entity', targetId: 'char_kael', language: 'es' }],
  ['branch_era_flips', 'flip_ash', { eraName: 'Age of Ash' }],
  ['entry_assets', 'ea_1', { entryId: 'ent_47', role: 'header' }],
)

const NAMES: readonly (readonly [DiffTable, string, string])[] = [
  ['entities', 'char_kael', 'Entity · Kael'],
  ['lore', 'lore_pact', 'Lore · Iron Pact'],
  ['threads', 'thr_siege', 'Thread · The siege'],
  ['happenings', 'hap_fire', 'Happening · The keep burns'],
  ['character_relationships', 'rel_1', 'Relationship · Aria ↔ Kael'],
  ['happening_involvements', 'hinv_1', 'Involvement · Kael · The keep burns'],
  ['happening_awareness', 'haw_1', 'Awareness · Aria · The keep burns'],
  ['story_entries', 'ent_47', 'Entry · entry #47'],
  ['chapters', 'chap_2', 'Chapter · Chapter 2 · The Keep'],
  ['translations', 'trans_1', 'Translation · Kael (es)'],
  ['branch_era_flips', 'flip_ash', 'Era flip · Age of Ash'],
  ['entry_assets', 'ea_1', 'Asset · entry #47 (header)'],
]

const FALLBACKS: readonly (readonly [DiffTable, string])[] = [
  ['entities', 'Entity · Unknown row'],
  ['lore', 'Lore · Unknown row'],
  ['threads', 'Thread · Unknown row'],
  ['happenings', 'Happening · Unknown row'],
  ['character_relationships', 'Relationship · Unknown row'],
  ['happening_involvements', 'Involvement · Unknown row'],
  ['happening_awareness', 'Awareness · Unknown row'],
  ['story_entries', 'Entry · Unknown entry'],
  ['chapters', 'Chapter · Unknown chapter'],
  ['translations', 'Translation · Unknown row'],
  ['branch_era_flips', 'Era flip · Unknown row'],
  ['entry_assets', 'Asset · Unknown entry'],
]

afterEach(() => {
  __resetUiLanguages()
})

describe('targetNamer', () => {
  it.each(NAMES)('names a %s row', (table, id, name) => {
    expect(targetNamer(ROWS)(table, id)).toBe(name)
  })

  it.each(FALLBACKS)('gives %s its fallback when the rows lack the target', (table, name) => {
    expect(targetNamer(ROWS)(table, 'gone')).toBe(name)
  })

  it.each<readonly [DiffTable, NamingRow, string]>([
    ['entities', {}, 'Entity · Unknown row'],
    ['entities', { name: '  ' }, 'Entity · Unknown row'],
    ['entities', { name: 7 }, 'Entity · Unknown row'],
    ['lore', { title: ' ' }, 'Lore · Unknown row'],
    ['lore', { title: 7 }, 'Lore · Unknown row'],
    ['happenings', { title: ' ' }, 'Happening · Unknown row'],
    ['happenings', { title: 7 }, 'Happening · Unknown row'],
    ['threads', { title: null }, 'Thread · Unknown row'],
    ['story_entries', { position: '47' }, 'Entry · Unknown entry'],
    ['chapters', { sequenceNumber: null, title: 'The Keep' }, 'Chapter · Unknown chapter'],
    ['branch_era_flips', { eraName: '' }, 'Era flip · Unknown row'],
  ])('gives %s its fallback for %o', (table, row, name) => {
    expect(targetNamer(rowsOf([table, 'row_1', row]))(table, 'row_1')).toBe(name)
  })

  it('reads an unresolved end of a link as Unknown row, each end on its own', () => {
    const nameOf = targetNamer(
      rowsOf(
        ARIA,
        PAIR,
        ['character_relationships', 'rel_2', { aId: 'char_x', bId: 'char_y' }],
        ['happening_involvements', 'hinv_1', { entityId: 'char_aria', happeningId: 'hap_x' }],
        ['happening_awareness', 'haw_1', { characterId: null, happeningId: 'hap_x' }],
      ),
    )
    expect(nameOf('character_relationships', 'rel_1')).toBe('Relationship · Aria ↔ Unknown row')
    expect(nameOf('character_relationships', 'rel_2')).toBe(
      'Relationship · Unknown row ↔ Unknown row',
    )
    expect(nameOf('happening_involvements', 'hinv_1')).toBe('Involvement · Aria · Unknown row')
    expect(nameOf('happening_awareness', 'haw_1')).toBe('Awareness · Unknown row · Unknown row')
  })

  it("names a relationship from its two ends' rows", () => {
    const rows: NamingRows = new Map([
      ['character_relationships:rel_1', { row: PAIR[2] }],
      ['entities:char_aria', { row: { name: 'Aria' } }],
      ['entities:char_kael', { row: { name: 'Kael' } }],
    ])
    expect(targetNamer(rows)('character_relationships', 'rel_1')).toBe('Relationship · Aria ↔ Kael')
  })

  it.each([
    ['entity', 'char_kael', 'Translation · Kael (es)'],
    ['lore', 'lore_pact', 'Translation · Iron Pact (es)'],
    ['thread', 'thr_siege', 'Translation · The siege (es)'],
    ['happening', 'hap_fire', 'Translation · The keep burns (es)'],
    ['story_entry', 'ent_47', 'Translation · entry #47 (es)'],
    ['character_relationship', 'rel_1', 'Translation · Aria ↔ Kael (es)'],
    ['chapter', 'chap_2', 'Translation · Chapter 2 · The Keep (es)'],
    ['entity', 'gone', 'Translation · Unknown row (es)'],
    ['story_entry', 'gone', 'Translation · Unknown entry (es)'],
    ['character_relationship', 'gone', 'Translation · Unknown row (es)'],
    ['chapter', 'gone', 'Translation · Unknown chapter (es)'],
    ['a_new_kind', 'char_kael', 'Translation · Unknown row (es)'],
  ])("names a translation's %s target %s", (targetKind, targetId, name) => {
    const rows = new Map([
      ...ROWS,
      ...rowsOf(['translations', 'trans_x', { targetKind, targetId, language: 'es' }]),
    ])
    expect(targetNamer(rows)('translations', 'trans_x')).toBe(name)
  })

  it('leaves out a language and a role that are absent', () => {
    const nameOf = targetNamer(
      rowsOf(
        KAEL,
        ENTRY,
        ['translations', 'trans_1', { targetKind: 'entity', targetId: 'char_kael' }],
        ['entry_assets', 'ea_1', { entryId: 'ent_47', role: null }],
        ['entry_assets', 'ea_2', { entryId: 'gone', role: 'header' }],
      ),
    )
    expect(nameOf('translations', 'trans_1')).toBe('Translation · Kael')
    expect(nameOf('entry_assets', 'ea_1')).toBe('Asset · entry #47')
    expect(nameOf('entry_assets', 'ea_2')).toBe('Asset · Unknown entry')
  })

  it('leaves out a language and a role that are blank or wrong-typed', () => {
    const nameOf = targetNamer(
      rowsOf(
        KAEL,
        ENTRY,
        ['translations', 'trans_1', { targetKind: 'entity', targetId: 'char_kael', language: ' ' }],
        ['translations', 'trans_2', { targetKind: 'entity', targetId: 'char_kael', language: 7 }],
        ['entry_assets', 'ea_1', { entryId: 'ent_47', role: '' }],
        ['entry_assets', 'ea_2', { entryId: 'ent_47', role: 7 }],
      ),
    )
    expect(nameOf('translations', 'trans_1')).toBe('Translation · Kael')
    expect(nameOf('translations', 'trans_2')).toBe('Translation · Kael')
    expect(nameOf('entry_assets', 'ea_1')).toBe('Asset · entry #47')
    expect(nameOf('entry_assets', 'ea_2')).toBe('Asset · entry #47')
  })

  it('leaves placeholder text inside a name as it is', () => {
    const nameOf = targetNamer(
      rowsOf(['entities', 'char_a', { name: '{{b}} $t(x)' }], KAEL, [
        'character_relationships',
        'rel_1',
        { aId: 'char_a', bId: 'char_kael' },
      ]),
    )
    expect(nameOf('character_relationships', 'rel_1')).toBe('Relationship · {{b}} $t(x) ↔ Kael')
  })

  it('follows a locale that puts the word last and the ends the other way round', () => {
    __withTestUiLanguage('xx', {
      history: {
        table: { entities: 'Wesen' },
        linkLabel: {
          character_relationships: 'Beziehung',
          happening_involvements: 'Beteiligung',
          happening_awareness: 'Kenntnis',
        },
        link: { target: '{{name}} ({{label}})' },
        target: { pair: '{{b}} mit {{a}}', ends: '{{second}} bei {{first}}' },
      },
    })
    const nameOf = targetNamer(ROWS)
    expect(nameOf('entities', 'char_kael')).toBe('Kael (Wesen)')
    expect(nameOf('character_relationships', 'rel_1')).toBe('Kael mit Aria (Beziehung)')
    expect(nameOf('happening_involvements', 'hinv_1')).toBe('The keep burns bei Kael (Beteiligung)')
    expect(nameOf('happening_awareness', 'haw_1')).toBe('The keep burns bei Aria (Kenntnis)')
  })

  // A t() call per name would answer in the language applied after the build.
  it('renders its wording when built, not per name', () => {
    const nameOf = targetNamer(ROWS)
    __withTestUiLanguage('xx', {
      common: { entryRef: 'Eintrag {{n}}' },
      chapters: { label: 'Kapitel {{number}}' },
      history: {
        unknownTarget: 'Unbekannt',
        unknownEntry: 'Unbekannt',
        unknownChapter: 'Unbekannt',
        chapterTitled: '{{title}}, {{chapter}}',
        linkLabel: {
          character_relationships: 'L',
          happening_involvements: 'L',
          happening_awareness: 'L',
        },
        link: { target: '{{name}} ({{label}})' },
        table: {
          entities: 'T',
          lore: 'T',
          threads: 'T',
          happenings: 'T',
          story_entries: 'T',
          chapters: 'T',
          translations: 'T',
          branch_era_flips: 'T',
          entry_assets: 'T',
        },
        target: {
          pair: '{{b}} mit {{a}}',
          ends: '{{second}} bei {{first}}',
          withQualifier: '{{qualifier}}: {{name}}',
        },
      },
    })
    expect(targetNamer(ROWS)('story_entries', 'ent_47')).toBe('Eintrag 47 (T)')
    for (const [table, id, name] of NAMES) expect(nameOf(table, id)).toBe(name)
    for (const [table, name] of FALLBACKS) expect(nameOf(table, 'gone')).toBe(name)
  })
})

describe('chapterLabelOf', () => {
  it('gives the number and the title, the number alone when untitled, and null without a number', () => {
    expect(chapterLabelOf({ sequenceNumber: 2, title: 'The Keep' })).toBe('Chapter 2 · The Keep')
    expect(chapterLabelOf({ sequenceNumber: 2, title: ' ' })).toBe('Chapter 2')
    expect(chapterLabelOf({ sequenceNumber: 2 })).toBe('Chapter 2')
    expect(chapterLabelOf({ title: 'The Keep' })).toBeNull()
  })
})

describe('deltaTableLabel', () => {
  it("gives each of the twelve tables' word", () => {
    expect(DIFF_TABLES.map((table) => [table, deltaTableLabel(table)])).toEqual([
      ['entities', 'Entity'],
      ['lore', 'Lore'],
      ['threads', 'Thread'],
      ['happenings', 'Happening'],
      ['character_relationships', 'Relationship'],
      ['happening_involvements', 'Involvement'],
      ['happening_awareness', 'Awareness'],
      ['story_entries', 'Entry'],
      ['chapters', 'Chapter'],
      ['translations', 'Translation'],
      ['branch_era_flips', 'Era flip'],
      ['entry_assets', 'Asset'],
    ])
  })
})

describe('isDiffTable', () => {
  it('takes the twelve and refuses any other table', () => {
    expect(DIFF_TABLES.every(isDiffTable)).toBe(true)
    expect(isDiffTable('assets')).toBe(false)
    expect(isDiffTable('')).toBe(false)
  })
})

describe('NAMING_COLUMNS', () => {
  it("names only columns of each table's row", () => {
    for (const table of DIFF_TABLES) {
      const columns = Object.keys(getTableColumns(DIFF_TABLE_ROWS[table].table))
      expect(columns, table).toEqual(expect.arrayContaining([...NAMING_COLUMNS[table]]))
    }
  })

  it('lists every column a name is read from', () => {
    const narrowed: NamingRows = new Map(
      [...ROWS].map(([key, { row }]) => {
        const columns = NAMING_COLUMNS[key.split(':')[0] as DiffTable]
        const kept = Object.fromEntries(columns.map((column) => [column, row[column]]))
        return [key, { row: kept }]
      }),
    )
    const nameOf = targetNamer(narrowed)
    for (const [table, id, name] of NAMES) expect(nameOf(table, id)).toBe(name)
  })
})
