import { describe, expect, it } from 'vitest'

import { reusesAppSettings } from './story-stack'

const LIBRARY = { name: 'index' }
const APP_SETTINGS = { name: 'settings/index' }
const HUB = { name: 'diagnostics/index' }
const READER = { name: 'reader-composer/[branchId]', params: { branchId: 'br_1' } }
const STORY_SETTINGS = { name: 'story-settings/[storyId]', params: { storyId: 'story_1' } }
const OTHER_READER = { name: 'reader-composer/[branchId]', params: { branchId: 'br_other' } }

const OPEN = { storyId: 'story_1', branchId: 'br_1', storyBranches: [{ id: 'br_1' }] }

// A press from the app root, such as the truncation toast's `Set window`.
describe('reusesAppSettings', () => {
  it('pushes over a story whose stack sits above an App Settings opened from the Library', () => {
    const routes = [LIBRARY, APP_SETTINGS, STORY_SETTINGS, READER]
    expect(reusesAppSettings(routes, 3, OPEN)).toBe(false)
  })

  it('reuses the App Settings it is pressed on, above the story', () => {
    expect(reusesAppSettings([LIBRARY, READER, APP_SETTINGS], 2, OPEN)).toBe(true)
  })

  // Updated in place, never a second one pushed above it.
  it('reuses the App Settings it is pressed on, opened from the Library', () => {
    expect(reusesAppSettings([LIBRARY, APP_SETTINGS], 1, OPEN)).toBe(true)
  })

  it("reuses an App Settings on the story's stack below a story route", () => {
    const routes = [LIBRARY, READER, APP_SETTINGS, STORY_SETTINGS]
    expect(reusesAppSettings(routes, 3, OPEN)).toBe(true)
  })

  it("pushes past an App Settings on another story's stack", () => {
    const routes = [LIBRARY, OTHER_READER, APP_SETTINGS, READER]
    expect(reusesAppSettings(routes, 3, OPEN)).toBe(false)
  })

  it('pushes with no App Settings on the stack', () => {
    expect(reusesAppSettings([LIBRARY, READER], 1, OPEN)).toBe(false)
  })

  it('pushes past an App Settings below the focused route with no story open', () => {
    expect(reusesAppSettings([LIBRARY, APP_SETTINGS, HUB], 2, null)).toBe(false)
  })
})
