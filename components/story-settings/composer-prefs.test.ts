import { describe, expect, it } from 'vitest'

import { changedComposerPrefs, COMPOSER_PREFS_KEYS, type ComposerPrefs } from './composer-prefs'

const PREFS: ComposerPrefs = {
  composerModesEnabled: true,
  composerWrapPov: 'first',
  suggestionsEnabled: true,
  suggestionCount: 3,
}

const ONE_CHANGED: [keyof ComposerPrefs, Partial<ComposerPrefs>][] = [
  ['composerModesEnabled', { composerModesEnabled: false }],
  ['composerWrapPov', { composerWrapPov: 'third' }],
  ['suggestionsEnabled', { suggestionsEnabled: false }],
  ['suggestionCount', { suggestionCount: 4 }],
]

describe('COMPOSER_PREFS_KEYS', () => {
  it('names the four prefs in the order the controls show', () => {
    expect(COMPOSER_PREFS_KEYS).toEqual([
      'composerModesEnabled',
      'composerWrapPov',
      'suggestionsEnabled',
      'suggestionCount',
    ])
  })
})

describe('changedComposerPrefs', () => {
  it('is empty for two equal values', () => {
    expect(changedComposerPrefs({ ...PREFS }, PREFS)).toEqual([])
  })

  it.each(ONE_CHANGED)('names %s alone when it alone differs', (key, change) => {
    expect(changedComposerPrefs({ ...PREFS, ...change }, PREFS)).toEqual([key])
  })

  it("lists several in the controls' order, whatever order the value has them in", () => {
    const next: ComposerPrefs = {
      suggestionCount: 5,
      suggestionsEnabled: false,
      composerWrapPov: 'third',
      composerModesEnabled: false,
    }
    expect(changedComposerPrefs(next, PREFS)).toEqual([
      'composerModesEnabled',
      'composerWrapPov',
      'suggestionsEnabled',
      'suggestionCount',
    ])
  })

  // Authoring aids hands over its whole draft, the palette included.
  it('leaves out a key that is no pref', () => {
    const next = { ...PREFS, suggestionCount: 4, suggestionCategories: ['edited'] }
    const from = { ...PREFS, suggestionCategories: [] }
    expect(changedComposerPrefs(next, from)).toEqual(['suggestionCount'])
  })
})
