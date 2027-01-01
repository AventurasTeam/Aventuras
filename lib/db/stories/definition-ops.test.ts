import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestDb } from '../__tests__/test-db'
import type { SqlOp } from '../types'
import { assertKnownDefinitionKeys, setDefinitionKeysOps } from './definition-ops'

// `era` is no schema key and `legacy` no genre field: a write must leave the first and drop the
// second.
const STORED = {
  mode: 'creative',
  narration: 'third',
  genre: { label: 'Fantasy', promptBody: 'high fantasy', legacy: 'old' },
  tone: { label: 'Wry', promptBody: 'wry' },
  setting: 'A keep on a hill.',
  calendarSystemId: 'shire',
  worldTimeOrigin: { year: 1418, month: 3 },
  era: 'third age',
}

describe('setDefinitionKeysOps', () => {
  let sqlite: DatabaseSync
  let runInTransaction: (ops: SqlOp[]) => Promise<void>

  beforeEach(async () => {
    const test = await createTestDb()
    sqlite = test.sqlite
    runInTransaction = test.runInTransaction
    const insert = sqlite.prepare(
      `INSERT INTO stories (id, title, definition, created_at, updated_at) VALUES (?, ?, ?, 1, 1)`,
    )
    insert.run('s_other', 'Other', JSON.stringify(STORED))
    insert.run('s1', 'Story', JSON.stringify(STORED))
    insert.run('s_null', 'Draft', null)
  })

  function read(storyId: string): { definition: unknown; updatedAt: number } {
    const row = sqlite
      .prepare('SELECT definition, updated_at FROM stories WHERE id = ?')
      .get(storyId) as { definition: string | null; updated_at: number }
    return {
      definition: row.definition === null ? null : JSON.parse(row.definition),
      updatedAt: row.updated_at,
    }
  }

  it('writes only the keys passed, replaces the genre whole, and stamps that story alone', async () => {
    await runInTransaction(
      setDefinitionKeysOps(
        's1',
        { mode: 'adventure', genre: { label: 'Noir', promptBody: 'rain and regret' } },
        99,
      ),
    )

    expect(read('s1')).toStrictEqual({
      definition: {
        mode: 'adventure',
        narration: 'third',
        genre: { label: 'Noir', promptBody: 'rain and regret' },
        tone: { label: 'Wry', promptBody: 'wry' },
        setting: 'A keep on a hill.',
        calendarSystemId: 'shire',
        worldTimeOrigin: { year: 1418, month: 3 },
        era: 'third age',
      },
      updatedAt: 99,
    })
    expect(read('s_other')).toStrictEqual({ definition: STORED, updatedAt: 1 })
  })

  it('writes blank text and text with quotes as they are', async () => {
    await runInTransaction(
      setDefinitionKeysOps(
        's1',
        { genre: { label: '', promptBody: '' }, setting: `A "keep", it's said,\non a hill.` },
        99,
      ),
    )

    expect(read('s1').definition).toMatchObject({
      genre: { label: '', promptBody: '' },
      setting: `A "keep", it's said,\non a hill.`,
    })
  })

  it('leaves a null column null', async () => {
    await runInTransaction(setDefinitionKeysOps('s_null', { mode: 'adventure' }, 99))

    expect(read('s_null').definition).toBeNull()
  })

  it('gives no op for an empty patch', () => {
    expect(setDefinitionKeysOps('s1', {}, 99)).toEqual([])
  })

  // Key names are interpolated into the SQL, not bound: the guard is what makes that safe.
  it.each(["a', json('1')) -- ", 'mood', 'constructor', 'toString'])(
    'refuses the key %s by name',
    (key) => {
      expect(() => setDefinitionKeysOps('s1', { [key]: 'x' } as never, 99)).toThrow(key)
    },
  )

  it('names every key with an undefined value, and no other', () => {
    expect(() =>
      setDefinitionKeysOps('s1', { mode: 'adventure', tone: undefined, setting: undefined }, 99),
    ).toThrow('Undefined value for story-definition key(s): tone, setting')
  })
})

describe('assertKnownDefinitionKeys', () => {
  it('takes every key a definition holds', () => {
    expect(() =>
      assertKnownDefinitionKeys([
        'mode',
        'narration',
        'genre',
        'tone',
        'setting',
        'calendarSystemId',
        'worldTimeOrigin',
      ]),
    ).not.toThrow()
  })

  it('names every key it does not know, and no other', () => {
    expect(() => assertKnownDefinitionKeys(['mode', 'mood', 'leadEntityId'])).toThrow(
      'Unknown story-definition key(s): mood, leadEntityId',
    )
  })
})
