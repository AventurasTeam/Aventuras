import { describe, expect, expectTypeOf, it } from 'vitest'

import { hasCopy } from '@/lib/i18n/__tests__/locale-keys'

import {
  APP_SETTINGS_DEFAULT_TAB,
  APP_SETTINGS_GROUPS,
  APP_SETTINGS_RAIL_TAB_IDS,
  APP_SETTINGS_TAB_IDS,
  APP_SETTINGS_TABS,
  appSettingsTabKind,
  appSettingsTabOrder,
  isAppSettingsRailTabId,
  type AppSettingsFormTabId,
  type AppSettingsGroupId,
  type AppSettingsRailTabId,
  type AppSettingsSecondaryLineTabId,
  type AppSettingsTabId,
  type AppSettingsTabLabelKey,
} from './tabs'

describe('App Settings tab registry', () => {
  // Written out rather than re-derived: this is the rail the user reads and the order the save
  // bar lists dirty fields in, so a regroup has to fail here instead of quietly renumbering both.
  it('registers the nine rail tabs in R12 order', () => {
    expect(APP_SETTINGS_RAIL_TAB_IDS).toEqual([
      'providers',
      'profiles',
      'embedding-models',
      'memory',
      'appearance',
      'language',
      'data',
      'about',
      'diagnostics',
    ])
  })

  it('heads the rail with three groups, each tab under the group R12 puts it in', () => {
    expect(APP_SETTINGS_GROUPS.map((group) => group.id)).toEqual([
      'generation',
      'storyDefaults',
      'app',
    ])
    expect(APP_SETTINGS_TABS.map((tab) => [tab.id, tab.group])).toEqual([
      ['providers', 'generation'],
      ['profiles', 'generation'],
      ['embedding-models', 'generation'],
      ['memory', 'storyDefaults'],
      ['appearance', 'app'],
      ['language', 'app'],
      ['data', 'app'],
      ['about', 'app'],
      ['diagnostics', 'app'],
    ])
  })

  it('keeps every id unique', () => {
    expect(new Set(APP_SETTINGS_TAB_IDS).size).toBe(APP_SETTINGS_TAB_IDS.length)
  })

  it('drops translation from every list', () => {
    expect(APP_SETTINGS_TAB_IDS).not.toContain('translation')
    expect(APP_SETTINGS_RAIL_TAB_IDS).not.toContain('translation')
    expect(isAppSettingsRailTabId('translation')).toBe(false)
  })

  it('keeps composer among the ids and out of the rail', () => {
    expect(APP_SETTINGS_TAB_IDS).toContain('composer')
    expect(APP_SETTINGS_RAIL_TAB_IDS).not.toContain('composer')
    expect(isAppSettingsRailTabId('composer')).toBe(false)
  })

  it('makes Providers and Profiles form tabs and every other tab instant', () => {
    expect(APP_SETTINGS_TABS.filter((tab) => tab.kind === 'form').map((tab) => tab.id)).toEqual([
      'providers',
      'profiles',
    ])
    expect(appSettingsTabKind('providers')).toBe('form')
    expect(appSettingsTabKind('profiles')).toBe('form')
    expect(appSettingsTabKind('embedding-models')).toBe('instant')
    expect(appSettingsTabKind('memory')).toBe('instant')
    expect(appSettingsTabKind('diagnostics')).toBe('instant')
  })

  it('gives Appearance alone a secondary line', () => {
    expect(APP_SETTINGS_TABS.filter((tab) => tab.secondaryLine).map((tab) => tab.id)).toEqual([
      'appearance',
    ])
  })

  it('opens on Providers by default', () => {
    expect(APP_SETTINGS_DEFAULT_TAB).toBe('providers')
  })

  it('ranks each tab by its rail position, and composer after the rail', () => {
    expect(appSettingsTabOrder('providers')).toBe(0)
    expect(appSettingsTabOrder('profiles')).toBe(1)
    expect(appSettingsTabOrder('memory')).toBe(3)
    expect(appSettingsTabOrder('diagnostics')).toBe(8)
    expect(appSettingsTabOrder('composer')).toBe(9)
  })

  // A tab added without its locale entry would ship the raw key as the rail label.
  it('resolves a label for every tab and a header for every group', () => {
    for (const tab of APP_SETTINGS_TABS) expect(hasCopy(tab.labelKey)).toBe(true)
    for (const group of APP_SETTINGS_GROUPS) expect(hasCopy(group.labelKey)).toBe(true)
  })

  it('labels Embedding models with the camel-cased key the locale holds', () => {
    expect(APP_SETTINGS_TABS.find((tab) => tab.id === 'embedding-models')?.labelKey).toBe(
      'settings:tabs.embeddingModels',
    )
  })

  describe('isAppSettingsRailTabId', () => {
    it('accepts every rail id', () => {
      expect(APP_SETTINGS_RAIL_TAB_IDS.every(isAppSettingsRailTabId)).toBe(true)
    })

    it('rejects an unknown id, a wrong case, an empty string and undefined', () => {
      expect(isAppSettingsRailTabId('nope')).toBe(false)
      expect(isAppSettingsRailTabId('Providers')).toBe(false)
      expect(isAppSettingsRailTabId('')).toBe(false)
      expect(isAppSettingsRailTabId(undefined)).toBe(false)
    })
  })

  // Checked by `pnpm typecheck`: the unions derive from the entries, so a new entry widens them;
  // these pin the unions the panels and links build against.
  it('types the ids, groups and label keys as the rail declares them', () => {
    expectTypeOf<AppSettingsRailTabId>().toEqualTypeOf<
      | 'providers'
      | 'profiles'
      | 'embedding-models'
      | 'memory'
      | 'appearance'
      | 'language'
      | 'data'
      | 'about'
      | 'diagnostics'
    >()
    expectTypeOf<AppSettingsTabId>().toEqualTypeOf<AppSettingsRailTabId | 'composer'>()
    expectTypeOf<AppSettingsFormTabId>().toEqualTypeOf<'providers' | 'profiles'>()
    expectTypeOf<AppSettingsSecondaryLineTabId>().toEqualTypeOf<'appearance'>()
    expectTypeOf<AppSettingsGroupId>().toEqualTypeOf<'generation' | 'storyDefaults' | 'app'>()
    expectTypeOf<AppSettingsTabLabelKey>().toEqualTypeOf<
      | 'settings:tabs.providers'
      | 'settings:tabs.profiles'
      | 'settings:tabs.embeddingModels'
      | 'settings:tabs.memory'
      | 'settings:tabs.appearance'
      | 'settings:tabs.language'
      | 'settings:tabs.data'
      | 'settings:tabs.about'
      | 'settings:tabs.diagnostics'
    >()
  })
})
