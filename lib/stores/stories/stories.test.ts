import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  STORY_SETTINGS_DEFAULTS,
  stories,
  storyDefinitionSchema,
  storySettingsSchema,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { logger } from '@/lib/diagnostics'

import { rehydrateStories, storiesStore, type SavedStoryColumns } from './stories'

// The read→apply round-trip is covered by the action tests (insert → action → store reflects it);
// here we test the in-memory-only surface.
describe('storiesStore', () => {
  it('open-failure write/clear is in-memory and pruned on clear', () => {
    storiesStore.__reset()
    storiesStore.setOpenFailure({ storyId: 's1', kind: 'definition-corrupt' })
    expect(storiesStore.getStories().openFailures.s1).toBe('definition-corrupt')
    storiesStore.clearOpenFailure('s1')
    expect('s1' in storiesStore.getStories().openFailures).toBe(false)
  })

  it('leaves a different failure when the expected kind does not match', () => {
    storiesStore.__reset()
    storiesStore.setOpenFailure({ storyId: 's1', kind: 'definition-corrupt' })

    storiesStore.clearOpenFailure('s1', 'settings-corrupt')

    expect(storiesStore.getStories().openFailures.s1).toBe('definition-corrupt')
  })

  it('clears a failure when the expected kind matches', () => {
    storiesStore.__reset()
    storiesStore.setOpenFailure({ storyId: 's1', kind: 'settings-corrupt' })

    storiesStore.clearOpenFailure('s1', 'settings-corrupt')

    expect('s1' in storiesStore.getStories().openFailures).toBe(false)
  })

  it('__reset clears rows and failures', () => {
    storiesStore.setOpenFailure({ storyId: 'x', kind: 'settings-corrupt' })
    storiesStore.__reset()
    expect(storiesStore.getStories()).toEqual({ rows: [], openFailures: {} })
  })
})

describe('storiesStore.applySaved', () => {
  it('merges the given columns into the named row, and leaves the other row as it is', async () => {
    storiesStore.__reset()
    const { db } = await createTestDb()
    for (const id of ['story_saved', 'story_other']) {
      await db.insert(stories).values({
        id,
        title: id,
        description: 'Before',
        status: 'active',
        createdAt: 1,
        updatedAt: 1,
        settings: STORY_SETTINGS_DEFAULTS,
      })
    }
    await rehydrateStories(db)
    const before = storiesStore.getStories().rows
    const saved = {
      title: 'Renamed',
      description: null,
      favorite: 1,
      settings: { ...STORY_SETTINGS_DEFAULTS, probe_mode_active: true },
      definition: {
        mode: 'creative',
        narration: 'third',
        genre: { label: 'Noir', promptBody: 'rain and regret' },
        tone: { label: '', promptBody: '' },
        setting: '',
        calendarSystemId: 'gregorian',
        worldTimeOrigin: { year: 0 },
      },
    } satisfies SavedStoryColumns

    storiesStore.applySaved('story_saved', saved)

    const byId = (rows: typeof before, id: string) => rows.find((row) => row.id === id)
    const after = storiesStore.getStories().rows
    expect(byId(after, 'story_saved')).toEqual({ ...byId(before, 'story_saved'), ...saved })
    expect(byId(after, 'story_other')).toBe(byId(before, 'story_other'))
  })
})

describe('rehydrateStories', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps every story when one holds blobs that are not JSON', async () => {
    storiesStore.__reset()
    const { db, sqlite } = await createTestDb()
    for (const id of ['story_ok', 'story_bad']) {
      await db.insert(stories).values({
        id,
        title: id,
        status: 'active',
        createdAt: 1,
        updatedAt: 1,
        settings: STORY_SETTINGS_DEFAULTS,
      })
    }
    sqlite.exec(
      `UPDATE stories SET settings = 'not json {', definition = 'nope' WHERE id = 'story_bad'`,
    )

    await expect(rehydrateStories(db)).resolves.toBe(true)

    const rows = storiesStore.getStories().rows
    expect(rows.map((row) => row.id).sort()).toEqual(['story_bad', 'story_ok'])
    const bad = rows.find((row) => row.id === 'story_bad')
    // Each reads as a blob that fails its schema, as Story Settings shows a corrupt one; not as none.
    expect(bad?.definition).not.toBeNull()
    expect(storyDefinitionSchema.safeParse(bad?.definition).success).toBe(false)
    expect(bad?.settings).not.toBeNull()
    expect(storySettingsSchema.safeParse(bad?.settings).success).toBe(false)
    expect(rows.find((row) => row.id === 'story_ok')?.settings).toEqual(STORY_SETTINGS_DEFAULTS)
  })

  it('reads a draft with no settings yet as none', async () => {
    storiesStore.__reset()
    const { db } = await createTestDb()
    await db
      .insert(stories)
      .values({ id: 'story_draft', title: 'd', status: 'draft', createdAt: 1, updatedAt: 1 })

    await rehydrateStories(db)

    expect(storiesStore.getStories().rows[0]).toMatchObject({ settings: null, definition: null })
  })

  it('keeps every story when one holds a tag list that is not JSON, reading it as none', async () => {
    storiesStore.__reset()
    const warn = vi.spyOn(logger, 'warn')
    const { db, sqlite } = await createTestDb()
    for (const id of ['story_ok', 'story_bad']) {
      await db.insert(stories).values({
        id,
        title: id,
        status: 'active',
        createdAt: 1,
        updatedAt: 1,
        tags: ['moody'],
      })
    }
    sqlite.exec(`UPDATE stories SET tags = 'not json [' WHERE id = 'story_bad'`)

    await expect(rehydrateStories(db)).resolves.toBe(true)

    const rows = storiesStore.getStories().rows
    expect(rows.find((row) => row.id === 'story_bad')?.tags).toEqual([])
    expect(rows.find((row) => row.id === 'story_ok')?.tags).toEqual(['moody'])
    expect(rows.every((row) => !('tagsUnreadable' in row))).toBe(true)
    expect(warn).toHaveBeenCalledWith('bootstrap.story_tags_unreadable', { storyId: 'story_bad' })
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
