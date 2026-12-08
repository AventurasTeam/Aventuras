import type { DatabaseSync, SQLInputValue } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import {
  branchRowsQuery,
  countStaleRows,
  listStoryEmbeddingStatus,
  staleRowsQuery,
  toEmbeddedFieldRow,
} from './field-rows'
import type { VecTargetKind } from './vec-tables'
import { createTestDb } from '../__tests__/test-db'
import { STORY_SETTINGS_DEFAULTS } from '../stories/story-settings-defaults'

function rowsOf(db: DatabaseSync, sql: string, params: unknown[]): unknown[][] {
  return (db.prepare(sql).all(...(params as SQLInputValue[])) as Record<string, unknown>[]).map(
    (row) => Object.values(row),
  )
}

function queryAllFor(db: DatabaseSync) {
  return async (sql: string, params: unknown[]) => rowsOf(db, sql, params)
}

describe('field-rows', () => {
  it('composes canon fields per kind', () => {
    expect(staleRowsQuery('entity', []).sql).toContain(
      'SELECT id, branch_id, name, description FROM entities',
    )
    expect(branchRowsQuery('lore', []).sql).toContain('SELECT id, branch_id, title, body FROM lore')
    expect(staleRowsQuery('happening', []).sql).toContain(
      'SELECT id, branch_id, title, description FROM happenings',
    )
    expect(branchRowsQuery('thread', []).sql).toContain(
      'SELECT id, branch_id, title, description FROM threads',
    )
    expect(staleRowsQuery('chapter', []).sql).toContain(
      'SELECT id, branch_id, summary, theme FROM chapters',
    )
  })

  it('staleRowsQuery filters embedding_stale = 1 within the branches', () => {
    const q = staleRowsQuery('entity', ['b1', 'b2'])
    expect(q.sql).toContain('embedding_stale = 1')
    expect(q.params).toEqual(['b1', 'b2'])
  })

  it('staleRowsQuery falls back to an always-false predicate for an empty branch set', () => {
    const q = staleRowsQuery('entity', [])
    expect(q.sql).toContain('WHERE 0')
    expect(q.sql).not.toContain('IN ()')
    expect(q.params).toEqual([])
  })

  it('branchRowsQuery falls back to an always-false predicate for an empty branch set', () => {
    const q = branchRowsQuery('entity', [])
    expect(q.sql).toContain('WHERE 0')
    expect(q.sql).not.toContain('IN ()')
    expect(q.params).toEqual([])
  })
})

describe('field-rows against a real DB', () => {
  let sqlite: DatabaseSync
  const now = Date.now()

  beforeEach(async () => {
    const testDb = await createTestDb()
    sqlite = testDb.sqlite
    sqlite
      .prepare(`insert into stories (id, title, created_at, updated_at) values (?, ?, ?, ?)`)
      .run('s1', 'Story', now, now)
    sqlite
      .prepare(`insert into branches (id, story_id, name, created_at) values (?, ?, ?, ?)`)
      .run('b1', 's1', 'main', now)
    sqlite
      .prepare(
        `insert into entities (id, branch_id, kind, name, description, status, injection_mode, embedding_stale, created_at, updated_at)
       values (?, ?, 'character', ?, ?, 'active', 'always', 1, ?, ?)`,
      )
      .run('e1', 'b1', 'Kara', 'a scout', now, now)
    sqlite
      .prepare(
        `insert into lore (id, branch_id, title, body, injection_mode, embedding_stale, created_at, updated_at)
       values (?, ?, ?, ?, 'always', 0, ?, ?)`,
      )
      .run('l1', 'b1', 'The Old War', 'A long time ago...', now, now)
  })

  it('countStaleRows totals and breaks down by kind', async () => {
    const result = await countStaleRows(queryAllFor(sqlite), ['b1'])
    expect(result).toEqual({
      total: 1,
      byKind: { entity: 1, lore: 0, happening: 0, thread: 0, chapter: 0 },
    })
  })

  it('countStaleRows returns all zeros without querying when branchIds is empty', async () => {
    const result = await countStaleRows(queryAllFor(sqlite), [])
    expect(result).toEqual({
      total: 0,
      byKind: { entity: 0, lore: 0, happening: 0, thread: 0, chapter: 0 },
    })
  })

  it('staleRowsQuery + toEmbeddedFieldRow maps the stale entity row', () => {
    const q = staleRowsQuery('entity', ['b1'])
    const rows = rowsOf(sqlite, q.sql, q.params)
    expect(rows).toHaveLength(1)
    expect(toEmbeddedFieldRow('entity', rows[0])).toEqual({
      kind: 'entity',
      id: 'e1',
      branchId: 'b1',
      fields: ['Kara', 'a scout'],
    })
  })

  it('branchRowsQuery returns clean and stale rows with no stale filter', () => {
    const q = branchRowsQuery('entity', ['b1'])
    const rows = rowsOf(sqlite, q.sql, q.params)
    expect(rows).toHaveLength(1)

    sqlite
      .prepare(
        `insert into entities (id, branch_id, kind, name, description, status, injection_mode, embedding_stale, created_at, updated_at)
       values (?, ?, 'character', ?, ?, 'active', 'always', 0, ?, ?)`,
      )
      .run('e2', 'b1', 'Rook', 'a guard', now, now)

    const rowsAfter = rowsOf(sqlite, q.sql, q.params)
    expect(rowsAfter.map((r) => r[0]).sort()).toEqual(['e1', 'e2'])
  })
})

describe('listStoryEmbeddingStatus against a real DB', () => {
  let sqlite: DatabaseSync
  let chapterSequence = 0
  const now = Date.now()
  const SETTINGS = JSON.stringify(STORY_SETTINGS_DEFAULTS)
  const KINDS: readonly VecTargetKind[] = ['entity', 'lore', 'happening', 'thread', 'chapter']

  beforeEach(async () => {
    sqlite = (await createTestDb()).sqlite
    chapterSequence = 0
  })

  function addStory(
    id: string,
    title: string,
    status: 'draft' | 'active' | 'archived',
    settings: string | null = SETTINGS,
  ): void {
    sqlite
      .prepare(
        `insert into stories (id, title, status, settings, created_at, updated_at) values (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, title, status, settings, now, now)
  }

  function addBranch(id: string, storyId: string): void {
    sqlite
      .prepare(`insert into branches (id, story_id, name, created_at) values (?, ?, ?, ?)`)
      .run(id, storyId, id, now)
  }

  function addRow(kind: VecTargetKind, id: string, branchId: string, stale: 0 | 1): void {
    switch (kind) {
      case 'entity':
        sqlite
          .prepare(
            `insert into entities (id, branch_id, kind, name, status, injection_mode, embedding_stale, created_at, updated_at)
             values (?, ?, 'character', 'Kara', 'active', 'always', ?, ?, ?)`,
          )
          .run(id, branchId, stale, now, now)
        return
      case 'lore':
        sqlite
          .prepare(
            `insert into lore (id, branch_id, title, injection_mode, embedding_stale, created_at, updated_at)
             values (?, ?, 'The Old War', 'always', ?, ?, ?)`,
          )
          .run(id, branchId, stale, now, now)
        return
      case 'happening':
        sqlite
          .prepare(
            `insert into happenings (id, branch_id, title, embedding_stale, created_at, updated_at)
             values (?, ?, 'The crossing', ?, ?, ?)`,
          )
          .run(id, branchId, stale, now, now)
        return
      case 'thread':
        sqlite
          .prepare(
            `insert into threads (id, branch_id, title, status, injection_mode, embedding_stale, created_at, updated_at)
             values (?, ?, 'Deliver the letter', 'active', 'auto', ?, ?, ?)`,
          )
          .run(id, branchId, stale, now, now)
        return
      case 'chapter':
        chapterSequence += 1
        sqlite
          .prepare(
            `insert into chapters (id, branch_id, sequence_number, title, summary, theme, start_entry_id, end_entry_id, token_count, closed_at, embedding_stale, created_at, updated_at)
             values (?, ?, ?, 'The crossing', 'Wren crosses at night.', 'passage', 'e1', 'e2', 0, ?, ?, ?, ?)`,
          )
          .run(id, branchId, chapterSequence, now, stale, now, now)
        return
    }
  }

  function addRows(kind: VecTargetKind, branchId: string, count: number, stale: 0 | 1): void {
    for (let i = 0; i < count; i += 1)
      addRow(kind, `${kind}-${branchId}-${stale}-${i}`, branchId, stale)
  }

  const list = () => listStoryEmbeddingStatus(queryAllFor(sqlite))

  it('sums every kind across every branch of a story, and lists the story once', async () => {
    addStory('s-ash', 'Ash and Ember', 'active')
    addBranch('b-ash-main', 's-ash')
    addBranch('b-ash-fork', 's-ash')
    addRows('entity', 'b-ash-main', 1, 1)
    addRows('lore', 'b-ash-fork', 2, 1)
    addRows('happening', 'b-ash-main', 3, 1)
    addRows('thread', 'b-ash-fork', 4, 1)
    addRows('chapter', 'b-ash-main', 5, 1)
    for (const kind of KINDS) addRows(kind, 'b-ash-fork', 2, 0)

    const rows = await list()

    expect(rows.map((row) => [row.storyId, row.staleTotal])).toEqual([['s-ash', 15]])
  })

  it("counts each story's rows apart", async () => {
    addStory('s-ash', 'Ash and Ember', 'active')
    addBranch('b-ash', 's-ash')
    addRows('entity', 'b-ash', 2, 1)
    addStory('s-night', 'The Long Night', 'active')
    addBranch('b-night', 's-night')
    addRows('chapter', 'b-night', 3, 1)

    const rows = await list()

    expect(rows.map((row) => [row.storyId, row.staleTotal])).toEqual([
      ['s-ash', 2],
      ['s-night', 3],
    ])
  })

  it('leaves drafts out and lists archived stories', async () => {
    addStory('s-draft', 'A Draft', 'draft')
    addBranch('b-draft', 's-draft')
    addRows('lore', 'b-draft', 1, 1)
    addStory('s-old', 'Old Tale', 'archived')
    addBranch('b-old', 's-old')
    addRows('lore', 'b-old', 1, 1)

    const rows = await list()

    expect(rows.map((row) => [row.storyId, row.status, row.staleTotal])).toEqual([
      ['s-old', 'archived', 1],
    ])
  })

  it('returns stories with no stale rows at zero, with their settings', async () => {
    addStory('s-quiet', 'Quiet', 'active')
    addBranch('b-quiet', 's-quiet')
    addRows('entity', 'b-quiet', 2, 0)
    addStory('s-empty', 'Unbranched', 'active')

    const rows = await list()

    expect(rows.map((row) => [row.storyId, row.staleTotal])).toEqual([
      ['s-quiet', 0],
      ['s-empty', 0],
    ])
    expect(rows[0].title).toBe('Quiet')
    expect(rows[0].settings?.embeddingBackend).toBe('local')
    expect(rows[0].settings?.embedding_model_id).toBe('Xenova/all-MiniLM-L6-v2')
  })

  it.each([
    ['malformed JSON', '{not json'],
    ['JSON the schema refuses', JSON.stringify({ embeddingBackend: 'local' })],
    ['no settings', null],
  ])('reads %s as null settings', async (_name, settings) => {
    addStory('s-odd', 'Odd', 'active', settings)

    const [row] = await list()

    expect(row.storyId).toBe('s-odd')
    expect(row.settings).toBeNull()
  })

  it('orders by title ignoring case, then by id', async () => {
    addStory('s-3', 'beta', 'active')
    addStory('s-2', 'Alpha', 'active')
    addStory('s-1', 'Gamma', 'active')
    addStory('s-0', 'beta', 'archived')

    const rows = await list()

    expect(rows.map((row) => row.storyId)).toEqual(['s-2', 's-0', 's-3', 's-1'])
  })
})
