import { describe, expect, it } from 'vitest'

import { i18n, t } from './i18n'
import { t as harnessT } from '../../e2e/harness/i18n'

describe('lib/i18n', () => {
  it('initializes synchronously with the en common namespace', () => {
    expect(i18n.isInitialized).toBe(true)
    expect(i18n.language).toBe('en')
  })

  it('resolves a known recovery key', () => {
    expect(t('recovery.title')).toBe("Couldn't load settings")
  })

  it('returns the key for an unknown key (no null)', () => {
    // returnNull:false → missing keys fall back to the key string, never null.
    expect(t('recovery.does_not_exist' as never)).toBe('recovery.does_not_exist')
  })

  it('resolves per-screen namespace keys via the ns:key form', () => {
    expect(t('landing:list.welcomeBody')).toBe(
      'Create your first story to begin. Everything stays on this device.',
    )
    expect(t('reader:send')).toBe('Send')
    expect(t('settings:tabs.diagnostics')).toBe('Diagnostics')
    expect(t('settings:diagnosticsHub.comingSoon')).toBe('Diagnostics Hub — coming soon')
    expect(t('storySettings:title')).toBe('Story Settings')
    expect(t('storySettings:tabs.memory')).toBe('Memory')
  })

  // The harness keeps its own namespace list; a locator on a missing one looks for the key itself.
  it('registers the diagnostics namespace with the app and the E2E harness', () => {
    expect(i18n.options.ns).toContain('diagnostics')
    expect(t('diagnostics:tabs.calls')).toBe('Call log')
    expect(harnessT('diagnostics:tabs.calls')).toBe('Call log')
  })

  it('resolves the onboarding namespace', () => {
    expect(t('onboarding:shell.title')).toBe('Welcome to Aventuras')
    expect(t('onboarding:shell.progress', { step: 3 })).toBe('Step 3 of 4')
  })

  // Before 26.5.4 i18next wrote a value at the first copy of its placeholder's text, which could
  // sit inside a value it had already written.
  it('writes each value at its own placeholder when an earlier value holds that text', () => {
    expect(
      t('history:rowLabelWithEntry', { op: 'update', name: 'Rope {{entry}} x', entry: 'entry_7' }),
    ).toBe('update Rope {{entry}} x, entry_7')
  })

  it('resolves the shared chrome keys from the common namespace', () => {
    expect(t('chrome.appSettings')).toBe('App Settings')
    expect(t('chrome.back')).toBe('Back')
  })

  it('resolves the shared unsaved-changes-dialog keys from the common namespace', () => {
    expect(t('unsavedChanges.title')).toBe('Unsaved changes')
    expect(t('unsavedChanges.body')).toBe(
      'You have unsaved changes on this screen. Save them, discard them, or stay here.',
    )
    expect(t('unsavedChanges.discard')).toBe('Discard')
    expect(t('unsavedChanges.save')).toBe('Save')
  })

  it('resolves the shared list-module keys from the common namespace', () => {
    expect(t('list.groupNeedReview', { count: 1, group: 'Active' })).toBe(
      '1 in Active needs review',
    )
    expect(t('list.groupNeedReview', { count: 2, group: 'Active' })).toBe('2 in Active need review')
  })

  it('resolves the world namespace and the shared GO TO / collision-row keys', () => {
    expect(t('world:title')).toBe('World')
    expect(t('world:categories.location')).toBe('Locations')
    expect(t('world:search.placeholder', { category: 'characters' })).toBe('Search characters…')
    expect(t('world:collision.needReview', { count: 1 })).toBe('1 needs review')
    expect(t('world:collision.needReview', { count: 3 })).toBe('3 need review')
    expect(t('world:addMenu.blank')).toBe('Blank')
    expect(t('chrome.goTo.header')).toBe('Go to')
    expect(t('chrome.goTo.openWorld')).toBe('Open World')
    expect(t('chrome.goTo.openPlot')).toBe('Open Plot')
    expect(t('collisionRow.collidesWith', { name: 'Kael' })).toBe('⚠ Collides with Kael')
    expect(t('collisionRow.resolve')).toBe('Resolve →')
  })

  it('resolves every custom color picker label and interpolation', () => {
    expect(t('colorPicker.customColor')).toBe('Custom color')
    expect(t('colorPicker.pickCustomColor')).toBe('Pick custom color')
    expect(t('colorPicker.customColorValue', { hex: '#123456' })).toBe('Custom color #123456')
    expect(t('colorPicker.hexColor')).toBe('Hex color')
    expect(t('colorPicker.invalidHex', { example: '#3b82f6' })).toBe(
      'Enter a hex color, e.g. #3b82f6',
    )
    expect(t('colorPicker.apply')).toBe('Apply')
  })

  it('resolves the principle-owned hard-gate reasons', () => {
    expect(t('generationGate.inFlight')).toBe('Generation is in flight. Cancel to edit.')
    expect(t('generationGate.chapterClose')).toBe('Chapter close in progress. Cancel to edit.')
  })

  it("resolves the primitives' accessibility labels", () => {
    expect(t('searchableList.clearSearch')).toBe('Clear search')
    expect(t('searchableList.openPicker')).toBe('Open picker')
    expect(t('tag.remove')).toBe('Remove')
    expect(t('toast.dismiss')).toBe('Dismiss')
  })

  it("resolves the searchable list's default empty state", () => {
    expect(t('searchableList.noMatches', { query: 'zz' })).toBe('No matches for "zz".')
    expect(t('searchableList.noItems')).toBe('No items.')
  })

  it("resolves the calendar picker's calendar types", () => {
    expect(t('calendarPicker.typeBuiltIn')).toBe('built-in')
    expect(t('calendarPicker.typeCustom')).toBe('custom')
  })

  it("resolves the calendar picker's default edit label", () => {
    expect(t('calendarPicker.editInVault')).toBe('Edit in Vault →')
  })

  it("resolves the plot icon catalog's names", () => {
    expect(t('plot:fields.icons.sparkles')).toBe('Sparkles')
    expect(t('plot:fields.icons.eye')).toBe('Eye')
    expect(t('plot:fields.icons.handshake')).toBe('Handshake')
    expect(t('plot:fields.icons.door')).toBe('Door')
    expect(t('plot:fields.icons.swords')).toBe('Swords')
    expect(t('plot:fields.icons.flame')).toBe('Flame')
    expect(t('plot:fields.icons.mask')).toBe('Mask')
    expect(t('plot:fields.icons.scroll')).toBe('Scroll')
    expect(t('plot:fields.icons.key')).toBe('Key')
    expect(t('plot:fields.icons.skull')).toBe('Skull')
    expect(t('plot:fields.icons.crown')).toBe('Crown')
    expect(t('plot:fields.icons.map')).toBe('Map')
    expect(t('plot:fields.icons.heart')).toBe('Heart')
    expect(t('plot:fields.icons.shield')).toBe('Shield')
    expect(t('plot:fields.icons.coins')).toBe('Coins')
    expect(t('plot:fields.icons.book')).toBe('Book')
  })
})
