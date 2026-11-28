import { describe, expect, it } from 'vitest'
import {
  forcedOwners,
  isDarkHex,
  isRemote,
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

  it('sets linked variables, and reads back only pickers', () => {
    const css = withEditorColor('', '--foreground', '#eeeeee')
    expect(css).toContain('--text-secondary: #eeeeee;')
    expect(css).not.toContain('@layer')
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

  it('does not take a current block that lost its end marker for the bare form', () => {
    const block = withEditorColor('', '--primary', '#111111')
    const css = block.replace('/* End of colours set in Aventura */\n', '')
    expect(readEditorColors(css).size).toBe(0)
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
    expect(utilityRole('[data-theme="custom"] .bg-surface-800\\/50')).toBe('--card')
    expect(utilityRole('[data-theme="custom"] .hover\\:bg-surface-700\\/50:hover')).toBe('--muted')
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

  it("gives a utility's picker only the property that utility colours", () => {
    expect(forcedOwners(`${S} .text-surface-200:hover`, 'color')).toEqual(['--foreground'])
    expect(forcedOwners(`${S} .text-surface-200:hover`, 'background-color')).toEqual([
      '--background',
    ])
  })

  it('reads the utility a class-attribute selector names', () => {
    expect(forcedOwners(`${S} [class*='bg-surface-900\\/']`, 'background-color')).toEqual([
      '--background',
    ])
    expect(forcedOwners(`${S} div[class*='bg-surface']`, 'background-color')).toEqual([
      '--background',
      '--card',
      '--muted',
    ])
  })

  it('gives a see-through page background to cards, not the page', () => {
    expect(forcedOwners(`${S} .main`, 'background-color', '#000000')).toEqual(['--background'])
    expect(forcedOwners(`${S} .group`, 'background-color', 'rgba(20, 20, 20, 0.5)')).toEqual([
      '--card',
    ])
  })
})

describe('isRemote', () => {
  it('finds remote loads, escaped or not, and lets data URLs through', () => {
    expect(isRemote('url(https://x.example/a.png)')).toBe(true)
    expect(isRemote('\\75 rl(https://x.example/a.png)')).toBe(true)
    expect(isRemote('u\\rl(https://x.example/a.png)')).toBe(true)
    expect(isRemote('\\69 mage-set("a.png" 1x)')).toBe(true)
    expect(isRemote('image-set("data:image/png;base64,AA" 1x, "b.png" 2x)')).toBe(true)
    expect(isRemote('image-set("data:image/png;base64,AA" type("image/png") 1x)')).toBe(false)
    expect(isRemote('image-set(var(--asset) 1x)')).toBe(true)
    expect(isRemote('\\FFFFFFF')).toBe(false)
    expect(isRemote('url("data:image/png;base64,AA")')).toBe(false)
    expect(isRemote('#ffffff')).toBe(false)
  })
})

describe('isDarkHex', () => {
  it('splits dark from light backgrounds', () => {
    expect(isDarkHex('#0f172a')).toBe(true)
    expect(isDarkHex('#f8fafc')).toBe(false)
  })
})
