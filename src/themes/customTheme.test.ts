import { describe, expect, it } from 'vitest'
import {
  forcedOwners,
  isDarkHex,
  readEditorColors,
  renameThemeSelector,
  scopeSelector,
  utilityRole,
  withEditorColor,
} from './customTheme'

const S = "[data-theme='custom']"

describe('scopeSelector', () => {
  it('replaces another theme attribute in either quote style', () => {
    expect(scopeSelector("[data-theme='light'] .bg-surface-900")).toBe(`${S} .bg-surface-900`)
    expect(scopeSelector('[data-theme="nord"]')).toBe(S)
  })

  it('attaches to the root element', () => {
    expect(scopeSelector(':root')).toBe(`:root${S}`)
    expect(scopeSelector('html body')).toBe(`html${S} body`)
    expect(scopeSelector('.dark .card')).toBe(`.dark${S} .card`)
  })

  it('makes other selectors descendants, per item of a list', () => {
    expect(scopeSelector('.foo, a:is(.b, .c) > p')).toBe(`${S} .foo, ${S} a:is(.b, .c) > p`)
    expect(scopeSelector('*')).toBe(`${S} *`)
  })

  it('treats only a leading .dark as the root, not a mention of it', () => {
    expect(scopeSelector('.darker')).toBe(`${S} .darker`)
    expect(scopeSelector('.x:not(.dark) p')).toBe(`${S} .x:not(.dark) p`)
    expect(scopeSelector('.dark\\:bg-x')).toBe(`${S} .dark\\:bg-x`)
  })
})

describe('renameThemeSelector', () => {
  it('points every theme selector at custom', () => {
    expect(renameThemeSelector("[data-theme='light'] {}\n[data-theme='light'] .x {}")).toBe(
      `${S} {}\n${S} .x {}`,
    )
  })
})

describe('editor colours', () => {
  it('appends one block and updates it in place', () => {
    let css = `${S} { --background: red; }`
    css = withEditorColor(css, '--background', '#111111')
    css = withEditorColor(css, '--primary', '#222222')
    css = withEditorColor(css, '--background', '#333333')
    expect(css.match(/\/\* Colours set in Aventura\./g)).toHaveLength(1)
    expect(css.startsWith(`${S} { --background: red; }`)).toBe(true)
    expect(Object.fromEntries(readEditorColors(css))).toEqual({
      '--background': '#333333',
      '--primary': '#222222',
    })
  })

  it('keeps rules written after the block', () => {
    const css = `${withEditorColor('', '--background', '#111111')}\n.mine { --x: 1px; }\n`
    const edited = withEditorColor(css, '--primary', '#222222')
    expect(edited).toContain('.mine { --x: 1px; }')
    expect([...readEditorColors(edited).keys()]).toEqual(['--background', '--primary'])
  })

  it("sets linked variables and only the set pickers' utilities, and reads back only pickers", () => {
    const css = withEditorColor('', '--foreground', '#eeeeee')
    expect(css).toContain('--text-secondary: #eeeeee;')
    expect(css).toMatch(/@layer utilities[^]*\.text-surface-50[^{]*\{\s*color: var\(--foreground\)/)
    expect(css).not.toContain('bg-surface-900')
    expect([...readEditorColors(css).keys()]).toEqual(['--foreground'])
  })

  it('takes a block without its end marker to be the mark and one rule', () => {
    const old = `${S} { --x: 1; }\n\n/* Colours set in Aventura */\n:root${S} {\n  --primary: #111111;\n}\n\n.mine {}\n`
    const css = withEditorColor(old, '--background', '#222222')
    expect(css.match(/\/\* Colours set in Aventura/g)).toHaveLength(1)
    expect(css).toContain('.mine {}')
    expect(Object.fromEntries(readEditorColors(css))).toEqual({
      '--primary': '#111111',
      '--background': '#222222',
    })
  })

  it('reads nothing from a sheet without the block', () => {
    expect(readEditorColors(`${S} { --background: red; }`).size).toBe(0)
  })
})

describe('utilityRole', () => {
  it('maps surface and accent utilities, with variants, to their picker', () => {
    expect(utilityRole('[data-theme="custom"] .bg-surface-900')).toBe('--background')
    expect(utilityRole('[data-theme="custom"] .hover\\:bg-surface-600:hover')).toBe('--muted')
    expect(utilityRole('[data-theme="custom"] .text-accent-400')).toBe('--primary')
  })

  it('ignores anything else', () => {
    expect(utilityRole('[data-theme="custom"] .bg-surface-900 p')).toBeNull()
    expect(utilityRole('[data-theme="custom"] .sidebar')).toBeNull()
    expect(utilityRole('[data-theme="custom"] .bg-surface-50')).toBeNull()
  })
})

describe('forcedOwners', () => {
  it('gives a utility its own picker, and other rules the pickers for that property', () => {
    expect(forcedOwners(`${S} .bg-surface-600`, 'background-color')).toEqual(['--muted'])
    expect(forcedOwners(`${S} .text-surface-300`, 'color')).toEqual(['--muted-foreground'])
    expect(forcedOwners(`${S} .sidebar`, 'background-color')).toContain('--background')
    expect(forcedOwners(`${S} .group`, 'border-left-color')).toEqual(['--border'])
    expect(forcedOwners(`${S} [class*='focus:ring']`, '--tw-ring-color')).toEqual(['--primary'])
    expect(forcedOwners(`${S} input::placeholder`, 'color')).toEqual(['--muted-foreground'])
  })
})

describe('isDarkHex', () => {
  it('splits dark from light backgrounds', () => {
    expect(isDarkHex('#0f172a')).toBe(true)
    expect(isDarkHex('#f8fafc')).toBe(false)
  })
})
