import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { database } from './database.ts'
import { idsIn, testBranch, testCheckpoint, testStory, testStoryEntry } from './database.testing.ts'

vi.mock('@tauri-apps/plugin-sql', () => import('./database.testing.ts'))
vi.mock('@tauri-apps/api/core', () => import('./database.testing.ts'))

describe('deleting a checkpoint', () => {
  beforeEach(async () => {
    await database.createStory(testStory())
    await database.addStoryEntry(testStoryEntry({ id: 'e1' }))
    for (const id of ['unused', 'used']) {
      await database.createCheckpoint(testCheckpoint({ id, lastEntryId: 'e1' }))
    }
    await database.addBranch(testBranch({ id: 'b1', forkEntryId: 'e1', checkpointId: 'used' }))
  })

  afterEach(async () => {
    await database.close()
  })

  it('removes one that no branch was created from', async () => {
    await database.deleteCheckpoint('unused')

    expect(idsIn('story_checkpoints')).toEqual(['used'])
  })

  it('refuses one that a branch was created from', async () => {
    await expect(database.deleteCheckpoint('used')).rejects.toThrow(
      'does not exist or was used to create a branch',
    )

    expect(idsIn('story_checkpoints')).toEqual(['unused', 'used'])
    expect((await database.getBranch('b1'))?.checkpointId).toBe('used')
  })
})
