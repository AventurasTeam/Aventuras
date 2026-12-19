import { describe, expect, it } from 'vitest'

import { hasCopy } from '@/lib/i18n/__tests__/locale-keys'

import {
  INITIAL_TAB_PARAM_STATE,
  isStorySettingsTabId,
  landingDone,
  parseLandingSlot,
  selectTabState,
  STORY_SETTINGS_TAB_GROUPS,
  STORY_SETTINGS_TAB_IDS,
  storySettingsTabOrder,
  syncTabParam,
  type TabParamState,
} from './tabs'

// A landing in flight: Models open on a link that asked for the classifier row.
const LANDING: TabParamState = {
  selected: 'models',
  param: 'models',
  slotParam: 'classifier',
  landingSlot: 'classifier',
}

describe('story-settings tabs', () => {
  // Written out rather than re-derived from the groups: this is the rail order the
  // user reads and the order the save bar lists dirty fields in, so a regroup has to
  // fail here instead of quietly renumbering both. Membership is asserted whole, not
  // as a list of group ids: moving a tab across the boundary leaves the flat order
  // untouched and only shows up as a tab sitting under the wrong rail header.
  it('registers the eight tabs in rail order, under the two groups that head them', () => {
    expect(STORY_SETTINGS_TAB_IDS).toEqual([
      'about',
      'generation',
      'models',
      'memory',
      'translation',
      'pack',
      'calendar',
      'advanced',
    ])
    expect(STORY_SETTINGS_TAB_GROUPS).toEqual([
      { id: 'story', tabs: ['about', 'generation'] },
      { id: 'settings', tabs: ['models', 'memory', 'translation', 'pack', 'calendar', 'advanced'] },
    ])
    expect(new Set(STORY_SETTINGS_TAB_IDS).size).toBe(STORY_SETTINGS_TAB_IDS.length)
  })

  it('ranks every tab by its rail position', () => {
    expect(storySettingsTabOrder('about')).toBe(0)
    expect(storySettingsTabOrder('generation')).toBe(1)
    expect(storySettingsTabOrder('models')).toBe(2)
    expect(storySettingsTabOrder('advanced')).toBe(7)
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
  })

  it('starts with no tab, no params and no landing', () => {
    expect(INITIAL_TAB_PARAM_STATE).toEqual({
      selected: null,
      param: undefined,
      slotParam: undefined,
      landingSlot: null,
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

  describe('syncTabParam', () => {
    // The mirrored params may land a render after the selection; comparing against
    // the selection instead would snap the user's pick back to the stale param.
    it('keeps a selection the unchanged params disagree with', () => {
      const state: TabParamState = {
        selected: 'models',
        param: 'memory',
        slotParam: undefined,
        landingSlot: null,
      }
      expect(syncTabParam(state, 'memory', undefined)).toBe(state)
    })

    it('opens the tab a changed param names', () => {
      expect(
        syncTabParam(
          { ...INITIAL_TAB_PARAM_STATE, selected: 'about', param: 'about' },
          'memory',
          undefined,
        ),
      ).toEqual({ selected: 'memory', param: 'memory', slotParam: undefined, landingSlot: null })
    })

    it('records a changed param that names no tab without moving the selection', () => {
      expect(
        syncTabParam({ ...INITIAL_TAB_PARAM_STATE, param: 'memory' }, undefined, undefined),
      ).toEqual({ selected: null, param: undefined, slotParam: undefined, landingSlot: null })
      expect(
        syncTabParam(
          { ...INITIAL_TAB_PARAM_STATE, selected: 'models', param: 'models' },
          'nope',
          undefined,
        ),
      ).toEqual({ selected: 'models', param: 'nope', slotParam: undefined, landingSlot: null })
    })

    it('drops a pending landing when the params stop naming a tab', () => {
      expect(syncTabParam(LANDING, undefined, undefined)).toEqual({
        selected: 'models',
        param: undefined,
        slotParam: undefined,
        landingSlot: null,
      })
    })

    // C6: a cold link opens Models with the row to land on.
    it('opens Models with the landing a cold link asks for', () => {
      expect(syncTabParam(INITIAL_TAB_PARAM_STATE, 'models', 'classifier')).toEqual({
        selected: 'models',
        param: 'models',
        slotParam: 'classifier',
        landingSlot: 'classifier',
      })
    })

    it('lands a link that reuses the mounted screen while another tab is shown', () => {
      const onMemory: TabParamState = {
        selected: 'memory',
        param: 'memory',
        slotParam: undefined,
        landingSlot: null,
      }
      expect(syncTabParam(onMemory, 'models', 'lore-mgmt')).toEqual({
        selected: 'models',
        param: 'models',
        slotParam: 'lore-mgmt',
        landingSlot: 'lore-mgmt',
      })
    })

    it('carries no landing for a slot without tab=models', () => {
      expect(syncTabParam(INITIAL_TAB_PARAM_STATE, 'memory', 'classifier')).toEqual({
        selected: 'memory',
        param: 'memory',
        slotParam: 'classifier',
        landingSlot: null,
      })
      expect(syncTabParam(INITIAL_TAB_PARAM_STATE, undefined, 'classifier')).toEqual({
        selected: null,
        param: undefined,
        slotParam: 'classifier',
        landingSlot: null,
      })
    })

    // Criterion 11: the tab still opens, and nothing throws.
    it('opens Models with no landing for a slot that names no story slot', () => {
      expect(syncTabParam(INITIAL_TAB_PARAM_STATE, 'models', 'wizard-assist')).toEqual({
        selected: 'models',
        param: 'models',
        slotParam: 'wizard-assist',
        landingSlot: null,
      })
    })

    it('returns the state itself for unchanged params, after the landing is consumed too', () => {
      expect(syncTabParam(LANDING, 'models', 'classifier')).toBe(LANDING)
      const landed = landingDone(LANDING)
      expect(syncTabParam(landed, 'models', 'classifier')).toBe(landed)
    })

    it('lands again when the slot comes back after the route cleared it', () => {
      const cleared = syncTabParam(landingDone(LANDING), 'models', undefined)
      expect(cleared).toEqual({
        selected: 'models',
        param: 'models',
        slotParam: undefined,
        landingSlot: null,
      })
      expect(syncTabParam(cleared, 'models', 'classifier')).toEqual({
        selected: 'models',
        param: 'models',
        slotParam: 'classifier',
        landingSlot: 'classifier',
      })
    })
  })

  describe('selectTabState', () => {
    it('clears the landing when the user switches away, leaving the params as they are', () => {
      expect(selectTabState(LANDING, 'memory')).toEqual({
        selected: 'memory',
        param: 'models',
        slotParam: 'classifier',
        landingSlot: null,
      })
    })

    it('writes an empty landing on a select that carries no slot, Models and none included', () => {
      expect(selectTabState(LANDING, 'models')).toEqual({
        selected: 'models',
        param: 'models',
        slotParam: 'classifier',
        landingSlot: null,
      })
      expect(selectTabState(LANDING, null)).toEqual({
        selected: null,
        param: 'models',
        slotParam: 'classifier',
        landingSlot: null,
      })
    })

    it('takes a slot with Models only', () => {
      expect(selectTabState(INITIAL_TAB_PARAM_STATE, 'models', 'suggestion')).toEqual({
        selected: 'models',
        param: undefined,
        slotParam: undefined,
        landingSlot: 'suggestion',
      })
      expect(selectTabState(INITIAL_TAB_PARAM_STATE, 'memory', 'suggestion')).toEqual({
        selected: 'memory',
        param: undefined,
        slotParam: undefined,
        landingSlot: null,
      })
    })
  })

  describe('landingDone', () => {
    it('consumes the landing and keeps the rest', () => {
      expect(landingDone(LANDING)).toEqual({
        selected: 'models',
        param: 'models',
        slotParam: 'classifier',
        landingSlot: null,
      })
    })

    it('returns the state itself when no landing is pending', () => {
      const state: TabParamState = { ...LANDING, landingSlot: null }
      expect(landingDone(state)).toBe(state)
    })
  })
})
