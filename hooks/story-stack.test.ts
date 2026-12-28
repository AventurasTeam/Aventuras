import { describe, expect, it } from 'vitest'

import { APP_SETTINGS_ROUTE_NAMES } from '@/components/app-settings/settings-links'

import {
  DIAGNOSTICS_HUB_ROUTE,
  DIAGNOSTICS_HUB_ROUTE_NAMES,
  reusesAppSettings,
  routeBelow,
  storyBeneath,
  surfaceOnStoryStack,
} from './story-stack'

const LIBRARY = { name: 'index' }
const APP_SETTINGS = { name: 'settings/index' }
const HUB = { name: 'diagnostics/index' }
const READER = { name: 'reader-composer/[branchId]', params: { branchId: 'br_1' } }
const STORY_SETTINGS = { name: 'story-settings/[storyId]', params: { storyId: 'story_1' } }
const FORK_READER = { name: 'reader-composer/[branchId]', params: { branchId: 'br_2' } }
const OTHER_READER = { name: 'reader-composer/[branchId]', params: { branchId: 'br_other' } }

const OPEN = { storyId: 'story_1', branchId: 'br_1', storyBranches: [{ id: 'br_1' }] }

// A press from the app root, such as the truncation toast's `Set window`.
describe('reusesAppSettings', () => {
  it('takes no hub on the story for an App Settings', () => {
    expect(reusesAppSettings([LIBRARY, APP_SETTINGS, READER, HUB], 3, OPEN)).toBe(false)
  })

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

  // Story and branch ids are both strings, so typecheck wouldn't catch them swapped.
  it("knows the story's screens by its own id and its branch's, with no storyBranches held", () => {
    const open = { ...OPEN, storyBranches: [] }
    expect(reusesAppSettings([LIBRARY, STORY_SETTINGS, APP_SETTINGS, HUB], 3, open)).toBe(true)
    expect(reusesAppSettings([LIBRARY, READER, APP_SETTINGS, HUB], 3, open)).toBe(true)
  })

  it("counts the story's other branches through storyBranches", () => {
    const routes = [LIBRARY, FORK_READER, APP_SETTINGS, READER]
    expect(reusesAppSettings(routes, 3, OPEN)).toBe(false)
    const storyBranches = [{ id: 'br_1' }, { id: 'br_2' }]
    expect(reusesAppSettings(routes, 3, { ...OPEN, storyBranches })).toBe(true)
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

describe('storyBeneath', () => {
  const beneath = (
    routes: readonly { name: string; params?: object }[],
    index: number,
    storyBranches: readonly { id: string }[] = OPEN.storyBranches,
  ) => storyBeneath(routes, index, OPEN.storyId, OPEN.branchId, storyBranches)

  it('is false for a route the stack does not hold', () => {
    expect(beneath([LIBRARY, READER, APP_SETTINGS], -1)).toBe(false)
  })

  it('is false at the bottom of the stack', () => {
    expect(beneath([READER], 0)).toBe(false)
  })

  it('is true for a route of the story anywhere before the index', () => {
    expect(beneath([LIBRARY, READER, STORY_SETTINGS], 2)).toBe(true)
    expect(beneath([LIBRARY, READER, APP_SETTINGS, HUB, STORY_SETTINGS], 4)).toBe(true)
  })

  it('counts neither the route at the index nor one above it', () => {
    expect(beneath([LIBRARY, READER, STORY_SETTINGS], 1)).toBe(false)
  })

  it("is false over another story's route alone", () => {
    expect(beneath([LIBRARY, OTHER_READER, STORY_SETTINGS], 2)).toBe(false)
  })

  it("counts the story's other branches through storyBranches", () => {
    const routes = [LIBRARY, FORK_READER, STORY_SETTINGS]
    expect(beneath(routes, 2)).toBe(false)
    expect(beneath(routes, 2, [{ id: 'br_1' }, { id: 'br_2' }])).toBe(true)
  })
})

// Each surface checked against the other: the helper must look for the names it is given only.
const SURFACES = [
  { label: 'App Settings', names: APP_SETTINGS_ROUTE_NAMES, surface: APP_SETTINGS, other: HUB },
  { label: 'the hub', names: DIAGNOSTICS_HUB_ROUTE_NAMES, surface: HUB, other: APP_SETTINGS },
]

describe.each(SURFACES)('surfaceOnStoryStack over $label', ({ names, surface, other }) => {
  const onStory = (
    routes: readonly { name: string; params?: object }[],
    storyBranches: readonly { id: string }[] = OPEN.storyBranches,
  ) => surfaceOnStoryStack(routes, names, OPEN.storyId, OPEN.branchId, storyBranches)

  it('is true with none in the stack', () => {
    expect(onStory([LIBRARY, READER])).toBe(true)
  })

  it('is true with only the other surface in the stack, wherever it sits', () => {
    expect(onStory([LIBRARY, other, STORY_SETTINGS, READER])).toBe(true)
  })

  it("is true when the last one sits on the story's stack", () => {
    expect(onStory([LIBRARY, READER, surface, STORY_SETTINGS])).toBe(true)
  })

  it('steps past the other surface below it', () => {
    expect(onStory([LIBRARY, READER, other, surface])).toBe(true)
  })

  it('is false when the last one sits on the Library', () => {
    expect(onStory([LIBRARY, surface, STORY_SETTINGS, READER])).toBe(false)
  })

  it('is false when it is the root of the stack', () => {
    expect(onStory([surface, READER])).toBe(false)
  })

  it("is false when the last one sits on another story's screen", () => {
    expect(onStory([LIBRARY, OTHER_READER, surface, READER])).toBe(false)
  })

  it('counts the open branch with no storyBranches held', () => {
    expect(onStory([LIBRARY, READER, surface], [])).toBe(true)
  })

  it("counts the story's Story Settings below it", () => {
    expect(onStory([LIBRARY, STORY_SETTINGS, surface])).toBe(true)
  })

  it("counts another of the story's branches through storyBranches", () => {
    expect(onStory([LIBRARY, FORK_READER, surface, READER])).toBe(false)
    expect(onStory([LIBRARY, FORK_READER, surface, READER], [{ id: 'br_1' }, { id: 'br_2' }])).toBe(
      true,
    )
  })

  // The surface navigate pops to the last match, so the last one decides.
  it('lets the last one decide', () => {
    expect(onStory([LIBRARY, surface, READER, surface])).toBe(true)
    expect(onStory([LIBRARY, READER, surface, OTHER_READER, surface])).toBe(false)
  })
})

describe('DIAGNOSTICS_HUB_ROUTE', () => {
  it("is the hub's route name, which a pop steps past", () => {
    expect(DIAGNOSTICS_HUB_ROUTE).toBe('diagnostics/index')
    expect([...DIAGNOSTICS_HUB_ROUTE_NAMES]).toEqual(['diagnostics/index'])
    expect(routeBelow([LIBRARY, READER, HUB, APP_SETTINGS], 3)).toBe(READER)
  })
})
