import { eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { branches, stories, storyEntries, type EntryMetadata, type NewStoryEntry } from '@/lib/db'
import { plannedQueries } from '@/lib/db/__tests__/query-plans'
import { createTestDb } from '@/lib/db/__tests__/test-db'

import {
  buildPiggybackRecord,
  classifyRecordTurn,
  readPiggybackRecordRows,
  type PiggybackRecordRow,
} from './record'

// A clean piggyback turn, unless `over` says otherwise.
function row(position: number, over: Partial<PiggybackRecordRow> = {}): PiggybackRecordRow {
  return {
    entryId: `e${position}`,
    position,
    model: 'gemma-4-26b',
    layer: 'piggyback_tagged_block',
    failedFields: [],
    blockCutOff: false,
    cutCause: null,
    ...over,
  }
}

// classifier.md → Piggyback record.
describe('classifyRecordTurn', () => {
  it.each([
    ['a clean block', {}, 'parsed'],
    ['a failed narrative field', { failedFields: ['transfers'] }, 'fell-back'],
    [
      // The fallback's failure amends the fold's report, so the narrative's layer stays.
      'a block and a fallback that both failed',
      { failedFields: ['state', 'classifier'] },
      'fell-back',
    ],
    [
      'a turn the fallback recovered',
      { layer: 'per_turn_classifier', failedFields: ['transfers'] },
      'fell-back',
    ],
    [
      "the fallback's own failure alone",
      { layer: 'per_turn_classifier', failedFields: ['classifier'] },
      'not-tried',
    ],
    ['piggyback off', { layer: 'per_turn_classifier' }, 'not-tried'],
    [
      'piggyback off with the prose cut',
      { layer: 'per_turn_classifier', cutCause: 'max-output' },
      'not-tried',
    ],
    ['no report', { layer: null }, 'not-tried'],
    [
      'a fallback after a cut in the prose',
      { layer: 'per_turn_classifier', failedFields: ['state'], cutCause: 'max-output' },
      'cut-off',
    ],
    [
      'a fallback after a cut in the block',
      { layer: 'per_turn_classifier', failedFields: ['transfers'], blockCutOff: true },
      'cut-off',
    ],
    ['a clean block the cut fell in', { blockCutOff: true }, 'parsed'],
    ['a clean block before prose that was cut', { cutCause: 'unknown' }, 'parsed'],
  ] as const)('reads %s', (_label, over, outcome) => {
    expect(classifyRecordTurn(row(1, over))).toBe(outcome)
  })
})

describe('buildPiggybackRecord', () => {
  const NOT_TRIED = { layer: 'per_turn_classifier' } as const
  const QWEN = { model: 'qwen3-32b' } as const

  // Thirty replies, newest first. Entries 30, 27, 24, 10 and 3 didn't try piggyback, so the twenty
  // newest tried are 29 down to 7; 6 and 5 are older tries that must reach neither list.
  const OVERRIDES: Record<number, Partial<PiggybackRecordRow>> = {
    30: NOT_TRIED,
    29: QWEN,
    28: { failedFields: ['transfers'] },
    27: NOT_TRIED,
    26: { layer: 'per_turn_classifier', failedFields: ['state'], blockCutOff: true },
    24: NOT_TRIED,
    23: QWEN,
    22: { failedFields: ['state', 'classifier'], cutCause: 'max-output' },
    21: {
      model: null,
      layer: 'per_turn_classifier',
      failedFields: ['sceneEntities', 'transfers', 'sceneEntities'],
    },
    19: { model: null },
    18: QWEN,
    10: NOT_TRIED,
    6: { failedFields: ['conditions'] },
    5: { model: 'llama-old' },
    3: NOT_TRIED,
  }
  const THIRTY = Array.from({ length: 30 }, (_, i) => row(30 - i, OVERRIDES[30 - i]))

  it('counts the twenty newest tried turns once each, a line per model by its newest', () => {
    const { lines } = buildPiggybackRecord(THIRTY)

    // 3 + 15 + 2: the counts of a line are its turns, and the lines make twenty.
    expect(lines).toEqual([
      { model: 'qwen3-32b', parsed: 3, fellBack: 0, cutOff: 0 },
      { model: 'gemma-4-26b', parsed: 12, fellBack: 1, cutOff: 2 },
      { model: null, parsed: 1, fellBack: 1, cutOff: 0 },
    ])
  })

  it('lists the turns that fell back or were cut among those twenty, newest first', () => {
    expect(buildPiggybackRecord(THIRTY).fellBack).toEqual([
      { entryId: 'e28', position: 28, fields: ['transfers'], cut: null },
      { entryId: 'e26', position: 26, fields: ['state'], cut: 'in-block' },
      { entryId: 'e22', position: 22, fields: ['state'], cut: 'max-output' },
      { entryId: 'e21', position: 21, fields: ['sceneEntities', 'transfers'], cut: null },
    ])
  })

  it('reads the same whatever order its rows come in', () => {
    expect(buildPiggybackRecord(THIRTY.toReversed())).toEqual(buildPiggybackRecord(THIRTY))
  })

  it('lists five at most', () => {
    const failing = [9, 8, 7, 6, 5, 4, 3].map((p) => row(p, { failedFields: ['transfers'] }))

    const { lines, fellBack } = buildPiggybackRecord(failing)

    expect(fellBack.map((turn) => turn.position)).toEqual([9, 8, 7, 6, 5])
    expect(lines).toEqual([{ model: 'gemma-4-26b', parsed: 0, fellBack: 7, cutOff: 0 }])
  })

  const UNTRIED: [string, PiggybackRecordRow[]][] = [
    ['no reply', []],
    ['replies that never tried', [row(3, { layer: null }), row(2, NOT_TRIED)]],
  ]

  it.each(UNTRIED)('says nothing was tried for %s', (_label, rows) => {
    expect(buildPiggybackRecord(rows)).toEqual({ lines: [], fellBack: [] })
  })
})

describe('readPiggybackRecordRows', () => {
  async function seedStory() {
    const test = await createTestDb()
    await test.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await test.db.insert(branches).values([
      { id: 'b1', storyId: 's1', name: 'main', createdAt: 1 },
      { id: 'b2', storyId: 's1', name: 'fork', createdAt: 1 },
    ])
    return test
  }

  function reply(position: number, over: Partial<NewStoryEntry> = {}): NewStoryEntry {
    return {
      id: `e${position}`,
      branchId: 'b1',
      position,
      kind: 'ai_reply',
      content: 'The lantern held.',
      createdAt: position,
      ...over,
    }
  }

  function metadata(over: Partial<EntryMetadata>): EntryMetadata {
    return { sceneEntities: [], currentLocationId: null, worldTime: 0, ...over }
  }

  it("reads the branch's AI replies alone, newest first, each field from its metadata", async () => {
    const { db } = await seedStory()
    const parsed = metadata({
      model: 'gemma-4-26b',
      stateReport: { layer: 'piggyback_tagged_block', worldTimeDelta: 30 },
    })
    await db.insert(storyEntries).values([
      reply(1, { kind: 'opening', metadata: parsed }),
      reply(2, { kind: 'user_action', metadata: parsed }),
      reply(3, { metadata: parsed }),
      reply(4, { metadata: null }),
      reply(5, { kind: 'system', metadata: parsed }),
      reply(6, {
        metadata: metadata({
          model: 'qwen3-32b',
          cutOff: { cause: 'max-output', limit: 512 },
          stateReport: {
            layer: 'piggyback_tagged_block',
            failedFields: [
              { field: 'state', detail: 'no <state> block in the reply' },
              { field: 'classifier', detail: 'classifier call failed: LLM error' },
            ],
          },
        }),
      }),
      reply(7, {
        metadata: metadata({
          stateReport: {
            layer: 'per_turn_classifier',
            failedFields: [{ field: 'transfers', detail: 'no well-formed entries' }],
            blockCutOff: true,
          },
        }),
      }),
      // A list that reads back as no JSON, which no writer leaves but a stored row could hold.
      reply(8, {
        metadata: metadata({
          model: 'gemma-4-26b',
          stateReport: { layer: 'piggyback_tagged_block', failedFields: 'torn' as never },
        }),
      }),
      reply(9, { branchId: 'b2', metadata: parsed }),
    ])

    expect(await readPiggybackRecordRows(db, 'b1')).toEqual([
      row(8),
      row(7, {
        model: null,
        layer: 'per_turn_classifier',
        failedFields: ['transfers'],
        blockCutOff: true,
      }),
      row(6, {
        model: 'qwen3-32b',
        failedFields: ['state', 'classifier'],
        cutCause: 'max-output',
      }),
      row(4, { model: null, layer: null }),
      row(3),
    ])
  })

  // No writer leaves one. Its turn goes uncounted instead of failing the read for the rest.
  it('reads a row whose metadata is no JSON as one that tried nothing', async () => {
    const { db } = await seedStory()
    const parsed = metadata({
      model: 'gemma-4-26b',
      stateReport: { layer: 'piggyback_tagged_block', worldTimeDelta: 30 },
    })
    await db.insert(storyEntries).values([reply(1, { metadata: parsed }), reply(2)])
    await db
      .update(storyEntries)
      .set({ metadata: sql`'{torn'` })
      .where(eq(storyEntries.id, 'e2'))

    const rows = await readPiggybackRecordRows(db, 'b1')
    expect(rows).toEqual([row(2, { model: null, layer: null }), row(1)])
    expect(rows.map(classifyRecordTurn)).toEqual(['not-tried', 'parsed'])
  })

  it('stops at the newest 200', async () => {
    const { db } = await seedStory()
    await db.insert(storyEntries).values(Array.from({ length: 201 }, (_, i) => reply(i + 1)))

    const rows = await readPiggybackRecordRows(db, 'b1')

    expect(rows).toHaveLength(200)
    expect(rows[0]?.position).toBe(201)
    expect(rows.at(-1)?.position).toBe(2)
  })

  it('is one query on the position index, sorting nothing and reading no whole metadata', async () => {
    const { sqlite } = await seedStory()

    const queries = await plannedQueries(sqlite, (db) => readPiggybackRecordRows(db, 'b1'))

    expect(queries).toHaveLength(1)
    const plan = queries[0].plan.join('\n')
    expect(plan).toContain('story_entries_position_idx (branch_id=?')
    expect(plan).not.toContain('TEMP B-TREE')
    expect(queries[0].sql.replace(/json_(extract|valid)\([^)]*\)/g, '')).not.toContain('metadata')
  })
})
