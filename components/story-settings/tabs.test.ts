import { describe, expect, it } from 'vitest'

import { hasCopy } from '@/lib/i18n/__tests__/locale-keys'

import {
  isStorySettingsTabId,
  landingDone,
  openTabState,
  parseLandingSlot,
  STORY_SETTINGS_TAB_GROUPS,
  STORY_SETTINGS_TAB_IDS,
  storySettingsTabOrder,
  tabRequestOf,
  type TabState,
} from './tabs'

// A landing in flight: Models open on a link that asked for the classifier row.
const LANDING: TabState = { selected: 'models', landingSlot: 'classifier' }

describe('story-settings tabs', () => {
  // Written out rather than re-derived from the groups: this is the rail order the
  // user reads and the order the save bar lists dirty fields in, so a regroup has to
  // fail here instead of quietly renumbering both. Membership is asserted whole, not
  // as a list of group ids: moving a tab across the boundary leaves the flat order
  // untouched and only shows up as a tab sitting under the wrong rail header.
  it('registers the five tabs in rail order, under the two groups that head them', () => {
    expect(STORY_SETTINGS_TAB_IDS).toEqual(['about', 'generation', 'models', 'memory', 'advanced'])
    expect(STORY_SETTINGS_TAB_GROUPS).toEqual([
      { id: 'story', tabs: ['about', 'generation'] },
      { id: 'settings', tabs: ['models', 'memory', 'advanced'] },
    ])
    expect(new Set(STORY_SETTINGS_TAB_IDS).size).toBe(STORY_SETTINGS_TAB_IDS.length)
  })

  it('ranks every tab by its rail position', () => {
    expect(storySettingsTabOrder('about')).toBe(0)
    expect(storySettingsTabOrder('generation')).toBe(1)
    expect(storySettingsTabOrder('models')).toBe(2)
    expect(storySettingsTabOrder('memory')).toBe(3)
    expect(storySettingsTabOrder('advanced')).toBe(4)
  })

  // A tab added without its locale entry would ship the raw key as the rail
  // label, which reads as a rendering bug rather than a missing translation.
  it('resolves a label for every tab and a header for every group', () => {
    for (const id of STORY_SETTINGS_TAB_IDS) {
      expect(hasCopy(`storySettings:tabs.${id}`)).toBe(true)
    }
    for (const group of STORY_SETTINGS_TAB_GROUPS) {
      expect(hasCopy(`storySettings:groups.${group.id}`)).toBe(true)
    }
  })

  describe('isStorySettingsTabId', () => {
    it('accepts every registered id', () => {
      expect(STORY_SETTINGS_TAB_IDS.every(isStorySettingsTabId)).toBe(true)
    })

    it('rejects an unregistered id, a wrong case, and undefined', () => {
      expect(isStorySettingsTabId('nope')).toBe(false)
      expect(isStorySettingsTabId('Advanced')).toBe(false)
      expect(isStorySettingsTabId(undefined)).toBe(false)
    })

    it.each(['pack', 'calendar', 'translation'])('rejects %s, which has no panel', (id) => {
      expect(isStorySettingsTabId(id)).toBe(false)
    })
  })

  describe('parseLandingSlot', () => {
    it.each(['narrative', 'classifier', 'translation', 'suggestion', 'lore-mgmt', 'retrieval'])(
      'accepts the story slot %s',
      (slot) => {
        expect(parseLandingSlot(slot)).toBe(slot)
      },
    )

    it.each(['wizard-assist', 'Narrative', 'nope', ''])(
      'ignores %j, which names no story slot',
      (value) => {
        expect(parseLandingSlot(value)).toBeNull()
      },
    )

    it('ignores an absent slot', () => {
      expect(parseLandingSlot(undefined)).toBeNull()
    })
  })

  describe('tabRequestOf', () => {
    it('asks for the tab a link names, with no row when it carries no slot', () => {
      expect(tabRequestOf({ tab: 'memory', slot: undefined })).toEqual({ id: 'memory', slot: null })
    })

    // C6: a link to a Models row opens the tab with the row to land on.
    it.each(['classifier', 'lore-mgmt'])('carries the Models row a link names: %s', (slot) => {
      expect(tabRequestOf({ tab: 'models', slot })).toEqual({ id: 'models', slot })
    })

    it('asks for Models with no row when the slot names no story slot', () => {
      expect(tabRequestOf({ tab: 'models', slot: 'wizard-assist' })).toEqual({
        id: 'models',
        slot: null,
      })
    })

    it('asks nothing when the parameter names no tab, whatever the slot', () => {
      expect(tabRequestOf({ tab: undefined, slot: undefined })).toBeNull()
      expect(tabRequestOf({ tab: 'nope', slot: undefined })).toBeNull()
      expect(tabRequestOf({ tab: undefined, slot: 'classifier' })).toBeNull()
    })
  })

  describe('openTabState', () => {
    it('opens on no tab and no landing', () => {
      expect(openTabState(null)).toEqual({ selected: null, landingSlot: null })
    })

    it('takes a slot with Models only', () => {
      expect(openTabState('models', 'suggestion')).toEqual({
        selected: 'models',
        landingSlot: 'suggestion',
      })
      expect(openTabState('memory', 'suggestion')).toEqual({
        selected: 'memory',
        landingSlot: null,
      })
      expect(openTabState(null, 'suggestion')).toEqual({ selected: null, landingSlot: null })
    })

    it('leaves no landing on a select that carries no slot, Models included', () => {
      expect(openTabState('models')).toEqual({ selected: 'models', landingSlot: null })
      expect(openTabState('memory')).toEqual({ selected: 'memory', landingSlot: null })
    })
  })

  describe('landingDone', () => {
    it('consumes the landing and keeps the tab', () => {
      expect(landingDone(LANDING)).toEqual({ selected: 'models', landingSlot: null })
    })

    it('returns the state itself when no landing is pending', () => {
      const state: TabState = { ...LANDING, landingSlot: null }
      expect(landingDone(state)).toBe(state)
    })
  })
})
