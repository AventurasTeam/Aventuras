import { readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { journalEntries, openMigratedTo, RUNNERS, tagEnding } from './migration-runners'
import { MIGRATIONS_DIR, migrationTags } from './test-db'

// By name, not number: a migration that lands first renumbers this step.
const STEP = '_m7c_lore_cap'

function rowOf(sqlite: DatabaseSync, id: string): unknown {
  return sqlite
    .prepare('SELECT ui_language, close_lore_create_cap FROM app_settings WHERE id = ?')
    .get(id)
}

describe.each(RUNNERS)('the lore cap column, migrated as %s does', (_name, migrate) => {
  let sqlite: DatabaseSync

  beforeAll(() => {
    const tags = migrationTags()
    const at = tags.indexOf(tagEnding(STEP))
    sqlite = openMigratedTo(tags.slice(0, at))
    sqlite.exec("INSERT INTO app_settings (id, ui_language) VALUES ('singleton', 'de')")
    migrate(sqlite, tags.slice(at))
  })

  afterAll(() => {
    sqlite.close()
  })

  it('gives a singleton stored before the step a cap of 3, the row otherwise as it was', () => {
    expect(rowOf(sqlite, 'singleton')).toEqual({ ui_language: 'de', close_lore_create_cap: 3 })
  })

  it('gives a row inserted after it with no cap 3', () => {
    sqlite.exec("INSERT INTO app_settings (id) VALUES ('later')")

    expect(rowOf(sqlite, 'later')).toEqual({ ui_language: null, close_lore_create_cap: 3 })
  })

  it('refuses a NULL cap', () => {
    expect(() =>
      sqlite.exec("INSERT INTO app_settings (id, close_lore_create_cap) VALUES ('none', NULL)"),
    ).toThrow('NOT NULL constraint failed: app_settings.close_lore_create_cap')
  })
})

describe('the lore cap step on disk', () => {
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
