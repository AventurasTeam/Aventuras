import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entry } from '#lib/types/index.ts'
import { database } from './database.ts'
import { testLorebookEntry, testStory } from './database.testing.ts'

vi.mock('@tauri-apps/plugin-sql', () => import('./database.testing.ts'))
vi.mock('@tauri-apps/api/core', () => import('./database.testing.ts'))

describe('lorebook entries in the database', () => {
  beforeEach(async () => {
    await database.createStory(testStory())
  })

  afterEach(async () => {
    await database.close()
  })

  it('reads an entry added without an injection, as an imported file can, with the default', async () => {
    await database.addEntry({
      ...testLorebookEntry({ id: 'e1' }),
      injection: undefined,
    } as unknown as Entry)

    const [entry] = await database.getEntries('s1')

    expect(entry.injection).toEqual({ mode: 'keyword', keywords: [], priority: 0 })
  })

  it('reads entries added in bulk back as they were saved', async () => {
    const entries = [
      testLorebookEntry({
        id: 'e1',
        name: 'Keep',
        type: 'location',
        description: 'A ruin.',
        hiddenInfo: 'Haunted.',
        aliases: ['Fort'],
        injection: { mode: 'always', keywords: ['ward'], priority: 3 },
        createdBy: 'import',
        createdAt: 1,
        updatedAt: 2,
        loreManagementBlacklisted: true,
      }),
      testLorebookEntry({ id: 'e2', name: 'Order', createdAt: 3 }),
    ]

    await database.bulkInsertEntries(entries)

    expect(await database.getEntries('s1')).toMatchObject(entries)
  })
})
