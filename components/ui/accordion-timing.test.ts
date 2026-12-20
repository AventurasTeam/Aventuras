import { createRequire } from 'node:module'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { ACCORDION_TRANSITION_MS, isAccordionAnimation } from './accordion-timing'

const tailwind = createRequire(import.meta.url)(join(process.cwd(), 'tailwind.config.js')) as {
  theme: { extend: { keyframes: Record<string, unknown>; animation: Record<string, string> } }
}
const { keyframes, animation } = tailwind.theme.extend

// AccordionContent's web classes, `animate-accordion-down` and `animate-accordion-up`.
const CONTENT_ANIMATIONS = ['accordion-down', 'accordion-up']

describe("the accordion's exported timing and names", () => {
  it.each(CONTENT_ANIMATIONS)('%s runs its own keyframes for the exported duration', (name) => {
    expect(keyframes).toHaveProperty([name])
    expect(animation[name]).toMatch(new RegExp(`^${name} ${ACCORDION_TRANSITION_MS}ms `))
    expect(isAccordionAnimation(name)).toBe(true)
  })

  it('reads no other keyframes as an accordion animation', () => {
    const others = Object.keys(keyframes).filter((name) => !CONTENT_ANIMATIONS.includes(name))
    expect(others.length).toBeGreaterThan(0)
    for (const name of others) expect(isAccordionAnimation(name), name).toBe(false)
  })
})
