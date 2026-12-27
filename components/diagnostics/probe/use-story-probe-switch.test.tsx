// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { rehydrateStories, storiesStore } from '@/lib/stores'

import { useStoryProbeSwitch } from './use-story-probe-switch'
import { storiesDb } from '../stories/stories-db'

const load = (id: string, settings: unknown) =>
  rehydrateStories(storiesDb([{ id, title: 'The Tower of Aria', settings }]))
const read = () => renderHook(() => useStoryProbeSwitch('story_tower')).result

afterEach(() => {
  cleanup()
  storiesStore.__reset()
})

describe('useStoryProbeSwitch', () => {
  it("is null until the story's row is in the store", async () => {
    const result = read()
    expect(result.current).toBeNull()
    await act(() => load('story_harbor', { ...STORY_SETTINGS_DEFAULTS, probe_mode_active: true }))
    expect(result.current).toBeNull()
    await act(() => load('story_tower', { ...STORY_SETTINGS_DEFAULTS, probe_mode_active: true }))
    expect(result.current).toBe('on')
  })

  it.each([
    ['settings never written', null],
    ["a blob that doesn't parse", { probe_mode_active: true }],
    ['the switch off', { ...STORY_SETTINGS_DEFAULTS, probe_mode_active: false }],
  ])('reads %s as off', async (_case, settings) => {
    await load('story_tower', settings)
    expect(read().current).toBe('off')
  })

  it('follows a save', async () => {
    await load('story_tower', { ...STORY_SETTINGS_DEFAULTS, probe_mode_active: true })
    const result = read()
    expect(result.current).toBe('on')
    await act(() => load('story_tower', { ...STORY_SETTINGS_DEFAULTS, probe_mode_active: false }))
    expect(result.current).toBe('off')
  })
})
