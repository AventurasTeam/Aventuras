import { describe, expect, it, vi } from 'vitest'

import { readerBeneath, type HubStackRoute } from './readers-beneath'

// Stubbed: the path matcher shares a module with the navigate hook, whose packages reach
// react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined), CommonActions: {} }
})
vi.mock('expo-router', () => ({ useRouter: () => ({}) }))

const HOME: HubStackRoute = { key: 'home', name: 'index' }
const HUB: HubStackRoute = { key: 'hub', name: 'diagnostics/index' }
const UPPER_HUB: HubStackRoute = { key: 'upper-hub', name: 'diagnostics/index' }
const APP_SETTINGS: HubStackRoute = { key: 'settings', name: 'settings/index' }
const WORLD: HubStackRoute = {
  key: 'world',
  name: 'world/[branchId]',
  params: { branchId: 'br_main' },
}
const storySettings = (storyId: string): HubStackRoute => ({
  key: `settings-${storyId}`,
  name: 'story-settings/[storyId]',
  params: { storyId },
})
const reader = (branchId: string, key = `reader-${branchId}`): HubStackRoute => ({
  key,
  name: 'reader-composer/[branchId]',
  params: { branchId },
})
const READER = reader('br_main')

describe('readerBeneath', () => {
  it.each<[string, HubStackRoute[], number]>([
    ['directly beneath the hub', [HOME, READER, HUB], 1],
    ['under World', [HOME, READER, WORLD, HUB], 1],
    ['under App Settings', [HOME, READER, APP_SETTINGS, HUB], 1],
    [
      "under App Settings with another story's Story Settings above it",
      [HOME, READER, APP_SETTINGS, storySettings('story_2'), HUB],
      1,
    ],
    ['nearest the hub of two', [HOME, READER, WORLD, reader('br_main', 'reader-2'), HUB], 3],
  ])('finds the reader %s', (_where, routes, index) => {
    expect(readerBeneath(routes, 'hub', 'br_main')).toBe(index)
  })

  it.each<[string, HubStackRoute[]]>([
    ['the library alone', [HOME, HUB]],
    ['Story Settings over the library', [HOME, storySettings('story_1'), HUB]],
    ["a reader of another branch or another story's", [HOME, reader('br_fork'), HUB]],
    ['a reader above the hub', [HOME, HUB, READER]],
  ])('finds none with %s', (_what, routes) => {
    expect(readerBeneath(routes, 'hub', 'br_main')).toBeNull()
  })

  it('gives a reader between two hubs to the upper one alone', () => {
    const routes = [HOME, HUB, READER, UPPER_HUB]
    expect(readerBeneath(routes, 'upper-hub', 'br_main')).toBe(2)
    expect(readerBeneath(routes, 'hub', 'br_main')).toBeNull()
  })

  it('finds none for a hub that has left the stack', () => {
    expect(readerBeneath([HOME, READER, WORLD], 'hub', 'br_main')).toBeNull()
  })
})
