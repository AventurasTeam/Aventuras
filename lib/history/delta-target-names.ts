import type {
  BranchEraFlip,
  Chapter,
  CharacterRelationship,
  Entity,
  EntryAsset,
  Happening,
  HappeningAwareness,
  HappeningInvolvement,
  Lore,
  StoryEntry,
  Thread,
  Translation,
} from '@/lib/db'
import { t } from '@/lib/i18n'

import { linkTableLabel, type DiffTable } from './field-labels'
import { DIFF_TABLES } from './prose-fields'

/** A row's naming columns by camelCase key, from the live row or an undo payload. */
export type NamingRow = Readonly<Record<string, unknown>>

export type TargetKey = `${DiffTable}:${string}`

export type NamingRows = ReadonlyMap<TargetKey, { readonly row: NamingRow }>

export function targetKey(table: DiffTable, id: string): TargetKey {
  return `${table}:${id}`
}

type TableRows = {
  entities: Entity
  lore: Lore
  threads: Thread
  happenings: Happening
  character_relationships: CharacterRelationship
  happening_involvements: HappeningInvolvement
  happening_awareness: HappeningAwareness
  story_entries: StoryEntry
  chapters: Chapter
  translations: Translation
  branch_era_flips: BranchEraFlip
  entry_assets: EntryAsset
}

/** The columns each table's display name reads. */
export const NAMING_COLUMNS = {
  entities: ['name'],
  lore: ['title'],
  threads: ['title'],
  happenings: ['title'],
  character_relationships: ['aId', 'bId'],
  happening_involvements: ['entityId', 'happeningId'],
  happening_awareness: ['characterId', 'happeningId'],
  story_entries: ['position'],
  chapters: ['sequenceNumber', 'title'],
  translations: ['targetKind', 'targetId', 'language'],
  branch_era_flips: ['eraName'],
  entry_assets: ['entryId', 'role'],
} as const satisfies { readonly [T in DiffTable]: readonly (keyof TableRows[T])[] }

/** Each translation `target_kind`'s table. */
const TRANSLATION_TABLES: Readonly<Record<Translation['targetKind'], DiffTable>> = {
  entity: 'entities',
  lore: 'lore',
  thread: 'threads',
  happening: 'happenings',
  story_entry: 'story_entries',
  character_relationship: 'character_relationships',
  chapter: 'chapters',
}

const TABLE_LABELS: Readonly<Record<DiffTable, () => string>> = {
  entities: () => t('history:table.entities'),
  lore: () => t('history:table.lore'),
  threads: () => t('history:table.threads'),
  happenings: () => t('history:table.happenings'),
  character_relationships: () => linkTableLabel('character_relationships'),
  happening_involvements: () => linkTableLabel('happening_involvements'),
  happening_awareness: () => linkTableLabel('happening_awareness'),
  story_entries: () => t('history:table.story_entries'),
  chapters: () => t('history:table.chapters'),
  translations: () => t('history:table.translations'),
  branch_era_flips: () => t('history:table.branch_era_flips'),
  entry_assets: () => t('history:table.entry_assets'),
}

/** A table's word on a delta row's target line ("Entity"), and its Target filter option. */
export function deltaTableLabel(table: DiffTable): string {
  return TABLE_LABELS[table]()
}

// Either side of a slot's name in a rendered wording; no locale string holds it.
const MARK = '\u0000'

type Template<Slot extends string> = (values: Readonly<Record<Slot, string>>) => string

// A t() call costs about 5 µs and a branch can name 11,000 rows, so each wording is rendered once
// around marked slots and filled by hand. The locale decides the slots' order.
function template<Slot extends string>(
  slots: readonly Slot[],
  render: (marked: Readonly<Record<Slot, string>>) => string,
): Template<Slot> {
  const marked = Object.fromEntries(slots.map((slot) => [slot, `${MARK}${slot}${MARK}`])) as Record<
    Slot,
    string
  >
  const parts = render(marked).split(MARK)
  return (values) => parts.map((part, i) => (i % 2 === 0 ? part : values[part as Slot])).join('')
}

export const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null

function chapterWording(): (row: NamingRow) => string | null {
  const numbered = template(['number'], ({ number }) => t('chapters:label', { number }))
  const titled = template(['chapter', 'title'], ({ chapter, title }) =>
    t('history:chapterTitled', { chapter, title }),
  )
  return ({ sequenceNumber, title }) => {
    if (typeof sequenceNumber !== 'number') return null
    const chapter = numbered({ number: String(sequenceNumber) })
    const name = textOf(title)
    return name === null ? chapter : titled({ chapter, title: name })
  }
}

/** `Chapter 2 · The Keep`, or `Chapter 2` when untitled; null without a sequence number. */
export function chapterLabelOf(row: NamingRow): string | null {
  return chapterWording()(row)
}

function tableWording(): Readonly<Record<DiffTable, Template<'name'>>> {
  return Object.fromEntries(
    DIFF_TABLES.map((table) => [
      table,
      template(['name'], ({ name }) =>
        t('history:link.target', { label: deltaTableLabel(table), name }),
      ),
    ]),
  ) as Record<DiffTable, Template<'name'>>
}

export function translatedTable(kind: unknown): DiffTable | undefined {
  const tables: Readonly<Record<string, DiffTable | undefined>> = TRANSLATION_TABLES
  return typeof kind === 'string' ? tables[kind] : undefined
}

/** diagnostics.md → Row shape: table word, then name or fallback. Build once per `rows`. */
export function targetNamer(rows: NamingRows): (table: DiffTable, id: string) => string {
  const prefixed = tableWording()
  const chapter = chapterWording()
  const entry = template(['n'], ({ n }) => t('entryRef', { n }))
  const pair = template(['a', 'b'], ({ a, b }) => t('history:target.pair', { a, b }))
  const ends = template(['first', 'second'], ({ first, second }) =>
    t('history:target.ends', { first, second }),
  )
  const qualified = template(['name', 'qualifier'], ({ name, qualifier }) =>
    t('history:target.withQualifier', { name, qualifier }),
  )
  const unknownRow = t('history:unknownTarget')
  const unknownEntry = t('history:unknownEntry')
  const fallbacks: Partial<Record<DiffTable, string>> = {
    story_entries: unknownEntry,
    entry_assets: unknownEntry,
    chapters: t('history:unknownChapter'),
  }

  function resolved(table: DiffTable, id: unknown): string | null {
    const found = typeof id === 'string' ? rows.get(targetKey(table, id)) : undefined
    return found === undefined ? null : nameOf[table](found.row)
  }
  const named = (table: DiffTable, id: unknown): string =>
    resolved(table, id) ?? fallbacks[table] ?? unknownRow
  const withQualifier = (name: string, value: unknown): string => {
    const qualifier = textOf(value)
    return qualifier === null ? name : qualified({ name, qualifier })
  }

  const nameOf: Readonly<Record<DiffTable, (row: NamingRow) => string | null>> = {
    entities: (row) => textOf(row.name),
    lore: (row) => textOf(row.title),
    threads: (row) => textOf(row.title),
    happenings: (row) => textOf(row.title),
    character_relationships: (row) =>
      pair({ a: named('entities', row.aId), b: named('entities', row.bId) }),
    happening_involvements: (row) =>
      ends({
        first: named('entities', row.entityId),
        second: named('happenings', row.happeningId),
      }),
    happening_awareness: (row) =>
      ends({
        first: named('entities', row.characterId),
        second: named('happenings', row.happeningId),
      }),
    story_entries: (row) =>
      typeof row.position === 'number' ? entry({ n: String(row.position) }) : null,
    chapters: chapter,
    translations: (row) => {
      const target = translatedTable(row.targetKind)
      return withQualifier(
        target === undefined ? unknownRow : named(target, row.targetId),
        row.language,
      )
    },
    branch_era_flips: (row) => textOf(row.eraName),
    entry_assets: (row) => {
      const label = resolved('story_entries', row.entryId)
      return label === null ? null : withQualifier(label, row.role)
    },
  }

  return (table, id) => prefixed[table]({ name: named(table, id) })
}
