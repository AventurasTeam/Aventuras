import { describe, expect, it } from 'vitest'
import {
  isDarkHex,
  readEditorColors,
  renameThemeSelector,
  scopeSelector,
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

  it('leaves classes that merely start with "dark" as descendants', () => {
    expect(scopeSelector('.darker')).toBe(`${S} .darker`)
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
    expect(css.match(/Colours set in Aventura/g)).toHaveLength(1)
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

  it('sets the linked variables and surface rules, but reads back only the pickers', () => {
    const css = withEditorColor('', '--foreground', '#eeeeee')
    expect(css).toContain('--text-secondary: #eeeeee;')
    expect(css).toMatch(/\.bg-surface-900[^{]*\{\s*background-color: var\(--background\)/)
    expect([...readEditorColors(css).keys()]).toEqual(['--foreground'])
  })

  it('replaces a block written before the end marker', () => {
    const old = `${S} { --x: 1; }\n\n/* Colours set in Aventura */\n:root${S} {\n  --primary: #111111;\n}\n\n.mine {}\n`
    const css = withEditorColor(old, '--background', '#222222')
    expect(css.match(/Colours set in Aventura \*\//g)).toHaveLength(1)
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

describe('isDarkHex', () => {
  it('splits dark from light backgrounds', () => {
    expect(isDarkHex('#0f172a')).toBe(true)
    expect(isDarkHex('#f8fafc')).toBe(false)
  })
})
