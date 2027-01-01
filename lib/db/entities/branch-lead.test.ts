import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'

import { createTestDb } from '../__tests__/test-db'
import { branches, entities, stories } from '../schema'
import type { NewEntity } from '../types'
import { countLeadlessBranches, readBranchCharacters, readBranchLead } from './branch-lead'

type TestDb = Awaited<ReturnType<typeof createTestDb>>['db']

const character = (id: string, branchId: string, over: Partial<NewEntity> = {}): NewEntity => ({
  id,
  branchId,
  kind: 'character',
  name: id,
  status: 'active',
  injectionMode: 'auto',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})

// Rows go in as listed: put a sibling's first, so a read by flag or id alone meets it first.
async function seed(rows: NewEntity[]): Promise<TestDb> {
  const { db } = await createTestDb()
  await db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
  await db.insert(branches).values([
    { id: 'b1', storyId: 's1', name: 'main', createdAt: 1 },
    { id: 'b2', storyId: 's1', name: 'fork', createdAt: 1 },
  ])
  for (const row of rows) await db.insert(entities).values(row)
  return db
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('readBranchLead', () => {
  it("returns the named branch's one flagged character", async () => {
    const db = await seed([
      character('char_mira', 'b1'),
      character('char_kael', 'b1', { isLead: 1 }),
    ])
    expect((await readBranchLead('b1', db))?.id).toBe('char_kael')
  })

  it('returns null when no row on the branch carries the flag', async () => {
    const db = await seed([character('char_kael', 'b1'), character('char_mira', 'b1')])
    expect(await readBranchLead('b1', db)).toBeNull()
  })

  it('returns null with two flagged rows, logging the double once with their ids in order', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const db = await seed([
      character('char_mira', 'b1', { isLead: 1 }),
      character('char_kael', 'b1', { isLead: 1 }),
    ])

    expect(await readBranchLead('b1', db)).toBeNull()

    expect(error).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith('action_layer.branch_lead_double', {
      branchId: 'b1',
      ids: ['char_kael', 'char_mira'],
    })
  })

  it("never returns another branch's row with the same id", async () => {
    const db = await seed([
      character('char_kael', 'b2', { isLead: 1, name: 'Kael of the fork' }),
      character('char_kael', 'b1'),
    ])
    expect(await readBranchLead('b1', db)).toBeNull()
    expect((await readBranchLead('b2', db))?.name).toBe('Kael of the fork')
  })

  it.each(['retired', 'staged'] as const)(
    'keeps a %s flagged character as the lead',
    async (status) => {
      const db = await seed([character('char_kael', 'b1', { isLead: 1, status })])
      expect((await readBranchLead('b1', db))?.id).toBe('char_kael')
    },
  )

  it('logs nothing for a branch with one lead or none', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const db = await seed([character('char_kael', 'b1', { isLead: 1 })])
    await readBranchLead('b1', db)
    await readBranchLead('b2', db)
    expect(error).not.toHaveBeenCalled()
  })
})

describe('readBranchCharacters', () => {
  it('returns every character of the branch whatever its status, and nothing else', async () => {
    const db = await seed([
      character('char_mira', 'b2', { name: 'Mira of the fork' }),
      character('char_other', 'b2'),
      character('char_wren', 'b1', { status: 'retired' }),
      character('loc_keep', 'b1', { kind: 'location' }),
      character('char_sage', 'b1', { status: 'staged' }),
      character('char_mira', 'b1', { isLead: 1 }),
    ])

    const rows = await readBranchCharacters('b1', db)

    expect(rows).toHaveLength(3)
    expect(rows).toMatchObject([
      { id: 'char_mira', branchId: 'b1', name: 'char_mira', status: 'active', isLead: 1 },
      { id: 'char_sage', branchId: 'b1', name: 'char_sage', status: 'staged', isLead: 0 },
      { id: 'char_wren', branchId: 'b1', name: 'char_wren', status: 'retired', isLead: 0 },
    ])
  })

  it('returns none for a branch with no characters', async () => {
    const db = await seed([
      character('char_mira', 'b2'),
      character('loc_keep', 'b1', { kind: 'location' }),
    ])
    expect(await readBranchCharacters('b1', db)).toEqual([])
  })
})

describe('countLeadlessBranches', () => {
  // Another story's branch goes in first and has no lead: a count by flags alone would take it.
  async function seedStories(cast: NewEntity[]): Promise<TestDb> {
    const { db, sqlite } = await createTestDb()
    await db.insert(stories).values([
      { id: 's2', title: 'Other', createdAt: 1, updatedAt: 1 },
      { id: 's1', title: 'T', createdAt: 1, updatedAt: 1 },
    ])
    await db.insert(branches).values([
      { id: 'x_none', storyId: 's2', name: 'main', createdAt: 1 },
      { id: 'b_current', storyId: 's1', name: 'main', createdAt: 1 },
      { id: 'b_one', storyId: 's1', name: 'one lead', createdAt: 1 },
      { id: 'b_unflagged', storyId: 's1', name: 'a cast, no lead', createdAt: 1 },
      { id: 'b_two', storyId: 's1', name: 'two leads', createdAt: 1 },
      { id: 'b_empty', storyId: 's1', name: 'no cast', createdAt: 1 },
    ])
    // `entities_lead_character` refuses a flagged row of another kind, which one case needs.
    sqlite.exec('PRAGMA ignore_check_constraints = ON')
    await db.insert(entities).values(cast)
    return db
  }

  it('counts the other branches of the story with no lead or two, and not the one left out', async () => {
    const db = await seedStories([
      character('char_kael', 'b_current'),
      character('char_kael', 'b_one', { isLead: 1 }),
      character('char_mira', 'b_one'),
      character('char_kael', 'b_unflagged'),
      character('char_kael', 'b_two', { isLead: 1 }),
      character('char_mira', 'b_two', { isLead: 1 }),
    ])

    // b_unflagged, b_two and b_empty.
    expect(await countLeadlessBranches('s1', 'b_current', db)).toBe(3)
    // Those and b_current, which has no lead of its own.
    expect(await countLeadlessBranches('s1', 'b_one', db)).toBe(4)
  })

  it.each([
    ['alone is no lead', [], 1],
    ['beside the lead is no second one', [character('char_kael', 'b_empty', { isLead: 1 })], 0],
  ] as [string, NewEntity[], number][])(
    'a flagged row of another kind %s',
    async (_case, lead, leadless) => {
      // Every branch but the current one and b_empty has its lead.
      const db = await seedStories([
        ...['b_one', 'b_unflagged', 'b_two'].map((id) => character('char_kael', id, { isLead: 1 })),
        character('loc_keep', 'b_empty', { kind: 'location', isLead: 1 }),
        ...lead,
      ])

      expect(await countLeadlessBranches('s1', 'b_current', db)).toBe(leadless)
    },
  )

  it('counts none for a story with one branch', async () => {
    const db = await seedStories([character('char_kael', 'b_one', { isLead: 1 })])
    expect(await countLeadlessBranches('s2', 'x_none', db)).toBe(0)
  })
})
