import { readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { journalEntries, openMigratedTo, RUNNERS, tagEnding } from './migration-runners'
import { MIGRATIONS_DIR, migrationTags } from './test-db'
import { appSettingsConfigSchema, type ReaderFontScale } from '../app-settings/app-settings-schema'

// By name, not number: a migration that lands first renumbers this step.
const STEP = '_m7_reader_font_scale'

// The other appearance keys, at values unlike their defaults, so a rewrite that resets one shows.
const SIBLINGS = {
  themeId: 'parchment',
  showJumpToBottom: false,
  readerRailCollapsed: true,
  accentOverride: '#16a34a',
  density: 'compact',
}

const MAPPED: [id: string, stored: unknown, expected: ReaderFontScale][] = [
  ['number_1', 1, 'md'],
  ['number_0_85', 0.85, 'sm'],
  ['number_1_2', 1.2, 'lg'],
  ['number_1_4', 1.4, 'xl'],
  ['number_3', 3, 'md'],
  ['json_null', null, 'md'],
  ['key_lg', 'lg', 'lg'],
  ['unknown_string', 'huge', 'md'],
  ['boolean', true, 'md'],
]

const NO_KEY = 'no_key'

// Past SQLite's JSON parser depth: json_valid reads it as 0, while json_type and json_set raise.
const OVER_DEEP = `${'{"a":'.repeat(3000)}1${'}'.repeat(3000)}`

const UNREADABLE: [id: string, stored: string][] = [
  ['unparseable', '{"themeId": "parchment", "readerFontScale": 1.2'],
  ['array', '[{"readerFontScale": 1.2}]'],
  ['over_deep', OVER_DEEP],
]

// The other columns boot parses, at the defaults every inserted row takes.
const OTHER_COLUMNS = { providers: [], profiles: [], assignments: {}, defaultProviderId: null }

function insertAppearance(sqlite: DatabaseSync, id: string, appearance: string): void {
  sqlite.prepare('INSERT INTO app_settings (id, appearance) VALUES (?, ?)').run(id, appearance)
}

function populate(sqlite: DatabaseSync): void {
  for (const [id, stored] of MAPPED) {
    insertAppearance(sqlite, id, JSON.stringify({ ...SIBLINGS, readerFontScale: stored }))
  }
  insertAppearance(sqlite, NO_KEY, JSON.stringify(SIBLINGS))
  for (const [id, stored] of UNREADABLE) insertAppearance(sqlite, id, stored)
}

function appearanceById(sqlite: DatabaseSync): Map<string, string> {
  const rows = sqlite.prepare('SELECT id, appearance FROM app_settings').all() as {
    id: string
    appearance: string
  }[]
  return new Map(rows.map((r) => [r.id, r.appearance]))
}

function parsed(text: string | undefined): Record<string, unknown> {
  return JSON.parse(text ?? 'null') as Record<string, unknown>
}

function bootParse(text: string | undefined) {
  return appSettingsConfigSchema.safeParse({ ...OTHER_COLUMNS, appearance: parsed(text) })
}

describe.each(RUNNERS)('the readerFontScale rewrite, migrated as %s does', (_name, migrate) => {
  let sqlite: DatabaseSync
  let migrateError: unknown
  let before: Map<string, string>

  beforeAll(() => {
    const tags = migrationTags()
    const at = tags.indexOf(tagEnding(STEP))
    sqlite = openMigratedTo(tags.slice(0, at))
    populate(sqlite)
    before = appearanceById(sqlite)
    try {
      migrate(sqlite, tags.slice(at))
    } catch (err) {
      migrateError = err
    }
  })

  afterAll(() => {
    sqlite.close()
  })

  it('starts from a stored number the retyped schema refuses', () => {
    expect(bootParse(before.get('number_1')).success).toBe(false)
  })

  it('runs without throwing, past unparseable, array and over-deep blobs', () => {
    expect(migrateError).toBeUndefined()
  })

  it.each(MAPPED)('rewrites %s (stored %j) to %s, keeping every other key', (id, _stored, key) => {
    expect(parsed(appearanceById(sqlite).get(id))).toEqual({ ...SIBLINGS, readerFontScale: key })
  })

  it('leaves a row already holding a key byte for byte', () => {
    expect(appearanceById(sqlite).get('key_lg')).toBe(before.get('key_lg'))
  })

  it('leaves a row with no readerFontScale key as it was, still without one', () => {
    const after = appearanceById(sqlite).get(NO_KEY)
    expect(after).toBe(before.get(NO_KEY))
    expect(Object.hasOwn(parsed(after), 'readerFontScale')).toBe(false)
  })

  it.each(UNREADABLE)('leaves the %s row as it was', (id, stored) => {
    expect(appearanceById(sqlite).get(id)).toBe(stored)
  })

  it('leaves every readable row parsing as boot parses it, at its key', () => {
    const after = appearanceById(sqlite)
    const readable: [id: string, key: ReaderFontScale][] = [
      ...MAPPED.map(([id, , key]): [string, ReaderFontScale] => [id, key]),
      [NO_KEY, 'md'],
    ]
    for (const [id, key] of readable) {
      const result = bootParse(after.get(id))
      expect(result.success, id).toBe(true)
      expect(result.data?.appearance.readerFontScale, id).toBe(key)
    }
  })
})

describe('the readerFontScale step on disk', () => {
  // Android looks a step up by its journal idx in the bundle, not its filename: a step missing from
  // the bundle breaks boot there while desktop boots fine.
  it('is journaled and wired into the native bundle', () => {
    const tag = tagEnding(STEP)
    const entry = journalEntries().find((e) => e.tag === tag)
    if (entry === undefined) throw new Error(`no journal entry for ${tag}`)
    const name = `m${String(entry.idx).padStart(4, '0')}`
    const bundle = readFileSync(`${MIGRATIONS_DIR}/migrations.js`, 'utf8')
    expect(bundle).toMatch(new RegExp(`^import ${name} from '\\./${tag}\\.sql'$`, 'm'))
    expect(bundle).toMatch(new RegExp(`^\\s*${name},\\s*$`, 'm'))
  })
})
