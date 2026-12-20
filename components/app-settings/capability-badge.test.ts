import { describe, expect, it } from 'vitest'

import type { CapabilityOverrideChange } from '@/lib/actions'

import {
  BADGE_GLYPH,
  badgeVisual,
  nextBadgeChange,
  TEXT_BADGES,
  type BadgeCapability,
  type BadgeVisual,
} from './capability-badge'

type Flag = boolean | undefined
type Write = 'set true' | 'set false' | 'delete'
type CycleRow = [title: string, detected: Flag, override: Flag, write: Write]

function writeOf(capability: BadgeCapability, write: Write) {
  if (write === 'delete') return { remove: [capability] }
  return { set: { [capability]: write === 'set true' } }
}

const CYCLE: CycleRow[] = [
  ['detected absent: no key → true', undefined, undefined, 'set true'],
  ['detected absent: true → false', undefined, true, 'set false'],
  ['detected absent: false → delete', undefined, false, 'delete'],
  ['detected true: no key → false', true, undefined, 'set false'],
  ['detected true: false → delete', true, false, 'delete'],
  ['detected true: true → false', true, true, 'set false'],
  ['detected false: no key → true', false, undefined, 'set true'],
  ['detected false: true → delete', false, true, 'delete'],
  ['detected false: false → true', false, false, 'set true'],
]

describe.each(TEXT_BADGES)('nextBadgeChange: %s, three states', (capability) => {
  it.each(CYCLE)('%s', (_title, detected, override, write) => {
    expect(nextBadgeChange(capability, detected, override)).toStrictEqual(
      writeOf(capability, write),
    )
  })

  // An undetected flag can store `false`: the form's "not supported" and Native's hint need it.
  it('walks unknown → on → off → unknown over three clicks with nothing detected', () => {
    let override: Flag
    const writes: CapabilityOverrideChange[] = []
    for (let click = 0; click < 3; click += 1) {
      const change = nextBadgeChange(capability, undefined, override)
      writes.push(change)
      override = change.remove === undefined ? change.set?.[capability] : undefined
    }
    expect(writes).toStrictEqual([
      { set: { [capability]: true } },
      { set: { [capability]: false } },
      { remove: [capability] },
    ])
  })
})

type VisualRow = [detected: Flag, override: Flag, visual: BadgeVisual]

const VISUALS: VisualRow[] = [
  [undefined, undefined, 'unknown'],
  [undefined, true, 'user-on'],
  [undefined, false, 'user-off'],
  [true, undefined, 'detected-on'],
  [true, true, 'user-on'],
  [true, false, 'user-off'],
  [false, undefined, 'off'],
  [false, true, 'user-on'],
  [false, false, 'user-off'],
]

describe('badgeVisual', () => {
  it.each(VISUALS)('detected %s, override %s: %s', (detected, override, visual) => {
    expect(badgeVisual(detected, override)).toBe(visual)
  })
})

describe('TEXT_BADGES', () => {
  it('shows reasoning, structured output and tool calling, in that order, and nothing else', () => {
    expect(TEXT_BADGES).toEqual(['reasoning', 'structuredOutput', 'toolCalling'])
    expect(TEXT_BADGES.map((capability) => BADGE_GLYPH[capability])).toEqual(['🧠', '⚙', '🔧'])
  })
})
