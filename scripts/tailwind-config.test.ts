import { createRequire } from 'node:module'
import { join } from 'node:path'

import postcss, { type AtRule, type Declaration, type Rule } from 'postcss'
import tailwindcss, { type Config } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

const config = createRequire(import.meta.url)(join(process.cwd(), 'tailwind.config.js')) as Config

/** Each class's own rule, as the build compiles it. */
async function rulesOf(classes: string[]): Promise<Rule[]> {
  const { root } = await postcss([
    tailwindcss({ ...config, content: [{ raw: classes.join(' ') }] }),
  ]).process('@tailwind utilities;', { from: undefined })
  const rules: Rule[] = []
  root.walkRules((rule) => void rules.push(rule))
  return classes.map((name) => {
    const rule = rules.find(({ selector }) =>
      new RegExp(`\\.${name}(?![\\w-])`).test(selector.replaceAll('\\', '')),
    )
    if (rule === undefined) throw new Error(`no rule for ${name}`)
    return rule
  })
}

describe('state colours', () => {
  // color.md → Non-text contrast: a fill is for a label on it, a mark stands on the surface.
  it.each(['success', 'warning', 'danger', 'info'])(
    'a %s fill keeps its slot, and its text and marks take the text slot',
    async (state) => {
      const rules = await rulesOf([`bg-${state}`, `bg-${state}-mark`, `text-${state}`])
      expect(rules.map((rule) => (rule.first as Declaration).toString())).toEqual([
        `background-color: var(--${state})`,
        `background-color: var(--${state}-text)`,
        `color: var(--${state}-text)`,
      ])
    },
  )
})

describe('hover classes', () => {
  // touch.md → Hover translation: a tap leaves `:hover` on what it pressed.
  it('apply only where the pointer can hover, and a press everywhere', async () => {
    const rules = await rulesOf([
      'hover:bg-tint-hover',
      'group-hover:text-fg-primary',
      'active:bg-tint-press',
      'bg-tint-hover',
    ])
    const media = rules.map(({ parent }) =>
      parent?.type === 'atrule' ? (parent as AtRule).params : null,
    )
    const canHover = '(hover: hover) and (pointer: fine)'
    expect(media).toEqual([canHover, canHover, null, null])
  })
})
