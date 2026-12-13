import { afterEach, describe, expect, it } from 'vitest'

import { i18n } from '@/lib/i18n'

import { themeDisplayName } from './display-name'
import { themes } from './registry'

afterEach(() => {
  // Written back, never deleted: a missing key would read as the raw key in later cases.
  i18n.addResource('en', 'settings', 'themes.parchment', 'Parchment')
  i18n.addResource('en', 'settings', 'themes.system', 'System')
})

describe('themeDisplayName', () => {
  it("reads the stored 'system' as System", () => {
    expect(themeDisplayName('system')).toBe('System')
  })

  it('reads an id the registry does not hold as System, as boot treats it', () => {
    expect(themeDisplayName('no-such-theme')).toBe('System')
  })

  it('reads System through t(), not a literal', () => {
    i18n.addResource('en', 'settings', 'themes.system', 'Sistema')
    expect(themeDisplayName('system')).toBe('Sistema')
    expect(themeDisplayName('no-such-theme')).toBe('Sistema')
  })

  it('reads a theme that declares a nameKey through t()', () => {
    i18n.addResource('en', 'settings', 'themes.parchment', 'Pergamino')
    expect(themeDisplayName('parchment')).toBe('Pergamino')
  })

  it('shows a theme without a nameKey by its name', () => {
    expect(themeDisplayName('tokyo-night')).toBe('Tokyo Night')
  })

  it.each([
    ['default-light', 'Default Light'],
    ['default-dark', 'Default Dark'],
    ['parchment', 'Parchment'],
    ['aventuras', 'Aventuras'],
  ])('reads %s as %s in English', (id, name) => {
    expect(themeDisplayName(id)).toBe(name)
  })

  it('declares a nameKey on exactly the four descriptive themes', () => {
    expect(themes.filter((theme) => theme.nameKey !== undefined).map((theme) => theme.id)).toEqual([
      'default-light',
      'default-dark',
      'parchment',
      'aventuras',
    ])
  })
})
