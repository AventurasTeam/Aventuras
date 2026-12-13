import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { READER_FONT_SCALE_MULTIPLIERS } from './reader-font-scale'

const css = readFileSync(join(process.cwd(), 'global.css'), 'utf8')
const richHost = readFileSync(
  join(process.cwd(), 'components/compounds/rich-entry-content.tsx'),
  'utf8',
)
const tailwind = createRequire(import.meta.url)(join(process.cwd(), 'tailwind.config.js')) as {
  theme: { extend: { fontSize: Record<string, [string, { lineHeight: string }]> } }
}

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
  it(':root defaults the scale and the multiplier to 1 and carries the px leadings the ratios restate', () => {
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

function rootPx(token: string): number {
  const match = typeTokenBlock().match(new RegExp(`${token}: (\\d+)px;`))
  if (match === null) throw new Error(`:root declares no px ${token}`)
  return Number(match[1])
}

// typography.md → Scale cascade: the size scales, and the leading is its pair's unitless ratio.
function expectReadingPair(fontSize: string, lineHeight: string) {
  const size = fontSize.match(/^calc\(var\(--text-(\w+)\) \* var\(--reader-font-scale\)\)$/)
  expect(size, fontSize).not.toBeNull()
  const step = size![1]
  expect(lineHeight).toBe(
    `calc(${rootPx(`--leading-${step}`)} / ${rootPx(`--text-${step}`)} * var(--leading-reading-multiplier))`,
  )
}

function declaration(block: string, property: string): string {
  const match = block.match(new RegExp(`${property}:\\s*([^;}]+)`))
  if (match === null) throw new Error(`no ${property} in ${block}`)
  return match[1].trim()
}

describe('the scaled reading sites', () => {
  it.each(Object.keys(tailwind.theme.extend.fontSize))(
    'text-%s scales its size and states its own pair as a ratio',
    (name) => {
      const [fontSize, { lineHeight }] = tailwind.theme.extend.fontSize[name]
      expectReadingPair(fontSize, lineHeight)
    },
  )

  it('.narrative-html and the rich-entry host state --text-lg with its ratio', () => {
    const narrative = css.slice(
      css.indexOf('.narrative-html {'),
      css.indexOf('}', css.indexOf('.narrative-html {')),
    )
    const host = richHost.slice(
      richHost.indexOf(':host{'),
      richHost.indexOf('}', richHost.indexOf(':host{')),
    )
    for (const block of [narrative, host]) {
      expect(declaration(block, 'font-size')).toBe(
        'calc(var(--text-lg) * var(--reader-font-scale))',
      )
      expectReadingPair(declaration(block, 'font-size'), declaration(block, 'line-height'))
    }
  })
})
