import { describe, expect, it } from 'vitest'

import { nativeFontVars, resolveNativeFontFamily } from './native-font'
import { themes } from './registry'

// typography.md → Default font stacks, verbatim.
const READING_DEFAULT =
  '"Charter", "Iowan Old Style", "Source Serif 4", "Source Serif Pro", Georgia, Cambria, "Liberation Serif", "Noto Serif", serif'
const UI_DEFAULT =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif'
const MONO_DEFAULT =
  'ui-monospace, "SF Mono", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace'

describe('resolveNativeFontFamily', () => {
  it('walks each default stack to its RN generic, past the CSS-only ones', () => {
    expect(resolveNativeFontFamily('--font-reading', READING_DEFAULT)).toBe('serif')
    expect(resolveNativeFontFamily('--font-ui', UI_DEFAULT)).toBe('sans-serif')
    expect(resolveNativeFontFamily('--font-mono', MONO_DEFAULT)).toBe('monospace')
  })

  it('takes a bundled family ahead of the generic, unquoted', () => {
    expect(
      resolveNativeFontFamily('--font-reading', '"VT323", ui-monospace, monospace', ['VT323']),
    ).toBe('VT323')
  })

  it('takes whichever qualifying entry comes first', () => {
    expect(resolveNativeFontFamily('--font-reading', 'monospace, VT323', ['VT323'])).toBe(
      'monospace',
    )
  })

  it('skips a named family that is not bundled', () => {
    expect(resolveNativeFontFamily('--font-mono', "'SF Mono', VT323, monospace")).toBe('monospace')
  })

  it("falls back to the slot's own generic for a stack with nothing native takes", () => {
    expect(resolveNativeFontFamily('--font-reading', 'Charter, system-ui')).toBe('serif')
    expect(resolveNativeFontFamily('--font-ui', '"Comic Sans MS"')).toBe('sans-serif')
    expect(resolveNativeFontFamily('--font-mono', 'ui-monospace')).toBe('monospace')
  })

  it("falls back to the slot's own generic with no stack", () => {
    expect(resolveNativeFontFamily('--font-mono', undefined)).toBe('monospace')
  })
})

describe('nativeFontVars', () => {
  it("gives every slot one family, a theme's override resolved and the rest by default", () => {
    const fallenDown = themes.find((theme) => theme.id === 'fallen-down')!
    expect(nativeFontVars(fallenDown)).toEqual({
      '--font-reading': 'monospace',
      '--font-ui': 'sans-serif',
      '--font-mono': 'monospace',
    })
  })

  it('never hands native a stack', () => {
    for (const theme of themes) {
      for (const family of Object.values(nativeFontVars(theme))) {
        expect(family, theme.id).not.toContain(',')
      }
    }
  })
})
