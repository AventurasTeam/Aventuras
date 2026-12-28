// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { rehydrateStories, storiesStore } from '@/lib/stores'

import { useStorySettings } from './use-story-settings'
import { storiesDb } from '../stories/stories-db'

const load = (id: string, settings: unknown) =>
  rehydrateStories(storiesDb([{ id, title: 'The Tower of Aria', settings }]))
const read = () => renderHook(() => useStorySettings('story_tower'))

const BUFFER_KEYS = ['fullChapterInBuffer', 'partialChapterBuffer', 'protectedBuffer']

afterEach(() => {
  cleanup()
  storiesStore.__reset()
})

describe('useStorySettings', () => {
  it("is pending until the story's row is in the store", async () => {
    const { result } = read()
    expect(result.current).toEqual({ status: 'pending' })
    await act(() => load('story_harbor', STORY_SETTINGS_DEFAULTS))
    expect(result.current).toEqual({ status: 'pending' })
    await act(() => load('story_tower', STORY_SETTINGS_DEFAULTS))
    expect(result.current.status).toBe('ready')
  })

  it.each([
    ['settings never written', null],
    ["an object that doesn't parse", { probe_mode_active: true }],
  ])('cannot read %s', async (_case, settings) => {
    await load('story_tower', settings)
    expect(read().result.current).toEqual({ status: 'unreadable' })
  })

  it("fills a row's missing buffer keys with the schema's defaults", async () => {
    const older = Object.fromEntries(
      Object.entries(STORY_SETTINGS_DEFAULTS).filter(([key]) => !BUFFER_KEYS.includes(key)),
    )
    await load('story_tower', older)
    expect(read().result.current).toMatchObject({
      status: 'ready',
      settings: { fullChapterInBuffer: false, partialChapterBuffer: 10, protectedBuffer: 10 },
    })
  })

  it('hands out what the row stores, and follows a save', async () => {
    await load('story_tower', { ...STORY_SETTINGS_DEFAULTS, protectedBuffer: 4 })
    const { result } = read()
    expect(result.current).toMatchObject({ status: 'ready', settings: { protectedBuffer: 4 } })
    await act(() => load('story_tower', { ...STORY_SETTINGS_DEFAULTS, protectedBuffer: 6 }))
    expect(result.current).toMatchObject({ status: 'ready', settings: { protectedBuffer: 6 } })
  })

  it('keeps one read while the settings stand, whatever replaces the row', async () => {
    const settings = { ...STORY_SETTINGS_DEFAULTS }
    await load('story_tower', settings)
    const { result, rerender } = read()
    const before = result.current
    rerender()
    expect(result.current).toBe(before)
    await act(() => load('story_tower', settings))
    rerender()
    expect(result.current).toBe(before)
  })
})
