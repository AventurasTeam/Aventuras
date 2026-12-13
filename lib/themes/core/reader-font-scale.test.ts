import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { READER_FONT_SCALE_MULTIPLIERS } from './reader-font-scale'

const css = readFileSync(join(process.cwd(), 'global.css'), 'utf8')

// The :root block that carries the type scale; it holds no `}` before its own close.
function typeTokenBlock(): string {
  const start = [...css.matchAll(/:root \{/g)]
    .map((match) => match.index)
    .find((index) => css.slice(index, css.indexOf('}', index)).includes('--text-lg:'))
  if (start === undefined) throw new Error('no :root block declares --text-lg')
  return css.slice(start, css.indexOf('}', start))
}

describe('READER_FONT_SCALE_MULTIPLIERS', () => {
  it("is typography.md's four steps", () => {
    expect(READER_FONT_SCALE_MULTIPLIERS).toEqual({ sm: 0.85, md: 1, lg: 1.2, xl: 1.4 })
  })
})

describe('global.css reader tokens', () => {
  it(':root defaults the scale and the multiplier to 1 and carries the px leadings the calc reads', () => {
    const block = typeTokenBlock()
    expect(block).toContain('--reader-font-scale: 1;')
    expect(block).toContain('--leading-reading-multiplier: 1;')
    expect(block).toContain('--leading-xs: 16px;')
    expect(block).toContain('--leading-sm: 20px;')
    expect(block).toContain('--leading-lg: 28px;')
  })

  it('declares every --leading-* size in px, so no unitless token shadows canon', () => {
    const declarations = [...css.matchAll(/(--leading-[\w-]+):\s*([^;]+);/g)]
      .map(([, name, value]) => [name, value] as const)
      .filter(([name]) => name !== '--leading-reading-multiplier')
    expect(declarations.length).toBeGreaterThan(0)
    for (const [name, value] of declarations) {
      expect(`${name}: ${value}`).toMatch(/^--leading-[\w-]+: \d+px$/)
    }
  })
})
