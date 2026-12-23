import { readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'

import { getTableColumns } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from 'vitest'

import { journalEntries, openMigratedTo, RUNNERS, tagEnding } from './migration-runners'
import { MIGRATIONS_DIR, migrationTags } from './test-db'
import type { CaptureFailureReason } from '../probe-capture-types'
import { probeCaptures } from '../system/system.table'

// By name, not number: a migration that lands first renumbers this step.
const STEP = '_m7b_probe_captures'

// The schema's order, payload last so reading any other column never walks it: [name, type, notnull, pk].
// SQLite reports a standard type's name uppercased, however the DDL spells it.
const COLUMNS: [string, string, number, number][] = [
  ['id', 'TEXT', 1, 2],
  ['branch_id', 'TEXT', 1, 1],
  ['target_entry_id', 'TEXT', 1, 0],
  ['action_id', 'TEXT', 1, 0],
  ['captured_at', 'INTEGER', 1, 0],
  ['capture_mode', 'TEXT', 1, 0],
  ['embedding_model_id', 'TEXT', 0, 0],
  ['failure_reason', 'TEXT', 0, 0],
  ['summary', 'TEXT', 1, 0],
  ['payload', 'BLOB', 0, 0],
]

type ColumnInfo = { cid: number; name: string; type: string; notnull: number; pk: number }

const columnsOf = (sqlite: DatabaseSync): [string, string, number, number][] =>
  (sqlite.prepare('PRAGMA table_info(probe_captures)').all() as ColumnInfo[])
    .sort((a, b) => a.cid - b.cid)
    .map((c) => [c.name, c.type, c.notnull, c.pk])

const countCaptures = (sqlite: DatabaseSync): number =>
  (sqlite.prepare('SELECT count(*) AS n FROM probe_captures').get() as { n: number }).n

// A capture as the previous schema stored it, its size column left to its NULL default.
function populate(sqlite: DatabaseSync): void {
  sqlite.exec(`
    INSERT INTO stories (id, title, created_at, updated_at) VALUES ('st_1', 'Tidewater', 1, 1);
    INSERT INTO branches (id, story_id, name, created_at) VALUES ('br_a', 'st_1', 'main', 1);
  `)
  sqlite
    .prepare(
      `INSERT INTO probe_captures
         (branch_id, id, target_entry_id, captured_at, capture_mode, embedding_model_id, failure_reason, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'br_a',
      'pc_old',
      'ent_1',
      1000,
      'light',
      'Xenova/all-MiniLM-L6-v2',
      null,
      new Uint8Array([31, 139, 8, 0]),
    )
}

describe.each(RUNNERS)('the probe_captures recreate, migrated as %s does', (_name, migrate) => {
  let sqlite: DatabaseSync
  let migrateError: unknown
  let before: number

  beforeAll(() => {
    const tags = migrationTags()
    const at = tags.indexOf(tagEnding(STEP))
    sqlite = openMigratedTo(tags.slice(0, at))
    populate(sqlite)
    before = countCaptures(sqlite)
    try {
      migrate(sqlite, tags.slice(at))
    } catch (err) {
      migrateError = err
    }
  })

  afterAll(() => {
    sqlite.close()
  })

  it('starts from a stored capture', () => {
    expect(before).toBe(1)
  })

  it('runs without throwing', () => {
    expect(migrateError).toBeUndefined()
  })

  // Capture version 8 makes every older payload unreadable, so there is nothing to carry over.
  it('leaves the table empty', () => {
    expect(countCaptures(sqlite)).toBe(0)
  })

  it("recreates every column in the schema's order, payload last", () => {
    expect(columnsOf(sqlite)).toEqual(COLUMNS)
  })

  it('keeps the branch key', () => {
    expect(sqlite.prepare('PRAGMA foreign_key_list(probe_captures)').all()).toEqual([
      expect.objectContaining({
        from: 'branch_id',
        table: 'branches',
        to: 'id',
        on_update: 'NO ACTION',
        on_delete: 'NO ACTION',
      }),
    ])
  })

  it.each([
    ['action_id', `'{}'`, 'summary'],
    ['summary', `'act_1'`, 'action_id'],
  ])('refuses a capture with no %s', (missing, value, present) => {
    const insert = sqlite.prepare(
      `INSERT INTO probe_captures (branch_id, id, target_entry_id, captured_at, capture_mode, ${present})
       VALUES ('br_a', 'pc_new', 'ent_1', 1, 'light', ${value})`,
    )

    expect(() => insert.run()).toThrow(
      new RegExp(`NOT NULL constraint failed: probe_captures\\.${missing}`),
    )
  })
})

// The test db is built from the SQL, so nothing above reads the declaration queries are built from.
describe('the probeCaptures declaration', () => {
  it('declares the columns the step creates, in the same order', () => {
    const declared = Object.values(getTableColumns(probeCaptures)).map((c) => [c.name, c.notNull])

    expect(declared).toEqual(COLUMNS.map(([name, , notNull]) => [name, notNull === 1]))
  })

  // Checked by pnpm typecheck; at runtime it asserts nothing.
  it('types a failure reason as the capture taxonomy', () => {
    expectTypeOf<
      (typeof probeCaptures.$inferSelect)['failureReason']
    >().toEqualTypeOf<CaptureFailureReason | null>()
  })
})

describe('the probe_captures step on disk', () => {
  // Android looks a step up by its journal idx in the bundle, not its filename.
  it('is journaled after the step before it and wired into the native bundle', () => {
    const tag = tagEnding(STEP)
    const entries = journalEntries()
    const i = entries.findIndex((e) => e.tag === tag)
    const entry = entries[i]
    if (entry === undefined) throw new Error(`no journal entry for ${tag}`)
    expect(entry.when).toBeGreaterThan(entries[i - 1]?.when ?? 0)
    const name = `m${String(entry.idx).padStart(4, '0')}`
    const bundle = readFileSync(`${MIGRATIONS_DIR}/migrations.js`, 'utf8')
    expect(bundle).toMatch(new RegExp(`^import ${name} from '\\./${tag}\\.sql'$`, 'm'))
    expect(bundle).toMatch(new RegExp(`^\\s*${name},\\s*$`, 'm'))
  })
})
