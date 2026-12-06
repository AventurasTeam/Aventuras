import { describe, expect, it } from 'vitest'

import {
  readSettingsLink,
  SETTINGS_LINK_PARAM_KEYS,
  settingsAddProviderHref,
  settingsTabHref,
  type SettingsLinkParams,
} from './settings-links'
import { APP_SETTINGS_RAIL_TAB_IDS } from './tabs'

/** The query of a built link, as the route would hand it to the reader. */
function paramsOf(href: string): SettingsLinkParams {
  return Object.fromEntries(new URLSearchParams(href.slice(href.indexOf('?') + 1)))
}

describe('readSettingsLink', () => {
  it.each(['memory', 'embedding-models', 'providers'] as const)(
    'lands the %s tab that links already push',
    (tab) => {
      expect(readSettingsLink({ tab })).toEqual({ tab, addProvider: false })
    },
  )

  it.each(['nope', 'composer', 'translation', 'Providers', ''])(
    'reads the tab %j as no tab, without throwing',
    (tab) => {
      expect(readSettingsLink({ tab })).toEqual({ tab: null, addProvider: false })
    },
  )

  it('reads no tab when none is given', () => {
    expect(readSettingsLink({})).toEqual({ tab: null, addProvider: false })
  })

  it('ignores a parameter it does not know, without throwing', () => {
    const withTab: Record<string, string> = { tab: 'memory', foo: '1' }
    const alone: Record<string, string> = { foo: '1' }
    expect(readSettingsLink(withTab)).toEqual({ tab: 'memory', addProvider: false })
    expect(readSettingsLink(alone)).toEqual({ tab: null, addProvider: false })
  })

  it('opens the add picker for add=1 on Providers', () => {
    expect(readSettingsLink({ tab: 'providers', add: '1' })).toEqual({
      tab: 'providers',
      addProvider: true,
    })
  })

  it('ignores add=1 alone or on another tab', () => {
    expect(readSettingsLink({ add: '1' })).toEqual({ tab: null, addProvider: false })
    expect(readSettingsLink({ tab: 'profiles', add: '1' })).toEqual({
      tab: 'profiles',
      addProvider: false,
    })
  })

  it.each(['0', 'true', ''])('ignores add=%j on Providers', (add) => {
    expect(readSettingsLink({ tab: 'providers', add })).toEqual({
      tab: 'providers',
      addProvider: false,
    })
  })

  it('reads the first value of a repeated parameter', () => {
    expect(readSettingsLink({ tab: ['profiles', 'memory'] })).toEqual({
      tab: 'profiles',
      addProvider: false,
    })
    expect(readSettingsLink({ tab: ['providers'], add: ['1', '0'] })).toEqual({
      tab: 'providers',
      addProvider: true,
    })
    expect(readSettingsLink({ tab: [] })).toEqual({ tab: null, addProvider: false })
  })
})

describe('settings link builders', () => {
  it('builds the add-provider link, which reads back as Providers with the picker', () => {
    const href = settingsAddProviderHref()
    expect(href).toBe('/settings?tab=providers&add=1')
    expect(readSettingsLink(paramsOf(href))).toEqual({ tab: 'providers', addProvider: true })
  })

  it('builds a tab link, which reads back as that tab', () => {
    const href = settingsTabHref('profiles')
    expect(href).toBe('/settings?tab=profiles')
    expect(readSettingsLink(paramsOf(href))).toEqual({ tab: 'profiles', addProvider: false })
  })

  it.each(APP_SETTINGS_RAIL_TAB_IDS)('round-trips the %s tab through its link', (tab) => {
    expect(readSettingsLink(paramsOf(settingsTabHref(tab))).tab).toBe(tab)
  })

  it('names the parameters the reader consumes, for the route to clear', () => {
    expect(SETTINGS_LINK_PARAM_KEYS).toEqual(['tab', 'add'])
  })
})
